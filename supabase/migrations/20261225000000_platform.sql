begin;
create table public.plans (
  code text primary key, domain_limit int not null check(domain_limit between 1 and 100),
  partner_api boolean not null default true
);
insert into public.plans values ('free',3,true),('pro',25,true);
create table public.tenants (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null unique references auth.users(id),
  slug text not null unique check(slug ~ '^[a-z][a-z0-9-]{1,28}[a-z0-9]$' and slug not in ('admin','console','api','www','app','mail','login','register','support','status','auth','billing','smtp','www2','cdn','webmail')),
  status text not null default 'active' check(status in ('active','suspended')),
  created_at timestamptz not null default now()
);
create table public.platform_admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.subscriptions (
  tenant_id uuid primary key references public.tenants, plan text not null default 'free' references public.plans,
  status text not null default 'active' check(status in ('active','grace','expired')),
  provider text, external_id text, period_end timestamptz, unique(provider,external_id)
);
create table public.platform_events (
  id bigint generated always as identity primary key, tenant_id uuid references public.tenants,
  actor uuid, action text not null, detail jsonb, created_at timestamptz default now()
);
create table public.login_tickets (
  digest text primary key, tenant_id uuid not null references public.tenants, user_id uuid not null references auth.users,
  expires_at timestamptz not null default now()+interval '60 seconds'
);
create function public.create_site(p_owner uuid,p_slug text) returns public.tenants
language plpgsql set search_path='' as $$
declare site public.tenants;
begin
  insert into public.tenants(owner_id,slug) values(p_owner,p_slug)
    on conflict(owner_id) do update set owner_id=excluded.owner_id returning * into site;
  insert into public.subscriptions(tenant_id) values(site.id) on conflict do nothing;
  return site;
end $$;
create function public.manage_site(p_id uuid,p_actor uuid,p_status text,p_plan text) returns void
language plpgsql set search_path='' as $$
begin
  if not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  update public.tenants set status=p_status where id=p_id;
  update public.subscriptions set plan=p_plan where tenant_id=p_id;
  insert into public.platform_events(tenant_id,actor,action,detail) values(p_id,p_actor,'manage',jsonb_build_object('status',p_status,'plan',p_plan));
end $$;
create table public.app_domains (
  tenant_id uuid not null references public.tenants, name text not null, primary key(tenant_id,name),
  created_at timestamptz default now(), active boolean not null default false,
  purpose text not null check(purpose in ('email','web','both')),
  verification text not null default gen_random_uuid()::text, verified_at timestamptz,
  zone_id text, nameservers jsonb, web_ready boolean not null default false,
  step text not null default 'verify', last_error text, checked_at timestamptz,
  check(not active or (verified_at is not null and purpose <> 'web' and step='ready')),
  check(not web_ready or (verified_at is not null and purpose <> 'email'))
);
create unique index claimed_domain on public.app_domains(name) where verified_at is not null;
create function public.limit_domains() returns trigger language plpgsql set search_path='' as $$
declare quota int;
begin
  perform 1 from public.tenants where id=new.tenant_id for update;
  select p.domain_limit into quota from public.subscriptions s join public.plans p on s.plan=p.code where s.tenant_id=new.tenant_id;
  if (select count(*) from public.app_domains where tenant_id=new.tenant_id)>=coalesce(quota,0) then raise exception 'Domain limit'; end if;
  return new;
end $$;
create trigger domain_limit before insert on public.app_domains for each row execute function public.limit_domains();
create table public.app_kv (tenant_id uuid references public.tenants, key text, value jsonb, updated_at timestamptz, primary key(tenant_id,key));
create table public.app_aliases (
  tenant_id uuid references public.tenants, address text, primary key(tenant_id,address), created_at timestamptz default now(),
  last_used_at timestamptz, hits int default 0, active boolean not null default true, pin_hash text, filter_config jsonb default '{}'
);
create table public.app_messages (
  tenant_id uuid references public.tenants, id text, primary key(tenant_id,id), alias text not null,
  foreign key(tenant_id,alias) references public.app_aliases(tenant_id,address),
  from_email text,to_email text,subject text,date timestamptz,snippet text,body_text text,body_html text,raw text,
  headers jsonb,source text,created_at timestamptz default now()
);
create index messages_inbox on public.app_messages(tenant_id,alias,created_at desc);
create index messages_recent on public.app_messages(tenant_id,created_at desc);
create table public.app_logs (tenant_id uuid references public.tenants,id text,primary key(tenant_id,id),alias text,from_email text,subject text,date text,snippet text,last_seen_at timestamptz);
create table public.app_audit (tenant_id uuid not null references public.tenants,id bigint generated always as identity primary key,timestamp timestamptz,action text,ip text,user_agent text,meta jsonb);
create table public.app_api_keys (
  tenant_id uuid references public.tenants,id text,primary key(tenant_id,id),name text,key_prefix text,key_hash text unique,
  scopes jsonb,rate_limit_per_min int,allowed_ips jsonb,allowed_domains jsonb,expires_at timestamptz,revoked_at timestamptz,
  created_at timestamptz,updated_at timestamptz,last_used_at timestamptz
);
create table public.app_partner_aliases (
  tenant_id uuid references public.tenants,alias text,primary key(tenant_id,alias),key_id text not null,external_ref text,
  created_at timestamptz,expires_at timestamptz,last_accessed_at timestamptz,
  foreign key(tenant_id,key_id) references public.app_api_keys(tenant_id,id)
);
create table public.app_partner_access_logs (tenant_id uuid not null references public.tenants,id bigint generated always as identity primary key,timestamp timestamptz,key_id text,alias text,route text,status int,ip text,meta jsonb);
create view public.site_directory with (security_invoker=true) as
 select t.*,u.email,s.plan,s.status as billing_status,p.domain_limit,p.partner_api,
 (select count(*) from public.app_aliases a where a.tenant_id=t.id) as aliases,
 (select count(*) from public.app_messages m where m.tenant_id=t.id) as messages
 from public.tenants t join auth.users u on u.id=t.owner_id join public.subscriptions s on s.tenant_id=t.id join public.plans p on p.code=s.plan;
do $$ declare item text;
begin
  foreach item in array array['tenants','plans','subscriptions','platform_admins','platform_events','login_tickets','app_kv','app_domains','app_aliases','app_messages','app_logs','app_audit','app_api_keys','app_partner_aliases','app_partner_access_logs'] loop
    execute format('alter table public.%I enable row level security',item);
    execute format('revoke all on public.%I from public,anon,authenticated',item);
    execute format('grant all on public.%I to service_role',item);
  end loop;
end $$;
revoke all on public.site_directory from public,anon,authenticated;
grant select on public.site_directory to service_role;
revoke execute on function public.create_site(uuid,text),public.manage_site(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_site(uuid,text),public.manage_site(uuid,uuid,text,text) to service_role;
notify pgrst,'reload schema';
commit;
