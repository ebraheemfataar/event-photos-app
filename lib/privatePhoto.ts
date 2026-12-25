import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Photo } from "@/lib/types";

// Photos on a day the host hid from guests (0019) aren't served at their
// plain address (/photos/<id>): live updates broadcast photo ids to everyone
// on the album. The host and the photo's own uploader get a private address
// instead, /photos/<id>/p/<key>, where the key is an HMAC of the photo id
// with a server-only secret. The key is in the path (not a query string)
// because next/image only allows plain local paths (next.config.ts).

function secret(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return key;
}

export function privateKey(photoId: string): string {
  return createHmac("sha256", secret()).update(`hidden-photo:${photoId}`).digest("base64url").slice(0, 32);
}

export function isPrivateKey(photoId: string, key: unknown): boolean {
  if (typeof key !== "string" || key.length !== 32) return false;
  const a = Buffer.from(privateKey(photoId));
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Every photo gets its private address (the host of a closed album). */
export function withAllPrivateKeys(photos: Photo[]): Photo[] {
  return photos.map((p) => ({ ...p, private_key: privateKey(p.id) }));
}

/** Adds the private address key to photos on hidden days. Only call this for
 * viewers allowed to see them (the host, or the uploader for their own). */
export function withPrivateKeys(photos: Photo[], hiddenDays: string[]): Photo[] {
  if (hiddenDays.length === 0) return photos;
  const hidden = new Set(hiddenDays);
  return photos.map((p) => (hidden.has(p.event_day) ? { ...p, private_key: privateKey(p.id) } : p));
}
