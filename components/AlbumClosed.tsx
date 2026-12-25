import Link from "next/link";
import { LockIcon } from "@/components/icons";

// What guests (and anyone without the host link) see once an album has
// closed: past its expiry date, in the grace period before deletion
// (lib/plans.ts → GRACE_DAYS). No photos, names or counts.

export default function AlbumClosed({ name }: { name: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-24 text-center">
      <div aria-hidden="true" className="relative h-[150px] w-[140px]">
        <span className="absolute inset-0 -rotate-6 rounded-[18px] border-2 border-dashed border-line-strong bg-surface" />
        <span className="absolute inset-0 flex items-center justify-center text-ink-3">
          <LockIcon size={40} />
        </span>
      </div>
      <h1 className="hd mt-7 max-w-md text-[30px] leading-[1.05]">
        {name} <br />
        <span className="text-mute">has closed.</span>
      </h1>
      <p className="mt-3 max-w-sm text-[15px] leading-normal text-ink-2">
        This album isn&apos;t open to guests any more. If you&apos;d like a copy of the photos, ask the host: they can still download them for a
        few days.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-14 items-center rounded-full bg-btn px-6 text-[15px] font-semibold text-btn-ink transition-opacity hover:opacity-90"
      >
        Start your own album
      </Link>
    </div>
  );
}
