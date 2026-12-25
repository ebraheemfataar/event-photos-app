import { downloadZip } from "client-zip";
import { createServiceClient } from "@/lib/supabase/server";
import { getEvent, isEventHost } from "@/lib/data";
import { planDownload } from "@/lib/albumDownload";
import { zipFileName } from "@/lib/albumZip";

// "Download all photos" for the host: /host/<id>/download?t=<host token>&part=N.
// Streams a ZIP built on the fly, one photo at a time from the private
// bucket, so nothing extra is stored and memory stays at a few photos.
// Photos are stored as-is (no recompression; JPEGs don't shrink anyway).
// Albums over ZIP_PART_SIZE photos download in parts (lib/albumZip.ts) so
// each part finishes well inside the time limit.
//
// When every file's size is known the exact ZIP size is sent as
// Content-Length, so the browser shows real progress and time left. `dl`
// (a random id from the sheet) comes back as a short-lived cookie the
// moment the download starts, so the sheet can say "Download started".

export const maxDuration = 300;

const DL_ID = /^[a-z0-9]{8,32}$/;

export async function GET(request: Request, ctx: RouteContext<"/host/[id]/download">) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const token = url.searchParams.get("t");
  if (!(await isEventHost(id, token))) return new Response("Not found", { status: 404 });

  const event = await getEvent(id);
  if (!event) return new Response("Not found", { status: 404 });

  const plan = await planDownload(event);
  const part = plan.parts.find((p) => String(p.part) === (url.searchParams.get("part") ?? "1"));
  if (!part) return new Response("No photos to download", { status: 404 });

  const chosen = plan.photos.slice(part.from, part.to);
  const names = plan.names.slice(part.from, part.to);
  const sizes = plan.sizes.slice(part.from, part.to);
  const exact = part.bytes !== null;
  const storage = createServiceClient().storage.from("event-photos");

  // Fetch a few photos ahead while the current one streams (round trips to
  // storage dominate); at most AHEAD photos are held in memory. One retry.
  const AHEAD = 4;
  const fetchOnce = (i: number) => storage.download(chosen[i].storage_path).then((r) => r.data, () => null);
  const fetchAt = async (i: number) => (await fetchOnce(i)) ?? (await fetchOnce(i));

  async function* entries() {
    let missing = 0;
    const pending: Promise<Blob | null>[] = [];
    for (let i = 0; i < Math.min(AHEAD, chosen.length); i++) pending.push(fetchAt(i));
    for (let i = 0; i < chosen.length; i++) {
      if (request.signal.aborted) return;
      const data = await pending.shift()!;
      if (i + AHEAD < chosen.length) pending.push(fetchAt(i + AHEAD));
      if (!data || (exact && data.size !== sizes[i])) {
        // With a promised size the ZIP can't skip a photo: fail the download
        // (the browser shows it failed) so the host can try again.
        if (exact) throw new Error("A photo couldn't be read");
        missing++;
        continue;
      }
      yield { name: names[i], input: data, lastModified: new Date(chosen[i].created_at) };
    }
    if (missing > 0) {
      yield {
        name: "Some photos are missing.txt",
        input: `${missing === 1 ? "1 photo" : `${missing} photos`} couldn't be read while this ZIP was made. Try downloading again; if it keeps happening, contact support.\n`,
        lastModified: new Date(),
      };
    }
  }

  const fileName = zipFileName(event.name, part.part, plan.parts.length);
  const zip = downloadZip(entries(), exact ? { length: part.bytes! } : undefined);
  const headers = new Headers({
    "Content-Type": "application/zip",
    // ASCII fallback plus the real (UTF-8) name for modern browsers.
    "Content-Disposition": `attachment; filename="${fileName.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
  });
  if (exact) headers.set("Content-Length", String(part.bytes));
  const dl = url.searchParams.get("dl");
  if (dl && DL_ID.test(dl)) headers.append("Set-Cookie", `snap-dl-${dl}=1; Path=/; Max-Age=120; SameSite=Lax`);
  return new Response(zip.body, { headers });
}
