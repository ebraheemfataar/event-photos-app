"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import Sheet from "@/components/Sheet";
import Spinner from "@/components/Spinner";
import { ChevronLeftIcon, LockIcon, TrashIcon } from "@/components/icons";
import { guestPhotos, listGuests, removeGuestPhotos, setGuestBlocked, type GuestRow } from "@/lib/guestActions";
import { thumbSrc } from "@/lib/photoSrc";
import { dayOf, formatShortDate, formatTimeSA } from "@/lib/eventDays";
import type { Photo } from "@/lib/types";

// Host only (0021): tap "Guests" to see who's posted, then a guest's photos,
// "Remove all their photos" and "Block from posting". Guests are grouped by
// phone/browser, not by the name they typed.

const photosLabel = (n: number) => (n === 1 ? "1 photo" : `${n.toLocaleString("en-GB")} photos`);

function when(iso: string | null): string {
  if (!iso) return "";
  const day = dayOf(iso);
  return day ? `${formatShortDate(day)}, ${formatTimeSA(iso)}` : "";
}

function displayName(g: GuestRow): string {
  if (g.kind === "host") return "You (host)";
  return g.names[0] ?? "No name";
}

function Avatar({ guest, size = 44 }: { guest: GuestRow; size?: number }) {
  if (guest.latest) {
    const t = thumbSrc(guest.latest);
    return (
      <span className="relative shrink-0 overflow-hidden rounded-full bg-surface-3" style={{ width: size, height: size }}>
        <Image src={t.src} alt="" fill sizes={`${size}px`} unoptimized={t.isThumb} className="object-cover" />
      </span>
    );
  }
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-surface-3 text-[15px] font-semibold text-ink-2"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {displayName(guest).slice(0, 1).toUpperCase()}
    </span>
  );
}

export default function GuestListSheet({
  open,
  onClose,
  eventId,
  hostToken,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
  hostToken: string;
  onNotify: (message: string) => void;
}) {
  const [guests, setGuests] = useState<GuestRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<GuestRow | null>(null);
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState<"remove" | "block" | null>(null);
  // Which guest is on screen. Replies that arrive after the host went back
  // to the list (or opened someone else) must not reopen the old guest.
  const showing = useRef<string | null>(null);
  function show(g: GuestRow | null) {
    showing.current = g?.key ?? null;
    setSelected(g);
  }

  const load = useCallback(async () => {
    const r = await listGuests(eventId, hostToken);
    if (r.ok) {
      setGuests(r.guests);
      setError(null);
      return r.guests;
    }
    setError(r.error);
    return null;
  }, [eventId, hostToken]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      show(null);
      load();
    }, 0);
    return () => clearTimeout(t);
  }, [open, load]);

  function openGuest(g: GuestRow) {
    show(g);
    setPhotos(null);
    setConfirmRemove(false);
    setError(null);
    guestPhotos(eventId, hostToken, g.key).then((r) => {
      if (showing.current === g.key) setPhotos(r.ok ? r.photos : []);
    });
  }

  async function remove() {
    if (!selected) return;
    const key = selected.key;
    setBusy("remove");
    const r = await removeGuestPhotos(eventId, hostToken, key);
    setBusy(null);
    setConfirmRemove(false);
    if (!r.ok) return setError(r.error);
    onNotify(r.removed === 1 ? "1 photo removed" : `${r.removed} photos removed`);
    if (showing.current === key) setPhotos([]);
    const fresh = await load();
    if (showing.current === key) show(fresh?.find((g) => g.key === key) ?? { ...selected, photos: 0, latest: null });
  }

  async function toggleBlock() {
    if (!selected) return;
    const next = !selected.blocked;
    setBusy("block");
    const r = await setGuestBlocked(eventId, hostToken, selected.key, next);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onNotify(next ? `${displayName(selected)} can't post any more` : `${displayName(selected)} can post again`);
    if (showing.current === selected.key) show({ ...selected, blocked: next });
    load();
  }

  const people = guests?.filter((g) => g.kind !== "host") ?? [];
  const host = guests?.find((g) => g.kind === "host");

  return (
    <Sheet open={open} onClose={onClose} title={selected ? displayName(selected) : "Guests"}>
      {!selected ? (
        <div className="flex flex-col gap-3 pb-1">
          <p className="text-sm leading-relaxed text-ink-2">
            Everyone who&apos;s added photos, grouped by phone: someone who changed their name shows once. Tap a guest to see their photos, remove them,
            or stop them posting.
          </p>
          {error && (
            <p role="alert" className="rounded-[14px] bg-danger-bg px-3 py-2.5 text-[13px] text-danger">
              {error}
            </p>
          )}
          {!guests ? (
            <div className="flex justify-center py-10 text-ink-3">
              <Spinner size={20} />
            </div>
          ) : people.length === 0 ? (
            <p className="rounded-[18px] bg-surface-2 p-4 text-center text-ink-2">No guests have added photos yet.</p>
          ) : (
            <ul className="flex flex-col">
              {people.map((g) => (
                <li key={g.key} className="border-b border-line last:border-b-0">
                  <button
                    type="button"
                    onClick={() => openGuest(g)}
                    aria-label={`${displayName(g)}, ${photosLabel(g.photos)}${g.blocked ? ", blocked" : ""}`}
                    className="flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-surface-2"
                  >
                    <Avatar guest={g} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-semibold">{displayName(g)}</span>
                        {g.blocked && (
                          <span className="mono inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-danger-bg px-2 text-[9px] text-danger">
                            <LockIcon size={10} /> Blocked
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[13px] text-ink-3">
                        {photosLabel(g.photos)}
                        {g.lastAt ? ` · last ${when(g.lastAt)}` : ""}
                        {g.names.length > 1 ? ` · also “${g.names.slice(1).join("”, “")}”` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {host && (
            <p className="flex items-center gap-3 border-t border-line pt-3 text-[13px] text-ink-3">
              <Avatar guest={host} size={32} />
              You (host) · {photosLabel(host.photos)}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-1">
          <button type="button" onClick={() => show(null)} className="-mt-1 flex items-center gap-1 self-start text-sm font-semibold text-ink-2">
            <ChevronLeftIcon size={16} /> All guests
          </button>
          <div className="flex items-center gap-3">
            <Avatar guest={selected} size={56} />
            <div className="min-w-0">
              <p className="text-[13px] text-ink-3">
                {photosLabel(selected.photos)}
                {selected.lastAt ? ` · last ${when(selected.lastAt)}` : ""}
              </p>
              {selected.names.length > 1 && <p className="text-[13px] text-ink-3">Also posted as “{selected.names.slice(1).join("”, “")}”</p>}
              {selected.blocked && (
                <p className="mt-0.5 flex items-center gap-1 text-[13px] font-semibold text-danger">
                  <LockIcon size={12} /> Blocked from posting
                </p>
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-[14px] bg-danger-bg px-3 py-2.5 text-[13px] text-danger">
              {error}
            </p>
          )}

          {photos === null ? (
            <div className="flex justify-center py-6 text-ink-3">
              <Spinner size={20} />
            </div>
          ) : photos.length > 0 ? (
            <ul aria-label="Their photos" className="grid grid-cols-3 gap-1 overflow-hidden rounded-[14px]">
              {photos.map((p) => {
                const t = thumbSrc(p);
                return (
                  <li key={p.id} className="relative aspect-square bg-surface-2">
                    <Image src={t.src} alt="" fill sizes="120px" unoptimized={t.isThumb} className="object-cover" />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-[18px] bg-surface-2 p-4 text-center text-sm text-ink-2">No photos from this guest now.</p>
          )}

          {photos && photos.length > 0 && (
            <div className="rounded-[18px] border border-line p-3.5">
              {!confirmRemove ? (
                <button
                  type="button"
                  onClick={() => setConfirmRemove(true)}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-danger/40 text-sm font-semibold text-danger transition-colors hover:bg-danger-bg"
                >
                  <TrashIcon size={16} /> Remove all {photosLabel(photos.length)}
                </button>
              ) : (
                <div role="alertdialog" aria-label="Remove their photos?">
                  <p className="text-sm">
                    <strong>Remove {photosLabel(photos.length)} for good?</strong>{" "}
                    <span className="text-ink-2">They disappear for everyone straight away and can&apos;t be brought back.</span>
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={remove}
                      disabled={busy !== null}
                      className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-danger text-sm font-semibold text-white disabled:opacity-60"
                    >
                      {busy === "remove" && <Spinner size={14} />} Yes, remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(false)}
                      className="h-11 flex-1 rounded-full border border-line-strong text-sm font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {selected.kind === "device" ? (
            <div className="rounded-[18px] border border-line p-3.5">
              <p className="text-sm font-semibold">{selected.blocked ? "This guest can't post" : "Stop this guest posting"}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                {selected.blocked
                  ? "They can still look at the album. Unblock to let them add photos again."
                  : "They can still look at the album, but can't add photos from this phone. Someone determined could use another phone or browser."}
              </p>
              <button
                type="button"
                onClick={toggleBlock}
                disabled={busy !== null}
                className={`mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-60 ${
                  selected.blocked ? "border border-line-strong" : "bg-btn text-btn-ink"
                }`}
              >
                {busy === "block" && <Spinner size={14} />}
                {selected.blocked ? "Unblock" : "Block from posting"}
              </button>
            </div>
          ) : (
            <p className="text-[13px] leading-relaxed text-ink-3">
              These photos were added before guests could be told apart by phone, so they&apos;re grouped by name and can&apos;t be blocked.
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}
