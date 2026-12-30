"use client";

import { useState } from "react";
import { formatTimeSA } from "@/lib/eventDays";
import Image from "next/image";
import type { Photo } from "@/lib/types";
import type { Category } from "@/lib/categories";
import { photoSrc, thumbSrc } from "@/lib/photoSrc";
import { avatarSwatch, initialOf, promptSwatch, timeAgo } from "@/lib/display";
import { ClockIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { CommentButton, DoubleTapLike, LikeButton, TileCounts } from "@/components/Reactions";
import { likesLine } from "@/lib/reactions";

type Common = {
  photos: Photo[];
  freshIds: Set<string>;
  onOpen: (index: number) => void;
  /** Shows an "add a photo" placeholder after the last photo. Pass it only
   * when the visitor can upload and every page of photos has loaded. */
  onAdd?: () => void;
  /** Finds a photo's category (the album's list, then the library). */
  lookupCategory: (id: string | null | undefined) => Category | undefined;
};

function altFor(photo: Photo) {
  return photo.guest_name ? `Photo by ${photo.guest_name}` : "Event photo";
}

/** ", 14 likes, 3 comments" for a tile's label (0022). */
function countsLabel(photo: Photo): string {
  const l = photo.like_count ?? 0;
  const c = photo.comment_count ?? 0;
  return `${l ? `, ${l} like${l === 1 ? "" : "s"}` : ""}${c ? `, ${c} comment${c === 1 ? "" : "s"}` : ""}`;
}

/** Image that shows a shimmer skeleton until it has loaded. */
function LoadingImage({ src, alt, sizes, unoptimized = false }: { src: string; alt: string; sizes: string; unoptimized?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded && <span aria-hidden="true" className="skeleton absolute inset-0" />}
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        unoptimized={unoptimized}
        onLoad={() => setLoaded(true)}
        className={`object-cover transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </>
  );
}

/** 3-column, 4:5 tiles, 2px gap, edge to edge on mobile. */
export function GridView({ photos, freshIds, onOpen, onAdd, lookupCategory }: Common) {
  return (
    <div className="grid grid-cols-3 gap-0.5 lg:gap-1">
      {photos.map((photo, i) => {
        const prompt = lookupCategory(photo.prompt_id);
        const fresh = freshIds.has(photo.id);
        return (
          <button
            key={photo.id}
            data-photo-id={photo.id}
            type="button"
            onClick={() => onOpen(i)}
            aria-label={`Open ${altFor(photo).toLowerCase()}${prompt ? `, ${prompt.label}` : ""}${countsLabel(photo)}`}
            className={`group relative aspect-[4/5] overflow-hidden bg-surface-2 lg:rounded-md ${fresh ? "arrive" : ""}`}
          >
            {(() => {
              // Uploaded thumbnail when there is one (already small: served as
              // is); otherwise the full photo, resized by next/image.
              const t = thumbSrc(photo);
              return <LoadingImage src={t.src} alt={altFor(photo)} sizes="(min-width: 1024px) 300px, 33vw" unoptimized={t.isThumb} />;
            })()}
            <span aria-hidden="true" className="absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/15" />
            <TileCounts likes={photo.like_count ?? 0} comments={photo.comment_count ?? 0} />
            {fresh && (
              <span className="absolute right-1.5 top-1.5 flex h-5 items-center rounded-full bg-white px-[7px] text-[10px] font-bold text-[#0E0E10]">
                NEW
              </span>
            )}
          </button>
        );
      })}
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="flex aspect-[4/5] flex-col items-center justify-center gap-2 border-2 border-dashed border-line-strong bg-surface text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink lg:rounded-md"
        >
          <PlusIcon size={28} strokeWidth={2} />
          <span className="text-xs font-semibold lg:text-sm">Add a photo</span>
        </button>
      )}
    </div>
  );
}

/** Full-width posts: avatar initial, name, time, prompt pill, photo. */
export function FeedView({
  photos,
  freshIds,
  onOpen,
  onAdd,
  onRemove,
  canRemove,
  lookupCategory,
  onTag,
  onEdit,
  showTime = false,
  isLiked,
  onLike,
  onComments,
}: Common & {
  /** Likes & comments (0022): is it liked from this browser; like / unlike
   * (absent once the album has closed); open a photo's comments. */
  isLiked?: (photoId: string) => boolean;
  onLike?: (photo: Photo, liked: boolean) => void;
  onComments?: (photo: Photo) => void;
  /** Multi-day events: show the time of day ("21:40") instead of "2h ago";
   * the day itself is in the section above (0019). */
  showTime?: boolean;
  /** Edit button (category / hashtags) wherever removing is allowed. */
  onEdit?: (photo: Photo) => void;
  /** A remove button on posts (host: all; guest: their own). */
  onRemove?: (photo: Photo) => void;
  canRemove?: (photo: Photo) => boolean;
  /** Tapping a hashtag under a post filters the album by it. */
  onTag?: (tag: string) => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[470px] flex-col gap-3 pt-2.5 lg:gap-6">
      {photos.map((photo, i) => {
        const prompt = lookupCategory(photo.prompt_id);
        const avatar = avatarSwatch(photo.guest_name);
        return (
          <article key={photo.id} data-photo-id={photo.id} className={freshIds.has(photo.id) ? "arrive" : ""}>
            <div className="flex h-[52px] items-center gap-2.5 px-3.5 lg:px-0">
              <span
                aria-hidden="true"
                className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                style={{ background: avatar.bg, color: avatar.ink }}
              >
                {initialOf(photo.guest_name)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{photo.guest_name || "Guest"}</div>
                <div className="flex items-center gap-1 text-xs text-ink-3" suppressHydrationWarning>
                  {showTime ? (
                    <>
                      <ClockIcon size={12} /> {formatTimeSA(photo.created_at)}
                    </>
                  ) : (
                    timeAgo(photo.created_at)
                  )}
                </div>
              </div>
              {prompt && (
                <span className="flex h-[30px] max-w-[55%] shrink-0 items-center gap-1.5 rounded-full border border-line-strong pl-1 pr-3 text-xs font-medium">
                  <span
                    aria-hidden="true"
                    className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-xs"
                    style={{ background: `var(--prompt-bg, ${promptSwatch(prompt.id).bg})` }}
                  >
                    {prompt.emoji}
                  </span>
                  <span className="truncate">{prompt.label}</span>
                </span>
              )}
              {onEdit && (canRemove?.(photo) ?? true) && (
                <button
                  type="button"
                  onClick={() => onEdit(photo)}
                  aria-label={`Edit category and hashtags of ${altFor(photo).toLowerCase()}`}
                  className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface-3 lg:mr-0"
                >
                  <PencilIcon size={18} />
                </button>
              )}
              {onRemove && (canRemove?.(photo) ?? true) && (
                <button
                  type="button"
                  onClick={() => onRemove(photo)}
                  aria-label={`Remove ${altFor(photo).toLowerCase()}`}
                  className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-danger transition-colors hover:bg-danger-bg lg:mr-0"
                >
                  <TrashIcon size={19} />
                </button>
              )}
            </div>
            <DoubleTapLike
              onOpen={() => onOpen(i)}
              onLike={onLike ? () => onLike(photo, true) : undefined}
              label={`Open ${altFor(photo).toLowerCase()}`}
              className="relative block aspect-[4/5] w-full cursor-zoom-in overflow-hidden bg-surface-2 lg:rounded-lg"
            >
              <LoadingImage
                src={photoSrc(photo)}
                alt={altFor(photo)}
                sizes="(min-width: 1024px) 470px, 100vw"
              />
            </DoubleTapLike>
            {onComments && (
              <div className="flex items-center gap-1 px-1.5 pt-1 lg:-mx-2 lg:px-0">
                <LikeButton
                  liked={isLiked?.(photo.id) ?? false}
                  count={photo.like_count ?? 0}
                  disabled={!onLike}
                  onToggle={() => onLike?.(photo, !(isLiked?.(photo.id) ?? false))}
                />
                <CommentButton count={photo.comment_count ?? 0} onClick={() => onComments(photo)} />
              </div>
            )}
            {onComments && likesLine(photo.like_count ?? 0, isLiked?.(photo.id) ?? false) && (
              <p className="px-3.5 text-sm font-semibold lg:px-0">{likesLine(photo.like_count ?? 0, isLiked?.(photo.id) ?? false)}</p>
            )}
            {photo.tags?.length > 0 && (
              <div className="flex flex-wrap gap-x-2.5 gap-y-1 px-3.5 pt-2 lg:px-0">
                {photo.tags.map((tag) =>
                  onTag ? (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onTag(tag)}
                      aria-label={`Show photos tagged ${tag}`}
                      className="text-sm font-semibold text-ink-2 hover:text-ink hover:underline"
                    >
                      #{tag}
                    </button>
                  ) : (
                    <span key={tag} className="text-sm font-semibold text-ink-2">
                      #{tag}
                    </span>
                  )
                )}
              </div>
            )}
            {onComments && (photo.comment_count ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => onComments(photo)}
                className="mx-3.5 mt-1 block text-sm text-ink-3 hover:text-ink lg:mx-0"
              >
                {photo.comment_count === 1 ? "View 1 comment" : `View all ${photo.comment_count} comments`}
              </button>
            )}
          </article>
        );
      })}
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="mx-3.5 flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-line-strong bg-surface px-6 py-10 text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink lg:mx-0"
        >
          <PlusIcon size={32} strokeWidth={2} />
          <span className="text-[15px] font-semibold">Add your photo</span>
          <span className="text-xs text-ink-3">It shows up here for everyone, live.</span>
        </button>
      )}
    </div>
  );
}

export function SkeletonGrid({ count = 9 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading photos" className="grid grid-cols-3 gap-0.5 lg:gap-1">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="skeleton aspect-[4/5] lg:rounded-md" />
      ))}
    </div>
  );
}
