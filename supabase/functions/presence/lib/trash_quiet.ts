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

/** The clients a studio deleted, whose website is on its Sites list no more, each as "the studio's site|the client": the
 *  Trash empties itself after 90 days, and nobody asked for what had waited. Not one it added again since. Another studio
 *  they work with now says nothing about this one, and a list whose studio isn't on record counts for each. `more` narrows the read. */
export async function deletedForGood(more = ''): Promise<Set<string>> {
  const gone = (await readAll(`presence_deleted_customers?restored_at=is.null&site_id=not.is.null${more}&select=id,client_id,studio_site_id`, { order: 'id.asc' })).rows, them = ids(gone.map((r) => r.client_id));
  const whose = new Map((await rowsOf('presence_sites', 'client_id', them, 'id,client_id')).map((r) => [r.id, r.client_id]));
  const listed = await rowsOf('presence_agency_clients', 'site_id', ids([...whose.keys()]), 'site_id,agency_id&status=eq.active', 'site_id');
  const home = new Map((await rowsOf('presence_agencies', 'id', ids(listed.map((r) => r.agency_id)), 'id,home_site_id')).map((r) => [r.id, r.home_site_id]));
  const here = new Set([...(await rowsOf('presence_service_links', 'customer_client_id', them, 'id,customer_client_id,agency_site_id&status=eq.active')).map((r) => `${r.agency_site_id}|${r.customer_client_id}`), ...listed.map((r) => `${home.get(r.agency_id) || ''}|${whose.get(r.site_id)}`)]);
  return new Set(gone.filter((r) => ![r.studio_site_id, ''].some((s) => here.has(`${s}|${r.client_id}`))).map((r) => `${r.studio_site_id}|${r.client_id}`));
}

/** The customers a studio deleted and hasn't brought back or added again, whatever became of their website: each as "the
 *  studio's site|the client", with the day and the name they were deleted under (sales item 469). A link that is live says
 *  they are a customer again, or that the delete is still at work. */
export async function deletedCustomers(clients: unknown[]): Promise<Map<string, { at: string; name: string }>> {
  const key = (studio: unknown, client: unknown) => `${studio}|${client}`;
  const gone = await rowsOf('presence_deleted_customers', 'client_id', ids(clients), 'id,studio_site_id,client_id,name,deleted_at&restored_at=is.null').catch((e) => { if (e?.status === 404) return []; throw e; });   // no such table: nobody can be deleted
  if (!gone.length) return new Map();
  const here = new Set((await rowsOf('presence_service_links', 'customer_client_id', ids(gone.map((r) => r.client_id)), 'id,agency_site_id,customer_client_id&status=eq.active')).map((l) => key(l.agency_site_id, l.customer_client_id)));
  return new Map(gone.filter((r) => !here.has(key(r.studio_site_id, r.client_id))).sort((a, b) => Date.parse(a.deleted_at) - Date.parse(b.deleted_at)).map((r) => [key(r.studio_site_id, r.client_id), { at: String(r.deleted_at || ''), name: String(r.name || '').trim() }]));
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
    // their own website, if they kept it, is theirs: only the work of the studio that deleted them is quiet
    const deleted = await deletedForGood(), gone = ids([...out.clients, ...[...deleted].map((x) => x.split('|')[1])]);
    const quiet = (studio: unknown, client: unknown) => out.clients.has(String(client)) || deleted.has(`${studio}|${client}`);
    // their deals: the ones made into them, and those not made into anyone yet, which only their person ties to them. One
    // made into another customer is that customer's, whoever its person is with (as lib/customer_invoices.ts has it)
    // Sales item 481: somebody brought back alone from Recently deleted is on the contact list again, so what the studio sends them
    // now is reminded about, though the customer they were with stays deleted
    const people = ids((await rowsOf('presence_contacts', 'client_id', gone, 'id,site_id,client_id,deleted_at')).filter((r) => out.clients.has(String(r.client_id)) || (r.deleted_at && quiet(r.site_id, r.client_id))).map((r) => r.id));
    const open = (await rowsOf('presence_deals', 'contact_id', people, 'id,converted_client_id')).filter((d) => !d.converted_client_id);
    out.deals = new Set(ids([...(await rowsOf('presence_deals', 'converted_client_id', gone, 'id,site_id,converted_client_id')).filter((d) => quiet(d.site_id, d.converted_client_id)), ...open].map((r) => r.id)));
    out.projects = new Set(ids((await rowsOf('presence_service_links', 'customer_client_id', gone, 'id,project_id,agency_site_id,customer_client_id')).filter((l) => quiet(l.agency_site_id, l.customer_client_id)).map((r) => r.project_id)));
    return out;
  } catch { return null; }
}

/** Leaves them out of a read that has a limit, so they never hold its places. Past what one address holds (`most`;
 *  half each when a read leaves out two kinds) the rest still come back, and the job passes each over itself. A row
 *  with nothing in that column is left out too. Pure. */
export const leaveOut = (col: string, out: Set<string>, most = PART): string => (out.size ? `&${col}=not.in.(${[...out].slice(0, most).join(',')})` : '');
