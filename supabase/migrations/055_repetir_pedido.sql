-- The Bakery Side: "Repetir tu último pedido" (barra de abajo en el celular, con el carrito vacío)
-- Devuelve los productos del último pedido PAGADO: de la cuenta con sesión, o del pedido cuyo enlace
-- de seguimiento guardó ese navegador (si ese no se pagó, el último pagado con el mismo WhatsApp).
-- Solo ids de producto, cantidades y opciones; ningún dato personal.
create or replace function public.reorder_items(p_token uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  with base as (select customer_phone from public.orders where p_token is not null and tracking_token = p_token),
  pick as (
    select o.id, o.created_at from public.orders o
    where o.payment_status = 'pagado' and o.status <> 'cancelado' and o.channel = 'web'
      and ( (auth.uid() is not null and o.user_id = auth.uid())
         or (p_token is not null and o.tracking_token = p_token)
         or (o.customer_phone is not null and o.customer_phone = (select customer_phone from base)) )
    order by (auth.uid() is not null and o.user_id = auth.uid()) desc, o.created_at desc
    limit 1
  )
  select case when not exists (select 1 from pick) then null else jsonb_build_object(
    'created_at', (select created_at from pick),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
        'product_id', i.product_id, 'quantity', i.quantity,
        'choices', coalesce((select jsonb_agg((x->>'choice_id')::bigint) from jsonb_array_elements(case when jsonb_typeof(i.options) = 'array' then i.options else '[]'::jsonb end) x where x ? 'choice_id'), '[]'::jsonb)
      ) order by i.id), '[]'::jsonb)
      from public.order_items i where i.order_id = (select id from pick) and i.product_id is not null)
  ) end
$$;
revoke all on function public.reorder_items(uuid) from public;
grant execute on function public.reorder_items(uuid) to anon, authenticated;
