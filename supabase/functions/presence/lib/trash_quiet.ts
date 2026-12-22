// ── Nothing scheduled writes to a client in the Trash (builder item 750) ──────────────────────
// A workspace in the Trash has "no watching, no sign-in and no email to anyone" (lib/site_trash.ts, the decision of
// Dec 13), and its client stays a customer: their deals, invoices and history. The uptime rounds kept to that; the
// daily domain round, the monthly report and the reminders didn't. One answer for them all: the workspaces in the
// Trash, the clients whose every workspace is there, and those clients' deals and projects, which is how a reminder
// finds its client. Null when it couldn't be read: the round sends nothing and asks again next time.
// A job passes them over before it writes anything down, so nothing is spent and a restored client gets what is due
// then. During the 15-minute run each of these reads is made once, whoever asks (lib/db.ts).
import { readAll } from './db.ts';

export interface Trash { sites: Set<string>; clients: Set<string>; deals: Set<string>; projects: Set<string> }

const PART = 100;   // ids in one address
const ids = (xs: unknown[]): string[] => [...new Set(xs.map((x) => String(x || '')))].filter((x) => /^[0-9a-f-]{36}$/i.test(x)).sort();
async function rowsOf(table: string, col: string, of: string[], select: string): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < of.length; i += PART) out.push(...(await readAll(`${table}?${col}=in.(${of.slice(i, i + PART).join(',')})&select=${select}`, { order: 'id.asc' })).rows);
  return out;
}

export async function theTrash(): Promise<Trash | null> {
  try {
    const listed = await readAll('presence_agency_clients?status=eq.trashed&select=site_id', { order: 'site_id.asc', tiebreak: null });
    const sites = new Set(ids(listed.rows.map((r) => r.site_id)));
    const out: Trash = { sites, clients: new Set(), deals: new Set(), projects: new Set() };
    if (!sites.size) return out;
    const theirs = ids((await rowsOf('presence_sites', 'id', [...sites], 'id,client_id')).map((r) => r.client_id));
    // a client with another workspace still in use isn't in the Trash: only that one workspace is
    const inUse = new Set((await rowsOf('presence_sites', 'client_id', theirs, 'id,client_id')).filter((r) => !sites.has(String(r.id))).map((r) => String(r.client_id)));
    const gone = theirs.filter((c) => !inUse.has(c));
    out.clients = new Set(gone);
    // their deals: the ones that made them a customer, and those not won yet, which only their person ties to them
    const people = ids((await rowsOf('presence_contacts', 'client_id', gone, 'id')).map((r) => r.id));
    out.deals = new Set(ids([...await rowsOf('presence_deals', 'converted_client_id', gone, 'id'), ...await rowsOf('presence_deals', 'contact_id', people, 'id')].map((r) => r.id)));
    out.projects = new Set(ids((await rowsOf('presence_service_links', 'customer_client_id', gone, 'id,project_id')).map((r) => r.project_id)));
    return out;
  } catch { return null; }
}

/** Leaves them out of a read that has a limit, so they never hold its places. Past what one address holds (`most`;
 *  half each when a read leaves out two kinds) the rest still come back, and the job passes each over itself. A row
 *  with nothing in that column is left out too. Pure. */
export const leaveOut = (col: string, out: Set<string>, most = PART): string => (out.size ? `&${col}=not.in.(${[...out].slice(0, most).join(',')})` : '');
