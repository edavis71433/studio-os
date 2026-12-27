// ── Nothing scheduled writes to a client in the Trash (builder item 750) ──────────────────────
// A workspace in the Trash has "no watching, no sign-in and no email to anyone" (lib/site_trash.ts, the decision of
// Dec 13), and its client stays a customer: their deals, invoices and history. The uptime rounds kept to that; the
// daily domain round, the monthly report and the reminders didn't. One answer for them all: the workspaces in the
// Trash, the clients whose every workspace is there, and those clients' deals and projects, which is how a reminder
// finds its client. Null when it couldn't be read: the round sends nothing and asks again next time. A job that runs
// once a day then answers with a failure, or its day is marked done (routes/system.ts) and next time is tomorrow.
// A job passes them over before it writes anything down, so nothing is spent and a restored client gets what is due
// then. During the 15-minute run each of these reads is made once, whoever asks (lib/db.ts).
import { readAll, svc } from './db.ts';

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
    // their deals: the ones made into them, and those not made into anyone yet, which only their person ties to them. One
    // made into another customer is that customer's, whoever its person is with (as lib/customer_invoices.ts has it)
    const people = ids((await rowsOf('presence_contacts', 'client_id', gone, 'id')).map((r) => r.id));
    const open = (await rowsOf('presence_deals', 'contact_id', people, 'id,converted_client_id')).filter((d) => !d.converted_client_id);
    out.deals = new Set(ids([...await rowsOf('presence_deals', 'converted_client_id', gone, 'id'), ...open].map((r) => r.id)));
    out.projects = new Set(ids((await rowsOf('presence_service_links', 'customer_client_id', gone, 'id,project_id')).map((r) => r.project_id)));
    return out;
  } catch { return null; }
}

/** Are the reminders for unpaid invoices switched on here? Null when it couldn't be read. */
export async function remindersOn(studioSiteId: string): Promise<boolean | null> {
  const r = await svc(`presence_settings?site_id=eq.${studioSiteId}&select=invoice_reminders&limit=1`).catch(() => null);
  return r && r.ok && Array.isArray(r.json) ? r.json[0]?.invoice_reminders === true : null;
}
/** Is this customer in the Trash, by the same rule (every website of theirs is)? For what the studio reads about their
 *  reminders, which must be what the jobs do. Null when it couldn't be read: then nothing is promised either way. */
export async function customerInTrash(clientId: string): Promise<boolean | null> {
  try {
    const sites = ids((await rowsOf('presence_sites', 'client_id', ids([clientId]), 'id')).map((r) => r.id));
    if (!sites.length) return false;
    const gone = new Set((await readAll(`presence_agency_clients?site_id=in.(${sites.join(',')})&status=eq.trashed&select=site_id`, { order: 'site_id.asc', tiebreak: null })).rows.map((r) => String(r.site_id)));
    return sites.every((x) => gone.has(x));
  } catch { return null; }
}
/** The same for a deal: the customer it was made into, or, not made into anyone yet, the one its person is with. */
export async function dealInTrash(deal: { converted_client_id?: unknown; contact_id?: unknown } | null | undefined): Promise<boolean | null> {
  try {
    const client = deal?.converted_client_id || (await rowsOf('presence_contacts', 'id', ids([deal?.contact_id]), 'id,client_id'))[0]?.client_id;
    return client ? await customerInTrash(String(client)) : false;
  } catch { return null; }
}

/** Leaves them out of a read that has a limit, so they never hold its places. Past what one address holds (`most`;
 *  half each when a read leaves out two kinds) the rest still come back, and the job passes each over itself. A row
 *  with nothing in that column is left out too. Pure. */
export const leaveOut = (col: string, out: Set<string>, most = PART): string => (out.size ? `&${col}=not.in.(${[...out].slice(0, most).join(',')})` : '');
