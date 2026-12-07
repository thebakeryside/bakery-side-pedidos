-- Lanzamiento de una lata nueva (6 dic 2026; primero: Cracked Franuí).
-- Las primeras N latas van a precio de lanzamiento (web y WhatsApp, mismo tope). La base cuenta las vendidas
-- y, al llegar a N, pone sola el precio normal y la descripción final; la franja de la web queda 7 días como «Nuevo».
-- Las latas a precio de lanzamiento NO suman a Mil latitas.
create table if not exists public.launches (
  id bigint generated always as identity primary key,
  product_id bigint not null unique references public.products(id),
  promo_price numeric(10,2) not null,
  regular_price numeric(10,2) not null,
  promo_qty int not null default 10,
  start_at timestamptz,               -- NULL hasta que llega la foto/video y se activa
  promo_ended_at timestamptz,
  nuevo_days int not null default 7,
  nuevo_until timestamptz,
  promo_desc text,
  final_desc text,
  video_url text,
  created_at timestamptz not null default now()
);
alter table public.launches enable row level security;
drop policy if exists "todos ven lanzamientos" on public.launches;
create policy "todos ven lanzamientos" on public.launches for select using (true);
drop policy if exists "master lanzamientos" on public.launches;
create policy "master lanzamientos" on public.launches for all using (private.is_master()) with check (private.is_master());

create or replace function private.launch_recount() returns void
language plpgsql security definer set search_path = public as $$
declare l public.launches; sold int; v_left int; v_today date := (now() at time zone 'America/Guayaquil')::date;
begin
  for l in select * from public.launches where start_at is not null and start_at <= now() and promo_ended_at is null loop
    select coalesce(sum(oi.quantity), 0) into sold
    from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.product_id = l.product_id and oi.unit_price = l.promo_price and o.created_at >= l.start_at
      and o.status <> 'cancelado'
      and (o.payment_status in ('pagado', 'en_revision') or o.created_at > now() - interval '30 minutes');
    v_left := l.promo_qty - sold;
    if v_left <= 0 then
      update public.products set price = l.regular_price, price_before = null, stock_left = null, stock_day = null,
        description = coalesce(l.final_desc, description) where id = l.product_id;
      update public.launches set promo_ended_at = now(), nuevo_until = now() + make_interval(days => nuevo_days) where id = l.id;
    else
      update public.products set price = l.promo_price, price_before = l.regular_price, stock_left = v_left, stock_day = v_today
      where id = l.product_id and (stock_left is distinct from v_left or stock_day is distinct from v_today or price <> l.promo_price);
    end if;
  end loop;
end $$;
revoke execute on function private.launch_recount() from public, anon, authenticated;

create or replace function private.launch_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.launches where start_at is not null and start_at <= now() and promo_ended_at is null) then
    perform private.launch_recount();
  end if;
  return null;
end $$;
revoke execute on function private.launch_stock() from public, anon, authenticated;
drop trigger if exists launch_items on public.order_items;
create trigger launch_items after insert or delete on public.order_items for each statement execute function private.launch_stock();
drop trigger if exists launch_orders on public.orders;
create trigger launch_orders after update of payment_status, status on public.orders for each statement execute function private.launch_stock();

-- cada 5 min: libera latas de carritos sin pagar (30 min) y pasa el tope al día nuevo
select cron.unschedule('lanzamiento-recontar') where exists (select 1 from cron.job where jobname = 'lanzamiento-recontar');
select cron.schedule('lanzamiento-recontar', '*/5 * * * *', $$select private.launch_recount()$$);

-- Mil latitas: no cuentan las latas a precio de lanzamiento
create or replace function private.mil_latitas_rows()
 returns table(at timestamp with time zone, n integer, order_id uuid)
 language sql stable security definer set search_path to 'public'
as $function$
  -- Solo web y WhatsApp (PedidosYa no cuenta para Mil latitas, decisión 1 dic)
  -- Sin las latas a precio de lanzamiento (decisión 6 dic, Cracked Franuí)
  with cans as (select lower(name) n from products where category_id = 1),
  w as (
    select o.id, o.created_at at0, oi.quantity * (
      case when p.category_id = 1 then 1
           when oi.product_id = 59 then 1
           else coalesce((select sum(coalesce(nullif(substring(x->>'choice' from '^(\d+)\s'),'')::int, 1))
                 from jsonb_array_elements(case when jsonb_typeof(oi.options::jsonb) = 'array' then oi.options::jsonb else '[]'::jsonb end) x
                 where lower(regexp_replace(x->>'choice', '^\d+\s+', '')) in (select n from cans)), 0)
      end) q
    from orders o join order_items oi on oi.order_id = o.id left join products p on p.id = oi.product_id
    where o.status <> 'cancelado' and (o.status <> 'pendiente_pago' or o.payment_status in ('pagado', 'en_revision'))
      and o.created_at >= '2026-12-01 00:00-05' and o.created_at < '2026-12-24 00:00-05'
      and not exists (select 1 from launches l where l.product_id = oi.product_id and oi.unit_price = l.promo_price
                      and l.start_at is not null and o.created_at >= l.start_at)
  )
  select at0, sum(q)::int, id from w group by id, at0 having sum(q) > 0
$function$;
