import "server-only";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/server";
import type { AlbumFacets, Event, Photo, PhotoFilter } from "@/lib/types";
import { isDayId } from "@/lib/eventDays";
import { isExpired, planStatus, type AddOn, type Plan, type PlanStatus } from "@/lib/plans";
import { normalizeTag } from "@/lib/tags";

// Server-side reads. Each function takes the id from the URL / caller and
// returns only that record (or that event's photos) — the "knowing the link
// grants access" model, enforced here instead of in the browser.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

const PHOTO_COLUMNS = "id, event_id, storage_path, guest_name, content_type, prompt_id, tags, created_at, thumb_path, event_day, like_count, comment_count, by_host";

import { PHOTO_PAGE_SIZE } from "@/lib/paging";
import type { ZipPhoto } from "@/lib/albumZip";
import { maskEmail } from "@/lib/hostEmail";
export { PHOTO_PAGE_SIZE };

export const EVENT_COLUMNS =
  "id, name, is_active, created_at, theme, event_date, event_end_date, day_names, hidden_days, day_limits, note, cover_path, poster_path, links, plan, expires_at, extra_photos, legacy_uncapped, event_type, card_text, categories, classic_categories, hashtags";

/** All plans, cheapest first. Limits live only in the `plans` table (0011). */
export const getPlans = cache(async (): Promise<Plan[]> => {
  const { data } = await createServiceClient()
    .from("plans")
    .select("id, name, price_cents, max_photos, retention_days, shows_badge, sort_order")
    .order("sort_order")
    .returns<Plan[]>();
  return data ?? [];
});

/** Plans + add-ons for public pages (landing pricing). Never throws: if the
 * database can't be reached (e.g. a local build without keys) it returns
 * empty lists and the page leaves the pricing section out. */
export async function getPricing(): Promise<{ plans: Plan[]; addOns: AddOn[] }> {
  try {
    const [plans, addOns] = await Promise.all([getPlans(), getAddOns()]);
    return { plans, addOns };
  } catch {
    return { plans: [], addOns: [] };
  }
}

/** Add-ons (extra guests / retention), from the `add_ons` table (0011). */
export const getAddOns = cache(async (): Promise<AddOn[]> => {
  const { data } = await createServiceClient()
    .from("add_ons")
    .select("id, name, price_cents, extra_photos, extra_retention_days, stackable, sort_order")
    .order("sort_order")
    .returns<AddOn[]>();
  return data ?? [];
});

/** Whether this event's plan shows "Made with Snap & Share" (plans table). */
export async function eventShowsBadge(event: Pick<Event, "plan">): Promise<boolean> {
  const plan = (await getPlans()).find((p) => p.id === event.plan);
  return plan?.shows_badge ?? true;
}

/** Plan, usage and deletion date for the host's plan sheet. */
export async function getPlanStatus(event: Event): Promise<PlanStatus | null> {
  const plans = await getPlans();
  const plan = plans.find((p) => p.id === event.plan);
  if (!plan) return null;
  const { data } = await createServiceClient().rpc("event_usage", { p_event_id: event.id });
  const usage = (data as { photos: number; contributors: number }[] | null)?.[0] ?? { photos: 0, contributors: 0 };
  return planStatus(event, plan, usage);
}

// cache(): the page, its metadata and its link-preview image all read the
// event in the same request; this makes that one database call.
export const getEvent = cache(async (eventId: string): Promise<Event | null> => {
  if (!isUuid(eventId)) return null;
  const { data } = await createServiceClient()
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", eventId)
    .maybeSingle<Event>();
  return data;
});

/** True only if `token` is this event's host token (checked in the DB). */
export async function isEventHost(eventId: string, token: unknown): Promise<boolean> {
  if (!isUuid(eventId) || !isUuid(token)) return false;
  const { data } = await createServiceClient().rpc("is_event_host", {
    p_event_id: eventId,
    p_host_token: token,
  });
  return data === true;
}

/** A filter from the browser, checked: a day, and a category id or a
 * normalized tag. `undefined` = the input was malformed (callers return nothing). */
type CleanFilter = { category?: string; tag?: string; day?: string; loved?: true };

function cleanFilter(filter: unknown): CleanFilter | null | undefined {
  if (filter == null) return null;
  if (typeof filter !== "object") return undefined;
  const f = filter as Record<string, unknown>;
  const out: CleanFilter = {};
  // "Most loved" (0022): photos with likes, most liked first.
  if (f.loved != null && f.loved !== false) {
    if (f.loved !== true) return undefined;
    out.loved = true;
  }
  if (f.category != null) {
    if (typeof f.category !== "string" || !/^[a-z0-9-]{1,40}$/.test(f.category)) return undefined;
    out.category = f.category;
  }
  if (f.tag != null) {
    const tag = typeof f.tag === "string" ? normalizeTag(f.tag) : null;
    if (!tag) return undefined;
    out.tag = tag;
  }
  if (f.day != null) {
    if (!isDayId(f.day)) return undefined;
    out.day = f.day;
  }
  return Object.keys(out).length ? out : null;
}

/** Days to leave out, as a PostgREST list. Guests pass the event's hidden
 * days (0019); hosts pass none. */
function skipList(skipDays: string[]): string | null {
  const days = skipDays.filter(isDayId);
  return days.length ? `(${days.join(",")})` : null;
}

// The query builder's own type is too deep for a helper's signature.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PhotoQuery = any;

function narrow(query: PhotoQuery, f: CleanFilter | null, skipDays: string[]): PhotoQuery {
  if (f?.loved) query = query.gt("like_count", 0);
  if (f?.category) query = query.eq("prompt_id", f.category);
  if (f?.tag) query = query.contains("tags", [f.tag]);
  if (f?.day) query = query.eq("event_day", f.day);
  const skip = skipList(skipDays);
  if (skip) query = query.not("event_day", "in", skip);
  return query;
}

/** The newest page of an album's photos (newest first), optionally only one
 * category, hashtag (0017) or day (0018/0019), leaving out `skipDays`. */
export async function getEventPhotos(
  eventId: string,
  limit = PHOTO_PAGE_SIZE,
  filter: PhotoFilter = null,
  skipDays: string[] = []
): Promise<Photo[]> {
  const f = cleanFilter(filter);
  if (!isUuid(eventId) || f === undefined) return [];
  let query = narrow(createServiceClient().from("photos").select(PHOTO_COLUMNS).eq("event_id", eventId), f, skipDays);
  if (f?.loved) query = query.order("like_count", { ascending: false });
  const { data } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));
  return (data as Photo[] | null) ?? [];
}

/** The next page: photos older than the given one (keyset on created_at, id),
 * with the same optional filter as the first page. */
export async function getEventPhotosBefore(
  eventId: string,
  before: { createdAt: string; id: string },
  limit = PHOTO_PAGE_SIZE,
  filter: PhotoFilter = null,
  skipDays: string[] = []
): Promise<Photo[]> {
  const f = cleanFilter(filter);
  if (!isUuid(eventId) || !isUuid(before?.id) || Number.isNaN(Date.parse(before?.createdAt)) || f === undefined) return [];
  // "Most loved" is one page: the top photos, not the whole album by likes.
  if (f?.loved) return [];
  const at = new Date(before.createdAt).toISOString();
  const query = narrow(
    createServiceClient()
      .from("photos")
      .select(PHOTO_COLUMNS)
      .eq("event_id", eventId)
      .or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${before.id})`),
    f,
    skipDays
  );
  const { data } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));
  return (data as Photo[] | null) ?? [];
}

/** A guest's own photos on days the host hid (0019): only they and the host
 * see these. `guestHash` is the SHA-256 of their browser's guest id. */
export async function getOwnHiddenPhotos(eventId: string, guestHash: string, hiddenDays: string[]): Promise<Photo[]> {
  const days = hiddenDays.filter(isDayId);
  if (!isUuid(eventId) || !/^[0-9a-f]{64}$/.test(guestHash) || days.length === 0) return [];
  const { data } = await createServiceClient()
    .from("photos")
    .select(PHOTO_COLUMNS)
    .eq("event_id", eventId)
    .eq("guest_hash", guestHash)
    .in("event_day", days)
    .order("created_at", { ascending: false })
    .limit(100)
    .returns<Photo[]>();
  return data ?? [];
}

/** Which categories and days have photos (with per-day counts), and the most
 * used hashtags, across the whole album (not just the loaded page) — for the
 * day rail, filter circles and tag chips. Albums are capped at 2,000 photos
 * by the plans, so reading a few small columns for all of them is cheap. */
export async function getAlbumFacets(eventId: string, skipDays: string[] = []): Promise<AlbumFacets> {
  if (!isUuid(eventId)) return { categories: [], tags: [], days: {} };
  let query = createServiceClient().from("photos").select("prompt_id, tags, event_day, guest_name, guest_hash, by_host").eq("event_id", eventId);
  const skip = skipList(skipDays);
  if (skip) query = query.not("event_day", "in", skip);
  const { data } = await query
    .limit(5000)
    .returns<{ prompt_id: string | null; tags: string[] | null; event_day: string; guest_name: string | null; guest_hash: string | null; by_host: boolean }[]>();
  const categories = new Set<string>();
  const tagCounts = new Map<string, number>();
  const dayPhotos = new Map<string, number>();
  const dayGuests = new Map<string, Set<string>>();
  for (const row of data ?? []) {
    if (row.prompt_id) categories.add(row.prompt_id);
    for (const t of row.tags ?? []) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    dayPhotos.set(row.event_day, (dayPhotos.get(row.event_day) ?? 0) + 1);
    // Guests per day as in the guest list: by phone, older photos by name,
    // never the host. The hash stays on the server.
    const name = row.guest_name?.trim().toLowerCase();
    const key = row.by_host ? null : row.guest_hash ? `hash:${row.guest_hash}` : name ? `name:${name}` : null;
    if (key) {
      if (!dayGuests.has(row.event_day)) dayGuests.set(row.event_day, new Set());
      dayGuests.get(row.event_day)!.add(key);
    }
  }
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([t]) => t);
  const days: AlbumFacets["days"] = {};
  for (const [day, photos] of [...dayPhotos.entries()].sort()) days[day] = { photos, guests: dayGuests.get(day)?.size ?? 0 };
  return { categories: [...categories], tags, days };
}

/** Album totals for the header: photos and distinct guest names (0014),
 * leaving out `skipDays` (guests don't count hidden days; 0019). */
export async function getAlbumStats(eventId: string, skipDays: string[] = []): Promise<{ photos: number; guests: number }> {
  if (!isUuid(eventId)) return { photos: 0, guests: 0 };
  const { data } = await createServiceClient().rpc("event_album_stats", { p_event_id: eventId, p_skip_days: skipDays.filter(isDayId) });
  const r = (data as { photos: number; guests: number }[] | null)?.[0];
  return { photos: Number(r?.photos ?? 0), guests: Number(r?.guests ?? 0) };
}

/** Several photos at once, only those that exist and belong to the event. */
export async function getEventPhotosByIds(eventId: string, photoIds: string[], skipDays: string[] = []): Promise<Photo[]> {
  const ids = [...new Set(photoIds)].filter(isUuid).slice(0, 100);
  if (!isUuid(eventId) || ids.length === 0) return [];
  let query = createServiceClient().from("photos").select(PHOTO_COLUMNS).eq("event_id", eventId).in("id", ids);
  const skip = skipList(skipDays);
  if (skip) query = query.not("event_day", "in", skip);
  const { data } = await query.returns<Photo[]>();
  return data ?? [];
}

/** Storage path + type for serving a photo by id, and whether it's on a day
 * the host hid (then only its private address serves it; 0019). */
export async function getPhotoFile(
  photoId: string
): Promise<{ storage_path: string; content_type: string | null; thumb_path: string | null; hidden: boolean } | null> {
  if (!isUuid(photoId)) return null;
  const { data } = await createServiceClient()
    .from("photos")
    .select("storage_path, content_type, thumb_path, event_day, events(hidden_days, expires_at)")
    .eq("id", photoId)
    .maybeSingle<{
      storage_path: string;
      content_type: string | null;
      thumb_path: string | null;
      event_day: string;
      events: { hidden_days: string[] | null; expires_at: string | null } | null;
    }>();
  if (!data) return null;
  return {
    storage_path: data.storage_path,
    content_type: data.content_type,
    thumb_path: data.thumb_path,
    // Hidden day, or the whole album has closed (past expires_at, in its
    // grace period): only the private address works.
    hidden: (data.events?.hidden_days ?? []).includes(data.event_day) || isExpired(data.events?.expires_at ?? null),
  };
}

/** Every stored photo of an album, oldest first, for the host's "Download
 * all photos" ZIP (hidden days included: only the host downloads). Paged in
 * 1,000s because PostgREST caps a response at 1,000 rows. Seed / demo rows
 * (full https URLs) aren't in storage and are left out. */
export async function getPhotosForZip(eventId: string): Promise<ZipPhoto[]> {
  if (!isUuid(eventId)) return [];
  const all: ZipPhoto[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await createServiceClient()
      .from("photos")
      .select("id, storage_path, content_type, guest_name, created_at, event_day")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error || !data) break;
    all.push(...data.filter((p) => !p.storage_path.startsWith("https://")));
    if (data.length < 1000) break;
  }
  return all;
}

/** Stored file sizes (bytes) for an album's top folder, keyed by storage
 * path, for the "Download all" size and ZIP Content-Length. Listed in pages
 * of 1,000. Photos missing from the map just mean "size unknown". */
export async function getStoredSizes(eventId: string): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  if (!isUuid(eventId)) return sizes;
  const bucket = createServiceClient().storage.from("event-photos");
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await bucket.list(eventId, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error || !data) break;
    for (const f of data) {
      const size = (f.metadata as { size?: unknown } | null)?.size;
      if (typeof size === "number") sizes.set(`${eventId}/${f.name}`, size);
    }
    if (data.length < 1000) break;
  }
  return sizes;
}

/** The host's reminder address, masked, for the host page only. */
export async function getHostEmailHint(eventId: string): Promise<string | null> {
  if (!isUuid(eventId)) return null;
  const { data } = await createServiceClient().from("events").select("host_email").eq("id", eventId).maybeSingle<{ host_email: string | null }>();
  return maskEmail(data?.host_email ?? null);
}

// ---------------------------------------------------------------------------
// Guest list (0021), host only. Callers check the host token first.

export type GuestListRow = {
  guest_hash: string | null;
  name_key: string | null;
  is_host: boolean;
  names: string[];
  photos: number;
  last_at: string;
  latest_photo: string;
};

export async function getGuestList(eventId: string): Promise<GuestListRow[]> {
  if (!isUuid(eventId)) return [];
  const { data } = await createServiceClient().rpc("event_guest_list", { p_event_id: eventId });
  return (data as GuestListRow[] | null) ?? [];
}

export async function getBlockedGuests(eventId: string): Promise<{ guest_hash: string; label: string | null; blocked_at: string }[]> {
  if (!isUuid(eventId)) return [];
  const { data } = await createServiceClient()
    .from("blocked_guests")
    .select("guest_hash, label, blocked_at")
    .eq("event_id", eventId)
    .order("blocked_at", { ascending: false });
  return data ?? [];
}

const normName = (n: string | null) => (n ?? "").trim().toLowerCase();

/** One guest's photos, newest first (up to 500): by browser, or, for older
 * photos without one, by the name they typed. */
export async function getGuestPhotos(eventId: string, who: { guestHash: string } | { nameKey: string }): Promise<Photo[]> {
  if (!isUuid(eventId)) return [];
  let query = createServiceClient().from("photos").select(PHOTO_COLUMNS).eq("event_id", eventId).eq("by_host", false);
  query = "guestHash" in who ? query.eq("guest_hash", who.guestHash) : query.is("guest_hash", null);
  const { data } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(500).returns<Photo[]>();
  const rows = data ?? [];
  return "nameKey" in who ? rows.filter((p) => normName(p.guest_name) === who.nameKey) : rows;
}
