-- Mil latitas para compartir: PedidosYa ya no suma (decisión 1 dic 2026). Solo web y WhatsApp.
-- Aplicada en Supabase el 1 dic 2026 como "059_mil_latitas_sin_pedidosya".
CREATE OR REPLACE FUNCTION private.mil_latitas_rows()
 RETURNS TABLE(at timestamp with time zone, n integer, order_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  )
  select at0, sum(q)::int, id from w group by id, at0 having sum(q) > 0
$function$;
