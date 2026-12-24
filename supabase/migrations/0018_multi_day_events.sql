-- Multi-day events: an optional last day. Additive; safe to run twice.
--
-- events.event_date stays the first day; event_end_date (null = a one-day
-- event) is the last. The app (lib/eventDays.ts) validates the same rules
-- first; this check is the backstop: an end date needs a start date, comes
-- after it, and the event lasts at most 14 days.

alter table public.events
  add column if not exists event_end_date date;

alter table public.events
  drop constraint if exists events_event_end_date_check;

alter table public.events
  add constraint events_event_end_date_check
    check (
      event_end_date is null
      or (event_date is not null and event_end_date > event_date and event_end_date - event_date < 14)
    );

-- Day filters (photos of one album in a time range) use 0014's
-- photos_event_created_idx (event_id, created_at desc, id desc).

-- create_event gains p_event_end_date. Dropped and re-made (not overloaded)
-- so calls stay unambiguous; the previous app's named arguments still match.
drop function if exists public.create_event(text, text, date, text, text);
drop function if exists public.create_event(text, text, date, text, text, date);

create function public.create_event(
  p_name text,
  p_theme text default 'classic',
  p_event_date date default null,
  p_note text default null,
  p_event_type text default null,
  p_event_end_date date default null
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
    insert into public.events as e (name, theme, event_date, note, event_type, event_end_date)
    values (
      p_name,
      coalesce(p_theme, 'classic'),
      p_event_date,
      nullif(btrim(coalesce(p_note, '')), ''),
      nullif(btrim(coalesce(p_event_type, '')), ''),
      p_event_end_date
    )
    returning e.id, e.name, e.host_token, e.is_active, e.created_at;
end;
$$;

revoke all on function public.create_event(text, text, date, text, text, date) from public;
grant execute on function public.create_event(text, text, date, text, text, date) to anon;
