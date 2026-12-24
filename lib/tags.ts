// Hashtags on photos (Feedback round 1, migration 0017). The HOST sets the
// album's hashtags (Edit event; starters per event type); guests tap chips to
// add some to a photo — nobody types free text into a photo. Stored without
// the "#", with the host's capitalisation ("TeamBride"); matched
// case-insensitively. Tags are shown under the photo and filter the album.
//
// Which hashtags an album offers (tagsFor):
//   events.hashtags (array)  → the host's list
//   else classic_categories  → none (albums from before 0017 are unchanged)
//   else                     → the starter set for the event type
//
// Pure: shared by the browser and the server (the real check).
import type { EventTypeId } from "@/lib/eventTypes";

export const MAX_TAGS = 5; // per photo
export const MAX_HASHTAGS = 8; // per album
export const MAX_TAG_LENGTH = 24;

const STARTER: Record<EventTypeId, string[]> = {
  wedding: ["TeamBride", "TeamGroom", "Family", "Friends", "Memories", "Vibes"],
  engagement: ["TeamBride", "TeamGroom", "Family", "Friends", "Memories", "Vibes"],
  birthday: ["Family", "Friends", "Throwback", "Memories", "Vibes"],
  baby_shower: ["ParentsToBe", "Family", "Friends", "Memories", "Vibes"],
  graduation: ["Classmates", "Family", "Friends", "Memories", "Vibes"],
  corporate: ["Team", "Clients", "Speakers", "Guests", "Highlights", "Partners"],
  party: ["Friends", "Family", "Memories", "Vibes"],
  other: ["Friends", "Family", "Memories", "Vibes"],
};

/** One tag: keep letters (any language), numbers and "_" ("#Team-Bride!" →
 * "TeamBride"); null if nothing is left. */
export function normalizeTag(raw: string): string | null {
  const tag = String(raw).normalize("NFC").replace(/[^\p{L}\p{N}_]/gu, "").slice(0, MAX_TAG_LENGTH);
  return tag || null;
}

export const tagKey = (tag: string) => tag.toLowerCase();

export function starterHashtags(eventType: EventTypeId | null | undefined): string[] {
  return [...((eventType && STARTER[eventType]) || STARTER.other)];
}

export function tagsFor(event: {
  hashtags?: string[] | null;
  classic_categories?: boolean | null;
  event_type?: EventTypeId | null;
}): string[] {
  if (Array.isArray(event.hashtags)) return event.hashtags;
  if (event.classic_categories) return [];
  return starterHashtags(event.event_type);
}

/** The photo's tags: only ones the album offers (case-insensitive), in the
 * album's spelling, de-duplicated, at most MAX_TAGS. */
export function pickTags(input: unknown, allowed: string[]): string[] {
  const byKey = new Map(allowed.map((t) => [tagKey(t), t]));
  const out: string[] = [];
  for (const raw of Array.isArray(input) ? input : []) {
    const tag = byKey.get(tagKey(String(raw).replace(/^#+/, "")));
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length === MAX_TAGS) break;
  }
  return out;
}

type Checked = { ok: true; value: string[] } | { ok: false; error: string };

/** Validate the host's hashtag list (browser before saving, server again). */
export function validateHashtags(input: unknown): Checked {
  if (!Array.isArray(input)) return { ok: false, error: "Something's off with the hashtags." };
  const value: string[] = [];
  for (const raw of input) {
    const tag = normalizeTag(String(raw ?? ""));
    if (!tag) return { ok: false, error: "Hashtags can use letters, numbers and _ only." };
    if (value.some((t) => tagKey(t) === tagKey(tag))) return { ok: false, error: `#${tag} is in the list twice.` };
    value.push(tag);
  }
  if (value.length > MAX_HASHTAGS) return { ok: false, error: `Up to ${MAX_HASHTAGS} hashtags.` };
  return { ok: true, value };
}
