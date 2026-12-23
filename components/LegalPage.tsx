import type { ReactNode } from "react";
import Link from "next/link";
import { LogoIcon } from "@/components/icons";
import { SUPPORT_EMAIL } from "@/lib/site";

export type LegalSection = { id: string; title: string; body: ReactNode };

/** Shared layout for /terms and /privacy: header, intro, contents, numbered
 * sections and the contact box. */
export default function LegalPage({
  title,
  updated,
  intro,
  sections,
  related,
}: {
  title: ReactNode;
  updated: string;
  intro: ReactNode;
  sections: LegalSection[];
  /** A link to the other legal page, shown under the intro. */
  related?: { href: string; label: string };
}) {
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header className="flex h-16 items-center px-[18px] md:h-[76px] md:px-10">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-btn text-btn-ink">
            <LogoIcon size={18} strokeWidth={2.2} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.02em]">Snap &amp; Share</span>
        </Link>
      </header>
      <main className="mx-auto max-w-2xl px-5 pb-20 pt-6">
        <div className="mono text-[11px] text-ink-3">Last updated {updated}</div>
        <h1 className="hd mt-2 text-[40px] leading-[1.02] md:text-[52px]">{title}</h1>
        <p className="mt-4 text-[17px] leading-relaxed text-ink-2">{intro}</p>
        {related && (
          <p className="mt-3 text-[15px] text-ink-2">
            See also:{" "}
            <Link href={related.href} className="font-semibold text-ink underline">
              {related.label}
            </Link>
          </p>
        )}

        <nav aria-label="On this page" className="mt-8 rounded-[20px] border border-line bg-surface p-4">
          <div className="mono mb-2 text-[10px] text-ink-3">On this page</div>
          <ol className="grid gap-1 text-sm sm:grid-cols-2">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-ink-2 hover:text-ink hover:underline">
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-10 flex flex-col gap-10">
          {sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-6">
              <h2 className="text-xl font-semibold tracking-[-0.01em]">{s.title}</h2>
              <div className="mt-3 flex flex-col gap-3 text-[15px] leading-relaxed text-ink-2 [&_a]:font-semibold [&_a]:text-ink [&_a]:underline [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-ink [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1.5">
                {s.body}
              </div>
            </section>
          ))}

          <section id="contact" className="scroll-mt-6 rounded-[22px] border border-line bg-surface p-5">
            <h2 className="text-xl font-semibold tracking-[-0.01em]">Contact us</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
              Questions, refunds or privacy requests:{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-ink underline">
                {SUPPORT_EMAIL}
              </a>
              . Include your album&apos;s link (and, for payments, the PayFast reference from your receipt) so we can find it quickly.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
