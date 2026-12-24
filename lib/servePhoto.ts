import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { getPhotoFile } from "@/lib/data";

// Serves a photo (or its grid thumbnail, 0014) from the private
// `event-photos` bucket. The photo id (a random uuid, only shown to people
// who have the album link) is the access check; once the row is deleted this
// returns 404. Photos on days the host hid (0019) are only served at their
// private address (`allowHidden`, checked by the caller).
//
// Cached for an hour so next/image can optimise each photo once per size
// instead of on every page view; a deleted photo (or one on a day hidden
// later) can therefore linger in caches for up to that long. Private
// addresses are cached privately only.

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"]);

export async function servePhoto(photoId: string, size: "full" | "thumb", allowHidden: boolean): Promise<Response> {
  const photo = await getPhotoFile(photoId);
  // Seed / demo rows store a full external URL; those are loaded directly.
  if (!photo || photo.storage_path.startsWith("https://") || (photo.hidden && !allowHidden)) {
    return new Response("Not found", { status: 404 });
  }
  const path = size === "thumb" ? photo.thumb_path : photo.storage_path;
  if (!path) return new Response("Not found", { status: 404 });

  const { data, error } = await createServiceClient().storage.from("event-photos").download(path);
  if (error || !data) return new Response("Not found", { status: 404 });

  // Never echo an unexpected type back (e.g. HTML smuggled in as image/jpeg).
  // Thumbnails are always JPEGs made in the browser.
  const type = size === "thumb" ? "image/jpeg" : photo.content_type && ALLOWED_TYPES.has(photo.content_type) ? photo.content_type : "image/jpeg";

  return new Response(data, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(data.size),
      "Cache-Control": allowHidden ? "private, max-age=3600" : "public, max-age=3600, s-maxage=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
