begin;
-- Existing active subscriptions keep their original terms. Only new sites start unpaid.
alter table public.subscriptions alter column status set default 'expired';
alter table public.subscriptions alter column plan set default 'pro';
create table public.billing_orders (
  ref text primary key default ('TM'||replace(gen_random_uuid()::text,'-','')),
  tenant_id uuid not null references public.tenants,
  months int not null check(months in (1,3,6)),
  amount int generated always as (months*50000) stored,
  total int check(total>=amount), trx text unique, qr_url text, pay_url text,
  state text not null default 'pending' check(state in ('pending','paid','failed','expired')),
  created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '30 minutes',
  checked_at timestamptz, paid_at timestamptz, valid_until timestamptz,
  check(state<>'paid' or (trx is not null and total is not null and paid_at is not null and valid_until is not null))
);
create unique index billing_one_pending on public.billing_orders(tenant_id) where state='pending';
create index billing_history on public.billing_orders(tenant_id,created_at desc);
create index billing_checks on public.billing_orders(checked_at nulls first) where state in ('pending','expired');
create table public.billing_notices (
  key text primary key, tenant_id uuid not null references public.tenants,
  kind text not null check(kind in ('paid','reminder','expired')), period_end timestamptz not null,
  ref text references public.billing_orders, created_at timestamptz default now(),
  retry_at timestamptz default now(), sent_at timestamptz
);
alter table public.billing_orders enable row level security;
alter table public.billing_notices enable row level security;
revoke all on public.billing_orders,public.billing_notices from public,anon,authenticated;
grant select,insert,update on public.billing_orders,public.billing_notices to service_role;
grant delete on public.billing_notices to service_role;

-- Serialize settlement, manual grants and renewals on the subscription, even for distinct orders.
create function public.extend_access(p_site uuid,p_months int,p_ref text,p_actor uuid)
returns timestamptz language plpgsql set search_path='' set timezone='Asia/Jakarta' as $$
declare sub public.subscriptions; invoice public.billing_orders; until_at timestamptz;
begin
  if p_months is null or p_months not in (1,3,6) then raise exception 'Invalid duration' using errcode='22023'; end if;
  select * into strict sub from public.subscriptions where tenant_id=p_site for update;
  if p_actor is not null then
    if p_ref is not null or not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  else
    select * into strict invoice from public.billing_orders where ref=p_ref and tenant_id=p_site and months=p_months for update;
    if invoice.state='paid' then return invoice.valid_until; end if;
    if invoice.trx is null or invoice.total is null or invoice.state='failed' then raise exception 'Invalid invoice'; end if;
  end if;
  if sub.status='active' and sub.period_end is null then raise exception 'Legacy access' using errcode='22023'; end if;
  until_at := greatest(now(),sub.period_end)+make_interval(months=>p_months);
  update public.subscriptions set status='active',plan='pro',period_end=until_at,
    provider=case when p_actor is null then 'tokopay' else 'manual' end, external_id=invoice.trx where tenant_id=p_site;
  if p_actor is null then
    update public.billing_orders set state='paid',paid_at=now(),valid_until=until_at,qr_url=null,pay_url=null where ref=p_ref;
    insert into public.billing_notices(key,tenant_id,kind,period_end,ref) values('paid-'||p_ref,p_site,'paid',until_at,p_ref);
  end if;
  insert into public.platform_events(tenant_id,actor,action,detail) values(p_site,p_actor,
    case when p_actor is null then 'Pembayaran QRIS' else 'Perpanjangan manual' end,
    jsonb_build_object('bulan',p_months,'referensi',p_ref,'hingga',until_at));
  return until_at;
end $$;

create function public.billing_maintenance() returns void language plpgsql set search_path='' as $$
begin
  update public.billing_orders set state='expired',qr_url=null,pay_url=null where state='pending' and expires_at<=now();
  update public.subscriptions set status='expired' where status<>'expired' and period_end<=now();
  insert into public.billing_notices(key,tenant_id,kind,period_end)
    select tenant_id::text||'-'||extract(epoch from period_end)::text||'-'||status,tenant_id,
      case when status='expired' then 'expired' else 'reminder' end,period_end
    from public.subscriptions where period_end between now()-interval '1 day' and now()+interval '3 days'
    on conflict do nothing;
end $$;
revoke all on function public.extend_access(uuid,int,text,uuid),public.billing_maintenance() from public,anon,authenticated;
grant execute on function public.extend_access(uuid,int,text,uuid),public.billing_maintenance() to service_role;
notify pgrst,'reload schema';
commit;
