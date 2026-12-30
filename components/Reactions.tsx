"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Sheet from "@/components/Sheet";
import Spinner from "@/components/Spinner";
import { CommentIcon, HeartIcon, LockIcon, TrashIcon } from "@/components/icons";
import { getGuestId, getGuestName, setGuestName } from "@/lib/guestId";
import { addComment, deleteComment, fetchComments, fetchMyLikes, setPhotoLiked } from "@/lib/reactionActions";
import { COMMENT_MAX, QUICK_EMOJI, cleanComment, nextLikeCount, shortCount } from "@/lib/reactions";
import { avatarSwatch, initialOf, timeAgo } from "@/lib/display";
import type { Photo, PhotoComment } from "@/lib/types";

// Likes & comments (Phase 5, 0022). Likes are optimistic: the heart fills and
// the count moves at once, and roll back with a quiet message if the save
// fails. Comments go through the server too (rate limits, blocked guests).

export type Counts = { like_count?: number; comment_count?: number };

/** This browser's likes in an album, and liking / unliking. On /demo
 * nothing is saved. */
export function useLikes({
  eventId,
  hostToken,
  demo,
  onCounts,
}: {
  eventId: string;
  hostToken?: string;
  demo: boolean;
  onCounts: (photoId: string, counts: Counts) => void;
}) {
  const [liked, setLikedIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    // After mount: the guest id lives in localStorage.
    fetchMyLikes({ eventId, guestId: getGuestId() })
      .then((ids) => {
        if (!cancelled && ids.length) setLikedIds((prev) => new Set([...prev, ...ids]));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eventId, demo]);

  function apply(id: string, on: boolean) {
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  /** Returns a message to show if the save failed (already rolled back). */
  async function setLiked(photo: Photo, on: boolean): Promise<string | null> {
    const was = liked.has(photo.id);
    if (was === on) return null;
    const before = photo.like_count ?? 0;
    apply(photo.id, on);
    onCounts(photo.id, { like_count: nextLikeCount(before, was, on) });
    if (demo) return null;
    try {
      const res = await setPhotoLiked({ eventId, photoId: photo.id, guestId: getGuestId(), liked: on, hostToken });
      if (res.ok) {
        onCounts(photo.id, { like_count: res.likes });
        return null;
      }
      apply(photo.id, was);
      onCounts(photo.id, { like_count: before });
      return res.error;
    } catch {
      apply(photo.id, was);
      onCounts(photo.id, { like_count: before });
      return on ? "Couldn't save that like. Check your connection." : "Couldn't remove that like.";
    }
  }

  return { isLiked: (id: string) => liked.has(id), setLiked };
}

/** The heart under a feed post: a real button with aria-pressed and the
 * count in its label. */
export function LikeButton({ liked, count, onToggle, disabled = false }: { liked: boolean; count: number; onToggle: () => void; disabled?: boolean }) {
  const [popKey, setPopKey] = useState(0);
  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={`${liked ? "Unlike" : "Like"} photo, ${count === 1 ? "1 like" : `${count} likes`}`}
      disabled={disabled}
      onClick={() => {
        if (!liked) setPopKey((k) => k + 1);
        onToggle();
      }}
      className={`flex h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition-colors hover:bg-surface-3 disabled:opacity-50 ${
        liked ? "text-accent" : "text-ink"
      }`}
    >
      <span key={popKey} className={popKey ? "heart-pop flex" : "flex"}>
        <HeartIcon size={26} filled={liked} />
      </span>
      {count > 0 && <span className="text-ink">{shortCount(count)}</span>}
    </button>
  );
}

export function CommentButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={count === 0 ? "Comment" : `Comments, ${count}`}
      className="flex h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-3"
    >
      <CommentIcon size={25} />
      {count > 0 && <span>{shortCount(count)}</span>}
    </button>
  );
}

const DOUBLE_TAP_MS = 280;

/** Wraps a photo: one tap opens it, a double tap likes it (never unlikes)
 * with a white heart burst. */
export function DoubleTapLike({
  onOpen,
  onLike,
  label,
  className,
  children,
}: {
  onOpen: () => void;
  /** Absent = double tap does nothing special (album closed). */
  onLike?: () => void;
  label: string;
  className: string;
  children: ReactNode;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [burst, setBurst] = useState(0);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function handleClick() {
    if (!onLike) return onOpen();
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      onLike();
      setBurst((b) => b + 1);
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      onOpen();
    }, DOUBLE_TAP_MS);
  }

  return (
    <button type="button" onClick={handleClick} aria-label={onLike ? `${label}. Double-tap to like` : label} className={className}>
      {children}
      {burst > 0 && (
        <span
          key={burst}
          aria-hidden="true"
          onAnimationEnd={() => setBurst(0)}
          className="heart-burst pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.35)]"
        >
          <HeartIcon size={96} filled strokeWidth={0} />
        </span>
      )}
    </button>
  );
}

/** Small counts on grid tiles (only when there are any). */
export function TileCounts({ likes, comments }: { likes: number; comments: number }) {
  if (likes <= 0 && comments <= 0) return null;
  return (
    <span
      aria-hidden="true"
      className="absolute bottom-1.5 left-1.5 flex h-6 items-center gap-2 rounded-full bg-black/45 px-2 text-[11px] font-bold text-white backdrop-blur-sm"
    >
      {likes > 0 && (
        <span className="flex items-center gap-1">
          <HeartIcon size={12} filled strokeWidth={0} />
          {shortCount(likes)}
        </span>
      )}
      {comments > 0 && (
        <span className="flex items-center gap-1">
          <CommentIcon size={12} filled strokeWidth={0} />
          {shortCount(comments)}
        </span>
      )}
    </span>
  );
}

/** Bottom sheet with a photo's comments: list, 6 quick emoji, a comment box
 * "as <name>". The host can remove any comment; a guest their own. */
export function CommentsSheet(props: {
  /** The photo whose comments are open (null = closed). */
  photo: Photo | null;
  onClose: () => void;
  eventId: string;
  hostToken?: string;
  isHost: boolean;
  /** False once the album has closed: comments can be read, not added. */
  canComment: boolean;
  demo: boolean;
  onCounts: (photoId: string, counts: Counts) => void;
  onNotify: (message: string) => void;
}) {
  // A fresh panel per photo: its draft, name and list start clean.
  return props.photo ? <CommentsPanel key={props.photo.id} {...props} photo={props.photo} /> : null;
}

function CommentsPanel({
  photo,
  onClose,
  eventId,
  hostToken,
  isHost,
  canComment,
  demo,
  onCounts,
  onNotify,
}: Parameters<typeof CommentsSheet>[0] & { photo: Photo }) {
  const serverCount = photo.comment_count ?? 0;
  const liveRev = photo.live_rev ?? 0;
  const [comments, setComments] = useState<PhotoComment[]>([]);
  const [fetched, setFetched] = useState(false);
  const [draft, setDraft] = useState("");
  // The name from their upload / last comment. The panel only mounts after a
  // tap, so reading localStorage here can't upset hydration.
  const [name, setName] = useState(() => getGuestName() || (isHost ? "Host" : ""));
  const [editingName, setEditingName] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listEnd = useRef<HTMLDivElement>(null);
  const loaded = demo || fetched;
  const countRef = useRef(0);
  useEffect(() => {
    countRef.current = comments.length;
  });

  // Load on open, and again when someone else's comment arrives live (our
  // own posts update the list and the count together).
  const seenRev = useRef(liveRev);
  useEffect(() => {
    if (demo) return;
    const liveChange = seenRev.current !== liveRev;
    seenRev.current = liveRev;
    if (fetched && !liveChange && countRef.current === serverCount) return;
    let cancelled = false;
    fetchComments({ eventId, photoId: photo.id, guestId: getGuestId(), hostToken })
      .then((rows) => {
        if (cancelled) return;
        setComments(rows);
        setFetched(true);
      })
      .catch(() => {
        if (!cancelled) setFetched(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.id, serverCount, liveRev, eventId, hostToken, demo]);

  useEffect(() => {
    if (loaded) listEnd.current?.scrollIntoView({ block: "end" });
  }, [loaded, comments.length]);

  const shown = comments;
  const askName = !isHost && (editingName || !name);

  async function post(text: string) {
    if (posting) return;
    const body = cleanComment(text);
    if (!body) {
      setError(`Write something first (up to ${COMMENT_MAX} characters).`);
      return;
    }
    setError(null);
    if (demo) {
      const c: PhotoComment = { id: `demo-${shown.length}-${body.length}`, name: name || "Guest", body, created_at: new Date().toISOString(), by_host: isHost, mine: true };
      setComments([...shown, c]);
      onCounts(photo.id, { comment_count: shown.length + 1 });
      setDraft("");
      return;
    }
    setPosting(true);
    try {
      const res = await addComment({ eventId, photoId: photo.id, guestId: getGuestId(), body, name: name.trim(), hostToken });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (!isHost && name.trim()) setGuestName(name);
      setEditingName(false);
      const next = [...shown.filter((c) => c.id !== res.comment.id), res.comment];
      setComments(next);
      onCounts(photo.id, { comment_count: Math.max(serverCount + 1, next.length) });
      setDraft("");
    } catch {
      setError("Couldn't post that comment. Check your connection.");
    } finally {
      setPosting(false);
    }
  }

  async function remove(c: PhotoComment) {
    const before = shown;
    const next = shown.filter((x) => x.id !== c.id);
    setComments(next);
    onCounts(photo.id, { comment_count: Math.max(0, serverCount - 1) });
    if (demo) return;
    try {
      const res = await deleteComment({ eventId, commentId: c.id, guestId: getGuestId(), hostToken });
      if (!res.ok) throw new Error(res.error);
      onNotify("Comment removed");
    } catch (e) {
      setComments(before);
      onCounts(photo.id, { comment_count: serverCount });
      onNotify(e instanceof Error && e.message ? e.message : "Couldn't remove that comment.");
    }
  }

  const over = [...draft].length > COMMENT_MAX;

  return (
    <Sheet
      open
      onClose={onClose}
      title={shown.length ? `Comments · ${shown.length}` : "Comments"}
      footer={
        canComment ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              post(draft);
            }}
            className="flex flex-col gap-2"
          >
            <div className="no-scrollbar -mx-1 flex justify-between overflow-x-auto">
              {QUICK_EMOJI.map((e) => (
                <button
                  key={e.name}
                  type="button"
                  disabled={posting}
                  onClick={() => post(e.ch)}
                  aria-label={`Comment ${e.name}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-2xl transition-transform hover:bg-surface-3 active:scale-90 disabled:opacity-50"
                >
                  {e.ch}
                </button>
              ))}
            </div>
            {askName && (
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                placeholder="Your name (optional)"
                aria-label="Your name"
                autoComplete="given-name"
                className="h-11 rounded-full border border-line-strong bg-surface px-4 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-ink"
              />
            )}
            <div className="flex items-center gap-2">
              <div className="flex h-12 min-w-0 flex-1 items-center rounded-full border border-line-strong bg-surface pl-4 pr-1.5 focus-within:border-ink">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={COMMENT_MAX + 20}
                  placeholder={name ? `Add a comment as ${name}…` : "Add a comment…"}
                  aria-label="Add a comment"
                  enterKeyHint="send"
                  className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3 focus-visible:shadow-none"
                />
                <button
                  type="submit"
                  disabled={posting || !draft.trim() || over}
                  className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-btn px-4 text-[14px] font-semibold text-btn-ink transition-opacity disabled:opacity-40"
                >
                  {posting && <Spinner size={14} />}
                  Post
                </button>
              </div>
            </div>
            <div className="flex min-h-5 items-center justify-between gap-3 px-1 text-[12px]">
              {error ? (
                <p role="alert" className="font-semibold text-danger">
                  {error}
                </p>
              ) : !isHost && name && !editingName ? (
                <p className="text-ink-3">
                  Commenting as <span className="font-semibold text-ink-2">{name}</span> ·{" "}
                  <button type="button" onClick={() => setEditingName(true)} className="font-semibold underline underline-offset-2">
                    Change
                  </button>
                </p>
              ) : (
                <span />
              )}
              {[...draft].length > COMMENT_MAX - 50 && (
                <span className={`mono shrink-0 ${over ? "font-semibold text-danger" : "text-ink-3"}`}>
                  {[...draft].length}/{COMMENT_MAX}
                </span>
              )}
            </div>
          </form>
        ) : (
          <p className="flex items-center gap-2 text-[13px] text-ink-3">
            <LockIcon size={14} /> This album has closed, so new comments are off.
          </p>
        )
      }
    >
      {isHost && (
        <p role="note" className="mb-3 flex items-center gap-2 rounded-xl bg-warn-bg px-3 py-2 text-[13px] text-warn-ink">
          <LockIcon size={14} /> Host view: you can remove any comment
        </p>
      )}
      {demo && (
        <p className="mb-3 rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-ink-2">This is a demo album: comments stay on this page.</p>
      )}
      {!loaded ? (
        <p className="flex justify-center py-10 text-ink-3">
          <Spinner size={18} />
        </p>
      ) : shown.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-[15px] font-semibold">No comments yet</p>
          <p className="mt-1 text-[13px] text-ink-3">{canComment ? "Say something nice, or tap an emoji." : "Nobody commented on this one."}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-4 pb-2" aria-live="polite">
          {shown.map((c) => {
            const who = c.name || "Guest";
            const swatch = avatarSwatch(c.name);
            const canRemove = isHost || c.mine;
            return (
              <li key={c.id} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold"
                  style={{ background: swatch.bg, color: swatch.ink }}
                >
                  {initialOf(c.name)}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-[13px]">
                    <span className="font-semibold text-ink">{who}</span>
                    {c.by_host && <span className="ml-1.5 rounded-full bg-surface-3 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-2">Host</span>}
                    <span className="ml-1.5 text-ink-3" suppressHydrationWarning>
                      {timeAgo(c.created_at)}
                    </span>
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-snug text-ink">{c.body}</p>
                </div>
                {canRemove && (
                  <button
                    type="button"
                    onClick={() => remove(c)}
                    aria-label={c.mine && !isHost ? "Delete my comment" : `Remove comment by ${who}`}
                    className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-danger transition-colors hover:bg-danger-bg"
                  >
                    <TrashIcon size={17} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div ref={listEnd} />
    </Sheet>
  );
}
