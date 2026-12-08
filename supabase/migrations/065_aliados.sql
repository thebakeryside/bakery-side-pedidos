-- The Bakery Side · Aliados (clientes grandes: tiendas, cafeterías)
-- Portal /aliados:
--   · TBS registra al cliente en Master (o la dueña se registra sola). La dueña entra con su correo, completa su PIN,
--     acepta los términos y sube el acuerdo firmado. Es la ÚNICA que puede pedir: cada pedido pide su PIN.
--   · El equipo de la tienda entra con un enlace propio (/aliados?k=<clave>) y anota cada día cuánto vendió.
--   · Todo es semanal: un día fijo de entrega, cierre de pedidos 48 h antes, mínimo por entrega.
--   · Cada acción queda en partner_events (respaldo de quién hizo qué y cuándo).
-- Todo pasa por funciones partner_* (security definer); las tablas no se leen directo salvo master.

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid unique references auth.users(id) on delete set null,
  status text not null default 'pendiente' check (status in ('pendiente','activo','pausado','rechazado')),
  trade_name text not null,                 -- nombre comercial (lo que ve el equipo)
  legal_name text not null,                 -- razón social
  ruc text not null unique check (ruc ~ '^[0-9]{13}$'),
  owner_name text not null,
  owner_id_number text,                     -- cédula de la representante
  owner_phone text not null,
  owner_email text not null,                -- con este correo entra la dueña (si TBS la registró, al entrar se enlaza sola)
  invoice_email text,
  address text not null,
  reference text,
  lat double precision, lng double precision,
  employee_key uuid not null unique default gen_random_uuid(),
  pin_hash text,                            -- NULL hasta que la dueña crea su PIN
  pin_fails int not null default 0,
  pin_locked_until timestamptz,
  delivery_weekday int not null default 5 check (delivery_weekday between 0 and 6), -- 0 = domingo … 5 = viernes
  delivery_time time not null default '10:00',
  lead_hours int not null default 48,
  min_order numeric(10,2) not null default 40,        -- sin IVA
  min_order_after numeric(10,2),                      -- mínimo cuando termina el piloto
  pilot_until date,
  shelf_days int not null default 8,
  iva_rate numeric(5,4) not null default 0.15,
  terms_version text,                       -- NULL hasta que la dueña acepta los términos
  terms_accepted_at timestamptz,
  agreement_path text,                       -- PDF/foto del acuerdo firmado (bucket privado 'aliados')
  agreement_uploaded_at timestamptz,
  agreement_checked_at timestamptz,          -- TBS revisó que esté firmado
  notes text,
  created_by_tbs boolean not null default false,   -- lo registró TBS desde Master
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Catálogo y precios de cada aliado (presentaciones propias, p. ej. lata mini)
create unique index if not exists partners_owner_email on public.partners (lower(owner_email));

create table if not exists public.partner_items (
  id bigint generated always as identity primary key,
  partner_id uuid not null references public.partners(id) on delete cascade,
  product_id bigint references public.products(id),
  name text not null,
  price numeric(10,2) not null check (price >= 0),   -- sin IVA
  pvp numeric(10,2),                                  -- precio de venta sugerido
  image_url text,
  active boolean not null default true,
  sort int not null default 0
);
create index if not exists partner_items_partner on public.partner_items(partner_id);

create sequence if not exists public.partner_order_seq start 1;
create table if not exists public.partner_orders (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id),
  code text not null unique default ('AL-' || lpad(nextval('public.partner_order_seq')::text, 4, '0')),
  deliver_on date not null,
  status text not null default 'recibido' check (status in ('recibido','confirmado','entregado','cancelado')),
  subtotal numeric(10,2) not null,
  iva numeric(10,2) not null,
  total numeric(10,2) not null,
  note text,
  placed_at timestamptz not null default now(),
  placed_by text not null,                 -- 'dueña (PIN)'
  delivered_at timestamptz,
  received_by text,                        -- quién recibió en la tienda
  paid_at timestamptz,
  invoice_no text,
  cancelled_at timestamptz, cancel_reason text
);
create index if not exists partner_orders_partner on public.partner_orders(partner_id, deliver_on desc);

create table if not exists public.partner_order_items (
  order_id uuid not null references public.partner_orders(id) on delete cascade,
  item_id bigint not null references public.partner_items(id),
  name text not null,
  qty int not null check (qty > 0),
  price numeric(10,2) not null,
  primary key (order_id, item_id)
);

-- Registro diario: cuánto se vendió y cuánto se botó (vencido/dañado), por presentación
create table if not exists public.partner_sales (
  partner_id uuid not null references public.partners(id) on delete cascade,
  day date not null,
  item_id bigint not null references public.partner_items(id),
  sold int not null default 0 check (sold >= 0),
  waste int not null default 0 check (waste >= 0),
  recorded_by text,
  updated_at timestamptz not null default now(),
  primary key (partner_id, day, item_id)
);

-- Bitácora: respaldo de cada acción (quién, qué, cuándo)
create table if not exists public.partner_events (
  id bigint generated always as identity primary key,
  partner_id uuid references public.partners(id) on delete cascade,
  at timestamptz not null default now(),
  actor text not null,          -- 'dueña', 'equipo: <nombre>', 'tbs'
  action text not null,
  detail jsonb
);
create index if not exists partner_events_partner on public.partner_events(partner_id, at desc);

alter table public.partners enable row level security;
alter table public.partner_items enable row level security;
alter table public.partner_orders enable row level security;
alter table public.partner_order_items enable row level security;
alter table public.partner_sales enable row level security;
alter table public.partner_events enable row level security;

do $$ declare t text; begin
  foreach t in array array['partners','partner_items','partner_orders','partner_order_items','partner_sales','partner_events'] loop
    execute format('drop policy if exists "master %1$s" on public.%1$I', t);
    execute format('create policy "master %1$s" on public.%1$I for all using (private.is_master()) with check (private.is_master())', t);
  end loop;
end $$;

-- Bucket privado para el acuerdo firmado: la dueña sube a su carpeta (<su id>/…), master ve todo
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aliados', 'aliados', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;
drop policy if exists "aliada sube su acuerdo" on storage.objects;
create policy "aliada sube su acuerdo" on storage.objects for insert to authenticated
  with check (bucket_id = 'aliados' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "aliada ve su acuerdo" on storage.objects;
create policy "aliada ve su acuerdo" on storage.objects for select to authenticated
  using (bucket_id = 'aliados' and ((storage.foldername(name))[1] = auth.uid()::text or private.is_master()));
drop policy if exists "master maneja acuerdos" on storage.objects;
create policy "master maneja acuerdos" on storage.objects for all
  using (bucket_id = 'aliados' and private.is_master()) with check (bucket_id = 'aliados' and private.is_master());

-- ---------- funciones ----------

-- Quién está entrando: equipo (clave del enlace) o dueña (sesión). Devuelve el aliado y el rol.
create or replace function private.partner_ctx(p_key text, out pid uuid, out role text)
language plpgsql stable security definer set search_path = public as $$
begin
  -- si la dueña tiene sesión, entra como dueña (aunque abra el enlace del equipo)
  if auth.uid() is not null then
    select id into pid from public.partners where owner_user_id = auth.uid() and status <> 'rechazado';
    if pid is not null then role := 'duena'; return; end if;
  end if;
  if p_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into pid from public.partners where employee_key = p_key::uuid and status <> 'rechazado';
    if pid is not null then role := 'equipo'; return; end if;
  end if;
  raise exception 'Este enlace no es válido. Pídele a la dueña el enlace del equipo.';
end $$;

-- Próxima entrega posible (respeta el cierre de 48 h) para un aliado
create or replace function private.partner_next_delivery(p public.partners) returns date
language plpgsql stable set search_path = public as $$
declare d date := (now() at time zone 'America/Guayaquil')::date; i int;
begin
  for i in 0..14 loop
    if extract(dow from d + i)::int = p.delivery_weekday
       and ((d + i) + p.delivery_time) - make_interval(hours => p.lead_hours) > (now() at time zone 'America/Guayaquil') then
      return d + i;
    end if;
  end loop;
  return d + 7;
end $$;

create or replace function public.partner_home(p_key text default null)
returns json language plpgsql security definer set search_path = public as $$
declare c record; p public.partners; v_today date := (now() at time zone 'America/Guayaquil')::date; nd date;
begin
  select * into c from private.partner_ctx(p_key);
  select * into p from public.partners where id = c.pid;
  nd := private.partner_next_delivery(p);
  return json_build_object(
    'role', c.role,
    'today', v_today,
    'partner', json_build_object('trade_name', p.trade_name, 'status', p.status, 'delivery_weekday', p.delivery_weekday,
      'delivery_time', to_char(p.delivery_time, 'HH24:MI'), 'lead_hours', p.lead_hours, 'shelf_days', p.shelf_days,
      'iva_rate', p.iva_rate, 'pilot_until', p.pilot_until,
      'min_order', case when p.pilot_until is not null and v_today > p.pilot_until and p.min_order_after is not null then p.min_order_after else p.min_order end,
      'min_order_after', p.min_order_after,
      'next_delivery', nd,
      'cutoff', ((nd + p.delivery_time) - make_interval(hours => p.lead_hours)) at time zone 'America/Guayaquil',
      'locked', p.pin_locked_until is not null and p.pin_locked_until > now(),
      'owner_first', split_part(p.owner_name, ' ', 1),
      'setup_done', p.pin_hash is not null and p.terms_accepted_at is not null,
      'agreement', p.agreement_path is not null, 'agreement_checked', p.agreement_checked_at is not null,
      'employee_key', case when c.role = 'duena' then p.employee_key end,
      'owner', case when c.role = 'duena' then json_build_object('name', p.owner_name, 'email', p.owner_email, 'phone', p.owner_phone,
        'legal_name', p.legal_name, 'ruc', p.ruc, 'address', p.address, 'reference', p.reference, 'invoice_email', p.invoice_email,
        'terms_version', p.terms_version, 'terms_accepted_at', p.terms_accepted_at) end),
    'items', coalesce((select json_agg(json_build_object('id', i.id, 'name', i.name, 'price', i.price, 'pvp', i.pvp, 'image', i.image_url) order by i.sort, i.id)
                       from public.partner_items i where i.partner_id = p.id and i.active), '[]'),
    -- stock = entregado − vendido − botado (desde el inicio)
    'stock', coalesce((select json_object_agg(i.id,
        coalesce((select sum(oi.qty) from public.partner_order_items oi join public.partner_orders o on o.id = oi.order_id
                  where o.partner_id = p.id and o.status = 'entregado' and oi.item_id = i.id), 0)
      - coalesce((select sum(s.sold + s.waste) from public.partner_sales s where s.partner_id = p.id and s.item_id = i.id), 0))
      from public.partner_items i where i.partner_id = p.id), '{}'),
    'sales', coalesce((select json_agg(json_build_object('day', s.day, 'item_id', s.item_id, 'sold', s.sold, 'waste', s.waste, 'by', s.recorded_by) order by s.day)
                       from public.partner_sales s where s.partner_id = p.id and s.day >= v_today - 41), '[]'),
    'orders', coalesce((select json_agg(x order by x.deliver_on desc) from (
        select o.id, o.code, o.deliver_on, o.status, o.subtotal, o.iva, o.total, o.note, o.placed_at, o.delivered_at, o.paid_at, o.invoice_no,
          ((o.deliver_on + p.delivery_time) - make_interval(hours => p.lead_hours)) at time zone 'America/Guayaquil' as cutoff,
          (select json_agg(json_build_object('item_id', oi.item_id, 'name', oi.name, 'qty', oi.qty, 'price', oi.price)) from public.partner_order_items oi where oi.order_id = o.id) as items
        from public.partner_orders o where o.partner_id = p.id order by o.deliver_on desc limit 12) x), '[]')
  );
end $$;

-- Registro diario de ventas (equipo o dueña). Se puede corregir hasta 2 días atrás.
create or replace function public.partner_save_sales(p_key text, p_day date, p_items jsonb, p_by text)
returns json language plpgsql security definer set search_path = public as $$
declare c record; v_today date := (now() at time zone 'America/Guayaquil')::date; r jsonb; v_by text;
begin
  select * into c from private.partner_ctx(p_key);
  if not exists (select 1 from public.partners where id = c.pid and status = 'activo') then raise exception 'La cuenta aún no está activa.'; end if;
  if p_day > v_today or p_day < v_today - 2 then raise exception 'Solo se puede anotar hoy, ayer o anteayer. Para días anteriores escríbenos por WhatsApp.'; end if;
  v_by := left(coalesce(nullif(trim(p_by), ''), case when c.role = 'duena' then 'Dueña' else 'Equipo' end), 40);
  for r in select * from jsonb_array_elements(p_items) loop
    if not exists (select 1 from public.partner_items where id = (r->>'item_id')::bigint and partner_id = c.pid) then raise exception 'Producto no válido.'; end if;
    insert into public.partner_sales(partner_id, day, item_id, sold, waste, recorded_by, updated_at)
    values (c.pid, p_day, (r->>'item_id')::bigint, greatest(coalesce((r->>'sold')::int, 0), 0), greatest(coalesce((r->>'waste')::int, 0), 0), v_by, now())
    on conflict (partner_id, day, item_id) do update set sold = excluded.sold, waste = excluded.waste, recorded_by = excluded.recorded_by, updated_at = now();
  end loop;
  insert into public.partner_events(partner_id, actor, action, detail)
  values (c.pid, case when c.role = 'duena' then 'dueña' else 'equipo: ' || v_by end, 'venta_del_dia', jsonb_build_object('day', p_day, 'items', p_items));
  return json_build_object('ok', true);
end $$;

-- Verifica el PIN de la dueña (5 intentos fallidos → bloqueo de 15 minutos).
-- Devuelve NULL si está bien o el mensaje de error. No lanza excepción: así el conteo de intentos sí se guarda.
create or replace function private.partner_check_pin(p_pid uuid, p_pin text, p_actor text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare p public.partners;
begin
  select * into p from public.partners where id = p_pid for update;
  if p.pin_locked_until is not null and p.pin_locked_until > now() then
    return format('PIN bloqueado por intentos fallidos. Intenta después de las %s.', to_char(p.pin_locked_until at time zone 'America/Guayaquil', 'HH24:MI'));
  end if;
  if p.pin_hash is null then return 'Primero crea tu PIN en el registro.'; end if;
  if p_pin is null or crypt(p_pin, p.pin_hash) <> p.pin_hash then
    update public.partners set pin_fails = pin_fails + 1,
      pin_locked_until = case when pin_fails + 1 >= 5 then now() + interval '15 minutes' end where id = p_pid;
    insert into public.partner_events(partner_id, actor, action, detail) values (p_pid, p_actor, 'pin_incorrecto', jsonb_build_object('intento', p.pin_fails + 1));
    if p.pin_fails + 1 >= 5 then return 'PIN incorrecto. Por seguridad se bloqueó 15 minutos.'; end if;
    return format('PIN incorrecto. Te quedan %s intentos.', 5 - (p.pin_fails + 1));
  end if;
  update public.partners set pin_fails = 0, pin_locked_until = null where id = p_pid;
  return null;
end $$;
revoke execute on function private.partner_check_pin(uuid, text, text) from public, anon, authenticated;

-- Pedido semanal: SOLO con el PIN de la dueña. Respeta cierre de 48 h y mínimo.
create or replace function public.partner_place_order(p_key text, p_pin text, p_deliver_on date, p_items jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare c record; p public.partners; v_sub numeric := 0; v_min numeric; r jsonb; it public.partner_items; o public.partner_orders;
  v_today date := (now() at time zone 'America/Guayaquil')::date; v_cut timestamptz; n int := 0; v_err text;
begin
  select * into c from private.partner_ctx(p_key);
  select * into p from public.partners where id = c.pid;
  if p.status <> 'activo' then raise exception 'La cuenta aún no está activa: TBS está revisando sus datos y el acuerdo firmado.'; end if;
  if p.pin_hash is null then raise exception 'La dueña todavía no crea su PIN. Debe entrar con su correo y completar el registro.'; end if;
  v_err := private.partner_check_pin(p.id, p_pin, case when c.role = 'duena' then 'dueña' else 'equipo (pidió con PIN)' end);
  if v_err is not null then return json_build_object('error', v_err); end if;
  v_cut := ((p_deliver_on + p.delivery_time) - make_interval(hours => p.lead_hours)) at time zone 'America/Guayaquil';
  if v_cut <= now() then raise exception 'Para esa fecha ya pasó el cierre de pedidos (% h antes de la entrega). Elige la siguiente entrega.', p.lead_hours; end if;
  if p_deliver_on > v_today + 21 then raise exception 'Solo se puede pedir hasta 3 semanas adelante.'; end if;
  if exists (select 1 from public.partner_orders where partner_id = p.id and deliver_on = p_deliver_on and status <> 'cancelado') then
    raise exception 'Ya hay un pedido para esa entrega. Cancélalo antes del cierre si quieres cambiarlo.';
  end if;
  insert into public.partner_orders(partner_id, deliver_on, subtotal, iva, total, note, placed_by)
  values (p.id, p_deliver_on, 0, 0, 0, left(nullif(trim(p_note), ''), 300), 'dueña (PIN)') returning * into o;
  for r in select * from jsonb_array_elements(p_items) loop
    continue when coalesce((r->>'qty')::int, 0) <= 0;
    select * into it from public.partner_items where id = (r->>'item_id')::bigint and partner_id = p.id and active;
    if it.id is null then raise exception 'Un producto ya no está disponible. Recarga la página.'; end if;
    insert into public.partner_order_items(order_id, item_id, name, qty, price) values (o.id, it.id, it.name, least((r->>'qty')::int, 500), it.price);
    v_sub := v_sub + it.price * least((r->>'qty')::int, 500); n := n + 1;
  end loop;
  if n = 0 then raise exception 'El pedido está vacío.'; end if;
  v_min := case when p.pilot_until is not null and p_deliver_on > p.pilot_until and p.min_order_after is not null then p.min_order_after else p.min_order end;
  if v_sub < v_min then raise exception 'El pedido mínimo es de $% + IVA. Te faltan $%.', to_char(v_min, 'FM990.00'), to_char(v_min - v_sub, 'FM990.00'); end if;
  update public.partner_orders set subtotal = round(v_sub, 2), iva = round(v_sub * p.iva_rate, 2), total = round(v_sub, 2) + round(v_sub * p.iva_rate, 2)
  where id = o.id returning * into o;
  insert into public.partner_events(partner_id, actor, action, detail)
  values (p.id, 'dueña (PIN)', 'pedido', jsonb_build_object('code', o.code, 'deliver_on', p_deliver_on, 'items', p_items, 'subtotal', o.subtotal, 'total', o.total, 'desde', c.role));
  return json_build_object('code', o.code, 'total', o.total, 'deliver_on', o.deliver_on, 'cutoff', v_cut);
end $$;

-- Cancelar: solo con PIN y antes del cierre
create or replace function public.partner_cancel_order(p_key text, p_pin text, p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare c record; p public.partners; o public.partner_orders; v_err text;
begin
  select * into c from private.partner_ctx(p_key);
  select * into p from public.partners where id = c.pid;
  select * into o from public.partner_orders where code = p_code and partner_id = p.id;
  if o.id is null then raise exception 'Pedido no encontrado.'; end if;
  if o.status not in ('recibido','confirmado') then raise exception 'Este pedido ya no se puede cancelar.'; end if;
  v_err := private.partner_check_pin(p.id, p_pin, case when c.role = 'duena' then 'dueña' else 'equipo (con PIN)' end);
  if v_err is not null then return json_build_object('error', v_err); end if;
  if ((o.deliver_on + p.delivery_time) - make_interval(hours => p.lead_hours)) at time zone 'America/Guayaquil' <= now() then
    raise exception 'Ya pasó el cierre: el pedido está en producción y no se puede cancelar.';
  end if;
  update public.partner_orders set status = 'cancelado', cancelled_at = now(), cancel_reason = 'Cancelado por la dueña (PIN)' where id = o.id;
  insert into public.partner_events(partner_id, actor, action, detail) values (p.id, 'dueña (PIN)', 'cancelar_pedido', jsonb_build_object('code', o.code));
  return json_build_object('ok', true);
end $$;

-- Registro de la dueña (con sesión iniciada). Mientras esté 'pendiente' puede corregir sus datos.
create or replace function public.partner_register(p jsonb)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); cur public.partners; v_pin text := p->>'pin'; v_ruc text := regexp_replace(coalesce(p->>'ruc',''), '\D', '', 'g'); v_id uuid;
begin
  if uid is null then raise exception 'Inicia sesión para registrarte.'; end if;
  if coalesce((p->>'accept_terms')::boolean, false) is not true then raise exception 'Debes aceptar los Términos y Condiciones para aliados.'; end if;
  if v_ruc !~ '^[0-9]{13}$' or right(v_ruc, 3) = '000' then raise exception 'El RUC debe tener 13 números (termina en 001).'; end if;
  if v_pin is not null and v_pin !~ '^[0-9]{4,6}$' then raise exception 'El PIN debe tener de 4 a 6 números.'; end if;
  if v_pin ~ '^(\d)\1+$' or v_pin in ('1234','12345','123456','4321','654321') then raise exception 'Ese PIN es muy fácil de adivinar. Elige otro.'; end if;
  if coalesce(trim(p->>'trade_name'),'') = '' or coalesce(trim(p->>'legal_name'),'') = '' or coalesce(trim(p->>'owner_name'),'') = ''
     or coalesce(trim(p->>'owner_phone'),'') = '' or coalesce(trim(p->>'address'),'') = '' then
    raise exception 'Completa todos los datos obligatorios.';
  end if;
  select * into cur from public.partners where owner_user_id = uid;
  if cur.id is not null and cur.status <> 'pendiente' and cur.pin_hash is not null and cur.terms_accepted_at is not null then
    raise exception 'Tu cuenta ya fue revisada. Para cambiar datos escríbenos por WhatsApp.';
  end if;
  if (cur.id is null or cur.pin_hash is null) and v_pin is null then raise exception 'Crea tu PIN de dueña.'; end if;
  if exists (select 1 from public.partners where ruc = v_ruc and owner_user_id is distinct from uid) then
    raise exception 'Ese RUC ya está registrado. Si es tu negocio, escríbenos por WhatsApp.';
  end if;
  if cur.id is null then
    insert into public.partners(owner_user_id, trade_name, legal_name, ruc, owner_name, owner_id_number, owner_phone, owner_email, invoice_email,
      address, reference, lat, lng, pin_hash, terms_version, terms_accepted_at)
    values (uid, trim(p->>'trade_name'), trim(p->>'legal_name'), v_ruc, trim(p->>'owner_name'), nullif(trim(p->>'owner_id_number'),''), trim(p->>'owner_phone'),
      (select email from auth.users where id = uid), nullif(trim(p->>'invoice_email'),''), trim(p->>'address'), nullif(trim(p->>'reference'),''),
      (p->>'lat')::double precision, (p->>'lng')::double precision, crypt(v_pin, gen_salt('bf')), p->>'terms_version', now())
    returning id into v_id;
  else
    update public.partners set trade_name = trim(p->>'trade_name'), legal_name = trim(p->>'legal_name'), ruc = v_ruc, owner_name = trim(p->>'owner_name'),
      owner_id_number = nullif(trim(p->>'owner_id_number'),''), owner_phone = trim(p->>'owner_phone'), invoice_email = nullif(trim(p->>'invoice_email'),''),
      address = trim(p->>'address'), reference = nullif(trim(p->>'reference'),''), lat = (p->>'lat')::double precision, lng = (p->>'lng')::double precision,
      pin_hash = case when v_pin is not null then crypt(v_pin, gen_salt('bf')) else pin_hash end,
      terms_version = p->>'terms_version', terms_accepted_at = now(), updated_at = now()
    where id = cur.id returning id into v_id;
    -- si TBS ya la había activado, sigue activa (solo completó su PIN y aceptó los términos)
  end if;
  insert into public.partner_events(partner_id, actor, action, detail)
  values (v_id, 'dueña', case when cur.id is null then 'registro' else 'editar_registro' end,
    jsonb_build_object('ruc', v_ruc, 'terms_version', p->>'terms_version', 'email', (select email from auth.users where id = uid), 'ua', left(p->>'ua', 200)));
  return json_build_object('ok', true);
end $$;

-- La dueña guarda la ruta del acuerdo firmado que subió a su carpeta
create or replace function public.partner_set_agreement(p_path text)
returns json language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null or split_part(p_path, '/', 1) <> auth.uid()::text then raise exception 'Archivo no válido.'; end if;
  update public.partners set agreement_path = p_path, agreement_uploaded_at = now(), agreement_checked_at = null, updated_at = now()
  where owner_user_id = auth.uid() returning id into v_id;
  if v_id is null then raise exception 'Primero completa el registro.'; end if;
  insert into public.partner_events(partner_id, actor, action, detail) values (v_id, 'dueña', 'subio_acuerdo', jsonb_build_object('path', p_path));
  return json_build_object('ok', true);
end $$;

-- Cambiar el PIN: solo la dueña con sesión, y con el PIN anterior
create or replace function public.partner_change_pin(p_old text, p_new text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_err text;
begin
  select id into v_id from public.partners where owner_user_id = auth.uid();
  if v_id is null then raise exception 'Inicia sesión como dueña.'; end if;
  if p_new !~ '^[0-9]{4,6}$' or p_new ~ '^(\d)\1+$' or p_new in ('1234','12345','123456','4321','654321') then raise exception 'Elige un PIN de 4 a 6 números que no sea fácil de adivinar.'; end if;
  v_err := private.partner_check_pin(v_id, p_old, 'dueña');
  if v_err is not null then return json_build_object('error', v_err); end if;
  update public.partners set pin_hash = crypt(p_new, gen_salt('bf')), updated_at = now() where id = v_id;
  insert into public.partner_events(partner_id, actor, action) values (v_id, 'dueña', 'cambio_pin');
  return json_build_object('ok', true);
end $$;

-- Nuevo enlace del equipo (si un empleado se va): el enlace anterior deja de funcionar
create or replace function public.partner_reset_employee_link(p_pin text)
returns json language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_key uuid := gen_random_uuid(); v_err text;
begin
  select id into v_id from public.partners where owner_user_id = auth.uid();
  if v_id is null then raise exception 'Inicia sesión como dueña.'; end if;
  v_err := private.partner_check_pin(v_id, p_pin, 'dueña');
  if v_err is not null then return json_build_object('error', v_err); end if;
  update public.partners set employee_key = v_key, updated_at = now() where id = v_id;
  insert into public.partner_events(partner_id, actor, action) values (v_id, 'dueña', 'nuevo_enlace_equipo');
  return json_build_object('employee_key', v_key);
end $$;

-- ¿La persona con sesión ya tiene registro? Si TBS la registró con su correo, la cuenta se enlaza sola aquí.
create or replace function public.partner_me()
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_mail text; p public.partners;
begin
  if uid is null then return null; end if;
  select * into p from public.partners where owner_user_id = uid;
  if p.id is null then
    select email into v_mail from auth.users where id = uid;
    update public.partners set owner_user_id = uid, updated_at = now()
    where lower(owner_email) = lower(v_mail) and owner_user_id is null returning * into p;
    if p.id is not null then
      insert into public.partner_events(partner_id, actor, action, detail) values (p.id, 'dueña', 'primer_ingreso', jsonb_build_object('email', v_mail));
    end if;
  end if;
  if p.id is null then return null; end if;
  return json_build_object('status', p.status, 'trade_name', p.trade_name, 'legal_name', p.legal_name, 'ruc', p.ruc, 'owner_name', p.owner_name,
    'owner_id_number', p.owner_id_number, 'owner_phone', p.owner_phone, 'invoice_email', p.invoice_email, 'address', p.address, 'reference', p.reference,
    'lat', p.lat, 'lng', p.lng, 'agreement', p.agreement_path is not null,
    'setup_done', p.pin_hash is not null and p.terms_accepted_at is not null, 'created_by_tbs', p.created_by_tbs);
end $$;

revoke all on function private.partner_ctx(text) from public, anon, authenticated;
grant execute on function public.partner_home(text), public.partner_save_sales(text, date, jsonb, text),
  public.partner_place_order(text, text, date, jsonb, text), public.partner_cancel_order(text, text, text) to anon, authenticated;
grant execute on function public.partner_register(jsonb), public.partner_set_agreement(text), public.partner_change_pin(text, text),
  public.partner_reset_employee_link(text), public.partner_me() to authenticated;
revoke execute on function public.partner_register(jsonb), public.partner_set_agreement(text), public.partner_change_pin(text, text),
  public.partner_reset_employee_link(text), public.partner_me() from public, anon;
revoke execute on function private.partner_next_delivery(public.partners) from public, anon, authenticated;

-- ---------- avisos ----------
-- Cada evento importante (pedido, cancelación, registro, acuerdo) avisa a TBS al celular y, si toca, un correo a la dueña.
create or replace function private.partner_event_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare sec text;
begin
  if new.action not in ('pedido', 'cancelar_pedido', 'registro', 'editar_registro', 'subio_acuerdo', 'primer_ingreso') then return new; end if;
  select value into sec from public.app_secrets where key = 'push_hook';
  if sec is null then return new; end if;
  perform net.http_post(url := 'https://btwuncihlkecnkjrgfhz.supabase.co/functions/v1/push',
    body := jsonb_build_object('action', 'aliado_evento', 'event_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', sec));
  return new;
end $$;
revoke execute on function private.partner_event_push() from public, anon, authenticated;
drop trigger if exists partner_events_push on public.partner_events;
create trigger partner_events_push after insert on public.partner_events for each row execute function private.partner_event_push();

-- Lo que TBS cambia en un pedido (confirmar, entregar, pagar, factura) también queda en la bitácora
create or replace function private.partner_order_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status or new.paid_at is distinct from old.paid_at or new.invoice_no is distinct from old.invoice_no then
    insert into public.partner_events(partner_id, actor, action, detail)
    values (new.partner_id, case when new.status = 'cancelado' and old.status <> 'cancelado' and new.cancel_reason like 'Cancelado por la dueña%' then 'dueña (PIN)' else 'tbs' end,
      'pedido_' || new.status, jsonb_build_object('code', new.code, 'antes', old.status, 'pagado', new.paid_at is not null, 'factura', new.invoice_no, 'recibio', new.received_by));
  end if;
  return new;
end $$;
revoke execute on function private.partner_order_log() from public, anon, authenticated;
drop trigger if exists partner_orders_log on public.partner_orders;
create trigger partner_orders_log after update on public.partner_orders for each row execute function private.partner_order_log();

-- Cada hora: recordatorio de cierre (24 h y 3 h antes) y venta sin anotar (a las 10h00)
create or replace function private.partner_reminders() returns void language plpgsql security definer set search_path = public, extensions as $$
declare sec text;
begin
  select value into sec from public.app_secrets where key = 'push_hook';
  if sec is null or not exists (select 1 from public.partners where status = 'activo') then return; end if;
  perform net.http_post(url := 'https://btwuncihlkecnkjrgfhz.supabase.co/functions/v1/push',
    body := jsonb_build_object('action', 'aliados_recordatorios'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', sec));
end $$;
revoke execute on function private.partner_reminders() from public, anon, authenticated;
select cron.unschedule('aliados-recordatorios') where exists (select 1 from cron.job where jobname = 'aliados-recordatorios');
select cron.schedule('aliados-recordatorios', '7 * * * *', $$select private.partner_reminders()$$);
