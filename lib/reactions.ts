// Likes & comments (Phase 5): rules shared by the browser and the server,
// kept import-free so tests can check them directly.

export const COMMENT_MAX = 300;

/** A browser can post a comment at most every 5 seconds… */
export const COMMENT_GAP_MS = 5_000;
/** …and 30 an hour. */
export const COMMENTS_PER_HOUR = 30;
/** A whole network (venue Wi-Fi) can post this many an hour. */
export const NETWORK_COMMENTS_PER_HOUR = 300;

/** How many comments a photo's sheet loads. */
export const COMMENTS_SHOWN = 200;

/** One-tap comments in the comments sheet. */
export const QUICK_EMOJI: { ch: string; name: string }[] = [
  { ch: "❤️", name: "heart" },
  { ch: "🙌", name: "raised hands" },
  { ch: "🔥", name: "fire" },
  { ch: "😂", name: "laughing" },
  { ch: "😍", name: "heart eyes" },
  { ch: "🎉", name: "party" },
];

/** A comment as typed, cleaned: control characters dropped, spaces and line
 * breaks collapsed, trimmed. Null if nothing is left or it's too long. */
export function cleanComment(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  if (!text || [...text].length > COMMENT_MAX) return null;
  return text;
}

/** "Liked by you and 13 others", "14 likes", "1 like", or null for none. */
export function likesLine(count: number, likedByMe: boolean): string | null {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return null;
  if (likedByMe) {
    if (n === 1) return "Liked by you";
    return `Liked by you and ${n - 1 === 1 ? "1 other" : `${(n - 1).toLocaleString("en-GB")} others`}`;
  }
  return n === 1 ? "1 like" : `${n.toLocaleString("en-GB")} likes`;
}

/** The count after a like / unlike, never below zero. */
export function nextLikeCount(count: number, wasLiked: boolean, liked: boolean): number {
  if (wasLiked === liked) return count;
  return Math.max(0, count + (liked ? 1 : -1));
}

/** Compact counts on tiles: 999, 1.2k, 12k. */
export function shortCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(Math.floor(n / 100) / 10).toString()}k`;
  return `${Math.floor(n / 1000)}k`;
}
