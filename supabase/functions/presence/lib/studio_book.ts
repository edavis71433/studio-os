// The studio's own site, where its book is kept: its people, deals, invoices and projects. The record, AI help and Analytics
// all ask here whose book a request made inside a client's site belongs to, so they can't disagree. Loaded with them.
import { studioMember } from '../agency/auth.ts';
import type { Principal } from '../../_shared/auth.ts';
import { resolveSite } from './site.ts';
import { resolveMemberSite } from './workspace.ts';

/** The caller's own studio site, '' when there is none. Never the client's site they are in. */
export async function callerOwnSiteId(jwt: string, principal: Principal): Promise<string> {
  // builder 783c: a studio member's book is the studio's home, on record; the guess only while it has none
  try { const m = await studioMember({ jwt, studioWant: principal.studioWant }); if (m?.home_site_id) return m.home_site_id; } catch { /* the guess */ }
  try { const s = await resolveSite(jwt); if (s?.id) return String(s.id); } catch { /* try the seat */ }
  try { const m = await resolveMemberSite(principal as any); if (m?.site?.id) return String(m.site.id); } catch { /* none */ }
  return '';
}
