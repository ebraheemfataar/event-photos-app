"use server";

import { getEventPhotos, getEventPhotosBefore, getEventPhotosByIds } from "@/lib/data";
import type { Photo, PhotoFilter } from "@/lib/types";

// Called by the album when live broadcasts say "photos X, Y were added or
// removed in event Z". Broadcast messages on a public channel can be forged by
// anyone, so the album never trusts them: it asks here, and only real rows
// belonging to that event come back. Ids are batched (Next runs a page's
// Server Function calls one at a time, so one call per upload would queue up
// at a busy event). Server Functions are public POST endpoints — this only
// reveals photos to someone who already has the event id and the photo ids.
/** The next page of an album while scrolling (photos older than `before`),
 * optionally only one category or hashtag. */
export async function fetchOlderPhotos(
  eventId: string,
  before: { createdAt: string; id: string },
  filter: PhotoFilter = null
): Promise<Photo[]> {
  return getEventPhotosBefore(eventId, before, undefined, filter);
}

/** The first page for a category / hashtag filter (or none, to go back to
 * the whole album). Same access as the album page: anyone with the event id. */
export async function fetchFirstPage(eventId: string, filter: PhotoFilter): Promise<Photo[]> {
  return getEventPhotos(eventId, undefined, filter);
}

export async function fetchEventPhotos(eventId: string, photoIds: string[]): Promise<Photo[]> {
  if (!Array.isArray(photoIds)) return [];
  return getEventPhotosByIds(eventId, photoIds);
}
