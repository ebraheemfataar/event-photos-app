"use server";

import { createServiceClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/data";
import { resolveViewer } from "@/lib/albumView";
import { hashGuest } from "@/lib/guestHash";
import { networkHash } from "@/lib/requestIp";
import { isExpired } from "@/lib/plans";
import { MAX_GUEST_NAME } from "@/lib/uploadRules";
import {
  COMMENTS_PER_HOUR,
  COMMENTS_SHOWN,
  COMMENT_GAP_MS,
  NETWORK_COMMENTS_PER_HOUR,
  cleanComment,
} from "@/lib/reactions";
import type { Event, PhotoComment } from "@/lib/types";

// Likes & comments (Phase 5, 0022). Server Functions are public POST
// endpoints, so each one checks everything: the viewer may see the album and
// the photo (closed albums and hidden days, like photo reads), and the guest
// id is a bearer secret held by one browser; only its hash is stored. Counts
// are kept by triggers, which also broadcast `photo_reacted` to open albums.

type Failure = { ok: false; error: string };

const CLOSED = "This album has closed, so likes and comments are off.";
const BLOCKED = "The host has turned off posting from this phone. You can still look at the album.";

type Access = { event: Event; isHost: boolean; guestHash: string | null; photo: { id: string; event_day: string; guest_hash: string | null } };

/** May this visitor see (and react to) this photo? Hosts see every photo;
 * guests don't see hidden days, except their own photos. */
async function access(eventId: unknown, photoId: unknown, guestId: unknown, hostToken: unknown): Promise<Access | null> {
  if (!isUuid(eventId) || !isUuid(photoId)) return null;
  const viewer = await resolveViewer(eventId, hostToken);
  if (!viewer) return null;
  const guestHash = isUuid(guestId) ? hashGuest(guestId) : null;
  const { data: photo } = await createServiceClient()
    .from("photos")
    .select("id, event_day, guest_hash")
    .eq("id", photoId)
    .eq("event_id", eventId)
    .maybeSingle<{ id: string; event_day: string; guest_hash: string | null }>();
  if (!photo) return null;
  const hidden = viewer.event.hidden_days ?? [];
  if (!viewer.isHost && hidden.includes(photo.event_day) && (!guestHash || photo.guest_hash !== guestHash)) return null;
  return { event: viewer.event, isHost: viewer.isHost, guestHash, photo };
}

async function likeCount(photoId: string): Promise<number> {
  const { data } = await createServiceClient().from("photos").select("like_count").eq("id", photoId).maybeSingle<{ like_count: number }>();
  return data?.like_count ?? 0;
}

/** Like or unlike a photo from this browser. Returns the photo's new count. */
export async function setPhotoLiked(input: {
  eventId: string;
  photoId: string;
  guestId: string;
  liked: boolean;
  hostToken?: string;
}): Promise<{ ok: true; likes: number } | Failure> {
  const { eventId, photoId, guestId, liked, hostToken } = input ?? {};
  if (!isUuid(guestId) || typeof liked !== "boolean") return { ok: false, error: "Couldn't save that like." };
  const a = await access(eventId, photoId, guestId, hostToken);
  if (!a || !a.guestHash) return { ok: false, error: "That photo isn't here any more." };
  if (isExpired(a.event.expires_at)) return { ok: false, error: CLOSED };
  const supabase = createServiceClient();
  if (liked) {
    const { error } = await supabase
      .from("photo_likes")
      .upsert({ photo_id: a.photo.id, guest_hash: a.guestHash, event_id: a.event.id }, { onConflict: "photo_id,guest_hash", ignoreDuplicates: true });
    if (error) return { ok: false, error: "Couldn't save that like." };
  } else {
    const { error } = await supabase.from("photo_likes").delete().eq("photo_id", a.photo.id).eq("guest_hash", a.guestHash);
    if (error) return { ok: false, error: "Couldn't remove that like." };
  }
  return { ok: true, likes: await likeCount(a.photo.id) };
}

/** Ids of the photos this browser liked in an album (to fill the hearts). */
export async function fetchMyLikes(input: { eventId: string; guestId: string }): Promise<string[]> {
  const { eventId, guestId } = input ?? {};
  if (!isUuid(eventId) || !isUuid(guestId)) return [];
  const { data } = await createServiceClient()
    .from("photo_likes")
    .select("photo_id")
    .eq("event_id", eventId)
    .eq("guest_hash", hashGuest(guestId))
    .order("created_at", { ascending: false })
    .limit(1000);
  return (data ?? []).map((r: { photo_id: string }) => r.photo_id);
}

type CommentRow = { id: string; guest_name: string | null; body: string; created_at: string; by_host: boolean; guest_hash: string | null };

function toComment(row: CommentRow, guestHash: string | null): PhotoComment {
  return {
    id: row.id,
    name: row.guest_name,
    body: row.body,
    created_at: row.created_at,
    by_host: row.by_host,
    mine: Boolean(guestHash && row.guest_hash === guestHash),
  };
}

/** A photo's comments, oldest first. */
export async function fetchComments(input: { eventId: string; photoId: string; guestId?: string; hostToken?: string }): Promise<PhotoComment[]> {
  const { eventId, photoId, guestId, hostToken } = input ?? {};
  const a = await access(eventId, photoId, guestId, hostToken);
  if (!a) return [];
  const { data } = await createServiceClient()
    .from("photo_comments")
    .select("id, guest_name, body, created_at, by_host, guest_hash")
    .eq("photo_id", a.photo.id)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(COMMENTS_SHOWN);
  return ((data as CommentRow[] | null) ?? []).map((r) => toComment(r, a.guestHash));
}

/** Post a comment. Guests: not blocked, 1 every 5 s and 30 an hour per
 * browser, 300 an hour per network. The host isn't rate-limited. */
export async function addComment(input: {
  eventId: string;
  photoId: string;
  guestId: string;
  body: string;
  name?: string;
  hostToken?: string;
}): Promise<{ ok: true; comment: PhotoComment } | Failure> {
  const { eventId, photoId, guestId, body, name, hostToken } = input ?? {};
  const text = cleanComment(body);
  if (!text) return { ok: false, error: "Write something first (up to 300 characters)." };
  if (!isUuid(guestId)) return { ok: false, error: "Couldn't post that comment." };
  const a = await access(eventId, photoId, guestId, hostToken);
  if (!a || !a.guestHash) return { ok: false, error: "That photo isn't here any more." };
  if (isExpired(a.event.expires_at)) return { ok: false, error: CLOSED };

  const supabase = createServiceClient();
  const ipHash = await networkHash();
  if (!a.isHost) {
    const { data: blocked } = await supabase
      .from("blocked_guests")
      .select("guest_hash")
      .eq("event_id", a.event.id)
      .eq("guest_hash", a.guestHash)
      .maybeSingle();
    if (blocked) return { ok: false, error: BLOCKED };

    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { data: recent } = await supabase
      .from("photo_comments")
      .select("created_at")
      .eq("event_id", a.event.id)
      .eq("guest_hash", a.guestHash)
      .gte("created_at", hourAgo)
      .order("created_at", { ascending: false })
      .limit(COMMENTS_PER_HOUR);
    const mine = (recent as { created_at: string }[] | null) ?? [];
    if (mine[0] && Date.now() - Date.parse(mine[0].created_at) < COMMENT_GAP_MS) {
      return { ok: false, error: "Slow down a little: one comment every few seconds." };
    }
    if (mine.length >= COMMENTS_PER_HOUR) return { ok: false, error: "That's a lot of comments. Try again in a while." };
    const { count } = await supabase
      .from("photo_comments")
      .select("id", { count: "exact", head: true })
      .eq("event_id", a.event.id)
      .eq("ip_hash", ipHash)
      .gte("created_at", hourAgo);
    if ((count ?? 0) >= NETWORK_COMMENTS_PER_HOUR) return { ok: false, error: "Too many comments from this network. Try again in a while." };
  }

  const typedName = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, MAX_GUEST_NAME) : "";
  const { data, error } = await supabase
    .from("photo_comments")
    .insert({
      photo_id: a.photo.id,
      event_id: a.event.id,
      // The host's comments aren't tied to a browser: any of the host's
      // devices can remove them, and they never show in the guest list.
      guest_hash: a.isHost ? null : a.guestHash,
      by_host: a.isHost,
      guest_name: typedName || (a.isHost ? "Host" : null),
      body: text,
      ip_hash: ipHash,
    })
    .select("id, guest_name, body, created_at, by_host, guest_hash")
    .single<CommentRow>();
  if (error || !data) return { ok: false, error: "Couldn't post that comment. Try again." };
  return { ok: true, comment: { ...toComment(data, a.guestHash), mine: true } };
}

/** Remove a comment: the host any comment in the album, a guest their own. */
export async function deleteComment(input: { eventId: string; commentId: string; guestId?: string; hostToken?: string }): Promise<{ ok: true } | Failure> {
  const { eventId, commentId, guestId, hostToken } = input ?? {};
  if (!isUuid(eventId) || !isUuid(commentId)) return { ok: false, error: "Couldn't remove that comment." };
  const viewer = await resolveViewer(eventId, hostToken);
  if (!viewer) return { ok: false, error: "Couldn't remove that comment." };
  let query = createServiceClient().from("photo_comments").delete().eq("id", commentId).eq("event_id", eventId);
  if (!viewer.isHost) {
    if (!isUuid(guestId)) return { ok: false, error: "You can only remove your own comments." };
    query = query.eq("guest_hash", hashGuest(guestId)).eq("by_host", false);
  }
  const { data, error } = await query.select("id");
  if (error) return { ok: false, error: "Couldn't remove that comment." };
  if (!viewer.isHost && (data ?? []).length === 0) return { ok: false, error: "You can only remove your own comments." };
  return { ok: true };
}
