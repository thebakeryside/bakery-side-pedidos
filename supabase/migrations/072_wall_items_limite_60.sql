-- 14 dic: se publicaron todas las fotos del muro «Nuestros bakers» (33); el límite pasa de 30 a 60.
CREATE OR REPLACE FUNCTION public.wall_items()
 RETURNS TABLE(kind text, media_url text, poster_url text, name text, rating integer, comment text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select w.kind, w.media_url, w.poster_url, w.name, r.rating, r.comment
  from public.bakers_wall w
  left join public.orders o on o.code = w.order_code and w.show_review
  left join lateral (
    select rv.rating, trim(rv.comment) comment from public.reviews rv
    where o.user_id is not null and rv.user_id = o.user_id and rv.status = 'publicada' and rv.verified
      and rv.rating >= 4 and length(trim(coalesce(rv.comment,''))) between 3 and 90
    order by coalesce(rv.approved_at, rv.created_at) desc limit 1
  ) r on true
  where w.active
  order by w.sort, w.created_at desc
  limit 60
$function$;
