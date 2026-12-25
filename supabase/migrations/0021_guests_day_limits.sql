-- Guest list + blocking, and per-day photo limits. Additive; safe to run
-- twice. Needs 0019 (photos.event_day).

-- 1. Guests the host has blocked from posting, by browser (the same
--    guest_hash photos and upload tickets carry; the raw guest id is never
--    stored). `label` is the name they last used, for the host's list.
--    Server only: RLS on, no policies.
create table if not exists public.blocked_guests (
  event_id uuid not null references public.events (id) on delete cascade,
  guest_hash text not null,
  label text check (label is null or char_length(label) <= 80),
  blocked_at timestamptz not null default now(),
  primary key (event_id, guest_hash)
);
alter table public.blocked_guests enable row level security;
revoke all on public.blocked_guests from anon, authenticated;

-- 2. Optional photo limit per event day: {"2026-12-12": 166}. Null = none.
--    The app checks each value and that they don't add up to more than the
--    plan allows.
alter table public.events
  add column if not exists day_limits jsonb;
alter table public.events drop constraint if exists events_day_limits_check;
alter table public.events
  add constraint events_day_limits_check
    check (day_limits is null or (jsonb_typeof(day_limits) = 'object' and pg_column_size(day_limits) <= 2000));

-- 3. One row per guest (browser) for the host's guest list: names used,
--    photo count, latest photo. Older photos without a guest_hash are
--    grouped by name; the host's own photos are one row (is_host).
drop function if exists public.event_guest_list(uuid);
create function public.event_guest_list(p_event_id uuid)
returns table (
  guest_hash text,
  name_key text,
  is_host boolean,
  names text[],
  photos integer,
  last_at timestamptz,
  latest_photo uuid
)
language sql
stable
set search_path = ''
as $$
  select
    case when p.by_host then null else p.guest_hash end,
    case when p.by_host or p.guest_hash is not null then null else lower(btrim(coalesce(p.guest_name, ''))) end,
    p.by_host,
    coalesce(array_agg(distinct btrim(p.guest_name)) filter (where p.guest_name is not null and btrim(p.guest_name) <> ''), '{}'),
    count(*)::integer,
    max(p.created_at),
    (array_agg(p.id order by p.created_at desc, p.id desc))[1]
  from public.photos p
  where p.event_id = p_event_id
  group by 1, 2, 3
  order by count(*) desc, max(p.created_at) desc;
$$;

revoke all on function public.event_guest_list(uuid) from public, anon, authenticated;
grant execute on function public.event_guest_list(uuid) to service_role;

-- 4. Counting a day's photos quickly (per-day limits): photos_event_day_idx
--    from 0019 already covers (event_id, event_day).
