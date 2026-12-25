// "Download all photos" (host): how the ZIP is split and what each file is
// called. Pure, so it's unit-tested (tests/download.spec.ts); the route is
// app/host/[id]/download/route.ts.

import { buildDays, dayOf, formatShortDate, type DayInfo } from "@/lib/eventDays";

/** Photos per ZIP. ~500 phone photos is roughly 250–500 MB, which streams
 * well inside the route's time limit; bigger albums come in parts. */
export const ZIP_PART_SIZE = 500;

export type ZipPhoto = {
  id: string;
  storage_path: string;
  content_type: string | null;
  guest_name: string | null;
  created_at: string;
  event_day: string | null;
};

export type ZipEvent = {
  name: string;
  event_date: string | null;
  event_end_date?: string | null;
  day_names?: Record<string, string> | null;
  hidden_days?: string[] | null;
};

/** How many parts an album of `count` photos downloads in (0 if empty). */
export function zipPartCount(count: number, size = ZIP_PART_SIZE): number {
  return count > 0 ? Math.ceil(count / size) : 0;
}

/** 1-based part → the photos it holds (oldest first), or null if out of range. */
export function zipPartRange(part: number, count: number, size = ZIP_PART_SIZE): { from: number; to: number } | null {
  if (!Number.isInteger(part) || part < 1 || part > zipPartCount(count, size)) return null;
  return { from: (part - 1) * size, to: Math.min(part * size, count) };
}

/** Safe in a file name on Windows, macOS and phones: no path separators,
 * reserved characters or control characters; trimmed and kept short. */
export function safeFileName(value: string, max = 60): string {
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, max)
    .trim()
    .replace(/[. ]+$/, "");
  return cleaned;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
};

/** What the downloaded file is called: "Lerato & Sam - photos.zip" or
 * "Lerato & Sam - photos (part 2 of 3).zip". */
export function zipFileName(eventName: string, part: number, parts: number): string {
  const base = safeFileName(eventName) || "Snap & Share album";
  return `${base} - photos${parts > 1 ? ` (part ${part} of ${parts})` : ""}.zip`;
}

function folderFor(day: string | null, byDay: Map<string, DayInfo>): string {
  if (!day) return "";
  const info = byDay.get(day);
  if (info) {
    const name = info.label === `Day ${info.index}` ? formatShortDate(day) : info.label;
    return `${safeFileName(`Day ${info.index} - ${name}`)}/`;
  }
  // A photo from outside the event's days (taken before or after).
  return `${day}/`;
}

/** Each photo's path inside the ZIP, in the order given. Multi-day albums get
 * a folder per day ("Day 1 - Welcome drinks/"); files are named by South
 * African time and guest, e.g. "2026-12-11 21.40 - Thandi.jpg", with " (2)"
 * etc. when two would clash. */
export function zipEntryNames(event: ZipEvent, photos: ZipPhoto[]): string[] {
  const days = buildDays({ ...event, hidden_days: [] });
  const byDay = new Map(days.map((d) => [d.day, d]));
  const multiDay = days.length > 1;
  const used = new Set<string>();

  return photos.map((photo) => {
    const t = Date.parse(photo.created_at);
    const local = Number.isNaN(t) ? null : new Date(t + 2 * 3600_000).toISOString();
    const stamp = local ? `${local.slice(0, 10)} ${local.slice(11, 13)}.${local.slice(14, 16)}` : "photo";
    const who = safeFileName(photo.guest_name ?? "", 40);
    const ext = EXTENSIONS[photo.content_type ?? ""] ?? "jpg";
    const folder = multiDay ? folderFor(photo.event_day ?? dayOf(photo.created_at), byDay) : "";
    const stem = `${folder}${stamp}${who ? ` - ${who}` : ""}`;

    let name = `${stem}.${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem} (${n}).${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}
