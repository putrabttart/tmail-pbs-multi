begin;
create table public.billing_packages (
  months int primary key check (months between 1 and 36),
  name text not null check (length(btrim(name)) between 1 and 48),
  amount int not null check (amount between 1000 and 10000000),
  active boolean not null default true,
  revision int not null default 1
);
insert into public.billing_packages(months,name,amount) values
  (1,'Bulanan',50000),(3,'Triwulan',150000),(6,'Semester',300000);
alter table public.billing_packages enable row level security;
revoke all on public.billing_packages from public,anon,authenticated;
grant select,insert,update on public.billing_packages to service_role;

create function public.save_package(p_actor uuid,p_months int,p_name text,p_amount int,p_active boolean,p_revision int)
returns void language plpgsql set search_path='' as $$
declare prior public.billing_packages;
begin
  if not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  -- Serialize catalog changes so concurrent edits cannot disable the last package.
  lock table public.billing_packages in share row exclusive mode;
  select * into prior from public.billing_packages where months=p_months;
  if coalesce(prior.revision,0) is distinct from p_revision then raise exception 'Conflict'; end if;
  if not p_active and not exists(select from public.billing_packages where active and months<>p_months) then
    raise exception 'Last package';
  end if;
  insert into public.billing_packages(months,name,amount,active) values(p_months,btrim(p_name),p_amount,p_active)
    on conflict(months) do update set name=excluded.name,amount=excluded.amount,active=excluded.active,revision=prior.revision+1;
  insert into public.platform_events(actor,action,detail) values(p_actor,'Perubahan paket Pro',
    jsonb_build_object('paket',p_name,'bulan',p_months,'harga lama',prior.amount,'harga',p_amount,'aktif',p_active));
end $$;
revoke all on function public.save_package(uuid,int,text,int,boolean,int) from public,anon,authenticated;
grant execute on function public.save_package(uuid,int,text,int,boolean,int) to service_role;

alter table public.billing_orders alter column amount drop expression,
  alter column amount set not null, drop constraint billing_orders_months_check,
  add constraint billing_orders_months_check check(months between 1 and 36),
  add column package_name text not null default 'TMail Pro';

-- Lock the selected price until the invoice is inserted. An old browser must reconfirm changes.
create function public.snapshot_package() returns trigger language plpgsql set search_path='' as $$
declare package public.billing_packages;
begin
  select * into package from public.billing_packages where months=new.months and active for share;
  if not found or new.amount is distinct from package.amount or new.package_name is distinct from package.name then
    raise exception 'Package changed';
  end if;
  return new;
end $$;
create trigger snapshot_package before insert on public.billing_orders for each row execute function public.snapshot_package();

create or replace function public.extend_access(p_site uuid,p_months int,p_ref text,p_actor uuid)
returns timestamptz language plpgsql set search_path='' set timezone='Asia/Jakarta' as $$
declare sub public.subscriptions; invoice public.billing_orders; until_at timestamptz;
begin
  select * into strict sub from public.subscriptions where tenant_id=p_site for update;
  if p_actor is not null then
    if p_ref is not null or not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
    select name,amount into strict invoice.package_name,invoice.amount from public.billing_packages where months=p_months and active for share;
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
    jsonb_build_object('paket',invoice.package_name,'harga',invoice.amount,'bulan',p_months,'referensi',p_ref,'hingga',until_at));
  return until_at;
end $$;
notify pgrst,'reload schema';
commit;
