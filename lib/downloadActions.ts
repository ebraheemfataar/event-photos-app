"use server";

import { getEvent, isEventHost } from "@/lib/data";
import { planDownload, type DownloadPart } from "@/lib/albumDownload";

/** The "Download all photos" sheet asks for the parts and their sizes. */
export async function getDownloadPlan(
  eventId: string,
  hostToken: string
): Promise<{ ok: true; parts: DownloadPart[] } | { ok: false; error: string }> {
  if (!(await isEventHost(eventId, hostToken))) return { ok: false, error: "Only the host can download the album." };
  const event = await getEvent(eventId);
  if (!event) return { ok: false, error: "Album not found." };
  const { parts } = await planDownload(event);
  return { ok: true, parts };
}
