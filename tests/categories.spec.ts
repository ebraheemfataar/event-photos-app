import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { BASE, localEnv, makeJpeg, waitForAlbumSubscription } from "./helpers";
import { categoriesFor, categoryLookup, starterCategories, validateCategories, MAX_CATEGORIES } from "../lib/categories";
import { PROMPTS } from "../lib/prompts";
import { MAX_HASHTAGS, normalizeTag, pickTags, starterHashtags, tagsFor, validateHashtags } from "../lib/tags";

// Photo categories + hashtags (Feedback round 1, migration 0017).
// The first group is pure and always runs; the end-to-end group needs the
// local stack (see upload.spec.ts) and E2E_BASE_URL.

test.describe("rules", () => {
  test("which categories an album offers", () => {
    expect(categoriesFor({ categories: null, classic_categories: true, event_type: "wedding" })).toEqual(PROMPTS);
    const wedding = categoriesFor({ categories: null, classic_categories: false, event_type: "wedding" });
    expect(wedding.map((c) => c.id)).toContain("speeches");
    expect(categoriesFor({ categories: null, classic_categories: false, event_type: "corporate" }).map((c) => c.id)).toContain("our-stand");
    expect(categoriesFor({ categories: null, classic_categories: false, event_type: null })).toEqual(PROMPTS);
    const own = [{ id: "c-abc", emoji: "🎈", label: "Balloons" }];
    expect(categoriesFor({ categories: own, classic_categories: true, event_type: "wedding" })).toEqual(own);
    expect(categoriesFor({ categories: [], classic_categories: false, event_type: "wedding" })).toEqual([]);
  });

  test("starter sets only use library categories, within the limit", () => {
    for (const type of ["wedding", "engagement", "birthday", "baby_shower", "graduation", "corporate", "party", "other"] as const) {
      const set = starterCategories(type);
      expect(set.length).toBeGreaterThan(0);
      expect(set.length).toBeLessThanOrEqual(MAX_CATEGORIES);
      expect(validateCategories(set).ok).toBe(true);
    }
  });

  test("a removed category still displays on old photos", () => {
    const lookup = categoryLookup([{ id: "c-x", emoji: "🎈", label: "Balloons" }]);
    expect(lookup("c-x")?.label).toBe("Balloons");
    expect(lookup("dance-floor")?.label).toBe("Dance floor moment"); // library fallback
    expect(lookup("c-gone")).toBeUndefined();
    expect(lookup(null)).toBeUndefined();
  });

  test("category list validation", () => {
    const ok = validateCategories([{ id: "c-1", emoji: "🎈", label: "  Balloons   and  cake " }]);
    expect(ok).toEqual({ ok: true, value: [{ id: "c-1", emoji: "🎈", label: "Balloons and cake" }] });
    expect(validateCategories("nope").ok).toBe(false);
    expect(validateCategories([{ id: "Bad Id", emoji: "🎈", label: "x" }]).ok).toBe(false);
    expect(validateCategories([{ id: "c-1", emoji: "🎈", label: "" }]).ok).toBe(false);
    expect(validateCategories([{ id: "c-1", emoji: "ab", label: "Letters as emoji" }]).ok).toBe(false);
    expect(validateCategories([{ id: "c-1", emoji: "🎈", label: "x".repeat(31) }]).ok).toBe(false);
    expect(validateCategories([{ id: "c-1", emoji: "🎈", label: "Same" }, { id: "c-2", emoji: "🎉", label: "same" }]).ok).toBe(false);
    const many = Array.from({ length: MAX_CATEGORIES + 1 }, (_, i) => ({ id: `c-${i}`, emoji: "🎈", label: `Cat ${i}` }));
    expect(validateCategories(many).ok).toBe(false);
    expect(validateCategories([{ id: "c-1", emoji: "👨‍👩‍👧", label: "Family" }]).ok).toBe(true);
  });

  test("which hashtags an album offers", () => {
    expect(tagsFor({ hashtags: null, classic_categories: true, event_type: "wedding" })).toEqual([]);
    expect(tagsFor({ hashtags: null, classic_categories: false, event_type: "wedding" })).toContain("TeamBride");
    expect(tagsFor({ hashtags: null, classic_categories: false, event_type: "corporate" })).toContain("Clients");
    expect(tagsFor({ hashtags: ["Mine"], classic_categories: true, event_type: "wedding" })).toEqual(["Mine"]);
    for (const t of ["wedding", "birthday", "corporate", "other"] as const) expect(validateHashtags(starterHashtags(t)).ok).toBe(true);
  });

  test("guests can only add the album's hashtags", () => {
    const allowed = ["TeamBride", "TeamGroom", "Family"];
    expect(pickTags(["teambride", "#FAMILY", "TeamBride"], allowed)).toEqual(["TeamBride", "Family"]);
    expect(pickTags(["Hacked", "<script>"], allowed)).toEqual([]);
    expect(pickTags("TeamBride", allowed)).toEqual([]); // must be a list
    expect(pickTags(["a", "b", "c", "d", "e", "f"], ["a", "b", "c", "d", "e", "f"])).toHaveLength(5);
  });

  test("host hashtag list validation", () => {
    expect(normalizeTag("#Team-Bride!")).toBe("TeamBride");
    expect(normalizeTag("!!!")).toBeNull();
    expect(validateHashtags(["#TeamBride", "Ünïcödé"])).toEqual({ ok: true, value: ["TeamBride", "Ünïcödé"] });
    expect(validateHashtags(["Family", "family"]).ok).toBe(false);
    expect(validateHashtags(["!!!"]).ok).toBe(false);
    expect(validateHashtags(Array.from({ length: MAX_HASHTAGS + 1 }, (_, i) => `t${i}`)).ok).toBe(false);
    expect(validateHashtags("nope").ok).toBe(false);
  });
});

test.describe("end-to-end", () => {
  test.skip(!BASE, "set E2E_BASE_URL to run end-to-end tests");

  function service() {
    const { url, serviceKey } = localEnv();
    return createClient(url, serviceKey);
  }

  async function newEvent(name: string, eventType = "wedding") {
    const { url, anonKey } = localEnv();
    const { data, error } = await createClient(url, anonKey).rpc("create_event", { p_name: name, p_event_type: eventType });
    expect(error).toBeNull();
    const row = (data as { id: string; host_token: string }[])[0];
    return { id: row.id, hostUrl: `${BASE}/host/${row.id}?t=${row.host_token}`, guestUrl: `${BASE}/e/${row.id}` };
  }

  test("a new wedding album offers the wedding categories; an upload keeps its category and tags", async ({ page }) => {
    const ev = await newEvent(`Categories ${Date.now()}`);
    await page.setViewportSize({ width: 390, height: 844 });
    const subscribed = waitForAlbumSubscription(page);
    await page.goto(ev.guestUrl);
    await subscribed;

    await page.getByRole("button", { name: "Add photos" }).first().click();
    const sheet = page.getByRole("dialog", { name: "New photo" });
    await sheet.locator('input[type="file"][multiple]').setInputFiles({ name: "c.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page) });
    await expect(sheet.getByRole("button", { name: "Speeches" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Dance floor moment" })).toBeVisible(); // in the wedding set too
    await sheet.getByRole("button", { name: "Speeches" }).click();
    // Hashtags are chips from the album's list (wedding starters), not typed.
    await expect(sheet.getByRole("textbox", { name: /tag/i })).toHaveCount(0);
    await sheet.getByRole("button", { name: "#TeamBride" }).click();
    await sheet.getByRole("button", { name: "#Family" }).click();
    await expect(sheet.getByRole("button", { name: "#TeamBride" })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "Share photo" }).click();
    await expect(page.getByText("Shared to the album")).toBeVisible({ timeout: 30_000 });

    const { data } = await service().from("photos").select("prompt_id, tags").eq("event_id", ev.id);
    expect(data).toEqual([{ prompt_id: "speeches", tags: ["TeamBride", "Family"] }]);

    // Live: the filter circle and the tag chip appear without a reload.
    await expect(page.getByRole("button", { name: "Show Speeches photos" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("navigation", { name: "Filter by hashtag" }).getByRole("button", { name: "#TeamBride" })).toBeVisible();
  });

  test("a corporate album offers the corporate starter set", async ({ page }) => {
    const ev = await newEvent(`Bad category ${Date.now()}`, "corporate");
    await page.goto(ev.guestUrl);
    await page.getByRole("button", { name: "Add photos" }).first().click();
    const sheet = page.getByRole("dialog", { name: "New photo" });
    // The corporate set has no wedding categories.
    await expect(sheet.getByRole("button", { name: "Speeches" })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Our stand" })).toBeVisible();
  });

  test("filters by category and hashtag across every page, not just the loaded one", async ({ page }) => {
    const ev = await newEvent(`Filter ${Date.now()}`);
    const base = Date.now();
    // 90 photos: the newest 75 are plain; 15 older ones (past the first page
    // of 60) have a category and a tag.
    const rows = Array.from({ length: 90 }, (_, i) => ({
      id: randomUUID(),
      event_id: ev.id,
      storage_path: "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1600&q=80",
      content_type: "image/jpeg",
      guest_name: `Guest ${i}`,
      prompt_id: i >= 75 ? "speeches" : null,
      tags: i >= 75 ? ["Family"] : [],
      created_at: new Date(base - i * 1000).toISOString(),
    }));
    expect((await service().from("photos").insert(rows)).error).toBeNull();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.guestUrl);
    const tiles = page.locator("[data-photo-id]");
    await expect(tiles).toHaveCount(60);

    // The circle and chip exist although none of those photos are loaded yet.
    await page.getByRole("button", { name: "Show Speeches photos" }).click();
    await expect(tiles).toHaveCount(15);
    await expect(page.getByText("Showing")).toContainText("Speeches");

    await page.getByRole("navigation", { name: "Filter by hashtag" }).getByRole("button", { name: "#Family" }).click();
    await expect(tiles).toHaveCount(15);

    await page.getByRole("button", { name: "Show all", exact: true }).click();
    await expect(tiles).toHaveCount(60);
  });

  test("edit a photo's category and hashtags after sharing: host any photo; guests not others'", async ({ page, browser }) => {
    const ev = await newEvent(`Edit photo ${Date.now()}`);
    const photoId = randomUUID();
    const insert = await service().from("photos").insert({
      id: photoId,
      event_id: ev.id,
      storage_path: "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1600&q=80",
      content_type: "image/jpeg",
      guest_name: "Someone",
    });
    expect(insert.error).toBeNull();

    // A guest can't edit someone else's photo: no pencil.
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(ev.guestUrl);
    await guest.locator("[data-photo-id]").first().click();
    await expect(guest.getByRole("button", { name: "Edit category and hashtags" })).toHaveCount(0);

    // The host edits it from the viewer.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.hostUrl);
    await page.locator("[data-photo-id]").first().click();
    await page.getByRole("button", { name: "Edit category and hashtags" }).click();
    const sheet = page.getByRole("dialog", { name: "Edit photo" });
    await sheet.getByRole("button", { name: "Speeches" }).click();
    await sheet.getByRole("button", { name: "#Family" }).click();
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Photo updated")).toBeVisible();
    // The caption under the photo shows the change straight away.
    await expect(page.getByRole("dialog", { name: /Photo by Someone/ }).getByText("#Family", { exact: true })).toBeVisible();

    const { data } = await service().from("photos").select("prompt_id, tags").eq("id", photoId).single();
    expect(data).toEqual({ prompt_id: "speeches", tags: ["Family"] });
  });

  test("host edits categories: custom ones show up for guests", async ({ page, browser }) => {
    const ev = await newEvent(`Edit categories ${Date.now()}`, "corporate");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ev.hostUrl);
    await page.getByRole("button", { name: "Edit event" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Edit event" });
    await sheet.getByRole("button", { name: "Remove Keynote" }).click();
    await sheet.getByLabel("Emoji for a new category").fill("🍰");
    await sheet.getByLabel("New category name").fill("Cake sale");
    await sheet.getByRole("button", { name: "Add category" }).click();
    // Hashtags: drop a starter one, add the host's own.
    await sheet.getByRole("button", { name: "Remove #Clients" }).click();
    await sheet.getByLabel("New hashtag").fill("#Cake-Sale!");
    await sheet.getByRole("button", { name: "Add hashtag" }).click();
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Event details saved")).toBeVisible();

    const { data } = await service().from("events").select("categories, hashtags").eq("id", ev.id).single();
    const ids = (data!.categories as { id: string; label: string }[]).map((c) => c.label);
    expect(ids).toContain("Cake sale");
    expect(ids).not.toContain("Keynote");
    expect(data!.hashtags).toEqual(["Team", "Speakers", "Guests", "Highlights", "Partners", "CakeSale"]);

    const guest = await (await browser.newContext()).newPage();
    await guest.goto(ev.guestUrl);
    await guest.getByRole("button", { name: "Add photos" }).first().click();
    const upload = guest.getByRole("dialog", { name: "New photo" });
    await expect(upload.getByRole("button", { name: "Cake sale" })).toBeVisible();
    await expect(upload.getByRole("button", { name: "Keynote" })).toHaveCount(0);
    await expect(upload.getByRole("button", { name: "#CakeSale" })).toBeVisible();
    await expect(upload.getByRole("button", { name: "#Clients" })).toHaveCount(0);
  });
});
