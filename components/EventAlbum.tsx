"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import type { AlbumFacets, Event, Photo, PhotoFilter } from "@/lib/types";
import { buildDays, dayOf, formatEventDateRange, formatShortRange, formatTimeSA, isSmallHours, liveDay, todayInSA } from "@/lib/eventDays";
import { photoMatches } from "@/lib/photoFilter";
import {
  DayChoiceList,
  DayEmpty,
  DayHeader,
  DayRail,
  DaysLine,
  FeedDayBar,
  FeedDayDivider,
  GridDayHeading,
  HiddenDayBanner,
  JumpToDay,
  OwnHiddenPhotos,
} from "@/components/EventDays";
import { setDayHidden } from "@/lib/eventActions";
import { fetchOwnHiddenPhotos } from "@/lib/photoActions";
import { useRouter } from "next/navigation";
import { formatEventDate, type ValidDetails } from "@/lib/eventDetails";
import EventCover from "@/components/EventCover";
import EventInfoSheet from "@/components/EventInfoSheet";
import EditEventSheet from "@/components/EditEventSheet";
import PlanSheet, { PlanCard, planUsageLine } from "@/components/PlanSheet";
import { planMood } from "@/lib/plans";
import type { AddOn, Plan, PlanStatus } from "@/lib/plans";
import { photoSrc } from "@/lib/photoSrc";
import { categoriesFor, categoryLookup, type Category } from "@/lib/categories";
import { tagsFor } from "@/lib/tags";
import { deleteMyPhoto, movePhotoToDay, removePhotoAsHost, updatePhotoDetails } from "@/lib/uploadActions";
import HashtagChips from "@/components/HashtagChips";
import PromptChips from "@/components/PromptChips";
import { forgetMyPhoto, getGuestId, useMyPhotoIds } from "@/lib/guestId";
import { rememberAlbum } from "@/lib/myAlbums";
import { DEFAULT_THEME } from "@/lib/themes";
import { eventHandle, promptShortLabel, promptSwatch } from "@/lib/display";
import PhotoUploadForm, { type UploadStatus } from "@/components/PhotoUploadForm";
import UploadConsent from "@/components/UploadConsent";
import QRCodeCard from "@/components/QRCodeCard";
import Sheet from "@/components/Sheet";
import DownloadAlbumSheet, { DownloadCard } from "@/components/DownloadAlbum";
import GuestListSheet from "@/components/GuestList";
import { ClosedBanner, RemindersCard } from "@/components/AlbumExpiry";
import { isExpired } from "@/lib/plans";
import AddPhotoFab from "@/components/AddPhotoFab";
import Spinner from "@/components/Spinner";
import StoryViewer from "@/components/StoryViewer";
import ThemeToggle from "@/components/ThemeToggle";
import { FeedView, GridView } from "@/components/PhotoGrid";
import { CommentsSheet, useLikes, type Counts } from "@/components/Reactions";
import {
  AddSquareIcon,
  AlbumIcon,
  ArrowRightIcon,
  CameraIcon,
  DownloadIcon,
  FeedIcon,
  GridIcon,
  ImagesIcon,
  LockIcon,
  LogoIcon,
  PlusIcon,
  PencilIcon,
  PlanIcon,
  QrIcon,
  ShareIcon,
  TrashIcon,
} from "@/components/icons";

export type AlbumMode = "guest" | "host" | "viewer";

export type EventAlbumProps = {
  /** The event, including its details (theme, date, note, cover, poster, links). */
  event: Event;
  photos: Photo[];
  initialPhotoIds: Set<string>;
  /** guest = can upload; host = valid ?t= token; viewer = host URL without a valid token. */
  mode: AlbumMode;
  /** Server-computed guest link (host page). Guests derive it from window.location. */
  guestUrl?: string;
  /** Mock album (/demo): photos are plain URLs and uploading is switched off. */
  demo?: boolean;
  /** Host page only: the validated ?t= token (host edits, removals, uploads). */
  hostToken?: string;
  /** Drop a photo from the album state after the host removed it. */
  onPhotoRemoved?: (photoId: string) => void;
  /** /demo only: apply edited event details to the page. */
  onDemoEdit?: (details: ValidDetails) => void;
  /** Host only: plan, usage and deletion date (0011) + all plans to compare. */
  planStatus?: PlanStatus | null;
  plans?: Plan[];
  addOns?: AddOn[];
  /** The plan shows "Made with Snap & Share" (plans.shows_badge). */
  showBadge?: boolean;
  /** Album totals from the server (paged albums); falls back to the loaded photos. */
  totals?: { photos: number; guests: number };
  /** More (older) photos can be loaded on scroll. */
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  /** PayFast is configured: the plan sheet offers real checkout. */
  paymentsEnabled?: boolean;
  /** Open the plan sheet with this plan picked (?upgrade=, after creating). */
  initialUpgrade?: string | null;
  /** Host only: the reminder address, masked ("j***@gmail.com"), or null. */
  hostEmailHint?: string | null;
  /** Open a sheet straight away (links in the reminder email: ?download=1, ?keep=1). */
  initialSheet?: "download" | "plan" | null;
  /** Server filtering (0017): when set, `photos` is already the filtered list
   * and changing the filter asks the parent to load it. Without it (/demo)
   * the album filters the loaded photos itself. */
  filter?: PhotoFilter;
  onFilterChange?: (filter: PhotoFilter) => void;
  /** A filtered first page is loading. */
  filtering?: boolean;
  /** Categories with photos and the top hashtags, across the whole album. */
  facets?: AlbumFacets;
  /** /demo only: apply edited categories / hashtags to the page. */
  onCategoriesSaved?: (categories: Category[]) => void;
  onHashtagsSaved?: (hashtags: string[]) => void;
  /** Apply a photo's edited category / hashtags to the album state. */
  onPhotoUpdated?: (photoId: string, changes: { prompt_id: string | null; tags: string[] }) => void;
  /** Host moved a photo to another day (0019). */
  onPhotoMoved?: (photoId: string, day: string) => void;
  /** Reload the current photos and counts (after hiding / showing a day). */
  onReload?: () => void;
  /** Apply a photo's new like / comment counts (0022) to the album state. */
  onPhotoCounts?: (photoId: string, counts: Counts) => void;
};

type View = "grid" | "feed";


export default function EventAlbum({
  event,
  photos,
  initialPhotoIds,
  mode,
  guestUrl: guestUrlProp,
  demo = false,
  hostToken,
  onPhotoRemoved,
  onDemoEdit,
  planStatus,
  plans = [],
  addOns = [],
  showBadge = false,
  totals,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  paymentsEnabled = false,
  initialUpgrade = null,
  hostEmailHint = null,
  initialSheet = null,
  filter: filterProp = null,
  onFilterChange,
  filtering = false,
  facets,
  onCategoriesSaved,
  onHashtagsSaved,
  onPhotoUpdated,
  onPhotoMoved,
  onReload,
  onPhotoCounts,
}: EventAlbumProps) {
  const router = useRouter();
  const { id: eventId, name: eventName, created_at: createdAt } = event;
  // A closed album (past its expiry date) shows as closed, not Live.
  const isActive = event.is_active && !isExpired(event.expires_at);
  const theme = event.theme ?? DEFAULT_THEME;
  const [view, setView] = useState<View>("grid");
  // Categories this album offers, and a lookup that also knows removed ones.
  const categories = useMemo(() => categoriesFor(event), [event]);
  const lookupCategory = useMemo(() => categoryLookup(categories), [categories]);
  const hashtags = useMemo(() => tagsFor(event), [event]);
  const [localFilter, setLocalFilter] = useState<PhotoFilter>(null);
  const serverFiltered = Boolean(onFilterChange);
  const filter: PhotoFilter = serverFiltered ? filterProp : localFilter;
  function setFilter(next: PhotoFilter) {
    if (serverFiltered) onFilterChange!(next);
    else setLocalFilter(next);
    setOpenId(null);
  }
  const [openId, setOpenId] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  // "Are you sure?" (Feedback round 1): staged-but-unshared photos are lost if
  // the sheet closes, and leaving the page stops an upload part-way.
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>({ staged: 0, uploading: false });
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const unsaved = uploadStatus.staged > 0 || uploadStatus.uploading;
  useEffect(() => {
    if (!unsaved) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = ""; // older browsers need this to show the prompt
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  function openUpload() {
    setConfirmDiscard(false);
    setUploadOpen(true);
  }

  /** Close the upload sheet, asking first if picked photos haven't been shared.
   * A running upload carries on in the background, so that closes freely. */
  function requestCloseUpload() {
    if (confirmDiscard) return setConfirmDiscard(false); // Escape / backdrop again = back to the form
    if (uploadStatus.staged > 0 && !uploadStatus.uploading) return setConfirmDiscard(true);
    setUploadOpen(false);
  }
  const [qrOpen, setQrOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** Scroll back to the top of the photos (the Grid / Feed tabs, or on a
   * multi-day phone layout, where those are hidden, the photos themselves). */
  function scrollToPhotos() {
    const tabs = tabsRef.current;
    const target = tabs && tabs.offsetParent !== null ? tabs : panelRef.current;
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const [removeTarget, setRemoveTarget] = useState<Photo | null>(null);
  // Edit a photo's category / hashtags (host: any photo; guest: their own).
  const [editTarget, setEditTarget] = useState<Photo | null>(null);
  const [editCategory, setEditCategory] = useState<string | null>(null);
  const [editTags, setEditTags] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(initialSheet === "download");
  const [guestsOpen, setGuestsOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(Boolean(initialUpgrade && paymentsEnabled) || initialSheet === "plan");

  const isHost = mode === "host";
  // Hosts add photos too (same upload path and RLS as guests); a visitor with
  // a wrong host token ("viewer") can't.
  // Closed (past expires_at, grace period before deletion): only the host
  // gets here, and uploads are refused, so no "Add photos".
  const closed = isHost && isExpired(event.expires_at);
  // Likes & comments (0022). Not on a closed album (the host can still read).
  const canReact = !closed;
  const [commentsId, setCommentsId] = useState<string | null>(null);
  const commentsPhoto = commentsId ? photos.find((p) => p.id === commentsId) ?? null : null;
  const likes = useLikes({
    eventId,
    hostToken: isHost && !demo ? hostToken : undefined,
    demo,
    onCounts: (id, counts) => onPhotoCounts?.(id, counts),
  });
  const canUpload = (mode === "guest" || mode === "host") && !closed;
  // "Add a photo" placeholder after the last photo — only once every page has
  // loaded (otherwise it would sit in the middle) and while uploads are open.
  // Not on "Most loved": a new photo has no likes, so it wouldn't show there.
  const addAtEnd = canUpload && isActive && !hasMore && !filter?.loved ? openUpload : undefined;
  const canRemove = isHost && Boolean(onPhotoRemoved) && (demo || Boolean(hostToken));
  // Guests can delete photos they shared from this browser (Phase 2c). The
  // list is only a hint for showing the button; the server re-checks.
  const myPhotoIds = useMyPhotoIds();
  const isMine = (photo: Photo) => mode === "guest" && !demo && myPhotoIds.has(photo.id);
  const removeEnabled = canRemove || (mode === "guest" && !demo && Boolean(onPhotoRemoved));
  const canRemovePhoto = (photo: Photo) => canRemove || isMine(photo);
  const removingOwn = removeTarget !== null && !canRemove;
  const canEdit = isHost && !demo && Boolean(hostToken);
  // The editor also opens on /demo?as=host, saving to that page only.
  const showEdit = canEdit || (isHost && demo && Boolean(onDemoEdit));
  // Nudge the host to add a cover until they do (guests see the monogram).
  const needsCover = canEdit && !event.cover_path && !closed;
  const eventDate = formatEventDate(event.event_date, event.event_end_date);
  // Multi-day events (0018/0019): the days, their names, hidden flags and
  // today (South African). Guests never see days the host hid.
  const [today] = useState(() => todayInSA());
  const allDays = useMemo(() => buildDays(event, today), [event, today]);
  // Guests don't see hidden days, or the host's per-day photo limits (0021).
  const days = useMemo(() => (isHost ? allDays : allDays.filter((d) => !d.hidden).map((d) => ({ ...d, limit: null }))), [allDays, isHost]);
  const multiDay = allDays.length > 0;
  const todayInfo = liveDay(days);
  const dayByDate = useMemo(() => new Map(allDays.map((d) => [d.day, d])), [allDays]);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [togglingDay, setTogglingDay] = useState(false);
  // Host: move a photo to another day.
  const [moveTarget, setMoveTarget] = useState<Photo | null>(null);
  const [moveDay, setMoveDay] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  // Guest: their own photos on days the host hid (only they and the host see them).
  const [ownHidden, setOwnHidden] = useState<Photo[]>([]);
  const hiddenKey = (event.hidden_days ?? []).join(",");
  const canHaveOwnHidden = mode === "guest" && !demo && Boolean(hiddenKey);
  const loadOwnHidden = useMemo(
    () => async () => {
      if (!canHaveOwnHidden) return;
      try {
        setOwnHidden(await fetchOwnHiddenPhotos(eventId, getGuestId()));
      } catch {
        // Shown again on the next visit.
      }
    },
    [canHaveOwnHidden, eventId]
  );
  useEffect(() => {
    // Runs the request after mount (the guest id lives in localStorage).
    const t = setTimeout(loadOwnHidden, 0);
    return () => clearTimeout(t);
  }, [loadOwnHidden]);
  if (!canHaveOwnHidden && ownHidden.length > 0) setOwnHidden([]);
  const ownHiddenDays = [...new Set(ownHidden.map((p) => p.event_day))];
  const ownHiddenDayName = ownHiddenDays.length === 1 ? weekdayName(ownHiddenDays[0]) : "those days";
  const ownHiddenWhen = ownHiddenDays.length === 1 ? (ownHiddenDays[0] === today ? "today" : weekdayName(ownHiddenDays[0])) : "hidden days";

  // "Your albums on this device" (7a): remember albums opened as host.
  useEffect(() => {
    if (canEdit && hostToken) rememberAlbum({ id: eventId, token: hostToken, name: eventName });
  }, [canEdit, hostToken, eventId, eventName]);

  // The profile picture ripples every ~10 s until it's been tapped once.
  const [coverTapped, setCoverTapped] = useState(false);

  function openCover() {
    setCoverTapped(true);
    if (needsCover) setEditOpen(true);
    else setInfoOpen(true);
  }
  const handle = eventHandle(eventName);

  const guestCount = useMemo(
    () => new Set(photos.filter((p) => !p.by_host).map((p) => p.guest_name?.trim().toLowerCase()).filter(Boolean)).size,
    [photos]
  );
  // Paged albums get exact totals from the server; the demo counts what it has.
  const photoTotal = totals ? Math.max(totals.photos, photos.length) : photos.length;
  // The server counts guests by phone, like the guest list; names would count
  // one guest twice if they changed their name.
  const guestTotal = totals ? totals.guests : guestCount;

  // Load the next page when the end of the list comes near.
  const moreRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    loadMoreRef.current = onLoadMore;
  });
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && loadMoreRef.current?.(), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, photos.length]);

  // Filter circles: categories that have photos (whole album when the server
  // sent facets, else the loaded photos), in the album's own order first.
  const usedCategories = useMemo(() => {
    const used = new Set<string>(facets?.categories ?? photos.map((p) => p.prompt_id).filter((id): id is string => Boolean(id)));
    const ordered = categories.filter((c) => used.has(c.id));
    const others = [...used].filter((id) => !categories.some((c) => c.id === id)).map(lookupCategory).filter((c): c is Category => Boolean(c));
    return [...ordered, ...others];
  }, [facets, photos, categories, lookupCategory]);
  // Hashtag chips: the most used across the album (or the loaded photos).
  const tagChips = useMemo(() => {
    if (facets) return facets.tags;
    const counts = new Map<string, number>();
    photos.forEach((p) => p.tags?.forEach((t) => counts.set(t, (counts.get(t) ?? 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t);
  }, [facets, photos]);

  // Photos and guests per day (whole album when the server sent facets,
  // else the loaded photos: /demo).
  const dayStats = useMemo(() => {
    if (facets) return facets.days;
    const out: Record<string, { photos: number; guests: number }> = {};
    const names = new Map<string, Set<string>>();
    for (const p of photos) {
      out[p.event_day] = { photos: (out[p.event_day]?.photos ?? 0) + 1, guests: 0 };
      const name = p.guest_name?.trim().toLowerCase();
      if (name) {
        if (!names.has(p.event_day)) names.set(p.event_day, new Set());
        names.get(p.event_day)!.add(name);
      }
    }
    for (const [d, s] of names) out[d].guests = s.size;
    return out;
  }, [facets, photos]);

  const activeCategory = filter?.category ?? null;
  const activeTag = filter?.tag ?? null;
  const activeDay = filter?.day ?? null;
  const activeDayInfo = activeDay ? dayByDate.get(activeDay) ?? null : null;
  const activeLoved = Boolean(filter?.loved);
  /** Change the category / hashtag (or "Most loved") but keep the selected day. */
  function filterWithin(extra: { category?: string; tag?: string; loved?: boolean } | null) {
    const next = { ...(activeDay ? { day: activeDay } : {}), ...(extra ?? {}) };
    setFilter(Object.keys(next).length ? next : null);
  }
  /** Pick a day (null = all days); a category / hashtag filter carries over. */
  function selectDay(day: string | null) {
    const next = {
      ...(filter?.category ? { category: filter.category } : {}),
      ...(filter?.tag ? { tag: filter.tag } : {}),
      ...(filter?.loved ? { loved: true } : {}),
      ...(day ? { day } : {}),
    };
    setFilter(Object.keys(next).length ? next : null);
    // Scrolled past the top of the photos: go back to it.
    const top = panelRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) scrollToPhotos();
  }
  const visible = useMemo(() => {
    if (serverFiltered || !filter) return photos;
    const kept = photos.filter((p) => photoMatches(p, filter));
    // /demo: "Most loved" sorts by likes like the server does.
    return filter.loved ? [...kept].sort((a, b) => (b.like_count ?? 0) - (a.like_count ?? 0)) : kept;
  }, [photos, filter, serverFiltered]);
  const filterLabel = activeLoved
    ? "Most loved"
    : activeCategory
      ? lookupCategory(activeCategory)?.label ?? "this category"
      : activeTag
        ? `#${activeTag}`
        : null;
  // Any likes yet? Then "Most loved" joins the filter circles.
  const anyLoved = activeLoved || photos.some((p) => (p.like_count ?? 0) > 0);
  // "All days" on a multi-day album: the photos in runs by day.
  const dayGroups = useMemo(() => {
    const groups: { day: string; photos: Photo[] }[] = [];
    for (const p of visible) {
      const last = groups[groups.length - 1];
      if (last && last.day === p.event_day) last.photos.push(p);
      else groups.push({ day: p.event_day, photos: [p] });
    }
    return groups;
  }, [visible]);
  // "Most loved" is in order of likes, not in runs by day.
  const grouped = multiDay && !activeDay && !activeLoved;
  // Feed: which day's section is at the top of the screen.
  const [feedDay, setFeedDay] = useState<string | null>(null);
  useEffect(() => {
    if (!multiDay || view !== "feed") return;
    function onScroll() {
      let current: string | null = null;
      document.querySelectorAll<HTMLElement>("[data-day-section]").forEach((el) => {
        if (el.getBoundingClientRect().top < 140) current = el.dataset.daySection ?? null;
      });
      setFeedDay(current);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [multiDay, view, dayGroups]);
  function jumpToDay(day: string) {
    const el = document.querySelector<HTMLElement>(`[data-day-section="${day}"]`);
    if (el && !activeDay) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else selectDay(day);
  }

  async function toggleDayHidden(day: string, hidden: boolean) {
    if (!hostToken || demo) return notify("Hiding days is off in the demo");
    setTogglingDay(true);
    const result = await setDayHidden(eventId, hostToken, day, hidden);
    setTogglingDay(false);
    if (!result.ok) return notify(result.error);
    router.refresh();
    onReload?.();
    notify(hidden ? "Hidden from guests" : "Guests can see this day now");
  }

  function startMove(photo: Photo) {
    setMoveTarget(photo);
    setMoveDay(photo.event_day);
  }

  async function saveMove() {
    const target = moveTarget;
    if (!target || !moveDay) return;
    if (moveDay === target.event_day) return setMoveTarget(null);
    setMoving(true);
    if (!demo) {
      const result = await movePhotoToDay({ eventId, photoId: target.id, hostToken: hostToken ?? "", day: moveDay });
      if (!result.ok) {
        setMoving(false);
        return notify(result.error);
      }
    }
    onPhotoMoved?.(target.id, moveDay);
    setMoving(false);
    setMoveTarget(null);
    notify(`Moved to ${dayByDate.get(moveDay)?.label ?? "that day"}`);
  }
  const freshIds = useMemo(
    () => new Set(photos.filter((p) => !initialPhotoIds.has(p.id)).map((p) => p.id)),
    [photos, initialPhotoIds]
  );
  const openIndex = openId ? visible.findIndex((p) => p.id === openId) : -1;


  /** Like / unlike; a failed save is rolled back and explained. */
  async function likePhoto(photo: Photo, on: boolean) {
    const error = await likes.setLiked(photo, on);
    if (error) notify(error);
  }

  function notify(message: string) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }

  function startEdit(photo: Photo) {
    setEditTarget(photo);
    setEditCategory(photo.prompt_id && categories.some((c) => c.id === photo.prompt_id) ? photo.prompt_id : null);
    setEditTags((photo.tags ?? []).filter((t) => hashtags.includes(t)));
  }

  async function saveEdit() {
    const target = editTarget;
    if (!target) return;
    setSavingEdit(true);
    let changes = { prompt_id: editCategory, tags: editTags };
    if (!demo) {
      const result = await updatePhotoDetails({
        eventId,
        photoId: target.id,
        ...(canRemove ? { hostToken } : { guestId: getGuestId() }),
        promptId: editCategory,
        tags: editTags,
      });
      if (!result.ok) {
        setSavingEdit(false);
        notify(result.error);
        return;
      }
      changes = { prompt_id: result.promptId, tags: result.tags };
    }
    onPhotoUpdated?.(target.id, changes);
    setSavingEdit(false);
    setEditTarget(null);
    notify(demo ? "Updated on this page only (demo)" : "Photo updated");
  }

  async function removePhoto() {
    const target = removeTarget;
    if (!target || !onPhotoRemoved) return;
    setRemoving(true);
    if (!demo) {
      // The server checks the host token / guest id, deletes the row and the
      // file; the 0007 trigger then tells every open album to drop it.
      const result = canRemove
        ? await removePhotoAsHost({ eventId, photoId: target.id, hostToken: hostToken ?? "" })
        : await deleteMyPhoto({ eventId, photoId: target.id, guestId: getGuestId() });
      if (!result.ok) {
        setRemoving(false);
        notify(result.error);
        return;
      }
      if (!canRemove) forgetMyPhoto(target.id);
    }
    // If it was open in the viewer, move on to a neighbouring photo.
    if (openId === target.id) {
      const i = visible.findIndex((p) => p.id === target.id);
      setOpenId(visible[i + 1]?.id ?? visible[i - 1]?.id ?? null);
    }
    onPhotoRemoved(target.id);
    setRemoving(false);
    setRemoveTarget(null);
    notify(demo ? "Photo removed (demo only)" : canRemove ? "Photo removed for everyone" : "Your photo was deleted");
  }

  function resolveGuestUrl() {
    return guestUrlProp || `${window.location.origin}/e/${eventId}`;
  }

  async function shareAlbum() {
    const url = resolveGuestUrl();
    if (navigator.share) {
      try {
        await navigator.share({ title: eventName, text: `Add your photos to ${eventName}`, url });
      } catch {
        // User cancelled the share sheet.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      notify("Album link copied");
    } catch {
      notify("Couldn't copy the link");
    }
  }

  async function copyHostLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      notify("Host link copied — keep it somewhere safe");
    } catch {
      notify("Couldn't copy — bookmark this page instead");
    }
  }

  function showView(next: View) {
    setView(next);
    scrollToPhotos();
  }

  function goToInvite() {
    const el = document.getElementById("invite");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  }

  const statusNode = isActive ? (
    <span className="flex items-center justify-center gap-1.5 text-live">
      <span aria-hidden="true" className="pulse h-2 w-2 rounded-full bg-[#22C55E]" />
      Live
    </span>
  ) : (
    <span className="text-ink-3">Closed</span>
  );

  const actions =
    mode === "guest" ? (
      <>
        <button
          type="button"
          onClick={openUpload}
          className="flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-btn px-3 text-sm font-semibold text-btn-ink transition-opacity hover:opacity-90 active:scale-[0.97] lg:flex-none lg:gap-2 lg:px-5"
        >
          <PlusIcon size={17} />
          Add photos
        </button>
        <button
          type="button"
          onClick={shareAlbum}
          className="flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-line-strong bg-surface px-3 text-sm font-semibold transition-colors hover:bg-surface-3 lg:flex-none lg:gap-2 lg:px-5"
        >
          <ShareIcon size={17} />
          Share album
        </button>
        <button
          type="button"
          onClick={() => setQrOpen(true)}
          aria-label="Show QR code"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface transition-colors hover:bg-surface-3"
        >
          <QrIcon size={18} />
        </button>
      </>
    ) : isHost ? (
      <>
        {canUpload && (
          <button
            type="button"
            onClick={openUpload}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-btn px-4 text-sm font-semibold text-btn-ink transition-opacity hover:opacity-90 active:scale-[0.97] lg:flex-none lg:gap-2 lg:px-5"
          >
            <PlusIcon size={17} />
            Add photos
          </button>
        )}
        {showEdit && (
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold transition-colors hover:bg-surface-3 lg:flex-none"
          >
            <PencilIcon size={16} />
            Edit event
          </button>
        )}
      </>
    ) : null;

  const subtitle = isHost ? (
    <>
      {/* Fixed locale + zone so server and client render the same string. */}
      Created {new Date(createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
      {" · "}
      {isActive ? "uploads open" : "uploads closed"}
    </>
  ) : (
    [eventDate, event.note || "Add your photos — they show up live for everyone at the event."]
      .filter(Boolean)
      .join(" · ")
  );

  return (
    <div data-theme={theme} className="flex min-h-dvh w-full bg-bg text-ink">
      {/* Desktop sidebar */}
      <nav
        aria-label="Primary"
        className="fixed inset-y-0 left-0 z-30 hidden w-[244px] flex-col gap-1 border-r border-line bg-bg px-3.5 py-7 lg:flex"
      >
        <Link href="/" className="mb-5 flex items-center gap-2.5 rounded-full px-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-btn text-btn-ink">
            <LogoIcon size={17} />
          </span>
          <span className="text-lg font-semibold tracking-[-0.02em]">Snap &amp; Share</span>
        </Link>
        {isHost && (
          <span className="mono -mt-3 mb-4 ml-3 inline-flex h-[22px] items-center self-start rounded-full bg-surface-3 px-2 text-[9px] text-ink-2">
            Host
          </span>
        )}
        <SideItem active={view === "grid"} onClick={() => showView("grid")} icon={<AlbumIcon size={22} filled={view === "grid"} />}>
          Album
        </SideItem>
        <SideItem active={view === "feed"} onClick={() => showView("feed")} icon={<FeedIcon size={22} filled={view === "feed"} />}>
          Live feed
        </SideItem>
        {canUpload && (
          <SideItem onClick={openUpload} icon={<AddSquareIcon size={22} />}>
            Add photos
          </SideItem>
        )}
        {isHost && !closed && (
          <SideItem onClick={goToInvite} icon={<QrIcon size={22} />}>
            QR &amp; sharing
          </SideItem>
        )}
        {showEdit && (
          <SideItem onClick={() => setEditOpen(true)} icon={<PencilIcon size={22} />}>
            Edit event
          </SideItem>
        )}
        {isHost && hostToken && photoTotal > 0 && (
          <SideItem onClick={() => setDownloadOpen(true)} icon={<DownloadIcon size={21} />}>
            Download all
          </SideItem>
        )}
        {isHost && planStatus && (
          <SideItem onClick={() => setPlanOpen(true)} icon={<PlanIcon size={22} />}>
            <span className="min-w-0 leading-tight">
              <span className="block">
                Plan · {planStatus.legacy ? "Early" : planStatus.planName}
              </span>
              <span
                className={`block truncate text-xs font-normal ${planMood(planStatus) === "ok" ? "text-ink-3" : "text-warn-ink"}`}
              >
                {planUsageLine(planStatus)}
              </span>
            </span>
          </SideItem>
        )}
        {multiDay && (
          <div className="no-scrollbar mt-5 flex min-h-0 flex-col gap-0.5 overflow-y-auto">
            <p className="mono px-3 pb-1.5 text-[11px] text-ink-3">Days</p>
            <button
              type="button"
              aria-pressed={!activeDay}
              onClick={() => selectDay(null)}
              className={`flex h-11 shrink-0 items-center justify-between rounded-xl px-3 text-left text-[15px] font-semibold transition-colors hover:bg-surface-3 ${!activeDay ? "bg-surface-2" : ""}`}
            >
              All days <span className="text-[14px] font-normal text-ink-3">{photoTotal.toLocaleString("en-GB")}</span>
            </button>
            {days.map((d) => (
              <button
                key={d.day}
                type="button"
                aria-pressed={activeDay === d.day}
                onClick={() => selectDay(d.day)}
                className={`shrink-0 rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface-3 ${activeDay === d.day ? "bg-surface-2" : ""}`}
              >
                <span className={`mono flex items-center gap-1.5 text-[10px] ${d.status === "today" ? "text-accent" : "text-ink-3"}`}>
                  {d.status === "today" && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />}
                  Day {d.index} · {formatDayChipShort(d.day)}
                  {d.hidden && <span className="text-warn-ink">· hidden</span>}
                </span>
                <span className={`block truncate text-[15px] font-semibold ${d.status === "future" ? "text-ink-3" : ""}`}>{d.label}</span>
                <span className="block text-[13px] text-ink-3">
                  {d.status === "future" && !(dayStats[d.day]?.photos ?? 0) && d.relative
                    ? d.relative.charAt(0).toUpperCase() + d.relative.slice(1)
                    : `${(dayStats[d.day]?.photos ?? 0).toLocaleString("en-GB")} photos`}
                </span>
              </button>
            ))}
          </div>
        )}
        <span className="flex-1" />
        <ThemeToggle variant="nav" />
        <Link
          href="/"
          className="flex h-12 items-center gap-3.5 rounded-xl px-3 text-[15px] font-medium text-ink-2 transition-colors hover:bg-surface-3"
        >
          <PlusIcon size={22} strokeWidth={2} />
          Make your own album
        </Link>
      </nav>

      <div className="min-w-0 flex-1 lg:pl-[244px]">
        {/* Mobile header */}
        <header className="flex h-14 items-center justify-between pl-[18px] pr-2 lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            {/* Back to the Snap & Share home page (phones have no sidebar). */}
            <Link
              href="/"
              aria-label="Snap & Share home"
              className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-btn text-btn-ink">
                <LogoIcon size={15} />
              </span>
            </Link>
            <span className="truncate text-[17px] font-semibold tracking-[-0.02em]">{handle}</span>
            {isHost && (
              <span className="mono inline-flex h-[22px] shrink-0 items-center rounded-full bg-surface-3 px-2 text-[9px] text-ink-2">
                Host
              </span>
            )}
          </div>
          <ThemeToggle />
        </header>

        {isHost && (
          <div
            role="note"
            className="mx-3.5 mb-1 flex items-center gap-2.5 rounded-2xl border border-warn-line bg-warn-bg py-1.5 pl-3.5 pr-1.5 text-warn-ink lg:mx-7 lg:mt-5 lg:rounded-full lg:pl-[18px]"
          >
            <LockIcon size={16} className="hidden shrink-0 sm:block" />
            <p className="min-w-0 flex-1 text-[13px] leading-snug lg:text-sm">
              <strong className="font-semibold">Private host link</strong> — save it, don&apos;t share it.
            </p>
            <button
              type="button"
              onClick={copyHostLink}
              className="h-11 shrink-0 rounded-full border border-current px-4 text-[13px] font-semibold transition-colors hover:bg-warn-line/40"
            >
              Copy host link
            </button>
          </div>
        )}

        <main className="mx-auto w-full max-w-[935px] pb-[calc(168px+env(safe-area-inset-bottom))] lg:px-6 lg:pb-28">
          {/* Profile — mobile */}
          <section className="px-[18px] pt-1 lg:hidden">
            <div className="flex items-center gap-[22px]">
              <EventCover event={event} live={isActive} size={88} showAddHint={needsCover} beckon={!coverTapped} onClick={openCover} />
              <dl className="grid flex-1 grid-cols-3 text-center">
                <Stat label="Photos">{photoTotal.toLocaleString("en-GB")}</Stat>
                <Stat label="Guests" onClick={isHost && hostToken && !demo ? () => setGuestsOpen(true) : undefined}>
                  {guestTotal.toLocaleString("en-GB")}
                </Stat>
                <Stat label="Status">{statusNode}</Stat>
              </dl>
            </div>
            <h1 className="event-title mt-3">{eventName}</h1>
            {multiDay ? (
              <DaysLine days={days} totalDays={allDays.length} rangeLabel={formatShortRange(allDays[0].day, allDays[allDays.length - 1].day)} onItinerary={() => setInfoOpen(true)} />
            ) : (
              <p className="mt-0.5 text-sm leading-snug text-ink-2">{subtitle}</p>
            )}
            {actions && <div className="mt-3 flex gap-1.5">{actions}</div>}
          </section>

          {/* Profile — desktop */}
          <section className="hidden items-center gap-14 px-8 pt-9 lg:flex xl:gap-[72px] xl:px-10">
            <EventCover event={event} live={isActive} size={150} showAddHint={needsCover} beckon={!coverTapped} onClick={openCover} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="mr-2.5 max-w-full truncate text-[22px] font-medium tracking-[-0.02em]">{handle}</h1>
                {actions}
              </div>
              <dl className="mt-5 flex gap-9 text-base">
                <div className="flex gap-1.5">
                  <dd className="font-semibold">{photoTotal.toLocaleString("en-GB")}</dd>
                  <dt>photos</dt>
                </div>
                {isHost && hostToken && !demo ? (
                  <div>
                    <dt className="sr-only">Guests</dt>
                    <dd>
                      <button type="button" onClick={() => setGuestsOpen(true)} aria-label={`${guestTotal} guests: see who's posted`} className="flex gap-1.5 hover:underline">
                        <span className="font-semibold">{guestTotal.toLocaleString("en-GB")}</span> guests
                      </button>
                    </dd>
                  </div>
                ) : (
                  <div className="flex gap-1.5">
                    <dd className="font-semibold">{guestTotal.toLocaleString("en-GB")}</dd>
                    <dt>guests</dt>
                  </div>
                )}
                <div className="font-semibold">
                  <dt className="sr-only">Status</dt>
                  <dd>{statusNode}</dd>
                </div>
              </dl>
              <div className="event-title mt-4">{eventName}</div>
              {multiDay ? (
                <DaysLine
                  days={days}
                  totalDays={allDays.length}
                  rangeLabel={formatEventDateRange(allDays[0].day, allDays[allDays.length - 1].day) ?? ""}
                  onItinerary={() => setInfoOpen(true)}
                  long
                />
              ) : (
                <p className="mt-0.5 text-[15px] leading-normal text-ink-2">{subtitle}</p>
              )}
            </div>
          </section>

          {closed && event.expires_at && (
            <div className="mx-3.5 mt-4 lg:mx-8 lg:mt-8">
              <ClosedBanner expiresAt={event.expires_at} onDownload={() => setDownloadOpen(true)} onKeep={() => setPlanOpen(true)} />
            </div>
          )}

          {isHost && planStatus && (
            <div className="mx-3.5 mt-4 lg:mx-8 lg:mt-8">
              <PlanCard
                status={planStatus}
                onOpen={() => setPlanOpen(true)}
                isTopPlan={!planStatus.legacy && plans.length > 0 && plans[plans.length - 1].id === planStatus.planId}
              />
            </div>
          )}

          {isHost && hostToken && !closed && planStatus && !planStatus.legacy && planStatus.expiresAt && (
            <div className="mx-3.5 mt-3 lg:mx-8">
              <RemindersCard eventId={eventId} hostToken={hostToken} hint={hostEmailHint} expiresAt={planStatus.expiresAt} onNotify={notify} />
            </div>
          )}

          {needsCover && (
            <div className="mx-3.5 mt-4 flex items-center gap-3 rounded-[22px] border border-dashed border-line-strong bg-surface p-3.5 lg:mx-8 lg:mt-8 lg:p-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-3">
                <ImagesIcon size={20} />
              </span>
              <p className="min-w-0 flex-1 text-sm leading-snug">
                <strong className="font-semibold">Add a cover photo or logo.</strong>{" "}
                <span className="text-ink-2">It&apos;s the first thing guests see, and it shows on WhatsApp link previews.</span>
              </p>
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="h-11 shrink-0 rounded-full bg-btn px-4 text-sm font-semibold text-btn-ink transition-opacity hover:opacity-90"
              >
                Add cover
              </button>
            </div>
          )}

          {isHost && !closed && (
            <section
              id="invite"
              tabIndex={-1}
              aria-label="Invite guests"
              className="mx-3.5 mt-4 scroll-mt-6 rounded-[28px] border border-line bg-surface p-4 lg:mx-8 lg:mt-8 lg:p-6"
            >
              <QRCodeCard
                eventName={eventName}
                guestUrl={guestUrlProp ?? ""}
                onNotify={notify}
                split
                badge={showBadge}
                eventId={eventId}
                hostToken={hostToken}
                canCustomize
                cardText={event.card_text}
              />
            </section>
          )}

          {isHost && hostToken && photoTotal > 0 && (
            <div className="mx-3.5 mt-4 lg:mx-8 lg:mt-6">
              <DownloadCard photoTotal={photoTotal} onOpen={() => setDownloadOpen(true)} />
            </div>
          )}

          {/* Multi-day: the day rail, sticky while scrolling (phones; the
              desktop lists days in the sidebar). */}
          {multiDay && (
            <div className={`mt-3 border-b border-line py-2.5 lg:hidden ${view === "grid" ? "glass sticky top-0 z-20 bg-glass" : ""}`}>
              <DayRail
                days={days}
                stats={dayStats}
                total={photoTotal}
                active={activeDay}
                onSelect={selectDay}
                onJump={() => setJumpOpen(true)}
              />
            </div>
          )}

          {(usedCategories.length > 0 || anyLoved) && (
            <nav
              aria-label="Filter by category"
              className={`no-scrollbar flex gap-3 overflow-x-auto px-3.5 py-1 lg:gap-8 lg:px-4 ${multiDay ? "mt-3 items-start lg:mt-8 lg:gap-4" : "mt-4 lg:mt-10"}`}
            >
              <Highlight
                label="All"
                emoji="✦"
                bg="var(--btn)"
                color="var(--btn-ink)"
                pressed={!activeCategory && !activeTag && !activeLoved}
                onClick={() => filterWithin(null)}
              />
              {anyLoved && (
                <Highlight
                  label="Most loved"
                  title="most loved"
                  emoji="❤️"
                  bg="var(--surface-3)"
                  pressed={activeLoved}
                  onClick={() => filterWithin(activeLoved ? null : { loved: true })}
                />
              )}
              {usedCategories.map((c) => (
                <Highlight
                  key={c.id}
                  label={promptShortLabel(c.id, c.label)}
                  title={c.label}
                  emoji={c.emoji}
                  bg={`var(--prompt-bg, ${promptSwatch(c.id).bg})`}
                  pressed={activeCategory === c.id}
                  onClick={() => filterWithin(activeCategory === c.id ? null : { category: c.id })}
                />
              ))}
              {/* Multi-day: hashtags share the row, after a divider. */}
              {multiDay && (tagChips.length > 0 || activeTag) && (
                <>
                  <span aria-hidden="true" className="mx-1 mt-3 h-10 w-px shrink-0 bg-line-strong" />
                  {[...(activeTag && !tagChips.includes(activeTag) ? [activeTag] : []), ...tagChips].map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={activeTag === t}
                      onClick={() => filterWithin(activeTag === t ? null : { tag: t })}
                      className={`mt-3.5 flex h-9 shrink-0 items-center rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${
                        activeTag === t ? "border-btn bg-btn text-btn-ink" : "border-line-strong bg-surface text-ink-2 hover:bg-surface-3"
                      }`}
                    >
                      #{t}
                    </button>
                  ))}
                </>
              )}
            </nav>
          )}

          {!multiDay && (tagChips.length > 0 || activeTag) && (
            <nav aria-label="Filter by hashtag" className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto px-3.5 pb-1 lg:justify-center lg:px-4">
              {[...(activeTag && !tagChips.includes(activeTag) ? [activeTag] : []), ...tagChips].map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={activeTag === t}
                  onClick={() => filterWithin(activeTag === t ? null : { tag: t })}
                  className={`flex h-9 shrink-0 items-center rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${
                    activeTag === t ? "border-btn bg-btn text-btn-ink" : "border-line-strong bg-surface text-ink-2 hover:bg-surface-3"
                  }`}
                >
                  #{t}
                </button>
              ))}
            </nav>
          )}

          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Album view"
            className={`mt-3 grid grid-cols-2 border-b border-line lg:mt-9 lg:flex lg:justify-center lg:gap-14 lg:border-b-0 lg:border-t ${
              multiDay ? "scroll-mt-28 max-lg:hidden" : "scroll-mt-2"
            }`}
          >
            <TabButton active={view === "grid"} onClick={() => setView("grid")} icon={<GridIcon size={22} className="lg:h-[13px] lg:w-[13px]" />}>
              Grid
            </TabButton>
            <TabButton active={view === "feed"} onClick={() => setView("feed")} icon={<FeedIcon size={22} className="lg:h-[13px] lg:w-[13px]" />}>
              Feed
            </TabButton>
          </div>

          <div
            ref={panelRef}
            role="tabpanel"
            aria-label={view === "grid" ? "Grid" : "Feed"}
            aria-busy={filtering}
            className={`scroll-mt-28 transition-opacity ${filtering ? "opacity-50" : ""}`}
          >
            {multiDay && view === "feed" && !activeDay && visible.length > 0 && (
              <FeedDayBar days={days} current={dayByDate.get(feedDay ?? dayGroups[0]?.day ?? "") ?? null} onJump={jumpToDay} />
            )}
            {activeDayInfo && isHost && activeDayInfo.hidden && (
              <HiddenDayBanner info={activeDayInfo} busy={togglingDay} onShow={() => toggleDayHidden(activeDayInfo.day, false)} />
            )}
            {activeDayInfo && (
              <DayHeader info={activeDayInfo} stat={dayStats[activeDayInfo.day]} isHost={isHost} onAll={() => selectDay(null)} />
            )}
            {!activeDay && ownHidden.length > 0 && (
              <OwnHiddenPhotos
                photos={ownHidden}
                when={ownHiddenWhen}
                dayName={ownHiddenDayName}
                onOpen={(p) => window.open(photoSrc(p), "_blank", "noopener")}
              />
            )}
            {filter && filterLabel && (
              <div className="flex items-center justify-between gap-3 px-3.5 pb-2 pt-3 lg:px-0">
                <p className="min-w-0 truncate text-sm text-ink-2">
                  {filtering ? <Spinner size={14} /> : null} Showing <span className="font-semibold text-ink">{filterLabel}</span>
                </p>
                <button type="button" onClick={() => setFilter(null)} className="h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-3">
                  Show all
                </button>
              </div>
            )}
            {photos.length === 0 && !filter && filtering ? (
              <p className="flex justify-center px-8 py-14 text-ink-3">
                <Spinner size={18} />
              </p>
            ) : photos.length === 0 && !filter && !(multiDay && ownHidden.length > 0) ? (
              <EmptyState
                mode={mode}
                onAdd={openUpload}
                onInvite={goToInvite}
              />
            ) : visible.length === 0 && activeDayInfo && !filterLabel && !filtering ? (
              <DayEmpty
                info={activeDayInfo}
                today={todayInfo}
                canUpload={canUpload && isActive}
                onToday={() => selectDay(todayInfo?.day ?? null)}
                onAdd={openUpload}
              />
            ) : visible.length === 0 && multiDay && !filter ? null : visible.length === 0 && filter ? (
              <p className="px-8 py-14 text-center text-[15px] text-ink-2">
                {filtering ? "Loading…" : activeDay ? <>No photos from {filterLabel} yet.</> : <>No photos in {filterLabel} yet.</>}
              </p>
            ) : grouped && view === "grid" ? (
              dayGroups.map((g, gi) => (
                <section key={`${g.day}-${gi}`} aria-label={dayByDate.get(g.day)?.label ?? g.day}>
                  <GridDayHeading info={dayByDate.get(g.day) ?? null} day={g.day} stat={dayStats[g.day]} />
                  <GridView
                    photos={g.photos}
                    freshIds={freshIds}
                    onOpen={(i) => setOpenId(g.photos[i].id)}
                    onAdd={gi === dayGroups.length - 1 ? addAtEnd : undefined}
                    lookupCategory={lookupCategory}
                  />
                </section>
              ))
            ) : grouped && view === "feed" ? (
              dayGroups.map((g, gi) => (
                <section key={`${g.day}-${gi}`} aria-label={dayByDate.get(g.day)?.label ?? g.day} className="mx-auto max-w-[470px]">
                  <FeedDayDivider info={dayByDate.get(g.day) ?? null} day={g.day} stat={dayStats[g.day]} photos={g.photos} />
                  <FeedView
                    photos={g.photos}
                    freshIds={freshIds}
                    onOpen={(i) => setOpenId(g.photos[i].id)}
                    onAdd={gi === dayGroups.length - 1 ? addAtEnd : undefined}
                    onRemove={removeEnabled ? setRemoveTarget : undefined}
                    onEdit={removeEnabled && onPhotoUpdated ? startEdit : undefined}
                    canRemove={canRemovePhoto}
                    lookupCategory={lookupCategory}
                    showTime
                    isLiked={likes.isLiked}
                    onLike={canReact ? likePhoto : undefined}
                    onComments={(p) => setCommentsId(p.id)}
                    onTag={(tag) => {
                      filterWithin({ tag });
                      scrollToPhotos();
                    }}
                  />
                </section>
              ))
            ) : view === "grid" ? (
              <GridView
                photos={visible}
                freshIds={freshIds}
                onOpen={(i) => setOpenId(visible[i].id)}
                onAdd={addAtEnd}
                lookupCategory={lookupCategory}
              />
            ) : (
              <FeedView
                photos={visible}
                freshIds={freshIds}
                onOpen={(i) => setOpenId(visible[i].id)}
                onAdd={addAtEnd}
                onRemove={removeEnabled ? setRemoveTarget : undefined}
                onEdit={removeEnabled && onPhotoUpdated ? startEdit : undefined}
                canRemove={canRemovePhoto}
                lookupCategory={lookupCategory}
                showTime={multiDay}
                    isLiked={likes.isLiked}
                    onLike={canReact ? likePhoto : undefined}
                    onComments={(p) => setCommentsId(p.id)}
                onTag={(tag) => {
                  filterWithin({ tag });
                  scrollToPhotos();
                }}
              />
            )}
          </div>

          {hasMore && photos.length > 0 && (
            <div ref={moreRef} className="flex justify-center py-6">
              <button
                type="button"
                onClick={() => onLoadMore?.()}
                disabled={loadingMore}
                aria-busy={loadingMore}
                className="flex h-11 items-center gap-2 rounded-full border border-line-strong px-5 text-sm font-semibold text-ink-2 hover:bg-surface-3"
              >
                {loadingMore && <Spinner size={16} />}
                {loadingMore ? "Loading photos…" : "Load more photos"}
              </button>
            </div>
          )}

          {showBadge && (
            <p className="mt-10 text-center text-xs text-ink-3">
              <Link href="/" className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 transition-colors hover:bg-surface-3 hover:text-ink">
                <LogoIcon size={13} /> Made with Snap & Share
              </Link>
            </p>
          )}
        </main>
      </div>

      {/* Floating "Add photos" (guests and the host, while uploads are open). */}
      {canUpload && isActive && (
        <AddPhotoFab
          onClick={openUpload}
          hidden={uploadOpen || openIndex >= 0 || commentsId !== null || removeTarget !== null || editTarget !== null || editOpen || infoOpen || qrOpen || planOpen}
        />
      )}

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Album navigation"
        className="glass fixed inset-x-0 bottom-0 z-30 flex items-center justify-between border-t border-line bg-glass px-7 pb-[max(14px,env(safe-area-inset-bottom))] pt-1.5 lg:hidden"
      >
        <BarItem active={view === "grid"} onClick={() => showView("grid")} icon={<AlbumIcon size={24} filled={view === "grid"} />}>
          Album
        </BarItem>
        {isHost && !closed && (
          <button
            type="button"
            onClick={goToInvite}
            aria-label="Show guest QR"
            className="flex h-11 w-[60px] items-center justify-center rounded-[14px] bg-btn text-btn-ink transition-transform active:scale-95"
          >
            <QrIcon size={22} />
          </button>
        )}
        <BarItem active={view === "feed"} onClick={() => showView("feed")} icon={<FeedIcon size={24} filled={view === "feed"} />}>
          Feed
        </BarItem>
      </nav>

      {canUpload && (
        <Sheet
          open={uploadOpen}
          onClose={requestCloseUpload}
          title="New photo"
          footer={
            confirmDiscard ? (
              <div role="alertdialog" aria-label="Discard photos?" className="flex flex-col gap-3">
                <div>
                  <p className="text-[15px] font-semibold">
                    Discard {uploadStatus.staged === 1 ? "this photo" : `${uploadStatus.staged} photos`}?
                  </p>
                  <p className="mt-0.5 text-[13px] text-ink-3">
                    {uploadStatus.staged === 1 ? "It hasn’t" : "They haven’t"} been shared yet.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    data-autofocus
                    onClick={() => setConfirmDiscard(false)}
                    className="flex h-12 flex-1 items-center justify-center rounded-full bg-btn text-[15px] font-semibold text-btn-ink"
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDiscard(false);
                      setUploadOpen(false);
                    }}
                    className="flex h-12 flex-1 items-center justify-center rounded-full border border-line-strong text-[15px] font-semibold text-danger hover:bg-danger-bg"
                  >
                    Discard
                  </button>
                </div>
              </div>
            ) : undefined
          }
        >
          {demo ? (
            <div className="pb-2 text-center">
              <p className="mx-auto max-w-xs text-[15px] text-ink-2">
                This is a demo album, so uploads are switched off. Make your own album to try it for real.
              </p>
              <Link
                href="/#create"
                className="mt-5 flex h-14 items-center justify-between rounded-full bg-btn pl-[22px] pr-2 text-base font-semibold text-btn-ink"
              >
                Create an album
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-ink">
                  <ArrowRightIcon size={18} />
                </span>
              </Link>
            </div>
          ) : (
            <UploadConsent>
            <PhotoUploadForm
              eventId={eventId}
              categories={categories}
              hashtags={hashtags}
              defaultName={isHost ? "Host" : undefined}
              hostToken={isHost && !demo ? hostToken : undefined}
              onStatusChange={setUploadStatus}
              dayChoices={isHost && multiDay ? allDays : undefined}
              defaultDay={activeDay ?? todayInfo?.day ?? allDays[0]?.day ?? null}
              onUploaded={(n, landed) => {
                setUploadOpen(false);
                const hiddenDay = mode === "guest" ? landed.map((d) => dayByDate.get(d)).find((d) => d?.hidden) : undefined;
                if (hiddenDay) {
                  notify(`${n === 1 ? "1 photo" : `${n} photos`} added. ${weekdayName(hiddenDay.day)} is private for now; the host will share it later.`);
                  loadOwnHidden();
                  return;
                }
                notify(n === 1 ? "Shared to the album" : `${n} photos shared to the album`);
                // New photos land at the top (newest first). If the uploader is
                // further down (e.g. used the "Add a photo" tile at the end),
                // bring them back up so they see theirs arrive.
                const tabs = tabsRef.current;
                if (tabs && tabs.getBoundingClientRect().top < 0) {
                  tabs.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              }}
            />
            </UploadConsent>
          )}
        </Sheet>
      )}

      <Sheet open={qrOpen} onClose={() => setQrOpen(false)} title="Invite guests">
        {qrOpen && (
          <QRCodeCard
            eventName={eventName}
            guestUrl={resolveGuestUrl()}
            onNotify={notify}
            badge={showBadge}
            eventId={eventId}
            hostToken={isHost ? hostToken : undefined}
            canCustomize={isHost}
            cardText={event.card_text}
          />
        )}
      </Sheet>

      {isHost && hostToken && !demo && (
        <GuestListSheet open={guestsOpen} onClose={() => setGuestsOpen(false)} eventId={eventId} hostToken={hostToken} onNotify={notify} />
      )}

      {isHost && hostToken && (
        <DownloadAlbumSheet
          open={downloadOpen}
          onClose={() => setDownloadOpen(false)}
          eventId={eventId}
          hostToken={hostToken}
          multiDay={multiDay}
          hasHiddenDays={multiDay && (event.hidden_days ?? []).length > 0}
        />
      )}

      {isHost && planStatus && (
        <PlanSheet
          open={planOpen}
          onClose={() => setPlanOpen(false)}
          status={planStatus}
          plans={plans}
          addOns={addOns}
          paymentsEnabled={paymentsEnabled && !demo}
          eventId={eventId}
          hostToken={hostToken}
          initialSelected={initialUpgrade}
        />
      )}

      <EventInfoSheet
        event={event}
        days={days}
        dayStats={dayStats}
        onPickDay={(d) => {
          setInfoOpen(false);
          selectDay(d);
        }}
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        onEdit={
          showEdit
            ? () => {
                setInfoOpen(false);
                setEditOpen(true);
              }
            : undefined
        }
      />

      {editOpen && showEdit && (
        <EditEventSheet
          event={event}
          hostToken={canEdit ? hostToken : undefined}
          onDemoSave={onDemoEdit}
          onClose={() => setEditOpen(false)}
          onSaved={notify}
          categories={categories}
          onCategoriesSaved={onCategoriesSaved}
          hashtags={hashtags}
          onHashtagsSaved={onHashtagsSaved}
          dayStats={dayStats}
          photoCap={planStatus?.photoCap ?? null}
        />
      )}

      {openIndex >= 0 && (
        <StoryViewer
          photos={visible}
          index={openIndex}
          onIndexChange={(i) => setOpenId(visible[i].id)}
          onClose={() => setOpenId(null)}
          onRemove={removeEnabled ? setRemoveTarget : undefined}
          onEdit={removeEnabled && onPhotoUpdated ? startEdit : undefined}
          canRemove={canRemovePhoto}
          removeLabel={(p) => (canRemove ? "Remove photo" : isMine(p) ? "Delete my photo" : "Remove photo")}
          paused={removeTarget !== null || editTarget !== null || commentsId !== null}
          lookupCategory={lookupCategory}
          isLiked={likes.isLiked}
          onLike={canReact ? likePhoto : undefined}
          onComments={(p) => setCommentsId(p.id)}
          days={multiDay ? days : undefined}
          onMove={canRemove && multiDay ? startMove : undefined}
          onTag={(tag) => {
            setOpenId(null);
            filterWithin({ tag });
            scrollToPhotos();
          }}
        />
      )}

      {/* Comments: after the viewer so the sheet sits on top of it. */}
      <CommentsSheet
        photo={commentsPhoto}
        onClose={() => setCommentsId(null)}
        eventId={eventId}
        hostToken={isHost && !demo ? hostToken : undefined}
        isHost={isHost}
        canComment={canReact}
        demo={demo}
        onCounts={(id, counts) => onPhotoCounts?.(id, counts)}
        onNotify={notify}
      />

      {/* Host: move a photo to another day; after the viewer so it sits on top. */}
      <Sheet open={moveTarget !== null} onClose={() => !moving && setMoveTarget(null)} title="Move to another day">
        {moveTarget && (
          <div className="flex flex-col gap-4">
            <p className="text-[14px] text-ink-2">
              Added at {formatTimeOf(moveTarget.created_at)} on {weekdayName(dayOfTimestamp(moveTarget.created_at))}.
              {isSmallHours(moveTarget.created_at) && ` Still part of ${weekdayName(previousDay(dayOfTimestamp(moveTarget.created_at)))} night?`}
            </p>
            <DayChoiceList days={allDays} value={moveDay} onChange={setMoveDay} current={moveTarget.event_day} />
            <button
              type="button"
              onClick={saveMove}
              disabled={moving || !moveDay}
              aria-busy={moving}
              className="flex h-14 items-center justify-center gap-2.5 rounded-full bg-btn text-base font-semibold text-btn-ink transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {moving && <Spinner />}
              {moving ? "Moving…" : `Move to ${dayByDate.get(moveDay ?? "")?.label ?? "this day"}`}
            </button>
          </div>
        )}
      </Sheet>

      {/* 8–14 day events: jump to a day. */}
      <Sheet open={jumpOpen} onClose={() => setJumpOpen(false)} title="Jump to a day">
        <JumpToDay
          days={days}
          active={activeDay}
          onPick={(d) => {
            setJumpOpen(false);
            selectDay(d);
          }}
        />
      </Sheet>

      {/* Edit a photo's category / hashtags; after the viewer so it sits on top. */}
      <Sheet
        open={editTarget !== null}
        onClose={() => !savingEdit && setEditTarget(null)}
        title="Edit photo"
      >
        {editTarget && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-3">
              <span className="relative h-[52px] w-[52px] shrink-0 overflow-hidden rounded-[12px] bg-surface-3">
                <Image src={photoSrc(editTarget)} alt="" fill sizes="52px" className="object-cover" />
              </span>
              <p className="text-[15px] text-ink-2">Change the category and hashtags. Everyone sees the update.</p>
            </div>
            {categories.length === 0 && hashtags.length === 0 ? (
              <p className="text-[15px] text-ink-2">This album has no categories or hashtags yet.</p>
            ) : (
              <>
                <PromptChips categories={categories} selectedId={editCategory} onSelect={setEditCategory} />
                <HashtagChips hashtags={hashtags} selected={editTags} onChange={setEditTags} disabled={savingEdit} />
              </>
            )}
            <button
              type="button"
              onClick={saveEdit}
              disabled={savingEdit}
              aria-busy={savingEdit}
              className="flex h-14 items-center justify-center gap-2.5 rounded-full bg-btn text-base font-semibold text-btn-ink transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {savingEdit && <Spinner />}
              {savingEdit ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </Sheet>

      {/* Rendered after the story viewer so it sits on top of it. */}
      <Sheet
        open={removeTarget !== null}
        onClose={() => !removing && setRemoveTarget(null)}
        title={removingOwn ? "Delete your photo?" : "Remove this photo?"}
      >
        {removeTarget && (
          <div className="pb-1">
            <div className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-3">
              <span className="relative h-16 w-[52px] shrink-0 overflow-hidden rounded-xl bg-surface-2">
                <Image src={photoSrc(removeTarget)} alt="" fill sizes="52px" className="object-cover" />
              </span>
              <div className="min-w-0 text-sm">
                <div className="truncate font-semibold">
                  {removingOwn ? "Your photo" : `${removeTarget.guest_name || "Guest"}'s photo`}
                </div>
                <div className="text-ink-3">It disappears for everyone, straight away. This can&apos;t be undone.</div>
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={removePhoto}
                disabled={removing}
                aria-busy={removing}
                className="flex h-14 items-center justify-center gap-2 rounded-full bg-danger text-base font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-progress dark:text-[#0E0E10]"
              >
                {removing ? <Spinner /> : <TrashIcon size={18} />}
                {removing ? "Removing…" : removingOwn ? "Delete my photo" : "Remove for everyone"}
              </button>
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                disabled={removing}
                className="flex h-[52px] items-center justify-center rounded-full border border-line-strong bg-surface text-[15px] font-semibold transition-colors hover:bg-surface-3 disabled:opacity-60"
              >
                Keep it
              </button>
            </div>
          </div>
        )}
      </Sheet>

      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4 lg:bottom-8"
      >
        {toast && (
          <span className="sheet-in flex min-h-11 items-center rounded-full bg-btn px-5 text-sm font-semibold text-btn-ink shadow-2">
            {toast}
          </span>
        )}
      </div>
    </div>
  );
}

/** "Friday" */
function weekdayName(day: string): string {
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(`${day}T00:00:00Z`).getUTCDay()];
}

/** "Fri 11" */
function formatDayChipShort(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${d.getUTCDate()}`;
}

function previousDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function dayOfTimestamp(ts: string): string {
  return dayOf(ts) ?? ts.slice(0, 10);
}

function formatTimeOf(ts: string): string {
  return formatTimeSA(ts) ?? "";
}

function Stat({ label, children, onClick }: { label: string; children: ReactNode; onClick?: () => void }) {
  if (onClick) {
    return (
      <div>
        <dt className="sr-only">{label}</dt>
        <dd>
          <button type="button" onClick={onClick} aria-label={`${label}: see who's posted`} className="flex w-full flex-col items-center rounded-xl transition-colors active:bg-surface-3">
            <span className="text-xl font-semibold tracking-[-0.03em]">{children}</span>
            <span aria-hidden="true" className="mono text-[10px] text-ink-3 underline decoration-dotted underline-offset-2">
              {label}
            </span>
          </button>
        </dd>
      </div>
    );
  }
  return (
    <div className="flex flex-col-reverse items-center">
      <dt className="mono text-[10px] text-ink-3">{label}</dt>
      <dd className="text-xl font-semibold tracking-[-0.03em]">{children}</dd>
    </div>
  );
}

function Highlight({
  label,
  title,
  emoji,
  bg,
  color,
  pressed,
  onClick,
}: {
  label: string;
  title?: string;
  emoji: string;
  bg: string;
  color?: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={title ? `Show ${title} photos` : "Show all photos"}
      onClick={onClick}
      className="flex w-[66px] shrink-0 flex-col items-center gap-1.5 rounded-2xl text-ink transition-transform active:scale-[0.94] lg:w-20 lg:gap-2"
    >
      <span
        className={`block h-[62px] w-[62px] rounded-full border-[1.5px] p-0.5 lg:h-20 lg:w-20 lg:p-[3px] ${
          pressed ? "border-ink" : "border-line-strong"
        }`}
      >
        <span
          aria-hidden="true"
          className="flex h-full w-full items-center justify-center rounded-full text-2xl lg:text-[30px]"
          style={{ background: bg, color }}
        >
          {emoji}
        </span>
      </span>
      <span className={`max-w-full truncate text-xs lg:text-[13px] ${pressed ? "font-bold" : "font-medium"}`}>{label}</span>
    </button>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex h-11 items-center justify-center gap-2 border-b-2 transition-colors lg:-mt-px lg:h-[52px] lg:border-b-0 lg:border-t-[1.5px] ${
        active ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink-2"
      }`}
    >
      {icon}
      <span className="mono sr-only text-xs lg:not-sr-only">{children}</span>
    </button>
  );
}

function BarItem({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex h-12 w-[60px] flex-col items-center justify-center gap-[3px] rounded-xl ${active ? "text-ink" : "text-ink-3"}`}
    >
      {icon}
      <span className="text-[10px] font-semibold">{children}</span>
    </button>
  );
}

function SideItem({
  active = false,
  onClick,
  icon,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex h-12 items-center gap-3.5 rounded-xl px-3 text-left text-[15px] transition-colors hover:bg-surface-3 ${
        active ? "bg-surface-2 font-bold" : "font-medium"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function EmptyState({
  mode,
  onAdd,
  onInvite,
}: {
  mode: AlbumMode;
  onAdd: () => void;
  onInvite: () => void;
}) {
  return (
    <div className="px-8 pb-10 pt-12 text-center lg:pt-16">
      <div aria-hidden="true" className="relative mx-auto h-[150px] w-[260px]">
        <span className="absolute left-1/2 top-5 -ml-28 h-[116px] w-[92px] -rotate-12 rounded-2xl bg-[var(--deco-1)]" />
        <span className="absolute left-1/2 top-5 ml-5 h-[116px] w-[92px] rotate-12 rounded-2xl bg-[var(--deco-2)]" />
        <span className="absolute left-1/2 top-1.5 -ml-[50px] flex h-32 w-[100px] items-center justify-center rounded-[18px] border-2 border-dashed border-line-strong bg-surface text-ink-2">
          <PlusIcon size={34} strokeWidth={2} />
        </span>
      </div>
      <h2 className="hd mt-6 text-[30px] leading-[1.05]">
        No photos yet.
        <br />
        <span className="text-mute">Be the first.</span>
      </h2>
      <p className="mx-auto mt-2.5 max-w-xs text-[15px] text-ink-2">
        {mode === "host"
          ? "Share the QR code — every photo guests add shows up here live."
          : "The album is live — everything you add shows up for every guest."}
      </p>
      {mode !== "viewer" && (
        <button
          type="button"
          onClick={mode === "host" ? onInvite : onAdd}
          className="mt-6 inline-flex h-14 items-center gap-3.5 rounded-full bg-btn pl-[22px] pr-2 text-base font-semibold text-btn-ink transition-opacity hover:opacity-90 active:scale-[0.98]"
        >
          {mode === "host" ? "Show the guest QR" : "Take the first photo"}
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-ink">
            {mode === "host" ? <ArrowRightIcon size={18} /> : <CameraIcon size={18} strokeWidth={2.2} />}
          </span>
        </button>
      )}
    </div>
  );
}
