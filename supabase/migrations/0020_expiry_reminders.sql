-- Before an album expires: reminder emails (7 days and 1 day before) and a
-- 7-day grace period before deletion. Additive; safe to run twice. Needs 0011.
--
-- events.host_email (0011) is where reminders go: set by the host on the
-- host page, or from the receipt email of their first payment. Never
-- selected for pages.

-- 1. Which expiry date each reminder was sent for. Extending the album
--    (upgrade / "Keep 1 more year") moves expires_at, so the reminders
--    re-arm for the new date by themselves.
alter table public.events
  add column if not exists reminded_7d_for timestamptz,
  add column if not exists reminded_1d_for timestamptz;

-- 2. Claim the albums due a reminder, atomically, so two runs of the daily
--    job never email twice. p_days = 1: albums deleted within a day (closing
--    within 1 day); p_days = 7: within 7 days but more than 1. Claiming the
--    1-day reminder also marks the 7-day one, so it's never sent after.
--    Returns the host token for the "Open your album" link (service role
--    only). Legacy albums never expire.
drop function if exists public.claim_expiry_reminders(integer, integer);
create function public.claim_expiry_reminders(p_days integer, p_limit integer default 50)
returns table (id uuid, name text, host_email text, host_token uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_days = 1 then
    return query
      update public.events e
        set reminded_1d_for = e.expires_at, reminded_7d_for = e.expires_at
      where e.id in (
        select x.id from public.events x
        where x.host_email is not null
          and not x.legacy_uncapped
          and x.expires_at > now()
          and x.expires_at <= now() + interval '1 day'
          and x.reminded_1d_for is distinct from x.expires_at
        order by x.expires_at
        limit p_limit
        for update skip locked
      )
      returning e.id, e.name, e.host_email, e.host_token, e.expires_at;
  elsif p_days = 7 then
    return query
      update public.events e
        set reminded_7d_for = e.expires_at
      where e.id in (
        select x.id from public.events x
        where x.host_email is not null
          and not x.legacy_uncapped
          and x.expires_at > now() + interval '1 day'
          and x.expires_at <= now() + interval '7 days'
          and x.reminded_7d_for is distinct from x.expires_at
        order by x.expires_at
        limit p_limit
        for update skip locked
      )
      returning e.id, e.name, e.host_email, e.host_token, e.expires_at;
  end if;
end;
$$;

revoke all on function public.claim_expiry_reminders(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_expiry_reminders(integer, integer) to service_role;

-- 3. Index for the daily job (due reminders and due deletions).
create index if not exists events_expires_at_idx on public.events (expires_at) where expires_at is not null;
