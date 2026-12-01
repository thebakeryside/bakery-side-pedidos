-- Mil latitas: el contador muestra el PRIMER NOMBRE de quien sumó la última vez (decisión de Boris, 1 dic 2026).
-- Nunca apellido ni datos. Si el primer nombre no parece un nombre (números, símbolos, muy largo), sale null y la web dice "alguien".
CREATE OR REPLACE FUNCTION public.mil_latitas()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select json_build_object(
    'sumadas', coalesce(sum(n), 0),
    'compartimos', coalesce(sum(n), 0) / 10,
    'ultima', max(at),
    'ultima_n', (select n from private.mil_latitas_rows() order by at desc limit 1),
    'ultima_nombre', (select case when nm ~ '^[[:alpha:]áéíóúüñÁÉÍÓÚÜÑ]{2,15}$' then initcap(lower(nm)) end
                      from (select split_part(trim(o.customer_name), ' ', 1) nm
                            from private.mil_latitas_rows() r join orders o on o.id = r.order_id
                            order by r.at desc limit 1) x),
    'notitas', (select count(*) from orders where mil_note is not null and status <> 'cancelado' and (status <> 'pendiente_pago' or payment_status in ('pagado', 'en_revision'))))
  from private.mil_latitas_rows()
$function$;
