"use server";

import { randomUUID } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/server";
import { getEvent, getPlans, isEventHost, isUuid } from "@/lib/data";
import { planLimitsEnforced } from "@/lib/payments/config";
import { categoriesFor } from "@/lib/categories";
import { pickTags, tagsFor } from "@/lib/tags";
import { isExpired, photoCapOf } from "@/lib/plans";
import { networkHash } from "@/lib/requestIp";
import { hashGuest } from "@/lib/guestHash";
import { eventDays, isDayId, todayInSA } from "@/lib/eventDays";
import {
  ALBUM_MAX_PHOTOS,
  GUEST_UPLOADS_PER_HOUR,
  MAX_GUEST_NAME,
  NETWORK_UPLOADS_PER_HOUR,
  TICKET_TTL_MS,
  UPLOAD_TYPES,
  sniffImageType,
  typesMatch,
} from "@/lib/uploadRules";

// Phase 2c: every photo goes through the server (0009 / 0010). Server
// Functions are public POST endpoints, so each one validates everything it's
// given; the guest id is a bearer secret held by one browser, and only its
// hash is ever stored or compared.

type Failure = { ok: false; error: string };

const BUCKET = "event-photos";

const hourAgo = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();

/** Step 1: check limits, record a ticket, hand back a one-time upload URL. */
export async function startPhotoUpload(input: {
  eventId: string;
  guestId: string;
  contentType: string;
  hostToken?: string;
  /** The browser will also upload a small JPEG for the grid (0014). */
  withThumb?: boolean;
}): Promise<
  { ok: true; photoId: string; path: string; token: string; thumb: { path: string; token: string } | null } | Failure
> {
  const { eventId, guestId, contentType, hostToken } = input ?? {};
  const withThumb = input?.withThumb === true;
  if (!isUuid(eventId) || !isUuid(guestId)) return { ok: false, error: "Something's off with this upload. Reload and try again." };
  const ext = UPLOAD_TYPES[contentType];
  if (!ext) return { ok: false, error: "Only photos (JPG, PNG, WebP, GIF, HEIC) can be shared." };

  const supabase = createServiceClient();
  const { data: event } = await supabase
    .from("events")
    .select("id, is_active, expires_at, plan, extra_photos, legacy_uncapped, day_limits")
    .eq("id", eventId)
    .maybeSingle<{
      id: string;
      is_active: boolean;
      expires_at: string | null;
      plan: string;
      extra_photos: number;
      legacy_uncapped: boolean;
      day_limits: Record<string, number> | null;
    }>();
  if (!event) return { ok: false, error: "This album doesn't exist." };
  if (!event.is_active) return { ok: false, error: "This album is closed to new photos." };
  if (isExpired(event.expires_at)) return { ok: false, error: "This album has expired and is closed to new photos." };

  const byHost = hostToken ? await isEventHost(eventId, hostToken) : false;
  const guestHash = hashGuest(guestId);
  const ipHash = await networkHash();
  const since = hourAgo();

  const count = async (column: string, value: string, sinceIso?: string) => {
    let q = supabase.from("upload_tickets").select("photo_id", { count: "exact", head: true }).eq(column, value);
    if (sinceIso) q = q.gte("created_at", sinceIso);
    const { count: n } = await q;
    return n ?? 0;
  };

  // The host is never rate-limited as a guest (and never counts as one).
  if (!byHost) {
    // Blocked by the host (0021): this browser can still look, not post.
    const { data: blocked } = await supabase
      .from("blocked_guests")
      .select("guest_hash")
      .eq("event_id", eventId)
      .eq("guest_hash", guestHash)
      .maybeSingle();
    if (blocked) return { ok: false, error: "The host has turned off posting from this phone. You can still look at the album." };

    // Per-day photo limit (0021): guests' photos land on today (SA). The
    // host set the limit, so the host isn't held to it. Uploads under way
    // count too, like the album limit.
    const today = todayInSA();
    const dayLimit = event.day_limits?.[today];
    if (typeof dayLimit === "number") {
      const [{ count: onDay }, { count: pending }] = await Promise.all([
        supabase.from("photos").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("event_day", today),
        supabase
          .from("upload_tickets")
          .select("photo_id", { count: "exact", head: true })
          .eq("event_id", eventId)
          .eq("by_host", false)
          .is("finished_at", null)
          .gte("created_at", new Date(Date.now() - TICKET_TTL_MS).toISOString()),
      ]);
      if ((onDay ?? 0) + (pending ?? 0) >= dayLimit) {
        return { ok: false, error: "Today's photos are full. The host can make room for more." };
      }
    }

    if ((await count("guest_hash", guestHash, since)) >= GUEST_UPLOADS_PER_HOUR) {
      return { ok: false, error: "You've shared a lot in the last hour. Take a breather and try again a bit later." };
    }
    if ((await count("ip_hash", ipHash, since)) >= NETWORK_UPLOADS_PER_HOUR) {
      return { ok: false, error: "Lots of photos from this network right now. Try again in a few minutes." };
    }
  }
  const { count: albumPhotos } = await supabase
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId);
  if ((albumPhotos ?? 0) >= ALBUM_MAX_PHOTOS) return { ok: false, error: "This album is full." };

  // Photo limit (switched on at launch, PLAN_LIMITS_ENFORCED): every photo
  // counts, the host's too, and so do uploads already under way (unfinished
  // tickets from the last few minutes), so a burst of guests can't overshoot.
  if (planLimitsEnforced()) {
    const plan = (await getPlans()).find((p) => p.id === event.plan);
    const cap = plan ? photoCapOf(event, plan) : null;
    if (cap !== null) {
      const { count: inFlight } = await supabase
        .from("upload_tickets")
        .select("photo_id", { count: "exact", head: true })
        .eq("event_id", eventId)
        .is("finished_at", null)
        .gte("created_at", new Date(Date.now() - TICKET_TTL_MS).toISOString());
      if ((albumPhotos ?? 0) + (inFlight ?? 0) >= cap) {
        return {
          ok: false,
          error: byHost
            ? "Your album is full. Upgrade your plan or add extra photos to keep sharing."
            : "This album is full. Ask the host to upgrade so everyone can keep sharing.",
        };
      }
    }
  }

  const photoId = randomUUID();
  const path = `${eventId}/${photoId}.${ext}`;
  const thumbPath = withThumb ? `${eventId}/${photoId}.thumb.jpg` : null;
  const { error: ticketError } = await supabase.from("upload_tickets").insert({
    photo_id: photoId,
    event_id: eventId,
    storage_path: path,
    content_type: contentType,
    guest_hash: guestHash,
    ip_hash: ipHash,
    by_host: byHost,
    thumb_path: thumbPath,
  });
  if (ticketError) return { ok: false, error: "Couldn't start the upload. Try again." };

  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Couldn't start the upload. Try again." };
  let thumb: { path: string; token: string } | null = null;
  if (thumbPath) {
    const { data: t } = await supabase.storage.from(BUCKET).createSignedUploadUrl(thumbPath);
    if (t) thumb = { path: thumbPath, token: t.token };
  }
  return { ok: true, photoId, path, token: data.token, thumb };
}

/** Step 3 (after the browser uploaded the file): check the ticket and the
 * file's real type, then add the photo to the album. */
export async function finishPhotoUpload(input: {
  eventId: string;
  photoId: string;
  guestId: string;
  guestName?: string | null;
  /** Category id; must be one of the album's current categories. */
  promptId?: string | null;
  /** Hashtags tapped from the album's list; anything else is dropped. */
  tags?: string[] | null;
  /** Hosts only: put the photo on this day of a multi-day event (0019).
   * Guests' photos always go to the day they're added. */
  eventDay?: string | null;
}): Promise<{ ok: true; eventDay: string | null } | Failure> {
  const { eventId, photoId, guestId } = input ?? {};
  if (!isUuid(eventId) || !isUuid(photoId) || !isUuid(guestId)) return { ok: false, error: "Something's off with this upload." };
  const supabase = createServiceClient();

  const { data: ticket } = await supabase
    .from("upload_tickets")
    .select("photo_id, event_id, storage_path, content_type, guest_hash, by_host, created_at, finished_at, thumb_path")
    .eq("photo_id", photoId)
    .maybeSingle();
  if (
    !ticket ||
    ticket.event_id !== eventId ||
    ticket.guest_hash !== hashGuest(guestId) ||
    ticket.finished_at ||
    Date.now() - new Date(ticket.created_at).getTime() > TICKET_TTL_MS
  ) {
    return { ok: false, error: "That upload expired. Try again." };
  }
  if (!ticket.by_host) {
    const { data: blocked } = await supabase
      .from("blocked_guests")
      .select("guest_hash")
      .eq("event_id", eventId)
      .eq("guest_hash", ticket.guest_hash)
      .maybeSingle();
    if (blocked) return { ok: false, error: "The host has turned off posting from this phone. You can still look at the album." };
  }

  // Read only the first bytes and check it really is the image it claims.
  const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(ticket.storage_path, 60);
  if (!signed) return { ok: false, error: "The upload didn't finish. Try again." };
  const head = await readHead(signed.signedUrl);
  const sniffed = head ? sniffImageType(head) : null;
  if (!sniffed || !typesMatch(ticket.content_type, sniffed)) {
    await supabase.storage.from(BUCKET).remove([ticket.storage_path]);
    await supabase.from("upload_tickets").update({ finished_at: new Date().toISOString() }).eq("photo_id", photoId);
    return { ok: false, error: "That file isn't a photo we can share." };
  }

  const name = String(input.guestName ?? "").trim().slice(0, MAX_GUEST_NAME) || null;
  const wantsTags = Array.isArray(input.tags) && input.tags.length > 0;
  const wantsDay = ticket.by_host && isDayId(input.eventDay);
  const event = input.promptId || wantsTags || wantsDay ? await getEvent(eventId) : null;
  const eventDay = event && wantsDay && eventDays(event).includes(String(input.eventDay)) ? String(input.eventDay) : undefined;
  const prompt = event && categoriesFor(event).some((c) => c.id === input.promptId) ? String(input.promptId) : null;
  const tags = event && wantsTags ? pickTags(input.tags, tagsFor(event)) : [];

  // Claim the ticket first so a replayed finish can't insert twice.
  const { data: claimed } = await supabase
    .from("upload_tickets")
    .update({ finished_at: new Date().toISOString() })
    .eq("photo_id", photoId)
    .is("finished_at", null)
    .select("photo_id");
  if (!claimed?.length) return { ok: false, error: "That upload expired. Try again." };

  // The thumbnail is optional: keep it only if it arrived and really is a JPEG.
  let thumbPath: string | null = null;
  if (ticket.thumb_path) {
    const { data: signedThumb } = await supabase.storage.from(BUCKET).createSignedUrl(ticket.thumb_path, 60);
    const thumbHead = signedThumb ? await readHead(signedThumb.signedUrl) : null;
    if (thumbHead && sniffImageType(thumbHead) === "image/jpeg") thumbPath = ticket.thumb_path;
    else await supabase.storage.from(BUCKET).remove([ticket.thumb_path]);
  }

  const { data: inserted, error } = await supabase.from("photos").insert({
    ...(eventDay ? { event_day: eventDay } : {}),
    thumb_path: thumbPath,
    id: photoId,
    event_id: eventId,
    storage_path: ticket.storage_path,
    content_type: ticket.content_type,
    guest_name: name,
    prompt_id: prompt,
    tags,
    guest_hash: ticket.guest_hash,
    by_host: ticket.by_host,
  }).select("event_day").maybeSingle<{ event_day: string }>();
  if (error) {
    // e.g. the album closed in between: don't leave the files behind.
    await supabase.storage.from(BUCKET).remove([ticket.storage_path, ...(thumbPath ? [thumbPath] : [])]);
    return { ok: false, error: "Couldn't add the photo. Try again." };
  }
  return { ok: true, eventDay: inserted?.event_day ?? null };
}

async function readHead(url: string): Promise<Uint8Array | null> {
  try {
    // Storage honours Range, so this is 32 bytes (at worst the whole file,
    // which the bucket caps at 10 MB).
    const res = await fetch(url, {
      headers: { Range: "bytes=0-31" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer()).slice(0, 32);
  } catch {
    return null;
  }
}

/** A guest deletes a photo they uploaded from this browser. */
export async function deleteMyPhoto(input: { eventId: string; photoId: string; guestId: string }): Promise<{ ok: true } | Failure> {
  const { eventId, photoId, guestId } = input ?? {};
  if (!isUuid(eventId) || !isUuid(photoId) || !isUuid(guestId)) return { ok: false, error: "Couldn't delete that photo." };
  const supabase = createServiceClient();
  const { data: photo } = await supabase
    .from("photos")
    .select("id, storage_path, thumb_path")
    .eq("id", photoId)
    .eq("event_id", eventId)
    .eq("guest_hash", hashGuest(guestId))
    .maybeSingle();
  if (!photo) return { ok: false, error: "You can only delete photos you shared from this phone." };
  return removePhotoRow(photo.id, photo.storage_path, photo.thumb_path);
}

/** The host removes any photo (replaces the delete_event_photo RPC so the
 * file itself is deleted through the Storage API, not just its record). */
export async function removePhotoAsHost(input: { eventId: string; photoId: string; hostToken: string }): Promise<{ ok: true } | Failure> {
  const { eventId, photoId, hostToken } = input ?? {};
  if (!isUuid(photoId) || !(await isEventHost(eventId, hostToken))) {
    return { ok: false, error: "Only the host can remove photos. Open your private host link." };
  }
  const { data: photo } = await createServiceClient()
    .from("photos")
    .select("id, storage_path, thumb_path")
    .eq("id", photoId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (!photo) return { ok: true }; // already gone
  return removePhotoRow(photo.id, photo.storage_path, photo.thumb_path);
}

/** Change a photo's category and hashtags after it was shared. The host can
 * edit any photo (host token); a guest only the photos they shared from this
 * phone (guest hash), like "Delete my photo". Only the album's current
 * categories / hashtags are accepted. Returns the saved values. */
export async function updatePhotoDetails(input: {
  eventId: string;
  photoId: string;
  hostToken?: string;
  guestId?: string;
  promptId: string | null;
  tags: string[];
}): Promise<{ ok: true; promptId: string | null; tags: string[] } | Failure> {
  const { eventId, photoId, hostToken, guestId } = input ?? {};
  if (!isUuid(eventId) || !isUuid(photoId)) return { ok: false, error: "Couldn't update that photo." };
  const asHost = hostToken ? await isEventHost(eventId, hostToken) : false;
  if (!asHost && !isUuid(guestId)) return { ok: false, error: "You can only edit photos you shared from this phone." };

  const event = await getEvent(eventId);
  if (!event) return { ok: false, error: "Couldn't update that photo." };
  const promptId = input.promptId && categoriesFor(event).some((c) => c.id === input.promptId) ? String(input.promptId) : null;
  const tags = pickTags(input.tags, tagsFor(event));

  let query = createServiceClient().from("photos").update({ prompt_id: promptId, tags }).eq("id", photoId).eq("event_id", eventId);
  if (!asHost) query = query.eq("guest_hash", hashGuest(guestId!));
  const { data, error } = await query.select("id");
  if (error) return { ok: false, error: "Couldn't update that photo. Try again." };
  if (!data?.length) return { ok: false, error: "You can only edit photos you shared from this phone." };
  return { ok: true, promptId, tags };
}

/** The host moves a photo to another day of a multi-day event (0019), e.g.
 * a 00:15 dance-floor photo back to Saturday night. */
export async function movePhotoToDay(input: {
  eventId: string;
  photoId: string;
  hostToken: string;
  day: string;
}): Promise<{ ok: true; day: string } | Failure> {
  const { eventId, photoId, hostToken, day } = input ?? {};
  if (!isUuid(eventId) || !isUuid(photoId) || !isDayId(day)) return { ok: false, error: "Couldn't move that photo." };
  if (!(await isEventHost(eventId, hostToken))) return { ok: false, error: "Only the host can move photos between days." };
  const event = await getEvent(eventId);
  if (!event || !eventDays(event).includes(day)) return { ok: false, error: "That day isn't part of the event." };
  const { data, error } = await createServiceClient()
    .from("photos")
    .update({ event_day: day })
    .eq("id", photoId)
    .eq("event_id", eventId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Couldn't move that photo. Try again." };
  return { ok: true, day };
}

async function removePhotoRow(id: string, storagePath: string, thumbPath: string | null): Promise<{ ok: true } | Failure> {
  const supabase = createServiceClient();
  // Row first: the 0007 trigger tells every open album to drop it.
  const { error } = await supabase.from("photos").delete().eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete that photo. Try again." };
  // Seed / demo rows point at https URLs, not bucket files.
  if (!storagePath.startsWith("https://")) await supabase.storage.from(BUCKET).remove([storagePath, ...(thumbPath ? [thumbPath] : [])]);
  return { ok: true };
}
