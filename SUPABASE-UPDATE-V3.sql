-- TOULI STORE — MIZ AJOU V3 (stòk, nòt entèn kòmand). Kouri yon fwa nan Supabase > SQL Editor. Kouri V2 anvan.
alter table public.products add column if not exists stock integer;            -- vid = san limit
alter table public.orders   add column if not exists admin_note text not null default '';
