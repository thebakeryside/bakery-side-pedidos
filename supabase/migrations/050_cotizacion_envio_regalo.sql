-- The Bakery Side: envío en cotizaciones con valor normal y regalo
-- delivery_list = lo que cuesta normalmente el envío a ese sector (lo ve el cliente tachado si se lo regalamos)
-- delivery_fee  = lo que paga el cliente (0 = envío gratis)
-- delivery_cost = lo que se le paga al motorizado (solo master; nunca sale en la página pública)
alter table public.quotes
  add column if not exists delivery_list numeric(10,2),
  add column if not exists delivery_cost numeric(10,2);

create or replace function public.quote_public(t uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'code', q.code, 'status', q.status, 'customer_name', q.customer_name, 'event_date', q.event_date,
    'delivery', q.delivery, 'delivery_fee', q.delivery_fee, 'delivery_list', q.delivery_list,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'name', i->>'name', 'detail', i->>'detail', 'qty', (i->>'qty')::numeric,
        'list_price', (i->>'list_price')::numeric, 'unit_price', (i->>'unit_price')::numeric,
        'line_total', (i->>'line_total')::numeric) order by ord)
      from jsonb_array_elements(q.items) with ordinality as x(i, ord)), '[]'::jsonb),
    'subtotal_list', q.subtotal_list, 'discount', q.discount, 'subtotal', q.subtotal, 'total', q.total,
    'deposit_pct', q.deposit_pct, 'valid_until', q.valid_until, 'notes', q.notes, 'terms', q.terms,
    'created_at', q.created_at,
    'whatsapp', s.whatsapp_number, 'bank_info', s.bank_info
  )
  from public.quotes q cross join public.settings s
  where q.public_token = t and q.status <> 'rechazada'
$$;
revoke all on function public.quote_public(uuid) from public;
grant execute on function public.quote_public(uuid) to anon, authenticated;
