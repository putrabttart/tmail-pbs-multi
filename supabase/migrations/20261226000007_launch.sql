begin;

alter table public.app_domains add column ready_at timestamptz;

-- Existing ready domains keep their status. Stamp the actual transition after DNS checks.
create function public.stamp_domain_ready() returns trigger language plpgsql set search_path='' as $$
begin
  if new.step <> 'ready' then
    new.ready_at := null;
  elsif tg_op = 'INSERT' then
    new.ready_at := clock_timestamp();
  elsif old.step <> 'ready' then
    new.ready_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger stamp_domain_ready before insert or update of step on public.app_domains
  for each row execute function public.stamp_domain_ready();
revoke all on function public.stamp_domain_ready() from public,anon,authenticated;

alter table public.billing_orders add column payment_reference text
  check(payment_reference is null or (method='static' and payment_reference ~ '^[A-Z0-9][A-Z0-9._/-]{5,79}$'));
create unique index billing_payment_reference on public.billing_orders(payment_reference)
  where payment_reference is not null;

create function public.require_static_payment_reference() returns trigger language plpgsql set search_path='' as $$
begin
  if new.method='static' and new.state='paid' and old.state<>'paid' and new.payment_reference is null then
    raise exception 'Payment reference required';
  end if;
  return new;
end $$;
create trigger require_static_payment_reference before update of state on public.billing_orders
  for each row execute function public.require_static_payment_reference();
revoke all on function public.require_static_payment_reference() from public,anon,authenticated;

create function public.approve_static_payment(p_actor uuid,p_ref text,p_total int,p_reference text)
returns timestamptz language plpgsql set search_path='' as $$
declare site_id uuid; invoice public.billing_orders;
begin
  if not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  if p_reference is null or p_reference !~ '^[A-Z0-9][A-Z0-9._/-]{5,79}$' then raise exception 'Invalid payment reference'; end if;
  select tenant_id into site_id from public.billing_orders where ref=p_ref and method='static';
  if not found then raise exception 'Invalid invoice'; end if;
  -- Same lock order as extend_access, including when a manual grant runs concurrently.
  perform from public.subscriptions where tenant_id=site_id for update;
  select * into strict invoice from public.billing_orders where ref=p_ref and tenant_id=site_id and method='static' for update;
  if invoice.total is distinct from p_total or invoice.state not in ('pending','expired','paid') then raise exception 'Invalid invoice'; end if;
  if invoice.state='paid' then
    if invoice.payment_reference is distinct from p_reference then raise exception 'Already paid'; end if;
    return invoice.valid_until;
  end if;
  update public.billing_orders set payment_reference=p_reference where ref=p_ref;
  return public.extend_access(site_id,invoice.months,p_ref,p_actor);
end $$;
revoke all on function public.approve_static_payment(uuid,text,int,text) from public,anon,authenticated;
grant execute on function public.approve_static_payment(uuid,text,int,text) to service_role;

notify pgrst,'reload schema';
commit;
