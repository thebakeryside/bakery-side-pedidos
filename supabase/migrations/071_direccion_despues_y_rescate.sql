-- 1) Dirección después de pagar: el cliente marca el pin (obligatorio para el envío) y puede escribir
--    manzana/villa después, desde «Mi pedido». Mientras tanto la dirección empieza con el aviso.
-- 2) Rescate de pedidos web sin pagar: a los ~30 min, correo al cliente con su enlace de pago y aviso a cocina.

alter table public.orders add column if not exists rescue_sent_at timestamptz;

create or replace function public.direccion_pendiente(p_token uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select o.address like '⚠️ Dirección por completar%' and o.status not in ('entregado','cancelado')
    from public.orders o where o.tracking_token = p_token), false);
$$;

create or replace function public.completar_direccion(p_token uuid, p_address text, p_reference text default null)
returns text language plpgsql security definer set search_path = public as $$
declare o public.orders; dir text := left(btrim(coalesce(p_address, '')), 130); loc text; sep text := ' · Ubicación del mapa: ';
begin
  select * into o from public.orders where tracking_token = p_token;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if o.status in ('entregado','cancelado') or o.fulfillment = 'pickup' then raise exception 'Este pedido ya no se puede cambiar.'; end if;
  if length(dir) < 3 then raise exception 'Escribe tu manzana y villa, o calle y número.'; end if;
  loc := nullif(split_part(o.address, sep, 2), '');
  update public.orders set address = left(dir || coalesce(sep || loc, ''), 200),
    reference = coalesce(nullif(left(btrim(coalesce(p_reference, '')), 200), ''), reference)
  where id = o.id;
  insert into public.order_events (order_id, status, note) values (o.id, o.status, left('El cliente completó su dirección: ' || dir, 500));
  return dir;
end $$;

grant execute on function public.direccion_pendiente(uuid) to anon, authenticated;
grant execute on function public.completar_direccion(uuid, text, text) to anon, authenticated;

create or replace function private.send_rescues()
returns void language plpgsql security definer set search_path = public, extensions as $$
declare sec text;
begin
  select value into sec from public.app_secrets where key = 'push_hook';
  if sec is null then return; end if;
  if not exists (select 1 from public.orders where payment_status = 'pendiente' and status = 'pendiente_pago' and rescue_sent_at is null
      and created_at between now() - interval '3 hours' and now() - interval '25 minutes') then return; end if;
  perform net.http_post(url := 'https://btwuncihlkecnkjrgfhz.supabase.co/functions/v1/push',
    body := jsonb_build_object('action', 'rescate'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', sec));
end $$;

select cron.schedule('rescate-sin-pagar', '*/10 * * * *', 'select private.send_rescues()');
