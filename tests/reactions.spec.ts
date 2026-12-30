import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { BASE, guestHash, localEnv, makeJpeg, waitForAlbumSubscription } from "./helpers";
import { COMMENT_MAX, cleanComment, likesLine, nextLikeCount, shortCount } from "../lib/reactions";
import { photoMatches } from "../lib/photoFilter";

// Likes & comments (0022). Rules always run; the end-to-end half needs the
// local stack and E2E_BASE_URL (see upload.spec.ts).

test.describe("rules", () => {
  test("comments are cleaned: plain text, one line, up to 300 characters", () => {
    expect(cleanComment("  So   lovely!\n\nWow ")).toBe("So lovely! Wow");
    expect(cleanComment("a\u0000b\u200bc")).toBe("a b c");
    expect(cleanComment("   ")).toBeNull();
    expect(cleanComment(42)).toBeNull();
    expect(cleanComment("x".repeat(COMMENT_MAX))).toHaveLength(COMMENT_MAX);
    expect(cleanComment("x".repeat(COMMENT_MAX + 1))).toBeNull();
    expect(cleanComment("🥂".repeat(COMMENT_MAX))).not.toBeNull(); // counted as characters, not UTF-16 units
  });

  test("likes line, counts and the Most loved filter", () => {
    expect(likesLine(0, false)).toBeNull();
    expect(likesLine(1, false)).toBe("1 like");
    expect(likesLine(14, false)).toBe("14 likes");
    expect(likesLine(1, true)).toBe("Liked by you");
    expect(likesLine(2, true)).toBe("Liked by you and 1 other");
    expect(likesLine(14, true)).toBe("Liked by you and 13 others");
    expect(nextLikeCount(3, false, true)).toBe(4);
    expect(nextLikeCount(3, true, false)).toBe(2);
    expect(nextLikeCount(0, true, false)).toBe(0);
    expect(nextLikeCount(3, true, true)).toBe(3);
    expect(shortCount(999)).toBe("999");
    expect(shortCount(1250)).toBe("1.2k");
    expect(shortCount(12_400)).toBe("12k");
    const photo = { prompt_id: null, tags: [], event_day: "2026-12-12", like_count: 0 };
    expect(photoMatches(photo, { loved: true })).toBe(false);
    expect(photoMatches({ ...photo, like_count: 2 }, { loved: true })).toBe(true);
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
    await service().from("events").update({ legacy_uncapped: true }).eq("id", row.id);
    return { id: row.id, hostUrl: `${BASE}/host/${row.id}?t=${row.host_token}`, guestUrl: `${BASE}/e/${row.id}` };
  }

  async function addPhoto(eventId: string, name: string, jpeg: Buffer, minutesAgo = 0) {
    const id = randomUUID();
    const path = `${eventId}/${id}.jpg`;
    await service().storage.from("event-photos").upload(path, jpeg, { contentType: "image/jpeg" });
    const { error } = await service()
      .from("photos")
      .insert({ id, event_id: eventId, storage_path: path, content_type: "image/jpeg", guest_name: name, guest_hash: guestHash(randomUUID()), created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString() });
    expect(error).toBeNull();
    return id;
  }

  async function openAs(page: Page, url: string, guestId?: string) {
    if (guestId) await page.addInitScript((id) => localStorage.setItem("snap-guest-id", id), guestId);
    await page.setViewportSize({ width: 390, height: 844 });
    const subscribed = waitForAlbumSubscription(page);
    await page.goto(url);
    await subscribed;
  }

  const feed = (page: Page) => page.getByRole("navigation", { name: "Album navigation" }).getByRole("button", { name: "Feed" }).click();
  const post = (page: Page, id: string) => page.locator(`article[data-photo-id="${id}"]`);

  test("likes: heart, double-tap, live for others, remembered, Most loved", async ({ page, browser }) => {
    const ev = await newEvent(`Likes ${Date.now()}`);
    const jpeg = await makeJpeg(page);
    const first = await addPhoto(ev.id, "Thandi", jpeg, 2);
    const second = await addPhoto(ev.id, "Sipho", jpeg, 1);
    const me = randomUUID();

    const host = await (await browser.newContext()).newPage();
    await openAs(host, ev.hostUrl);
    await openAs(page, ev.guestUrl, me);
    await feed(page);

    // Like Thandi's photo with the heart.
    await post(page, first).getByRole("button", { name: "Like photo, 0 likes" }).click();
    await expect(post(page, first).getByRole("button", { name: "Unlike photo, 1 like" })).toHaveAttribute("aria-pressed", "true");
    await expect(post(page, first).getByText("Liked by you")).toBeVisible();
    await expect.poll(async () => (await service().from("photos").select("like_count").eq("id", first).single()).data?.like_count).toBe(1);
    expect((await service().from("photo_likes").select("guest_hash").eq("photo_id", first)).data).toEqual([{ guest_hash: guestHash(me) }]);

    // The host sees it arrive live on the grid tile.
    await expect(host.locator(`[data-photo-id="${first}"]`)).toHaveAttribute("aria-label", /, 1 like$/);

    // Double-tap Sipho's photo: liked, and the viewer doesn't open.
    await post(page, second).getByRole("button", { name: /Double-tap to like/ }).dblclick();
    await expect(post(page, second).getByRole("button", { name: "Unlike photo, 1 like" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: /^Photo by/ })).toHaveCount(0);

    // Remembered after a reload (from the server, not the page).
    await page.reload();
    await feed(page);
    await expect(post(page, first).getByRole("button", { name: "Unlike photo, 1 like" })).toBeVisible();

    // Unlike from the full-screen viewer.
    await post(page, first).getByRole("button", { name: /Double-tap to like/ }).click();
    const viewer = page.getByRole("dialog", { name: /^Photo by Thandi/ });
    await viewer.getByRole("button", { name: "Unlike photo, 1 like" }).click();
    await expect(viewer.getByRole("button", { name: "Like photo, 0 likes" })).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await service().from("photos").select("like_count").eq("id", first).single()).data?.like_count).toBe(0);
    await viewer.getByRole("button", { name: "Close" }).click();

    // Most loved: only photos with likes.
    await host.reload();
    await host.getByRole("button", { name: "Show most loved photos" }).click();
    await expect(host.getByText("Showing Most loved")).toBeVisible();
    await expect(host.locator("[data-photo-id]")).toHaveCount(1);
    await expect(host.locator(`[data-photo-id="${second}"]`)).toBeVisible();
  });

  test("comments: post, live count, rate limit, delete own, host removes any, blocked guests can't", async ({ page, browser }) => {
    const ev = await newEvent(`Comments ${Date.now()}`);
    const photo = await addPhoto(ev.id, "Thandi", await makeJpeg(page));
    const me = randomUUID();

    const host = await (await browser.newContext()).newPage();
    await openAs(host, ev.hostUrl);
    await openAs(page, ev.guestUrl, me);
    await feed(page);

    await post(page, photo).getByRole("button", { name: "Comment" }).click();
    const sheet = page.getByRole("dialog", { name: /^Comments/ });
    await expect(sheet.getByText("No comments yet")).toBeVisible();
    await sheet.getByLabel("Your name").fill("Lerato");
    await sheet.getByLabel("Add a comment").fill("  Gorgeous   photo! ");
    await sheet.getByRole("button", { name: "Post" }).click();
    await expect(sheet.getByText("Gorgeous photo!")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Comments · 1" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Delete my comment" })).toBeVisible();
    // The name is remembered for next time.
    await expect(sheet.getByText("Commenting as")).toContainText("Lerato");

    // Too quick: one comment every few seconds.
    await sheet.getByRole("button", { name: "Comment fire" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Slow down");

    const { data: rows } = await service().from("photo_comments").select("guest_name, body, guest_hash, by_host").eq("photo_id", photo);
    expect(rows).toEqual([{ guest_name: "Lerato", body: "Gorgeous photo!", guest_hash: guestHash(me), by_host: false }]);

    // The host's feed shows the count live; open it from the viewer.
    await feed(host);
    await expect(post(host, photo).getByRole("button", { name: "View 1 comment" })).toBeVisible();
    await post(host, photo).getByRole("button", { name: /Double-tap to like/ }).click();
    await host.getByRole("dialog", { name: /^Photo by Thandi/ }).getByRole("button", { name: "Comments, 1" }).click();
    const hostSheet = host.getByRole("dialog", { name: /^Comments/ });
    await expect(hostSheet.getByText("you can remove any comment")).toBeVisible();
    await expect(hostSheet.getByText("Gorgeous photo!")).toBeVisible();
    // The guest's browser hash never reaches the page.
    expect(await host.content()).not.toContain(guestHash(me));

    // The host replies (as Host), then removes the guest's comment.
    await hostSheet.getByLabel("Add a comment").fill("Thank you!");
    await hostSheet.getByRole("button", { name: "Post" }).click();
    await expect(hostSheet.getByText("Thank you!")).toBeVisible();
    await hostSheet.getByRole("button", { name: "Remove comment by Lerato" }).click();
    await expect(hostSheet.getByText("Gorgeous photo!")).toHaveCount(0);
    await expect.poll(async () => (await service().from("photo_comments").select("body").eq("photo_id", photo)).data).toEqual([{ body: "Thank you!" }]);

    // The guest's open sheet catches up live; they can't remove the host's.
    await expect(sheet.getByText("Thank you!")).toBeVisible();
    await expect(sheet.getByText("Gorgeous photo!")).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: /Remove comment|Delete my comment/ })).toHaveCount(0);

    // Blocked from posting: no comments either.
    await service().from("blocked_guests").insert({ event_id: ev.id, guest_hash: guestHash(me), label: "Lerato" });
    await page.waitForTimeout(5_200); // past the 5-second gap, so the block is what stops it
    await sheet.getByLabel("Add a comment").fill("Let me in");
    await sheet.getByRole("button", { name: "Post" }).click();
    await expect(sheet.getByRole("alert")).toContainText("turned off posting from this phone");
  });

  test("closed album: the host can read comments, not like or comment", async ({ page }) => {
    const ev = await newEvent(`Closed reactions ${Date.now()}`);
    const photo = await addPhoto(ev.id, "Thandi", await makeJpeg(page));
    await service().from("photo_comments").insert({ photo_id: photo, event_id: ev.id, guest_name: "Ayesha", body: "Best night", guest_hash: guestHash(randomUUID()) });
    await service().from("events").update({ legacy_uncapped: false, expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", ev.id);

    await openAs(page, ev.hostUrl);
    await feed(page);
    await expect(post(page, photo).getByRole("button", { name: "Like photo, 0 likes" })).toBeDisabled();
    await post(page, photo).getByRole("button", { name: "View 1 comment" }).click();
    const sheet = page.getByRole("dialog", { name: /^Comments/ });
    await expect(sheet.getByText("Best night")).toBeVisible();
    await expect(sheet.getByText("new comments are off")).toBeVisible();
    await expect(sheet.getByLabel("Add a comment")).toHaveCount(0);
  });
});
