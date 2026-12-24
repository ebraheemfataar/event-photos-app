import { servePhoto } from "@/lib/servePhoto";
import { isPrivateKey } from "@/lib/privatePhoto";

// Grid thumbnail at a photo's private address (see ../route.ts).

export async function GET(_request: Request, ctx: RouteContext<"/photos/[photoId]/p/[key]/thumb">) {
  const { photoId, key } = await ctx.params;
  if (!isPrivateKey(photoId, key)) return new Response("Not found", { status: 404 });
  return servePhoto(photoId, "thumb", true);
}
