-- Zelle para clientes de Estados Unidos. El número NO va aquí: se guarda en Master → Ajustes.
create table if not exists public.pagos_privados (
  id boolean primary key default true check (id),
  zelle_number text, zelle_name text, zelle_on boolean not null default true,
  updated_at timestamptz not null default now());
alter table public.pagos_privados enable row level security;
revoke all on public.pagos_privados from anon;
create policy "master ve pagos privados" on public.pagos_privados for select to authenticated using (private.is_master());
create policy "master crea pagos privados" on public.pagos_privados for insert to authenticated with check (private.is_master());
create policy "master edita pagos privados" on public.pagos_privados for update to authenticated using (private.is_master()) with check (private.is_master());

alter table public.orders add column if not exists pay_via text;
comment on column public.orders.pay_via is 'zelle = el cliente pagó por Zelle (payment_method sigue en transferencia).';

create or replace function public.zelle_info(p_token uuid, p_us boolean default false)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('number', z.zelle_number, 'name', z.zelle_name, 'code', o.code,
    'total', case when o.group_id is null then o.total else (select sum(g.total) from public.orders g where g.group_id = o.group_id and g.status <> 'cancelado') end)
  from public.orders o cross join public.pagos_privados z
  where o.tracking_token = p_token and o.status = 'pendiente_pago' and o.payment_status in ('pendiente','fallido')
    and z.zelle_on and coalesce(z.zelle_number, '') <> ''
    and (o.customer_phone like '+1%' or p_us);
$$;
create or replace function public.zelle_marca(p_token uuid, p_on boolean)
returns void language sql security definer set search_path to 'public' as $$
  update public.orders o set pay_via = case when p_on then 'zelle' end
  from public.orders x where x.tracking_token = p_token and x.status = 'pendiente_pago'
    and (o.id = x.id or (x.group_id is not null and o.group_id = x.group_id)) and o.status = 'pendiente_pago';
$$;
revoke all on function public.zelle_info(uuid, boolean), public.zelle_marca(uuid, boolean) from public;
grant execute on function public.zelle_info(uuid, boolean), public.zelle_marca(uuid, boolean) to anon, authenticated;
