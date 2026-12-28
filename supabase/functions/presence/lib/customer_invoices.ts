// A customer's invoices that don't carry their name yet (sales item 383).
import { svc } from './db.ts';
import { UUID_LOWER_RE as UUID_RE } from './uuid.ts';
import { normEmail } from './contact_email.ts';

const list = (r: { ok?: boolean; json?: unknown } | null): any[] | null => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : null);

// ── Two rules for "whose deal is it", each with its own names ───────────────────────────────────────────────────────────
// THE CLIENT'S RULE is strict: dealsOfCustomer, dealOfCustomer, customerOfDeal, customersOfDeals, customersOfPeople and
// waitingInvoicesOf. It decides what a client's portal shows, lets them pay and cancel, and what is emailed to them. It is
// what a caller gets when it doesn't choose.
// THE STUDIO'S RULE is wider and asked for by name, with the studio's own site: dealsOfCustomerForStudio,
// customersOfPeopleForStudio and customersOfDealsForStudio (sales item 453). Only for a page the studio alone opens, never
// for anything a client can open, pay, cancel or be sent. tests/presence/second_person_453_test.mjs names who may ask for it.

/** The client's rule for "this customer's deals" (sales items 383, 388): their portal and the statement ask here, so they
 *  can't disagree. A deal is theirs when it was made into them (Start building), or, not made into anyone yet, when its
 *  person is linked to them and has the email they sign in with. A customer can have several people, and one signs in:
 *  another person's own work waits for Start building to say whose it is (it showed, could be paid and could be cancelled in
 *  the wrong portal). A customer nobody has invited yet has no sign-in of their own (a Co-owner or Staff seat on their site
 *  may still sign in, and sees what the owner would): until they do, the one person linked to them is them, and with two or
 *  more it waits as above. Their other addresses ("Also writes from") are theirs too (sales item 404). Never an email or a
 *  phone alone: those can be shared. The person and the deal must be the same business's, and neither removed. Newest change
 *  first, `select` beside the columns the rule reads. Null when it couldn't be read, so "none" is never a failed read. */
export async function dealsOfCustomer(clientId: string, o: { siteId?: string; select?: string; filter?: string } = {}): Promise<any[] | null> {
  if (!UUID_RE.test(clientId)) return [];
  const site = o.siteId ? `&site_id=eq.${o.siteId}` : '';
  const [people, signIn] = await Promise.all([svc(`presence_contacts?client_id=eq.${clientId}${site}&deleted_at=is.null&select=id,site_id,email&limit=200`).catch(() => null).then(list), signInEmails([clientId])]);
  if (!people || !signIn) return null;
  const emails = signIn.get(clientId);   // null: nobody signs in to them yet
  const signs = await whoSignsIn(people, () => emails);
  if (!signs) return null;
  return dealsWith(clientId, site, people.filter((p) => emails === null ? people.length === 1 : signs.has(String(p.id))), o);
}

/** The studio's rule (sales item 453): this customer's deals on the studio's own pages: their record, what they owe, their
 *  next step, Analytics. A deal is theirs when it was made into them, or, not made into anyone yet, when its person is linked
 *  to them on the studio's site (`studioSiteId`), however many people are linked and whoever signs in. By the client's rule a
 *  second person put on a customer nobody signs in to yet took every open job, and what they owe, off the studio's pages.
 *  Never another studio's, and neither the person nor the deal removed. Null when it couldn't be read, or without a site. */
export async function dealsOfCustomerForStudio(studioSiteId: string, clientId: string, o: { select?: string; filter?: string } = {}): Promise<any[] | null> {
  if (!UUID_RE.test(studioSiteId)) return null;
  if (!UUID_RE.test(clientId)) return [];
  const site = `&site_id=eq.${studioSiteId}`;
  const people = list(await svc(`presence_contacts?client_id=eq.${clientId}${site}&deleted_at=is.null&select=id,site_id&limit=200`).catch(() => null));
  return people && dealsWith(clientId, site, people, o);
}

/** The deals made into this customer, and those of `people` made into nobody. The person and the deal must be the same business's. */
async function dealsWith(clientId: string, site: string, people: any[], o: { select?: string; filter?: string }): Promise<any[] | null> {
  const siteOf = new Map(people.filter((p) => UUID_RE.test(String(p.id))).map((p) => [String(p.id), String(p.site_id)]));
  const theirs = `converted_client_id.eq.${clientId}`;
  const who = siteOf.size ? `or=(${theirs},contact_id.in.(${[...siteOf.keys()].join(',')}))` : `converted_client_id=eq.${clientId}`;
  const cols = [...new Set(['id', 'site_id', 'contact_id', 'converted_client_id', ...(o.select || '').split(',').filter(Boolean)])].join(',');
  const deals = list(await svc(`presence_deals?${who}${site}&deleted_at=is.null${o.filter ? '&' + o.filter : ''}&select=${cols}&order=updated_at.desc&limit=200`).catch(() => null));
  return deals && deals.filter((d) => d.converted_client_id ? String(d.converted_client_id) === clientId : siteOf.get(String(d.contact_id || '')) === String(d.site_id));
}

/** Somebody who isn't a customer yet: every deal of theirs that was made into nobody (sales item 533). Null when it couldn't be read. */
export async function dealsOfPerson(studioSiteId: string, contactId: string, select: string): Promise<any[] | null> {
  if (!UUID_RE.test(studioSiteId) || !UUID_RE.test(contactId)) return [];
  return list(await svc(`presence_deals?contact_id=eq.${contactId}&site_id=eq.${studioSiteId}&converted_client_id=is.null&deleted_at=is.null&select=id,contact_id,${select}&order=updated_at.desc&limit=200`).catch(() => null));
}

/** One of their deals by the same rule: the deal, undefined when it isn't theirs, null when it couldn't be read. */
export async function dealOfCustomer(clientId: string, dealId: string, select: string): Promise<any | null | undefined> {
  if (!UUID_RE.test(dealId)) return undefined;
  const got = await dealsOfCustomer(clientId, { select, filter: `id=eq.${dealId}` });
  return got && got[0];
}

/** The customer a deal belongs to by the same rule: '' for nobody's, null when it couldn't be read. */
export async function customerOfDeal(siteId: string, deal: { converted_client_id?: unknown; contact_id?: unknown }): Promise<string | null> {
  if (deal.converted_client_id) return String(deal.converted_client_id);
  const id = String(deal.contact_id || ''), whose = await customersOfPeople(siteId, [id]);
  return whose && (whose.get(id) || '');
}

type Whose = ((d: { converted_client_id?: unknown; contact_id?: unknown } | null | undefined) => string) | null;
const unstarted = (deals: Array<{ converted_client_id?: unknown; contact_id?: unknown }>) => deals.filter((d) => !d.converted_client_id).map((d) => String(d.contact_id || ''));
const byPerson = (whose: Map<string, string> | null): Whose => whose && ((d) => String(d?.converted_client_id || whose.get(String(d?.contact_id || '')) || ''));

/** The same rule for a list of deals (sales item 395): who each belongs to, '' for nobody's. Null when it couldn't be read. */
export async function customersOfDeals(siteId: string, deals: Array<{ converted_client_id?: unknown; contact_id?: unknown }>): Promise<Whose> {
  return byPerson(await customersOfPeople(siteId, unstarted(deals)));
}

/** The studio's rule for a list of deals (sales item 453): the customer each is on the studio's own pages. */
export async function customersOfDealsForStudio(studioSiteId: string, deals: Array<{ converted_client_id?: unknown; contact_id?: unknown }>): Promise<Whose> {
  return byPerson(await customersOfPeopleForStudio(studioSiteId, unstarted(Array.isArray(deals) ? deals : [])));
}

/** The studio's rule for many people at once: each contact's customer, whoever else is linked to them and whoever signs in. */
export async function customersOfPeopleForStudio(studioSiteId: string, contactIds: string[]): Promise<Map<string, string> | null> {
  if (!UUID_RE.test(studioSiteId)) return null;
  const out = new Map<string, string>(), ids = [...new Set(contactIds)].filter((x) => UUID_RE.test(x));
  for (let k = 0; k < ids.length; k += 100) {
    const people = list(await svc(`presence_contacts?site_id=eq.${studioSiteId}&id=in.(${ids.slice(k, k + 100).join(',')})&client_id=not.is.null&deleted_at=is.null&select=id,client_id&limit=100`).catch(() => null));
    if (!people) return null;
    for (const p of people) out.set(String(p.id), String(p.client_id));
  }
  return out;
}

/** The client's rule for many people at once: each contact's customer, one that isn't theirs by the rule left out. */
export async function customersOfPeople(siteId: string, contactIds: string[]): Promise<Map<string, string> | null> {
  const out = new Map<string, string>(), ids = [...new Set(contactIds)].filter((x) => UUID_RE.test(x));
  for (let k = 0; k < ids.length; k += 100) {
    const people = list(await svc(`presence_contacts?site_id=eq.${siteId}&id=in.(${ids.slice(k, k + 100).join(',')})&client_id=not.is.null&deleted_at=is.null&select=id,site_id,client_id,email&limit=100`).catch(() => null));
    const signIn = people && await signInEmails(people.map((p) => String(p.client_id)));
    if (!people || !signIn) return null;
    // customers nobody signs in to yet: how many people each has
    const quiet = [...new Set(people.map((p) => String(p.client_id)).filter((c) => signIn.get(c) === null))];
    const linked = quiet.length ? list(await svc(`presence_contacts?site_id=eq.${siteId}&client_id=in.(${quiet.join(',')})&deleted_at=is.null&select=client_id&limit=1000`).catch(() => null)) : [];
    const signs = await whoSignsIn(people, (p) => signIn.get(String(p.client_id)));
    if (!linked || !signs) return null;
    for (const p of people) {
      const c = String(p.client_id), emails = signIn.get(c);
      if (emails === null ? linked.filter((x) => String(x.client_id) === c).length === 1 : signs.has(String(p.id))) out.set(String(p.id), c);
    }
  }
  return out;
}

/** Of these people, the ones whose own address, or one of their others on that business's list, is one their customer signs in
 *  with (`of`). The others are read only when somebody's own isn't. Null when they couldn't be read. */
async function whoSignsIn(people: any[], of: (p: any) => Set<string> | null | undefined): Promise<Set<string> | null> {
  const out = new Set(people.filter((p) => of(p)?.has(normEmail(p.email))).map((p) => String(p.id)));
  const left = people.filter((p) => of(p)?.size && !out.has(String(p.id)) && UUID_RE.test(String(p.id)));
  const also = await otherAddresses(left);
  if (!also) return null;
  for (const p of left) if (also.get(String(p.id))?.some((e) => of(p)?.has(e))) out.add(String(p.id));
  return out;
}

/** Each of these people's other addresses ("Also writes from") on their own business's list. Null when they couldn't be read. */
export async function otherAddresses(people: any[]): Promise<Map<string, string[]> | null> {
  const out = new Map<string, string[]>(), by = new Map(people.filter((p) => UUID_RE.test(String(p.id))).map((p) => [String(p.id), p])), ids = [...by.keys()];
  for (let k = 0; k < ids.length; k += 100) {
    const got = list(await svc(`presence_person_emails?contact_id=in.(${ids.slice(k, k + 100).join(',')})&select=contact_id,site_id,email&limit=1000`).catch(() => null));
    if (!got) return null;
    for (const o of got) { const c = String(o.contact_id), p = by.get(c); if (p && String(p.site_id) === String(o.site_id)) out.set(c, [...(out.get(c) || []), normEmail(o.email)]); }
  }
  return out;
}

/** Sales item 404: a linked person's email was changed (their name wasn't). When the old one is what their customer signs in
 *  with, it stays on their record as another address, or their next job would leave their own portal. False when that couldn't be checked or kept: whoever saved is told. */
export async function keepSignInAddress(siteId: string, person: { id: string; email?: unknown }, now: string): Promise<boolean> {
  const was = normEmail(person.email), them = list(await svc(`presence_contacts?id=eq.${person.id}&site_id=eq.${siteId}&select=client_id&limit=1`).catch(() => null));
  if (!them) return !was;
  const client = String(them[0]?.client_id || '');
  if (!client) return true;
  await svc(`presence_person_emails?site_id=eq.${siteId}&contact_id=eq.${person.id}&email=eq.${encodeURIComponent(normEmail(now))}`, { method: 'DELETE' }).catch(() => null);   // their own address isn't another one
  if (!was) return true;
  const signs = await signInEmails([client]).catch(() => null);
  if (!signs) return false;
  if (!signs.get(client)?.has(was)) return true;
  return await svc('presence_person_emails?on_conflict=site_id,email', { method: 'POST', headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' }, body: JSON.stringify({ site_id: siteId, email: was, contact_id: person.id, added_by: 'email changed' }) }).then((r) => r.ok, () => false);
}

/** Nobody signs in to this customer yet: the state in which the client's rule asks how many people are linked. Null when unread. */
export async function nobodySignsIn(clientId: string): Promise<boolean | null> {
  const got = await signInEmails([clientId]).catch(() => null);
  return got && got.get(clientId) === null;
}

/** The emails each customer signs in with; null for one nobody signs in to yet (no email and no person of their own on file,
 *  as Add a customer and Start building leave it until the invite). Null when they couldn't be read. */
async function signInEmails(clientIds: string[]): Promise<Map<string, Set<string> | null> | null> {
  const ids = [...new Set(clientIds)].filter((x) => UUID_RE.test(x));
  if (!ids.length) return new Map();
  const got = list(await svc(`clients?id=in.(${ids.join(',')})&select=id,email,contact_email,contact_id&limit=${ids.length}`).catch(() => null));
  return got && new Map(got.map((c) => {
    const emails = new Set([c.email, c.contact_email].map(normEmail).filter(Boolean));
    return [String(c.id), emails.size || c.contact_id ? emails : null];
  }));
}

/** The rows of those invoices, `select` as the caller reads its own. Null when anything couldn't be read. */
export async function waitingInvoicesOf(clientId: string, select: string, limit = 200): Promise<any[] | null> {
  const deals = await dealsOfCustomer(clientId);
  if (!deals) return null;
  const jobs = new Map(deals.map((d) => [String(d.id), String(d.site_id)]));   // deal → its business
  const ids = [...jobs.keys()], out: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const got = list(await svc(`presence_invoices?customer_client_id=is.null&deal_id=in.(${ids.slice(i, i + 100).join(',')})&deleted_at=is.null&select=deal_id,${select}&order=created_at.desc&limit=${limit}`).catch(() => null));
    if (!got) return null;
    out.push(...got.filter((v) => jobs.get(String(v.deal_id)) === String(v.site_id)));
  }
  return out;
}
