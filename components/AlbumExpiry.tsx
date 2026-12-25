"use client";

import { useState } from "react";
import { ClockIcon, DownloadIcon, LockIcon } from "@/components/icons";
import { saveHostEmail } from "@/lib/reminderActions";
import { isValidEmail } from "@/lib/hostEmail";
import { daysUntilDeleted, deletesAt } from "@/lib/plans";

// Host only, "Before an album expires": the reminder email card and the
// banner shown while a closed album waits out its grace period.

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" });

/** "Email me before my album is deleted": sets events.host_email. */
export function RemindersCard({
  eventId,
  hostToken,
  hint,
  expiresAt,
  onNotify,
}: {
  eventId: string;
  hostToken: string;
  hint: string | null;
  expiresAt: string;
  onNotify: (message: string) => void;
}) {
  const [saved, setSaved] = useState(hint);
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(value: string) {
    setError(null);
    if (value && !isValidEmail(value.trim())) return setError("That doesn't look like an email address.");
    setBusy(true);
    const r = await saveHostEmail(eventId, hostToken, value);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setSaved(r.hint);
    setEditing(false);
    setEmail("");
    onNotify(r.hint ? "Reminders are on" : "Reminders turned off");
  }

  const showForm = !saved || editing;

  return (
    <section aria-label="Reminders" className="rounded-[22px] border border-line bg-surface p-3.5 lg:p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-3">
          <ClockIcon size={19} />
        </span>
        <div className="min-w-0 flex-1 text-sm leading-snug">
          {saved && !editing ? (
            <>
              <strong className="block font-semibold">Reminders on</strong>
              <span className="text-ink-2">
                We&apos;ll email <span className="font-medium text-ink">{saved}</span> 7 days and 1 day before your album closes on {shortDate(expiresAt)}.
              </span>
              <span className="mt-2 flex gap-4">
                <button type="button" onClick={() => setEditing(true)} className="font-semibold underline underline-offset-2">
                  Change
                </button>
                <button type="button" disabled={busy} onClick={() => save("")} className="font-semibold text-ink-3 underline underline-offset-2">
                  Turn off
                </button>
              </span>
            </>
          ) : (
            <>
              <strong className="block font-semibold">Email me before my album closes</strong>
              <span className="text-ink-2">
                It closes on {shortDate(expiresAt)}. We&apos;ll remind you 7 days and 1 day before, with a link to download every photo. Nothing else.
              </span>
            </>
          )}
        </div>
      </div>

      {showForm && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save(email);
          }}
        >
          <label className="sr-only" htmlFor="reminder-email">
            Your email
          </label>
          <input
            id="reminder-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11 min-w-0 flex-1 rounded-full border border-line-strong bg-bg px-4 text-[15px] outline-none focus:border-ink"
          />
          <button
            type="submit"
            disabled={busy}
            className="h-11 shrink-0 rounded-full bg-btn px-4 text-sm font-semibold text-btn-ink transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy ? "Saving…" : "Remind me"}
          </button>
          {editing && (
            <button type="button" onClick={() => setEditing(false)} className="h-11 shrink-0 px-2 text-sm font-semibold text-ink-3">
              Cancel
            </button>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

/** A closed album in its grace period: guests can't open it; the host can
 * still download it or keep it longer until it's deleted. */
export function ClosedBanner({
  expiresAt,
  onDownload,
  onKeep,
}: {
  expiresAt: string;
  onDownload: () => void;
  onKeep: (() => void) | null;
}) {
  const del = deletesAt(expiresAt)!;
  const days = daysUntilDeleted(expiresAt) ?? 0;
  return (
    <section role="status" aria-label="Album closed" className="rounded-[22px] border border-danger/40 bg-danger-bg p-4 lg:p-5">
      <p className="flex items-center gap-2 text-[15px] font-bold text-danger">
        <LockIcon size={16} /> This album closed on {shortDate(expiresAt)}
      </p>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-2">
        Guests can&apos;t open it any more. It will be <strong className="text-ink">deleted for good on {shortDate(del)}</strong>
        {days <= 1 ? " (tomorrow)" : ` (in ${days} days)`}. Download your photos, or keep it longer to open it again.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onDownload}
          className="flex h-11 items-center gap-2 rounded-full bg-btn px-4 text-sm font-semibold text-btn-ink transition-opacity hover:opacity-90"
        >
          <DownloadIcon size={16} /> Download all photos
        </button>
        {onKeep && (
          <button
            type="button"
            onClick={onKeep}
            className="h-11 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-2"
          >
            Keep it longer
          </button>
        )}
      </div>
    </section>
  );
}
