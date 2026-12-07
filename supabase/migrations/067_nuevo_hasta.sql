-- Etiqueta «✨ ¡Nuevo!» en la tarjeta de la tienda hasta esta fecha (inclusive, hora de Guayaquil). NULL = sin etiqueta.
alter table public.products add column if not exists nuevo_hasta date;
update public.products set nuevo_hasta = date '2026-12-14' where id = 63; -- Alfajor de Dulce de Leche, igual que la Cracked Franuí
