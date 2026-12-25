"use server";

import { createHmac } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/server";
import { getBlockedGuests, getEvent, getEventPhotosByIds, getGuestList, getGuestPhotos, isEventHost, type GuestListRow } from "@/lib/data";
import { forViewer } from "@/lib/albumView";
import type { Photo } from "@/lib/types";

// The host's guest list (0021): who's posted, their photos, "Remove all
// their photos" and "Block from posting". Host-token checked every time.
//
// Guests are grouped by browser (photos.guest_hash, the SHA-256 of the
// browser's random guest id). That hash never leaves the server: the page
// gets an opaque per-album key (an HMAC of it), and actions look the guest
// up again by that key. Older photos without a guest hash are grouped by
// the name typed; those can be removed but not blocked (no browser to block).

export type GuestRow = {
  key: string;
  kind: "device" | "name" | "host";
  names: string[];
  photos: number;
  lastAt: string | null;
  latest: Photo | null;
  blocked: boolean;
};

type Failure = { ok: false; error: string };
const NOT_HOST: Failure = { ok: false, error: "Only the host can see the guest list. Open your private host link." };

function secret(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return key;
}

const keyOf = (eventId: string, id: string) => createHmac("sha256", secret()).update(`guest-key:${eventId}:${id}`).digest("base64url").slice(0, 24);
const rowId = (r: Pick<GuestListRow, "guest_hash" | "name_key" | "is_host">) =>
  r.is_host ? "host" : r.guest_hash ? `hash:${r.guest_hash}` : `name:${r.name_key ?? ""}`;

type Resolved = { kind: "device"; guestHash: string; label: string | null } | { kind: "name"; nameKey: string };

/** Find the guest an opaque key stands for (photos, or a block with none left). */
async function resolve(eventId: string, key: string): Promise<Resolved | null> {
  if (typeof key !== "string" || key.length !== 24) return null;
  const [rows, blocked] = await Promise.all([getGuestList(eventId), getBlockedGuests(eventId)]);
  for (const r of rows) {
    if (r.is_host || keyOf(eventId, rowId(r)) !== key) continue;
    return r.guest_hash ? { kind: "device", guestHash: r.guest_hash, label: r.names[0] ?? null } : { kind: "name", nameKey: r.name_key ?? "" };
  }
  for (const b of blocked) {
    if (keyOf(eventId, `hash:${b.guest_hash}`) === key) return { kind: "device", guestHash: b.guest_hash, label: b.label };
  }
  return null;
}

export async function listGuests(eventId: string, hostToken: string): Promise<{ ok: true; guests: GuestRow[] } | Failure> {
  if (!(await isEventHost(eventId, hostToken))) return NOT_HOST;
  const event = await getEvent(eventId);
  if (!event) return NOT_HOST;
  const [rows, blocked] = await Promise.all([getGuestList(eventId), getBlockedGuests(eventId)]);
  const blockedSet = new Set(blocked.map((b) => b.guest_hash));
  const latest = new Map<string, Photo>();
  // Latest photo per guest, for the avatar (host sees every day).
  for (let i = 0; i < rows.length; i += 100) {
    const photos = forViewer(await getEventPhotosByIds(eventId, rows.slice(i, i + 100).map((r) => r.latest_photo)), event, true);
    for (const p of photos) latest.set(p.id, p);
  }
  const guests: GuestRow[] = rows.map((r) => ({
    key: r.is_host ? "host" : keyOf(eventId, rowId(r)),
    kind: r.is_host ? "host" : r.guest_hash ? "device" : "name",
    names: r.names,
    photos: r.photos,
    lastAt: r.last_at,
    latest: latest.get(r.latest_photo) ?? null,
    blocked: r.guest_hash ? blockedSet.has(r.guest_hash) : false,
  }));
  // Blocked guests whose photos are all gone still show, so they can be unblocked.
  const listed = new Set(rows.map((r) => r.guest_hash).filter(Boolean));
  for (const b of blocked) {
    if (listed.has(b.guest_hash)) continue;
    guests.push({ key: keyOf(eventId, `hash:${b.guest_hash}`), kind: "device", names: b.label ? [b.label] : [], photos: 0, lastAt: null, latest: null, blocked: true });
  }
  return { ok: true, guests };
}

/** One guest's photos (newest first), for the guest's page in the sheet. */
export async function guestPhotos(eventId: string, hostToken: string, key: string): Promise<{ ok: true; photos: Photo[] } | Failure> {
  if (!(await isEventHost(eventId, hostToken))) return NOT_HOST;
  const [event, who] = await Promise.all([getEvent(eventId), resolve(eventId, key)]);
  if (!event || !who) return { ok: true, photos: [] };
  const photos = await getGuestPhotos(eventId, who.kind === "device" ? { guestHash: who.guestHash } : { nameKey: who.nameKey });
  return { ok: true, photos: forViewer(photos, event, true) };
}

/** Delete every photo a guest shared (rows first, so open albums drop them
 * live, then the files). */
export async function removeGuestPhotos(eventId: string, hostToken: string, key: string): Promise<{ ok: true; removed: number } | Failure> {
  if (!(await isEventHost(eventId, hostToken))) return NOT_HOST;
  const who = await resolve(eventId, key);
  if (!who) return { ok: true, removed: 0 };
  const photos = await getGuestPhotos(eventId, who.kind === "device" ? { guestHash: who.guestHash } : { nameKey: who.nameKey });
  if (photos.length === 0) return { ok: true, removed: 0 };
  const supabase = createServiceClient();
  const { error } = await supabase
    .from("photos")
    .delete()
    .eq("event_id", eventId)
    .in(
      "id",
      photos.map((p) => p.id)
    );
  if (error) return { ok: false, error: "Couldn't remove those photos. Try again." };
  const files = photos.flatMap((p) => (p.storage_path.startsWith("https://") ? [] : [p.storage_path, ...(p.thumb_path ? [p.thumb_path] : [])]));
  for (let i = 0; i < files.length; i += 100) await supabase.storage.from("event-photos").remove(files.slice(i, i + 100));
  return { ok: true, removed: photos.length };
}

/** Block (or unblock) a guest's browser from posting. They can still look. */
export async function setGuestBlocked(eventId: string, hostToken: string, key: string, blocked: boolean): Promise<{ ok: true } | Failure> {
  if (!(await isEventHost(eventId, hostToken))) return NOT_HOST;
  const who = await resolve(eventId, key);
  if (!who || who.kind !== "device") return { ok: false, error: "This guest can't be blocked: their photos are from before blocking existed." };
  const supabase = createServiceClient();
  const { error } = blocked
    ? await supabase
        .from("blocked_guests")
        .upsert({ event_id: eventId, guest_hash: who.guestHash, label: who.label?.slice(0, 80) ?? null }, { onConflict: "event_id,guest_hash", ignoreDuplicates: true })
    : await supabase.from("blocked_guests").delete().eq("event_id", eventId).eq("guest_hash", who.guestHash);
  return error ? { ok: false, error: "Couldn't save. Try again." } : { ok: true };
}
