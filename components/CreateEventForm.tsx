"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/client";
import { LIMITS, validateDetails } from "@/lib/eventDetails";
import { DEFAULT_THEME, THEMES, type ThemeId } from "@/lib/themes";
import { ArrowRightIcon } from "@/components/icons";
import Spinner from "@/components/Spinner";
import EventTypePicker from "@/components/EventTypePicker";
import EventDatesField from "@/components/EventDatesField";
import type { EventTypeId } from "@/lib/eventTypes";
import { formatRand, type Plan } from "@/lib/plans";

/** Fired by the pricing cards' "Choose" buttons (PlanChooseButton). */
export const CHOOSE_PLAN_EVENT = "snap-choose-plan";

const FIELD =
  "h-13 rounded-[14px] border border-line-strong bg-surface-2 px-4 text-base text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-ink";

/** Plans are only offered when payments are on (PayFast configured). Every
 * album is created on Free; picking a paid plan opens checkout for it on the
 * host page right after (docs/PRICING.md: "one purchase path"). */
export default function CreateEventForm({ plans = [], paymentsEnabled = false }: { plans?: Plan[]; paymentsEnabled?: boolean }) {
  const router = useRouter();
  const [plan, setPlan] = useState("free");
  const offerPlans = paymentsEnabled && plans.length > 1;
  useEffect(() => {
    const onChoose = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (plans.some((p) => p.id === id)) setPlan(id);
    };
    window.addEventListener(CHOOSE_PLAN_EVENT, onChoose);
    return () => window.removeEventListener(CHOOSE_PLAN_EVENT, onChoose);
  }, [plans]);
  const [name, setName] = useState("");
  const [eventType, setEventType] = useState<EventTypeId | "">("");
  const [typeMissing, setTypeMissing] = useState(false);
  const [eventDate, setEventDate] = useState("");
  const [eventEndDate, setEventEndDate] = useState("");
  const [dayNames, setDayNames] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [theme, setTheme] = useState<ThemeId>(DEFAULT_THEME);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const checked = validateDetails({ name, theme, eventDate, eventEndDate, dayNames, note, links: [], eventType });
    if (!checked.ok) return setError(checked.error);
    if (!checked.value.event_type) {
      setTypeMissing(true);
      return setError("Pick what kind of event it is.");
    }

    setIsSubmitting(true);
    setError(null);

    const supabase = createSupabaseClient();
    // create_event (0003, extended in 0008) is the only way anon can create
    // an event, and the only time the host_token is ever returned. The cover,
    // poster and links are added afterwards on the host page.
    const { data, error: insertError } = await supabase
      .rpc("create_event", {
        p_name: checked.value.name,
        p_theme: checked.value.theme,
        p_event_date: checked.value.event_date,
        p_note: checked.value.note,
        p_event_type: checked.value.event_type,
        // Only sent for multi-day events, so a one-day album still works
        // against a database that hasn't run 0018 yet.
        ...(checked.value.event_end_date ? { p_event_end_date: checked.value.event_end_date } : {}),
        ...(checked.value.day_names ? { p_day_names: checked.value.day_names } : {}),
      })
      .single<{ id: string; host_token: string }>();

    if (insertError || !data) {
      setError("Something went wrong creating your event. Please try again.");
      setIsSubmitting(false);
      return;
    }

    const paid = offerPlans && plan !== "free" && plans.some((p) => p.id === plan && p.price_cents > 0);
    router.push(`/host/${data.id}?t=${data.host_token}${paid ? `&upgrade=${plan}` : ""}`);
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-3.5 text-left">
      <label className="flex flex-col gap-[7px]">
        <span className="text-sm font-medium">Event name</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Sam & Alex's Wedding"
          maxLength={LIMITS.name}
          required
          className={FIELD}
        />
      </label>

      <fieldset className="flex flex-col gap-[7px]">
        <legend className="mb-[7px] text-sm font-medium">What&apos;s the occasion?</legend>
        <EventTypePicker
          value={eventType}
          invalid={typeMissing}
          onChange={(id) => {
            setEventType(id);
            setTypeMissing(false);
            if (error === "Pick what kind of event it is.") setError(null);
          }}
        />
      </fieldset>

      <EventDatesField
        start={eventDate}
        end={eventEndDate}
        onStart={setEventDate}
        onEnd={setEventEndDate}
        names={dayNames}
        onNames={setDayNames}
        eventType={eventType || null}
      />

      <label className="flex flex-col gap-[7px]">
        <span className="text-sm font-medium">
          Note for guests <span className="text-ink-3">· optional</span>
        </span>
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={LIMITS.note}
          placeholder="Snap the speeches and the dance floor."
          className={`${FIELD} h-auto resize-none py-3.5 leading-snug`}
        />
      </label>

      <fieldset className="flex flex-col gap-[7px]">
        <legend className="mb-[7px] text-sm font-medium">
          Theme <span className="text-ink-3">· change it any time</span>
        </legend>
        <div role="radiogroup" aria-label="Theme" className="flex flex-wrap gap-2">
          {THEMES.map((t) => {
            const selected = t.id === theme;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTheme(t.id)}
                className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3.5 text-sm font-medium transition-colors ${
                  selected ? "border-btn bg-btn text-btn-ink" : "border-line-strong bg-surface text-ink hover:bg-surface-3"
                }`}
              >
                <span aria-hidden="true" className="flex -space-x-1.5">
                  {t.swatches.map((c) => (
                    <span key={c} className="h-5 w-5 rounded-full border-2 border-white/80" style={{ background: c }} />
                  ))}
                </span>
                {t.name}
              </button>
            );
          })}
        </div>
      </fieldset>

      {offerPlans && (
        <fieldset className="flex flex-col gap-[7px]">
          <legend className="mb-[7px] text-sm font-medium">
            Plan <span className="text-ink-3">· pay once, upgrade any time</span>
          </legend>
          <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-2">
            {plans.map((p) => {
              const on = p.id === plan;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPlan(p.id)}
                  className={`flex flex-col items-start rounded-[16px] border px-3.5 py-2.5 text-left transition-colors ${
                    on ? "border-btn bg-btn text-btn-ink" : "border-line-strong bg-surface hover:bg-surface-3"
                  }`}
                >
                  <span className="text-sm font-semibold">{p.name}</span>
                  <span className={`text-xs ${on ? "opacity-80" : "text-ink-3"}`}>
                    {p.price_cents ? formatRand(p.price_cents) : "Free"} · {p.max_photos === null ? "no photo limit" : `${p.max_photos.toLocaleString("en-GB")} photos`}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="rounded-[14px] bg-danger-bg px-3 py-2.5 text-[13px] text-danger">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className={`mt-1 flex h-14 items-center justify-between rounded-full bg-btn pl-[22px] pr-2 text-base font-semibold text-btn-ink transition-opacity hover:opacity-90 active:scale-[0.98] ${isSubmitting ? "cursor-progress" : "disabled:opacity-50"}`}
      >
        {isSubmitting ? "Creating…" : "Create event"}
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-ink">
          {isSubmitting ? <Spinner /> : <ArrowRightIcon size={18} />}
        </span>
      </button>
      <p className="text-center text-[13px] text-ink-3">Guests never need an account. Add a cover, poster and links next.</p>
    </form>
  );
}
