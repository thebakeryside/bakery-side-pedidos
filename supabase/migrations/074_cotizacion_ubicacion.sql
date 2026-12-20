-- Cotizaciones con la ubicación del cliente (20 dic 2026)
-- Al buscar un cliente en Cotizaciones se llenan sus datos y su ubicación; al registrar el pago, el pedido sale con ese punto.
-- Solo agrega columnas.
alter table public.quotes
  add column if not exists delivery_reference text,
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists location_label text;
