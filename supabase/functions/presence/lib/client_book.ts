// ── Whose name is this, on a studio's own deals (sales item 544, Dec 27 2026) ──
// For one deal: the names that are its own client's, and the names of the studio's other clients. A saved template is
// cleaned of the first, and neither a template nor a draft goes on naming the second without a question. A client is
// somebody with a deal or a website here, never everybody the studio writes to. Every read throws when it fails
// (lib/db.ts ReadFailed): "couldn't tell" is never "nobody".
import { mustRows, readAll, svc } from './db.ts';
import { clientsNamed, clientsReached, webOf, type Named, type Reach } from './template_words.ts';

export interface ClientBook { contact: any | null; own: string[]; others: string[]; reach: Reach[]; studio: string }
const low = (v: unknown) => String(v ?? '').trim().toLowerCase();

/** `deal` null: no deal is known, so every client is another one. `me`: who asks, whose own test contact is nobody's name. */
export async function clientBook(siteId: string, deal: { contact_id?: unknown; converted_client_id?: unknown } | null, me = ''): Promise<ClientBook> {
  const [deals, contacts, links, home, signs] = await Promise.all([
    readAll(`presence_deals?site_id=eq.${siteId}&contact_id=not.is.null&select=id,contact_id,converted_client_id`, { order: 'id.asc', what: 'the deals' }),
    readAll(`presence_contacts?site_id=eq.${siteId}&select=id,name,company,email,phone,phone2,address,client_id,merged_into`, { order: 'id.asc', what: 'the contacts' }),
    readAll(`presence_service_links?agency_site_id=eq.${siteId}&select=id,customer_client_id,customer_site_id`, { order: 'id.asc', what: 'the customers' }),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).then((r) => mustRows(r, 'the studio’s name')),
    // who signs for the studio stands in its own agreements; not read, it is one question too many, never one too few
    import('../routes/proposal_answers.ts').then((m) => m.studioSigner(siteId)).then((x) => low(x.name)).catch(() => ''),
  ]);
  const studio = String(home[0]?.business_name || '').trim();
  const contact = contacts.rows.find((c: any) => deal?.contact_id && c.id === deal.contact_id) || null;
  // the same client twice over: a second deal, a merged contact, another row with their address
  const theirs = new Set([deal?.converted_client_id, contact?.client_id].filter(Boolean).map(String)), ids = new Set([contact?.id, contact?.merged_into].filter(Boolean).map(String));
  // the same words in Company don't make two people one client ("Keller Williams", "Self-employed"): the business is this
  // client's too, the other person and how to reach them are not
  const beside = (c: any) => !!low(c.company) && low(c.company) === low(contact?.company);
  const mine = (c: any) => ids.has(String(c.id)) || (c.merged_into && ids.has(String(c.merged_into))) || (c.client_id && theirs.has(String(c.client_id))) || (!!low(c.email) && low(c.email) === low(contact?.email)) || (beside(c) && !!low(c.name) && low(c.name) === low(contact?.name));
  const ownDeals = new Set(deals.rows.filter((d: any) => d.converted_client_id && theirs.has(String(d.converted_client_id))).map((d: any) => String(d.contact_id)));
  const onDeals = new Set(deals.rows.map((d: any) => String(d.contact_id))), own: string[] = [], others: string[] = [], reach: Reach[] = [], shared = new Set<string>();
  const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10), ways = (c: any) => [low(c.email), digits(c.phone), digits(c.phone2), low(c.address?.street)].filter(Boolean);
  for (const c of contacts.rows as any[]) {
    const to = mine(c) || ownDeals.has(String(c.id)) ? own : (onDeals.has(String(c.id)) || c.client_id) && !(me && low(c.email) === low(me)) ? others : null;
    const signer = to === others && !!signs && low(c.name) === signs;   // the owner's own test contact
    if (to) to.push(signer ? '' : String(c.name || ''), String(c.company || ''));
    if (to === own) for (const w of ways(c)) shared.add(w);
    if (to === others && !signer) reach.push({ name: String((!beside(c) && c.company) || c.name || '').trim() || String(c.email || ''), emails: [String(c.email || '')], phones: [String(c.phone || ''), String(c.phone2 || '')], street: String(c.address?.street || ''), webs: [webOf(c.email)] });
    if (to === own) shared.add(webOf(c.email));
  }
  // a business is often known only by the name on its own website
  const siteOf = new Map((links.rows as any[]).filter((l) => l.customer_site_id && l.customer_site_id !== siteId).map((l) => [String(l.customer_site_id), String(l.customer_client_id)])), sites = [...siteOf.keys()];
  for (let i = 0; i < sites.length; i += 100) {
    for (const x of mustRows(await svc(`presence_identity?site_id=in.(${sites.slice(i, i + 100).join(',')})&select=site_id,business_name&limit=100`), 'the customers’ names')) (theirs.has(siteOf.get(String(x.site_id)) || '') ? own : others).push(String(x.business_name || ''));
    // sales item 611: and by its address
    for (const x of mustRows(await svc(`presence_sites?id=in.(${sites.slice(i, i + 100).join(',')})&custom_domain=not.is.null&select=id,client_id,custom_domain&limit=100`), 'the customers’ websites') as any[]) {
      const web = webOf(x.custom_domain), client = siteOf.get(String(x.id)) || '', c = (contacts.rows as any[]).find((p) => p.client_id === client);
      if (theirs.has(client)) shared.add(web); else if (web) reach.push({ name: String(c?.company || c?.name || web), emails: [], phones: [], street: '', webs: [web] });
    }
  }
  // a customer with nobody in Contacts has their name on their account alone
  const accounts = [...new Set((links.rows as any[]).map((l) => String(l.customer_client_id || '')).filter(Boolean))];
  for (let i = 0; i < accounts.length; i += 100) {
    for (const x of mustRows(await svc(`clients?id=in.(${accounts.slice(i, i + 100).join(',')})&select=id,name&limit=100`), 'the customers’ accounts')) (theirs.has(String(x.id)) ? own : others).push(String(x.name || ''));
  }
  const some = (l: string[]) => [...new Set(l.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean))];
  // two clients at one address, or with one number: it gives nobody away on either's deal
  const theirsAlone = reach.map((x) => ({ ...x, emails: x.emails.filter((e) => !shared.has(low(e))), phones: x.phones.filter((p) => !shared.has(digits(p))), street: shared.has(low(x.street)) ? '' : x.street, webs: (x.webs || []).filter((w) => w && !shared.has(w)) }));
  return { contact, own: some(own), others: some(others).filter((n) => !signs || low(n) !== signs), reach: theirsAlone, studio };
}

/** The other clients these words name, each once, with the words around the first place. Pure. */
export function othersNamed(book: ClientBook, texts: unknown[]): Named[] {
  const text = texts.map((t) => String(t ?? '')).filter(Boolean).join('\n\n'), found = clientsNamed(text, book.others, [...book.own, book.studio]);
  return [...found, ...clientsReached(text, book.reach).filter((r, i, l) => !found.some((f) => f.name === r.name) && l.findIndex((x) => x.name === r.name) === i)];
}

export const list = (l: string[]) => (l.length < 3 ? l.join(' and ') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
type Paper = 'proposal' | 'agreement' | 'both' | 'proposal template' | 'agreement template';
/** What the page asks (`not`: what it says after a no), and what a page open from before this shows. Pure. */
export function namesAnother(found: Named[], what: Paper, label = ''): Record<string, unknown> {
  const names = found.map((f) => f.name), more = names.length > 1, draft = / template$/.test(what);
  const it = what === 'both' ? 'The proposal or the agreement' : draft ? `“${label}”` : `This ${what}`;
  const [does, yes, no] = what === 'agreement template' ? ['Nothing is written yet. Open its words here to change that first?', 'Open its words', 'Cancel']
    : draft ? ['Your client would read that. Nothing is written yet.', 'Use it anyway', 'Don’t use it'] : ['Your client would read that. Nothing is sent yet.', 'Send it anyway', 'Don’t send it'];
  return { error: 'names_another', names,
    message: `${it} names ${list(names)}, ${more ? 'other clients' : 'another client'} of yours, so nothing was ${draft ? 'written' : 'sent'}. Refresh this page, then try again.`,
    ask: { title: `${it} names ${more ? 'other clients' : 'another client'}`, text: `It says ${found.slice(0, 4).map((f) => `“${f.near}”${f.by ? ` (the ${f.by} of ${f.name})` : ''}`).join(' and ')}.\n\n${does}`, yes, no, not: draft ? 'Nothing was written.' : 'Not sent. Nothing changed.' } };
}
