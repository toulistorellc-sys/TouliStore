-- =====================================================================
-- TOULI STORE — KONFIGIRASYON KONPLÈ SUPABASE (admin + tab + sekirite + pwodwi)
-- Kouri TOUT fichye sa a yon sèl fwa nan Supabase > SQL Editor > Run.
-- Ou ka kouri l plizyè fwa san danje (pa efase anyen ki egziste deja).
-- =====================================================================

-- 1) ADMIN ------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.admins a where a.user_id = auth.uid()); $$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Imèl admin lan (itilizatè a dwe deja egziste nan Authentication > Users)
insert into public.admins (user_id)
select id from auth.users where lower(email) = lower('toulistorellc@gmail.com')
on conflict (user_id) do nothing;

-- 2) TAB --------------------------------------------------------------
create table if not exists public.products (
  id bigint primary key,
  name text not null default 'Nouvo pwodwi',
  cat text not null default 'Lòt',
  price numeric(10,2) not null default 0,
  bonus text not null default '',
  img text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.carriers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  created_at timestamptz not null default now(),
  total numeric(10,2) not null default 0,
  status text not null default 'nouvo',
  method text not null default '',
  customer jsonb not null default '{}'::jsonb,
  items jsonb not null default '[]'::jsonb,
  meta jsonb not null default '{}'::jsonb,
  carrier_id uuid references public.carriers(id) on delete set null,
  tracking text not null default ''
);

create table if not exists public.settings (
  key text primary key,
  value text not null default ''
);

create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  path text not null default '/'
);
create index if not exists page_views_created_idx on public.page_views(created_at);
create index if not exists orders_created_idx on public.orders(created_at desc);

-- 3) SEKIRITE (RLS) -----------------------------------------------------
alter table public.products   enable row level security;
alter table public.carriers   enable row level security;
alter table public.orders     enable row level security;
alter table public.settings   enable row level security;
alter table public.page_views enable row level security;

-- retire ansyen règ (si ou kouri script la ankò)
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname='public' and tablename in ('products','carriers','orders','settings','page_views','admins')
  loop execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename); end loop;
end $$;

-- products: tout moun wè pwodwi aktif yo; sèlman admin modifye
create policy products_read  on public.products for select to anon, authenticated using (active or public.is_admin());
create policy products_admin on public.products for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- settings (tèks paj dakèy): tout moun li; sèlman admin ekri
create policy settings_read  on public.settings for select to anon, authenticated using (true);
create policy settings_admin on public.settings for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- orders: kliyan sou sit la ka sèlman AJOUTE yon kòmand nouvo; sèlman admin li/modifye/efase
create policy orders_insert on public.orders for insert to anon, authenticated
  with check (status = 'nouvo' and carrier_id is null and tracking = '');
create policy orders_admin  on public.orders for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- carriers: sèlman admin
create policy carriers_admin on public.carriers for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- page_views: vizitè ajoute; sèlman admin li
create policy views_insert on public.page_views for insert to anon, authenticated with check (true);
create policy views_admin  on public.page_views for select to authenticated using (public.is_admin());

-- admins: yon itilizatè ka wè sèlman liy pa li
create policy admins_self on public.admins for select to authenticated using (user_id = auth.uid());

-- 4) PÈMISYON ---------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.products, public.settings to anon, authenticated;
grant insert on public.orders, public.page_views to anon, authenticated;
grant select, insert, update, delete on public.products, public.settings, public.carriers, public.orders to authenticated;
grant select on public.page_views to authenticated;

-- 5) PWODWI SIT LA (kopi 27 pwodwi ki nan index.html) --------------------
insert into public.products (id, name, cat, price, bonus, img, active) values
  (1, 'Personalized Tumbler 20oz', 'Drinkware', 24.99, 'Free name personalization', 'assets/tumbler.jpg', true),
  (2, 'Photo Canvas Print', 'Prints', 39.99, 'Bonus digital preview', 'assets/canvas.jpg', true),
  (3, 'Custom Photo Phone Case', 'Accessories', 22.99, 'Free design placement', 'assets/phone-case.jpg', true),
  (4, 'Personalized Ceramic Mug', 'Drinkware', 16.99, 'Free gift note', 'assets/mug.jpg', true),
  (5, 'Custom Tote Bag', 'Bags', 19.99, 'Free name or date', 'assets/tote.jpg', true),
  (6, 'Birthday Graphic T-Shirt', 'Apparel', 21.99, 'Free simple text edit', 'assets/shirt.jpg', true),
  (7, 'Matching Couple T-Shirts (set of 2)', 'Apparel', 39.99, 'Free matching layout', 'assets/couple-shirts.jpg', true),
  (8, 'Custom Photo Banner', 'Prints', 34.99, 'Free layout consultation', 'assets/banner.jpg', true),
  (9, 'Custom Trucker Hat – Family Fist Bump', 'Accessories', 19.99, 'Free name on the hat', 'assets/cap-papa.jpg', true),
  (10, 'Custom Fitted Cap (patches & pins)', 'Accessories', 34.99, 'Free patch placement', 'assets/cap-fitted.jpg', true),
  (11, 'Custom Varsity Jacket', 'Apparel', 54.99, 'Free logo placement', 'assets/varsity-jacket.jpg', true),
  (12, 'Haiti Soccer Jersey – Blue', 'Apparel', 29.99, 'Free name & number', 'assets/haiti-jersey-blue.jpg', true),
  (13, 'Haiti Soccer Jersey – White', 'Apparel', 29.99, 'Free name & number', 'assets/haiti-jersey-white.jpg', true),
  (14, 'Photo Tumbler 40oz with Handle', 'Drinkware', 29.99, 'Free photo & name layout', 'assets/tumbler-40oz.jpg', true),
  (15, 'Custom Foldable Phone Case', 'Accessories', 26.99, 'Free design placement', 'assets/fold-case.jpg', true),
  (16, 'Custom Name Ring', 'Rings', 29.99, 'Free gift box', 'assets/ring-name.jpg', true),
  (17, 'Engraved Initial Signet Ring', 'Rings', 44.99, 'Free plate shape choice', 'assets/ring-signet.jpg', true),
  (18, 'Matching Couple Rings (set of 2)', 'Rings', 54.99, 'Free engraving on both rings', 'assets/ring-couple.jpg', true),
  (19, 'Birthstone Ring', 'Rings', 39.99, 'Free inside engraving', 'assets/ring-birthstone.jpg', true),
  (20, 'Photo Memory Heart Ring', 'Rings', 36.99, 'Free photo touch-up', 'assets/ring-photo.jpg', true),
  (21, 'Haiti Flag Enamel Ring', 'Rings', 27.99, 'Free gift box', 'assets/ring-haiti.jpg', true),
  (22, 'Classic Engraved Band', 'Rings', 24.99, 'Free engraving', 'assets/ring-band.jpg', true),
  (23, 'Infinity Promise Ring', 'Rings', 31.99, 'Free gift box', 'assets/ring-infinity.jpg', true),
  (24, 'Mom’s Family Birthstone Ring (3 stones)', 'Rings', 59.99, 'Free gift box', 'assets/ring-family.jpg', true),
  (25, 'Men’s Square Signet Ring', 'Rings', 49.99, 'Free monogram layout', 'assets/ring-signet-men.jpg', true),
  (26, 'Kids Name Ring (small sizes)', 'Rings', 19.99, 'Free gift box', 'assets/ring-kids.jpg', true),
  (27, 'Crystal Solitaire Promise Ring', 'Rings', 42.99, 'Free inside engraving', 'assets/ring-solitaire.jpg', true)
on conflict (id) do nothing;
