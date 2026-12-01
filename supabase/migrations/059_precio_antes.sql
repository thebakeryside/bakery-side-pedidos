-- Descuentos con precio tachado: price = precio con descuento (lo que se cobra), price_before = precio normal.
-- Si price_before > price, la tienda muestra la cinta "−N%" en la foto y el precio normal tachado.
alter table public.products add column if not exists price_before numeric(8,2) check (price_before is null or price_before > 0);
comment on column public.products.price_before is 'Precio normal antes del descuento (se muestra tachado). NULL = sin descuento.';
