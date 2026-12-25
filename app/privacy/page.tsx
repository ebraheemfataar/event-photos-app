import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { type LegalSection } from "@/components/LegalPage";
import { SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy policy · Snap & Share",
  description: "What Snap & Share collects, why, who can see it, how long it's kept and how to have it deleted (POPIA).",
};

// Written for how Snap & Share works today and South Africa's POPIA. Have it
// reviewed with the terms before launch (docs/LAUNCH.md). Keep it in step with
// the code: if something new is collected or a new service is added, update
// this page.
const UPDATED = "23 December 2026";

const SECTIONS: LegalSection[] = [
  {
    id: "who",
    title: "1. Who we are",
    body: (
      <p>
        Snap &amp; Share is a South African service for shared event photo albums. We are the &ldquo;responsible party&rdquo; for the personal
        information described here under the Protection of Personal Information Act (POPIA). You can reach us at{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </p>
    ),
  },
  {
    id: "collect",
    title: "2. What we collect",
    body: (
      <>
        <p>
          <strong>If you add photos (guests and hosts):</strong>
        </p>
        <ul>
          <li>The photos you choose to share. We remove location (GPS) and other camera details before they&apos;re stored.</li>
          <li>The name you type, if any (it&apos;s optional), and the photo prompt you pick.</li>
          <li>
            A random ID created on your phone, so you can delete your own photos and so we can limit abuse. We only store a scrambled
            (hashed) version of it.
          </li>
          <li>
            A scrambled version of your network address, only to stop too many uploads at once. We never store the address itself.
          </li>
        </ul>
        <p>
          <strong>If you create an album:</strong> the details you enter (event name, type, date, note, links, cover and poster images,
          theme). If you buy a plan, your <strong>email address</strong> (for the receipt and reminders) and a record of the payment
          (plan, amount, date and PayFast&apos;s reference).
        </p>
        <p>
          <strong>What we don&apos;t collect:</strong> no accounts or passwords, no card or bank details (PayFast handles those), no
          advertising or tracking cookies, and no analytics that follow you across sites.
        </p>
        <p>
          <strong>Stored on your own phone, not with us:</strong> your light/dark setting, the random ID above, which photos you added (so
          the &ldquo;Delete my photo&rdquo; button shows) and the albums you host on that device. Clearing your browser data removes them.
        </p>
      </>
    ),
  },
  {
    id: "why",
    title: "3. Why we use it",
    body: (
      <ul>
        <li>
          <strong>To run the album you asked for:</strong> storing photos and showing them to people with the album&apos;s link.
        </li>
        <li>
          <strong>To keep it safe:</strong> upload limits, blocking fake files, and removing content that breaks our{" "}
          <Link href="/terms">terms</Link>.
        </li>
        <li>
          <strong>For payments:</strong> applying the plan you bought, sending your receipt, and keeping the records tax law requires.
        </li>
        <li>
          <strong>To remind you</strong> before your album closes and is deleted, so you can download or keep it: only if you give us an
          email address for that (on the album, or when paying). You can turn reminders off on the album at any time.
        </li>
      </ul>
    ),
  },
  {
    id: "see",
    title: "4. Who can see your photos",
    body: (
      <>
        <p>
          <strong>Anyone who has the album&apos;s link or QR code</strong> can see its photos and the names next to them. Albums aren&apos;t
          listed or searchable, and search engines are asked not to index them. The host can remove any photo, and you can delete the photos
          you added from the same phone.
        </p>
        <p>We don&apos;t sell personal information, and we never use your photos for advertising.</p>
      </>
    ),
  },
  {
    id: "share",
    title: "5. Services we use",
    body: (
      <>
        <p>We only share information with the services that run Snap &amp; Share, and only what each one needs:</p>
        <ul>
          <li>
            <strong>Supabase</strong>: the database and private photo storage.
          </li>
          <li>
            <strong>Vercel</strong>: hosting the website.
          </li>
          <li>
            <strong>PayFast</strong>: payments (they receive your payment details directly; we never see them).
          </li>
          <li>
            <strong>Resend</strong>: sending receipt and reminder emails.
          </li>
        </ul>
        <p>
          Some of these services may store or process information outside South Africa. We only use providers that protect it to a
          standard comparable to POPIA.
        </p>
      </>
    ),
  },
  {
    id: "keep",
    title: "6. How long we keep it",
    body: (
      <>
        <p>
          An album, its photos, names and files are kept for the period of its plan (shown to the host). Then the album closes to
          guests, and seven days later it is <strong>permanently deleted</strong>, including the host&apos;s reminder email address. A photo that the host or its owner deletes disappears from the album straight away, and
          its file is deleted from storage at the same time (a copy someone&apos;s browser already loaded can stay cached for up to an hour).
        </p>
        <p>Payment records are kept for as long as tax law requires (currently five years), even after the album is deleted.</p>
      </>
    ),
  },
  {
    id: "rights",
    title: "7. Your rights",
    body: (
      <>
        <p>Under POPIA you can ask us:</p>
        <ul>
          <li>what personal information we hold about you;</li>
          <li>to correct it, or to delete it (for example a photo of you that someone else shared);</li>
          <li>to stop using it, where the law allows.</li>
        </ul>
        <p>
          Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the album&apos;s link and what you&apos;d like us to do. For a
          photo you&apos;re in, you can also ask the host to remove it. If you&apos;re not happy with how we handled a request, you can
          complain to the{" "}
          <a href="https://inforegulator.org.za" target="_blank" rel="noreferrer">
            Information Regulator
          </a>
          .
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "8. Keeping it safe",
    body: (
      <p>
        Photos are stored privately and only served to people with the album&apos;s link, over an encrypted connection. Location data is
        removed before upload, uploads are checked on our server, and payments go through PayFast. No system is perfectly secure, so keep your
        own copies of photos that matter to you, and keep your host link private.
      </p>
    ),
  },
  {
    id: "children",
    title: "9. Photos of children",
    body: (
      <p>
        Events often include children. Hosts and guests should only share photos they&apos;re comfortable with everyone at the event seeing.
        A parent or guardian can ask the host, or us, to remove a photo of their child at any time.
      </p>
    ),
  },
  {
    id: "changes",
    title: "10. Changes",
    body: <p>We&apos;ll update this page if what we collect or how we use it changes; the date at the top shows the latest version.</p>,
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      updated={UPDATED}
      intro="The short version: we collect as little as we can, your photos are only visible to people with the album's link, location data is removed, nothing is sold, and albums are deleted when their plan ends."
      sections={SECTIONS}
      related={{ href: "/terms", label: "Terms & refund policy" }}
    />
  );
}
