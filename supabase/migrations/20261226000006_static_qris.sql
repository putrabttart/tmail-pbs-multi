begin;
create table public.billing_settings (
  singleton boolean primary key default true check(singleton),
  method text not null check(method in ('static','tokopay')),
  qris text check(length(qris) between 40 and 1200),
  merchant text,
  revision int not null default 1
);
insert into public.billing_settings(method) values ('static');
alter table public.billing_settings enable row level security;
revoke all on public.billing_settings from public,anon,authenticated;
grant select,update on public.billing_settings to service_role;

alter table public.billing_orders add column method text not null default 'tokopay' check(method in ('static','tokopay')),
  add column qris_snapshot text, add column merchant_name text,
  add constraint static_total check(method<>'static' or (total is not null and total-amount between 1 and 999 and merchant_name is not null));
create unique index billing_static_pending_total on public.billing_orders(total) where method='static' and state='pending';
create index billing_static_recent on public.billing_orders(total,created_at) where method='static';

create function public.save_payment_method(p_actor uuid,p_method text,p_qris text,p_merchant text,p_revision int)
returns void language plpgsql set search_path='' as $$
begin
  if not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  update public.billing_settings set method=p_method,qris=coalesce(p_qris,qris),merchant=coalesce(p_merchant,merchant),revision=revision+1
    where singleton and revision=p_revision and (p_method='tokopay' or coalesce(p_qris,qris) is not null);
  if not found then raise exception 'Conflict'; end if;
  insert into public.platform_events(actor,action,detail) values(p_actor,'Pengaturan pembayaran',jsonb_build_object('metode',p_method,'ganti_qris',p_qris is not null));
end $$;

-- Serialize allocation across tenants and packages, including overlapping price ranges.
create function public.prepare_payment() returns trigger language plpgsql set search_path='' as $$
declare cfg public.billing_settings;
begin
  select * into strict cfg from public.billing_settings where singleton for update;
  if cfg.method<>new.method then raise exception 'Method changed'; end if;
  if new.method='static' then
    if cfg.qris is null then raise exception 'QRIS missing'; end if;
    new.qris_snapshot:=cfg.qris;
    new.merchant_name:=cfg.merchant;
    select new.amount+i into new.total from generate_series(1,999) i
      where not exists(select from public.billing_orders b where b.method='static' and b.total=new.amount+i
        and (b.state='pending' or b.created_at>now()-interval '24 hours'))
      order by random() limit 1;
    if new.total is null then raise exception 'No codes'; end if;
  end if;
  return new;
end $$;
create trigger prepare_payment before insert on public.billing_orders for each row execute function public.prepare_payment();

create or replace function public.extend_access(p_site uuid,p_months int,p_ref text,p_actor uuid)
returns timestamptz language plpgsql set search_path='' set timezone='Asia/Jakarta' as $$
declare sub public.subscriptions; invoice public.billing_orders; until_at timestamptz;
begin
  select * into strict sub from public.subscriptions where tenant_id=p_site for update;
  if p_actor is not null and not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  if p_ref is null then
    if p_actor is null then raise exception 'Forbidden'; end if;
    select name,amount into strict invoice.package_name,invoice.amount from public.billing_packages where months=p_months and active for share;
  else
    select * into strict invoice from public.billing_orders where ref=p_ref and tenant_id=p_site and months=p_months for update;
    if (invoice.method='static')<>(p_actor is not null) then raise exception 'Forbidden'; end if;
    if invoice.state='paid' then return invoice.valid_until; end if;
    if invoice.method='static' then invoice.trx:='STATIC-'||p_ref; end if;
    if invoice.trx is null or invoice.total is null or invoice.state='failed' then raise exception 'Invalid invoice'; end if;
  end if;
  if sub.status='active' and sub.period_end is null then raise exception 'Legacy access' using errcode='22023'; end if;
  until_at := greatest(now(),sub.period_end)+make_interval(months=>p_months);
  update public.subscriptions set status='active',plan='pro',period_end=until_at,
    provider=coalesce(invoice.method,'manual'),external_id=invoice.trx where tenant_id=p_site;
  if p_ref is not null then
    update public.billing_orders set state='paid',trx=invoice.trx,paid_at=now(),valid_until=until_at,qr_url=null,pay_url=null,qris_snapshot=null where ref=p_ref;
    insert into public.billing_notices(key,tenant_id,kind,period_end,ref) values('paid-'||p_ref,p_site,'paid',until_at,p_ref);
  end if;
  insert into public.platform_events(tenant_id,actor,action,detail) values(p_site,p_actor,
    case when p_ref is null then 'Perpanjangan manual' when p_actor is null then 'Pembayaran QRIS' else 'Verifikasi QRIS statis' end,
    jsonb_build_object('paket',invoice.package_name,'harga',invoice.amount,'total',invoice.total,'bulan',p_months,'referensi',p_ref,'hingga',until_at));
  return until_at;
end $$;
revoke all on function public.save_payment_method(uuid,text,text,text,int),public.prepare_payment() from public,anon,authenticated;
grant execute on function public.save_payment_method(uuid,text,text,text,int) to service_role;
notify pgrst,'reload schema';
commit;
