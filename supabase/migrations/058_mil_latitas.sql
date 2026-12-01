-- Mil latitas para Guayaquil (1–23 dic 2026): cuenta las latitas pedidas en todos los canales.
-- 1 latita compartida por cada 10 pedidas (sin latitas aseguradas: decidido por Boris el 30 nov) → se comparten el 24 con personas que pasan la Navidad en la calle.
alter table public.orders add column if not exists mil_note text;

-- Latitas de cada pedido (web/WhatsApp por pedido; PedidosYa por pedido)
create or replace function private.mil_latitas_rows()
returns table (at timestamptz, n int, order_id uuid)
language sql stable security definer set search_path = public as $$
  with cans as (select lower(name) n from products where category_id = 1),
  w as (
    select o.id, o.created_at at0, oi.quantity * (
      case when p.category_id = 1 then 1
           when oi.product_id = 59 then 1 -- Brindis: Tres Leches de Rompope + Rompope
           else coalesce((select sum(coalesce(nullif(substring(x->>'choice' from '^(\d+)\s'),'')::int, 1))
                 from jsonb_array_elements(case when jsonb_typeof(oi.options::jsonb) = 'array' then oi.options::jsonb else '[]'::jsonb end) x
                 where lower(regexp_replace(x->>'choice', '^\d+\s+', '')) in (select n from cans)), 0)
      end) q
    from orders o join order_items oi on oi.order_id = o.id left join products p on p.id = oi.product_id
    where o.status <> 'cancelado' and (o.status <> 'pendiente_pago' or o.payment_status in ('pagado', 'en_revision'))
      and o.created_at >= '2026-12-01 00:00-05' and o.created_at < '2026-12-24 00:00-05'
  ),
  py as (
    select c.placed_at at0, i.qty * (
      case when i.name ~* '(\d+)\s+latas' then substring(i.name from '(?i)(\d+)\s+latas')::int
           else (select count(*) from regexp_split_to_table(regexp_replace(i.name, '^Dúo\s+', '', 'i'), '\s\+\s') part
                 where lower(trim(regexp_replace(part, '\s*\(.*$', ''))) in (select n from cans)) end) q
    from channel_order_items i join channel_orders c on c.channel = i.channel and c.external_id = i.external_id
    where c.status <> 'cancelado'
      and c.placed_at >= '2026-12-01 00:00-05' and c.placed_at < '2026-12-24 00:00-05'
  )
  select at0, sum(q)::int, id from w group by id, at0 having sum(q) > 0
  union all
  select at0, q::int, null::uuid from py where q > 0
$$;

-- Para la tienda (público): cuántas van, cuántas compartimos, última suma
create or replace function public.mil_latitas()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'sumadas', coalesce(sum(n), 0),
    'compartimos', coalesce(sum(n), 0) / 10,
    'ultima', max(at),
    'ultima_n', (select n from private.mil_latitas_rows() order by at desc limit 1),
    'notitas', (select count(*) from orders where mil_note is not null and status <> 'cancelado' and (status <> 'pendiente_pago' or payment_status in ('pagado', 'en_revision'))))
  from private.mil_latitas_rows()
$$;

-- Para la página del pedido: qué números de latita le tocaron (con el token del pedido)
create or replace function public.mil_latitas_pedido(p_token text)
returns json language sql stable security definer set search_path = public as $$
  with r as (select at, n, order_id, sum(n) over (order by at, order_id nulls first rows unbounded preceding) hasta from private.mil_latitas_rows())
  select json_build_object('desde', r.hasta - r.n + 1, 'hasta', r.hasta, 'n', r.n)
  from r join orders o on o.id = r.order_id where o.tracking_token::text = p_token
$$;

revoke all on function private.mil_latitas_rows() from public, anon, authenticated;
revoke all on function public.mil_latitas() from public;
revoke all on function public.mil_latitas_pedido(text) from public;
grant execute on function public.mil_latitas() to anon, authenticated;
grant execute on function public.mil_latitas_pedido(text) to anon, authenticated;

-- Notita opcional para la latita del 24: la tienda la guarda justo después de crear el pedido (con su token).
-- Solo se puede escribir una vez y dentro de las 2 horas de creado el pedido.
create or replace function public.mil_nota(p_token text, p_note text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), 160);
begin
  if t = '' then return false; end if;
  update orders set mil_note = t
   where tracking_token::text = p_token and mil_note is null and created_at > now() - interval '2 hours'
     and created_at >= '2026-12-01 00:00-05' and created_at < '2026-12-24 00:00-05';
  return found;
end $$;
revoke all on function public.mil_nota(text, text) from public;
grant execute on function public.mil_nota(text, text) to anon, authenticated;
