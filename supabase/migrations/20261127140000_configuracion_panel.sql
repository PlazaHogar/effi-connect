-- ⚙️ Configuración desde el panel (solo el dueño): conectar cuentas de Effi, renovar su API key y guardar los secretos
-- de los webhooks sin pasar por el SQL Editor. Las llaves solo se escriben: ninguna de estas funciones las devuelve.
-- Todas son SECURITY DEFINER, exigen app_es_owner() y no las puede ejecutar anon.

-- Nombre en Vault del secreto de un webhook: effi_webhook_<SLUG>_<evento>. El slug va en MAYÚSCULAS y el evento en
-- minúsculas con un punto, así el patrón no confunde TIENDA_CO con TIENDA_CO_GT.
create function public.app_config_patron_webhook(p_cuenta text) returns text
language sql immutable set search_path = '' as $$
  select '^effi_webhook_' || p_cuenta || '_[a-z_]+\.[a-z_]+$'
$$;
revoke all on function public.app_config_patron_webhook(text) from public, anon, authenticated;

-- 1) Lo que muestra la pantalla: cuentas con su estado, sin ninguna llave.
create function public.app_config_lista() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not public.app_es_owner() then null else jsonb_build_object(
    'funciones_listas', exists (select 1 from vault.secrets where name = 'effi_functions_url'),
    'cuentas', coalesce((select jsonb_agg(jsonb_build_object(
        'slug', a.slug, 'nombre', a.nombre, 'tipo', a.tipo, 'pais', a.pais, 'activa', a.activa,
        'tiene_key', k.id is not null,
        'key_guardada_en', k.updated_at,
        'guias', (select count(*) from public.effi_guias g where g.cuenta = a.slug),
        'ultimo_ok', (select max(s.ultimo_ok) from public.effi_sync_state s where s.cuenta = a.slug),
        'error', (select left(max(s.ultimo_error), 200) from public.effi_sync_state s where s.cuenta = a.slug and s.ultimo_error is not null),
        'carga', coalesce((select jsonb_agg(jsonb_build_object('recurso', j.recurso, 'estado', j.estado) order by j.id)
                           from public.effi_sync_jobs j where j.cuenta = a.slug and j.creado_en > now() - interval '7 days'), '[]'::jsonb),
        'secretos', coalesce((select jsonb_agg(substr(v.name, length('effi_webhook_' || a.slug || '_') + 1) order by v.name)
                              from vault.secrets v where v.name ~ public.app_config_patron_webhook(a.slug)), '[]'::jsonb),
        'avisos', (select count(*) from public.effi_webhook_events e where e.cuenta = a.slug),
        'ultimos_avisos', coalesce((select jsonb_object_agg(x.evento, x.ultimo) from (
            select e.evento, max(e.recibido_en) ultimo from public.effi_webhook_events e
            where e.cuenta = a.slug and e.evento is not null group by e.evento) x), '{}'::jsonb)
      ) order by a.slug)
      from public.effi_accounts a
      left join vault.secrets k on k.name = 'effi_api_key_' || a.slug
      where a.slug not like 'DEMO\_%'), '[]'::jsonb)
  ) end;
$$;

-- 2) Conectar una cuenta nueva o actualizar una existente (nombre, tipo o API key).
--    Cuenta nueva: la API key es obligatoria y se programa la carga histórica.
--    Cuenta existente: si p_api_key viene vacía se conserva la guardada; la historia no se vuelve a cargar.
create function public.app_config_guardar_cuenta(
  p_slug text, p_nombre text, p_tipo text, p_pais text, p_api_key text default null, p_dias int default 60
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_pais text := upper(coalesce(p_pais, ''));
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_key text := nullif(btrim(coalesce(p_api_key, '')), '');
  v_nueva boolean;
  v_divisa text;
  v_tz int;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede conectar cuentas'; end if;
  if p_slug is null or p_slug !~ '^[A-Z0-9_]{3,32}$' then
    raise exception 'El nombre corto solo admite MAYÚSCULAS, números y _ (3 a 32 caracteres)';
  end if;
  if p_slug like 'DEMO\_%' then raise exception 'El nombre corto no puede empezar por DEMO_'; end if;
  if right(p_slug, 3) <> '_' || v_pais then raise exception 'El nombre corto debe terminar en _%', v_pais; end if;
  if v_nombre = '' or length(v_nombre) > 80 then raise exception 'Escribe un nombre para la cuenta (máximo 80 caracteres)'; end if;
  if p_tipo is null or p_tipo not in ('tienda', 'proveeduria') then raise exception 'El tipo debe ser tienda o proveeduria'; end if;
  if p_dias is null or p_dias < 1 or p_dias > 365 then raise exception 'Los días de historia van de 1 a 365'; end if;

  -- Moneda y zona horaria del país (la API filtra fechas en la hora de la empresa).
  select d, z into v_divisa, v_tz from (values
    ('CO', 'COP', -300), ('EC', 'USD', -300), ('GT', 'GTQ', -360), ('CR', 'CRC', -360), ('DO', 'DOP', -240)
  ) p(pais, d, z) where p.pais = v_pais;
  if v_divisa is null then raise exception 'País no reconocido. Usa CO, EC, GT, CR o DO'; end if;

  v_nueva := not exists (select 1 from public.effi_accounts where slug = p_slug);
  if v_key is not null and length(v_key) < 20 then raise exception 'La API key parece incompleta: cópiala entera desde Effi'; end if;
  if v_nueva and v_key is null then raise exception 'Pega la API key de Effi para conectar la cuenta'; end if;

  insert into public.effi_accounts (slug, nombre, tipo, pais, divisa, activa, tz_offset_min)
  values (p_slug, v_nombre, p_tipo, v_pais, v_divisa, true, v_tz)
  on conflict (slug) do update
    set nombre = excluded.nombre, tipo = excluded.tipo, pais = excluded.pais, divisa = excluded.divisa,
        tz_offset_min = excluded.tz_offset_min;

  if v_key is not null then perform public.effi_set_api_key(p_slug, v_key); end if;

  if v_nueva then
    -- Carga histórica: se recorre sola, por tramos, en cada corrida del sync. Primero las guías (traen el ID de la empresa).
    insert into public.effi_sync_jobs (cuenta, recurso, desde_utc, hasta_utc, avance_utc)
    select p_slug, r, now() - make_interval(days => p_dias), now(), now() - make_interval(days => p_dias)
    from unnest(array['guias', 'hist', 'wallet', 'novedades_1', 'novedades_2']) with ordinality as t(r, orden)
    order by orden;

    -- Con la primera cuenta real se apagan las tiendas y el simulador de demostración.
    update public.effi_accounts set activa = false where slug like 'DEMO\_%';
    update public.auto_config set modo = 'apagado' where cuenta like 'DEMO\_%';
    if exists (select 1 from cron.job where jobname = 'demo-simulador') then
      perform cron.unschedule('demo-simulador');
    end if;
  end if;
end $$;

-- 3) Pausar o reactivar una cuenta (pausada: no se sincroniza ni recibe avisos; sus datos se conservan).
create function public.app_config_activar_cuenta(p_slug text, p_activa boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede cambiar cuentas'; end if;
  if p_slug like 'DEMO\_%' then raise exception 'Cuenta desconocida'; end if;
  update public.effi_accounts set activa = coalesce(p_activa, false) where slug = p_slug;
  if not found then raise exception 'Cuenta desconocida'; end if;
end $$;

-- 4) Secreto de un webhook de Effi (Effi lo muestra una sola vez al crear el webhook).
create function public.app_config_guardar_secreto(p_cuenta text, p_evento text, p_secreto text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_secreto text := btrim(coalesce(p_secreto, ''));
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede guardar secretos'; end if;
  if length(v_secreto) < 32 or length(v_secreto) > 200 then
    raise exception 'El secreto parece incompleto: cópialo entero desde Effi (64 caracteres)';
  end if;
  perform public.effi_set_webhook_secreto(p_cuenta, p_evento, v_secreto);
end $$;

-- 5) Borrar todos los secretos de una cuenta: sus avisos dejan de exigir firma (el sync por minuto sigue igual).
create function public.app_config_borrar_secretos(p_cuenta text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede borrar secretos'; end if;
  if not exists (select 1 from public.effi_accounts where slug = p_cuenta) then raise exception 'Cuenta desconocida'; end if;
  delete from vault.secrets where name ~ public.app_config_patron_webhook(p_cuenta);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 6) Dirección de las Edge Functions de este proyecto. El panel la guarda sola la primera vez que el dueño abre
--    Configuración (es la misma dirección pública de Supabase); sin ella los trabajos programados no actúan.
create function public.app_config_guardar_funciones_url(p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text := rtrim(btrim(coalesce(p_url, '')), '/'); v_id uuid;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede configurar el proyecto'; end if;
  if v_url !~ '^https://[A-Za-z0-9.-]+$' then raise exception 'Dirección inválida'; end if;
  select id into v_id from vault.secrets where name = 'effi_functions_url';
  if v_id is null then perform vault.create_secret(v_url, 'effi_functions_url', 'URL base de las Edge Functions');
  else perform vault.update_secret(v_id, v_url); end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'app_config_lista()',
    'app_config_guardar_cuenta(text, text, text, text, text, int)',
    'app_config_activar_cuenta(text, boolean)',
    'app_config_guardar_secreto(text, text, text)',
    'app_config_borrar_secretos(text)',
    'app_config_guardar_funciones_url(text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
