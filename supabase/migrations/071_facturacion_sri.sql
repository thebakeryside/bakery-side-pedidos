-- 071 · Facturación electrónica propia (SRI): numeración y registro de comprobantes.
-- Solo master puede leer; todo lo escribe la función sri con service role.

create table if not exists public.sri_secuenciales (
  ambiente text not null check (ambiente in ('1','2')),   -- 1 pruebas · 2 producción
  cod_doc  text not null,                                -- 01 factura · 04 nota de crédito
  estab    text not null default '001',
  pto_emi  text not null default '001',
  ultimo   integer not null default 0,
  primary key (ambiente, cod_doc, estab, pto_emi)
);

create table if not exists public.sri_documentos (
  id uuid primary key default gen_random_uuid(),
  ambiente text not null check (ambiente in ('1','2')),
  cod_doc text not null default '01',
  numero text not null,                          -- 001-001-000000001
  secuencial integer not null,
  clave_acceso text not null unique,
  origen text not null check (origen in ('pedido','aliado','manual','prueba')),
  origen_id text,                                -- código del pedido (BS-…, AL-…)
  comprador jsonb not null,
  totales jsonb not null,
  xml_firmado text not null,
  xml_autorizado text,
  estado text not null default 'firmado'
    check (estado in ('firmado','recibida','devuelta','autorizado','no_autorizado','error')),
  mensajes jsonb,
  numero_autorizacion text,
  fecha_autorizacion timestamptz,
  email_enviado_at timestamptz,
  doc_modificado uuid references public.sri_documentos(id), -- notas de crédito
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sri_documentos_origen on public.sri_documentos (origen, origen_id);
create index if not exists sri_documentos_estado on public.sri_documentos (estado, ambiente);

-- Clave para llamadas internas a la función sri (pruebas y tareas); se puede rotar o vaciar
create table if not exists public.sri_config (
  id boolean primary key default true check (id),
  admin_key text,
  ambiente_activo text not null default '1' check (ambiente_activo in ('1','2')),
  ruc_proveedor text                              -- Res. NAC-DGERCGC26-00000027 (pendiente del contador)
);
insert into public.sri_config (id, admin_key) values (true, encode(gen_random_bytes(16), 'hex')) on conflict (id) do nothing;

alter table public.sri_secuenciales enable row level security;
alter table public.sri_documentos enable row level security;
alter table public.sri_config enable row level security;
drop policy if exists sri_documentos_master on public.sri_documentos;
create policy sri_documentos_master on public.sri_documentos for select using (private.is_master());

-- Siguiente número (con bloqueo de fila: dos facturas a la vez nunca reciben el mismo)
create or replace function public.sri_siguiente_secuencial(p_ambiente text, p_cod_doc text, p_estab text default '001', p_pto text default '001')
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into sri_secuenciales (ambiente, cod_doc, estab, pto_emi, ultimo) values (p_ambiente, p_cod_doc, p_estab, p_pto, 0)
    on conflict do nothing;
  update sri_secuenciales set ultimo = ultimo + 1
    where ambiente = p_ambiente and cod_doc = p_cod_doc and estab = p_estab and pto_emi = p_pto
    returning ultimo into n;
  return n;
end $$;
revoke all on function public.sri_siguiente_secuencial(text, text, text, text) from public, anon, authenticated;
