-- Feedback round 1: host-chosen photo categories and hashtags.
-- Additive, and safe to run again (every step checks first), so it can be
-- re-applied on a database that ran an earlier draft of this migration.
--
-- Categories: which ones an album offers (lib/categories.ts → categoriesFor):
--   categories (array)   the host's own list, saved from Edit event
--   classic_categories   true = the original 11 prompts (albums from before this)
--   neither              the starter set for the event type
-- A photo's category is still stored in photos.prompt_id (plain text, no FK).
--
-- Hashtags (lib/tags.ts → tagsFor): the host's list in events.hashtags, else
-- none for classic albums, else the starter set for the event type. Guests
-- tap chips to add some to a photo (photos.tags); there's no free typing.
--
-- Lists are validated by the server (validateCategories / validateHashtags)
-- before they're saved; the checks below are only backstops.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'events' and column_name = 'classic_categories'
  ) then
    alter table public.events add column classic_categories boolean not null default false;
    -- Albums that exist today keep exactly the prompts they have now (and no
    -- hashtags). Only on first run, so re-running never touches newer albums.
    update public.events set classic_categories = true;
  end if;
end $$;

alter table public.events
  add column if not exists categories jsonb
    check (
      categories is null
      or (jsonb_typeof(categories) = 'array' and jsonb_array_length(categories) <= 12 and pg_column_size(categories) <= 4000)
    ),
  add column if not exists hashtags text[]
    check (hashtags is null or cardinality(hashtags) <= 8);

alter table public.photos
  add column if not exists tags text[] not null default '{}'
    check (cardinality(tags) <= 5);

-- Filtering an album by category or tag on the server (all pages, not just
-- the loaded ones).
create index if not exists photos_tags_idx on public.photos using gin (tags);
create index if not exists photos_event_prompt_idx
  on public.photos (event_id, prompt_id, created_at desc, id desc)
  where prompt_id is not null;
