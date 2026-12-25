begin;
create function public.rotate_partner_key(p_tenant uuid,p_old text,p_new text,p_prefix text,p_hash text)
returns void language plpgsql set search_path='' as $$
declare previous public.app_api_keys;
begin
  update public.app_api_keys set revoked_at=now(),updated_at=now()
    where tenant_id=p_tenant and id=p_old and revoked_at is null returning * into previous;
  if not found then raise exception 'Key already revoked' using errcode='23514'; end if;
  insert into public.app_api_keys(tenant_id,id,name,key_prefix,key_hash,scopes,rate_limit_per_min,
    allowed_ips,allowed_domains,expires_at,created_at,updated_at)
  values(p_tenant,p_new,previous.name,p_prefix,p_hash,previous.scopes,previous.rate_limit_per_min,
    previous.allowed_ips,previous.allowed_domains,previous.expires_at,now(),now());
end $$;
revoke execute on function public.rotate_partner_key(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.rotate_partner_key(uuid,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
