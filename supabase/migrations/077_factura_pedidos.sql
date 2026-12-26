-- Factura electrónica de pedidos (web y WhatsApp). Aplicada el 26 dic 2026.
alter table public.orders add column if not exists invoice_no text;
comment on column public.orders.invoice_no is 'Número de la factura electrónica autorizada por el SRI (lo escribe la función sri-pedidos).';
create unique index if not exists sri_documentos_una_por_origen on public.sri_documentos (origen, origen_id)
  where ambiente = '2' and cod_doc = '01' and origen in ('pedido','aliado') and estado in ('firmado','recibida','autorizado','error');
