-- Event days (multi-day redesign): day names, days hidden from guests, and
-- each photo's day. Additive; safe to run twice. Needs 0018.

-- 1. Day names, keyed by date: {"2026-12-11": "Welcome drinks"}. Names for
--    dates outside the event are dropped by the app when it saves.
alter table public.events
  add column if not exists day_names jsonb;

alter table public.events drop constraint if exists events_day_names_check;
alter table public.events
  add constraint events_day_names_check
    check (day_names is null or (jsonb_typeof(day_names) = 'object' and pg_column_size(day_names) <= 2000));

-- 2. Days hidden from guests (host's choice). Guests don't see these days'
--    photos, except their own; the host sees everything.
alter table public.events
  add column if not exists hidden_days date[] not null default '{}';

alter table public.events drop constraint if exists events_hidden_days_check;
alter table public.events
  add constraint events_hidden_days_check check (cardinality(hidden_days) <= 14);

-- 3. The day a photo belongs to. Set on insert from the upload time in South
--    African time (Africa/Johannesburg, UTC+2, no daylight saving) unless
--    the insert names a day (the host picking one); the host can move it.
alter table public.photos
  add column if not exists event_day date;

create or replace function public.set_photo_event_day()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.event_day is null then
    new.event_day := (coalesce(new.created_at, now()) at time zone 'Africa/Johannesburg')::date;
  end if;
  return new;
end;
$$;

drop trigger if exists photos_set_event_day on public.photos;
create trigger photos_set_event_day
  before insert on public.photos
  for each row execute function public.set_photo_event_day();

update public.photos
  set event_day = (created_at at time zone 'Africa/Johannesburg')::date
  where event_day is null;

alter table public.photos alter column event_day set not null;

create index if not exists photos_event_day_idx
  on public.photos (event_id, event_day, created_at desc, id desc);

-- 4. Header totals can leave out hidden days (guests' view).
drop function if exists public.event_album_stats(uuid, date[]);
create function public.event_album_stats(p_event_id uuid, p_skip_days date[])
returns table (photos integer, guests integer)
language sql
stable
set search_path = ''
as $$
  select count(*)::integer,
         count(distinct lower(btrim(p.guest_name))) filter (where p.guest_name is not null and btrim(p.guest_name) <> '')::integer
  from public.photos p
  where p.event_id = p_event_id
    and not (p.event_day = any (coalesce(p_skip_days, '{}')));
$$;

revoke all on function public.event_album_stats(uuid, date[]) from public, anon, authenticated;
grant execute on function public.event_album_stats(uuid, date[]) to service_role;

-- 5. create_event gains p_day_names (validated by the app first; the check
--    above is the backstop).
drop function if exists public.create_event(text, text, date, text, text, date);
drop function if exists public.create_event(text, text, date, text, text, date, jsonb);

create function public.create_event(
  p_name text,
  p_theme text default 'classic',
  p_event_date date default null,
  p_note text default null,
  p_event_type text default null,
  p_event_end_date date default null,
  p_day_names jsonb default null
)
returns table (
  id uuid,
  name text,
  host_token uuid,
  is_active boolean,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
    insert into public.events as e (name, theme, event_date, note, event_type, event_end_date, day_names)
    values (
      p_name,
      coalesce(p_theme, 'classic'),
      p_event_date,
      nullif(btrim(coalesce(p_note, '')), ''),
      nullif(btrim(coalesce(p_event_type, '')), ''),
      p_event_end_date,
      case when jsonb_typeof(p_day_names) = 'object' and p_day_names <> '{}'::jsonb then p_day_names end
    )
    returning e.id, e.name, e.host_token, e.is_active, e.created_at;
end;
$$;

revoke all on function public.create_event(text, text, date, text, text, date, jsonb) from public;
grant execute on function public.create_event(text, text, date, text, text, date, jsonb) to anon;
