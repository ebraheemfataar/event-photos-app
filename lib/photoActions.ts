"use server";

import { getEventPhotos, getEventPhotosBefore, getEventPhotosByIds, getOwnHiddenPhotos } from "@/lib/data";
import { forViewer, resolveViewer, skipDaysFor } from "@/lib/albumView";
import { hashGuest } from "@/lib/guestHash";
import { withPrivateKeys } from "@/lib/privatePhoto";
import type { Photo, PhotoFilter } from "@/lib/types";

// Called by the album when live broadcasts say "photos X, Y were added or
// removed in event Z". Broadcast messages on a public channel can be forged by
// anyone, so the album never trusts them: it asks here, and only real rows
// belonging to that event come back. Ids are batched (Next runs a page's
// Server Function calls one at a time, so one call per upload would queue up
// at a busy event). Server Functions are public POST endpoints — this only
// reveals photos to someone who already has the event id and the photo ids.
// Days the host hid (0019) are left out unless `hostToken` is the host's.

/** The next page of an album while scrolling (photos older than `before`),
 * optionally only one category, hashtag or day. */
export async function fetchOlderPhotos(
  eventId: string,
  before: { createdAt: string; id: string },
  filter: PhotoFilter = null,
  hostToken?: string
): Promise<Photo[]> {
  const viewer = await resolveViewer(eventId, hostToken);
  if (!viewer) return [];
  const rows = await getEventPhotosBefore(eventId, before, undefined, filter, skipDaysFor(viewer.event, viewer.isHost));
  return forViewer(rows, viewer.event, viewer.isHost);
}

/** The first page for a filter (or none, to go back to the whole album).
 * Same access as the album page: anyone with the event id. */
export async function fetchFirstPage(eventId: string, filter: PhotoFilter, hostToken?: string): Promise<Photo[]> {
  const viewer = await resolveViewer(eventId, hostToken);
  if (!viewer) return [];
  const rows = await getEventPhotos(eventId, undefined, filter, skipDaysFor(viewer.event, viewer.isHost));
  return forViewer(rows, viewer.event, viewer.isHost);
}

export async function fetchEventPhotos(eventId: string, photoIds: string[], hostToken?: string): Promise<Photo[]> {
  if (!Array.isArray(photoIds)) return [];
  const viewer = await resolveViewer(eventId, hostToken);
  if (!viewer) return [];
  const rows = await getEventPhotosByIds(eventId, photoIds, skipDaysFor(viewer.event, viewer.isHost));
  return forViewer(rows, viewer.event, viewer.isHost);
}

/** A guest's own photos on days the host hid: only they (and the host) see
 * them, at private addresses. */
export async function fetchOwnHiddenPhotos(eventId: string, guestId: string): Promise<Photo[]> {
  if (typeof guestId !== "string" || guestId.length < 8 || guestId.length > 100) return [];
  const viewer = await resolveViewer(eventId, undefined);
  const hidden = viewer?.event.hidden_days ?? [];
  if (!viewer || hidden.length === 0) return [];
  return withPrivateKeys(await getOwnHiddenPhotos(eventId, hashGuest(guestId), hidden), hidden);
}
