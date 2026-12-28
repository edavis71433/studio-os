// ── What a customer's new owner leaves the studio to say (sales items 408 and 421) ────────────
// A hand-over (lib/site_transfer.ts) changes who owns the website. Two things about the business follow a person, and
// neither can be told from the hand-over alone:
//   the invoices   every invoice, monthly invoice, reminder and Send goes to the person on the deal, who is still the old
//                  owner. They may have sold the business, or still pay for the work they asked for. The address never moves
//                  by itself: the studio is asked, and the deal's person changes when it presses.
//   the people     the old owner comes off the customer, since their next job would join it and the new owner would see it.
//                  When nothing says which person that is, or it couldn't be read or saved, the studio is asked that too.
// Both questions stand on the customer's record (GET /sales/customers/:id, `new_owner`) until they are answered
// (POST /sales/customers/:id/owner), and one line each in the studio's notices leads there. What was answered is kept in one
// reserved row on the studio's own site, by hand-over. Somebody still listed with the customer (a bookkeeper) is no question.
import { svc } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { normEmail } from './contact_email.ts';
import { otherAddresses } from './customer_invoices.ts';
import { raiseNotice, clearNotice } from './notice.ts';
import { noteNotMain, ownPeople } from './own_person.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from './reserved_store.ts';

type Row = Record<string, any>;
const S = (v: unknown) => String(v ?? '').trim();
/** The rows of a read, tried twice; null when it failed both times, so "none" is never a failed read. */
async function read(path: string): Promise<Row[] | null> {
  for (let i = 0; i < 2; i++) { const r = await svc(path).catch(() => null); if (r && r.ok && Array.isArray(r.json)) return r.json as Row[]; }
  return null;
}
const callName = (p: Row) => S(p.name) || S(p.email) || 'Someone';
/** "Olga", "Olga and Ann", "Olga, Ann and Theo". Pure. */
export const andList = (xs: string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] || '');

/* ── the people ── */

/** What came of taking the old owner's people off: the names of those who came off for any reason but their address, and
 *  what is left to ask (`unsure`: nothing says which one is the old owner; `unread`: it couldn't be checked; `stuck`: they
 *  couldn't be taken off, by name). */
export type CameOff = { guessed: string[]; ask: '' | 'unsure' | 'unread' | 'stuck'; still: string[] };

/** Takes the old owner's people off the customer: whoever has an address they signed in with; whoever was on the deal that
 *  made them a customer (someone who signs in as office@ has a person under their own address); and, when nobody has the
 *  address and one person is linked, that one. Never the new owner's address. It errs on the safe side, since the new owner
 *  would see the old one's next job, so it can be somebody who still works there, and the studio is told who. Never told
 *  apart by name: people type names loosely. Who goes is settled once, from one reading: settled again after the first had
 *  gone, the one person left looked like the old owner. */
export async function takeOldOwnerOff(clientId: string, oldEmails: string[], me: string): Promise<CameOff> {
  const [people, deals] = await Promise.all([
    read(`presence_contacts?client_id=eq.${clientId}&select=id,site_id,email,name,deleted_at&limit=200`),
    read(`presence_deals?converted_client_id=eq.${clientId}&contact_id=not.is.null&select=contact_id&order=converted_at.asc&limit=1`),
  ]);
  if (!people) return { guessed: [], ask: 'unread', still: [] };
  // sales item 404: an address on their record as another one is theirs too, but their own says it first: the old owner is
  // still the old owner when the new one's address is among hers. Unread, only their own counts, and nobody is guessed.
  const also = await otherAddresses(people) || await otherAddresses(people);
  const own = (p: Row) => normEmail(p.email), too = (p: Row, es: string[]) => (also?.get(String(p.id)) || []).some((e) => es.includes(e));
  const was = (p: Row) => oldEmails.includes(own(p)) || (own(p) !== me && too(p, oldEmails)), is = (p: Row) => own(p) === me || (!was(p) && too(p, [me]));
  const first = S(deals?.[0]?.contact_id), others = people.filter((p) => !is(p)), live = (p: Row) => !p.deleted_at;
  const theirs = others.filter(was);
  const lone = !theirs.length && others.filter(live).length === 1;
  const guessed = !also ? [] : others.filter((p) => !theirs.includes(p) && (String(p.id) === first || lone));
  const going = [...theirs, ...guessed], left = others.filter((p) => live(p) && !going.includes(p));
  // sales item 453: whoever goes is their main contact no more. The job that made them a customer still names the old owner,
  // on them or not, and their name and phone stood beside the new owner's address
  const onJob = first && !people.some((p) => String(p.id) === first) ? await read(`presence_contacts?id=eq.${first}&select=id,site_id,email&limit=1`) : [];
  const gone = [...going, ...(onJob || []).filter((p) => normEmail(p.email) !== me)];
  const noted = (await Promise.all([...new Set(gone.map((p) => S(p.site_id)))].map((site) => notTheirs(site, clientId, gone.filter((p) => S(p.site_id) === site).map((p) => String(p.id)), me)))).every(Boolean);
  if (going.length) {
    const some = await unlink(clientId, going.map((p) => String(p.id)));
    if (!some) return { guessed: [], ask: 'unread', still: [] };
    const still = going.filter((p) => live(p) && some.includes(String(p.id)));
    if (still.length) return { guessed: [], ask: 'stuck', still: still.map(callName) };
  }
  // …and when that couldn't be read or kept, the studio is asked, also with nobody left on them
  const ask = !deals || !onJob || !noted ? 'unread' : !left.length ? '' : !also ? 'unread' : !going.length ? 'unsure' : '';
  return { guessed: guessed.filter(live).map(callName), ask, still: ask === 'unsure' ? left.map(callName) : [] };
}
/** Keeps that these people are the customer's main contact no more, trying twice. False when it didn't save. */
const notTheirs = async (siteId: string, clientId: string, ids: string[], by: string): Promise<boolean> => {
  for (let i = 0; i < 2; i++) if (await noteNotMain(siteId, clientId, ids, by).catch(() => false)) return true;
  return false;
};
/** Takes these people off the customer, trying twice. Answers the ids still on it, read back when no save was confirmed (an
 *  answer that got lost may have saved); null when that couldn't be read either. */
async function unlink(clientId: string, ids: string[], siteId = ''): Promise<string[] | null> {
  const on = `presence_contacts?client_id=eq.${clientId}${siteId ? `&site_id=eq.${siteId}` : ''}&id=in.(${ids.join(',')})`;
  for (let i = 0; i < 2; i++) { const w = await svc(on, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ client_id: null }) }).catch(() => null); if (w && w.ok) return []; }
  const now = await read(`${on}&select=id`);
  return now && now.map((p) => String(p.id));
}

/* ── the invoices ── */

/** Somebody the studio's bills for this customer go to, and the jobs they are for. `ask`: neither the new owner nor
 *  somebody still listed with the customer, so only the studio can say whether that is still right. */
export interface Payer { id: string; name: string; email: string; jobs: Array<{ id: string; title: string }>; card: boolean; ask: boolean }

/** Who the bills still to come go to: open invoices, monthly invoices and retainers on the jobs made into this customer.
 *  A job with nothing left to bill is history and stays as it is. Null when it couldn't be read. */
export async function payersOf(studioSiteId: string, clientId: string, ownerEmail = ''): Promise<Payer[] | null> {
  const deals = await read(`presence_deals?site_id=eq.${studioSiteId}&converted_client_id=eq.${clientId}&deleted_at=is.null&contact_id=not.is.null&select=id,title,contact_id,retainer&order=created_at.asc&limit=200`);
  if (!deals || !deals.length) return deals && [];
  const jobs = deals.map((d) => String(d.id)).join(',');
  const [open, monthly, people] = await Promise.all([
    read(`presence_invoices?site_id=eq.${studioSiteId}&deal_id=in.(${jobs})&status=eq.open&deleted_at=is.null&select=deal_id&limit=1000`),
    read(`presence_recurring_invoices?site_id=eq.${studioSiteId}&deal_id=in.(${jobs})&status=in.(active,paused)&deleted_at=is.null&select=deal_id&limit=1000`),
    read(`presence_contacts?site_id=eq.${studioSiteId}&id=in.(${[...new Set(deals.map((d) => String(d.contact_id)))].join(',')})&select=id,name,email,client_id&limit=200`),
  ]);
  if (!open || !monthly || !people) return null;
  const billed = new Set([...open, ...monthly].map((x) => String(x.deal_id))), out = new Map<string, Payer>();
  for (const d of deals) {
    const card = ['active', 'past_due'].includes(S(d.retainer?.status)), p = people.find((x) => String(x.id) === String(d.contact_id));
    if (!p || !(card || d.retainer?.status === 'pending' || billed.has(String(d.id)))) continue;
    const id = String(p.id), email = normEmail(p.email);
    const row = out.get(id) || { id, name: callName(p), email, jobs: [], card: false, ask: String(p.client_id || '') !== clientId && !(ownerEmail && email === ownerEmail) };
    row.jobs.push({ id: String(d.id), title: S(d.title) || 'A job' }); row.card = row.card || card; out.set(id, row);
  }
  return [...out.values()];
}
/** "Olga, olga@example.com", or the one of them there is. Pure. */
export const payerWords = (p: Pick<Payer, 'name' | 'email'>): string => (p.email && p.email !== p.name ? `${p.name}, ${p.email}` : p.name);

/* ── the two questions ── */

type Answers = Record<string, { people?: 'ask' | 'done'; keep?: string[] }>;   // by hand-over
const answersFrom = (v: unknown): Answers => (v && typeof v === 'object' && !Array.isArray(v) ? v as Answers : {});
const save = (studioSiteId: string, transferId: string, change: (cur: Answers[string]) => Answers[string], by: string) =>
  updateReservedJson(studioSiteId, RESERVED_NAMES.newOwner, (cur) => { const a = answersFrom(cur); return { ...a, [transferId]: change(a[transferId] || {}) }; }, by);
const billsPeriod = (transferId: string, clientId: string) => `newowner:${transferId}:${clientId}`;
const peoplePeriod = (transferId: string, clientId: string) => `oldowner:${transferId}:${clientId}`;

export interface NewOwner { transfer_id: string; owner: { name: string; email: string }; since: string | null; bills: Payer[]; people: Array<{ id: string; name: string; email: string }>; unread?: boolean }
/** What the studio still has to say about this customer's newest hand-over: null when there was none, or nothing is left to
 *  say. `unread` when it couldn't all be checked, which is never "nothing". */
export async function newOwnerQuestions(studioSiteId: string, clientId: string): Promise<NewOwner | null> {
  if (!UUID_RE.test(clientId)) return null;
  const done = await read(`presence_site_transfers?client_id=eq.${clientId}&status=eq.done&select=id,to_email,decided_at&order=decided_at.desc&limit=1`), t = done?.[0];
  if (!done) return { transfer_id: '', owner: { name: '', email: '' }, since: null, bills: [], people: [], unread: true };
  if (!t) return null;
  const c = (await read(`clients?id=eq.${clientId}&select=email,contact_email,contact_id&limit=1`))?.[0];
  const email = normEmail(c?.contact_email) || normEmail(c?.email) || normEmail(t.to_email);
  const [who, payers, said, linked] = await Promise.all([
    c?.contact_id ? read(`contacts?id=eq.${c.contact_id}&select=name&limit=1`) : Promise.resolve([] as Row[]),
    payersOf(studioSiteId, clientId, email),
    readReservedJsonOrThrow(studioSiteId, RESERVED_NAMES.newOwner).then(answersFrom, () => null),
    read(`presence_contacts?site_id=eq.${studioSiteId}&client_id=eq.${clientId}&deleted_at=is.null&select=id,site_id,name,email&order=created_at.asc&limit=50`),
  ]);
  const mine = said?.[String(t.id)] || {}, base = { transfer_id: String(t.id), owner: { name: S(who?.[0]?.name) || email, email }, since: t.decided_at ? String(t.decided_at) : null };
  if (!payers || !said || !linked) return { ...base, bills: [], people: [], unread: true };
  const bills = payers.filter((p) => p.ask && !(mine.keep || []).includes(p.id));
  // whoever is still named as theirs without being on them (the job that made them says so) is asked about too
  const named = mine.people === 'ask' ? await ownPeople(studioSiteId, [clientId]).then((x) => x.of.get(clientId)?.own || null, () => undefined) : null;
  if (named === undefined) return { ...base, bills: [], people: [], unread: true };
  const could: Row[] = named && !linked.some((p) => String(p.id) === String(named.id)) ? [...linked, named] : linked;
  const also = mine.people === 'ask' ? await otherAddresses(could) : null;   // unread, the new owner may be listed too: the studio knows them
  const people = mine.people === 'ask' ? could.filter((p) => normEmail(p.email) !== email && !also?.get(String(p.id))?.includes(email)).map((p) => ({ id: String(p.id), name: callName(p), email: S(p.email) })) : [];
  return bills.length || people.length ? { ...base, bills, people } : null;
}

/** The hand-over just happened: the studio's notices say what is left to say, and who came off. `payers` is who the invoices
 *  go to now, for the emails; null when that couldn't be read. */
export async function tellStudioOfNewOwner(t: { id: string }, clientId: string, me: string, off: CameOff, business: string): Promise<{ payers: Payer[] | null }> {
  const studio = await studioOf(clientId);
  if (!studio) return { payers: [] };
  if (off.ask) {
    const kept = await save(studio.siteId, t.id, (cur) => ({ ...cur, people: 'ask' }), me);
    // what couldn't be read or kept a moment ago may leave nothing to ask: a notice whose record asks nothing could never be cleared
    const asks = off.ask === 'unread' && kept ? await newOwnerQuestions(studio.siteId, clientId).catch(() => undefined) : undefined;
    const nothing = asks === null || (!!asks && !asks.unread && !asks.people.length);
    const them = andList(off.still), risk = `heir next job would go to ${business}, where the new owner sees it. Say who left, on the record of ${business}.`;
    // each body starts with a word that may be small: Home joins it to the headline, and "oak Bakery" isn't a name
    const [headline, body] = off.ask === 'stuck' ? [`${them} ${off.still.length > 1 ? 'are' : 'is'} still listed with ${business}`, `The site has a new owner, but we couldn’t take ${them} off. T${risk}`]
      : off.ask === 'unread' ? [`Check who is listed with ${business}`, `The site has a new owner, but we couldn’t check whether the old one is still listed. T${risk}`]
      : [`Is the old owner still listed with ${business}?`, `The site has a new owner, and we can’t tell whether that leaves ${them} there. If one of them has left, t${risk}`];
    if (!nothing) await raiseNotice({ ...studio, kind: 'deal_followup', period: peoplePeriod(t.id, clientId), headline, body });
  }
  // sales item 408: somebody came off who may still work there. Their next job would make a second customer
  if (off.guessed.length) {
    const who = andList(off.guessed);
    await raiseNotice({ ...studio, kind: 'deal_followup', period: `offowner:${t.id}`, headline: `${who} ${off.guessed.length > 1 ? 'are' : 'is'} no longer listed with ${business}`,
      body: `The site has a new owner, so we took ${who} off ${business}. If they still work there, open ${business} in Customers and use Add a person to put them back.` });
  }
  const payers = await payersOf(studio.siteId, clientId, me), asked = (payers || []).filter((p) => p.ask);
  if (asked.length || !payers) {
    const jobs = andList([...new Set(asked.flatMap((p) => p.jobs.map((j) => j.title)))].slice(0, 4));
    await raiseNotice({ ...studio, kind: 'deal_followup', period: billsPeriod(t.id, clientId), headline: `Who gets the invoices of ${business} now?`, body: payers
      ? `The site has a new owner, ${me}. Invoices for ${jobs} still go to ${andList(asked.map(payerWords))}, until you say otherwise on the record of ${business}.`
      : `The site has a new owner, ${me}. No invoice address has changed, and we couldn’t check who gets them. See the record of ${business}.` });
  }
  return { payers };
}

/** The studio that looks after this customer, and the client its notices are kept under. */
export async function studioOf(clientId: string): Promise<{ siteId: string; clientId: string } | null> {
  const studio = (await read(`presence_service_links?customer_client_id=eq.${clientId}&status=eq.active&select=agency_site_id&order=created_at.asc&limit=1`))?.[0]?.agency_site_id;
  const own = studio ? (await read(`presence_sites?id=eq.${studio}&select=client_id&limit=1`))?.[0]?.client_id : null;
  return studio && own ? { siteId: String(studio), clientId: String(own) } : null;
}

/* ── the answers ── */

export type Refusal = { status: number; error: string; message: string };
const failed: Refusal = { status: 502, error: 'write_failed', message: 'That didn’t save just now. Please try again.' };
/** One answer from the record. `bills`: this person's jobs go to the new owner from now on ('new'), or stay as they are
 *  ('keep'). `left`: the people who left with the old owner, an empty list when nobody did. */
export async function answerNewOwner(
  site: { id: string; client_id?: string | null }, clientId: string, b: { payer?: unknown; bills?: unknown; left?: unknown }, by: string,
  addPerson: (p: { name: string; email: string }) => Promise<{ id: string } | Refusal>,
): Promise<{ message: string; new_owner: NewOwner | null; moved?: { from: string; to: string; deals: string[] } } | Refusal> {
  const q = await newOwnerQuestions(site.id, clientId);
  if (q?.unread) return { status: 502, error: 'read_failed', message: 'We couldn’t check this just now, so nothing changed. Please try again.' };
  const gone: Refusal = { status: 409, error: 'answered', message: 'That was already answered. Refresh to see where it stands.' };
  if (!q) return gone;
  let message = '', moved: { from: string; to: string; deals: string[] } | undefined;
  if (Array.isArray(b.left)) {
    const ids = [...new Set(b.left.map(String))];
    if (!q.people.length || ids.some((x) => !q.people.some((p) => p.id === x))) return gone;
    if (ids.length) { const on = await unlink(clientId, ids, site.id); if (!on || on.length || !(await notTheirs(site.id, clientId, ids, by))) return failed; }
    if (!(await save(site.id, q.transfer_id, (cur) => ({ ...cur, people: 'done' }), by))) return failed;
    const names = q.people.filter((p) => ids.includes(p.id)).map((p) => p.name);
    message = names.length ? `${andList(names)} ${names.length > 1 ? 'are' : 'is'} off this customer.` : 'Saved. Nobody was taken off.';
  } else {
    const payer = q.bills.find((p) => p.id === String(b.payer || ''));
    if (!payer) return gone;
    const jobs = andList(payer.jobs.map((j) => j.title));
    if (b.bills === 'keep') {
      if (!(await save(site.id, q.transfer_id, (cur) => ({ ...cur, keep: [...new Set([...(cur.keep || []), payer.id])] }), by))) return failed;
      message = `Saved. Invoices for ${jobs} keep going to ${payerWords(payer)}.`;
    } else if (b.bills === 'new') {
      const person = await addPerson(q.owner);
      if ('status' in person) return person;
      const w = await svc(`presence_deals?site_id=eq.${site.id}&converted_client_id=eq.${clientId}&contact_id=eq.${payer.id}&id=in.(${payer.jobs.map((j) => j.id).join(',')})&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ contact_id: person.id }) }).catch(() => null);
      if (!w || !w.ok) return failed;
      if (!Array.isArray(w.json) || !w.json.length) return gone;
      moved = { from: payer.name, to: q.owner.name, deals: (w.json as Row[]).map((d) => String(d.id)) };
      message = `Invoices for ${jobs} go to ${payerWords(q.owner)} from now on.`;
    } else return { status: 422, error: 'validation', message: 'Pick who gets the invoices.' };
  }
  const next = await newOwnerQuestions(site.id, clientId);
  if (site.client_id && !next?.unread) {
    if (!next?.bills.length) await clearNotice(site.client_id, 'deal_followup', billsPeriod(q.transfer_id, clientId));
    if (!next?.people.length) await clearNotice(site.client_id, 'deal_followup', peoplePeriod(q.transfer_id, clientId));
  }
  return { message, new_owner: next, ...(moved ? { moved } : {}) };
}
