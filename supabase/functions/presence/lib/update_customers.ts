// ── “Your customers”, for an update (builder items 56 and 909, sales items 440 and 451) ────────
// The studio's active service links prove who is a customer of THIS site. They are of three kinds:
//   · in the Trash: every website of theirs is. Nothing is emailed to anyone there (lib/site_trash.ts, the decision of
//     Dec 13), so no update goes to them, the box for past customers ticked or not, and the page says how many;
//   · past ones: their last day has passed, or every website of theirs is archived on Sites (or some are, and the rest are
//     in the Trash). An update goes to them when the box is ticked;
//   · the ones the studio works for now: everybody else, one with no website here too.
// Each is written to once, at the address their record keeps, in the order the reports and the domain emails read it
// (lib/client_reach.ts): their account's, which it has from their portal invite on, else their own person's. Whose person is
// their own is lib/customer_names.ts's to say, as on their record: somebody put beside them later is not them, and one who is
// only on the job that made them a customer is written to, or greeted, only when the account has no address, or theirs. It greets the one of their
// people whose address it goes to. Whoever has no address at all is counted, and the page says how many.
// When something can't be read this throws, strict or not, so nothing goes to somebody it shouldn't, and nobody is left out
// in silence: Send now says so, and one set for later waits for the next run. Whoever the studio picks by name gets it
// wherever they are.
// Who is away is lib/trash_quiet.ts's rule. Its theTrash() reads every studio's Trash, for the jobs; this one asks about this
// studio's own customers only (tests/presence/update_customers_440_test.mjs holds the two to the same answer). It loads when
// an update needs it: the 15-minute job with nothing to send doesn't.
import { mustRows, readAll, ReadFailed, svc } from './db.ts';
import { audienceRead, normalizeRecipients, type Need, needOf, suppressedAmong } from './broadcast.ts';
import { validEmail } from '../commerce/account.ts';
import { allClientEmails } from './client_reach.ts';
import { greetingName, loadCustomerNames } from './customer_names.ts';
import { studioToday } from './client_leaving.ts';
import { fewAtATime } from './few_at_a_time.ts';
import { normEmail } from './contact_email.ts';
import { ids, rowsOf } from './trash_quiet.ts';

const PART = 100;   // to a read: thousands of ids don't fit in one address
const NAMES = 25;   // customer_names.ts stops at so many people and jobs for all it is asked about at once, so it gets a few customers at a time
async function partly<T>(of: unknown[], read: (part: string) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [], all = ids(of);
  for (let i = 0; i < all.length; i += PART) out.push(...(await read(all.slice(i, i + PART).join(','))));
  return out;
}

type Account = { id: string; email: string; name: string; contact_email?: string; contact_id?: string; site_id: string };
/** The accounts of the studio's customers, of all three kinds. */
export async function customerRows(siteId: string, need: Need): Promise<Account[]> {
  const links = await need(`presence_service_links?agency_site_id=eq.${siteId}&status=eq.active&select=customer_client_id,customer_site_id`);
  const sites = new Map(links.filter((l: any) => l.customer_site_id).map((l: any) => [String(l.customer_client_id), String(l.customer_site_id)]));
  const rows = await partly(links.map((l: any) => l.customer_client_id), (part) => need(`clients?id=in.(${part})&select=id,name,email,contact_email,contact_id`));
  return rows.map((c: any) => ({ ...c, email: c.email || c.contact_email || '', name: c.name || '', site_id: sites.get(String(c.id)) || '' }));
}

type Reached = { id: string; name: string; at: string[]; also: string[] };
/** Those customers with every address their record keeps, the one an update goes to first, their person's other ones (`also`:
 *  they write from those, and nothing goes there), and the first name it greets: with somebody on file as their portal does, with nobody only a
 *  person's, never the first word of a business (builder item 972). */
async function reached(siteId: string, all: Account[]): Promise<Reached[]> {
  const read = (what: string) => async (path: string) => mustRows(await svc(path).catch(() => null), what);
  let unread: unknown = null;   // customer_names.ts goes on without what it can't read; an update doesn't
  const named: Awaited<ReturnType<typeof loadCustomerNames>> = {}, parts: Account[][] = [];
  for (let i = 0; i < all.length; i += NAMES) parts.push(all.slice(i, i + NAMES));
  await fewAtATime(parts, 4, async (part) => { Object.assign(named, await loadCustomerNames(siteId, part.map((c) => ({ clientId: c.id, clientName: c.name, customerSiteId: c.site_id, to: c.email })), (path) => read('the customers’ people')(path).catch((e) => { unread = e; return []; }))); });
  if (unread) throw unread;
  const emails = async (table: string, of: unknown[], where = '', cols = 'id,email') => new Map((await partly(of, (part) => read('the customers’ addresses')(`${table}?id=in.(${part})${where}&select=${cols}`))).map((p: any) => [String(p.id), p]));
  const persons = all.map((c) => named[c.id]?.contact_id);
  const [people, signIn, others] = await Promise.all([
    emails('presence_contacts', persons, `&site_id=eq.${siteId}&deleted_at=is.null`, 'id,email,client_id'),
    emails('contacts', all.map((c) => c.contact_id)),
    partly(persons, (part) => read('the customers’ other addresses')(`presence_person_emails?site_id=eq.${siteId}&contact_id=in.(${part})&select=contact_id,email&limit=1000`)),
  ]);
  return all.map((c) => {
    const n = named[c.id], p = people.get(String(n?.contact_id)), their = (p: any) => String(p.client_id || '') === c.id || !validEmail(c.email) || normEmail(p.email) === normEmail(c.email), person = p && their(p) ? p : null;
    const at = allClientEmails({ client: c, contact: signIn.get(String(c.contact_id)) || null, person }).filter(validEmail);
    return { id: c.id, at, also: person ? others.filter((o) => String(o.contact_id) === String(person.id)).map((o) => String(o.email || '').trim().toLowerCase()).filter(validEmail) : [],
      name: greetingName(person ? n : { person_name: p ? '' : n?.person_name }) };
  });
}

/** Of these customers, the ones with every website of theirs in the Trash, and the ones with every website put away on
 *  Sites who aren't those: archived, or some archived and the rest in the Trash. One with no website is neither. */
export async function customersAway(clientIds: string[]): Promise<{ trashed: Set<string>; archived: Set<string> }> {
  const sites = await rowsOf('presence_sites', 'client_id', ids(clientIds), 'id,client_id');
  const put = await partly(sites.map((s) => s.id), async (part) => (await readAll(`presence_agency_clients?site_id=in.(${part})&status=in.(archived,trashed)&select=site_id,status`, { order: 'site_id.asc', tiebreak: null, what: 'who is in the Trash' })).rows);
  const state = new Map(put.map((r) => [String(r.site_id), String(r.status)])), by = new Map<string, string[]>();
  for (const s of sites) by.set(String(s.client_id), [...(by.get(String(s.client_id)) || []), state.get(String(s.id)) || 'in use']);
  const away = [...by].filter(([, all]) => !all.includes('in use')), of = (old: boolean) => new Set(away.filter(([, all]) => all.includes('archived') === old).map(([c]) => c));
  return { trashed: of(false), archived: of(true) };
}

/** Builder item 909: the customers whose last day has passed. */
async function customersEnded(siteId: string): Promise<Set<string>> {
  const today = await studioToday(new Date().toISOString(), siteId);
  const gone = await audienceRead(`presence_customer_endings?studio_site_id=eq.${siteId}&stopped_at=is.null&last_day=lt.${today}&select=client_id`, 'started_at,id');
  if (!gone) throw new ReadFailed('who has left');
  return new Set(gone.map((g: any) => String(g.client_id)));
}

/** Who gets it, how many are left out for being in the Trash, and how many of the others have no address. */
export interface CustomersAudience { rows: Array<{ email: string; name: string }>; in_trash: number; no_email: number }
/** Reads the studio's customers once, and answers who an update to “Your customers” goes to, past ones too when asked. */
export async function theCustomers(siteId: string, strict = false): Promise<(past: boolean) => Promise<CustomersAudience>> {
  const accounts = await customerRows(siteId, needOf(strict));
  if (!accounts.length) return () => Promise.resolve({ rows: [], in_trash: 0, no_email: 0 });
  const [all, { trashed, archived }] = await Promise.all([reached(siteId, accounts), customersAway(accounts.map((c) => c.id))]);
  // whoever asked for no more, or whose address bounced, is out at every address of theirs, for another business of theirs too:
  // listed at that one, so left out and counted with everybody who did (resolveSendable)
  // (at one they only write from, asking for no more counts, and a bounce doesn't: nothing would have gone there)
  const [stopped, asked] = await Promise.all([suppressedAmong(all.flatMap((c) => c.at), siteId), suppressedAmong(all.flatMap((c) => c.also), siteId, true)]), out = new Map<string, string>();
  for (const c of all) { const stop = c.at.find((e) => stopped.has(e)) || c.also.find((e) => asked.has(e)); if (stop) for (const e of c.at) out.set(e, stop); }
  return async (past) => {
    const ended = past ? new Set<string>() : await customersEnded(siteId);
    const go = all.filter((c) => !trashed.has(c.id) && (past || !(archived.has(c.id) || ended.has(c.id))));
    const rows = go.filter((c) => c.at.length).map((c) => ({ email: c.at.map((e) => out.get(e)).find(Boolean) || c.at[0], name: c.name }));
    const kept = new Set(normalizeRecipients(rows).map((r) => r.email));
    return { rows, in_trash: all.filter((c) => trashed.has(c.id) && !kept.has(c.at[0])).length, no_email: go.length - rows.length };
  };
}
/** The words under “Your customers” when some are left out. Pure. */
export function customersOutWords(a: CustomersAudience): string {
  const n = a.in_trash, m = a.no_email;
  return [n > 0 ? `${n} ${n === 1 ? 'customer is left out: their website is' : 'customers are left out: their websites are'} in the Trash.` : '',
    m > 0 ? `${m} ${m === 1 ? 'customer with no email address is' : 'customers with no email address are'} left out.` : ''].filter(Boolean).join(' ');
}
