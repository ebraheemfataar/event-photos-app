import { createServiceClient } from "@/lib/supabase/server";
import { deleteEventCompletely } from "@/lib/eventCleanup";
import { emailConfigured, sendEmail } from "@/lib/email";
import { expiryReminderEmail } from "@/lib/emailTemplates";
import { getAlbumStats } from "@/lib/data";
import { deletesAt, GRACE_DAYS } from "@/lib/plans";

// Daily job (vercel.json → crons). Vercel Cron calls this with
// `Authorization: Bearer $CRON_SECRET`; anything else is 401.
//
// 1. Reminders (0020): emails hosts with a reminder address (events.host_email)
//    7 days and 1 day before their album closes, with links to download
//    everything or keep it longer. Each album/expiry date is claimed in the
//    database first (claim_expiry_reminders), so a reminder goes out once;
//    a failed send is un-claimed and tried again the next day. Skipped
//    entirely until Resend is set up (RESEND_API_KEY + EMAIL_FROM).
// 2. Deletion: an album closes at expires_at (guests lose access) and is
//    deleted GRACE_DAYS later. Report-only unless EXPIRY_DELETE_ENABLED=true:
//    it lists the albums due without touching them.
//
// Links in emails use SITE_URL when set (e.g. https://snapandshare.co.za),
// else the address this job was called on.

const BATCH = 25;
const DAY = 24 * 60 * 60 * 1000;

type Claimed = { id: string; name: string; host_email: string; host_token: string; expires_at: string };

async function sendReminders(origin: string) {
  if (!emailConfigured()) return { mode: "off" as const, sent: 0, failed: 0 };
  const supabase = createServiceClient();
  let sent = 0;
  let failed = 0;
  // The 1-day reminder first: claiming it also marks the 7-day one.
  for (const days of [1, 7] as const) {
    const { data, error } = await supabase.rpc("claim_expiry_reminders", { p_days: days, p_limit: 50 });
    if (error || !data) continue;
    for (const album of data as Claimed[]) {
      const stats = await getAlbumStats(album.id, []);
      const daysLeft = Math.max(1, Math.ceil((new Date(album.expires_at).getTime() - Date.now()) / DAY));
      const ok = await sendEmail(
        album.host_email,
        expiryReminderEmail({
          albumName: album.name,
          expiresAt: album.expires_at,
          deletesAt: deletesAt(album.expires_at)!,
          daysLeft,
          photos: stats.photos,
          hostUrl: `${origin}/host/${album.id}?t=${album.host_token}`,
        })
      );
      if (ok) {
        sent++;
      } else {
        failed++;
        // Un-claim so tomorrow's run tries again.
        await supabase
          .from("events")
          .update(days === 1 ? { reminded_1d_for: null } : { reminded_7d_for: null })
          .eq("id", album.id);
      }
    }
  }
  return { mode: "on" as const, sent, failed };
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const origin = (process.env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
  const reminders = await sendReminders(origin);

  // Closed more than GRACE_DAYS ago → due for deletion.
  const deleting = process.env.EXPIRY_DELETE_ENABLED === "true";
  const cutoff = new Date(Date.now() - GRACE_DAYS * DAY).toISOString();
  const { data: due, error } = await createServiceClient()
    .from("events")
    .select("id, expires_at")
    .lte("expires_at", cutoff)
    .order("expires_at")
    .limit(BATCH);
  if (error) return Response.json({ ok: false, error: "query failed", reminders }, { status: 500 });

  const results: { id: string; deleted: boolean; files: number }[] = [];
  if (deleting) {
    for (const event of due ?? []) {
      const r = await deleteEventCompletely(event.id);
      results.push({ id: event.id, deleted: r.ok, files: r.files });
    }
  }

  return Response.json({
    ok: true,
    mode: deleting ? "delete" : "report-only",
    reminders,
    due: (due ?? []).map((e) => e.id),
    results,
    more: (due?.length ?? 0) === BATCH,
  });
}
