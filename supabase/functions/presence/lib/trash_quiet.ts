// ── Nothing scheduled writes to a client in the Trash (builder item 750) ──────────────────────
// A workspace in the Trash has "no watching, no sign-in and no email to anyone" (lib/site_trash.ts, the decision of
// Dec 13), and its client stays a customer: their deals, invoices and history. The uptime rounds kept to that; the
// daily domain round, the monthly report and the reminders didn't. One answer for them all: the workspaces in the
// Trash, the clients whose every workspace is there, and those clients' deals and projects, which is how a reminder
// finds its client. Null when it couldn't be read: the round sends nothing and asks again next time. A job that runs
// once a day then answers with a failure, or its day is marked done (routes/system.ts) and next time is tomorrow.
// A job passes them over before it writes anything down, so nothing is spent and a restored client gets what is due
// then. During the 15-minute run each of these reads is made once, whoever asks (lib/db.ts).
import { readAll } from './db.ts';

export interface Trash { sites: Set<string>; clients: Set<string>; deals: Set<string>; projects: Set<string> }

const PART = 100;   // ids in one address
export const ids = (xs: unknown[]): string[] => [...new Set(xs.map((x) => String(x || '')))].filter((x) => /^[0-9a-f-]{36}$/i.test(x)).sort();
export async function rowsOf(table: string, col: string, of: string[], select: string, by = 'id'): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < of.length; i += PART) out.push(...(await readAll(`${table}?${col}=in.(${of.slice(i, i + PART).join(',')})&select=${select}`, { order: by + '.asc', tiebreak: null })).rows);
  return out;
}

/** The clients a studio deleted, whose website is on no Sites list any more: the Trash empties itself after 90 days, and
 *  nobody asked for what had waited. Not one added again since. `more` narrows the read. */
export async function deletedForGood(more = ''): Promise<string[]> {
  const them = ids((await readAll(`presence_deleted_customers?restored_at=is.null&site_id=not.is.null${more}&select=id,client_id`, { order: 'id.asc' })).rows.map((r) => r.client_id));
  const sites = await rowsOf('presence_sites', 'client_id', them, 'id,client_id');
  const listed = new Set((await rowsOf('presence_agency_clients', 'site_id', ids(sites.map((r) => r.id)), 'site_id&status=eq.active', 'site_id')).map((r) => r.site_id));
  const here = new Set([...(await rowsOf('presence_service_links', 'customer_client_id', them, 'id,customer_client_id&status=eq.active')).map((r) => r.customer_client_id), ...sites.filter((r) => listed.has(r.id)).map((r) => r.client_id)]);
  return them.filter((c) => !here.has(c));
}

export async function theTrash(): Promise<Trash | null> {
  try {
    const listed = await readAll('presence_agency_clients?status=eq.trashed&select=site_id', { order: 'site_id.asc', tiebreak: null });
    const sites = new Set(ids(listed.rows.map((r) => r.site_id)));
    const out: Trash = { sites, clients: new Set(), deals: new Set(), projects: new Set() };
    const theirs = ids((await rowsOf('presence_sites', 'id', [...sites], 'id,client_id')).map((r) => r.client_id));
    // a client with another workspace still in use isn't in the Trash: only that one workspace is
    const inUse = new Set((await rowsOf('presence_sites', 'client_id', theirs, 'id,client_id')).filter((r) => !sites.has(String(r.id))).map((r) => String(r.client_id)));
    out.clients = new Set(theirs.filter((c) => !inUse.has(c)));
    const gone = [...new Set([...out.clients, ...await deletedForGood()])];   // their own website, if they kept it, is theirs: only the studio's work with them is quiet
    // their deals: the ones made into them, and those not made into anyone yet, which only their person ties to them. One
    // made into another customer is that customer's, whoever its person is with (as lib/customer_invoices.ts has it)
    const people = ids((await rowsOf('presence_contacts', 'client_id', gone, 'id')).map((r) => r.id));
    const open = (await rowsOf('presence_deals', 'contact_id', people, 'id,converted_client_id')).filter((d) => !d.converted_client_id);
    out.deals = new Set(ids([...await rowsOf('presence_deals', 'converted_client_id', gone, 'id'), ...open].map((r) => r.id)));
    out.projects = new Set(ids((await rowsOf('presence_service_links', 'customer_client_id', gone, 'id,project_id')).map((r) => r.project_id)));
    return out;
  } catch { return null; }
}

/** Leaves them out of a read that has a limit, so they never hold its places. Past what one address holds (`most`;
 *  half each when a read leaves out two kinds) the rest still come back, and the job passes each over itself. A row
 *  with nothing in that column is left out too. Pure. */
export const leaveOut = (col: string, out: Set<string>, most = PART): string => (out.size ? `&${col}=not.in.(${[...out].slice(0, most).join(',')})` : '');
