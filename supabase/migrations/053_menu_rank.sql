-- The Bakery Side: ranking del menú (Favoritos, orden de Cans por ventas y etiqueta "Más pedida")
-- Unidades vendidas por producto en los últimos 30 días (web y WhatsApp, pedidos pagados). Sin datos de clientes.
create or replace function public.menu_rank() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', product_id, 'u', u) order by u desc), '[]'::jsonb)
  from (
    select oi.product_id, sum(oi.quantity)::int u
    from public.order_items oi join public.orders o on o.id = oi.order_id
    where o.payment_status = 'pagado' and o.status <> 'cancelado'
      and o.created_at >= now() - interval '30 days' and oi.product_id is not null
    group by 1
  ) x
$$;
revoke all on function public.menu_rank() from public;
grant execute on function public.menu_rank() to anon, authenticated;

-- Orden de categorías (29 nov): Cans, Chocobombs, Combos, Bebidas, Antojos, Dulces Enteros. "Favoritos" va arriba y no es categoría.
update public.categories set sort = case
  when name ilike 'cans' then 1 when name ilike 'chocobombs' then 2 when name ilike 'combos%' then 3
  when name ilike 'bebidas' then 4 when name ilike 'antojos' then 5 when name ilike 'dulces enteros' then 6 else sort + 1 end;
