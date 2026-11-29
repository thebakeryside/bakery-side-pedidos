-- The Bakery Side: Cocina → Recetas (modo cocina en el celular)
-- Los pasos viven en cost_recipes.steps: [{ "t": "Hornear a 180 °C", "min": 18 }]. "min" es opcional (temporizador).
-- Cocina (admin) lee recetas e ingredientes SIN costos por kitchen_recipes(); las tablas de costos siguen solo para master.
alter table public.cost_recipes add column if not exists steps jsonb not null default '[]';

create or replace function public.kitchen_recipes() returns jsonb
language sql stable security definer set search_path = public, private as $$
  select case when not private.is_admin() then null else coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'name', r.name, 'yield_qty', r.yield_qty, 'yield_unit', r.yield_unit, 'notes', r.notes, 'steps', r.steps,
    'updated_at', r.updated_at,
    'ingredients', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'qty', ri.qty, 'unit', i.unit) order by ri.id)
        from public.cost_recipe_items ri join public.cost_items i on i.id = ri.item_id
        where ri.recipe_id = r.id and i.kind = 'ingrediente'), '[]'::jsonb)
  ) order by r.name), '[]'::jsonb) end
  from public.cost_recipes r
$$;
revoke all on function public.kitchen_recipes() from public;
grant execute on function public.kitchen_recipes() to authenticated;

create or replace function public.save_recipe_steps(rid bigint, s jsonb) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_admin() then raise exception 'Sin permiso'; end if;
  if jsonb_typeof(s) <> 'array' then raise exception 'Pasos inválidos'; end if;
  update public.cost_recipes set steps = s, updated_at = now() where id = rid;
end $$;
revoke all on function public.save_recipe_steps(bigint, jsonb) from public;
grant execute on function public.save_recipe_steps(bigint, jsonb) to authenticated;
