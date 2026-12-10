-- 🧾 Nómina: base para liquidar la nómina dentro del panel.
--
-- Quién la ve: el dueño y los empleados a los que el dueño les marque el módulo "nomina" en alguna cuenta.
-- A diferencia de los demás módulos, los socios NO la ven por ser socios: trae salarios y datos de los trabajadores.
--
-- Primer paso: guardar tal cual los datos del módulo de nómina anterior (respaldo en JSON) para no perder nada de
-- lo ya trabajado (nóminas del año traídas de Effi, marcaciones del huellero, lotes de cada quincena, decisiones).
-- Las pantallas de nómina leen de aquí mientras se pasan a tablas propias.

create or replace function public.app_puede_nomina() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_es_owner() or exists (
  select 1 from public.app_permisos p join public.app_usuarios u using (user_id)
  where p.user_id = (select auth.uid()) and u.activo and u.rol = 'empleado' and 'nomina' = any (p.modulos));
$$;
revoke all on function public.app_puede_nomina() from public, anon;
grant execute on function public.app_puede_nomina() to authenticated, service_role;

-- Documentos del módulo anterior, uno por fila, con la misma ruta que tenían (coleccion/doc_id).
create table public.nomina_legado (
  coleccion text not null,
  doc_id text not null,
  data jsonb not null,
  importado_en timestamptz not null default now(),
  importado_por text,
  primary key (coleccion, doc_id)
);
alter table public.nomina_legado enable row level security;
revoke all on public.nomina_legado from public, anon;
grant select on public.nomina_legado to authenticated;
create policy nomina_legado_leer on public.nomina_legado for select to authenticated
using ((select public.app_puede_nomina()));

-- Importar el respaldo: solo el dueño. Recibe un arreglo de {coleccion, id, data} y reemplaza cada documento.
-- Se puede llamar varias veces (por partes); devuelve cuántos documentos guardó en esta llamada.
create function public.nomina_importar_legado(p_docs jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
  d jsonb;
  quien text := (select email from auth.users where id = auth.uid());
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede importar la nómina'; end if;
  if jsonb_typeof(p_docs) <> 'array' then raise exception 'El respaldo debe ser una lista de documentos'; end if;
  for d in select * from jsonb_array_elements(p_docs) loop
    if coalesce(d->>'coleccion', '') = '' or coalesce(d->>'id', '') = '' or jsonb_typeof(d->'data') <> 'object' then
      raise exception 'Documento sin colección, id o datos';
    end if;
    insert into public.nomina_legado (coleccion, doc_id, data, importado_en, importado_por)
    values (d->>'coleccion', d->>'id', d->'data', now(), quien)
    on conflict (coleccion, doc_id) do update
      set data = excluded.data, importado_en = excluded.importado_en, importado_por = excluded.importado_por;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.nomina_importar_legado(jsonb) from public, anon;
grant execute on function public.nomina_importar_legado(jsonb) to authenticated;

-- Resumen de lo importado: cuántos documentos hay por colección y cuándo se subieron.
create function public.nomina_legado_resumen() returns table (coleccion text, documentos bigint, ultimo timestamptz)
language sql stable security definer set search_path = '' as $$
select l.coleccion, count(*), max(l.importado_en) from public.nomina_legado l
where public.app_puede_nomina() group by l.coleccion order by l.coleccion;
$$;
revoke all on function public.nomina_legado_resumen() from public, anon;
grant execute on function public.nomina_legado_resumen() to authenticated;
