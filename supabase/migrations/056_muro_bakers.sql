-- The Bakery Side: muro "Así llegan a casa" (fotos y videos de clientes + reseñas, al final de la tienda)
-- Solo primer nombre y sector; nunca apellido, teléfono ni dirección (ver Términos → Fotos, videos y reseñas).
create table if not exists public.bakers_wall (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('foto', 'video')),
  media_url text not null,
  poster_url text,              -- imagen fija del video (se ve mientras carga)
  name text,                    -- primer nombre
  place text,                   -- sector: Urdesa, Samborondón...
  order_code text,              -- para saber de qué pedido salió (no se muestra)
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.bakers_wall enable row level security;
create policy "todos ven el muro" on public.bakers_wall for select using (active or private.is_master());
create policy "master maneja el muro" on public.bakers_wall for all using (private.is_master()) with check (private.is_master());
