-- =====================================================================
-- TOULI STORE — MIZ AJOU V2 (mesaj, swivi UPS, editè sit)
-- Kouri TOUT fichye sa a yon sèl fwa nan Supabase > SQL Editor > Run.
-- Ou ka kouri l plizyè fwa san danje. Kouri SUPABASE-FULL-SETUP.sql anvan si se premye fwa.
-- =====================================================================

-- 1) MESAJ (fòm kontak sit la) -----------------------------------------
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null default '',
  email text not null default '',
  topic text not null default '',
  order_id text not null default '',
  body text not null default '',
  is_read boolean not null default false,
  replied boolean not null default false
);
alter table public.messages enable row level security;
drop policy if exists messages_insert on public.messages;
drop policy if exists messages_admin  on public.messages;
create policy messages_insert on public.messages for insert to anon, authenticated
  with check (is_read = false and replied = false and length(body) between 1 and 5000 and length(name) <= 200 and length(email) <= 200);
create policy messages_admin on public.messages for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant insert on public.messages to anon, authenticated;
grant select, update, delete on public.messages to authenticated;

-- 2) SWIVI KÒMAND (UPS / USPS) ------------------------------------------
alter table public.orders add column if not exists ship_carrier text not null default 'UPS';
alter table public.orders add column if not exists location text not null default '';
alter table public.orders add column if not exists events jsonb not null default '[]'::jsonb;
alter table public.orders add column if not exists seen boolean not null default false;

-- UPS kòm konpayi livrezon pa defo
insert into public.carriers (name, email, phone)
select 'UPS', '', '' where not exists (select 1 from public.carriers where lower(name) = 'ups');

-- Kliyan an ka wè kote kòmand li ye (sèlman si l bay nimewo kòmand + imèl li)
create or replace function public.track_order(p_id text, p_email text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('status', o.status, 'tracking', o.tracking, 'carrier', o.ship_carrier,
                            'location', o.location, 'events', o.events)
  from public.orders o
  where o.id = p_id
    and lower(coalesce(o.meta->>'email', o.customer->>'e', '')) = lower(trim(p_email))
$$;
revoke all on function public.track_order(text, text) from public;
grant execute on function public.track_order(text, text) to anon, authenticated;

-- 3) DESKRIPSYON PWODWI --------------------------------------------
alter table public.products add column if not exists descr text not null default '';

-- 4) NOTIFIKASYON AN TAN REYÈL ------------------------------------------
do $$ begin
  begin alter publication supabase_realtime add table public.messages; exception when others then null; end;
  begin alter publication supabase_realtime add table public.orders;   exception when others then null; end;
end $$;
