import "server-only";
import { createHash } from "node:crypto";

/** Only the SHA-256 of a browser's random guest id (lib/guestId.ts) is stored. */
export const hashGuest = (guestId: string) => createHash("sha256").update(`guest:${guestId}`).digest("hex");
