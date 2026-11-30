// ── Builder item 532: whose unsubscribe list a send answers to (pure, no settings read) ──
// One list used to serve every business: someone who unsubscribed from the plumber's updates was
// silently dropped from the bakery's too, and from its review requests. Now a row says whose mail
// an address stopped (suppressed_emails.scope, migration 0331):
//   'all'       every business: a bounce, a spam report (both protect the one sending address
//               everyone shares), or an unsubscribe from a link sent before this change, which
//               didn't say whose mail it came from;
//   'platform'  the platform's own mail (the studio product writing to owners, leads, clients);
//   <site id>   that business's mail only (its updates, review requests, follow-ups, reports).
// A send asks for its own scope, and a bounce or a spam report stops it whatever scope it sits on.
// Kept apart from email_infra.ts, which reads the database's address when it loads, so the one
// send point can name a scope without loading the store first.
export const SCOPE_ALL = 'all';
export const SCOPE_PLATFORM = 'platform';
export const SITE_SCOPE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The scope a send answers to: the business's site id, else the platform's own mail. Pure. */
export function scopeOf(siteId?: unknown): string {
  const s = String(siteId ?? '').trim().toLowerCase();
  return SITE_SCOPE_RE.test(s) ? s : SCOPE_PLATFORM;
}
/** A link's `s`: a site id or 'platform', else null (the link was changed by hand). Pure. */
export function linkScope(raw: unknown): string | null {
  const s = String(raw ?? '').trim().toLowerCase();
  return s === SCOPE_PLATFORM || SITE_SCOPE_RE.test(s) ? s : null;
}
