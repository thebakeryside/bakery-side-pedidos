-- Cotización aceptada → pedido (20 dic 2026)
-- Master registra el pago de una cotización aceptada desde Cotizaciones; la función api (crear_manual con quote_id)
-- crea el pedido BS- con los productos y precios de la cotización y deja la cotización unida a ese pedido.
-- Solo agrega columnas: nada existente cambia.
alter table public.quotes
  add column if not exists order_id uuid references public.orders(id) on delete set null,
  add column if not exists order_code text;

-- una cotización, un pedido
create unique index if not exists quotes_order_id_key on public.quotes(order_id) where order_id is not null;
