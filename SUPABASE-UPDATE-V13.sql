-- =====================================================================
-- TOULI STORE — MIZ AJOU V13: EKONOMI POU PLAN GRATIS SUPABASE LA
--   1) orders_lite: admin lan li kòmand yo SAN foto yo (anpil mwens done ki soti)
--   2) set_order_photo: boutik la ranplase foto kliyan an pa yon lyen R2
--      (foto a kite baz done a → plis plas, mwens done ki soti)
--   3) supabase_usage: montre gwosè baz done a nan Admin → Espace
-- Kouri TOUT fichye a yon fwa nan Supabase > SQL Editor > Run.
-- Ou ka kouri l plizyè fwa san danje. Li pa efase okenn kòmand.
-- =====================================================================

-- 1) Retire foto "data:image" yo nan lis atik yo (pou lekti sèlman)
create or replace function public.strip_photos(p_items jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select case when jsonb_typeof(p_items) <> 'array' then coalesce(p_items, '[]'::jsonb) else (
    select coalesce(jsonb_agg(
      case when jsonb_typeof(x) = 'object' then
        (x - 'photo' - 'thumb')
        || case when coalesce(x->>'photo','') like 'data:%' then '{"photo":"db"}'::jsonb
                when x ? 'photo' then jsonb_build_object('photo', x->'photo') else '{}'::jsonb end
        || case when coalesce(x->>'thumb','') like 'data:%' or not (x ? 'thumb') then '{}'::jsonb
                else jsonb_build_object('thumb', x->'thumb') end
      else x end order by ord), '[]'::jsonb)
    from jsonb_array_elements(p_items) with ordinality as t(x, ord)) end
$$;

drop view if exists public.orders_lite;
create view public.orders_lite with (security_invoker = true) as
select o.id, o.created_at, o.status,
       (o.items::text like '%"data:image%') as has_db_photo,
       (to_jsonb(o) - 'items') || jsonb_build_object('items', public.strip_photos(o.items)) as row
from public.orders o;
-- security_invoker = menm règ sekirite ak tab orders la: sèlman admin wè kòmand yo.
revoke all on public.orders_lite from anon;
grant select on public.orders_lite to authenticated;

-- 2) Kliyan an (apre peman) ranplase foto a pa lyen R2 a — sèlman pou PWÒP kòmand li,
--    sèlman pandan 24 èdtan, epi sèlman si foto a toujou anndan baz done a.
create or replace function public.set_order_photo(p_order text, p_email text, p_line int, p_url text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if p_url is null or p_url !~ '^https://[^[:space:]"<>]+$' or length(p_url) > 500 then return false; end if;
  select o.items into v from public.orders o
   where o.id = p_order
     and lower(coalesce(o.meta->>'email', o.customer->>'e', '')) = lower(trim(coalesce(p_email,'')))
     and o.created_at > now() - interval '1 day'
   for update;
  if v is null or jsonb_typeof(v) <> 'array' or p_line is null or p_line < 0 or p_line >= jsonb_array_length(v) then return false; end if;
  if coalesce(v->p_line->>'photo','') not like 'data:image%' then return false; end if;
  update public.orders set items = jsonb_set(items, array[p_line::text, 'photo'], to_jsonb(p_url)) where id = p_order;
  return true;
end $$;
revoke all on function public.set_order_photo(text,text,int,text) from public;
grant execute on function public.set_order_photo(text,text,int,text) to anon, authenticated;

-- 3) Gwosè baz done a (sèlman admin)
create or replace function public.supabase_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'orders_bytes', pg_total_relation_size('public.orders'),
    'orders', (select count(*) from public.orders),
    'orders_with_db_photo', (select count(*) from public.orders where items::text like '%"data:image%'));
end $$;
revoke all on function public.supabase_usage() from public, anon;
grant execute on function public.supabase_usage() to authenticated;
