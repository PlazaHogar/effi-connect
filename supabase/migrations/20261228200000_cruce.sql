-- 🤝 Cruce de cliente: liquidación periódica con un cliente que lleva mercancía a crédito y entrega dinero
-- (mercancía de Effi − devoluciones − descuentos especiales − descuento general − dinero entregado).
--
-- Quién lo ve: el dueño y los empleados a los que el dueño les marque el módulo "cruce".
-- La mercancía se trae en vivo de Effi (función cruce-effi). Aquí se guardan los datos del cliente ("cliente"),
-- los acuerdos de descuento ("descuentos"), las entregas de dinero por año ("entregas-AAAA") y los ajustes del año
-- ("config-AAAA"). Nada de esto va en el código: vive solo en la base de datos.

create or replace function public.app_puede_cruce() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_es_owner() or exists (
  select 1 from public.app_permisos p join public.app_usuarios u using (user_id)
  where p.user_id = (select auth.uid()) and u.activo and u.rol = 'empleado' and 'cruce' = any (p.modulos));
$$;
revoke all on function public.app_puede_cruce() from public, anon;
grant execute on function public.app_puede_cruce() to authenticated, service_role;

create table public.cruce_doc (
  doc_id text primary key,
  data jsonb not null,
  actualizado_en timestamptz not null default now(),
  actualizado_por text
);
alter table public.cruce_doc enable row level security;
revoke all on public.cruce_doc from public, anon;
-- Sin políticas: nadie lee la tabla directo; todo pasa por las funciones (que revisan app_puede_cruce).
grant select on public.cruce_doc to authenticated;

create function public.cruce_doc_get(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_puede_cruce() then raise exception 'Sin acceso al módulo de cruce' using errcode = '42501'; end if;
  return (select jsonb_build_object('data', data, 'actualizado_en', actualizado_en, 'actualizado_por', actualizado_por)
          from public.cruce_doc where doc_id = p_id);
end $$;

create function public.cruce_doc_set(p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_puede_cruce() then raise exception 'Sin acceso al módulo de cruce' using errcode = '42501'; end if;
  if coalesce(p_id, '') !~ '^(cliente|descuentos|entregas-\d{4}|config-\d{4})$' then raise exception 'Documento no permitido'; end if;
  if jsonb_typeof(p_data) <> 'object' then raise exception 'Los datos deben ser un objeto'; end if;
  insert into public.cruce_doc (doc_id, data, actualizado_en, actualizado_por)
  values (p_id, p_data, now(), (select coalesce(nullif(nombre, ''), email) from public.app_usuarios where user_id = auth.uid()))
  on conflict (doc_id) do update set data = excluded.data, actualizado_en = excluded.actualizado_en, actualizado_por = excluded.actualizado_por;
end $$;

revoke all on function public.cruce_doc_get(text) from public, anon;
revoke all on function public.cruce_doc_set(text, jsonb) from public, anon;
grant execute on function public.cruce_doc_get(text) to authenticated;
grant execute on function public.cruce_doc_set(text, jsonb) to authenticated;
