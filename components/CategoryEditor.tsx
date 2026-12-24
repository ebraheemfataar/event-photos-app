"use client";

import { useState } from "react";
import { LIBRARY, MAX_CATEGORIES, MAX_CATEGORY_LABEL, newCategoryId, starterCategories, type Category } from "@/lib/categories";
import { EVENT_TYPES, type EventTypeId } from "@/lib/eventTypes";
import { promptSwatch } from "@/lib/display";
import { CloseIcon, PlusIcon } from "@/components/icons";

const INPUT =
  "h-11 min-w-0 rounded-[12px] border border-line-strong bg-surface-2 px-3 text-[15px] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-ink";

/** Edit the album's photo categories (Edit event). Controlled: the sheet
 * validates and saves the list with the other details. */
export default function CategoryEditor({
  value,
  onChange,
  eventType,
}: {
  value: Category[];
  onChange: (next: Category[]) => void;
  /** For the "starter set" reset; the event type picked in the same sheet. */
  eventType: EventTypeId | "";
}) {
  const [emoji, setEmoji] = useState("");
  const [label, setLabel] = useState("");
  const full = value.length >= MAX_CATEGORIES;
  const suggestions = LIBRARY.filter((c) => !value.some((v) => v.id === c.id));
  const typeLabel = EVENT_TYPES.find((t) => t.id === eventType)?.label;

  function update(id: string, patch: Partial<Category>) {
    onChange(value.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function addOwn() {
    const name = label.trim();
    if (!name || full) return;
    onChange([...value, { id: newCategoryId(), emoji: emoji.trim() || "📸", label: name.slice(0, MAX_CATEGORY_LABEL) }]);
    setEmoji("");
    setLabel("");
  }

  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 ? (
        <p className="rounded-[14px] border border-dashed border-line-strong px-3 py-3 text-[13px] text-ink-3">
          No categories: guests won&apos;t be asked to pick one.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Categories">
          {value.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <input
                aria-label={`Emoji for ${c.label}`}
                className={`${INPUT} w-14 text-center text-lg`}
                style={{ background: `color-mix(in srgb, ${promptSwatch(c.id).bg} 22%, var(--surface-2))` }}
                value={c.emoji}
                maxLength={16}
                onChange={(e) => update(c.id, { emoji: e.target.value })}
              />
              <input
                aria-label="Category name"
                className={`${INPUT} flex-1`}
                value={c.label}
                maxLength={MAX_CATEGORY_LABEL}
                onChange={(e) => update(c.id, { label: e.target.value })}
              />
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.id !== c.id))}
                aria-label={`Remove ${c.label}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface-3 hover:text-danger"
              >
                <CloseIcon size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <input
          aria-label="Emoji for a new category"
          className={`${INPUT} w-14 text-center text-lg`}
          placeholder="📸"
          value={emoji}
          maxLength={16}
          disabled={full}
          onChange={(e) => setEmoji(e.target.value)}
        />
        <input
          aria-label="New category name"
          className={`${INPUT} flex-1`}
          placeholder={full ? `Up to ${MAX_CATEGORIES} categories` : "Add your own, e.g. Our stand"}
          value={label}
          maxLength={MAX_CATEGORY_LABEL}
          disabled={full}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addOwn();
            }
          }}
        />
        <button
          type="button"
          onClick={addOwn}
          disabled={full || !label.trim()}
          aria-label="Add category"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-btn text-btn-ink disabled:opacity-40"
        >
          <PlusIcon size={18} />
        </button>
      </div>

      {suggestions.length > 0 && !full && (
        <div className="flex flex-col gap-1.5">
          <span className="mono text-[10px] text-ink-3">Suggestions · tap to add</span>
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onChange([...value, c])}
                className="flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface pl-2 pr-3 text-[13px] font-medium hover:bg-surface-3"
              >
                <span aria-hidden="true">{c.emoji}</span>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => onChange(starterCategories(eventType || null))}
        className="self-start text-[13px] font-semibold text-ink-2 underline hover:text-ink"
      >
        Reset to the {typeLabel ? `${typeLabel.toLowerCase()} ` : ""}starter set
      </button>
    </div>
  );
}
