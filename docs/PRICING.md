# Snap & Share — Pricing & plans

The plan for charging hosts, adapted to what the app can enforce today. The
original brief is kept verbatim at the bottom; the decisions below take
precedence where they differ. Roadmap position: [ROADMAP.md → Monetisation](ROADMAP.md#monetisation).

## Decisions (agreed)

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | What does a plan limit? | **Photos** (changed 2026-11-20, migration 0016; it used to be contributors). Every photo in the album counts, the host's included; guests and viewing are unlimited. When the album is full **nobody** can add more (host included) until it's upgraded; the host is warned at 80%. A deleted photo frees its spot. | Simpler to explain ("up to 500 photos"), nothing to track per guest, and it follows the real cost (storage). The anonymous guest id stays, but only for "delete my own photo" and rate limits. |
| 2 | Host email | **Not** asked at creation (the landing design is name / date / note). **Required at checkout** for paid plans (receipt + reminders), optional for free events. | Keeps free events friction-free; paid hosts give an email anyway. |
| 3 | Which features to sell | **Only what exists.** Launch plans differ by photo limit, retention and badge. Each other feature joins its plan when built. | Don't charge for features that aren't there. |
| 4 | Payment provider | **PayFast first** (account exists; supports card + Instant EFT), behind a provider interface; Yoco can be added later. | No new SDK needed: PayFast's form + ITN work with `fetch` and Node `crypto`. |
| 5 | VAT | **Not VAT-registered**: prices are final, no VAT line on receipts or the pricing page. Revisit on registration (check the SARS compulsory threshold with an accountant). | Showing VAT while unregistered isn't allowed. |

Further decisions made while planning:

- **One purchase path.** Every event is created on Free. Picking a paid plan at creation creates the event, then goes straight to checkout for that plan. Upgrading later is the same flow, charging only the difference. Plans are only ever *raised* by a verified payment.
- **Existing live events** (created before pricing) become Free with `expires_at` = launch + 90 days and **no photo limit**. They can't be emailed, so their host pages show a "Keep this album" banner.
- **Badge** = a small "Made with Snap & Share" line in the album footer and on the printed QR table card (the card already ends in "No app · No login · Just scan").
- **No unlimited plan, nothing kept forever** (2026-11-20): the top plan is Large (2,000 photos, 2 years), to keep storage bounded. Rough storage: a compressed photo + thumbnail is about 0.5–1 MB, so a full Large album is ~1–2 GB.

## Plans at launch (per event, once-off, ZAR, stored as integer cents)

| Plan | Price | Photos | Album kept | At launch | Added when built |
|---|---|---|---|---|---|
| `free` | R0 | 50 | 30 days | badge shown | — |
| `small` | R149 | 100 | 90 days | badge shown | full-res downloads |
| `medium` | R399 | 500 | 1 year | **no badge** | video uploads, co-hosts |
| `large` | R799 | 2,000 | 2 years | no badge | ZIP export, live slideshow |

**Add-ons at launch:** `keep_1yr` (+1 year retention, R49), `photos_100` (+100 photos, R79, stackable). Numbers live only in the `plans` / `add_ons` tables, so they can be changed with SQL.
**Later:** `highlight_video` (R99, needs the feature), `qr_cards_20` (R199, physical fulfilment: print partner, shipping address, pending/printed/shipped).
**Later (need host accounts):** 3-event pack (20% off), returning-host 10% coupon, `pro` subscription (R499/month or R4,990/year, unlimited events at Medium level, own logo).

## Stages

### Stage A — Foundations (no payments yet) · 🔧 built (migration 0011)
- **Phase 2c:** uploads go through the server (a Server Function issues a one-time signed upload URL and inserts the row). This is the single place to enforce the contributor cap, rate limits and (later) the video block. Also issues the browser **guest id** (stored hashed as `photos.guest_hash`), used for the cap (contributors = distinct `guest_hash` where `by_host` is false) and for "delete my own photo". ✅ Built: `lib/uploadActions.ts`, migrations 0009–0010.
- `events.plan` (default `free`), `events.expires_at`, `events.extra_contributors`, `events.host_email` (nullable).
- `plans` and `add_ons` tables, seeded from the tables above. **Limits live only there** — components read them through `lib/data.ts`, nothing hardcoded.
- **Expiry job:** ✅ Vercel Cron (daily, `vercel.json`) calls `/api/cron/expire` (`CRON_SECRET`), which deletes events past `expires_at` (storage files, then rows). **Report-only until `EXPIRY_DELETE_ENABLED=true`**, to be switched on at launch. Reminders 7 days and 1 day before (events with an email) still need an email provider — open decision. Replaces the retention item in roadmap Phase 4.
- **Existing events:** ✅ marked `legacy_uncapped` (no cap) with `expires_at` null for now; the Stage B launch migration sets them to launch + 90 days, as decided above.
- ✅ Host page shows plan, contributors used / cap, and the deletion date (plan chip → "Your plan" sheet with all plans; upgrade button disabled until Stage B).
- ✅ Uploads are refused once an album is past `expires_at`.

**Where pricing shows up (agreed):** a pricing section on the landing page (four plan cards + "Compare plans"), a full `/pricing` page (comparison, add-ons, FAQ), the plan chip/sheet in the host album, and a plan picker in the create form (Free pre-selected). ✅ The landing section is live early (plans from the database; Free is "Start free", paid plans say "Coming soon" until checkout exists), and the host sidebar has a "Plan" item. `/pricing` and the create-form picker ship in Stage B with checkout.

### Stage B — Paid plans v1 · 🔧 built (migration 0015), switched off until launch
- **Plan limit enforced on the server** (2c upload step). Originally a contributor cap; since 0016 a **photo limit**: once photos (plus uploads in flight) reach the cap, every upload is refused, the host included ("This album is full …").
- **Plan picker at creation** (Free selected) and a **pricing page**, built from the landing page's card and button styles (the design file has no pricing board).
- **Upgrade prompt** when the host nears or hits a limit; price = new plan − plans already paid for that event (integer cents, never negative).
- **`event_purchases`** (event_id, plan, add_ons, amount_cents, status `pending → paid | failed | cancelled`, provider, provider_ref, email, created/paid timestamps).
- **Payments:** `lib/payments/` provider interface (`createCheckout`, `verifyNotification`); PayFast implementation:
  - redirect checkout with a signed form (merchant id/key, amount, `m_payment_id` = purchase id, `notify_url`, passphrase signature);
  - ITN handler route: verify the signature, check the request comes from PayFast, confirm with PayFast's validate endpoint, check the amount and merchant match, and only then mark the purchase `paid` and raise the plan. **Never** from the browser's return redirect. Idempotent on repeat ITNs. No card data ever touches the app.
  - Secrets (`PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY`, `PAYFAST_PASSPHRASE`, sandbox flag) as server-only env vars.
- Badge hidden on Medium and above; retention set from the plan + add-ons.
- **Tests:** contributor cap enforcement (server, not just UI); upgrade price difference; ITN signature/amount verification and idempotency (forged / replayed / wrong-amount notifications rejected); plan only changes after a verified ITN. Use the PayFast sandbox for an end-to-end run.

### Stage C — Needs host accounts (roadmap Phase 7)
3-event pack credits, returning-host coupon (`coupons` table), `pro` subscription (`subscriptions` table; PayFast subscriptions or Yoco), co-hosts, own logo instead of the badge.

### Stage D — Feature add-ons, as each feature is built
Video uploads (Medium+; blocked on Free/Small in the 2c upload step), full-res downloads, ZIP export, live slideshow, highlight video, printed QR card packs.

**Built in Stage B:** `event_purchases`; PayFast checkout from the host's plan sheet (plans and extras, email at checkout) and from the create form's plan picker (album created on Free, checkout opens straight after); verified-ITN-only "paid" (signature, PayFast IP, VALID call-back, merchant, exact amount, idempotent); upgrades charge the difference; `/pay/done` return page; guest cap behind `PLAN_LIMITS_ENFORCED`; "Choose" on pricing cards; `/pricing` page with FAQ; badge on Free/Small (album footer, QR card, PNG, tent); receipts via Resend when configured. Tested end to end against PayFast's public sandbox merchant with a simulated ITN.

**Launch checklist:** [LAUNCH.md](LAUNCH.md) (one place for everything; the SQL step is `supabase/launch/pricing-launch.sql`).

## Open items
- Refund policy and terms of sale (needed before Stage B goes live) — `/terms` has original draft terms (CPA, ECT Act 7-day cooling-off until guests start sharing, POPIA); `/privacy` covers POPIA; the contact address is `SUPPORT_EMAIL` in `lib/site.ts` (temporary until the domain). Have both reviewed before launch.
- Email provider for receipts/reminders: wired for Resend via `fetch` (no package); needs an account + `RESEND_API_KEY` / `EMAIL_FROM`. Expiry reminders still to build on top.
- Your own PayFast sandbox account for a real sandbox payment from a deployed preview (ITNs can't reach localhost); production credentials added to Vercel as Sensitive.

---

## Appendix — original brief (verbatim)

> Add pricing and plan limits to Snap & Share. Read the codebase first, then propose a plan before writing code.
>
> PRICING MODEL
> - Hosts pay ONCE per event (not monthly). Guests never pay and never need an account.
> - Price depends on guest count, not on the type of event.
> - Each event is bought separately. One host can own many events, each with its own plan.
>
> PLANS (per event, once-off, ZAR)
>
> | Plan      | Price | Max guests | Album kept | Features |
> |-----------|-------|------------|------------|----------|
> | free      | R0    | 20         | 30 days    | Snap & Share badge shown |
> | small     | R149  | 100        | 90 days    | full-res downloads |
> | medium    | R399  | 300        | 1 year     | + video uploads, co-hosts, no badge |
> | unlimited | R799  | no limit   | forever    | + ZIP export, live slideshow |
>
> ADD-ONS (once-off, per event)
> - keep_1yr: +1 year retention, R49
> - guests_50: +50 guest slots, R79 (stackable)
> - highlight_video: R99
> - qr_cards_20: printed QR card pack (20 cards), R199, physical order (store shipping address, status: pending/printed/shipped)
>
> DISCOUNTS
> - 3-event pack: buy 3 event credits at 20% off the sum of their plan prices
> - Returning host: 10% off their next paid event (one-time coupon issued after the first paid event ends)
>
> RECURRING (planners, venues, HR teams)
> - pro: R499/month or R4,990/year, unlimited events at "medium" level, own logo instead of our badge
>
> IMPLEMENTATION
> 1. Supabase: add tables `plans` (seed the data above), `event_purchases` (event_id, plan, add_ons, amount_cents, status, provider_ref), `subscriptions` and `coupons`. Add `plan` and `expires_at` columns to events. Put plan limits in config/seed data, not hardcoded in components.
> 2. Enforce limits on the server (RLS policies and API checks), not just in the UI:
>    - block guest joins over max_guests: show "This album is full, ask the host to upgrade"
>    - block video uploads on free and small
>    - a scheduled job deletes albums past expires_at, with email reminders 7 days and 1 day before
> 3. Upgrade flow: when a host hits a limit, show an upgrade prompt that charges only the difference between their current plan and the new one.
> 4. Payments: build a provider interface first, then implement Yoco checkout (PayFast as fallback). Mark a purchase paid ONLY from a verified webhook, never from the client redirect. Never store card details.
> 5. Pricing page and plan picker at event creation, matching the V3 design in docs/design/snap-share-v3-spec.html.
> 6. Tests for limit enforcement, upgrade price difference, coupon use and webhook verification.
>
> Store all amounts as integer cents. Ask me before adding any new dependency.
