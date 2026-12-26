-- Pedidos de WhatsApp con precio acordado «más IVA»: el 15 % se suma encima y queda guardado aparte.
alter table public.orders add column if not exists iva_added numeric(10,2) not null default 0;
comment on column public.orders.iva_added is 'IVA sumado encima cuando el precio se acordó «más IVA» (pedido de WhatsApp). 0 = el precio ya lo incluye. total = subtotal - discount + delivery_fee + iva_added.';
