-- (Aplicada en la base el 12 dic 2026 como 074; renumerada al unirla al repo.)
-- Aliados: entrega en día fijo (delivery_weekday 0–6) o cualquier día (delivery_weekday null),
-- siempre con lead_hours (48 h) de anticipación. partner_place_order ya acepta cualquier fecha
-- cuyo cierre no haya pasado y un pedido por fecha, así que solo cambia la próxima entrega sugerida.
alter table public.partners alter column delivery_weekday drop not null;

create or replace function private.partner_next_delivery(p partners)
 returns date
 language plpgsql
 stable
 set search_path to 'public'
as $function$
declare d date := (now() at time zone 'America/Guayaquil')::date; i int;
begin
  for i in 0..14 loop
    if (p.delivery_weekday is null or extract(dow from d + i)::int = p.delivery_weekday)
       and ((d + i) + p.delivery_time) - make_interval(hours => p.lead_hours) > (now() at time zone 'America/Guayaquil') then
      return d + i;
    end if;
  end loop;
  return d + 7;
end $function$;
