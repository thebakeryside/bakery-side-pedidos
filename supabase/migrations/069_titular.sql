-- «Dueña» → «titular» (persona titular) en los mensajes y en la bitácora de aliados (7 dic 2026).
-- Reescribe las funciones partner_* tomando su definición actual y cambiando solo los textos.
do $$
declare f text; d text;
begin
  foreach f in array array[
    'private.partner_ctx(text)', 'public.partner_save_sales(text,date,jsonb,text)',
    'public.partner_place_order(text,text,date,jsonb,text)', 'public.partner_cancel_order(text,text,text)',
    'public.partner_register(jsonb)', 'public.partner_set_agreement(text)', 'public.partner_change_pin(text,text)',
    'public.partner_reset_employee_link(text)', 'public.partner_me()', 'private.partner_order_log()'] loop
    d := pg_get_functiondef(f::regprocedure);
    d := replace(d, 'Cancelado por la dueña', 'Cancelado por titular');
    d := replace(d, 'Inicia sesión como dueña', 'Inicia sesión como titular de la cuenta');
    d := replace(d, 'PIN de dueña', 'PIN de titular');
    d := replace(d, 'la dueña', 'la persona titular');
    d := replace(d, 'La dueña', 'La persona titular');
    d := replace(d, 'dueña', 'titular');
    d := replace(d, 'Dueña', 'Titular');
    execute d;
  end loop;
end $$;
update public.partner_events set actor = replace(replace(actor, 'dueña', 'titular'), 'Dueña', 'Titular') where actor ilike '%dueña%';
update public.partner_orders set placed_by = replace(placed_by, 'dueña', 'titular'), cancel_reason = replace(cancel_reason, 'Cancelado por la dueña', 'Cancelado por titular')
  where placed_by like '%dueña%' or cancel_reason like '%dueña%';
update public.partner_sales set recorded_by = 'Titular' where recorded_by = 'Dueña';
