import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { BASE, localEnv, makeJpeg } from "./helpers";
import { safeFileName, zipEntryNames, zipFileName, zipPartCount, zipPartRange, ZIP_PART_SIZE, type ZipPhoto } from "../lib/albumZip";

// "Download all photos" (host ZIP, app/host/[id]/download). Naming and
// splitting rules always run; the end-to-end half needs the local stack
// and E2E_BASE_URL (see upload.spec.ts).

const p = (created_at: string, guest_name: string | null, extra: Partial<ZipPhoto> = {}): ZipPhoto => ({
  id: randomUUID(),
  storage_path: "x",
  content_type: "image/jpeg",
  guest_name,
  created_at,
  event_day: null,
  ...extra,
});

test.describe("rules", () => {
  test("big albums split into parts", () => {
    expect(ZIP_PART_SIZE).toBe(500);
    expect(zipPartCount(0)).toBe(0);
    expect(zipPartCount(1)).toBe(1);
    expect(zipPartCount(500)).toBe(1);
    expect(zipPartCount(501)).toBe(2);
    expect(zipPartCount(2000)).toBe(4);
    expect(zipPartRange(1, 1200)).toEqual({ from: 0, to: 500 });
    expect(zipPartRange(3, 1200)).toEqual({ from: 1000, to: 1200 });
    expect(zipPartRange(4, 1200)).toBeNull();
    expect(zipPartRange(0, 1200)).toBeNull();
    expect(zipPartRange(1.5, 1200)).toBeNull();
    expect(zipPartRange(1, 0)).toBeNull();
  });

  test("file names are safe everywhere", () => {
    expect(safeFileName('  a/b\\c:d*e?"f<g>h|i  ')).toBe("a b c d e f g h i");
    expect(safeFileName("..hidden")).toBe("hidden");
    expect(safeFileName("trailing dots...")).toBe("trailing dots");
    expect(safeFileName("x".repeat(100))).toHaveLength(60);
    expect(zipFileName("Lerato & Sam", 1, 1)).toBe("Lerato & Sam - photos.zip");
    expect(zipFileName("Lerato & Sam", 2, 3)).toBe("Lerato & Sam - photos (part 2 of 3).zip");
    expect(zipFileName("///", 1, 1)).toBe("Snap & Share album - photos.zip");
  });

  test("entries are named by SA time and guest, with folders per day", () => {
    const oneDay = { name: "Party", event_date: "2026-12-11" };
    expect(
      zipEntryNames(oneDay, [
        p("2026-12-11T19:40:00Z", "Thandi"),
        p("2026-12-11T19:40:30Z", "Thandi"),
        p("2026-12-11T20:00:00Z", null, { content_type: "image/gif" }),
        p("2026-12-11T20:05:00Z", "a/b", { content_type: "image/png" }),
      ])
    ).toEqual(["2026-12-11 21.40 - Thandi.jpg", "2026-12-11 21.40 - Thandi (2).jpg", "2026-12-11 22.00.gif", "2026-12-11 22.05 - a b.png"]);

    const multi = { name: "Wedding", event_date: "2026-12-11", event_end_date: "2026-12-13", day_names: { "2026-12-12": "The big day" } };
    expect(
      zipEntryNames(multi, [
        p("2026-12-11T10:00:00Z", "A", { event_day: "2026-12-11" }),
        p("2026-12-12T22:15:00Z", "B", { event_day: "2026-12-12" }), // moved back to Saturday by the host
        p("2026-12-10T10:00:00Z", "C", { event_day: "2026-12-10" }), // before the event
      ])
    ).toEqual(["Day 1 - Fri 11 Dec/2026-12-11 12.00 - A.jpg", "Day 2 - The big day/2026-12-13 00.15 - B.jpg", "2026-12-10/2026-12-10 12.00 - C.jpg"]);
  });
});

test.describe("end-to-end", () => {
  test.skip(!BASE, "set E2E_BASE_URL to run end-to-end tests");

  async function albumWithPhotos(jpegs: Buffer[]) {
    const { url, anonKey, serviceKey } = localEnv();
    const { data, error } = await createClient(url, anonKey).rpc("create_event", {
      p_name: `Zip: Lerato & Sam ${Date.now()}`,
      p_event_type: "wedding",
      p_event_date: "2026-12-11",
      p_event_end_date: "2026-12-12",
      p_day_names: { "2026-12-12": "The big day" },
    });
    expect(error).toBeNull();
    const ev = (data as { id: string; host_token: string }[])[0];
    const service = createClient(url, serviceKey);
    const times = ["2026-12-11T10:00:00Z", "2026-12-12T10:00:00Z"];
    for (let i = 0; i < jpegs.length; i++) {
      const id = randomUUID();
      const path = `${ev.id}/${id}.jpg`;
      expect((await service.storage.from("event-photos").upload(path, jpegs[i], { contentType: "image/jpeg" })).error).toBeNull();
      expect(
        (await service.from("photos").insert({ id, event_id: ev.id, storage_path: path, content_type: "image/jpeg", guest_name: `Guest ${i + 1}`, created_at: times[i] }))
          .error
      ).toBeNull();
    }
    // Hide day 2: the host's ZIP still includes it.
    await service.from("events").update({ hidden_days: ["2026-12-12"] }).eq("id", ev.id);
    return ev;
  }

  test("the host downloads every photo as a ZIP; others get nothing", async ({ page, request }) => {
    const jpegs = [await makeJpeg(page, "#FF5A1F"), await makeJpeg(page, "#2266DD")];
    const ev = await albumWithPhotos(jpegs);

    const res = await request.get(`${BASE}/host/${ev.id}/download?t=${ev.host_token}&part=1`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("application/zip");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["content-disposition"]).toContain("attachment;");
    expect(res.headers()["content-disposition"]).toContain(encodeURIComponent("photos.zip"));
    const zip = await res.body();
    // The exact size is sent up front, so the browser can show real progress.
    expect(Number(res.headers()["content-length"])).toBe(zip.length);
    expect(zip.subarray(0, 4).toString("binary")).toBe("PK\u0003\u0004");
    expect(zip.includes(Buffer.from("Day 1 - Fri 11 Dec/2026-12-11 12.00 - Guest 1.jpg"))).toBe(true);
    expect(zip.includes(Buffer.from("Day 2 - The big day/2026-12-12 12.00 - Guest 2.jpg"))).toBe(true);
    // Stored, not recompressed: the photo bytes are in the ZIP as-is.
    expect(zip.includes(jpegs[0])).toBe(true);
    expect(zip.includes(jpegs[1])).toBe(true);

    expect((await request.get(`${BASE}/host/${ev.id}/download?t=${randomUUID()}`)).status()).toBe(404);
    expect((await request.get(`${BASE}/host/${ev.id}/download`)).status()).toBe(404);
    expect((await request.get(`${BASE}/host/${ev.id}/download?t=${ev.host_token}&part=2`)).status()).toBe(404);

    // Host page: card → sheet → download.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/host/${ev.id}?t=${ev.host_token}`);
    await page.getByRole("button", { name: /Download all photos/ }).click();
    const sheet = page.getByRole("dialog", { name: "Download all photos" });
    await expect(sheet.getByText("in a folder per day")).toBeVisible();
    await expect(sheet.getByText("Includes days hidden from guests.")).toBeVisible();
    await expect(sheet.getByText(/^\d+ KB$/)).toBeVisible(); // the size, once worked out
    const [download] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("button", { name: "Download all photos" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^Zip Lerato & Sam \d+ - photos\.zip$/);
    await expect(sheet.getByText("Download started")).toBeVisible();
    await expect(sheet.getByText("Your browser shows the progress.")).toBeVisible();
    expect(await download.failure()).toBeNull();

    // Coming back later, this device remembers it.
    await page.reload();
    await page.getByRole("button", { name: /Download all photos/ }).click();
    await expect(sheet.getByText(/downloaded today \d\d:\d\d/)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Download again all photos" })).toBeVisible();

    // Guests never see it.
    await page.goto(`${BASE}/e/${ev.id}`);
    await expect(page.locator("[data-photo-id]").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Download all photos/ })).toHaveCount(0);
  });
});
