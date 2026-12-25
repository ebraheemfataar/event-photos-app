// Event details shared by the browser and the server: validation rules,
// monogram initials, image URLs. The server re-runs `validateDetails` before
// every write (lib/eventActions.ts); the DB has CHECK constraints as a
// backstop (0008_event_details.sql).

import type { Event, EventLink } from "@/lib/types";
import { isThemeId, type ThemeId } from "@/lib/themes";
import { isEventType, type EventTypeId } from "@/lib/eventTypes";
import { cleanHiddenDays, eventDays, formatEventDateRange, validateDateRange, validateDayLimits, validateDayNames } from "@/lib/eventDays";

export const LIMITS = { name: 100, note: 280, links: 4, linkLabel: 40, linkUrl: 500 } as const;

export type EventImageKind = "cover" | "poster";

export type DetailsInput = {
  name: string;
  theme: string;
  eventDate: string; // "" or YYYY-MM-DD
  /** Last day of a multi-day event (0018). "" / missing = one day. */
  eventEndDate?: string;
  /** Day names keyed by date (0019); only the event's own days are kept. */
  dayNames?: Record<string, string> | null;
  /** Days hidden from guests (0019). */
  hiddenDays?: string[];
  /** Photo limit per day (0021), keyed by date; blank = no limit. Left out
   * = unchanged (only Edit event sends it). */
  dayLimits?: Record<string, number | string | null> | null;
  note: string;
  links: { label: string; url: string }[];
  /** "" = not set (albums made before 0016). The create form requires one. */
  eventType?: string;
};

export type ValidDetails = {
  name: string;
  theme: ThemeId;
  event_date: string | null;
  event_end_date: string | null;
  day_names: Record<string, string> | null;
  hidden_days: string[];
  note: string | null;
  links: EventLink[];
  event_type: EventTypeId | null;
  /** Only present when the input had dayLimits. */
  day_limits?: Record<string, number> | null;
};

/** Only real https:// web addresses. Blocks javascript:, data:, http:, etc. */
export function cleanUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > LIMITS.linkUrl) return null;
  // Let hosts paste "example.com/registry"; we add https:// for them.
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function displayDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Returns cleaned details, or a guest-readable error message. */
/** `photoCap` (the album's photo limit, null = none) bounds the day limits. */
export function validateDetails(
  input: DetailsInput,
  photoCap: number | null = null
): { ok: true; value: ValidDetails } | { ok: false; error: string } {
  const name = String(input?.name ?? "").trim();
  if (!name) return { ok: false, error: "Give the event a name." };
  if (name.length > LIMITS.name) return { ok: false, error: `Keep the name under ${LIMITS.name} characters.` };

  if (!isThemeId(input.theme)) return { ok: false, error: "Pick one of the themes." };

  const dates = validateDateRange(String(input.eventDate ?? ""), String(input.eventEndDate ?? ""));
  if (!dates.ok) return dates;
  const event_date = dates.start;
  const event_end_date = dates.end;
  const days = eventDays({ event_date, event_end_date });
  const names = validateDayNames(input.dayNames ?? null, days);
  if (!names.ok) return names;
  const day_names = names.value;
  const hidden_days = cleanHiddenDays(input.hiddenDays ?? [], days);
  let day_limits: Record<string, number> | null | undefined;
  if (input.dayLimits !== undefined) {
    const limits = validateDayLimits(input.dayLimits, days, photoCap);
    if (!limits.ok) return limits;
    day_limits = limits.value;
  }

  const note = String(input.note ?? "").trim();
  if (note.length > LIMITS.note) return { ok: false, error: `Keep the note under ${LIMITS.note} characters.` };

  const rows = Array.isArray(input.links) ? input.links : [];
  const filled = rows.filter((l) => String(l?.label ?? "").trim() || String(l?.url ?? "").trim());
  if (filled.length > LIMITS.links) return { ok: false, error: `Up to ${LIMITS.links} links.` };
  const links: EventLink[] = [];
  for (const row of filled) {
    const label = String(row.label ?? "").trim();
    const url = cleanUrl(String(row.url ?? ""));
    if (!label) return { ok: false, error: "Every link needs a label, like “Gift registry”." };
    if (label.length > LIMITS.linkLabel) return { ok: false, error: `Keep link labels under ${LIMITS.linkLabel} characters.` };
    if (!url) return { ok: false, error: `“${label}” needs a web address starting with https://` };
    links.push({ label, url });
  }

  const rawType = String(input.eventType ?? "").trim();
  if (rawType && !isEventType(rawType)) return { ok: false, error: "Pick one of the event types." };
  const event_type = rawType ? (rawType as EventTypeId) : null;

  const value: ValidDetails = { name, theme: input.theme, event_date, event_end_date, day_names, hidden_days, note: note || null, links, event_type };
  if (day_limits !== undefined) value.day_limits = day_limits;
  return { ok: true, value };
}

/** "Sam & Alex's Wedding" → "S&A", "Mia's 30th" → "M3", "Gala" → "G". */
export function monogram(name: string): string {
  const words = name
    .replace(/['’]s\b/gi, "")
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}&]/gu, ""))
    .filter(Boolean);
  const amp = words.findIndex((w) => w === "&" || w.toLowerCase() === "and");
  if (amp > 0 && words[amp + 1]) {
    return `${words[amp - 1][0]}&${words[amp + 1][0]}`.toUpperCase();
  }
  const letters = words.filter((w) => w !== "&").slice(0, 2).map((w) => w[0]);
  return (letters.join("") || "?").toUpperCase();
}

/** "Sat 14 November 2026", or a range for a multi-day event. */
export function formatEventDate(date: string | null, endDate?: string | null): string | null {
  return formatEventDateRange(date, endDate);
}

/** URL for an event's cover or poster (served from the private bucket by
 * app/media/[eventId]/[kind]/[file]/route.ts). The file name is unique per
 * upload, so a replaced image gets a new URL. Demo rows hold https URLs. */
export function eventImageSrc(event: Pick<Event, "id" | "cover_path" | "poster_path">, kind: EventImageKind): string | null {
  const path = kind === "cover" ? event.cover_path : event.poster_path;
  if (!path) return null;
  if (path.startsWith("https://")) return path;
  const file = path.split("/").pop();
  return file ? `/media/${event.id}/${kind}/${file}` : null;
}
