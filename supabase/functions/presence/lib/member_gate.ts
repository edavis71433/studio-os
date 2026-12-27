// ── What a member of a site may reach ─────────────────────────────────────────
// The reviewer's list of routes and the write gate, from routes/workspace.ts (builder item 761): the router asks both
// before any route runs, and the portal's own routes shouldn't load for that.
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import { contentWriteNeeds, memberWriteNeeds, seatCan, websiteOnly } from './site_roles.ts';

/** The ONLY routes a client_reviewer (the client portal audience) may reach.
 *  Everything else in the client gate is 403 for a reviewer — so the simplified
 *  portal is a real security boundary, not a UI facade. Pure + exported for tests.
 *  Reviewer = read the shared feed, and approve the plans put to them. */
export function reviewerAllowed(route: string, method: string): boolean {
  if (method === 'GET' && (route === '/portal/context' || route === '/portal/feed')) return true;
  // NOTE (P2-D hardening): the customer's service-delivery view is NOT reached as a
  // client_reviewer on the agency site — it is served through the Agency–Client
  // Bridge under /client/* on the customer's OWN site (they are its owner, so they
  // pass this boundary normally). Reviewer P2-D delivery access was removed to
  // eliminate the site-wide `client_visible` path that could expose one client's
  // records to another reviewer on a shared site. /client/* is bridge-scoped.
  if (method === 'POST' && /^\/foundations\/plans\/[0-9a-f-]{36}\/decide$/.test(route)) return true;   // approve an infra plan
  if (method === 'POST' && /^\/connections\/[a-z0-9_]+\/write\/[0-9a-f-]{36}\/decide$/.test(route)) return true; // approve a connected write
  if (method === 'POST' && /^\/assets\/[0-9a-f-]{36}\/status$/.test(route)) return true; // DAM-2: approve/reject a file (action-restricted in the handler)
  if (method === 'POST' && /^\/launches\/[0-9a-f-]{36}\/decide$/.test(route)) return true; // FD-T7: approve/reject a staged launch
  return false;
}

export const ROLE_REFUSED = 'Your role on this site doesn’t include that — ask the account owner.';

/** A member's write gets what their role allows, or a 403 that says so. A write
 *  on no list is refused. Marks the seat cleared for a content write, which is what
 *  lets siteDb send it: a write contentWriteNeeds doesn't recognise is never cleared,
 *  so it fails closed there. Reads a clone of the body, so the handler can still read it. */
export async function memberWriteGate(req: Request, route: string, method: string, member: NonNullable<Principal['member']>, cors: Record<string, string>): Promise<Response | null> {
  const fields = route === '/settings' || route === '/location' ? Object.keys(await req.clone().json().catch(() => null) ?? {}) : [];
  const content = contentWriteNeeds(route, method, fields);
  const needs = content ?? memberWriteNeeds(route, method);
  // builder item 220: the seat, not the role alone, says whether a Designer publishes (item 495: or a Developer)
  if (needs === 'publish' && websiteOnly(member.role) && !seatCan(member, 'publish')) return json({ error: 'forbidden', message: 'Your changes are saved in the draft. The owner or the studio publishes them.' }, 403, cors);
  if (needs !== 'open' && (!needs || !seatCan(member, needs))) return json({ error: 'forbidden', message: ROLE_REFUSED }, 403, cors);
  member.cleared = !!content;
  return null;
}
