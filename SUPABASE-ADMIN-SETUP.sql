-- Touli Store: admin authentication setup
-- Run this in Supabase SQL Editor. It does not create or modify product/order tables.

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admins a
    where a.user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Apre ou fin kreye itilizatè a nan Authentication > Users,
-- ranplase email ki anba a ak imèl egzak kont Admin lan epi egzekite pati sa a.
insert into public.admins (user_id)
select id from auth.users
where lower(email) = lower('IMEL-ADMIN-OU@EGZANP.COM')
on conflict (user_id) do nothing;
