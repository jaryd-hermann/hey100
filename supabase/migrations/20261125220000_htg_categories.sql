-- htg.chat: more categories, and a second (optional) category per product (D25).
-- `category` stays the primary: it alone drives placement and the 2/month change
-- rule. `category_2` is shown on profiles and never moves anyone between groups.

insert into public.categories (slug, label, short_label, sort) values
  ('marketplace', 'Marketplace', 'Marketplace', 6),
  ('fintech', 'Fintech', 'Fintech', 7),
  ('health', 'Health & fitness', 'Health', 8),
  ('edtech', 'Education', 'Education', 9),
  ('creator', 'Creator tools', 'Creator', 10),
  ('productivity', 'Productivity', 'Productivity', 11),
  ('newsletter', 'Newsletter & media', 'Media', 12),
  ('community', 'Community', 'Community', 13),
  ('agency', 'Agency & services', 'Agency', 14),
  ('games', 'Games', 'Games', 15),
  ('hardware', 'Hardware', 'Hardware', 16)
on conflict (slug) do nothing;

alter table public.products
  add column category_2 text references public.categories (slug),
  add constraint products_category_2_differs check (category_2 is distinct from category);

-- Making the second category primary (change_primary_category) swaps the two.
create or replace function app.swap_product_categories()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.category_2 is not distinct from new.category then
    new.category_2 := case when tg_op = 'UPDATE' and old.category is distinct from new.category then old.category end;
  end if;
  return new;
end;
$$;

grant execute on function app.swap_product_categories() to authenticated;

create trigger products_swap_categories
  before insert or update of category, category_2 on public.products
  for each row execute function app.swap_product_categories();

-- Same columns as before, plus the second category at the end.
create or replace view public.profile_cards
with (security_invoker = false)
as
select
  p.id,
  p.name,
  p.avatar_path,
  p.bio,
  p.socials,
  p.is_official,
  p.primary_category,
  case
    when rc.status = 'verified' or (rc.status = 'disconnected' and rc.grace_until > now()) then rc.band_id
  end as band_id,
  case when p.show_exact_mrr and rc.status = 'verified' then rc.mrr_cents end as exact_mrr_cents,
  case when rc.status = 'verified' then rc.provider end as revenue_provider,
  pr.name as product_name,
  pr.icon_path as product_icon_path,
  pr.one_liner as product_one_liner,
  pr.url as product_url,
  pr.category as product_category,
  p.created_at,
  pr.category_2 as product_category_2
from public.profiles p
left join public.revenue_connections rc on rc.user_id = p.id
left join public.products pr on pr.user_id = p.id
where (select auth.uid()) is not null
  and p.banned_at is null;

revoke all on public.profile_cards from anon;
grant select on public.profile_cards to authenticated;
