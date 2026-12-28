// ── A MESSAGE FROM THE BUSINESS ITSELF (sales item 480) ─────────────────────────────────
// Whoever runs or builds a website tries its form now and then. Such a message is nobody's enquiry, so the automatic follow-ups
// (commerce/lifecycle.ts) leave it alone, and the Inbox doesn't promise one (routes/commercial.ts).
import { ReadFailed, readAll } from './db.ts';
import { normEmail } from './contact_email.ts';
import { byIds, ids, type Row } from './read_many.ts';
import { studioOfHome } from './studio_home.ts';

/** Every address of a website's own people: its business's and its owner's, whoever works on it, and the studio whose website it is or
 *  that looks after it, with everybody there. A read that fails throws ReadFailed: nobody can say then who wrote. */
export async function ownAddresses(siteId: string): Promise<Set<string>> {
  const read = async (path: string, what: string, order = 'created_at.asc') => (await readAll<Row>(path, { order, what, ...(order === 'site_id.asc' ? { tiebreak: null } : {}) })).rows;
  const [site, said, people, home, kept] = await Promise.all([
    read(`presence_sites?id=eq.${siteId}&select=id,client_id`, 'the website', 'id.asc'),
    read(`presence_identity?site_id=eq.${siteId}&select=site_id,email`, 'the business’s own address', 'site_id.asc'),
    read(`presence_site_members?site_id=eq.${siteId}&status=eq.active&select=id,email`, 'who works on the website'),
    studioOfHome(siteId),
    read(`presence_agency_clients?site_id=eq.${siteId}&status=eq.active&select=site_id,agency_id`, 'who looks after the website', 'site_id.asc'),
  ]);
  if (!home.ok) throw new ReadFailed('whose website it is');
  const [owner, team] = await Promise.all([
    byIds('clients?deleted_at=is.null&select=id,email,contact_email', 'id', ids(site.map((s) => s.client_id)), 'id.asc'),
    byIds('presence_agency_members?status=eq.active&select=id,email', 'agency_id', ids([home.studio?.id, ...kept.map((k) => k.agency_id)])),
  ]);
  return new Set([...said, ...people, ...owner, ...team].flatMap((p) => [p.email, p.contact_email]).map(normEmail).filter(Boolean));
}
