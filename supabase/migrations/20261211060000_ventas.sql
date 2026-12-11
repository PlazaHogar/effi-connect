-- 📈 Ventas: tablero de ventas en línea con Effi (sedes, asesoras, productos, cotizaciones, presupuesto y proyección).
--
-- Quién lo ve: el dueño y los empleados a los que el dueño les marque el módulo "ventas".
-- Las cifras se traen en vivo de Effi (función ventas-effi). Aquí solo se guardan los presupuestos mensuales por sede
-- y las metas por asesora (documento "presupuesto-AAAA") y los datos de la empresa ("empresa").

create or replace function public.app_puede_ventas() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_es_owner() or exists (
  select 1 from public.app_permisos p join public.app_usuarios u using (user_id)
  where p.user_id = (select auth.uid()) and u.activo and u.rol = 'empleado' and 'ventas' = any (p.modulos));
$$;
revoke all on function public.app_puede_ventas() from public, anon;
grant execute on function public.app_puede_ventas() to authenticated, service_role;

create table public.ventas_doc (
  doc_id text primary key,
  data jsonb not null,
  actualizado_en timestamptz not null default now(),
  actualizado_por text
);
alter table public.ventas_doc enable row level security;
revoke all on public.ventas_doc from public, anon;
-- Sin políticas: nadie lee la tabla directo; todo pasa por las funciones (que revisan app_puede_ventas).
grant select on public.ventas_doc to authenticated;

create function public.ventas_doc_get(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_ventas() then raise exception 'Sin acceso al módulo de ventas' using errcode = '42501'; end if;
  return (select jsonb_build_object('data', data, 'actualizado_en', actualizado_en, 'actualizado_por', actualizado_por)
          from public.ventas_doc where doc_id = p_id);
end $$;

create function public.ventas_doc_set(p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_puede_ventas() then raise exception 'Sin acceso al módulo de ventas' using errcode = '42501'; end if;
  if coalesce(p_id, '') !~ '^presupuesto-\d{4}$' then raise exception 'Solo se pueden guardar presupuestos'; end if;
  if jsonb_typeof(p_data) <> 'object' then raise exception 'El presupuesto debe ser un objeto'; end if;
  insert into public.ventas_doc (doc_id, data, actualizado_en, actualizado_por)
  values (p_id, p_data, now(), (select coalesce(nullif(nombre, ''), email) from public.app_usuarios where user_id = auth.uid()))
  on conflict (doc_id) do update set data = excluded.data, actualizado_en = excluded.actualizado_en, actualizado_por = excluded.actualizado_por;
end $$;

-- Carga inicial (presupuestos y datos de la empresa): solo el dueño. Recibe [{id, data}].
create function public.ventas_importar(p_docs jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
  d jsonb;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede importar' using errcode = '42501'; end if;
  for d in select * from jsonb_array_elements(p_docs) loop
    if coalesce(d->>'id', '') = '' or jsonb_typeof(d->'data') <> 'object' then raise exception 'Documento sin id o datos'; end if;
    insert into public.ventas_doc (doc_id, data) values (d->>'id', d->'data')
    on conflict (doc_id) do update set data = excluded.data, actualizado_en = now();
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.ventas_doc_get(text) from public, anon;
revoke all on function public.ventas_doc_set(text, jsonb) from public, anon;
revoke all on function public.ventas_importar(jsonb) from public, anon;
grant execute on function public.ventas_doc_get(text) to authenticated;
grant execute on function public.ventas_doc_set(text, jsonb) to authenticated;
grant execute on function public.ventas_importar(jsonb) to authenticated;
