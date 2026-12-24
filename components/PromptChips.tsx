"use client";

import type { Category } from "@/lib/categories";
import { promptSwatch } from "@/lib/display";

/** The album's categories as chips; one (or none) can be picked. */
export default function PromptChips({
  categories,
  selectedId,
  onSelect,
}: {
  categories: Category[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  if (categories.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 text-left">
      <span className="mono text-[10px] text-ink-3">Category · optional</span>
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {categories.map((category) => {
          const isSelected = category.id === selectedId;
          const swatch = promptSwatch(category.id);
          return (
            <button
              key={category.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(isSelected ? null : category.id)}
              className={`flex min-h-11 shrink-0 items-center gap-[7px] whitespace-nowrap rounded-full border py-1.5 pl-[5px] pr-3.5 text-sm font-medium transition-[background-color,transform] active:scale-[0.94] ${
                isSelected
                  ? "border-btn bg-btn text-btn-ink"
                  : "border-line-strong bg-surface text-ink hover:bg-surface-3"
              }`}
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-full text-base"
                style={{ background: `var(--prompt-bg, ${swatch.bg})` }}
              >
                {category.emoji}
              </span>
              {category.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
