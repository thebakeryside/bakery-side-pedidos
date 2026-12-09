-- Aliados: foto de la entrega, pago completo (monto, forma, referencia, comprobante), cambio de fecha y correos a la titular (9 dic 2026).
--   · Foto de la entrega: bucket público «aliados-entregas» (ruta con id al azar). La sube Master o Cocina al marcar «Entregado»;
--     la titular y su equipo la ven en el portal y le llega en el correo de entrega.
--   · Pago: Master registra monto, forma, referencia y comprobante (bucket privado «aliados», carpeta pagos/). Se puede registrar
--     antes de entregar (si la tienda pagó por adelantado).
--   · Cada cambio queda en la bitácora y avisa por correo a la titular: entregado, pago recibido, cambio de fecha.

alter table public.partner_orders
  add column if not exists delivery_photo text,      -- URL pública de la foto de la entrega
  add column if not exists paid_amount numeric(10,2),
  add column if not exists paid_method text,         -- transferencia, efectivo, depósito…
  add column if not exists paid_ref text,            -- nº de comprobante o nota
  add column if not exists paid_proof text,          -- ruta del comprobante en el bucket privado «aliados»
  add column if not exists date_changed_from date;   -- fecha original si TBS movió la entrega

-- Fotos de entrega: público para mostrarlas en el portal y en el correo; solo cocina/master suben
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aliados-entregas', 'aliados-entregas', true, 10485760, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;
create policy "cocina sube fotos de entrega" on storage.objects for insert to authenticated
  with check (bucket_id = 'aliados-entregas' and private.is_admin());
create policy "cocina cambia fotos de entrega" on storage.objects for update to authenticated
  using (bucket_id = 'aliados-entregas' and private.is_admin()) with check (bucket_id = 'aliados-entregas' and private.is_admin());

-- Bitácora de lo que cambia en un pedido (cada cosa en su propia línea)
create or replace function private.partner_order_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into public.partner_events(partner_id, actor, action, detail)
    values (new.partner_id, case when new.status = 'cancelado' and old.status <> 'cancelado' and new.cancel_reason like 'Cancelado por titular%' then 'titular (PIN)' else 'tbs' end,
      'pedido_' || new.status, jsonb_build_object('code', new.code, 'antes', old.status, 'recibio', new.received_by, 'foto', new.delivery_photo is not null));
  end if;
  if new.paid_at is not null and old.paid_at is null then
    insert into public.partner_events(partner_id, actor, action, detail)
    values (new.partner_id, 'tbs', 'pago_registrado', jsonb_build_object('code', new.code, 'total', new.total, 'monto', coalesce(new.paid_amount, new.total),
      'forma', new.paid_method, 'ref', new.paid_ref, 'comprobante', new.paid_proof is not null));
  elsif new.paid_at is null and old.paid_at is not null then
    insert into public.partner_events(partner_id, actor, action, detail) values (new.partner_id, 'tbs', 'pago_anulado', jsonb_build_object('code', new.code));
  end if;
  if new.invoice_no is distinct from old.invoice_no then
    insert into public.partner_events(partner_id, actor, action, detail) values (new.partner_id, 'tbs', 'factura', jsonb_build_object('code', new.code, 'factura', new.invoice_no));
  end if;
  if new.deliver_on is distinct from old.deliver_on then
    insert into public.partner_events(partner_id, actor, action, detail) values (new.partner_id, 'tbs', 'cambio_fecha', jsonb_build_object('code', new.code, 'antes', old.deliver_on, 'ahora', new.deliver_on));
  end if;
  if new.delivery_photo is not null and new.delivery_photo is distinct from old.delivery_photo and new.status = old.status and new.status = 'entregado' then
    insert into public.partner_events(partner_id, actor, action, detail) values (new.partner_id, 'tbs', 'foto_entrega', jsonb_build_object('code', new.code));
  end if;
  return new;
end $$;
revoke execute on function private.partner_order_log() from public, anon, authenticated;

-- Avisos (celular de TBS y correo a la titular): se suman entregado, pago, cambio de fecha y foto
create or replace function private.partner_event_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare sec text;
begin
  if new.action not in ('pedido', 'cancelar_pedido', 'registro', 'editar_registro', 'subio_acuerdo', 'primer_ingreso',
                        'pedido_entregado', 'pago_registrado', 'cambio_fecha', 'foto_entrega') then return new; end if;
  select value into sec from public.app_secrets where key = 'push_hook';
  if sec is null then return new; end if;
  perform net.http_post(url := 'https://btwuncihlkecnkjrgfhz.supabase.co/functions/v1/push',
    body := jsonb_build_object('action', 'aliado_evento', 'event_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', sec));
  return new;
end $$;
revoke execute on function private.partner_event_push() from public, anon, authenticated;

-- Cocina: ve la foto de cada pedido
create or replace function public.kitchen_partner_orders()
returns json language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'America/Guayaquil')::date;
begin
  if not private.is_admin() then raise exception 'Solo cocina.'; end if;
  return coalesce((select json_agg(x order by x.deliver_on, x.code) from (
    select o.id, o.code, o.partner_id, o.deliver_on, o.status, o.subtotal, o.iva, o.total, o.note, o.placed_at, o.delivered_at, o.received_by, o.delivery_photo,
      to_char(p.delivery_time, 'HH24:MI') as delivery_time, p.trade_name, p.address, p.reference, p.lat, p.lng,
      p.owner_name, p.owner_phone,
      (select json_agg(json_build_object('name', oi.name, 'qty', oi.qty) order by oi.name) from public.partner_order_items oi where oi.order_id = o.id) as items
    from public.partner_orders o join public.partners p on p.id = o.partner_id
    where (o.status in ('recibido', 'confirmado') and o.deliver_on >= v_today - 7)
       or (o.status = 'entregado' and o.delivered_at > now() - interval '3 days')) x), '[]');
end $$;

-- La foto se guarda antes de marcar «Entregado» (así el correo de entrega ya la lleva). No se toca kitchen_partner_order_set.
create or replace function public.kitchen_partner_order_photo(p_id uuid, p_photo text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not private.is_admin() then raise exception 'Solo cocina.'; end if;
  if p_photo is null or p_photo !~ '^https://btwuncihlkecnkjrgfhz\.supabase\.co/storage/v1/object/public/aliados-entregas/' then
    raise exception 'Foto no válida.';
  end if;
  update public.partner_orders set delivery_photo = p_photo where id = p_id and status <> 'cancelado';
  if not found then raise exception 'Pedido no encontrado.'; end if;
  return json_build_object('ok', true);
end $$;
revoke execute on function public.kitchen_partner_orders(), public.kitchen_partner_order_photo(uuid, text) from public, anon;
grant execute on function public.kitchen_partner_orders(), public.kitchen_partner_order_photo(uuid, text) to authenticated;

-- Portal: cada pedido trae quién recibió, la foto, el pago y si cambió la fecha
do $$
declare d text;
begin
  d := pg_get_functiondef('public.partner_home(text)'::regprocedure);
  if position('o.delivery_photo' in d) = 0 then
    d := replace(d, 'o.paid_at, o.invoice_no,', 'o.paid_at, o.invoice_no, o.received_by, o.delivery_photo, o.paid_amount, o.paid_method, o.date_changed_from,');
    execute d;
  end if;
end $$;

-- AL-0001 (Dima's Fuel) se adelantó del domingo 13 al miércoles 9 de diciembre
update public.partner_orders set date_changed_from = '2026-12-13' where code = 'AL-0001' and deliver_on = '2026-12-09' and date_changed_from is null;
