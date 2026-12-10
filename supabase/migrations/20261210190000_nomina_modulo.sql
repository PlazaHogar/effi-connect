-- 🧾 Nómina: el módulo de nómina corre dentro del panel (apps/web/public/nomina/modulo.html) y guarda sus documentos
-- en nomina_legado con las mismas rutas que usaba (config/general, lotes/<pago>, marcas/<mes>, ajustes/<mes>,
-- effi/…, auditoria/<id>). Leen y escriben el dueño y los empleados con el módulo "nomina" (app_puede_nomina).
-- Los empleados, salarios y demás datos personales viven aquí (config/semilla), nunca en el código.

create function public.nomina_doc_get(p_col text, p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
select l.data from public.nomina_legado l
where public.app_puede_nomina() and l.coleccion = p_col and l.doc_id = p_id;
$$;

create function public.nomina_doc_list(p_col text, p_orden text default null, p_desc boolean default false, p_limite integer default 1000)
returns table (doc_id text, data jsonb)
language sql stable security definer set search_path = '' as $$
select l.doc_id, l.data from public.nomina_legado l
where public.app_puede_nomina() and l.coleccion = p_col
order by
  case when p_orden is not null and not p_desc then l.data->>p_orden end asc,
  case when p_orden is not null and p_desc then l.data->>p_orden end desc,
  l.doc_id
limit least(greatest(coalesce(p_limite, 1000), 1), 1000);
$$;

create function public.nomina_doc_set(p_col text, p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_puede_nomina() then raise exception 'No tienes permiso para modificar la nómina'; end if;
  if coalesce(p_col, '') = '' or coalesce(p_id, '') = '' or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Documento no válido';
  end if;
  if p_col = 'config' and p_id = 'semilla' and not public.app_es_owner() then
    raise exception 'Solo el dueño cambia los datos base de la nómina';
  end if;
  insert into public.nomina_legado (coleccion, doc_id, data, importado_en, importado_por)
  values (p_col, p_id, p_data, now(), (select email from auth.users where id = auth.uid()))
  on conflict (coleccion, doc_id) do update
    set data = excluded.data, importado_en = excluded.importado_en, importado_por = excluded.importado_por;
end $$;

create function public.nomina_doc_delete(p_col text, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_puede_nomina() then raise exception 'No tienes permiso para modificar la nómina'; end if;
  delete from public.nomina_legado where coleccion = p_col and doc_id = p_id;
end $$;

revoke all on function public.nomina_doc_get(text, text) from public, anon;
revoke all on function public.nomina_doc_list(text, text, boolean, integer) from public, anon;
revoke all on function public.nomina_doc_set(text, text, jsonb) from public, anon;
revoke all on function public.nomina_doc_delete(text, text) from public, anon;
grant execute on function public.nomina_doc_get(text, text) to authenticated;
grant execute on function public.nomina_doc_list(text, text, boolean, integer) to authenticated;
grant execute on function public.nomina_doc_set(text, text, jsonb) to authenticated;
grant execute on function public.nomina_doc_delete(text, text) to authenticated;

-- Llave de Effi de nómina: la de un usuario de Effi que puede consultar nóminas y empleados y crear conceptos de
-- nómina (la llave de la cuenta suele ser de solo consulta). Cifrada en Vault; solo la lee la función nomina-effi.
create function public.nomina_set_api_key(p_slug text, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño guarda la llave de nómina'; end if;
  if not exists (select 1 from public.effi_accounts where slug = p_slug) then raise exception 'Cuenta desconocida'; end if;
  if length(coalesce(trim(p_key), '')) < 20 then raise exception 'La llave no parece completa'; end if;
  select id into v_id from vault.secrets where name = 'effi_nomina_key_' || p_slug;
  if v_id is null then
    perform vault.create_secret(trim(p_key), 'effi_nomina_key_' || p_slug, 'API key Effi de nómina de ' || p_slug);
  else
    perform vault.update_secret(v_id, trim(p_key));
  end if;
end $$;

create function public.nomina_borrar_api_key(p_slug text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño borra la llave de nómina'; end if;
  delete from vault.secrets where name = 'effi_nomina_key_' || p_slug;
end $$;

-- Qué cuentas tienen llave de nómina (sin mostrar la llave).
create function public.nomina_llaves() returns table (slug text, nombre text, con_llave boolean)
language sql stable security definer set search_path = '' as $$
select a.slug, a.nombre, exists (select 1 from vault.secrets s where s.name = 'effi_nomina_key_' || a.slug)
from public.effi_accounts a where public.app_es_owner() and a.activa order by a.slug;
$$;

-- Solo para la función nomina-effi (service role).
create function public.nomina_get_api_key(p_slug text) returns text
language sql stable security definer set search_path = '' as $$
select decrypted_secret from vault.decrypted_secrets where name = 'effi_nomina_key_' || p_slug;
$$;

revoke all on function public.nomina_set_api_key(text, text) from public, anon;
revoke all on function public.nomina_borrar_api_key(text) from public, anon;
revoke all on function public.nomina_llaves() from public, anon;
revoke all on function public.nomina_get_api_key(text) from public, anon, authenticated;
grant execute on function public.nomina_set_api_key(text, text) to authenticated;
grant execute on function public.nomina_borrar_api_key(text) to authenticated;
grant execute on function public.nomina_llaves() to authenticated;
grant execute on function public.nomina_get_api_key(text) to service_role;
