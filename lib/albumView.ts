import "server-only";
import { getAlbumFacets, getAlbumStats, getEvent, getEventPhotos, isEventHost } from "@/lib/data";
import { buildDays, liveDay } from "@/lib/eventDays";
import { withAllPrivateKeys, withPrivateKeys } from "@/lib/privatePhoto";
import { isExpired } from "@/lib/plans";
import type { Event, Photo, PhotoFilter } from "@/lib/types";

// What a visitor may see of an album (event days, 0019): the host sees every
// day; guests don't see days the host hid (except their own photos, fetched
// separately with fetchOwnHiddenPhotos). Once an album closes (past
// expires_at, in its grace period) only the host can open it.

export function skipDaysFor(event: Pick<Event, "hidden_days">, isHost: boolean): string[] {
  return isHost ? [] : event.hidden_days ?? [];
}

/** Photos as this visitor should get them: hosts get private addresses for
 * photos on hidden days. */
export function forViewer(photos: Photo[], event: Pick<Event, "hidden_days" | "expires_at">, isHost: boolean): Photo[] {
  if (!isHost) return photos;
  return isExpired(event.expires_at) ? withAllPrivateKeys(photos) : withPrivateKeys(photos, event.hidden_days ?? []);
}

/** While a multi-day event is on, the album opens on today. */
export function openingFilter(event: Event, isHost: boolean): PhotoFilter {
  const today = liveDay(buildDays(event));
  if (!today || (today.hidden && !isHost)) return null;
  return { day: today.day };
}

/** Everything an album page needs for its first render. */
export async function loadAlbum(event: Event, isHost: boolean) {
  const skip = skipDaysFor(event, isHost);
  const filter = openingFilter(event, isHost);
  const [photos, stats, facets] = await Promise.all([
    getEventPhotos(event.id, undefined, filter, skip),
    getAlbumStats(event.id, skip),
    getAlbumFacets(event.id, skip),
  ]);
  return { photos: forViewer(photos, event, isHost), stats, facets, filter };
}

/** For Server Functions: the event plus whether the caller holds its host
 * token. Null for guests of a closed album. */
export async function resolveViewer(eventId: string, hostToken: unknown): Promise<{ event: Event; isHost: boolean } | null> {
  const event = await getEvent(eventId);
  if (!event) return null;
  const isHost = typeof hostToken === "string" && hostToken ? await isEventHost(event.id, hostToken) : false;
  if (!isHost && isExpired(event.expires_at)) return null;
  return { event, isHost };
}
