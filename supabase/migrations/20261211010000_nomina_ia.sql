-- 🧾 Nómina: lectura automática de novedades (Word, imágenes, pantallazos) con Claude, desde el panel.
-- La API key de Anthropic la pega el dueño en Nómina → Datos y llave; se guarda cifrada en Vault y solo la lee la
-- función nomina-leer.

create function public.nomina_set_ia_key(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño guarda la llave de lectura automática'; end if;
  if coalesce(trim(p_key), '') !~ '^sk-ant-' then raise exception 'La llave de Anthropic empieza por sk-ant-'; end if;
  select id into v_id from vault.secrets where name = 'nomina_anthropic_key';
  if v_id is null then
    perform vault.create_secret(trim(p_key), 'nomina_anthropic_key', 'API key de Anthropic para leer novedades de nómina');
  else
    perform vault.update_secret(v_id, trim(p_key));
  end if;
end $$;

create function public.nomina_borrar_ia_key() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño borra la llave de lectura automática'; end if;
  delete from vault.secrets where name = 'nomina_anthropic_key';
end $$;

create function public.nomina_ia_activa() returns boolean
language sql stable security definer set search_path = '' as $$
select public.app_puede_nomina() and exists (select 1 from vault.secrets where name = 'nomina_anthropic_key');
$$;

create function public.nomina_get_ia_key() returns text
language sql stable security definer set search_path = '' as $$
select decrypted_secret from vault.decrypted_secrets where name = 'nomina_anthropic_key';
$$;

revoke all on function public.nomina_set_ia_key(text) from public, anon;
revoke all on function public.nomina_borrar_ia_key() from public, anon;
revoke all on function public.nomina_ia_activa() from public, anon;
revoke all on function public.nomina_get_ia_key() from public, anon, authenticated;
grant execute on function public.nomina_set_ia_key(text) to authenticated;
grant execute on function public.nomina_borrar_ia_key() to authenticated;
grant execute on function public.nomina_ia_activa() to authenticated;
grant execute on function public.nomina_get_ia_key() to service_role;
