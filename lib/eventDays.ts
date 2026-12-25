// Multi-day events (0018): an event has a start date and an optional end
// date. Days are South African days (UTC+2, no daylight saving), so a photo
// taken at 00:30 on Saturday belongs to Saturday, not Friday's UTC evening.
// Pure: used by the browser, the server filter and the tests.

/** South Africa Standard Time. SA has no daylight saving, so a fixed offset
 * is exact. */
export const EVENT_TZ_OFFSET = "+02:00";
const OFFSET_MS = 2 * 60 * 60 * 1000;

/** The longest event we allow (start and end included). */
export const MAX_EVENT_DAYS = 14;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date in YYYY-MM-DD form. */
export function isDayId(value: unknown): value is string {
  if (typeof value !== "string" || !DAY_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The UTC instants a South African day starts and ends (end exclusive). */
export function dayBounds(day: string): { from: string; to: string } {
  return {
    from: new Date(`${day}T00:00:00${EVENT_TZ_OFFSET}`).toISOString(),
    to: new Date(`${addDays(day, 1)}T00:00:00${EVENT_TZ_OFFSET}`).toISOString(),
  };
}

/** The South African day a timestamp falls on. */
export function dayOf(timestamp: string): string | null {
  const t = Date.parse(timestamp);
  if (Number.isNaN(t)) return null;
  return new Date(t + OFFSET_MS).toISOString().slice(0, 10);
}

/** Every day of a multi-day event, in order; [] for a one-day event or no date. */
export function eventDays(event: { event_date: string | null; event_end_date?: string | null }): string[] {
  const start = event.event_date;
  const end = event.event_end_date;
  if (!start || !end || !isDayId(start) || !isDayId(end)) return [];
  const span = daysBetween(start, end);
  if (span < 1 || span >= MAX_EVENT_DAYS) return [];
  return Array.from({ length: span + 1 }, (_, i) => addDays(start, i));
}

/** Checks a start / end pair from a form. "" = not set. */
export function validateDateRange(
  rawStart: string,
  rawEnd: string
): { ok: true; start: string | null; end: string | null } | { ok: false; error: string } {
  const start = rawStart.trim();
  const end = rawEnd.trim();
  if (start && !isDayId(start)) return { ok: false, error: "That date doesn't look right." };
  if (!end) return { ok: true, start: start || null, end: null };
  if (!isDayId(end)) return { ok: false, error: "That end date doesn't look right." };
  if (!start) return { ok: false, error: "Add the first day before the last day." };
  if (end === start) return { ok: true, start, end: null };
  if (end < start) return { ok: false, error: "The last day can't be before the first day." };
  if (daysBetween(start, end) >= MAX_EVENT_DAYS) return { ok: false, error: `Events can last up to ${MAX_EVENT_DAYS} days.` };
  return { ok: true, start, end };
}

// Built by hand rather than with toLocaleDateString: ICU versions differ
// ("Fri, 12" vs "Fri 12"), and the server and browser must render the same.
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function parts(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  return { weekday: WEEKDAYS[d.getUTCDay()], date: d.getUTCDate(), month: MONTHS[d.getUTCMonth()], year: d.getUTCFullYear() };
}

/** "Fri 12" — a day chip. */
export function formatDayChip(day: string): string {
  const p = parts(day);
  return `${p.weekday.slice(0, 3)} ${p.date}`;
}

/** "Friday 12 December" — a feed heading / filter label. */
export function formatDayHeading(day: string): string {
  const p = parts(day);
  return `${p.weekday} ${p.date} ${p.month}`;
}

/** "Fri 12 December 2026", or a range: "Fri 12 – Sun 14 December 2026",
 * "Sat 30 May – Mon 1 June 2026", "Thu 31 December 2026 – Sat 2 January 2027". */
export function formatEventDateRange(start: string | null, end?: string | null): string | null {
  if (!start || !isDayId(start)) return null;
  const full = (d: string) => `${formatDayChip(d)} ${parts(d).month} ${parts(d).year}`;
  if (!end || !isDayId(end) || end <= start) return full(start);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const sameMonth = sameYear && start.slice(5, 7) === end.slice(5, 7);
  const first = sameMonth ? formatDayChip(start) : sameYear ? `${formatDayChip(start)} ${parts(start).month}` : full(start);
  return `${first} – ${full(end)}`;
}

// ---- Day names, hidden days, today (event days redesign, 0019) ----

/** Longest day name ("Welcome drinks", "The big day"). */
export const DAY_NAME_MAX = 30;

/** "Fri 11 Dec" — date fields and compact labels. */
export function formatShortDate(day: string): string {
  const p = parts(day);
  return `${formatDayChip(day)} ${p.month.slice(0, 3)}`;
}

/** Today's date in South Africa. */
export function todayInSA(now: number = Date.now()): string {
  return new Date(now + OFFSET_MS).toISOString().slice(0, 10);
}

/** "21:40" — a photo's time of day in South Africa. */
export function formatTimeSA(timestamp: string): string | null {
  const t = Date.parse(timestamp);
  if (Number.isNaN(t)) return null;
  return new Date(t + OFFSET_MS).toISOString().slice(11, 16);
}

/** Taken between midnight and 05:00 (SA): probably still the night before. */
export function isSmallHours(timestamp: string): boolean {
  const t = Date.parse(timestamp);
  if (Number.isNaN(t)) return false;
  return new Date(t + OFFSET_MS).getUTCHours() < 5;
}

/** "today", "tomorrow", "in 3 days", "yesterday", or null for further back. */
export function relativeDay(day: string, today: string): string | null {
  const diff = daysBetween(today, day);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff > 1) return `in ${diff} days`;
  if (diff === -1) return "yesterday";
  return null;
}

/** Keeps names for the event's own days only: trimmed, single-spaced, at
 * most DAY_NAME_MAX characters. null = no names. */
export function validateDayNames(
  input: unknown,
  days: string[]
): { ok: true; value: Record<string, string> | null } | { ok: false; error: string } {
  if (input == null) return { ok: true, value: null };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Those day names don't look right." };
  const value: Record<string, string> = {};
  for (const day of days) {
    const raw = (input as Record<string, unknown>)[day];
    if (raw == null) continue;
    if (typeof raw !== "string") return { ok: false, error: "Those day names don't look right." };
    const name = raw.replace(/\s+/g, " ").trim();
    if (!name) continue;
    if (name.length > DAY_NAME_MAX) return { ok: false, error: `Keep day names under ${DAY_NAME_MAX} characters.` };
    value[day] = name;
  }
  return { ok: true, value: Object.keys(value).length ? value : null };
}

/** Hidden days: only the event's own days, each once, in order. */
export function cleanHiddenDays(input: unknown, days: string[]): string[] {
  if (!Array.isArray(input)) return [];
  const wanted = new Set(input.filter((d): d is string => typeof d === "string"));
  return days.filter((d) => wanted.has(d));
}

export type DayStatus = "past" | "today" | "future";

export type DayInfo = {
  day: string;
  /** 1-based: Day 1, Day 2… */
  index: number;
  /** The host's name for the day, if any. */
  name: string | null;
  /** The name, else "Day 2". */
  label: string;
  hidden: boolean;
  status: DayStatus;
  /** "today", "tomorrow", "in 2 days"… (null for days long past). */
  relative: string | null;
  /** The host's photo limit for the day (0021), or null for none. */
  limit: number | null;
};

type DayEvent = {
  event_date: string | null;
  event_end_date?: string | null;
  day_names?: Record<string, string> | null;
  hidden_days?: string[] | null;
  day_limits?: Record<string, number> | null;
};

/** Every day of a multi-day event with its name, hidden flag and status
 * relative to `today` (SA). [] for one-day events. */
export function buildDays(event: DayEvent, today: string = todayInSA()): DayInfo[] {
  const hidden = new Set(event.hidden_days ?? []);
  return eventDays(event).map((day, i) => {
    const name = event.day_names?.[day]?.trim() || null;
    return {
      day,
      index: i + 1,
      name,
      label: name ?? `Day ${i + 1}`,
      hidden: hidden.has(day),
      status: day < today ? "past" : day === today ? "today" : "future",
      relative: relativeDay(day, today),
      limit: typeof event.day_limits?.[day] === "number" ? event.day_limits[day] : null,
    };
  });
}

/** The day that's happening now, if the event is on. */
export function liveDay(days: DayInfo[]): DayInfo | null {
  return days.find((d) => d.status === "today") ?? null;
}

/** Name ideas under a blank day, by event type. */
export function daySuggestions(eventType: string | null | undefined): string[] {
  switch (eventType) {
    case "wedding":
    case "engagement":
      return ["Welcome drinks", "Ceremony", "The big day", "Brunch", "Farewell", "After-party"];
    case "corporate":
      return ["Setup", "Opening day", "Workshops", "Awards night", "Closing day"];
    case "birthday":
    case "party":
      return ["Pre-drinks", "The party", "Brunch", "After-party", "Recovery day"];
    case "graduation":
      return ["Ceremony", "Celebration", "Family lunch"];
    default:
      return ["Arrival", "Main event", "Brunch", "Farewell", "After-party"];
  }
}

/** "Fri 11 – Sun 13 Dec" (or across months: "Sat 30 May – Mon 1 Jun"). */
export function formatShortRange(start: string, end: string): string {
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `${sameMonth ? formatDayChip(start) : formatShortDate(start)} – ${formatShortDate(end)}`;
}

// ---------------------------------------------------------------------------
// Per-day photo limits (0021): optional, set by the host in Edit event.

export const DAY_LIMIT_MAX = 100_000;

/** Keeps whole numbers ≥ 1 for the event's own days; blanks mean "no limit".
 * With a plan cap, the limits together may not exceed it. */
export function validateDayLimits(
  input: unknown,
  days: string[],
  cap: number | null
): { ok: true; value: Record<string, number> | null } | { ok: false; error: string } {
  if (input == null) return { ok: true, value: null };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Those day limits don't look right." };
  const value: Record<string, number> = {};
  for (const day of days) {
    const raw = (input as Record<string, unknown>)[day];
    if (raw === undefined || raw === null || raw === "") continue;
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isInteger(n) || n < 1 || n > DAY_LIMIT_MAX) {
      return { ok: false, error: `The photo limit for ${formatShortDate(day)} must be a whole number of 1 or more.` };
    }
    value[day] = n;
  }
  const total = Object.values(value).reduce((a, b) => a + b, 0);
  if (cap !== null && total > cap) {
    return { ok: false, error: `The day limits add up to ${total.toLocaleString("en-GB")}, more than this album's ${cap.toLocaleString("en-GB")} photos.` };
  }
  return { ok: true, value: Object.keys(value).length ? value : null };
}

/** "Split evenly": the cap shared across the days, earlier days getting the
 * leftover one by one (500 over 3 days → 167, 167, 166). */
export function splitEvenly(days: string[], cap: number): Record<string, number> {
  if (days.length === 0 || cap < days.length) return {};
  const base = Math.floor(cap / days.length);
  const extra = cap % days.length;
  return Object.fromEntries(days.map((d, i) => [d, base + (i < extra ? 1 : 0)]));
}

/** True once a day has used 80% of its limit (the host is warned). */
export function dayNearlyFull(photos: number, limit: number | null): boolean {
  return limit !== null && photos >= Math.ceil(limit * 0.8);
}
