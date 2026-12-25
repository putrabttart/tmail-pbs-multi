begin;
-- Binding and address must appear together: the public inbox cannot read a partner address.
create function public.reserve_partner_alias(p_tenant uuid,p_address text,p_key text,p_ref text,p_expires timestamptz)
returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.app_api_keys where tenant_id=p_tenant and id=p_key and revoked_at is null
    and (expires_at is null or expires_at>now()) for share;
  if not found then raise exception 'Inactive API key' using errcode='42501'; end if;
  insert into public.app_aliases(tenant_id,address) values(p_tenant,p_address);
  insert into public.app_partner_aliases(tenant_id,alias,key_id,external_ref,created_at,expires_at,last_accessed_at)
    values(p_tenant,p_address,p_key,p_ref,now(),p_expires,now());
end $$;
revoke execute on function public.reserve_partner_alias(uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.reserve_partner_alias(uuid,text,text,text,timestamptz) to service_role;
create index if not exists expiring_sessions on public.owner_sessions(expires_at);
create index if not exists recent_aliases on public.app_aliases(tenant_id,created_at desc);
create index if not exists domain_lookup on public.app_domains(name) where active or web_ready;
notify pgrst,'reload schema';
commit;
