-- Pedidos de aliados (AL-…) en Cocina: la cocina los ve y los marca confirmado/entregado.
-- Solo cocina y master (private.is_admin). La cocina no lee las tablas de aliados directo (tienen datos de la dueña y el PIN):
-- todo pasa por estas dos funciones.
create or replace function public.kitchen_partner_orders()
returns json language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'America/Guayaquil')::date;
begin
  if not private.is_admin() then raise exception 'Solo cocina.'; end if;
  return coalesce((select json_agg(x order by x.deliver_on, x.code) from (
    select o.id, o.code, o.deliver_on, o.status, o.subtotal, o.iva, o.total, o.note, o.placed_at, o.delivered_at, o.received_by,
      to_char(p.delivery_time, 'HH24:MI') as delivery_time, p.trade_name, p.address, p.reference, p.lat, p.lng,
      p.owner_name, p.owner_phone,
      (select json_agg(json_build_object('name', oi.name, 'qty', oi.qty) order by oi.name) from public.partner_order_items oi where oi.order_id = o.id) as items
    from public.partner_orders o join public.partners p on p.id = o.partner_id
    where (o.status in ('recibido', 'confirmado') and o.deliver_on >= v_today - 7)
       or (o.status = 'entregado' and o.delivered_at > now() - interval '3 days')) x), '[]');
end $$;

create or replace function public.kitchen_partner_order_set(p_id uuid, p_status text, p_received_by text default null)
returns json language plpgsql security definer set search_path = public as $$
declare o public.partner_orders;
begin
  if not private.is_admin() then raise exception 'Solo cocina.'; end if;
  select * into o from public.partner_orders where id = p_id for update;
  if o.id is null then raise exception 'Pedido no encontrado.'; end if;
  if p_status = 'confirmado' and o.status = 'recibido' then
    update public.partner_orders set status = 'confirmado' where id = p_id;
  elsif p_status = 'entregado' and o.status in ('recibido', 'confirmado') then
    update public.partner_orders set status = 'entregado', delivered_at = now(), received_by = left(nullif(trim(p_received_by), ''), 60) where id = p_id;
  else
    raise exception 'Este pedido ya está %.', o.status;
  end if;
  return json_build_object('ok', true);
end $$;

revoke execute on function public.kitchen_partner_orders(), public.kitchen_partner_order_set(uuid, text, text) from public, anon;
grant execute on function public.kitchen_partner_orders(), public.kitchen_partner_order_set(uuid, text, text) to authenticated;
