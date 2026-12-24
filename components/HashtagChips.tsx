"use client";

import { MAX_TAGS } from "@/lib/tags";

/** The album's hashtags as chips; tap to add / remove (up to MAX_TAGS).
 * Used when uploading and when editing a photo. */
export default function HashtagChips({
  hashtags,
  selected,
  onChange,
  disabled = false,
}: {
  hashtags: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  if (hashtags.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 text-left">
      <span className="mono text-[10px] text-ink-3">Hashtags · optional, tap any</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Hashtags">
        {hashtags.map((tag) => {
          const on = selected.includes(tag);
          const full = !on && selected.length >= MAX_TAGS;
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              disabled={disabled || full}
              onClick={() => onChange(on ? selected.filter((x) => x !== tag) : [...selected, tag])}
              className={`flex h-10 items-center rounded-full border px-3.5 text-sm font-semibold transition-[background-color,transform] active:scale-[0.94] disabled:opacity-40 ${
                on ? "border-btn bg-btn text-btn-ink" : "border-line-strong bg-surface text-ink hover:bg-surface-3"
              }`}
            >
              #{tag}
            </button>
          );
        })}
      </div>
    </div>
  );
}
