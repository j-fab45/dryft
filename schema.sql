-- Dryft · Supabase schema
-- Run once in: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- Safe to re-run (everything is idempotent).
--
-- Design:
--   * One table holds BOTH historical hotspots and live flood reports (same shape the app already uses).
--   * Everyone can read. Signed-in users (anonymous sign-in counts) can only INSERT an active_flood.
--   * Nobody can UPDATE/DELETE directly. "Confirm" and "Mark dry" go through two functions that
--     allow one vote per person per report per 3 hours, so a single phone can't fake consensus.
--   * `rev` is a change counter the app uses to download only what changed since its last sync.

------------------------------------------------------------------ table
create sequence if not exists public.flood_reports_rev;

create table if not exists public.flood_reports (
  id            text primary key default gen_random_uuid()::text,
  type          text not null default 'active_flood'
                  check (type in ('historical_hotspot', 'active_flood')),
  name          text not null default 'Reported street',
  lat           double precision not null check (lat between 4 and 22),     -- Philippines bounding box
  lng           double precision not null check (lng between 116 and 128),
  depth         text check (depth in ('clear', 'gutter', 'knee', 'waist', 'chest')),   -- active floods
  typical       text check (typical in ('gutter', 'knee', 'waist', 'chest')),          -- hotspots
  elev          real,                                   -- metres ASL; precompute for imported hotspots
  confirms      integer not null default 0,
  region        text,                                   -- 'NCR', 'III', 'IV-A', ... for per-region packs later
  source        text not null default 'user'
                  check (source in ('user', 'seed', 'curated', 'derived')),
  retired       boolean not null default false,         -- soft delete, so clients learn about removals
  last_seen_at  timestamptz,                            -- last report/confirm; null for untouched hotspots
  dry_at        timestamptz,                            -- last "subsided" vote on a hotspot
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  rev           bigint not null default nextval('public.flood_reports_rev'),
  updated_at    timestamptz not null default now(),
  constraint depth_matches_type check (
    (type = 'active_flood' and depth is not null) or
    (type = 'historical_hotspot' and typical is not null))
);

create index if not exists flood_reports_rev_idx    on public.flood_reports (type, rev);
create index if not exists flood_reports_active_idx on public.flood_reports (last_seen_at desc) where type = 'active_flood';
create index if not exists flood_reports_latlng_idx on public.flood_reports (lat, lng);
create index if not exists flood_reports_author_idx on public.flood_reports (created_by, created_at);

------------------------------------------------------------------ trigger: server owns the bookkeeping
create or replace function public.flood_reports_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and current_user in ('anon', 'authenticated') then
    -- a client can only propose a fresh flood report; everything else is decided here
    new.type := 'active_flood';   new.typical := null;     new.source := 'user';
    new.confirms := 0;            new.dry_at := null;      new.retired := false;
    new.last_seen_at := now();    new.created_at := now(); new.created_by := auth.uid();
  end if;
  new.rev := nextval('public.flood_reports_rev');
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists flood_reports_guard on public.flood_reports;
create trigger flood_reports_guard before insert or update on public.flood_reports
  for each row execute function public.flood_reports_guard();

------------------------------------------------------------------ access: grants + RLS
alter table public.flood_reports enable row level security;

revoke all on public.flood_reports from anon, authenticated;
grant select on public.flood_reports to anon, authenticated;
grant insert (id, type, name, lat, lng, depth, elev) on public.flood_reports to authenticated;
grant usage on sequence public.flood_reports_rev to authenticated;

drop policy if exists flood_reports_read   on public.flood_reports;
drop policy if exists flood_reports_insert on public.flood_reports;

create policy flood_reports_read on public.flood_reports
  for select to anon, authenticated using (true);

-- Insert: active floods only, and at most 20 new reports per person per hour.
create policy flood_reports_insert on public.flood_reports
  for insert to authenticated
  with check (
    type = 'active_flood' and depth is not null
    and (select count(*) from public.flood_reports r
          where r.created_by = auth.uid() and r.created_at > now() - interval '1 hour') < 20
  );

------------------------------------------------------------------ votes (confirm / mark dry)
create table if not exists public.report_votes (
  id          bigint generated always as identity primary key,
  report_id   text not null references public.flood_reports (id) on delete cascade,
  user_id     uuid not null,
  kind        text not null check (kind in ('confirm', 'dry')),
  created_at  timestamptz not null default now()
);
create index if not exists report_votes_lookup on public.report_votes (report_id, user_id, kind, created_at desc);

alter table public.report_votes enable row level security;   -- no policies + no grants = only the functions below can touch it
revoke all on public.report_votes from anon, authenticated;

create or replace function public.confirm_report(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.flood_reports where id = p_id and not retired) then return; end if;
  if exists (select 1 from public.report_votes
              where report_id = p_id and user_id = uid and kind = 'confirm'
                and created_at > now() - interval '3 hours') then return; end if;

  insert into public.report_votes (report_id, user_id, kind) values (p_id, uid, 'confirm');
  update public.flood_reports set confirms = confirms + 1, last_seen_at = now() where id = p_id;
end $$;

create or replace function public.mark_dry(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.flood_reports where id = p_id and not retired) then return; end if;
  if exists (select 1 from public.report_votes
              where report_id = p_id and user_id = uid and kind = 'dry'
                and created_at > now() - interval '3 hours') then return; end if;

  insert into public.report_votes (report_id, user_id, kind) values (p_id, uid, 'dry');
  update public.flood_reports
     set dry_at       = case when type = 'historical_hotspot' then now() else dry_at end,
         depth        = case when type = 'active_flood'       then 'clear' else depth end,
         last_seen_at = case when type = 'active_flood'       then now() else last_seen_at end
   where id = p_id;
end $$;

revoke execute on function public.confirm_report(text), public.mark_dry(text) from public, anon;
grant  execute on function public.confirm_report(text), public.mark_dry(text) to authenticated;

------------------------------------------------------------------ realtime (live pins on every phone)
do $$ begin
  alter publication supabase_realtime add table public.flood_reports;
exception when duplicate_object then null;
end $$;

------------------------------------------------------------------ seed: your 12 Metro Manila hotspots
insert into public.flood_reports (id, type, name, lat, lng, typical, region, source) values
  ('h-espana-maceda',            'historical_hotspot', 'España Blvd–Maceda',               14.6100, 120.9930, 'waist',  'NCR', 'seed'),
  ('h-taft-un-pedrogil',         'historical_hotspot', 'Taft Ave–UN/Pedro Gil',            14.5826, 120.9847, 'knee',   'NCR', 'seed'),
  ('h-edsa-aguinaldo',           'historical_hotspot', 'EDSA–Camp Aguinaldo',              14.6070, 121.0560, 'knee',   'NCR', 'seed'),
  ('h-c5-bagong-ilog',           'historical_hotspot', 'C5–Bagong Ilog',                   14.5663, 121.0759, 'knee',   'NCR', 'seed'),
  ('h-araneta-maria-clara',      'historical_hotspot', 'Araneta Ave–Maria Clara',          14.6245, 121.0030, 'knee',   'NCR', 'seed'),
  ('h-maysilo-circle',           'historical_hotspot', 'Maysilo Circle, Mandaluyong',      14.5838, 121.0233, 'waist',  'NCR', 'seed'),
  ('h-chino-roces-tamo',         'historical_hotspot', 'Chino Roces–Pasong Tamo, Makati',  14.5540, 121.0150, 'gutter', 'NCR', 'seed'),
  ('h-katipunan-ateneo',         'historical_hotspot', 'Katipunan–Ateneo Gate 3',          14.6403, 121.0777, 'knee',   'NCR', 'seed'),
  ('h-commonwealth-tandang-sora','historical_hotspot', 'Commonwealth–Tandang Sora',        14.6767, 121.0557, 'gutter', 'NCR', 'seed'),
  ('h-r-papa-rizal',             'historical_hotspot', 'R. Papa Rizal Ave',                14.6110, 120.9810, 'waist',  'NCR', 'seed'),
  ('h-marcos-santolan',          'historical_hotspot', 'Marcos Highway–Santolan',          14.6213, 121.0868, 'knee',   'NCR', 'seed'),
  ('h-sucat-evacom',             'historical_hotspot', 'Sucat–Evacom',                     14.4600, 121.0450, 'knee',   'NCR', 'seed')
on conflict (id) do update
  set name = excluded.name, lat = excluded.lat, lng = excluded.lng,
      typical = excluded.typical, region = excluded.region;
