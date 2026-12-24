import { servePhoto } from "@/lib/servePhoto";

// A photo at its plain address (see lib/servePhoto.ts). Photos on days the
// host hid from guests 404 here; they have a private address instead.

export async function GET(_request: Request, ctx: RouteContext<"/photos/[photoId]">) {
  const { photoId } = await ctx.params;
  return servePhoto(photoId, "full", false);
}
