-- =====================================================================
-- TOULI STORE — MIZ AJOU V9 (dropshipping: founisè, lyen, kou — PRIVE, sèlman admin wè yo)
-- Kouri yon fwa nan Supabase > SQL Editor > Run. Ou ka kouri l plizyè fwa san danje.
-- Kouri V8 anvan. Pa gen anyen ki efase.
-- =====================================================================
create table if not exists public.product_sources (
  product_id bigint primary key,
  mode text not null default 'own',            -- own = mwen fè l | dropship = founisè voye l
  supplier text not null default '',
  url text not null default '',
  cost numeric(10,2) not null default 0,
  notes text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.product_sources enable row level security;
drop policy if exists product_sources_admin on public.product_sources;
create policy product_sources_admin on public.product_sources for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.product_sources from anon;
grant select, insert, update, delete on public.product_sources to authenticated;
-- Pa gen okenn règ pou "anon": vizitè sit la pa janm ka li founisè a, lyen an, ni kou a.
