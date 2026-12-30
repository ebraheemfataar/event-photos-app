"use client";

import { useEffect, useRef, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { fetchEventPhotos, fetchFirstPage, fetchOlderPhotos } from "@/lib/photoActions";
import { PHOTO_PAGE_SIZE } from "@/lib/paging";
import type { AlbumFacets, Photo, PhotoFilter } from "@/lib/types";
import { photoMatches as matches } from "@/lib/photoFilter";
import EventAlbum, { type EventAlbumProps } from "./EventAlbum";

export default function PhotoGallery({
  initialPhotos,
  initialStats,
  initialFacets,
  initialFilter = null,
  ...albumProps
}: {
  /** The filter the first page was loaded with (a live multi-day event opens on today). */
  initialFilter?: PhotoFilter;
  initialPhotos: Photo[];
  /** Album totals from the server (photos, distinct guest names). */
  initialStats: { photos: number; guests: number };
  /** Categories / days with photos and the top hashtags (lib/data.ts → getAlbumFacets). */
  initialFacets: AlbumFacets;
} & Omit<
  EventAlbumProps,
  "photos" | "initialPhotoIds" | "onPhotoRemoved" | "onPhotoUpdated" | "onPhotoCounts" | "onPhotoMoved" | "onReload" | "totals" | "hasMore" | "onLoadMore" | "loadingMore" | "filter" | "onFilterChange" | "filtering" | "facets"
>) {
  const eventId = albumProps.event.id;
  // Hosts see days hidden from guests; the server checks the token.
  const hostToken = albumProps.mode === "host" ? albumProps.hostToken : undefined;
  const [photos, setPhotos] = useState<Photo[]>(initialPhotos);
  // Paged loading: the first page came from the server; older ones on scroll.
  const [hasMore, setHasMore] = useState(initialPhotos.length >= PHOTO_PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  // Totals for the header, kept in step with live adds / removes.
  const [totals, setTotals] = useState(initialStats);
  // Category / hashtag filter, applied on the server so it covers every page.
  const [filter, setFilter] = useState<PhotoFilter>(initialFilter);
  const [filtering, setFiltering] = useState(false);
  const [facets, setFacets] = useState(initialFacets);
  // Latest values for the live-update handler (it runs outside render).
  const photosRef = useRef(photos);
  const filterRef = useRef(filter);
  const filterRequest = useRef(0);
  const hostTokenRef = useRef(hostToken);
  useEffect(() => {
    photosRef.current = photos;
    filterRef.current = filter;
  });

  /** Apply verified live changes to the list and the header totals. */
  function applyChanges(removed: Set<string>, added: Photo[]) {
    const prev = photosRef.current;
    const kept = removed.size ? prev.filter((p) => !removed.has(p.id)) : prev;
    const newRows = added.filter((p) => !kept.some((k) => k.id === p.id));
    // Totals and facets count every new photo; the list only shows those
    // that match the current filter.
    const fresh = newRows.filter((p) => matches(p, filterRef.current));
    const removedCount = prev.length - kept.length;
    if (newRows.length === 0 && removedCount === 0) return;
    const known = new Set(prev.map((p) => p.guest_name?.trim().toLowerCase()).filter(Boolean));
    // The host isn't a guest (matches the guest list).
    const newNames = new Set(newRows.filter((p) => !p.by_host).map((p) => p.guest_name?.trim().toLowerCase()).filter((n) => n && !known.has(n)));
    const next = fresh.length ? [...fresh, ...kept] : kept;
    photosRef.current = next;
    setPhotos(next);
    setTotals((t) => ({ photos: Math.max(0, t.photos + newRows.length - removedCount), guests: t.guests + newNames.size }));
    if (newRows.length || removedCount) {
      const removedRows = prev.filter((p) => removed.has(p.id));
      setFacets((f) => {
        const days = { ...f.days };
        for (const p of newRows) days[p.event_day] = { photos: (days[p.event_day]?.photos ?? 0) + 1, guests: days[p.event_day]?.guests ?? 0 };
        for (const p of removedRows) if (days[p.event_day]) days[p.event_day] = { ...days[p.event_day], photos: Math.max(0, days[p.event_day].photos - 1) };
        return {
          categories: [...new Set([...f.categories, ...newRows.map((p) => p.prompt_id).filter((c): c is string => Boolean(c))])],
          tags: [...new Set([...f.tags, ...newRows.flatMap((p) => p.tags ?? [])])].slice(0, 12),
          days,
        };
      });
    }
  }

  /** New like / comment counts for photos in the list (0022). */
  function applyCounts(id: string, counts: { like_count?: number; comment_count?: number }, live = false) {
    const prev = photosRef.current;
    if (!prev.some((p) => p.id === id)) return;
    const next = prev.map((p) => (p.id === id ? { ...p, ...counts, ...(live ? { live_rev: (p.live_rev ?? 0) + 1 } : {}) } : p));
    photosRef.current = next;
    setPhotos(next);
  }

  /** Switch the album to a category / hashtag / day (or back to everything). */
  async function changeFilter(next: PhotoFilter) {
    const request = ++filterRequest.current;
    setFilter(next);
    setFiltering(true);
    try {
      const rows = await fetchFirstPage(eventId, next, hostToken);
      if (request !== filterRequest.current) return; // a newer filter won
      markLoaded(rows);
      photosRef.current = rows;
      setPhotos(rows);
      setHasMore(rows.length >= PHOTO_PAGE_SIZE);
    } catch {
      // Keep what's shown; the filter chip stays selected so they can retry.
    } finally {
      if (request === filterRequest.current) setFiltering(false);
    }
  }

  async function loadMore() {
    const last = photos[photos.length - 1];
    if (!hasMore || loadingMore || filtering || !last) return;
    setLoadingMore(true);
    const request = filterRequest.current;
    try {
      const older = await fetchOlderPhotos(eventId, { createdAt: last.created_at, id: last.id }, filter, hostToken);
      if (request !== filterRequest.current) return; // the filter changed meanwhile
      markLoaded(older);
      setPhotos((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...older.filter((p) => !seen.has(p.id))];
      });
      if (older.length < PHOTO_PAGE_SIZE) setHasMore(false);
    } catch {
      // Try again on the next scroll.
    } finally {
      setLoadingMore(false);
    }
  }
  // Photos loaded from the server (first render, filters, paging); anything
  // else arrived live and animates in with a "NEW" badge.
  const [initialPhotoIds, setLoadedIds] = useState(() => new Set(initialPhotos.map((p) => p.id)));
  const markLoaded = (rows: Photo[]) =>
    setLoadedIds((prev) => (rows.every((p) => prev.has(p.id)) ? prev : new Set([...prev, ...rows.map((p) => p.id)])));

  useEffect(() => {
    // A database trigger (0007_lock_down_reads.sql) broadcasts only the photo
    // id on `event:<id>`. Anyone can send on a public channel, so every
    // message is checked with the server before the album changes. Messages
    // that arrive close together are checked in one call: Next runs a page's
    // Server Function calls one at a time, so one call per upload would queue
    // up behind each other at a busy event.
    const supabase = createSupabaseClient();
    const pending = new Map<string, "inserted" | "deleted" | "reacted">();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let flushing = false;
    let cancelled = false;

    async function flush() {
      timer = null;
      flushing = true;
      const batch = [...pending.entries()].slice(0, 100);
      batch.forEach(([id]) => pending.delete(id));
      try {
        const rows = await fetchEventPhotos(eventId, batch.map(([id]) => id), hostTokenRef.current);
        if (cancelled) return;
        const found = new Map(rows.map((p) => [p.id, p]));
        // Removed: the trigger said deleted and the server confirms it's gone.
        const removed = new Set(batch.filter(([id, kind]) => kind === "deleted" && !found.has(id)).map(([id]) => id));
        // Added: real rows the trigger announced, newest first.
        const added = batch
          .filter(([id, kind]) => kind === "inserted" && found.has(id))
          .map(([id]) => found.get(id)!)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        // Likes / comments changed (0022): take the server's counts.
        for (const [id, kind] of batch) {
          const row = found.get(id);
          if (kind === "reacted" && row) applyCounts(id, { like_count: row.like_count, comment_count: row.comment_count }, true);
        }
        if (removed.size === 0 && added.length === 0) return;
        applyChanges(removed, added);
      } catch {
        // Network hiccup: the photos still show up on the next page load.
      } finally {
        flushing = false;
        if (!cancelled && pending.size > 0) schedule();
      }
    }

    function schedule() {
      if (timer || flushing) return;
      timer = setTimeout(flush, 150);
    }

    function enqueue(message: unknown, kind: "inserted" | "deleted" | "reacted") {
      const id = (message as { payload?: { id?: unknown } })?.payload?.id;
      if (typeof id !== "string" || id.length > 64) return;
      // Reactions only matter for photos on screen, and never override an
      // insert / delete waiting for the same photo.
      if (kind === "reacted" && (pending.has(id) || !photosRef.current.some((p) => p.id === id))) return;
      pending.set(id, kind);
      schedule();
    }

    const channel = supabase
      .channel(`event:${eventId}`)
      .on("broadcast", { event: "photo_inserted" }, (message) => enqueue(message, "inserted"))
      .on("broadcast", { event: "photo_deleted" }, (message) => enqueue(message, "deleted"))
      .on("broadcast", { event: "photo_reacted" }, (message) => enqueue(message, "reacted"))
      .subscribe();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [eventId]);

  return (
    <EventAlbum
      photos={photos}
      initialPhotoIds={initialPhotoIds}
      onPhotoRemoved={(id) => applyChanges(new Set([id]), [])}
      onPhotoMoved={(id, day) => {
        const moved = photosRef.current.find((p) => p.id === id);
        if (!moved) return;
        const updated = { ...moved, event_day: day };
        // Left the selected day: drop it from this view.
        const next = filter?.day && filter.day !== day ? photosRef.current.filter((p) => p.id !== id) : photosRef.current.map((p) => (p.id === id ? updated : p));
        photosRef.current = next;
        setPhotos(next);
        setFacets((f) => {
          const days = { ...f.days };
          const from = days[moved.event_day];
          if (from) days[moved.event_day] = { ...from, photos: Math.max(0, from.photos - 1) };
          days[day] = { photos: (days[day]?.photos ?? 0) + 1, guests: days[day]?.guests ?? 0 };
          return { ...f, days };
        });
      }}
      onReload={() => changeFilter(filterRef.current)}
      onPhotoCounts={(id, counts) => applyCounts(id, counts)}
      onPhotoUpdated={(id, changes) => {
        const next = photosRef.current.map((p) => (p.id === id ? { ...p, ...changes } : p));
        photosRef.current = next;
        setPhotos(next);
        setFacets((f) => ({
          ...f,
          categories: changes.prompt_id && !f.categories.includes(changes.prompt_id) ? [...f.categories, changes.prompt_id] : f.categories,
          tags: [...new Set([...f.tags, ...changes.tags])].slice(0, 12),
        }));
      }}
      totals={totals}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onLoadMore={loadMore}
      filter={filter}
      onFilterChange={changeFilter}
      filtering={filtering}
      facets={facets}
      {...albumProps}
    />
  );
}
