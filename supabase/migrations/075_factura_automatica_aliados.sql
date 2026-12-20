-- (Aplicada en la base el 12 dic 2026 como 073; renumerada al unirla al repo.)
-- Factura automática de pedidos de aliados al cierre (lead_hours antes de la entrega).
-- Si el pedido entra después del cierre, sale en la siguiente pasada (cada 10 min).
-- Solo un intento por pedido: si el SRI la devuelve o queda "recibida", se revisa a mano.
create or replace function private.facturar_aliados_al_cierre()
returns int
language plpgsql
security definer
set search_path = public, private
as $$
declare
  r record;
  n int := 0;
  k text;
begin
  select admin_key into k from sri_config limit 1;
  if k is null then return 0; end if;
  for r in
    select o.code
    from partner_orders o
    join partners p on p.id = o.partner_id
    where o.status in ('recibido','confirmado','entregado')
      and o.invoice_no is null
      and o.deliver_on >= date '2026-12-12'
      and now() >= ((o.deliver_on + coalesce(p.delivery_time, time '10:00')) at time zone 'America/Guayaquil')
                   - make_interval(hours => coalesce(p.lead_hours, 48))
      and not exists (select 1 from sri_documentos d
                      where d.origen = 'aliado' and d.origen_id = o.code and d.ambiente = '2')
    order by o.placed_at
    limit 5
  loop
    perform net.http_post(
      url := 'https://btwuncihlkecnkjrgfhz.supabase.co/functions/v1/sri',
      body := jsonb_build_object('action','emitir_aliado','code', r.code),
      headers := jsonb_build_object('Content-Type','application/json','x-sri-key', k),
      timeout_milliseconds := 120000);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function private.facturar_aliados_al_cierre() from public, anon, authenticated;

select cron.schedule('aliados-factura-al-cierre', '*/10 * * * *', $$select private.facturar_aliados_al_cierre()$$);
