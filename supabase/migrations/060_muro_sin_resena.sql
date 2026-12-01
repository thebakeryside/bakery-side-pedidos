-- Muro: show_review = false deja la foto sola (sin la reseña del cliente del pedido encima).
alter table public.bakers_wall add column if not exists show_review boolean not null default true;
create or replace function public.wall_items()
 returns table(kind text, media_url text, poster_url text, name text, rating integer, comment text)
 language sql stable security definer set search_path to 'public'
as $function$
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
  limit 30
$function$;
update public.bakers_wall set show_review = false where order_code = 'BS-1128';
