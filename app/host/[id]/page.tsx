import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { eventShowsBadge, getAddOns, getEvent, getHostEmailHint, getPlanStatus, getPlans, isEventHost } from "@/lib/data";
import { loadAlbum } from "@/lib/albumView";
import PhotoGallery from "@/components/PhotoGallery";
import AlbumClosed from "@/components/AlbumClosed";
import { isExpired } from "@/lib/plans";
import { payfastConfig } from "@/lib/payments/config";

// Host links carry the token: keep them out of search engines.
export const metadata: Metadata = {
  title: "Your album · Snap & Share",
  robots: { index: false, follow: false },
};

export default async function HostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string; upgrade?: string; download?: string; keep?: string }>;
}) {
  const { id } = await params;
  const { t, upgrade, download, keep } = await searchParams;

  const event = await getEvent(id);
  if (!event) notFound();

  // The token is checked in the database (is_event_host, 0003) and never read
  // back; non-uuids are rejected without a call.
  const isHost = await isEventHost(event.id, t);
  if (!isHost && isExpired(event.expires_at)) return <AlbumClosed name={event.name} />;

  const headersList = await headers();
  const host = headersList.get("host");
  const isLocalHost = host?.startsWith("localhost") || host?.startsWith("127.0.0.1");
  const protocol =
    headersList.get("x-forwarded-proto") ?? (isLocalHost ? "http" : "https");
  const guestUrl = host ? `${protocol}://${host}/e/${event.id}` : "";

  const [album, planStatus, plans, addOns, showBadge, hostEmailHint] = await Promise.all([
    loadAlbum(event, isHost),
    isHost ? getPlanStatus(event) : null,
    isHost ? getPlans() : [],
    isHost ? getAddOns() : [],
    eventShowsBadge(event),
    isHost ? getHostEmailHint(event.id) : null,
  ]);

  return (
    <PhotoGallery
      event={event}
      initialPhotos={album.photos}
      initialStats={album.stats}
      initialFacets={album.facets}
      initialFilter={album.filter}
      mode={isHost ? "host" : "viewer"}
      guestUrl={guestUrl}
      hostToken={isHost ? t : undefined}
      planStatus={planStatus}
      showBadge={showBadge}
      paymentsEnabled={isHost && payfastConfig() !== null}
      initialUpgrade={isHost && typeof upgrade === "string" && /^[a-z_]{1,20}$/.test(upgrade) ? upgrade : null}
      plans={plans}
      addOns={addOns}
      hostEmailHint={hostEmailHint}
      initialSheet={!isHost ? null : download === "1" ? "download" : keep === "1" ? "plan" : null}
    />
  );
}
