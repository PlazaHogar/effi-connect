-- 🛒 Compras: el tablero de órdenes de compra dentro del panel.
--
-- Quién lo ve: el dueño y los empleados a los que el dueño les marque el módulo "compras".
-- Los datos son documentos JSON con la misma ruta que tenían en el tablero anterior (coleccion/id):
-- ordenes, precios, traslados, alertas/ultimo, config/aprobador, config/proveedores, config/topes,
-- config/empresa y notif/<usuario> (lo último que vio cada persona en la campana).
-- El acceso es solo por las funciones de abajo (la tabla no se lee directo).

create or replace function public.app_puede_compras() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_es_owner() or exists (
  select 1 from public.app_permisos p join public.app_usuarios u using (user_id)
  where p.user_id = (select auth.uid()) and u.activo and u.rol = 'empleado' and 'compras' = any (p.modulos));
$$;
revoke all on function public.app_puede_compras() from public, anon;
grant execute on function public.app_puede_compras() to authenticated, service_role;

create table public.compras_doc (
  coleccion text not null,
  doc_id text not null,
  data jsonb not null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default clock_timestamp(),
  primary key (coleccion, doc_id)
);
alter table public.compras_doc enable row level security;
revoke all on public.compras_doc from public, anon;
-- Sin políticas: con RLS nadie lee la tabla directo; todo pasa por las funciones (que revisan app_puede_compras).
grant select on public.compras_doc to authenticated;

-- Ruta del documento: "notif/me" es el de quien llama.
create function public.compras_id(p_col text, p_id text) returns text
language sql stable set search_path = '' as $$
  select case when p_col = 'notif' then (select auth.uid())::text else p_id end;
$$;

create function public.compras_doc_get(p_col text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_compras() then raise exception 'Sin acceso al módulo de compras' using errcode = '42501'; end if;
  return (select data from public.compras_doc where coleccion = p_col and doc_id = public.compras_id(p_col, p_id));
end $$;

-- Lista una colección: [{id, data}], ordenada por un campo numérico del documento.
create function public.compras_doc_list(p_col text, p_orden text default null, p_desc boolean default true, p_limite integer default 1000)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_compras() then raise exception 'Sin acceso al módulo de compras' using errcode = '42501'; end if;
  if p_col = 'notif' then raise exception 'Colección no permitida'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.doc_id, 'data', x.data) order by x.k)
    from (
      select doc_id, data,
        row_number() over (order by
          case when p_orden is null then null when p_desc then -coalesce((data->>p_orden)::numeric, 0) else coalesce((data->>p_orden)::numeric, 0) end,
          doc_id) as k
      from public.compras_doc where coleccion = p_col
    ) x where x.k <= greatest(1, least(coalesce(p_limite, 1000), 5000))
  ), '[]'::jsonb);
end $$;

-- Guarda un documento. p_merge = true actualiza solo los campos enviados (como "update"); false lo reemplaza ("set").
create function public.compras_doc_set(p_col text, p_id text, p_data jsonb, p_merge boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id text := public.compras_id(p_col, p_id);
begin
  if not public.app_puede_compras() then raise exception 'Sin acceso al módulo de compras' using errcode = '42501'; end if;
  if coalesce(p_col, '') !~ '^[a-z_]{1,40}$' or coalesce(v_id, '') = '' or length(v_id) > 120 then raise exception 'Ruta no válida'; end if;
  if jsonb_typeof(p_data) <> 'object' then raise exception 'El documento debe ser un objeto'; end if;
  if p_col = 'config' and v_id in ('aprobador', 'empresa') and not public.app_es_owner() then
    raise exception 'Solo el dueño puede cambiar esto' using errcode = '42501';
  end if;
  if p_merge then
    if not exists (select 1 from public.compras_doc where coleccion = p_col and doc_id = v_id) then
      raise exception 'El documento no existe' using errcode = 'P0002';
    end if;
    update public.compras_doc set data = data || p_data, actualizado_en = clock_timestamp()
    where coleccion = p_col and doc_id = v_id;
  else
    insert into public.compras_doc (coleccion, doc_id, data) values (p_col, v_id, p_data)
    on conflict (coleccion, doc_id) do update set data = excluded.data, actualizado_en = clock_timestamp();
  end if;
  return jsonb_build_object('id', v_id);
end $$;

-- Crea un documento con id nuevo.
create function public.compras_doc_add(p_col text, p_data jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
begin
  perform public.compras_doc_set(p_col, v_id, p_data, false);
  return v_id;
end $$;

-- Para saber qué cambió: la última modificación de cada colección (y la del documento propio de notif).
create function public.compras_cambios() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_compras() then raise exception 'Sin acceso al módulo de compras' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_object_agg(coleccion, extract(epoch from m) * 1000)
    from (
      select coleccion, max(actualizado_en) m from public.compras_doc
      where coleccion <> 'notif' or doc_id = (select auth.uid())::text
      group by coleccion
    ) x
  ), '{}'::jsonb);
end $$;

-- Nombres para el historial: usuarios del panel con el módulo (y los nombres del tablero anterior, en config/nombres).
create function public.compras_usuarios() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_compras() then raise exception 'Sin acceso al módulo de compras' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', u.user_id::text, 'name', coalesce(nullif(u.nombre, ''), u.email), 'owner', u.rol = 'owner'))
    from public.app_usuarios u
    where u.activo and (u.rol = 'owner' or exists (
      select 1 from public.app_permisos p where p.user_id = u.user_id and 'compras' = any (p.modulos)))
  ), '[]'::jsonb) || coalesce((
    select jsonb_agg(jsonb_build_object('id', e.key, 'name', e.value #>> '{}', 'owner', false))
    from public.compras_doc d, jsonb_each(d.data) e
    where d.coleccion = 'config' and d.doc_id = 'nombres'
  ), '[]'::jsonb);
end $$;

-- Traer el tablero anterior: solo el dueño. Recibe [{coleccion, id, data}] y reemplaza cada documento.
create function public.compras_importar(p_docs jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
  d jsonb;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede importar' using errcode = '42501'; end if;
  if jsonb_typeof(p_docs) <> 'array' then raise exception 'El respaldo debe ser una lista de documentos'; end if;
  for d in select * from jsonb_array_elements(p_docs) loop
    if coalesce(d->>'coleccion', '') !~ '^[a-z_]{1,40}$' or coalesce(d->>'id', '') = '' or jsonb_typeof(d->'data') <> 'object' then
      raise exception 'Documento sin colección, id o datos';
    end if;
    insert into public.compras_doc (coleccion, doc_id, data) values (d->>'coleccion', d->>'id', d->'data')
    on conflict (coleccion, doc_id) do update set data = excluded.data, actualizado_en = clock_timestamp();
    n := n + 1;
  end loop;
  return n;
end $$;

create function public.compras_resumen() returns table (coleccion text, documentos bigint, actualizado timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño' using errcode = '42501'; end if;
  return query select c.coleccion, count(*), max(c.actualizado_en) from public.compras_doc c
    where c.coleccion <> 'notif' group by c.coleccion order by c.coleccion;
end $$;

revoke all on function public.compras_id(text, text) from public, anon;
revoke all on function public.compras_doc_get(text, text) from public, anon;
revoke all on function public.compras_doc_list(text, text, boolean, integer) from public, anon;
revoke all on function public.compras_doc_set(text, text, jsonb, boolean) from public, anon;
revoke all on function public.compras_doc_add(text, jsonb) from public, anon;
revoke all on function public.compras_cambios() from public, anon;
revoke all on function public.compras_usuarios() from public, anon;
revoke all on function public.compras_importar(jsonb) from public, anon;
revoke all on function public.compras_resumen() from public, anon;
grant execute on function public.compras_id(text, text) to authenticated;
grant execute on function public.compras_doc_get(text, text) to authenticated;
grant execute on function public.compras_doc_list(text, text, boolean, integer) to authenticated;
grant execute on function public.compras_doc_set(text, text, jsonb, boolean) to authenticated;
grant execute on function public.compras_doc_add(text, jsonb) to authenticated;
grant execute on function public.compras_cambios() to authenticated;
grant execute on function public.compras_usuarios() to authenticated;
grant execute on function public.compras_importar(jsonb) to authenticated;
grant execute on function public.compras_resumen() to authenticated;
