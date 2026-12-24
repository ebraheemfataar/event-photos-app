// Photo categories (Feedback round 1, migration 0017). A guest picks one
// (optional) when uploading; the album has a filter circle per category.
//
// Which categories an album offers:
//   events.categories (array)  → the host's own list (edited in Edit event)
//   else classic_categories    → the original 11 prompts (albums from before 0017)
//   else                       → the starter set for the event type
// Category ids are stored as plain text in photos.prompt_id (no FK), so a
// photo keeps its category even if the host later removes it from the list;
// `categoryLookup` still finds library categories by id for display.
//
// Pure: shared by the browser (editor, chips) and the server (validation).
import type { EventTypeId } from "@/lib/eventTypes";
import { PROMPTS, type Prompt } from "@/lib/prompts";

export type Category = Prompt; // { id, emoji, label }

export const MAX_CATEGORIES = 12;
export const MAX_CATEGORY_LABEL = 30;
const MAX_EMOJI_LENGTH = 16; // code units: allows ZWJ sequences like 👨‍👩‍👧
const ID_RE = /^[a-z0-9-]{1,40}$/;

/** Ready-made categories hosts can pick from (the original prompts included,
 * with their ids unchanged so existing photos keep matching). */
export const LIBRARY: Category[] = [
  ...PROMPTS,
  { id: "ceremony", emoji: "💒", label: "Ceremony" },
  { id: "with-the-couple", emoji: "💑", label: "With the couple" },
  { id: "first-dance", emoji: "🕺", label: "First dance" },
  { id: "speeches", emoji: "🎤", label: "Speeches" },
  { id: "cake", emoji: "🎂", label: "Cake" },
  { id: "family", emoji: "👨‍👩‍👧", label: "Family" },
  { id: "the-ring", emoji: "💍", label: "The ring" },
  { id: "gifts", emoji: "🎁", label: "Gifts" },
  { id: "games", emoji: "🎲", label: "Games" },
  { id: "the-graduate", emoji: "🎓", label: "The graduate" },
  { id: "keynote", emoji: "🧑‍🏫", label: "Keynote" },
  { id: "our-stand", emoji: "🏢", label: "Our stand" },
  { id: "networking", emoji: "🤝", label: "Networking" },
  { id: "awards", emoji: "🏆", label: "Awards" },
  { id: "team-photo", emoji: "👥", label: "Team photo" },
  { id: "behind-the-scenes", emoji: "🎬", label: "Behind the scenes" },
];

const STARTER_IDS: Record<EventTypeId, string[]> = {
  wedding: ["ceremony", "with-the-couple", "speeches", "first-dance", "dance-floor", "cake", "family", "cheers", "candid", "group-photo"],
  engagement: ["with-the-couple", "the-ring", "cheers", "dance-floor", "decor-detail", "candid", "group-photo"],
  birthday: ["with-the-host", "cake", "cheers", "dance-floor", "made-you-laugh", "with-friends", "group-photo", "candid"],
  baby_shower: ["with-the-host", "gifts", "games", "cake", "decor-detail", "group-photo", "candid"],
  graduation: ["the-graduate", "ceremony", "family", "cheers", "group-photo", "candid"],
  corporate: ["keynote", "our-stand", "networking", "awards", "team-photo", "dance-floor", "behind-the-scenes", "candid"],
  party: PROMPTS.map((p) => p.id),
  other: PROMPTS.map((p) => p.id),
};

const byId = new Map(LIBRARY.map((c) => [c.id, c]));

/** The starter set for an event type (the original prompts when unknown). */
export function starterCategories(eventType: EventTypeId | null | undefined): Category[] {
  const ids = (eventType && STARTER_IDS[eventType]) || STARTER_IDS.other;
  return ids.map((id) => byId.get(id)!).filter(Boolean);
}

/** The categories an album offers right now. */
export function categoriesFor(event: {
  categories?: Category[] | null;
  classic_categories?: boolean | null;
  event_type?: EventTypeId | null;
}): Category[] {
  if (Array.isArray(event.categories)) return event.categories;
  if (event.classic_categories) return PROMPTS;
  return starterCategories(event.event_type);
}

/** Find a category by id: the album's own list first, then the library, so a
 * photo still shows its category after the host removes it from the list. */
export function categoryLookup(list: Category[]): (id: string | null | undefined) => Category | undefined {
  const own = new Map(list.map((c) => [c.id, c]));
  return (id) => (id ? own.get(id) ?? byId.get(id) : undefined);
}

/** A new id for a host-made category: `c-` + 8 random base-36 characters. */
export function newCategoryId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return "c-" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

type Checked = { ok: true; value: Category[] } | { ok: false; error: string };

/** Validate a host's category list (browser before saving, server again). */
export function validateCategories(input: unknown): Checked {
  if (!Array.isArray(input)) return { ok: false, error: "Something's off with the categories." };
  if (input.length > MAX_CATEGORIES) return { ok: false, error: `Up to ${MAX_CATEGORIES} categories.` };
  const seenIds = new Set<string>();
  const seenLabels = new Set<string>();
  const value: Category[] = [];
  for (const raw of input) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const id = String(item.id ?? "");
    const label = String(item.label ?? "").replace(/\s+/g, " ").trim();
    const emoji = String(item.emoji ?? "").trim();
    if (!ID_RE.test(id)) return { ok: false, error: "Something's off with the categories." };
    if (!label) return { ok: false, error: "Every category needs a name." };
    if (label.length > MAX_CATEGORY_LABEL) return { ok: false, error: `Keep category names to ${MAX_CATEGORY_LABEL} characters.` };
    if (!emoji || emoji.length > MAX_EMOJI_LENGTH || /[\p{L}\p{N}]/u.test(emoji)) {
      return { ok: false, error: `Pick one emoji for “${label}”.` };
    }
    const key = label.toLowerCase();
    if (seenIds.has(id) || seenLabels.has(key)) return { ok: false, error: `“${label}” is in the list twice.` };
    seenIds.add(id);
    seenLabels.add(key);
    value.push({ id, emoji, label });
  }
  return { ok: true, value };
}
