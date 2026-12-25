begin;
-- Auth users are deliberately not readable by the PostgREST service role.
alter view public.site_directory set (security_invoker=false);
create table public.owner_sessions (
 digest text primary key, tenant_id uuid not null references public.tenants,
 user_id uuid not null references auth.users, expires_at timestamptz not null default now()+interval '8 hours'
);
alter table public.owner_sessions enable row level security;
revoke all on public.owner_sessions from public,anon,authenticated;
grant all on public.owner_sessions to service_role;
create function public.exchange_ticket(p_digest text,p_site uuid,p_session text) returns boolean
language plpgsql set search_path='' as $$
declare ticket public.login_tickets;
begin
  delete from public.login_tickets where digest=p_digest and tenant_id=p_site and expires_at>now() returning * into ticket;
  if not found then return false; end if;
  insert into public.owner_sessions(digest,tenant_id,user_id) values(p_session,p_site,ticket.user_id);
  delete from public.login_tickets where expires_at<now();
  delete from public.owner_sessions where expires_at<now();
  return true;
end $$;
revoke execute on function public.exchange_ticket(text,uuid,text) from public,anon,authenticated;
grant execute on function public.exchange_ticket(text,uuid,text) to service_role;
alter table public.app_domains add column rule_id text, add column record_id text,
 add column lease_until timestamptz, add column leased_by uuid,add column retries int default 0;
create index domain_queue on public.app_domains(step,checked_at);
create table public.request_limits (bucket text primary key, used int not null, until_at timestamptz not null);
alter table public.request_limits enable row level security;
revoke all on public.request_limits from public,anon,authenticated;
grant all on public.request_limits to service_role;
create function public.take_request(p_bucket text,p_max int) returns boolean language plpgsql set search_path='' as $$
declare attempts int;
begin
  insert into public.request_limits as r values(p_bucket,1,now()+interval '1 minute')
    on conflict(bucket) do update set used=case when r.until_at<now() then 1 else r.used+1 end,
    until_at=case when r.until_at<now() then now()+interval '1 minute' else r.until_at end returning used into attempts;
  if random()<0.01 then delete from public.request_limits where until_at<now(); end if;
  return attempts<=p_max;
end $$;
revoke execute on function public.take_request(text,int) from public,anon,authenticated;
grant execute on function public.take_request(text,int) to service_role;
notify pgrst,'reload schema';
commit;
