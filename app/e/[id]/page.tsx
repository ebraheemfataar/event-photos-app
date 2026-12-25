import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eventShowsBadge, getEvent } from "@/lib/data";
import { loadAlbum } from "@/lib/albumView";
import { formatEventDate } from "@/lib/eventDetails";
import PhotoGallery from "@/components/PhotoGallery";
import AlbumClosed from "@/components/AlbumClosed";
import { isExpired } from "@/lib/plans";

// Title/description for the link preview (the card image is
// opengraph-image.tsx). Albums are private-by-link, so never indexed.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const event = await getEvent(id);
  const robots = { index: false, follow: false };
  if (!event || !event.is_active) return { title: "Album not found · Snap & Share", robots };
  if (isExpired(event.expires_at)) return { title: `${event.name} has closed · Snap & Share`, robots };
  const description =
    [formatEventDate(event.event_date, event.event_end_date), event.note || "Add your photos to the shared album: no app, no login."]
      .filter(Boolean)
      .join(" · ");
  const title = `${event.name} · Snap & Share`;
  return { title, description, robots, openGraph: { title, description, type: "website" } };
}

export default async function GuestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const event = await getEvent(id);
  if (!event || !event.is_active) notFound();
  // Closed (grace period before deletion): guests see nothing of it.
  if (isExpired(event.expires_at)) return <AlbumClosed name={event.name} />;

  const [album, showBadge] = await Promise.all([loadAlbum(event, false), eventShowsBadge(event)]);

  return (
    <PhotoGallery
      event={event}
      initialPhotos={album.photos}
      initialStats={album.stats}
      initialFacets={album.facets}
      initialFilter={album.filter}
      mode="guest"
      showBadge={showBadge}
    />
  );
}
