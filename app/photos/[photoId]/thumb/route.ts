import { servePhoto } from "@/lib/servePhoto";

// The small grid copy of a photo (0014): same access rule as the full photo;
// 404 when there's no thumbnail (the grid only asks when there is one).

export async function GET(_request: Request, ctx: RouteContext<"/photos/[photoId]/thumb">) {
  const { photoId } = await ctx.params;
  return servePhoto(photoId, "thumb", false);
}
