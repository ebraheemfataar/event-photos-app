import { servePhoto } from "@/lib/servePhoto";
import { isPrivateKey } from "@/lib/privatePhoto";

// Private address for a photo on a day the host hid from guests (0019):
// /photos/<id>/p/<key>. Only the host and the photo's uploader are given the
// key (lib/privatePhoto.ts). Also works for visible photos.

export async function GET(_request: Request, ctx: RouteContext<"/photos/[photoId]/p/[key]">) {
  const { photoId, key } = await ctx.params;
  if (!isPrivateKey(photoId, key)) return new Response("Not found", { status: 404 });
  return servePhoto(photoId, "full", true);
}
