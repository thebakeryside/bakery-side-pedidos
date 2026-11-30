-- The Bakery Side: embudo de compra en la web (cada paso, por sesión)
-- La tienda solo inserta; leer es solo para master (Master → Ventas y SQL).
-- Pasos: visita → agregar → carrito → checkout → ubicacion → envio → pago → enviar → pedido
-- Además: error (validación al enviar, con el mensaje), salida (la persona cerró o cambió de app en el checkout, con el último paso).
create table if not exists public.funnel_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  visitor text not null,          -- id anónimo del navegador (el mismo de upsell_events)
  session text not null,          -- una visita (se renueva al cerrar la pestaña)
  step text not null,
  device text,                    -- 'movil' o 'escritorio'
  value numeric(10,2),            -- envío cotizado, total del carrito o del pedido
  data jsonb not null default '{}'
);
alter table public.funnel_events enable row level security;
create policy "tienda registra pasos" on public.funnel_events for insert to anon, authenticated
  with check (
    step in ('visita','agregar','carrito','checkout','ubicacion','envio','pago','enviar','error','pedido','salida')
    and length(visitor) <= 64 and length(session) <= 64 and pg_column_size(data) <= 2048
  );
create policy "master lee pasos" on public.funnel_events for select using (private.is_master());
create index if not exists funnel_events_created on public.funnel_events (created_at desc);
create index if not exists funnel_events_session on public.funnel_events (session, step);

-- Resumen: cuántas sesiones llegaron a cada paso (y pagaron) entre dos fechas (hora de Guayaquil).
create or replace function public.funnel_summary(d_from date, d_to date) returns jsonb
language sql stable security definer set search_path = public, private as $$
  with ev as (
    select * from public.funnel_events
    where created_at >= (d_from::timestamp at time zone 'America/Guayaquil')
      and created_at <  ((d_to + 1)::timestamp at time zone 'America/Guayaquil')
  ),
  paid as (
    select distinct e.session from ev e join public.orders o on o.code = e.data->>'code'
    where e.step = 'pedido' and o.payment_status = 'pagado'
  ),
  steps(ord, step) as (values (1,'visita'),(2,'agregar'),(3,'carrito'),(4,'checkout'),(5,'ubicacion'),(6,'envio'),(7,'pago'),(8,'enviar'),(9,'pedido'))
  select case when not private.is_master() then null else jsonb_build_object(
    'steps', (select jsonb_agg(jsonb_build_object('step', s.step,
                'sesiones', (select count(distinct session) from ev where ev.step = s.step),
                'movil', (select count(distinct session) from ev where ev.step = s.step and device = 'movil')) order by s.ord) from steps s),
    'pagado', (select count(*) from paid),
    'errores', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select data->>'msg' msg, count(*) n from ev where step = 'error' group by 1) x),
    'salidas', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select data->>'last' ultimo_paso, count(*) n from ev where step = 'salida' group by 1) x)
  ) end
$$;
revoke all on function public.funnel_summary(date, date) from public;
grant execute on function public.funnel_summary(date, date) to authenticated;
