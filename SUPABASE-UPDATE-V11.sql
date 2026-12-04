-- TOULI STORE — MIZ AJOU V11 (vizit pa peyi / eta / vil — ECONOMIK, prèske pa pran espas)
-- Kouri yon fwa nan Supabase > SQL Editor > Run. Ou ka kouri l plizyè fwa san danje.
-- Pa gen yon liy pa vizit ankò: se yon SÈL liy pa jou + pa kote (peyi/eta/vil) ak yon konte.
-- Yon sit ki gen 10 000 vizit pa jou ap itilize kèk santèn liy pa jou, pa 10 000.
-- Done ki gen plis pase 90 jou efase otomatikman, epi gen bouton efase nan admin.
-- =====================================================================
create table if not exists public.visit_stats (
  day date not null default ((now() at time zone 'America/Santo_Domingo')::date),
  country text not null default '',
  region  text not null default '',
  city    text not null default '',
  hits    integer not null default 0,
  primary key (day, country, region, city)
);
alter table public.visit_stats enable row level security;
drop policy if exists visit_stats_admin on public.visit_stats;
create policy visit_stats_admin on public.visit_stats for select to authenticated using (public.is_admin());
revoke all on public.visit_stats from anon, authenticated;
grant select on public.visit_stats to authenticated;

-- Fonksyon vizitè yo rele (via /api/track). Li pa kite yo ekri lòt bagay.
create or replace function public.track_visit(p_country text, p_region text, p_city text)
returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Santo_Domingo')::date;
begin
  insert into public.visit_stats(day, country, region, city, hits)
  values (d, upper(left(coalesce(p_country,''),2)), left(coalesce(p_region,''),40), left(coalesce(p_city,''),60), 1)
  on conflict (day, country, region, city) do update set hits = public.visit_stats.hits + 1;
  if random() < 0.02 then delete from public.visit_stats where day < d - 90; end if;
end $$;
revoke all on function public.track_visit(text,text,text) from public;
grant execute on function public.track_visit(text,text,text) to anon, authenticated;

-- Bouton efase nan admin: p_days = 0 efase TOUT, sinon efase sa ki pi vye pase p_days jou.
create or replace function public.purge_visits(p_days integer)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if coalesce(p_days,0) <= 0 then
    delete from public.visit_stats; get diagnostics n = row_count;
    delete from public.page_views;
  else
    delete from public.visit_stats where day < ((now() at time zone 'America/Santo_Domingo')::date - p_days);
    get diagnostics n = row_count;
    delete from public.page_views where created_at < now() - make_interval(days => p_days);
  end if;
  return n;
end $$;
revoke all on function public.purge_visits(integer) from public;
grant execute on function public.purge_visits(integer) to authenticated;

-- Kopye ansyen vizit yo (konte pa jou, san kote) epi efase liy yo pou lib espas.
insert into public.visit_stats(day, hits)
select (created_at at time zone 'America/Santo_Domingo')::date, count(*) from public.page_views group by 1
on conflict (day, country, region, city) do update set hits = public.visit_stats.hits + excluded.hits;
delete from public.page_views;
-- Sit la pa ekri nan page_views ankò:
revoke insert on public.page_views from anon, authenticated;
