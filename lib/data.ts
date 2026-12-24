import "server-only";
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/server";
import type { Event, Photo, PhotoFilter } from "@/lib/types";
import { planStatus, type AddOn, type Plan, type PlanStatus } from "@/lib/plans";
import { normalizeTag } from "@/lib/tags";

// Server-side reads. Each function takes the id from the URL / caller and
// returns only that record (or that event's photos) — the "knowing the link
// grants access" model, enforced here instead of in the browser.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

const PHOTO_COLUMNS = "id, event_id, storage_path, guest_name, content_type, prompt_id, tags, created_at, thumb_path";

import { PHOTO_PAGE_SIZE } from "@/lib/paging";
export { PHOTO_PAGE_SIZE };

export const EVENT_COLUMNS =
  "id, name, is_active, created_at, theme, event_date, note, cover_path, poster_path, links, plan, expires_at, extra_photos, legacy_uncapped, event_type, card_text, categories, classic_categories, hashtags";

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

/** A filter from the browser, checked: a category id or a normalized tag.
 * `undefined` = the input was malformed (callers return nothing). */
function cleanFilter(filter: unknown): { category?: string; tag?: string } | null | undefined {
  if (filter == null) return null;
  const f = filter as Record<string, unknown>;
  if (typeof f.category === "string") return /^[a-z0-9-]{1,40}$/.test(f.category) ? { category: f.category } : undefined;
  if (typeof f.tag === "string") {
    const tag = normalizeTag(f.tag);
    return tag ? { tag } : undefined;
  }
  return undefined;
}

/** The newest page of an album's photos (newest first), optionally only one
 * category or hashtag (0017). */
export async function getEventPhotos(eventId: string, limit = PHOTO_PAGE_SIZE, filter: PhotoFilter = null): Promise<Photo[]> {
  const f = cleanFilter(filter);
  if (!isUuid(eventId) || f === undefined) return [];
  let query = createServiceClient().from("photos").select(PHOTO_COLUMNS).eq("event_id", eventId);
  if (f?.category) query = query.eq("prompt_id", f.category);
  if (f?.tag) query = query.contains("tags", [f.tag]);
  const { data } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100))
    .returns<Photo[]>();
  return data ?? [];
}

/** The next page: photos older than the given one (keyset on created_at, id),
 * with the same optional filter as the first page. */
export async function getEventPhotosBefore(
  eventId: string,
  before: { createdAt: string; id: string },
  limit = PHOTO_PAGE_SIZE,
  filter: PhotoFilter = null
): Promise<Photo[]> {
  const f = cleanFilter(filter);
  if (!isUuid(eventId) || !isUuid(before?.id) || Number.isNaN(Date.parse(before?.createdAt)) || f === undefined) return [];
  const at = new Date(before.createdAt).toISOString();
  let query = createServiceClient()
    .from("photos")
    .select(PHOTO_COLUMNS)
    .eq("event_id", eventId)
    .or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${before.id})`);
  if (f?.category) query = query.eq("prompt_id", f.category);
  if (f?.tag) query = query.contains("tags", [f.tag]);
  const { data } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100))
    .returns<Photo[]>();
  return data ?? [];
}

/** Which categories have photos, and the most used hashtags, across the whole
 * album (not just the loaded page) — for the filter circles and tag chips.
 * Albums are capped at 2,000 photos by the plans, so reading two small
 * columns for all of them is cheap. */
export async function getAlbumFacets(eventId: string): Promise<{ categories: string[]; tags: string[] }> {
  if (!isUuid(eventId)) return { categories: [], tags: [] };
  const { data } = await createServiceClient()
    .from("photos")
    .select("prompt_id, tags")
    .eq("event_id", eventId)
    .limit(5000)
    .returns<{ prompt_id: string | null; tags: string[] | null }[]>();
  const categories = new Set<string>();
  const tagCounts = new Map<string, number>();
  for (const row of data ?? []) {
    if (row.prompt_id) categories.add(row.prompt_id);
    for (const t of row.tags ?? []) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  }
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([t]) => t);
  return { categories: [...categories], tags };
}

/** Album totals for the header: photos and distinct guest names (0014). */
export async function getAlbumStats(eventId: string): Promise<{ photos: number; guests: number }> {
  if (!isUuid(eventId)) return { photos: 0, guests: 0 };
  const { data } = await createServiceClient().rpc("event_album_stats", { p_event_id: eventId });
  const r = (data as { photos: number; guests: number }[] | null)?.[0];
  return { photos: Number(r?.photos ?? 0), guests: Number(r?.guests ?? 0) };
}

/** Several photos at once, only those that exist and belong to the event. */
export async function getEventPhotosByIds(eventId: string, photoIds: string[]): Promise<Photo[]> {
  const ids = [...new Set(photoIds)].filter(isUuid).slice(0, 100);
  if (!isUuid(eventId) || ids.length === 0) return [];
  const { data } = await createServiceClient()
    .from("photos")
    .select(PHOTO_COLUMNS)
    .eq("event_id", eventId)
    .in("id", ids)
    .returns<Photo[]>();
  return data ?? [];
}

/** Storage path + type for serving a photo by id. */
export async function getPhotoFile(
  photoId: string
): Promise<{ storage_path: string; content_type: string | null; thumb_path: string | null } | null> {
  if (!isUuid(photoId)) return null;
  const { data } = await createServiceClient()
    .from("photos")
    .select("storage_path, content_type, thumb_path")
    .eq("id", photoId)
    .maybeSingle<{ storage_path: string; content_type: string | null; thumb_path: string | null }>();
  return data;
}
