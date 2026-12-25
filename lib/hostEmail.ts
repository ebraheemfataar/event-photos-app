// Email addresses the host gives us (receipt at checkout, expiry reminders).
// Pure, shared by the browser and the server.

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** A plausible address (the database check in 0011 is the backstop). */
export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email);
}

/** "j***@gmail.com": enough for the host to recognise, never the whole address on a page. */
export function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [user, domain] = email.split("@");
  return domain ? `${user.slice(0, 1)}***@${domain}` : null;
}
