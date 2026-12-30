import type { Photo, PhotoFilter } from "@/lib/types";


/** Does a photo belong in a filtered view? The browser's copy of the server
 * filter in lib/data.ts, for live arrivals and /demo. */
export function photoMatches(photo: Pick<Photo, "prompt_id" | "tags" | "event_day"> & { like_count?: number }, filter: PhotoFilter): boolean {
  if (!filter) return true;
  if (filter.loved && !((photo.like_count ?? 0) > 0)) return false;
  if (filter.day && photo.event_day !== filter.day) return false;
  if (filter.category && photo.prompt_id !== filter.category) return false;
  if (filter.tag && !(photo.tags ?? []).includes(filter.tag)) return false;
  return true;
}
