-- =====================================================================
-- TOULI STORE — MIZ AJOU V12
--   1) Vre avi kliyan (etwal 1–5, dat, "Achat vérifié", repons boutik la)
--   2) Dropshipping otomatik pa API (CJdropshipping, Prodigi)
--   3) Yon ti tab prive pou kenbe jeton API yo (sèlman sèvè a wè l)
-- Kouri TOUT fichye a yon fwa nan Supabase > SQL Editor > Run.
-- Ou ka kouri l plizyè fwa san danje. Li pa efase anyen.
-- =====================================================================

-- 1) AVI KLIYAN -------------------------------------------------------
create table if not exists public.reviews (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  product_id bigint not null,
  name text not null check (char_length(name) between 1 and 60),
  stars int not null check (stars between 1 and 5),
  body text not null default '' check (char_length(body) <= 1500),
  status text not null default 'published' check (status in ('published','hidden')),
  hide_reason text not null default '',
  reply text not null default '' check (char_length(reply) <= 1500),
  reply_at timestamptz,
  verified boolean not null default false,
  source text not null default 'site',   -- site | email | whatsapp | phone | other
  order_id text not null default ''
);
create index if not exists reviews_product_idx on public.reviews(product_id, created_at desc);

alter table public.reviews enable row level security;
drop policy if exists reviews_read on public.reviews;
drop policy if exists reviews_admin on public.reviews;
-- Tout moun wè avi ki PIBLIYE yo; admin wè tout.
create policy reviews_read  on public.reviews for select to anon, authenticated using (status = 'published' or public.is_admin());
create policy reviews_admin on public.reviews for all    to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.reviews from anon;
-- Vizitè yo pa janm wè nimewo kòmand lan ni rezon kache a.
grant select (id, created_at, product_id, name, stars, body, reply, reply_at, verified, source, status) on public.reviews to anon;
grant select, insert, update, delete on public.reviews to authenticated;

-- Kliyan voye avi a pa fonksyon sa a (yo pa ka ekri dirèkteman nan tab la).
-- Si nimewo kòmand + imèl la koresponn ak yon vre kòmand ki gen pwodwi a → "Achat vérifié".
create or replace function public.submit_review(p_product bigint, p_name text, p_stars int, p_body text,
                                                p_order text default '', p_email text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ok boolean := false; v_name text := left(trim(coalesce(p_name,'')), 60); v_body text := left(trim(coalesce(p_body,'')), 1500);
begin
  if v_name = '' then raise exception 'name_required'; end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'stars_invalid'; end if;
  if char_length(v_body) < 3 then raise exception 'text_too_short'; end if;
  if not exists (select 1 from public.products where id = p_product) then raise exception 'product_unknown'; end if;
  -- anti-spam: menm tèks la de fwa, oswa twòp avi sou yon pwodwi nan yon èdtan
  if exists (select 1 from public.reviews where product_id = p_product and body = v_body) then raise exception 'duplicate'; end if;
  if (select count(*) from public.reviews where product_id = p_product and created_at > now() - interval '1 hour') >= 10 then raise exception 'too_many'; end if;
  if coalesce(trim(p_order),'') <> '' and coalesce(trim(p_email),'') <> '' then
    select exists (
      select 1 from public.orders o, jsonb_array_elements(coalesce(o.items,'[]'::jsonb)) x
      where o.id = trim(p_order)
        and lower(coalesce(o.meta->>'email', o.customer->>'e', '')) = lower(trim(p_email))
        and (x->>'id') = p_product::text) into v_ok;
    if v_ok and exists (select 1 from public.reviews where order_id = trim(p_order) and product_id = p_product) then raise exception 'already_reviewed'; end if;
  end if;
  insert into public.reviews (product_id, name, stars, body, verified, source, order_id)
  values (p_product, v_name, p_stars, v_body, v_ok, 'site', case when v_ok then trim(p_order) else '' end);
  return jsonb_build_object('ok', true, 'verified', v_ok);
end $$;
revoke all on function public.submit_review(bigint,text,int,text,text,text) from public;
grant execute on function public.submit_review(bigint,text,int,text,text,text) to anon, authenticated;

-- 2) DROPSHIPPING PA API ---------------------------------------------
alter table public.product_sources add column if not exists supplier_email text not null default '';
alter table public.product_sources add column if not exists webhook_url   text not null default '';
alter table public.product_sources add column if not exists supplier_sku  text not null default '';
alter table public.product_sources add column if not exists auto_forward  boolean not null default false;
alter table public.product_sources add column if not exists api           text not null default '';   -- '' | cj | prodigi
alter table public.product_sources add column if not exists print_url     text not null default '';   -- Prodigi: lyen imaj pou enprime

create table if not exists public.dropship_orders (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  order_id text not null,
  product_id bigint not null,
  line int not null default 0,
  supplier text not null default '',
  channel text not null default '',
  status text not null default 'pending',
  detail text not null default '',
  unique (order_id, product_id, line)
);
alter table public.dropship_orders add column if not exists external_id text not null default '';
alter table public.dropship_orders enable row level security;
drop policy if exists dropship_orders_admin on public.dropship_orders;
create policy dropship_orders_admin on public.dropship_orders for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.dropship_orders from anon;
grant select, insert, update, delete on public.dropship_orders to authenticated;

-- 3) JETON API PRIVE (pa gen okenn règ: sèlman kle "service role" sèvè a ka li l)
create table if not exists public.integration_tokens (
  key text primary key,
  value text not null default '',
  expires_at timestamptz
);
alter table public.integration_tokens enable row level security;
revoke all on public.integration_tokens from anon, authenticated;
