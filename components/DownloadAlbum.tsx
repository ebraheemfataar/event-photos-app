"use client";

import { useEffect, useRef, useState } from "react";
import Sheet from "@/components/Sheet";
import { CheckIcon, DownloadIcon } from "@/components/icons";
import { getDownloadPlan } from "@/lib/downloadActions";
import type { DownloadPart } from "@/lib/albumDownload";

// Host only: "Download all photos" as a ZIP (app/host/[id]/download). Big
// albums come in parts of ZIP_PART_SIZE photos, oldest first.
//
// A page can't show real progress for a file the browser saves itself
// (reading it in the page would hold 100s of MB in memory), so: the sheet
// shows each part's size, "Preparing…" until the server starts sending
// (it sets a short-lived cookie we poll for), then "Download started"; the
// browser shows real progress and time left because the route sends the
// exact size. Started parts are remembered on this device.

const photosLabel = (n: number) => (n === 1 ? "1 photo" : `${n.toLocaleString("en-GB")} photos`);

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

type PartState = "idle" | "preparing" | "started" | "failed";

const storeKey = (eventId: string) => `snap-downloads:${eventId}`;

function loadStarted(eventId: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(storeKey(eventId)) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/** A random id for one download click (only ever called from a click). */
function newDownloadId() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

const now = () => Date.now();

function hasCookie(name: string) {
  return document.cookie.split("; ").some((c) => c.startsWith(`${name}=`));
}

function formatWhen(ms: number) {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}`;
}

/** The row on the host page that opens the sheet. */
export function DownloadCard({ photoTotal, onOpen }: { photoTotal: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-[22px] border border-line bg-surface p-3.5 text-left transition-colors hover:bg-surface-2 lg:p-4"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-3">
        <DownloadIcon size={19} />
      </span>
      <span className="min-w-0 flex-1 text-sm leading-snug">
        <strong className="block font-semibold">Download all photos</strong>
        <span className="text-ink-2">{photosLabel(photoTotal)}, full size, as a ZIP</span>
      </span>
    </button>
  );
}

function Spinner() {
  return <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" />;
}

export default function DownloadAlbumSheet({
  open,
  onClose,
  eventId,
  hostToken,
  multiDay,
  hasHiddenDays,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
  hostToken: string;
  multiDay: boolean;
  hasHiddenDays: boolean;
}) {
  const [parts, setParts] = useState<DownloadPart[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [states, setStates] = useState<Record<number, PartState>>({});
  const [started, setStarted] = useState<Record<string, number>>({});
  const timers = useRef(new Set<ReturnType<typeof setInterval>>());

  // Fetch the parts and sizes each time the sheet opens (the album may have grown).
  useEffect(() => {
    if (!open) return;
    let live = true;
    const t = setTimeout(() => {
      setStarted(loadStarted(eventId));
      getDownloadPlan(eventId, hostToken).then(
        (r) => {
          if (!live) return;
          if (r.ok) {
            setParts(r.parts);
            setLoadError(null);
          } else setLoadError(r.error);
        },
        () => live && setLoadError("Couldn't load the download. Check your connection and try again.")
      );
    }, 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, eventId, hostToken]);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearInterval);
  }, []);

  function start(part: DownloadPart) {
    const id = newDownloadId();
    const cookie = `snap-dl-${id}`;
    setStates((s) => ({ ...s, [part.part]: "preparing" }));

    const a = document.createElement("a");
    a.href = `/host/${eventId}/download?t=${encodeURIComponent(hostToken)}&part=${part.part}&dl=${id}`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();

    const began = now();
    const timer = setInterval(() => {
      if (hasCookie(cookie)) {
        clearInterval(timer);
        timers.current.delete(timer);
        document.cookie = `${cookie}=; Path=/; Max-Age=0`;
        setStates((s) => ({ ...s, [part.part]: "started" }));
        const next = { ...loadStarted(eventId), [part.part]: now() };
        try {
          localStorage.setItem(storeKey(eventId), JSON.stringify(next));
        } catch {}
        setStarted(next);
      } else if (now() - began > 90_000) {
        clearInterval(timer);
        timers.current.delete(timer);
        setStates((s) => ({ ...s, [part.part]: "failed" }));
      }
    }, 400);
    timers.current.add(timer);
  }

  const anyStarted = Object.values(states).includes("started");
  const single = parts?.length === 1;

  return (
    <Sheet open={open} onClose={onClose} title="Download all photos">
      <div className="flex flex-col gap-4 pb-1">
        <p className="text-[15px] leading-relaxed text-ink-2">
          Every photo at full size, the way guests shared it{multiDay ? ", in a folder per day" : ""}.
          {hasHiddenDays ? " Includes days hidden from guests." : ""} Files are named by time and guest.
        </p>

        {loadError ? (
          <p role="alert" className="rounded-[14px] bg-danger-bg px-3 py-2.5 text-[13px] text-danger">
            {loadError}
          </p>
        ) : !parts ? (
          <div className="flex h-14 items-center justify-center gap-2.5 rounded-full bg-surface-2 text-ink-2" aria-live="polite">
            <Spinner /> Working out the size…
          </div>
        ) : parts.length === 0 ? (
          <p className="rounded-[18px] bg-surface-2 p-4 text-center text-ink-2">No photos yet.</p>
        ) : (
          <>
            {!single && (
              <p className="text-sm text-ink-2">
                Big albums come in {parts.length} parts, oldest photos first. Download them one at a time.
              </p>
            )}
            <ul className="flex flex-col gap-2">
              {parts.map((p) => {
                const state = states[p.part] ?? "idle";
                const when = started[String(p.part)];
                const size = p.bytes !== null ? ` · ${formatBytes(p.bytes)}` : "";
                const title = single ? photosLabel(p.photos) : `Part ${p.part}`;
                const detail = single
                  ? size.replace(" · ", "")
                  : `photos ${(p.from + 1).toLocaleString("en-GB")}–${p.to.toLocaleString("en-GB")}${size}`;
                return (
                  <li key={p.part} className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-3 pl-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{title}</p>
                      <p className="text-[13px] text-ink-3" aria-live="polite">
                        {state === "preparing"
                          ? "Preparing your ZIP…"
                          : state === "started"
                            ? "Download started"
                            : state === "failed"
                              ? "Didn't start. Try again."
                              : when
                                ? `${detail} · downloaded ${formatWhen(when)}`
                                : detail}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => start(p)}
                      disabled={state === "preparing"}
                      aria-label={`${state === "started" || when ? "Download again" : "Download"} ${single ? "all photos" : `part ${p.part} of ${parts.length}`}`}
                      className={`flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-opacity ${
                        state === "started"
                          ? "bg-surface-3 text-ink"
                          : when
                            ? "border border-line-strong text-ink hover:bg-surface-2"
                            : "bg-btn text-btn-ink hover:opacity-90"
                      } ${state === "preparing" ? "cursor-progress opacity-70" : ""}`}
                    >
                      {state === "preparing" ? (
                        <>
                          <Spinner /> Preparing
                        </>
                      ) : state === "started" ? (
                        <>
                          <CheckIcon size={16} /> Started
                        </>
                      ) : (
                        <>
                          <DownloadIcon size={16} /> {when ? "Again" : "Download"}
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {anyStarted ? (
          <div role="status" className="rounded-[18px] bg-surface-2 p-4 text-[13px] leading-relaxed text-ink-2">
            <p className="font-semibold text-ink">Your browser shows the progress.</p>
            <p className="mt-1">
              Computer: the downloads bar or list. iPhone: the ⬇ in Safari&apos;s address bar. Android: the notification.
            </p>
          </div>
        ) : (
          <p className="text-[13px] leading-relaxed text-ink-3">
            Big downloads take a while: Wi-Fi is best. On a phone, the ZIP lands in your Downloads or Files app.
          </p>
        )}
      </div>
    </Sheet>
  );
}
