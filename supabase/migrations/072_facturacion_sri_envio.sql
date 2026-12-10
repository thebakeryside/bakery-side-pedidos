-- 072 · Facturación SRI: textos oficiales del emisor, PDF guardado y correo
alter table public.sri_config add column if not exists nombre_comercial text; -- se llena cuando esté registrado en el RUC
alter table public.sri_config add column if not exists dir_matriz text not null default 'GUAYAS / GUAYAQUIL / TARQUI / URB. BELLAVISTA SOL17 Y MAZ. 63';
alter table public.sri_documentos add column if not exists ride_path text;
alter table public.sri_documentos add column if not exists email_destino text;
alter table public.sri_documentos add column if not exists info_adicional jsonb;
insert into storage.buckets (id, name, public, file_size_limit) values ('facturas','facturas', false, 2097152) on conflict (id) do nothing;
