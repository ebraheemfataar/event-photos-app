import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { BASE, localEnv, makeJpeg, waitForAlbumSubscription } from "./helpers";
import {
  buildDays,
  cleanHiddenDays,
  dayBounds,
  dayOf,
  eventDays,
  formatEventDateRange,
  formatShortRange,
  relativeDay,
  todayInSA,
  validateDateRange,
  validateDayNames,
  MAX_EVENT_DAYS,
} from "../lib/eventDays";
import { validateDetails } from "../lib/eventDetails";
import { photoMatches } from "../lib/photoFilter";

// Multi-day events (migrations 0018 + 0019: day names, hidden days, each
// photo's day). The first group is pure and always runs; the end-to-end
// group needs the local stack (see upload.spec.ts) and E2E_BASE_URL.

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

test.describe("rules", () => {
  test("date range validation", () => {
    expect(validateDateRange("", "")).toEqual({ ok: true, start: null, end: null });
    expect(validateDateRange("2026-12-11", "")).toEqual({ ok: true, start: "2026-12-11", end: null });
    expect(validateDateRange("2026-12-11", "2026-12-13")).toEqual({ ok: true, start: "2026-12-11", end: "2026-12-13" });
    expect(validateDateRange("2026-12-11", "2026-12-11")).toEqual({ ok: true, start: "2026-12-11", end: null });
    expect(validateDateRange("2026-12-11", "2026-12-10").ok).toBe(false);
    expect(validateDateRange("", "2026-12-10").ok).toBe(false);
    expect(validateDateRange("2026-02-30", "").ok).toBe(false);
    expect(validateDateRange("2026-12-01", "2026-12-14").ok).toBe(true); // 14 days
    expect(validateDateRange("2026-12-01", "2026-12-15").ok).toBe(false); // 15 days
  });

  test("day names and hidden days keep only the event's own days", () => {
    const days = eventDays({ event_date: "2026-12-11", event_end_date: "2026-12-13" });
    expect(validateDayNames({ "2026-12-11": "  Welcome   drinks ", "2026-12-12": "", "2027-01-01": "Elsewhere" }, days)).toEqual({
      ok: true,
      value: { "2026-12-11": "Welcome drinks" },
    });
    expect(validateDayNames({}, days)).toEqual({ ok: true, value: null });
    expect(validateDayNames({ "2026-12-11": "x".repeat(31) }, days).ok).toBe(false);
    expect(validateDayNames(["nope"], days).ok).toBe(false);
    expect(cleanHiddenDays(["2026-12-13", "2026-12-11", "2026-12-11", "2030-01-01", 5], days)).toEqual(["2026-12-11", "2026-12-13"]);

    const details = validateDetails({
      name: "Fest",
      theme: "classic",
      eventDate: "2026-12-11",
      eventEndDate: "2026-12-13",
      dayNames: { "2026-12-12": "The big day" },
      hiddenDays: ["2026-12-11"],
      note: "",
      links: [],
    });
    expect(details.ok && details.value).toMatchObject({ event_end_date: "2026-12-13", day_names: { "2026-12-12": "The big day" }, hidden_days: ["2026-12-11"] });
    // Back to one day: names and hidden days go with the extra days.
    const one = validateDetails({ name: "Fest", theme: "classic", eventDate: "2026-12-11", dayNames: { "2026-12-11": "x" }, hiddenDays: ["2026-12-11"], note: "", links: [] });
    expect(one.ok && one.value).toMatchObject({ event_end_date: null, day_names: null, hidden_days: [] });
  });

  test("days are South African days", () => {
    expect(dayBounds("2026-12-12")).toEqual({ from: "2026-12-11T22:00:00.000Z", to: "2026-12-12T22:00:00.000Z" });
    expect(dayOf("2026-12-11T22:30:00Z")).toBe("2026-12-12"); // 00:30 Saturday in SA
    expect(dayOf("2026-12-11T21:59:59Z")).toBe("2026-12-11");
    expect(dayOf("nope")).toBeNull();
    expect(todayInSA(Date.parse("2026-12-11T22:30:00Z"))).toBe("2026-12-12");
  });

  test("an event's days: names, today, hidden", () => {
    const event = {
      event_date: "2026-12-11",
      event_end_date: "2026-12-13",
      day_names: { "2026-12-11": "Welcome drinks" },
      hidden_days: ["2026-12-13"],
    };
    expect(buildDays(event, "2026-12-12").map((d) => [d.index, d.label, d.status, d.hidden, d.relative])).toEqual([
      [1, "Welcome drinks", "past", false, "yesterday"],
      [2, "Day 2", "today", false, "today"],
      [3, "Day 3", "future", true, "tomorrow"],
    ]);
    expect(buildDays({ event_date: "2026-12-11", event_end_date: null })).toEqual([]);
    expect(eventDays({ event_date: "2026-12-31", event_end_date: "2027-01-01" })).toEqual(["2026-12-31", "2027-01-01"]);
    expect(eventDays({ event_date: "2026-12-01", event_end_date: "2026-12-30" })).toEqual([]); // over the limit
    expect(MAX_EVENT_DAYS).toBe(14);
    expect(relativeDay("2026-12-15", "2026-12-12")).toBe("in 3 days");
  });

  test("filters combine a day with a category or hashtag", () => {
    const photo = { prompt_id: "speeches", tags: ["Family"], event_day: "2026-12-12" };
    expect(photoMatches(photo, { day: "2026-12-12" })).toBe(true);
    expect(photoMatches(photo, { day: "2026-12-11" })).toBe(false);
    expect(photoMatches(photo, { day: "2026-12-12", category: "speeches" })).toBe(true);
    expect(photoMatches(photo, { day: "2026-12-12", category: "cheers" })).toBe(false);
    expect(photoMatches(photo, { day: "2026-12-12", tag: "Family" })).toBe(true);
    expect(photoMatches(photo, null)).toBe(true);
  });

  test("date ranges read naturally", () => {
    expect(formatEventDateRange("2026-12-11")).toBe("Fri 11 December 2026");
    expect(formatEventDateRange("2026-12-11", "2026-12-13")).toBe("Fri 11 – Sun 13 December 2026");
    expect(formatEventDateRange("2026-05-30", "2026-06-01")).toBe("Sat 30 May – Mon 1 June 2026");
    expect(formatEventDateRange("2026-12-31", "2027-01-02")).toBe("Thu 31 December 2026 – Sat 2 January 2027");
    expect(formatEventDateRange(null, "2026-12-13")).toBeNull();
    expect(formatShortRange("2026-12-11", "2026-12-13")).toBe("Fri 11 – Sun 13 Dec");
    expect(formatShortRange("2026-05-30", "2026-06-01")).toBe("Sat 30 May – Mon 1 Jun");
  });
});

test.describe("end-to-end", () => {
  test.skip(!BASE, "set E2E_BASE_URL to run end-to-end tests");

  function service() {
    const { url, serviceKey } = localEnv();
    return createClient(url, serviceKey);
  }

  async function newEvent(name: string, start: string | null, end: string | null, dayNames?: Record<string, string>) {
    const { url, anonKey } = localEnv();
    const { data, error } = await createClient(url, anonKey).rpc("create_event", {
      p_name: name,
      p_event_type: "wedding",
      p_event_date: start,
      p_event_end_date: end,
      ...(dayNames ? { p_day_names: dayNames } : {}),
    });
    expect(error).toBeNull();
    const row = (data as { id: string; host_token: string }[])[0];
    return { id: row.id, hostUrl: `${BASE}/host/${row.id}?t=${row.host_token}`, guestUrl: `${BASE}/e/${row.id}` };
  }

  const photo = (eventId: string, created_at: string, guest_name: string) => ({
    id: randomUUID(),
    event_id: eventId,
    storage_path: "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1600&q=80",
    content_type: "image/jpeg",
    guest_name,
    created_at,
  });

  const rail = (page: Page) => page.getByRole("navigation", { name: "Days" });
  const tiles = (page: Page) => page.locator("[data-photo-id]");

  async function stagePhoto(page: Page, color: string) {
    await page.getByRole("button", { name: "Add photos" }).first().click();
    await page.locator('input[type="file"][multiple]').setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, color) });
    await expect(page.getByRole("img", { name: "Photo 1" })).toBeVisible();
  }

  test("the database refuses an end date before the start", async () => {
    const { url, anonKey } = localEnv();
    const { error } = await createClient(url, anonKey).rpc("create_event", {
      p_name: `Backwards ${Date.now()}`,
      p_event_date: "2026-12-13",
      p_event_end_date: "2026-12-11",
    });
    expect(error).not.toBeNull();
  });

  test("day rail filters by South African day; All days groups by day; feed has day cards", async ({ page }) => {
    const ev = await newEvent(`Festival ${Date.now()}`, "2026-12-11", "2026-12-13", { "2026-12-12": "The big day" });
    const rows = [
      photo(ev.id, "2026-12-11T10:00:00Z", "Fri morning"),
      photo(ev.id, "2026-12-11T21:30:00Z", "Fri 23:30"),
      photo(ev.id, "2026-12-11T22:30:00Z", "Sat 00:30"), // UTC Friday, SA Saturday
      photo(ev.id, "2026-12-12T12:00:00Z", "Sat noon"),
      photo(ev.id, "2026-12-13T12:00:00Z", "Sun noon"),
    ];
    expect((await service().from("photos").insert(rows)).error).toBeNull();
    const { data: saved } = await service().from("photos").select("guest_name, event_day").eq("event_id", ev.id);
    expect(saved?.find((r) => r.guest_name === "Sat 00:30")?.event_day).toBe("2026-12-12"); // the 0019 trigger

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.guestUrl);
    await expect(page.getByText("3 days · Fri 11 – Sun 13 Dec", { exact: true })).toBeVisible();
    await expect(tiles(page)).toHaveCount(5);
    await expect(page.locator('[data-day-section="2026-12-12"]')).toBeVisible(); // grouped by day

    await rail(page).getByRole("button", { name: /^Day 2, The big day/ }).click();
    await expect(tiles(page)).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 2, name: "The big day" })).toBeVisible();
    await expect(page.getByText("2 photos · 2 guests")).toBeVisible();

    await rail(page).getByRole("button", { name: /^Day 1, Day 1/ }).click();
    await expect(tiles(page)).toHaveCount(2);
    await rail(page).getByRole("button", { name: "All days" }).click();
    await expect(tiles(page)).toHaveCount(5);

    await page.getByRole("navigation", { name: "Album navigation" }).getByText("Feed").click();
    await expect(page.locator("[data-day-section] h3")).toHaveText(["Day 3", "The big day", "Day 1"]);
  });

  test("a one-day album shows no day rail", async ({ page }) => {
    const ev = await newEvent(`One day ${Date.now()}`, "2026-12-11", null);
    await service().from("photos").insert(photo(ev.id, "2026-12-11T10:00:00Z", "Someone"));
    await page.goto(ev.guestUrl);
    await expect(tiles(page)).toHaveCount(1);
    await expect(rail(page)).toHaveCount(0);
  });

  test("while the event is on, the album opens on today", async ({ page }) => {
    const today = todayInSA();
    const ev = await newEvent(`Live ${Date.now()}`, shift(today, -1), shift(today, 1), { [today]: "The big day" });
    await service().from("photos").insert([
      photo(ev.id, new Date(Date.now() - 60_000).toISOString(), "Now"),
      photo(ev.id, new Date(Date.now() - 36 * 3600_000).toISOString(), "Yesterday"),
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.guestUrl);
    await expect(page.getByText("Day 2 of 3 · happening now").first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "The big day" })).toBeVisible();
    await expect(tiles(page)).toHaveCount(1);
    await rail(page).getByRole("button", { name: "All days" }).click();
    await expect(tiles(page)).toHaveCount(2);
  });

  test("host turns a one-day event into three named days, one hidden", async ({ page }) => {
    const ev = await newEvent(`Becomes multi-day ${Date.now()}`, "2026-12-12", null);
    await page.goto(ev.hostUrl);
    await page.getByRole("button", { name: "Edit event" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Edit event" });
    await sheet.getByRole("radio", { name: "Several days" }).click();
    await sheet.locator('input[type="date"]').nth(0).fill("2026-12-11");
    await sheet.locator('input[type="date"]').nth(1).fill("2026-12-13");
    await expect(sheet.getByText(/Your album was one day, Sat 12/)).toBeVisible();
    await sheet.getByRole("textbox", { name: /Name for day 1/ }).fill("Welcome drinks");
    await sheet.getByRole("textbox", { name: /Name for day 2/ }).fill("The big day");
    await sheet.getByRole("switch", { name: "Show day 1 to guests" }).click();
    await sheet.getByRole("button", { name: /^Save/ }).click();
    await expect(sheet).toBeHidden();
    const { data } = await service().from("events").select("event_date, event_end_date, day_names, hidden_days").eq("id", ev.id).single();
    expect(data).toEqual({
      event_date: "2026-12-11",
      event_end_date: "2026-12-13",
      day_names: { "2026-12-11": "Welcome drinks", "2026-12-12": "The big day" },
      hidden_days: ["2026-12-11"],
    });
  });

  test("hidden day: guests don't see it or its files, the uploader sees their own, the host sees all", async ({ page, browser }) => {
    const today = todayInSA();
    const ev = await newEvent(`Hidden ${Date.now()}`, shift(today, -1), shift(today, 1));
    expect((await service().from("events").update({ hidden_days: [today] }).eq("id", ev.id)).error).toBeNull();
    await service().from("photos").insert(photo(ev.id, new Date(Date.now() - 36 * 3600_000).toISOString(), "Yesterday"));

    // A guest adds a photo today, a hidden day.
    await page.setViewportSize({ width: 390, height: 844 });
    const subscribed = waitForAlbumSubscription(page);
    await page.goto(ev.guestUrl);
    await subscribed;
    await expect(rail(page).getByRole("button", { name: /^Day 2/ })).toHaveCount(0);
    await stagePhoto(page, "#2266DD");
    await page.getByRole("button", { name: "Share photo" }).click();
    await expect(page.getByText(/is private for now/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Your photos from today")).toBeVisible();

    const { data: rows } = await service().from("photos").select("id").eq("event_id", ev.id).eq("event_day", today);
    expect(rows).toHaveLength(1);
    const hiddenId = rows![0].id as string;

    // The plain address is refused; the private one works; a wrong key doesn't.
    expect((await page.request.get(`${BASE}/photos/${hiddenId}`)).status()).toBe(404);
    const privateSrc = await page.locator(`img[src*="/photos/${hiddenId}/p/"]`).first().getAttribute("src");
    expect(privateSrc).toBeTruthy();
    expect((await page.request.get(new URL(privateSrc!, BASE).toString())).status()).toBe(200);
    expect((await page.request.get(`${BASE}/photos/${hiddenId}/p/${"x".repeat(32)}`)).status()).toBe(404);

    // Another guest sees only yesterday's photo.
    const other = await (await browser.newContext()).newPage();
    await other.goto(ev.guestUrl);
    await expect(tiles(other)).toHaveCount(1);
    await expect(other.locator(`[data-photo-id="${hiddenId}"]`)).toHaveCount(0);
    await expect(other.getByText("Your photos from today")).toHaveCount(0);

    // The host opens on today, sees the photo, and shows the day to guests.
    const host = await (await browser.newContext()).newPage();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.goto(ev.hostUrl);
    await expect(host.getByText("Hidden from guests")).toBeVisible();
    await expect(host.locator(`[data-photo-id="${hiddenId}"]`)).toHaveCount(1);
    await host.getByRole("button", { name: "Show to guests" }).click();
    await expect(host.getByText("Hidden from guests")).toHaveCount(0);
    await expect
      .poll(async () => (await service().from("events").select("hidden_days").eq("id", ev.id).single()).data?.hidden_days)
      .toEqual([]);
    expect((await page.request.get(`${BASE}/photos/${hiddenId}`)).status()).toBe(200);
  });

  test("host adds a photo to a chosen day and moves a photo to another day", async ({ page }) => {
    const ev = await newEvent(`Host days ${Date.now()}`, "2026-12-11", "2026-12-13", { "2026-12-12": "The big day" });
    const lateNight = photo(ev.id, "2026-12-12T22:15:00Z", "Night owl"); // 00:15 Sunday in SA
    await service().from("photos").insert(lateNight);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.hostUrl);

    await stagePhoto(page, "#22AA66");
    await page.getByRole("dialog", { name: "New photo" }).getByRole("radio", { name: /Day 1/ }).click();
    await page.getByRole("button", { name: "Share photo to Day 1" }).click();
    await expect(page.getByText("Shared to the album")).toBeVisible({ timeout: 30_000 });
    const { data: added } = await service().from("photos").select("event_day").eq("event_id", ev.id).neq("id", lateNight.id);
    expect(added).toEqual([{ event_day: "2026-12-11" }]);

    await page.locator(`[data-photo-id="${lateNight.id}"]`).click();
    await page.getByRole("button", { name: "Move to another day" }).click();
    const move = page.getByRole("dialog", { name: "Move to another day" });
    await expect(move.getByText(/Still part of Saturday night\?/)).toBeVisible();
    await move.getByRole("radio", { name: /The big day/ }).click();
    await move.getByRole("button", { name: "Move to The big day" }).click();
    await expect(page.getByText("Moved to The big day")).toBeVisible();
    const { data: moved } = await service().from("photos").select("event_day").eq("id", lateNight.id).single();
    expect(moved?.event_day).toBe("2026-12-12");
  });
});
