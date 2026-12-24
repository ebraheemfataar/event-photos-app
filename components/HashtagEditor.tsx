"use client";

import { useState } from "react";
import { MAX_HASHTAGS, MAX_TAG_LENGTH, normalizeTag, starterHashtags, tagKey } from "@/lib/tags";
import { EVENT_TYPES, type EventTypeId } from "@/lib/eventTypes";
import { CloseIcon, PlusIcon } from "@/components/icons";

/** Edit the album's hashtags (Edit event): the chips guests can tap when
 * uploading. Controlled; the sheet validates and saves the list. */
export default function HashtagEditor({
  value,
  onChange,
  eventType,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  eventType: EventTypeId | "";
}) {
  const [draft, setDraft] = useState("");
  const full = value.length >= MAX_HASHTAGS;
  const typeLabel = EVENT_TYPES.find((t) => t.id === eventType)?.label;
  const cleaned = normalizeTag(draft);
  const duplicate = cleaned ? value.some((t) => tagKey(t) === tagKey(cleaned)) : false;

  function add() {
    if (!cleaned || duplicate || full) return;
    onChange([...value, cleaned]);
    setDraft("");
  }

  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 ? (
        <p className="rounded-[14px] border border-dashed border-line-strong px-3 py-3 text-[13px] text-ink-3">
          No hashtags: guests won&apos;t see any to pick.
        </p>
      ) : (
        <ul className="flex flex-wrap gap-1.5" aria-label="Hashtags">
          {value.map((tag) => (
            <li key={tag} className="flex h-10 items-center gap-1 rounded-full border border-line-strong bg-surface pl-3.5 pr-1 text-sm font-semibold">
              #{tag}
              <button
                type="button"
                onClick={() => onChange(value.filter((t) => t !== tag))}
                aria-label={`Remove #${tag}`}
                className="flex h-8 w-8 items-center justify-center rounded-full text-ink-3 hover:bg-surface-3 hover:text-danger"
              >
                <CloseIcon size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <label className="flex h-11 min-w-0 flex-1 items-center rounded-[12px] border border-line-strong bg-surface-2 px-3 focus-within:border-ink">
          <span className="text-[15px] text-ink-3">#</span>
          <input
            aria-label="New hashtag"
            className="h-full min-w-0 flex-1 bg-transparent pl-0.5 text-[15px] text-ink outline-none placeholder:text-ink-3 focus-visible:[box-shadow:none]"
            placeholder={full ? `Up to ${MAX_HASHTAGS} hashtags` : "Add one, e.g. TeamBride"}
            value={draft}
            maxLength={MAX_TAG_LENGTH + 4}
            disabled={full}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
        </label>
        <button
          type="button"
          onClick={add}
          disabled={full || !cleaned || duplicate}
          aria-label="Add hashtag"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-btn text-btn-ink disabled:opacity-40"
        >
          <PlusIcon size={18} />
        </button>
      </div>
      {duplicate && <p className="text-xs text-ink-3">#{cleaned} is already in the list.</p>}

      <button
        type="button"
        onClick={() => onChange(starterHashtags(eventType || null))}
        className="self-start text-[13px] font-semibold text-ink-2 underline hover:text-ink"
      >
        Reset to the {typeLabel ? `${typeLabel.toLowerCase()} ` : ""}starter hashtags
      </button>
    </div>
  );
}
