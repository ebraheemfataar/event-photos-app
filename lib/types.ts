import type { ThemeId } from "@/lib/themes";
import type { CardText } from "@/lib/cardText";
import type { EventTypeId } from "@/lib/eventTypes";
import type { Category } from "@/lib/categories";

// host_token is deliberately absent: since 0003_lock_down_host_token.sql anon
// can't select it. It's only ever returned once, by the create_event RPC.
export type Event = {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
  // Event details (0008_event_details.sql)
  theme: ThemeId;
  event_date: string | null; // YYYY-MM-DD
  /** Last day of a multi-day event (0018); null = one day. */
  event_end_date: string | null;
  /** Day names keyed by date, {"2026-12-11": "Welcome drinks"} (0019). */
  day_names: Record<string, string> | null;
  /** Days the host hid from guests (0019). */
  hidden_days: string[];
  /** Photo limit per day (0021), keyed by date; null = no limits. */
  day_limits: Record<string, number> | null;
  note: string | null;
  cover_path: string | null;
  poster_path: string | null;
  links: EventLink[];
  // Plans (0011_plans.sql). host_email is never selected for pages.
  plan: string;
  expires_at: string | null;
  extra_photos: number;
  legacy_uncapped: boolean;
  // 0016: kind of event (null for albums made before) and custom card text.
  event_type: EventTypeId | null;
  card_text: CardText | null;
  // 0017: the host's photo categories (null = default, see lib/categories.ts).
  categories: Category[] | null;
  classic_categories: boolean;
  /** The host's hashtags, without "#" (null = default, see lib/tags.ts). */
  hashtags: string[] | null;
};

/** Narrow the album: one day of a multi-day event (photos.event_day, 0019),
 * and/or one category (photos.prompt_id) or one hashtag. null = everything. */
export type PhotoFilter = { day?: string; category?: string; tag?: string; loved?: boolean } | null;

/** What the album holds as a whole, for the filter rows: categories with
 * photos, the most used hashtags, and the days (South African) with photos. */
export type AlbumFacets = { categories: string[]; tags: string[]; days: Record<string, DayStat> };

/** Photos and distinct guest names on one day. */
export type DayStat = { photos: number; guests: number };

export type EventLink = { label: string; url: string };

/** A comment as the page gets it (0022): never the guest hash. `mine` = posted
 * from this browser, so it can be deleted here. */
export type PhotoComment = {
  id: string;
  name: string | null;
  body: string;
  created_at: string;
  by_host: boolean;
  mine: boolean;
};

export type Photo = {
  id: string;
  event_id: string;
  storage_path: string;
  guest_name: string | null;
  content_type: string | null;
  /** The photo's category id (lib/categories.ts); the column predates categories. */
  prompt_id: string | null;
  /** Hashtags picked from the album's list, without "#" (0017). */
  tags: string[];
  /** Small grid copy (0014); null for older uploads and GIFs. */
  thumb_path: string | null;
  created_at: string;
  /** The event day it belongs to (YYYY-MM-DD, SA time unless the host moved it; 0019). */
  event_day: string;
  /** Likes and comments (0022), kept on the row by triggers. */
  like_count: number;
  comment_count: number;
  /** Shared from the host page (the host isn't counted as a guest). */
  by_host?: boolean;
  /** Browser only: bumped each time a live like / comment change for this
   * photo is confirmed, so an open comments sheet reloads even when the
   * count ends up the same (one added, one removed). */
  live_rev?: number;
  /** Set only for viewers allowed to see a photo on a hidden day: its
   * private address key (lib/privatePhoto.ts). */
  private_key?: string;
};
