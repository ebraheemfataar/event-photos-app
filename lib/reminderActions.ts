"use server";

import { createServiceClient } from "@/lib/supabase/server";
import { isEventHost } from "@/lib/data";
import { isValidEmail, maskEmail } from "@/lib/hostEmail";

/** The host sets (or, with "", removes) the address for expiry reminders
 * (events.host_email). Host-token checked. Returns the masked address. */
export async function saveHostEmail(
  eventId: string,
  hostToken: string,
  email: string
): Promise<{ ok: true; hint: string | null } | { ok: false; error: string }> {
  if (!(await isEventHost(eventId, hostToken))) return { ok: false, error: "Only the host can change this." };
  const value = typeof email === "string" ? email.trim() : "";
  if (value && !isValidEmail(value)) return { ok: false, error: "That doesn't look like an email address." };
  const { error } = await createServiceClient()
    .from("events")
    .update({ host_email: value || null })
    .eq("id", eventId);
  if (error) return { ok: false, error: "Couldn't save. Try again." };
  return { ok: true, hint: maskEmail(value || null) };
}
