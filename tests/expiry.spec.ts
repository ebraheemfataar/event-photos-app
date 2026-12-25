import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { BASE, localEnv, makeJpeg } from "./helpers";
import { daysUntilDeleted, deletesAt, GRACE_DAYS, isExpired, isInGrace } from "../lib/plans";
import { isValidEmail, maskEmail } from "../lib/hostEmail";
import { expiryReminderEmail } from "../lib/emailTemplates";

// Before an album expires (0020): reminder emails, the host's reminder
// address, and the 7-day grace period when a closed album is host-only.
// Rules always run; the end-to-end half needs the local stack and
// E2E_BASE_URL (see upload.spec.ts).

const DAY = 24 * 60 * 60 * 1000;

test.describe("rules", () => {
  test("grace period: closed for 7 days, then deleted", () => {
    const now = Date.parse("2026-12-20T10:00:00Z");
    const closed = "2026-12-18T10:00:00Z";
    expect(GRACE_DAYS).toBe(7);
    expect(deletesAt(closed)).toBe("2026-12-25T10:00:00.000Z");
    expect(deletesAt(null)).toBeNull();
    expect(isExpired(closed, now)).toBe(true);
    expect(isInGrace(closed, now)).toBe(true);
    expect(daysUntilDeleted(closed, now)).toBe(5);
    expect(isInGrace("2026-12-10T10:00:00Z", now)).toBe(false); // past the grace period: due for deletion
    expect(isInGrace("2026-12-21T10:00:00Z", now)).toBe(false); // still open
    expect(isInGrace(null, now)).toBe(false); // kept forever
  });

  test("reminder addresses", () => {
    expect(isValidEmail("sam@example.co.za")).toBe(true);
    expect(isValidEmail("sam@example")).toBe(false);
    expect(isValidEmail("not an email")).toBe(false);
    expect(isValidEmail(`${"a".repeat(250)}@x.co`)).toBe(false);
    expect(maskEmail("sam@example.co.za")).toBe("s***@example.co.za");
    expect(maskEmail(null)).toBeNull();
  });

  test("the reminder email links to download and keep, and says both dates", () => {
    const m = expiryReminderEmail({
      albumName: "Sam & Alex",
      expiresAt: "2026-11-27T10:00:00Z",
      deletesAt: "2026-12-04T10:00:00Z",
      daysLeft: 7,
      photos: 412,
      hostUrl: "https://example.com/host/abc?t=tok",
    });
    expect(m.subject).toBe("“Sam & Alex” closes in 7 days");
    expect(m.text).toContain("27 November 2026");
    expect(m.text).toContain("4 December 2026");
    expect(m.text).toContain("https://example.com/host/abc?t=tok&download=1");
    expect(m.text).toContain("https://example.com/host/abc?t=tok&keep=1");
    expect(m.html).toContain("Download all photos");
    expect(m.html).toContain("Sam &amp; Alex");
    expect(expiryReminderEmail({ albumName: "X", expiresAt: "2026-11-21T10:00:00Z", deletesAt: "2026-11-28T10:00:00Z", daysLeft: 1, photos: 1, hostUrl: "u" }).subject).toBe(
      "“X” closes tomorrow"
    );
  });
});

test.describe("end-to-end", () => {
  test.skip(!BASE, "set E2E_BASE_URL to run end-to-end tests");

  function service() {
    const { url, serviceKey } = localEnv();
    return createClient(url, serviceKey);
  }

  async function newEvent(name: string) {
    const { url, anonKey } = localEnv();
    const { data, error } = await createClient(url, anonKey).rpc("create_event", { p_name: name, p_event_type: "party" });
    expect(error).toBeNull();
    const row = (data as { id: string; host_token: string }[])[0];
    return { id: row.id, token: row.host_token, hostUrl: `${BASE}/host/${row.id}?t=${row.host_token}`, guestUrl: `${BASE}/e/${row.id}` };
  }

  test("host turns reminders on, changes nothing else, and turns them off", async ({ page }) => {
    const ev = await newEvent(`Reminders ${Date.now()}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.hostUrl);
    const card = page.getByRole("region", { name: "Reminders" });
    await expect(card.getByText("Email me before my album closes")).toBeVisible();

    await card.getByLabel("Your email").fill("sam@example");
    await card.getByRole("button", { name: "Remind me" }).click();
    await expect(card.getByRole("alert")).toHaveText("That doesn't look like an email address.");

    await card.getByLabel("Your email").fill("sam@example.co.za");
    await card.getByRole("button", { name: "Remind me" }).click();
    await expect(card.getByText("Reminders on")).toBeVisible();
    await expect(card.getByText("s***@example.co.za")).toBeVisible();
    expect((await service().from("events").select("host_email").eq("id", ev.id).single()).data?.host_email).toBe("sam@example.co.za");

    // The full address is never on the page, even after a reload.
    await page.reload();
    await expect(card.getByText("s***@example.co.za")).toBeVisible();
    expect(await page.content()).not.toContain("sam@example.co.za");

    await card.getByRole("button", { name: "Turn off" }).click();
    await expect(card.getByText("Email me before my album closes")).toBeVisible();
    expect((await service().from("events").select("host_email").eq("id", ev.id).single()).data?.host_email).toBeNull();

    // Guests never see the card.
    await page.goto(ev.guestUrl);
    await expect(page.locator("[data-theme]").first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Reminders" })).toHaveCount(0);
  });

  test("reminders are claimed once per expiry date, and re-arm when the album is extended", async () => {
    const ev = await newEvent(`Claim ${Date.now()}`);
    const inThreeDays = new Date(Date.now() + 3 * DAY).toISOString();
    await service().from("events").update({ host_email: "host@example.co.za", expires_at: inThreeDays }).eq("id", ev.id);

    const claim = async (days: number) =>
      ((await service().rpc("claim_expiry_reminders", { p_days: days, p_limit: 1000 })).data as { id: string; host_token: string }[]).filter((r) => r.id === ev.id);

    expect(await claim(1)).toHaveLength(0); // not within a day yet
    const first = await claim(7);
    expect(first).toHaveLength(1);
    expect(first[0].host_token).toBe(ev.token);
    expect(await claim(7)).toHaveLength(0); // never twice

    // Extended (e.g. "Keep 1 more year" moved the date): due again later.
    const inFiveDays = new Date(Date.now() + 5 * DAY).toISOString();
    await service().from("events").update({ expires_at: inFiveDays }).eq("id", ev.id);
    expect(await claim(7)).toHaveLength(1);

    // The last day: the 1-day reminder, once, and the 7-day one is marked too.
    await service().from("events").update({ expires_at: new Date(Date.now() + 12 * 3600_000).toISOString() }).eq("id", ev.id);
    expect(await claim(7)).toHaveLength(0);
    expect(await claim(1)).toHaveLength(1);
    expect(await claim(1)).toHaveLength(0);

    // Anon can't call it.
    const { url, anonKey } = localEnv();
    expect((await createClient(url, anonKey).rpc("claim_expiry_reminders", { p_days: 7 })).error).not.toBeNull();
  });

  test("a closed album: guests see it has closed; the host can still see, download and keep it", async ({ page, browser, request }) => {
    const ev = await newEvent(`Closed album ${Date.now()}`);
    const jpeg = await makeJpeg(page, "#22AA66");
    const id = randomUUID();
    const path = `${ev.id}/${id}.jpg`;
    await service().storage.from("event-photos").upload(path, jpeg, { contentType: "image/jpeg" });
    await service().from("photos").insert({ id, event_id: ev.id, storage_path: path, content_type: "image/jpeg", guest_name: "Thandi" });
    await service().from("events").update({ expires_at: new Date(Date.now() - 2 * DAY).toISOString() }).eq("id", ev.id);

    // Guests: the closed page, no photos, and the photo's address is refused.
    await page.goto(ev.guestUrl);
    await expect(page.getByRole("heading", { name: /has closed/ })).toBeVisible();
    await expect(page.locator("[data-photo-id]")).toHaveCount(0);
    await expect(page.getByText("Thandi")).toHaveCount(0);
    expect((await request.get(`${BASE}/photos/${id}`)).status()).toBe(404);
    // A wrong host link is no better.
    await page.goto(`${BASE}/host/${ev.id}?t=${randomUUID()}`);
    await expect(page.getByRole("heading", { name: /has closed/ })).toBeVisible();

    // The host: banner, photos at private addresses, no uploads or invite.
    const host = await (await browser.newContext()).newPage();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.goto(ev.hostUrl);
    const banner = host.getByRole("status", { name: "Album closed" });
    await expect(banner).toContainText("This album closed on");
    await expect(banner).toContainText("deleted for good on");
    await expect(banner).toContainText("(in 5 days)");
    await expect(host.locator(`[data-photo-id="${id}"]`)).toBeVisible();
    const src = await host.locator(`[data-photo-id="${id}"] img`).first().getAttribute("src");
    // Direct, or wrapped by the image optimiser (/_next/image?url=...).
    expect(decodeURIComponent(src!)).toContain(`/photos/${id}/p/`);
    expect((await host.request.get(new URL(src!, BASE).toString())).status()).toBe(200);
    await expect(host.getByRole("button", { name: "Add photos" })).toHaveCount(0);
    await expect(host.getByRole("region", { name: "Invite guests" })).toHaveCount(0);
    await expect(host.getByRole("region", { name: "Reminders" })).toHaveCount(0);

    await banner.getByRole("button", { name: "Download all photos" }).click();
    await expect(host.getByRole("dialog", { name: "Download all photos" })).toBeVisible();
    await host.getByRole("dialog", { name: "Download all photos" }).getByRole("button", { name: "Close" }).click();
    await banner.getByRole("button", { name: "Keep it longer" }).click();
    await expect(host.getByRole("dialog", { name: "Your plan" })).toBeVisible();

    // The email's links open those sheets directly.
    await host.goto(`${ev.hostUrl}&download=1`);
    await expect(host.getByRole("dialog", { name: "Download all photos" })).toBeVisible();
    await host.goto(`${ev.hostUrl}&keep=1`);
    await expect(host.getByRole("dialog", { name: "Your plan" })).toBeVisible();
  });

  test("the daily job deletes only after the grace period", async ({ request }) => {
    const recent = await newEvent(`Grace recent ${Date.now()}`);
    const old = await newEvent(`Grace old ${Date.now()}`);
    await service().from("events").update({ expires_at: new Date(Date.now() - 2 * DAY).toISOString() }).eq("id", recent.id);
    // Older than anything left over from earlier runs (the job takes the 25 most overdue).
    const longAgo = new Date(Date.UTC(2000, 0, 1) - (Date.now() - Date.UTC(2026, 0, 1)));
    await service().from("events").update({ expires_at: longAgo.toISOString() }).eq("id", old.id);

    const res = await request.get(`${BASE}/api/cron/expire`, { headers: { Authorization: `Bearer ${localEnv().cronSecret}` } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.reminders).toMatchObject({ mode: expect.stringMatching(/^(on|off)$/) });
    expect(body.due).toContain(old.id);
    expect(body.due).not.toContain(recent.id); // closed 2 days ago: still in its grace period
  });
});
