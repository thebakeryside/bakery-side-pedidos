-- Etiqueta «¡Nuevo!» (Boris, 14 dic 2026): todo producto que se lanza la lleva un mes.
-- products.nuevo_hasta (date): hasta qué día se muestra. Si se crea un producto sin fecha, se pone sola a 30 días.
create or replace function public.products_nuevo_un_mes() returns trigger language plpgsql as $$
begin
  if new.nuevo_hasta is null then
    new.nuevo_hasta := ((now() at time zone 'America/Guayaquil')::date + 30);
  end if;
  return new;
end $$;
drop trigger if exists products_nuevo_un_mes on public.products;
create trigger products_nuevo_un_mes before insert on public.products
  for each row execute function public.products_nuevo_un_mes();
-- Alfajor de Dulce de Leche: un mes desde hoy (pedido de Boris). Cracked Franuí: un mes desde su lanzamiento (7 dic).
update public.products set nuevo_hasta = date '2027-01-14' where id = 63;
update public.products set nuevo_hasta = date '2027-01-07' where id = 66;
