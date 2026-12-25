"use client";

// Multi-day events (redesign, 0019): the day rail, day headers, sections,
// itinerary and day pickers. Days come from buildDays() (lib/eventDays.ts);
// counts from the album facets (whole album, server-side).

import { useEffect, useRef, type ReactNode } from "react";
import Image from "next/image";
import type { DayInfo } from "@/lib/eventDays";
import { dayNearlyFull, formatDayChip, formatDayHeading, formatShortDate } from "@/lib/eventDays";
import type { DayStat, Photo } from "@/lib/types";
import { thumbSrc } from "@/lib/photoSrc";
import { CalendarIcon, CheckIcon, CloseIcon, EyeIcon, EyeOffIcon, GridIcon, LockIcon } from "@/components/icons";

const n = (v: number) => v.toLocaleString("en-GB");
const photosLabel = (v: number) => `${n(v)} photo${v === 1 ? "" : "s"}`;
const guestsLabel = (v: number) => `${n(v)} guest${v === 1 ? "" : "s"}`;
const weekday = (day: string) => formatDayChip(day).slice(0, 3);
const dateNum = (day: string) => Number(day.slice(8, 10));

/** "DAY 2 · SATURDAY 12 DECEMBER" */
export function dayEyebrow(info: Pick<DayInfo, "index" | "day">): string {
  return `Day ${info.index} · ${formatDayHeading(info.day)}`;
}

// ---------------------------------------------------------------------------
// Day rail: "All days" + one card per day. Same control from 2 to 14 days:
// 2 days share the width, 3–7 scroll (today centred), 8–14 use compact date
// cards and a "Jump to a day" sheet (long press, or the calendar button).

export function DayRail({
  days,
  stats,
  total,
  active,
  onSelect,
  onJump,
}: {
  days: DayInfo[];
  stats: Record<string, DayStat>;
  total: number;
  active: string | null;
  onSelect: (day: string | null) => void;
  onJump: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const compact = days.length > 7;
  const shareWidth = days.length <= 2;

  // Bring the selected (or today's) card into view.
  const focusDay = active ?? days.find((d) => d.status === "today")?.day ?? null;
  useEffect(() => {
    if (!focusDay || shareWidth) return;
    const el = scroller.current?.querySelector<HTMLElement>(`[data-day="${focusDay}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [focusDay, shareWidth]);

  // Long press anywhere on a compact rail opens the jump sheet.
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  const pressProps = compact
    ? {
        onPointerDown: () => {
          longPressed.current = false;
          press.current = setTimeout(() => {
            longPressed.current = true;
            onJump();
          }, 500);
        },
        onPointerUp: () => press.current && clearTimeout(press.current),
        onPointerLeave: () => press.current && clearTimeout(press.current),
        onClickCapture: (e: React.MouseEvent) => {
          if (longPressed.current) {
            e.stopPropagation();
            e.preventDefault();
            longPressed.current = false;
          }
        },
      }
    : {};

  return (
    <nav aria-label="Days" className="relative">
      <div
        ref={scroller}
        {...pressProps}
        className={
          shareWidth
            ? "grid grid-cols-3 gap-2 px-3.5"
            : "no-scrollbar flex snap-x gap-2 overflow-x-auto scroll-px-3.5 px-3.5"
        }
      >
        <RailCard
          selected={active === null}
          onClick={() => onSelect(null)}
          className={compact ? "w-[104px]" : shareWidth ? "" : "w-[118px]"}
          label="All days"
        >
          <GridIcon size={14} />
          <span className="mt-1.5 block text-[15px] font-bold leading-tight">All days</span>
          <span className="block text-[12px] opacity-70">{total >= 1000 ? `${(total / 1000).toFixed(1)}k` : n(total)}</span>
        </RailCard>
        {days.map((d) =>
          compact ? (
            <CompactDayCard key={d.day} info={d} selected={active === d.day} onClick={() => onSelect(d.day)} />
          ) : (
            <DayCard
              key={d.day}
              info={d}
              count={stats[d.day]?.photos ?? 0}
              selected={active === d.day}
              onClick={() => onSelect(d.day)}
              wide={!shareWidth}
            />
          )
        )}
        {compact && (
          <button
            type="button"
            onClick={onJump}
            aria-label="Jump to a day"
            className="flex w-[52px] shrink-0 items-center justify-center rounded-[18px] border border-line bg-surface text-ink-2"
          >
            <CalendarIcon size={18} />
          </button>
        )}
      </div>
    </nav>
  );
}

function RailCard({
  selected,
  onClick,
  className = "",
  label,
  children,
  today = false,
  future = false,
  dataDay,
}: {
  selected: boolean;
  onClick: () => void;
  className?: string;
  label: string;
  children: ReactNode;
  today?: boolean;
  future?: boolean;
  dataDay?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      data-day={dataDay}
      onClick={onClick}
      className={`relative min-h-[76px] shrink-0 snap-start rounded-[18px] px-3 py-2.5 text-left transition-transform active:scale-[0.97] ${className} ${
        selected ? "bg-btn text-btn-ink" : future ? "border border-dashed border-line-strong bg-transparent text-ink-3" : "border border-line bg-surface text-ink"
      } ${today ? "outline outline-2 outline-offset-[-2px] outline-accent" : ""}`}
    >
      {children}
    </button>
  );
}

function TodayPill({ selected }: { selected: boolean }) {
  return (
    <span
      className={`mono inline-flex h-[18px] items-center gap-1 rounded-full px-1.5 text-[9px] font-semibold ${
        selected ? "bg-white/15 text-btn-ink" : "bg-accent/15 text-accent"
      }`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
      Today
    </span>
  );
}

function DayCard({
  info,
  count,
  selected,
  onClick,
  wide,
}: {
  info: DayInfo;
  count: number;
  selected: boolean;
  onClick: () => void;
  wide: boolean;
}) {
  const future = info.status === "future";
  // Host with a day limit (0021): "24/166", amber from 80%.
  const used = info.limit !== null ? `${n(count)}/${n(info.limit)}` : n(count);
  const near = dayNearlyFull(count, info.limit);
  const sub = future && info.relative && count === 0 ? `${formatDayChip(info.day)} · ${info.relative}` : `${formatDayChip(info.day)} · ${used}`;
  return (
    <RailCard
      selected={selected}
      onClick={onClick}
      today={info.status === "today"}
      future={future && !selected}
      dataDay={info.day}
      label={`Day ${info.index}, ${info.label}, ${formatDayHeading(info.day)}${info.status === "today" ? ", today" : ""}${info.hidden ? ", hidden from guests" : ""}`}
      className={wide ? "w-[148px]" : "min-w-0"}
    >
      <span className="flex items-center justify-between gap-1">
        <span className={`mono text-[10px] ${selected ? "opacity-70" : "text-ink-3"}`}>Day {info.index}</span>
        {info.hidden ? (
          <span className={`mono flex items-center gap-1 text-[9px] ${selected ? "opacity-80" : "text-warn-ink"}`}>
            <EyeOffIcon size={11} /> Hidden
          </span>
        ) : info.status === "today" ? (
          <TodayPill selected={selected} />
        ) : null}
      </span>
      <span className="mt-1 block truncate text-[15px] font-bold leading-tight">{info.label}</span>
      <span className={`block truncate text-[12px] ${selected ? "opacity-70" : near ? "font-semibold text-warn-ink" : "text-ink-3"}`}>{sub}</span>
    </RailCard>
  );
}

function CompactDayCard({ info, selected, onClick }: { info: DayInfo; selected: boolean; onClick: () => void }) {
  return (
    <RailCard
      selected={selected}
      onClick={onClick}
      today={info.status === "today"}
      future={info.status === "future" && !selected}
      dataDay={info.day}
      label={`Day ${info.index}, ${info.label}, ${formatDayHeading(info.day)}`}
      className="w-[54px] px-0 text-center"
    >
      <span className={`mono block text-[10px] ${selected ? "opacity-70" : "text-ink-3"}`}>D{info.index}</span>
      <span className="block text-[22px] font-bold leading-tight">{dateNum(info.day)}</span>
      <span className={`block text-[11px] ${selected ? "opacity-70" : "text-ink-3"}`}>{weekday(info.day)}</span>
      {info.hidden && <EyeOffIcon size={11} className="absolute right-1.5 top-1.5 text-warn-ink" />}
    </RailCard>
  );
}

/** "Jump to a day" — a small calendar of the event's days (8–14 days). */
export function JumpToDay({ days, active, onPick }: { days: DayInfo[]; active: string | null; onPick: (day: string) => void }) {
  if (days.length === 0) return null;
  const first = days[0].day;
  const lead = new Date(`${first}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const weekdays = Array.from({ length: 7 }, (_, i) => weekday(new Date(Date.UTC(2024, 0, 7 + ((lead + i) % 7))).toISOString().slice(0, 10)));
  const today = days.find((d) => d.status === "today");
  const upcoming = days.filter((d) => d.status === "future");
  return (
    <div>
      <p className="mono text-right text-[11px] text-ink-3">{formatDayHeading(first).split(" ").slice(2).join(" ")} {first.slice(0, 4)}</p>
      <div className="mt-2 grid grid-cols-7 gap-1.5 text-center">
        {weekdays.map((w) => (
          <span key={w} className="mono text-[10px] text-ink-3">
            {w}
          </span>
        ))}
        {days.map((d) => (
          <button
            key={d.day}
            type="button"
            onClick={() => onPick(d.day)}
            aria-label={`Day ${d.index}, ${d.label}, ${formatDayHeading(d.day)}`}
            aria-pressed={active === d.day}
            className={`flex aspect-square flex-col items-center justify-center rounded-[14px] border ${
              active === d.day
                ? "border-btn bg-btn text-btn-ink"
                : d.status === "today"
                  ? "border-2 border-accent bg-surface"
                  : d.status === "future"
                    ? "border-dashed border-line-strong text-ink-3"
                    : "border-line bg-surface"
            }`}
          >
            <span className="text-[17px] font-bold leading-none">{dateNum(d.day)}</span>
            <span className="mono mt-1 text-[9px] opacity-70">D{d.index}</span>
          </button>
        ))}
      </div>
      {(today || upcoming.length > 0) && (
        <p className="mt-3 text-[13px] text-ink-2">
          {today ? `Day ${today.index} is today. ` : ""}
          {upcoming.length > 1
            ? `Days ${upcoming[0].index} to ${upcoming[upcoming.length - 1].index} are coming up.`
            : upcoming.length === 1
              ? `Day ${upcoming[0].index} is coming up.`
              : ""}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header above a single day's photos.

export function DayHeader({
  info,
  stat,
  isHost,
  onAll,
}: {
  info: DayInfo;
  stat: DayStat | undefined;
  isHost: boolean;
  onAll: () => void;
}) {
  const photos = stat?.photos ?? 0;
  const guests = stat?.guests ?? 0;
  const today = info.status === "today";
  const future = info.status === "future";
  let line = `${photosLabel(photos)} · ${guestsLabel(guests)}`;
  if (today) line = `${photosLabel(photos)} so far · ${guestsLabel(guests)}`;
  if (future && photos === 0) line = info.relative === "tomorrow" ? "Starts tomorrow" : `Starts ${info.relative ?? "soon"}`;
  if (isHost && info.limit !== null) {
    line = line.replace(photosLabel(photos), `${n(photos)} of ${n(info.limit)} photos`);
    if (photos >= info.limit) line += " · full: guests can't add more this day";
  }
  if (info.hidden && isHost) line += " · only you and each uploader can see them";
  return (
    <div className="flex items-start justify-between gap-3 px-3.5 pb-3 pt-4 lg:px-0">
      <div className="min-w-0">
        <p className={`mono flex items-center gap-1.5 text-[11px] ${today ? "text-accent" : "text-ink-3"}`}>
          {today && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />}
          {today ? `Today · ${formatDayHeading(info.day)}` : dayEyebrow(info)}
        </p>
        <h2 className="mt-1 text-[22px] font-bold leading-tight tracking-[-0.02em]">{info.label}</h2>
        <p className="mt-0.5 text-[13px] leading-snug text-ink-2">{line}</p>
      </div>
      <button
        type="button"
        onClick={onAll}
        className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[14px] font-semibold transition-colors hover:bg-surface-3"
      >
        <CloseIcon size={14} />
        All days
      </button>
    </div>
  );
}

/** Host: the selected day is hidden from guests. */
export function HiddenDayBanner({ info, busy, onShow }: { info: DayInfo; busy: boolean; onShow: () => void }) {
  return (
    <div className="mx-3.5 mt-3 lg:mx-0">
      <div className="rounded-[20px] bg-warn-bg p-4 text-warn-ink">
        <p className="flex items-center gap-2 text-[15px] font-bold">
          <EyeOffIcon size={18} /> Hidden from guests
        </p>
        <p className="mt-1 text-[13px] leading-snug">
          Guests can&apos;t see {weekdayLong(info.day)} in the album, feed or itinerary. Anyone who added photos that day still sees their own.
        </p>
      </div>
      <button
        type="button"
        onClick={onShow}
        disabled={busy}
        className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-btn text-[15px] font-semibold text-btn-ink transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        <EyeIcon size={17} /> Show to guests
      </button>
    </div>
  );
}

const weekdayLong = (day: string) => formatDayHeading(day).split(" ")[0];

/** A day that hasn't started yet (or has no photos so far). */
export function DayEmpty({
  info,
  today,
  canUpload,
  onToday,
  onAdd,
}: {
  info: DayInfo;
  today: DayInfo | null;
  canUpload: boolean;
  onToday: () => void;
  onAdd: () => void;
}) {
  const future = info.status === "future";
  return (
    <div className="flex flex-col items-center px-8 pb-10 pt-6 text-center">
      <div aria-hidden="true" className="relative h-[110px] w-[150px]">
        <span className="absolute left-1/2 top-2 h-[96px] w-[84px] -translate-x-[78%] -rotate-[8deg] rounded-[16px] border border-dashed border-line-strong" />
        <span className="absolute left-1/2 top-2 h-[96px] w-[84px] -translate-x-[22%] rotate-[8deg] rounded-[16px] border border-dashed border-line-strong" />
        <span className="absolute left-1/2 top-0 flex h-[100px] w-[84px] -translate-x-1/2 flex-col items-center justify-center rounded-[16px] border border-line bg-surface shadow-1">
          <span className="mono text-[11px] text-accent">{weekday(info.day)}</span>
          <span className="text-[34px] font-bold leading-none tracking-[-0.03em]">{dateNum(info.day)}</span>
        </span>
      </div>
      <h3 className="mt-5 text-[21px] font-bold tracking-[-0.02em]">
        {future ? `${info.label} is ${info.relative ?? "coming up"}` : `No photos from ${info.label} yet`}
      </h3>
      <p className="mt-1.5 max-w-[290px] text-[15px] leading-snug text-ink-2">
        {future
          ? `Photos people add on ${formatDayHeading(info.day)} will appear here, from midnight.`
          : "Photos added that day show up here."}
      </p>
      {future && today ? (
        <>
          <button
            type="button"
            onClick={onToday}
            className="mt-5 flex h-12 items-center gap-2 rounded-full bg-btn px-6 text-[15px] font-semibold text-btn-ink"
          >
            ‹ Back to today
          </button>
          {canUpload && <p className="mt-3 text-[13px] text-ink-3">Adding a photo now puts it in today, Day {today.index}.</p>}
        </>
      ) : !future && canUpload ? (
        <button type="button" onClick={onAdd} className="mt-5 flex h-12 items-center rounded-full bg-btn px-6 text-[15px] font-semibold text-btn-ink">
          Add photos
        </button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Section heading in the "All days" grid.

export function GridDayHeading({ info, day, stat }: { info: DayInfo | null; day: string; stat: DayStat | undefined }) {
  const photos = stat?.photos;
  return (
    <div data-day-section={day} className="flex scroll-mt-28 items-end justify-between gap-3 px-3.5 pb-2.5 pt-4 lg:mt-6 lg:border-t lg:border-line lg:px-0 lg:pb-3 lg:pt-6 first:lg:mt-0 first:lg:border-t-0">
      <div className="min-w-0">
        {/* Phone: one line. Desktop: eyebrow + big name. */}
        <p className="truncate text-[15px] font-bold lg:hidden">
          {info ? `Day ${info.index} · ${info.label}` : formatDayHeading(day)}{" "}
          {info && <span className="font-normal text-ink-3">{formatShortDate(day)}</span>}
        </p>
        <p className="mono hidden text-[11px] text-ink-3 lg:block">{info ? dayEyebrow(info) : formatDayHeading(day)}</p>
        <h2 className="hidden text-[22px] font-semibold tracking-[-0.02em] lg:block">{info?.label ?? formatDayHeading(day)}</h2>
      </div>
      {photos != null && (
        <p className="shrink-0 text-ink-3">
          <span className="mono text-[11px] lg:hidden">{photosLabel(photos)}</span>
          <span className="hidden text-[14px] lg:inline">
            {photosLabel(photos)} · {guestsLabel(stat?.guests ?? 0)}
          </span>
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Feed: a card where a new day starts, and a sticky bar for jumping.

export function FeedDayDivider({ info, day, stat, photos }: { info: DayInfo | null; day: string; stat: DayStat | undefined; photos: Photo[] }) {
  const thumbs = photos.slice(0, 4);
  return (
    <div data-day-section={day} className="mx-3.5 my-2 flex scroll-mt-24 items-center gap-3 rounded-[22px] border border-line bg-surface p-4 lg:mx-0">
      <div className="min-w-0 flex-1">
        <p className="mono text-[11px] text-ink-3">{info ? dayEyebrow(info) : formatDayHeading(day)}</p>
        <h3 className="mt-1 truncate text-[24px] font-bold leading-tight tracking-[-0.02em]">{info?.label ?? formatDayHeading(day)}</h3>
        {stat && (
          <p className="mt-0.5 text-[13px] text-ink-2">
            {photosLabel(stat.photos)} · {guestsLabel(stat.guests)}
          </p>
        )}
      </div>
      {thumbs.length > 0 && (
        <div aria-hidden="true" className="grid h-[68px] w-[68px] shrink-0 grid-cols-2 gap-1">
          {thumbs.map((p) => {
            const t = thumbSrc(p);
            return (
              <span key={p.id} className="relative overflow-hidden rounded-[8px] bg-surface-3">
                <Image src={t.src} alt="" fill sizes="34px" unoptimized={t.isThumb} className="object-cover" />
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function FeedDayBar({ days, current, onJump }: { days: DayInfo[]; current: DayInfo | null; onJump: (day: string) => void }) {
  if (!current) return null;
  return (
    <div className="glass sticky top-0 z-20 flex h-[52px] items-center gap-2 border-b border-line bg-glass px-3.5 lg:top-0 lg:rounded-b-2xl">
      <p className="min-w-0 flex-1 truncate text-[15px]">
        <span className="mono mr-1.5 text-[11px] text-ink-3">Day {current.index}</span>
        <span className="font-bold">{current.label}</span>
        <span className="text-ink-3"> · {formatDayChip(current.day)}</span>
      </p>
      {days.length <= 7 && (
        <div className="flex shrink-0 gap-1.5">
          {days.map((d) => (
            <button
              key={d.day}
              type="button"
              onClick={() => onJump(d.day)}
              aria-label={`Jump to day ${d.index}, ${d.label}`}
              aria-current={current.day === d.day ? "true" : undefined}
              className={`flex h-9 w-9 items-center justify-center rounded-full text-[13px] font-semibold ${
                current.day === d.day ? "bg-btn text-btn-ink" : "border border-line-strong text-ink-2"
              }`}
            >
              {d.index}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Event info: the day-by-day itinerary.

export function Itinerary({
  days,
  stats,
  onPick,
}: {
  days: DayInfo[];
  stats: Record<string, DayStat>;
  onPick?: (day: string) => void;
}) {
  return (
    <section aria-label="Itinerary" className="mt-6">
      <h3 className="mono text-[11px] text-ink-3">Itinerary</h3>
      <ol className="relative mt-3">
        <span aria-hidden="true" className="absolute bottom-4 left-[7px] top-4 w-px bg-line-strong" />
        {days.map((d) => {
          const count = stats[d.day]?.photos ?? 0;
          const status =
            d.status === "today"
              ? `Today · ${photosLabel(count)} so far`
              : d.status === "future"
                ? d.relative
                  ? d.relative.charAt(0).toUpperCase() + d.relative.slice(1)
                  : ""
                : photosLabel(count);
          return (
            <li key={d.day}>
              <button
                type="button"
                onClick={() => onPick?.(d.day)}
                className="group relative flex w-full items-center gap-4 rounded-xl py-2.5 pl-0 pr-1 text-left"
              >
                <span
                  aria-hidden="true"
                  className={`relative z-[1] h-[15px] w-[15px] shrink-0 rounded-full ${
                    d.status === "today"
                      ? "bg-accent ring-4 ring-accent/20"
                      : d.status === "future"
                        ? "border-[1.5px] border-dashed border-ink-3 bg-bg"
                        : "bg-ink"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="mono block text-[11px] text-ink-3">
                    Day {d.index} · {formatShortDate(d.day)}
                    {d.hidden && " · hidden"}
                  </span>
                  <span className={`block truncate text-[17px] font-bold ${d.status === "future" ? "text-ink-3" : ""}`}>{d.label}</span>
                  <span className={`block text-[13px] ${d.status === "today" ? "font-semibold text-warn-ink" : "text-ink-3"}`}>{status}</span>
                </span>
                <span aria-hidden="true" className="text-ink-3 group-hover:text-ink">
                  ›
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Pick a day: host adding photos (H3) and moving a photo (H4).

export function DayChoiceList({
  days,
  value,
  onChange,
  current,
}: {
  days: DayInfo[];
  value: string | null;
  onChange: (day: string) => void;
  /** The photo's day now ("Now here"). */
  current?: string;
}) {
  return (
    <div role="radiogroup" className="divide-y divide-line border-y border-line">
      {days.map((d) => {
        const checked = value === d.day;
        return (
          <button
            key={d.day}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(d.day)}
            className="flex min-h-[64px] w-full items-center gap-3.5 py-2.5 text-left"
          >
            <span
              aria-hidden="true"
              className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border-[1.5px] ${
                checked ? "border-btn bg-btn text-btn-ink" : "border-line-strong"
              }`}
            >
              {checked && <CheckIcon size={14} strokeWidth={3} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="mono flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
                Day {d.index} · {formatShortDate(d.day)}
                {d.status === "today" && <TodayPill selected={false} />}
                {current === d.day ? <span className="normal-case">Now here</span> : d.status === "future" && d.relative ? <span className="normal-case">{d.relative.charAt(0).toUpperCase() + d.relative.slice(1)}</span> : null}
              </span>
              <span className="block truncate text-[16px] font-semibold">{d.label}</span>
            </span>
            {d.hidden && (
              <span className="flex shrink-0 items-center gap-1 text-[13px] text-warn-ink">
                <EyeOffIcon size={14} /> Hidden
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// A guest's own photos from a hidden day (H2).

export function OwnHiddenPhotos({
  photos,
  when,
  dayName,
  onOpen,
}: {
  photos: Photo[];
  /** "today" or "Friday". */
  when: string;
  /** "Friday" (or "those days"). */
  dayName: string;
  onOpen: (photo: Photo) => void;
}) {
  if (photos.length === 0) return null;
  return (
    <section className="mx-3.5 mt-4 rounded-[22px] border border-line bg-surface p-4 lg:mx-0">
      <h2 className="flex items-center gap-2 text-[15px] font-bold">
        <LockIcon size={15} /> Your photos from {when}
      </h2>
      <p className="mt-1 text-[13px] leading-snug text-ink-2">Only you and the host can see these until the host shares {dayName}.</p>
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
        {photos.map((p) => {
          const t = thumbSrc(p);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpen(p)}
              aria-label="Open your photo"
              className="relative aspect-[4/5] w-[31%] min-w-[96px] shrink-0 overflow-hidden rounded-[14px] bg-surface-3"
            >
              <Image src={t.src} alt="" fill sizes="120px" unoptimized={t.isThumb} className="object-cover" />
              <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-white">
                <LockIcon size={12} />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Day line under the album name: "3 days · Fri 11 – Sun 13 Dec · Itinerary ›". */
export function DaysLine({
  days,
  totalDays,
  rangeLabel,
  onItinerary,
  long = false,
}: {
  days: DayInfo[];
  /** All the event's days (guests' `days` leave hidden ones out). */
  totalDays: number;
  rangeLabel: string;
  onItinerary: () => void;
  long?: boolean;
}) {
  const today = days.find((d) => d.status === "today");
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-2 lg:text-[15px]">
      <CalendarIcon size={15} className="shrink-0 lg:hidden" />
      <span>
        {today ? `Day ${today.index} of ${totalDays} · happening now` : `${totalDays} days · ${rangeLabel}`}
      </span>
      <span aria-hidden="true">·</span>
      <button type="button" onClick={onItinerary} className={`-my-2 py-2 font-semibold text-ink ${long ? "underline underline-offset-2" : ""}`}>
        Itinerary{long ? "" : " ›"}
      </button>
    </p>
  );
}
