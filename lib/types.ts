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

/** Narrow the album by one category (photos.prompt_id) or one hashtag. */
export type PhotoFilter = { category: string } | { tag: string } | null;

export type EventLink = { label: string; url: string };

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
};
