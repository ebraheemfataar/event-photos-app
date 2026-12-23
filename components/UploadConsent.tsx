"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CheckIcon } from "@/components/icons";

// Shown once per device, the first time someone opens the upload sheet
// (ROADMAP Phase 4 / Feedback round 1: POPIA). Bump the version if the
// wording changes materially, so everyone sees it again.
const KEY = "snap-upload-consent-v1";

function hasConsented() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false; // storage blocked: show the card every time
  }
}

/** Wraps the upload form: shows the consent card until it's accepted on this
 * device. Only mounted inside the (client-only) upload sheet, so reading
 * localStorage on first render can't cause a hydration mismatch. */
export default function UploadConsent({ children }: { children: ReactNode }) {
  const [ok, setOk] = useState(hasConsented);
  if (ok) return <>{children}</>;

  function accept() {
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // Not saved; they'll just see it again next time.
    }
    setOk(true);
  }

  return (
    <div className="flex flex-col gap-4 pb-1">
      <p className="text-[15px] text-ink-2">Before you share, three things to know:</p>
      <ul className="flex flex-col gap-2.5">
        {[
          "Everyone with this album’s link sees what you post.",
          "We remove location data from your photos.",
          "You can delete anything you post, from this phone.",
        ].map((line) => (
          <li key={line} className="flex items-start gap-3 rounded-[16px] border border-line bg-surface p-3.5 text-[15px] font-medium">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink">
              <CheckIcon size={14} strokeWidth={2.6} />
            </span>
            {line}
          </li>
        ))}
      </ul>
      <button
        type="button"
        data-autofocus
        onClick={accept}
        className="flex h-14 items-center justify-center rounded-full bg-btn text-base font-semibold text-btn-ink transition-opacity hover:opacity-90 active:scale-[0.98]"
      >
        Got it
      </button>
      <p className="text-center text-xs text-ink-3">
        More in our{" "}
        <Link href="/privacy" target="_blank" className="underline">
          privacy policy
        </Link>
        .
      </p>
    </div>
  );
}
