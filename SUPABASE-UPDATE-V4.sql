-- TOULI STORE — MIZ AJOU V4 (demann ranbousman / pwoblèm livrezon ak prèv). Kouri yon fwa. Kouri V2 ak V3 anvan.
create table if not exists public.claims (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  order_id text not null,
  email text not null default '',
  name text not null default '',
  reason text not null default 'other',          -- damaged | lost | wrong | quality | other
  details text not null default '',
  photos jsonb not null default '[]'::jsonb,      -- prèv (foto)
  status text not null default 'nouvo',           -- nouvo | verifye | apwouve | rejte
  carrier_fault text not null default 'unknown',  -- unknown | yes | no
  refund_amount numeric(10,2),
  reply text not null default '',                 -- sa kliyan an wè
  admin_note text not null default ''             -- sèlman ou wè l
);
create index if not exists claims_order_idx on public.claims(order_id);
alter table public.claims enable row level security;
drop policy if exists claims_admin on public.claims;
create policy claims_admin on public.claims for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, update, delete on public.claims to authenticated;

-- Kliyan voye demann nan fonksyon sa a sèlman (li verifye nimewo kòmand + imèl la matche)
create or replace function public.submit_claim(p_order text, p_email text, p_reason text, p_details text, p_photos jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders%rowtype; r text;
begin
  select * into o from public.orders where id = p_order
    and lower(coalesce(meta->>'email', customer->>'e', '')) = lower(trim(p_email));
  if not found then return jsonb_build_object('ok', false, 'error', 'nomatch'); end if;
  if exists (select 1 from public.claims where order_id = p_order and status in ('nouvo','verifye')) then
    return jsonb_build_object('ok', false, 'error', 'open'); end if;
  if p_photos is null or jsonb_typeof(p_photos) <> 'array' or jsonb_array_length(p_photos) > 3
     or length(p_photos::text) > 2500000 or length(trim(coalesce(p_details,''))) not between 10 and 2000 then
    return jsonb_build_object('ok', false, 'error', 'bad'); end if;
  r := case when p_reason in ('damaged','lost','wrong','quality') then p_reason else 'other' end;
  insert into public.claims (order_id, email, name, reason, details, photos)
  values (p_order, lower(trim(p_email)), coalesce(o.customer->>'n',''), r, trim(p_details), p_photos);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.submit_claim(text,text,text,text,jsonb) from public;
grant execute on function public.submit_claim(text,text,text,text,jsonb) to anon, authenticated;

-- Kliyan wè estati demann li an
create or replace function public.claim_status(p_order text, p_email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('status', c.status, 'reply', c.reply, 'refund', c.refund_amount)
  from public.claims c join public.orders o on o.id = c.order_id
  where c.order_id = p_order and lower(coalesce(o.meta->>'email', o.customer->>'e', '')) = lower(trim(p_email))
  order by c.created_at desc limit 1
$$;
revoke all on function public.claim_status(text,text) from public;
grant execute on function public.claim_status(text,text) to anon, authenticated;

do $$ begin begin alter publication supabase_realtime add table public.claims; exception when others then null; end; end $$;
