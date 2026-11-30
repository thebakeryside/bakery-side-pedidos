-- The Bakery Side: reseña destacada por producto (se ve en la tarjeta del menú, sin tocar nada)
-- La más reciente de 4 o 5 estrellas, comprobada, con comentario de hasta 120 caracteres.
create or replace function public.review_snippets() returns table(product_id bigint, author text, rating integer, comment text)
language sql stable security definer set search_path = public as $$
  select distinct on (product_id) product_id, author, rating, comment
  from public.reviews
  where status = 'publicada' and verified and rating >= 4 and length(trim(coalesce(comment, ''))) between 3 and 120
  order by product_id, coalesce(approved_at, created_at) desc
$$;
revoke all on function public.review_snippets() from public;
grant execute on function public.review_snippets() to anon, authenticated;
