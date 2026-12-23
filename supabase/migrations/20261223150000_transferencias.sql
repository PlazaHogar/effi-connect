-- 💸 Transferencias: las sedes suben la foto del comprobante (en vez del grupo de WhatsApp), el panel la lee con IA
-- y la cruza con los movimientos de Bancolombia por valor, fecha y hora.
--
-- Módulos: "transferencias" = enviar comprobantes y ver su estado; "transferencias_revisar" = cargar movimientos del
-- banco, cruzar y confirmar o rechazar a mano. El dueño puede todo. Todo pasa por las funciones de abajo.

create or replace function public.app_tiene_modulo_estricto(p_modulo text) returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_es_owner() or exists (
  select 1 from public.app_permisos p join public.app_usuarios u using (user_id)
  where p.user_id = (select auth.uid()) and u.activo and u.rol = 'empleado' and p_modulo = any (p.modulos));
$$;
create or replace function public.app_puede_transferencias() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_tiene_modulo_estricto('transferencias') or public.app_tiene_modulo_estricto('transferencias_revisar');
$$;
create or replace function public.app_revisa_transferencias() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_tiene_modulo_estricto('transferencias_revisar');
$$;
revoke all on function public.app_tiene_modulo_estricto(text) from public, anon;
revoke all on function public.app_puede_transferencias() from public, anon;
revoke all on function public.app_revisa_transferencias() from public, anon;
grant execute on function public.app_tiene_modulo_estricto(text) to authenticated, service_role;
grant execute on function public.app_puede_transferencias() to authenticated, service_role;
grant execute on function public.app_revisa_transferencias() to authenticated, service_role;

create table public.transferencia (
  id bigint generated always as identity primary key,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid(),
  sede text not null,
  enviado_por text not null,
  cliente text,
  nota text,
  valor numeric(16, 2) not null check (valor > 0),
  fecha date not null,
  hora time,
  banco text,
  referencia text,
  cuenta_destino text,
  lectura jsonb,
  huella text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'confirmada', 'verificar', 'repetida')),
  motivo text,
  repetida_de bigint references public.transferencia (id),
  movimiento_id bigint,
  revisado_en timestamptz,
  revisado_por text
);
create index transferencia_fecha on public.transferencia (fecha, valor);
create index transferencia_estado on public.transferencia (estado);

create table public.transferencia_imagen (
  transferencia_id bigint primary key references public.transferencia (id) on delete cascade,
  imagen text not null
);

create table public.movimiento_banco (
  id bigint generated always as identity primary key,
  fecha date not null,
  hora time,
  valor numeric(16, 2) not null,
  descripcion text,
  referencia text,
  fuente text not null,
  clave text not null unique,
  cargado_en timestamptz not null default now(),
  cargado_por text
);
create index movimiento_banco_fecha on public.movimiento_banco (fecha, valor);

-- Qué días ya se revisaron en el banco y hasta qué hora: sin esto no se puede decir que un pago "no llegó".
create table public.movimiento_cobertura (
  fecha date primary key,
  hasta timestamptz not null,
  fuente text,
  actualizado_en timestamptz not null default now()
);

alter table public.transferencia enable row level security;
alter table public.transferencia_imagen enable row level security;
alter table public.movimiento_banco enable row level security;
alter table public.movimiento_cobertura enable row level security;
revoke all on public.transferencia, public.transferencia_imagen, public.movimiento_banco, public.movimiento_cobertura from public, anon;
-- Sin políticas: nadie lee las tablas directo; todo pasa por las funciones.
grant select on public.transferencia, public.transferencia_imagen, public.movimiento_banco, public.movimiento_cobertura to authenticated;

create function public.trf_nombre_usuario() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(nullif(nombre, ''), email) from public.app_usuarios where user_id = auth.uid()), 'Sistema');
$$;

-- Enviar un comprobante. p_datos: {sede, enviado_por, cliente?, nota?, valor, fecha, hora?, banco?, referencia?, cuenta_destino?, lectura?, huella?}
create function public.transferencia_crear(p_datos jsonb, p_imagen text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_rep bigint;
  v_estado text := 'pendiente';
  v_motivo text;
  v_valor numeric := nullif(p_datos->>'valor', '')::numeric;
  v_fecha date := nullif(p_datos->>'fecha', '')::date;
  v_hora time := nullif(p_datos->>'hora', '')::time;
  v_ref text := nullif(trim(coalesce(p_datos->>'referencia', '')), '');
  v_huella text := nullif(p_datos->>'huella', '');
begin
  if not public.app_puede_transferencias() then raise exception 'Sin acceso al módulo de transferencias' using errcode = '42501'; end if;
  if coalesce(trim(p_datos->>'sede'), '') = '' or coalesce(trim(p_datos->>'enviado_por'), '') = '' then raise exception 'Falta la sede o quién envía'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Falta el valor de la transferencia'; end if;
  if v_fecha is null then raise exception 'Falta la fecha de la transferencia'; end if;
  if v_fecha > (now() at time zone 'America/Bogota')::date + 1 then raise exception 'La fecha del comprobante está en el futuro'; end if;
  if coalesce(length(p_imagen), 0) < 100 or length(p_imagen) > 3000000 then raise exception 'Falta la foto del comprobante o es muy grande'; end if;

  -- Repetida: la misma foto, o el mismo número de comprobante con el mismo valor.
  select t.id into v_rep from public.transferencia t
  where t.estado <> 'repetida' and ((v_huella is not null and t.huella = v_huella)
     or (v_ref is not null and t.referencia = v_ref and t.valor = v_valor))
  order by t.id limit 1;
  if v_rep is not null then
    v_estado := 'repetida';
    v_motivo := 'Este comprobante ya se había enviado (n.º ' || v_rep || '). No se cuenta dos veces.';
  end if;

  insert into public.transferencia (sede, enviado_por, cliente, nota, valor, fecha, hora, banco, referencia, cuenta_destino, lectura, huella, estado, motivo, repetida_de)
  values (trim(p_datos->>'sede'), trim(p_datos->>'enviado_por'), nullif(trim(coalesce(p_datos->>'cliente', '')), ''), nullif(trim(coalesce(p_datos->>'nota', '')), ''),
          v_valor, v_fecha, v_hora, nullif(trim(coalesce(p_datos->>'banco', '')), ''), v_ref, nullif(trim(coalesce(p_datos->>'cuenta_destino', '')), ''),
          p_datos->'lectura', v_huella, v_estado, v_motivo, v_rep)
  returning id into v_id;
  insert into public.transferencia_imagen (transferencia_id, imagen) values (v_id, p_imagen);

  if v_estado = 'pendiente' then perform public.transferencias_cruzar_interno(30); end if;
  return (select jsonb_build_object('id', t.id, 'estado', t.estado, 'motivo', t.motivo) from public.transferencia t where t.id = v_id);
end $$;

-- Lista (sin las fotos). Quien envía ve lo de todas las sedes con su estado; quien revisa, además, el movimiento usado.
create function public.transferencias_lista(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_transferencias() then raise exception 'Sin acceso al módulo de transferencias' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(t) - 'lectura' - 'huella' - 'creado_por'
      || jsonb_build_object('mov', case when m.id is null then null else jsonb_build_object('fecha', m.fecha, 'hora', m.hora, 'valor', m.valor, 'descripcion', m.descripcion, 'referencia', m.referencia) end)
      order by t.creado_en desc)
    from public.transferencia t left join public.movimiento_banco m on m.id = t.movimiento_id
    where (t.creado_en at time zone 'America/Bogota')::date between p_desde and p_hasta or t.fecha between p_desde and p_hasta
  ), '[]'::jsonb);
end $$;

create function public.transferencia_imagen_get(p_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_transferencias() then raise exception 'Sin acceso al módulo de transferencias' using errcode = '42501'; end if;
  return (select imagen from public.transferencia_imagen where transferencia_id = p_id);
end $$;

-- Cargar movimientos del banco (créditos). p_movs: [{fecha, hora?, valor, descripcion?, referencia?}];
-- p_cobertura: [{fecha, hasta}] días que quedaron revisados completos hasta esa hora.
create function public.movimientos_cargar(p_movs jsonb, p_fuente text, p_cobertura jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
  m jsonb;
  c jsonb;
  k integer;
  v_clave text;
  v_quien text := public.trf_nombre_usuario();
  vistos jsonb := '{}';
begin
  if not public.app_revisa_transferencias() then raise exception 'Solo quien revisa transferencias puede cargar el banco' using errcode = '42501'; end if;
  for m in select * from jsonb_array_elements(coalesce(p_movs, '[]')) loop
    if nullif(m->>'valor', '') is null or nullif(m->>'fecha', '') is null or (m->>'valor')::numeric <= 0 then continue; end if;
    v_clave := concat_ws('|', m->>'fecha', coalesce(m->>'hora', ''), round((m->>'valor')::numeric, 2)::text, lower(coalesce(m->>'descripcion', '')), coalesce(m->>'referencia', ''));
    -- Dos movimientos idénticos el mismo día se distinguen por su orden dentro de la carga.
    k := coalesce((vistos->>v_clave)::integer, 0) + 1;
    vistos := vistos || jsonb_build_object(v_clave, k);
    insert into public.movimiento_banco (fecha, hora, valor, descripcion, referencia, fuente, clave, cargado_por)
    values ((m->>'fecha')::date, nullif(m->>'hora', '')::time, (m->>'valor')::numeric, nullif(m->>'descripcion', ''), nullif(m->>'referencia', ''),
            coalesce(nullif(p_fuente, ''), 'manual'), v_clave || '#' || k, v_quien)
    on conflict (clave) do nothing;
    if found then n := n + 1; end if;
  end loop;
  for c in select * from jsonb_array_elements(coalesce(p_cobertura, '[]')) loop
    insert into public.movimiento_cobertura (fecha, hasta, fuente) values ((c->>'fecha')::date, (c->>'hasta')::timestamptz, p_fuente)
    on conflict (fecha) do update set hasta = greatest(public.movimiento_cobertura.hasta, excluded.hasta), fuente = excluded.fuente, actualizado_en = now();
  end loop;
  return jsonb_build_object('nuevos', n, 'cruce', public.transferencias_cruzar_interno(30));
end $$;

-- El cruce: cada comprobante pendiente busca un movimiento libre con el mismo valor exacto, la misma fecha y la hora
-- más cercana dentro de la tolerancia. Si el día ya está revisado en el banco y no aparece, queda "verificar" con el motivo.
create function public.transferencias_cruzar_interno(p_tol integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t record;
  v_mov bigint;
  v_cerca record;
  v_cob timestamptz;
  conf integer := 0;
  rech integer := 0;
  v_quien text := 'Cruce automático';
  v_momento timestamptz;
begin
  for t in select * from public.transferencia where estado = 'pendiente' order by fecha, hora nulls last, id loop
    select m.id into v_mov from public.movimiento_banco m
    where m.valor = t.valor and m.fecha = t.fecha
      and not exists (select 1 from public.transferencia x where x.movimiento_id = m.id)
      and (m.hora is null or t.hora is null or abs(extract(epoch from (m.hora - t.hora))) <= p_tol * 60)
    order by case when m.hora is null or t.hora is null then 999999 else abs(extract(epoch from (m.hora - t.hora))) end, m.id
    limit 1;
    if v_mov is not null then
      update public.transferencia set estado = 'confirmada', movimiento_id = v_mov,
        motivo = 'Coincide con el banco por valor, fecha' || case when t.hora is not null and (select hora from public.movimiento_banco where id = v_mov) is not null then ' y hora.' else ' (el banco no trae hora).' end,
        revisado_en = now(), revisado_por = v_quien
      where id = t.id;
      conf := conf + 1;
      continue;
    end if;
    -- ¿Ya se revisó ese día en el banco después de la hora del comprobante (+ tolerancia)?
    select hasta into v_cob from public.movimiento_cobertura where fecha = t.fecha;
    v_momento := ((t.fecha + coalesce(t.hora, time '23:59')) at time zone 'America/Bogota') + make_interval(mins => p_tol);
    if v_cob is null or v_cob < v_momento then continue; end if;
    -- No aparece: explicar por qué.
    select m.hora, m.id, exists (select 1 from public.transferencia x where x.movimiento_id = m.id) as usado into v_cerca
    from public.movimiento_banco m where m.valor = t.valor and m.fecha = t.fecha
    order by case when m.hora is null or t.hora is null then 0 else abs(extract(epoch from (m.hora - t.hora))) end limit 1;
    update public.transferencia set estado = 'verificar', revisado_en = now(), revisado_por = v_quien,
      motivo = case
        when v_cerca.id is null then 'No aparece en el banco un ingreso de este valor en esa fecha. Verificar manualmente.'
        when v_cerca.usado then 'El ingreso de este valor y fecha ya confirmó otro comprobante (posible repetido). Verificar manualmente.'
        else 'El valor sí aparece ese día, pero a las ' || to_char(v_cerca.hora, 'HH24:MI') || ', lejos de la hora del comprobante. Verificar manualmente.'
      end
    where id = t.id;
    rech := rech + 1;
  end loop;
  return jsonb_build_object('confirmadas', conf, 'verificar', rech);
end $$;

create function public.transferencias_cruzar(p_tol integer default 30) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_revisa_transferencias() then raise exception 'Solo quien revisa transferencias' using errcode = '42501'; end if;
  return public.transferencias_cruzar_interno(greatest(1, least(coalesce(p_tol, 30), 720)));
end $$;

-- Decisión a mano de quien revisa: confirmar, mandar a verificar, o devolver a pendiente.
create function public.transferencia_decidir(p_id bigint, p_estado text, p_motivo text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_revisa_transferencias() then raise exception 'Solo quien revisa transferencias' using errcode = '42501'; end if;
  if p_estado not in ('pendiente', 'confirmada', 'verificar', 'repetida') then raise exception 'Estado no válido'; end if;
  update public.transferencia set estado = p_estado,
    motivo = coalesce(nullif(trim(p_motivo), ''), case p_estado when 'confirmada' then 'Confirmada a mano.' when 'pendiente' then null else motivo end),
    movimiento_id = case when p_estado = 'confirmada' then movimiento_id else null end,
    revisado_en = now(), revisado_por = public.trf_nombre_usuario()
  where id = p_id;
end $$;

create function public.movimientos_lista(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_revisa_transferencias() then raise exception 'Solo quien revisa transferencias' using errcode = '42501'; end if;
  return jsonb_build_object(
    'movimientos', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'fecha', m.fecha, 'hora', m.hora, 'valor', m.valor, 'descripcion', m.descripcion,
        'referencia', m.referencia, 'fuente', m.fuente, 'transferencia', (select x.id from public.transferencia x where x.movimiento_id = m.id limit 1))
      order by m.fecha desc, m.hora desc nulls last, m.id desc)
      from public.movimiento_banco m where m.fecha between p_desde and p_hasta), '[]'::jsonb),
    'cobertura', coalesce((select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'hasta', c.hasta, 'fuente', c.fuente) order by c.fecha desc)
      from public.movimiento_cobertura c where c.fecha between p_desde and p_hasta), '[]'::jsonb));
end $$;

create function public.transferencias_puede() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enviar', public.app_puede_transferencias(), 'revisar', public.app_revisa_transferencias());
$$;

revoke all on function public.trf_nombre_usuario() from public, anon;
revoke all on function public.transferencia_crear(jsonb, text) from public, anon;
revoke all on function public.transferencias_lista(date, date) from public, anon;
revoke all on function public.transferencia_imagen_get(bigint) from public, anon;
revoke all on function public.movimientos_cargar(jsonb, text, jsonb) from public, anon;
revoke all on function public.transferencias_cruzar_interno(integer) from public, anon, authenticated;
revoke all on function public.transferencias_cruzar(integer) from public, anon;
revoke all on function public.transferencia_decidir(bigint, text, text) from public, anon;
revoke all on function public.movimientos_lista(date, date) from public, anon;
revoke all on function public.transferencias_puede() from public, anon;
grant execute on function public.trf_nombre_usuario() to authenticated;
grant execute on function public.transferencia_crear(jsonb, text) to authenticated;
grant execute on function public.transferencias_lista(date, date) to authenticated;
grant execute on function public.transferencia_imagen_get(bigint) to authenticated;
grant execute on function public.movimientos_cargar(jsonb, text, jsonb) to authenticated;
grant execute on function public.transferencias_cruzar(integer) to authenticated;
grant execute on function public.transferencia_decidir(bigint, text, text) to authenticated;
grant execute on function public.movimientos_lista(date, date) to authenticated;
grant execute on function public.transferencias_puede() to authenticated;
