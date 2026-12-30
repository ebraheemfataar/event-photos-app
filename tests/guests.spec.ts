import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { BASE, guestHash, localEnv, makeJpeg, waitForAlbumSubscription } from "./helpers";
import { dayNearlyFull, splitEvenly, todayInSA, validateDayLimits } from "../lib/eventDays";
import { validateDetails } from "../lib/eventDetails";

// Guest list + blocking and per-day photo limits (0021). Rules always run;
// the end-to-end half needs the local stack and E2E_BASE_URL (see
// upload.spec.ts).

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

test.describe("rules", () => {
  const days = ["2026-12-11", "2026-12-12", "2026-12-13"];

  test("day limits: whole numbers, own days only, within the album's limit", () => {
    expect(validateDayLimits(null, days, 500)).toEqual({ ok: true, value: null });
    expect(validateDayLimits({}, days, 500)).toEqual({ ok: true, value: null });
    expect(validateDayLimits({ "2026-12-11": "100", "2026-12-12": "", "2030-01-01": 5 }, days, 500)).toEqual({ ok: true, value: { "2026-12-11": 100 } });
    expect(validateDayLimits({ "2026-12-11": 0 }, days, 500).ok).toBe(false);
    expect(validateDayLimits({ "2026-12-11": "1.5" }, days, 500).ok).toBe(false);
    expect(validateDayLimits({ "2026-12-11": "abc" }, days, 500).ok).toBe(false);
    const over = validateDayLimits({ "2026-12-11": 300, "2026-12-12": 300 }, days, 500);
    expect(over.ok).toBe(false);
    expect(!over.ok && over.error).toContain("add up to 600");
    expect(validateDayLimits({ "2026-12-11": 300, "2026-12-12": 300 }, days, null).ok).toBe(true); // no album limit
    expect(validateDayLimits(["x"], days, 500).ok).toBe(false);
  });

  test("split evenly and the 80% warning", () => {
    expect(splitEvenly(days, 500)).toEqual({ "2026-12-11": 167, "2026-12-12": 167, "2026-12-13": 166 });
    expect(splitEvenly(days, 2)).toEqual({}); // fewer photos than days
    expect(splitEvenly([], 100)).toEqual({});
    expect(dayNearlyFull(79, 100)).toBe(false);
    expect(dayNearlyFull(80, 100)).toBe(true);
    expect(dayNearlyFull(1000, null)).toBe(false);
  });

  test("Edit event sends day limits only when it has them", () => {
    const base = { name: "Fest", theme: "classic", eventDate: "2026-12-11", eventEndDate: "2026-12-13", note: "", links: [] };
    const without = validateDetails(base);
    expect(without.ok && "day_limits" in without.value).toBe(false);
    const withLimits = validateDetails({ ...base, dayLimits: { "2026-12-12": "40" } }, 50);
    expect(withLimits.ok && withLimits.value.day_limits).toEqual({ "2026-12-12": 40 });
    expect(validateDetails({ ...base, dayLimits: { "2026-12-12": "60" } }, 50).ok).toBe(false);
  });
});

test.describe("end-to-end", () => {
  test.skip(!BASE, "set E2E_BASE_URL to run end-to-end tests");

  function service() {
    const { url, serviceKey } = localEnv();
    return createClient(url, serviceKey);
  }

  async function newEvent(name: string, start: string | null = null, end: string | null = null) {
    const { url, anonKey } = localEnv();
    const { data, error } = await createClient(url, anonKey).rpc("create_event", { p_name: name, p_event_type: "party", p_event_date: start, p_event_end_date: end });
    expect(error).toBeNull();
    const row = (data as { id: string; host_token: string }[])[0];
    // Never capped by the plan here: these tests are about the host's own rules.
    await service().from("events").update({ legacy_uncapped: true }).eq("id", row.id);
    return { id: row.id, hostUrl: `${BASE}/host/${row.id}?t=${row.host_token}`, guestUrl: `${BASE}/e/${row.id}` };
  }

  async function addPhoto(eventId: string, name: string, hash: string | null, jpeg: Buffer) {
    const id = randomUUID();
    const path = `${eventId}/${id}.jpg`;
    await service().storage.from("event-photos").upload(path, jpeg, { contentType: "image/jpeg" });
    const { error } = await service().from("photos").insert({ id, event_id: eventId, storage_path: path, content_type: "image/jpeg", guest_name: name, guest_hash: hash });
    expect(error).toBeNull();
    return id;
  }

  /** The guest's browser id (lib/guestId.ts keeps it in localStorage). */
  async function asGuest(page: Page, guestId: string) {
    await page.addInitScript((id) => localStorage.setItem("snap-guest-id", id), guestId);
  }

  async function tryUpload(page: Page, color: string) {
    await page.getByRole("button", { name: "Add photos" }).first().click();
    await page.locator('input[type="file"][multiple]').setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, color) });
    await page.getByRole("button", { name: "Share photo" }).click();
  }

  test("host sees guests grouped by phone, removes one's photos and blocks another", async ({ page, browser }) => {
    const ev = await newEvent(`Guest list ${Date.now()}`);
    const jpeg = await makeJpeg(page);
    const thandi = randomUUID();
    const sipho = randomUUID();
    await addPhoto(ev.id, "Thandi", guestHash(thandi), jpeg);
    await addPhoto(ev.id, "Tee", guestHash(thandi), jpeg); // same phone, another name
    await addPhoto(ev.id, "Thandi", guestHash(thandi), jpeg);
    const siphoPhoto = await addPhoto(ev.id, "Sipho", guestHash(sipho), jpeg);
    await addPhoto(ev.id, "Old timer", null, jpeg); // from before guest ids

    const host = await (await browser.newContext()).newPage();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.goto(ev.hostUrl);
    // The dev server can reload a page while it compiles a route for another
    // test worker; let it settle so the open sheet isn't wiped.
    await host.waitForLoadState("networkidle");
    await host.getByRole("button", { name: /^Guests: see who's posted$/ }).click();
    const sheet = host.getByRole("dialog", { name: "Guests" });
    await expect(sheet.getByRole("button", { name: /^(Thandi|Tee), 3 photos$/ })).toBeVisible();
    await expect(sheet.getByText(/also “(Tee|Thandi)”/)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Sipho, 1 photo" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Old timer, 1 photo" })).toBeVisible();
    // The browser's guest hash never reaches the page.
    expect(await host.content()).not.toContain(guestHash(thandi));

    // Remove all of Sipho's photos.
    await sheet.getByRole("button", { name: "Sipho, 1 photo" }).click();
    const siphoSheet = host.getByRole("dialog", { name: "Sipho" });
    await expect(siphoSheet.getByRole("list", { name: "Their photos" }).locator("li")).toHaveCount(1);
    await siphoSheet.getByRole("button", { name: "Remove all 1 photo" }).click();
    await siphoSheet.getByRole("button", { name: "Yes, remove" }).click();
    await expect(host.getByText("1 photo removed")).toBeVisible();
    await expect.poll(async () => (await service().from("photos").select("id").eq("id", siphoPhoto)).data?.length).toBe(0);

    // Old photos without a phone can be removed but not blocked.
    await siphoSheet.getByRole("button", { name: "All guests" }).click();
    await sheet.getByRole("button", { name: "Old timer, 1 photo" }).click();
    await expect(host.getByText(/can.t be blocked/)).toBeVisible();
    await expect(host.getByRole("button", { name: "Block from posting" })).toHaveCount(0);
    await host.getByRole("button", { name: "All guests" }).click();

    // Block Thandi's phone.
    await sheet.getByRole("button", { name: /^(Thandi|Tee), 3 photos$/ }).click();
    await host.getByRole("button", { name: "Block from posting" }).click();
    await expect(host.getByText(/can't post any more/)).toBeVisible();
    await expect(host.getByText("Blocked from posting")).toBeVisible();
    expect((await service().from("blocked_guests").select("guest_hash").eq("event_id", ev.id)).data).toEqual([{ guest_hash: guestHash(thandi) }]);

    // Thandi can still look, but not post.
    await asGuest(page, thandi);
    await page.setViewportSize({ width: 390, height: 844 });
    const subscribed = waitForAlbumSubscription(page);
    await page.goto(ev.guestUrl);
    await subscribed;
    await expect(page.locator("[data-photo-id]")).toHaveCount(4);
    await tryUpload(page, "#2266DD");
    await expect(page.getByText(/turned off posting from this phone/)).toBeVisible({ timeout: 20_000 });

    // Unblock: posting works again.
    await host.getByRole("button", { name: "Unblock" }).click();
    await expect(host.getByText(/can post again/)).toBeVisible();
    await page.reload();
    await tryUpload(page, "#22AA66");
    await expect(page.getByText("Shared to the album")).toBeVisible({ timeout: 30_000 });

    // Guests never get the list.
    await expect(page.getByRole("button", { name: /see who's posted/ })).toHaveCount(0);
  });

  test("per-day limit: guests stop when today is full, the host doesn't", async ({ page, browser }) => {
    const today = todayInSA();
    const ev = await newEvent(`Day limit ${Date.now()}`, shift(today, -1), shift(today, 1));
    await addPhoto(ev.id, "Early bird", guestHash(randomUUID()), await makeJpeg(page));
    await service().from("events").update({ day_limits: { [today]: 1 } }).eq("id", ev.id);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.guestUrl);
    await tryUpload(page, "#2266DD");
    await expect(page.getByText("Today's photos are full. The host can make room for more.")).toBeVisible({ timeout: 20_000 });

    const host = await (await browser.newContext()).newPage();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.goto(ev.hostUrl);
    await expect(host.getByText(/1 of 1 photos so far/)).toBeVisible();
    await expect(host.getByText(/full: guests can't add more this day/)).toBeVisible();
    await expect(host.getByRole("navigation", { name: "Days" }).getByText(/· 1\/1$/)).toBeVisible();
    await tryUpload(host, "#22AA66");
    await expect(host.getByText("Shared to the album")).toBeVisible({ timeout: 30_000 });
  });

  test("host sets day limits in Edit event: split evenly, and not more than the plan", async ({ page }) => {
    const ev = await newEvent(`Limits edit ${Date.now()}`, "2026-12-11", "2026-12-13");
    await service().from("events").update({ legacy_uncapped: false, plan: "free" }).eq("id", ev.id); // 50 photos
    await page.goto(ev.hostUrl);
    await page.getByRole("button", { name: "Edit event" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Edit event" });

    await sheet.getByRole("button", { name: "Split 50 evenly" }).click();
    await expect(sheet.getByLabel(/Max photos for day 1/)).toHaveValue("17");
    await expect(sheet.getByLabel(/Max photos for day 3/)).toHaveValue("16");
    await expect(sheet.getByText("50 of 50 photos")).toBeVisible();

    await sheet.getByLabel(/Max photos for day 1/).fill("40");
    await expect(sheet.getByText("73 of 50 photos")).toBeVisible();
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(sheet.getByRole("alert")).toContainText("add up to 73");

    await sheet.getByLabel(/Max photos for day 1/).fill("10");
    await sheet.getByLabel(/Max photos for day 3/).fill("");
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(sheet).toBeHidden();
    const { data } = await service().from("events").select("day_limits").eq("id", ev.id).single();
    expect(data?.day_limits).toEqual({ "2026-12-11": 10, "2026-12-12": 17 });
  });
});
