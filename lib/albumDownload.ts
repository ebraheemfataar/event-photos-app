import "server-only";
import { predictLength } from "client-zip";
import { getPhotosForZip, getStoredSizes } from "@/lib/data";
import { ZIP_PART_SIZE, zipEntryNames, zipPartCount, type ZipEvent, type ZipPhoto } from "@/lib/albumZip";

// Works out what "Download all photos" will contain: each photo's name and
// size, and per part the photo range and the exact ZIP size (so the browser
// can show real progress). Shared by the route and getDownloadPlan.

export type DownloadPart = { part: number; from: number; to: number; photos: number; bytes: number | null };

export type DownloadPlan = {
  photos: ZipPhoto[];
  names: string[];
  sizes: (number | null)[];
  parts: DownloadPart[];
};

export async function planDownload(event: ZipEvent & { id: string }): Promise<DownloadPlan> {
  const [photos, stored] = await Promise.all([getPhotosForZip(event.id), getStoredSizes(event.id)]);
  const names = zipEntryNames(event, photos);
  const sizes = photos.map((p) => stored.get(p.storage_path) ?? null);
  const parts: DownloadPart[] = [];
  for (let part = 1; part <= zipPartCount(photos.length); part++) {
    const from = (part - 1) * ZIP_PART_SIZE;
    const to = Math.min(part * ZIP_PART_SIZE, photos.length);
    const known = sizes.slice(from, to).every((s) => s !== null);
    const bytes = known
      ? Number(predictLength(names.slice(from, to).map((name, i) => ({ name, size: sizes[from + i]!, lastModified: new Date(photos[from + i].created_at) }))))
      : null;
    parts.push({ part, from, to, photos: to - from, bytes });
  }
  return { photos, names, sizes, parts };
}
