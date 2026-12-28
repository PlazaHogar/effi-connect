-- 💵 Cuadre de cajas: cuadre diario de cada caja de las sedes contra los movimientos de efectivo de Effi.
--
-- Quién lo ve: el dueño y los empleados a los que el dueño les marque el módulo "caja".
-- Los movimientos se traen en vivo de Effi (función caja-effi, trazabilidad de dinero). Aquí se guarda lo que Effi
-- no sabe: el efectivo contado, la base, las novedades que anotan las cajeras (gastos, devoluciones, domicilios),
-- los cambios de cajera y el resultado ("cuadre-AAAA-MM-DD-<sucursal>-<caja>"), y los ajustes ("config").

create or replace function public.app_puede_caja() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_es_owner() or exists (
  select 1 from public.app_permisos p join public.app_usuarios u using (user_id)
  where p.user_id = (select auth.uid()) and u.activo and u.rol = 'empleado' and 'caja' = any (p.modulos));
$$;
revoke all on function public.app_puede_caja() from public, anon;
grant execute on function public.app_puede_caja() to authenticated, service_role;

create table public.caja_doc (
  doc_id text primary key,
  fecha date,
  data jsonb not null,
  actualizado_en timestamptz not null default now(),
  actualizado_por text
);
create index caja_doc_fecha on public.caja_doc (fecha);
alter table public.caja_doc enable row level security;
revoke all on public.caja_doc from public, anon;
-- Sin políticas: nadie lee la tabla directo; todo pasa por las funciones (que revisan app_puede_caja).
grant select on public.caja_doc to authenticated;

create function public.caja_doc_get(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_caja() then raise exception 'Sin acceso al cuadre de cajas' using errcode = '42501'; end if;
  return (select jsonb_build_object('data', data, 'actualizado_en', actualizado_en, 'actualizado_por', actualizado_por)
          from public.caja_doc where doc_id = p_id);
end $$;

create function public.caja_doc_set(p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f date;
begin
  if not public.app_puede_caja() then raise exception 'Sin acceso al cuadre de cajas' using errcode = '42501'; end if;
  if coalesce(p_id, '') !~ '^(config|cuadre-\d{4}-\d{2}-\d{2}-\d+-\d+)$' then raise exception 'Documento no permitido'; end if;
  if jsonb_typeof(p_data) <> 'object' then raise exception 'Los datos deben ser un objeto'; end if;
  if p_id like 'cuadre-%' then f := substr(p_id, 8, 10)::date; end if;
  insert into public.caja_doc (doc_id, fecha, data, actualizado_en, actualizado_por)
  values (p_id, f, p_data, now(), (select coalesce(nullif(nombre, ''), email) from public.app_usuarios where user_id = auth.uid()))
  on conflict (doc_id) do update set data = excluded.data, fecha = excluded.fecha, actualizado_en = excluded.actualizado_en, actualizado_por = excluded.actualizado_por;
end $$;

-- Cuadres guardados entre dos fechas (historial).
create function public.caja_cuadres(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_caja() then raise exception 'Sin acceso al cuadre de cajas' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', doc_id, 'fecha', fecha, 'data', data, 'actualizado_en', actualizado_en, 'actualizado_por', actualizado_por) order by fecha desc, doc_id)
                   from public.caja_doc where fecha between p_desde and p_hasta), '[]'::jsonb);
end $$;

revoke all on function public.caja_doc_get(text) from public, anon;
revoke all on function public.caja_doc_set(text, jsonb) from public, anon;
revoke all on function public.caja_cuadres(date, date) from public, anon;
grant execute on function public.caja_doc_get(text) to authenticated;
grant execute on function public.caja_doc_set(text, jsonb) to authenticated;
grant execute on function public.caja_cuadres(date, date) to authenticated;
