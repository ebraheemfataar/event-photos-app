"use client";

import { useRef, useState } from "react";
import {
  DAY_NAME_MAX,
  MAX_EVENT_DAYS,
  daySuggestions,
  eventDays,
  formatDayChip,
  formatShortDate,
  isDayId,
  splitEvenly,
} from "@/lib/eventDays";
import { CalendarIcon, EyeIcon, EyeOffIcon } from "@/components/icons";

/** "When is it?" — one day or several (up to 14), with optional day names
 * and, in Edit event, which days guests can see (0018/0019). Shared by the
 * create form and Edit event. Dates are "" when not set. */
export default function EventDatesField({
  start,
  end,
  onStart,
  onEnd,
  names,
  onNames,
  hidden,
  onHidden,
  eventType,
  original,
  limits,
  onLimits,
  photoCap = null,
  dayPhotos,
}: {
  start: string;
  end: string;
  onStart: (value: string) => void;
  onEnd: (value: string) => void;
  /** Day names keyed by date. */
  names: Record<string, string>;
  onNames: (names: Record<string, string>) => void;
  /** Edit event only: days hidden from guests. */
  hidden?: string[];
  onHidden?: (days: string[]) => void;
  /** For name suggestions ("Welcome drinks", "Brunch"…). */
  eventType?: string | null;
  /** Edit event: the album as it was (one day), to explain where its photos go. */
  original?: { start: string | null; end: string | null; photos: number };
  /** Edit event only (0021): photo limit per day as typed ("" = no limit). */
  limits?: Record<string, string>;
  onLimits?: (limits: Record<string, string>) => void;
  /** The album's photo limit (null = none), for "Split evenly" and the total. */
  photoCap?: number | null;
  /** Photos already on each day. */
  dayPhotos?: Record<string, number>;
}) {
  const [multi, setMulti] = useState(Boolean(end));
  const days = multi ? eventDays({ event_date: start || null, event_end_date: end || null }) : [];
  const minEnd = start ? shift(start, 1) : undefined;
  const maxEnd = start ? shift(start, MAX_EVENT_DAYS - 1) : undefined;
  const used = new Set(Object.values(names).map((v) => v.trim().toLowerCase()).filter(Boolean));
  const firstBlank = days.find((d) => !names[d]?.trim());
  const suggestions = daySuggestions(eventType).filter((s) => !used.has(s.toLowerCase())).slice(0, 3);

  const wasOneDay = original && original.start && !original.end;
  const oldDayIndex = wasOneDay ? days.indexOf(original.start!) : -1;

  function setName(day: string, value: string) {
    onNames({ ...names, [day]: value });
  }

  const limitTotal = days.reduce((sum, d) => sum + (Number(limits?.[d]) > 0 ? Number(limits?.[d]) : 0), 0);
  const anyLimit = days.some((d) => (limits?.[d] ?? "").trim() !== "");
  // No plan limit (older albums): the host types the total to split.
  const [splitTotal, setSplitTotal] = useState("");
  const typedTotal = Number(splitTotal);
  const splitCap = photoCap ?? (Number.isInteger(typedTotal) && typedTotal >= days.length ? typedTotal : null);

  function split(cap: number) {
    onLimits?.(Object.fromEntries(Object.entries(splitEvenly(days, cap)).map(([d, n]) => [d, String(n)])));
  }

  function choose(next: boolean) {
    setMulti(next);
    if (!next) onEnd("");
    else if (start && !end) onEnd(shift(start, 2) ?? "");
  }

  return (
    <fieldset className="rounded-[22px] border border-line bg-surface p-4">
      <legend className="float-left w-full text-[16px] font-bold">When is it?</legend>

      <div role="radiogroup" aria-label="How long is the event?" className="clear-both mt-3 grid grid-cols-2 rounded-full bg-surface-3 p-1">
        {[
          { value: false, label: "One day" },
          { value: true, label: "Several days" },
        ].map((o) => (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={multi === o.value}
            onClick={() => choose(o.value)}
            className={`h-11 rounded-full text-[15px] font-semibold transition-colors ${
              multi === o.value ? "bg-surface text-ink shadow-1" : "text-ink-2"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>

      {multi && wasOneDay && oldDayIndex >= 0 && (
        <p className="mt-3 flex gap-2 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] leading-snug text-warn-ink">
          <span aria-hidden="true">ⓘ</span>
          <span>
            Your album was one day, {formatShortDate(original!.start!)}. It&apos;s now Day {oldDayIndex + 1}, and its{" "}
            {original!.photos.toLocaleString("en-GB")} photo{original!.photos === 1 ? "" : "s"} stay on that day.
          </span>
        </p>
      )}

      <div className={`mt-3 ${multi ? "grid grid-cols-2 gap-2.5" : ""}`}>
        <DateInput label={multi ? "First day" : "Date"} optional={!multi} value={start} onChange={onStart} />
        {multi && <DateInput label="Last day" value={end} onChange={onEnd} min={minEnd} max={maxEnd} />}
      </div>

      {multi && days.length > 0 && (
        <>
          <p className="mt-2 text-[13px] text-ink-3">
            {days.length} days. Up to {MAX_EVENT_DAYS}.
          </p>

          <p className="mt-4 text-[15px] font-bold">
            Name your days <span className="font-normal text-ink-3">· optional</span>
          </p>
          <p className="mt-0.5 text-[13px] leading-snug text-ink-2">
            Guests see these on the album. Leave one blank and it shows as Day {(firstBlank ? days.indexOf(firstBlank) : days.length - 1) + 1}.
          </p>

          {onLimits && (
            <div className="mt-3 rounded-[14px] bg-surface-2 px-3 py-2.5 text-[13px] leading-snug">
              <p className="text-ink-2">
                <strong className="text-ink">Max photos per day</strong>{" "}is optional: leave it blank for no limit. When a day is full, guests can&apos;t add
                more that day (you still can).
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {photoCap !== null ? (
                  <button
                    type="button"
                    onClick={() => split(photoCap)}
                    className="h-9 rounded-full border border-line-strong bg-surface px-3 text-[13px] font-semibold hover:bg-surface-3"
                  >
                    Split {photoCap.toLocaleString("en-GB")} evenly
                  </button>
                ) : (
                  <span className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={days.length}
                      step={1}
                      value={splitTotal}
                      onChange={(e) => setSplitTotal(e.target.value)}
                      placeholder="e.g. 300"
                      aria-label="Total photos to split across the days"
                      className="h-9 w-24 rounded-full border border-line-strong bg-surface px-3 text-right text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-ink"
                    />
                    <button
                      type="button"
                      disabled={splitCap === null}
                      onClick={() => splitCap !== null && split(splitCap)}
                      className="h-9 rounded-full border border-line-strong bg-surface px-3 text-[13px] font-semibold hover:bg-surface-3 disabled:opacity-50"
                    >
                      Split evenly
                    </button>
                  </span>
                )}
                {anyLimit && (
                  <button type="button" onClick={() => onLimits({})} className="h-9 px-1 text-[13px] font-semibold text-ink-3 underline underline-offset-2">
                    Clear limits
                  </button>
                )}
                {anyLimit && photoCap !== null && (
                  <span className={limitTotal > photoCap ? "font-semibold text-danger" : "text-ink-3"}>
                    {limitTotal.toLocaleString("en-GB")} of {photoCap.toLocaleString("en-GB")} photos
                  </span>
                )}
              </div>
            </div>
          )}
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {days.map((day, i) => {
              const isHidden = hidden?.includes(day) ?? false;
              return (
                <li key={day} className="py-3">
                  <div className="flex items-center gap-3">
                    <span className="w-[54px] shrink-0">
                      <span className="mono block text-[10px] text-ink-3">Day {i + 1}</span>
                      <span className="block text-[14px] font-bold">{formatDayChip(day)}</span>
                    </span>
                    <input
                      type="text"
                      value={names[day] ?? ""}
                      onChange={(e) => setName(day, e.target.value)}
                      maxLength={DAY_NAME_MAX}
                      placeholder={`Day ${i + 1}`}
                      aria-label={`Name for day ${i + 1}, ${formatShortDate(day)}`}
                      className="h-12 min-w-0 flex-1 rounded-[14px] border border-line-strong bg-surface px-3.5 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-ink"
                    />
                  </div>
                  {day === firstBlank && suggestions.length > 0 && (
                    <div className="ml-[66px] mt-2 flex flex-wrap gap-1.5">
                      {suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setName(day, s)}
                          className="h-9 rounded-full border border-dashed border-line-strong px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-3"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                  {onHidden && (
                    <div className="ml-[66px] mt-2">
                      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                        <span className={`flex items-center gap-2 text-[14px] ${isHidden ? "font-semibold text-warn-ink" : "text-ink-2"}`}>
                          {isHidden ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />} Show to guests
                        </span>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={!isHidden}
                          onChange={(e) => {
                            const rest = (hidden ?? []).filter((d) => d !== day);
                            onHidden(e.target.checked ? rest : [...rest, day]);
                          }}
                          aria-label={`Show day ${i + 1} to guests`}
                          className="switch"
                        />
                      </label>
                      {isHidden && (
                        <p className="text-[12px] leading-snug text-warn-ink">
                          Hidden from guests. They can still add photos on {formatDayChip(day)}; only they and you see them.
                        </p>
                      )}
                    </div>
                  )}
                  {onLimits && (
                    <div className="ml-[66px] mt-1 flex min-h-11 items-center justify-between gap-3">
                      <label htmlFor={`limit-${day}`} className="text-[14px] text-ink-2">
                        Max photos
                        {dayPhotos?.[day] ? <span className="text-ink-3"> · {dayPhotos[day].toLocaleString("en-GB")} so far</span> : null}
                      </label>
                      <input
                        id={`limit-${day}`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        value={limits?.[day] ?? ""}
                        onChange={(e) => onLimits({ ...(limits ?? {}), [day]: e.target.value })}
                        placeholder="No limit"
                        aria-label={`Max photos for day ${i + 1}, ${formatShortDate(day)}`}
                        className="h-11 w-28 rounded-[12px] border border-line-strong bg-surface px-3 text-right text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-ink"
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </fieldset>
  );
}

/** A date field that shows "Fri 11 Dec" over the browser's own picker. */
function DateInput({
  label,
  value,
  onChange,
  min,
  max,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  optional?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label className="flex min-w-0 flex-col gap-[7px]">
      <span className="text-sm font-medium">
        {label} {optional && <span className="text-ink-3">· optional</span>}
      </span>
      <span className="relative flex h-13 items-center justify-between rounded-[14px] border border-line-strong bg-surface px-4 focus-within:border-2 focus-within:border-ink">
        <span className={`truncate text-[15px] ${value ? "text-ink" : "text-ink-3"}`}>{isDayId(value) ? formatShortDate(value) : "Pick a date"}</span>
        <CalendarIcon size={17} className="shrink-0 text-ink-2" />
        <input
          ref={ref}
          type="date"
          value={value}
          min={min}
          max={max}
          onChange={(e) => onChange(e.target.value)}
          onClick={() => {
            try {
              ref.current?.showPicker?.();
            } catch {
              // Older browsers open it themselves.
            }
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
    </label>
  );
}

function shift(day: string, n: number): string | undefined {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return undefined;
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
