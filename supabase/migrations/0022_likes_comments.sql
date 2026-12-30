-- Likes & comments (Phase 5). Additive; safe to run twice. Needs 0007
-- (Broadcast on event:<id>) and 0009 (photos.guest_hash).
--
-- Like photos, everything goes through the server (lib/reactionActions.ts):
-- anon can't read or write these tables. A like / comment is tied to the
-- browser's guest hash (the same SHA-256 photos carry; the raw guest id is
-- never stored). Counts live on the photo row, kept by triggers, so every
-- existing photo read gets them for free.

-- 1. Counts on each photo.
alter table public.photos add column if not exists like_count integer not null default 0;
alter table public.photos add column if not exists comment_count integer not null default 0;

-- "Most loved": an album's photos by likes.
create index if not exists photos_event_likes_idx
  on public.photos (event_id, like_count desc, created_at desc);

-- 2. One like per browser per photo.
create table if not exists public.photo_likes (
  photo_id uuid not null references public.photos (id) on delete cascade,
  guest_hash text not null,
  event_id uuid not null references public.events (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (photo_id, guest_hash)
);
create index if not exists photo_likes_event_guest_idx on public.photo_likes (event_id, guest_hash);
alter table public.photo_likes enable row level security;
revoke all on public.photo_likes from anon, authenticated;

-- 3. Comments: plain text, up to 300 characters. guest_hash is null for the
--    host's own comments (by_host). ip_hash is the salted network hash, for
--    rate limits only.
create table if not exists public.photo_comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  guest_hash text,
  by_host boolean not null default false,
  guest_name text check (guest_name is null or char_length(guest_name) <= 60),
  body text not null check (char_length(body) between 1 and 300),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists photo_comments_photo_idx on public.photo_comments (photo_id, created_at);
create index if not exists photo_comments_event_guest_idx on public.photo_comments (event_id, guest_hash, created_at);
create index if not exists photo_comments_event_ip_idx on public.photo_comments (event_id, ip_hash, created_at);
alter table public.photo_comments enable row level security;
revoke all on public.photo_comments from anon, authenticated;

-- 4. Keep the counts and tell open albums: Broadcast `photo_reacted` with
--    only {id} on event:<id>, like photo_inserted (0007). Albums verify it
--    with the server before changing anything. When a photo is deleted its
--    likes / comments go with it (cascade); the photo row is gone by then,
--    so nothing is updated or sent.
create or replace function public.photo_reaction_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_photo uuid;
  v_delta integer;
  v_event uuid;
begin
  if tg_op = 'INSERT' then
    v_photo := new.photo_id;
    v_delta := 1;
  else
    v_photo := old.photo_id;
    v_delta := -1;
  end if;

  if tg_table_name = 'photo_likes' then
    update public.photos set like_count = greatest(0, like_count + v_delta)
      where id = v_photo returning event_id into v_event;
  else
    update public.photos set comment_count = greatest(0, comment_count + v_delta)
      where id = v_photo returning event_id into v_event;
  end if;

  if v_event is not null then
    begin
      perform realtime.send(jsonb_build_object('id', v_photo), 'photo_reacted', 'event:' || v_event::text, false);
    exception when others then
      raise warning 'photo_reaction_changed: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;

revoke all on function public.photo_reaction_changed() from public, anon, authenticated;

drop trigger if exists photo_likes_changed on public.photo_likes;
create trigger photo_likes_changed
  after insert or delete on public.photo_likes
  for each row execute function public.photo_reaction_changed();

drop trigger if exists photo_comments_changed on public.photo_comments;
create trigger photo_comments_changed
  after insert or delete on public.photo_comments
  for each row execute function public.photo_reaction_changed();

-- 5. Counts for photos that already have likes / comments (none before this
--    migration; kept so re-running it repairs any drift).
update public.photos p set
  like_count = coalesce((select count(*) from public.photo_likes l where l.photo_id = p.id), 0),
  comment_count = coalesce((select count(*) from public.photo_comments c where c.photo_id = p.id), 0)
where p.like_count <> coalesce((select count(*) from public.photo_likes l where l.photo_id = p.id), 0)
   or p.comment_count <> coalesce((select count(*) from public.photo_comments c where c.photo_id = p.id), 0);

-- 6. The header's guest count matches the guest list (0021): guests are
--    counted by phone (guest_hash), older photos without one by name, and
--    the host's own photos don't count as a guest.
create or replace function public.event_album_stats(p_event_id uuid, p_skip_days date[])
returns table (photos integer, guests integer)
language sql
stable
set search_path = ''
as $$
  select count(*)::integer,
         count(distinct case
           when p.by_host then null
           when p.guest_hash is not null then 'hash:' || p.guest_hash
           when p.guest_name is not null and btrim(p.guest_name) <> '' then 'name:' || lower(btrim(p.guest_name))
         end)::integer
  from public.photos p
  where p.event_id = p_event_id
    and not (p.event_day = any (coalesce(p_skip_days, '{}')));
$$;

revoke all on function public.event_album_stats(uuid, date[]) from public, anon, authenticated;
grant execute on function public.event_album_stats(uuid, date[]) to service_role;
