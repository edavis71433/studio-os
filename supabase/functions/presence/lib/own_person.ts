// ── A customer's own person (sales item 453) ──────────────────────────────────────────────────────────────────────────
// A customer is a business and a person, and a studio can put several people on one. This says which of them is THEIRS: who
// the lists and the record name beside the business, whose phone stands there, who "Hi …," means in an email, and whose
// phone and email a new website starts with. It was the newest person with a company, and Add a person fills the company in,
// so a helper took all of it over the moment they were put on.
//
// The first of these that fits:
//   1  the one the studio said is their main contact (the tick in Add a person, or the record's More menu)
//   2  who signs in to their portal: their own address is the customer's, else another one on their record is
//   3  who it was when somebody was added as not their main contact, so nobody added later takes over
//   4  who is on the job that made them a customer
//   5  who was saved with them (Add a customer)
//   6  only for a customer nobody was ever asked about: who is on the first job made into them, else, of the people linked to
//      them, one who was there before the customer was, else the first one put on
// and else nobody: the customer goes by their own name, no phone is shown, and an email says Hello.
// Somebody the studio put on as not their main contact, or who left with a website that was sold (lib/new_owner.ts), is it by
// 1 and 2 alone (`not`). What stops a charge asks for more than a name to show: `sure` is no when it is 3 or 6 that says who.
//
// What the studio said is one line per customer in a reserved row on the studio's own site (RESERVED_NAMES.mainContact). It
// never points at somebody who is gone: a person who was deleted, or came off the customer, gives way to the next rule; one
// merged into another record means the record that was kept (followed each time and never written over, so Undo puts them
// back); erasing a person empties it (forgetMain). A read that fails is never "nobody": these throw, and the page shows less.
import { svc, mustRows } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { normEmail } from './contact_email.ts';
import { RESERVED_NAMES, readReservedJsonOrThrow, updateReservedJson } from './reserved_store.ts';

/** Reads one path's rows. It throws when it couldn't: a reader that answers "no rows" then would say nobody was ever asked. */
export type ReadRows = (path: string) => Promise<any[]>;
export const rowsOrThrow: ReadRows = (path) => svc(path).then((r) => mustRows(r, 'who their person is'));

export interface OwnPerson { id: string; client_id?: string | null; name: string; company: string; phone: string; email: string; created_at?: string | null }
/** `people`: everybody it could be, those linked to the customer first, then those on a job made into them. `sure`: the
 *  studio said it is `own`, or they sign in, made them a customer or were saved with them. */
export interface CustomerPeople { own: OwnPerson | null; people: OwnPerson[]; sure: boolean }
/** main: a person's id, '' when there was nobody. said: the studio chose them, not the rules here. not: people who aren't it. */
export interface MainNote { main: string; said: boolean; not?: string[] }

const COLS = 'id,client_id,name,company,phone,email,created_at';
const BEFORE_MS = 5_000, SAVED_WITH_MS = 60_000, MADE_THEM_MS = 120_000;
const words = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const time = (v: unknown) => Date.parse(String(v ?? ''));
const uuids = (xs: unknown[]) => [...new Set(xs.map((x) => String(x ?? '')).filter((x) => UUID_RE.test(x)))];
const groupBy = <T,>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) m.set(key(x), [...(m.get(key(x)) || []), x]); return m; };

const noted = (main: string, said: boolean, not: unknown[] = []): MainNote => { const no = uuids(not).filter((x) => x !== main); return { main, said, ...(no.length ? { not: no } : {}) }; };
function notesFrom(v: unknown): Record<string, MainNote> {
  const out: Record<string, MainNote> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, n] of Object.entries(v as Record<string, any>)) if (UUID_RE.test(k) && n && typeof n === 'object') out[k] = noted(UUID_RE.test(String(n.main || '')) ? String(n.main) : '', n.said === true, Array.isArray(n.not) ? n.not : []);
  return out;
}

/** Who each of these customers' own person is, on this studio's site, with everybody else it could be. `also`: people a page
 *  names, read along with them. Throws when any of it couldn't be read. */
export async function ownPeople(studioSiteId: string, clientIds: string[], reader: ReadRows = rowsOrThrow, also: string[] = []): Promise<{ of: Map<string, CustomerPeople>; byId: Map<string, OwnPerson> }> {
  const read: ReadRows = async (path) => { const r = await reader(path); if (!Array.isArray(r)) throw new Error('not rows'); return r; };
  const inHundreds = (ids: string[], path: (list: string) => string) => hundreds(read, ids, path);
  const on = `site_id=eq.${studioSiteId}`, ids = uuids(clientIds);
  const [jobRows, linked, kept] = await Promise.all([
    inHundreds(ids, (l) => `presence_deals?${on}&converted_client_id=in.(${l})&deleted_at=is.null&select=converted_client_id,contact_id,converted_at,created_at&order=created_at.asc&limit=1000`),
    inHundreds(ids, (l) => `presence_contacts?${on}&client_id=in.(${l})&deleted_at=is.null&select=${COLS}&order=created_at.asc&limit=1000`),
    ids.length ? read(`presence_sales_templates?${on}&kind=eq.proposal&name=eq.${RESERVED_NAMES.mainContact}&deleted_at=is.null&select=body&order=updated_at.desc&limit=1`) : Promise.resolve([] as any[]),
  ]);
  const byId = new Map<string, OwnPerson>(linked.map((p) => [String(p.id), p]));
  const linkedTo = groupBy(linked as OwnPerson[], (p) => String(p.client_id));
  const first = (d: any) => time(d.converted_at) || time(d.created_at) || Infinity;
  const jobsOf = groupBy(jobRows.filter((d) => d.contact_id).sort((a, b) => (first(a) === first(b) ? 0 : first(a) - first(b))), (d) => String(d.converted_client_id));
  let said: unknown = null; try { said = JSON.parse(String(kept[0]?.body || 'null')); } catch { /* not a note */ }
  const notes = notesFrom(said);

  // one person it can be, and the note says nothing else: they are, and nothing more is read
  const could = (c: string) => new Set([...(linkedTo.get(c) || []).map((p) => String(p.id)), ...(jobsOf.get(c) || []).map((d) => String(d.contact_id))]);
  const unsure = ids.filter((c) => {
    const who = could(c), n = notes[c];
    if (!who.size || (n?.said && (linkedTo.get(c) || []).some((p) => p.id === n.main))) return false;
    return who.size > 1 || (!!n && !who.has(n.main));
  });
  const [more, clients, links, keptAs] = await Promise.all([
    inHundreds(uuids([...jobRows.map((d) => d.contact_id), ...also]).filter((x) => !byId.has(x)), (l) => `presence_contacts?${on}&id=in.(${l})&deleted_at=is.null&select=${COLS}`),
    inHundreds(unsure, (l) => `clients?id=in.(${l})&select=id,name,email,contact_email,created_at`),
    inHundreds(unsure, (l) => `presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=in.(${l})&select=customer_client_id,created_at&order=created_at.asc&limit=1000`),
    keptRecords(studioSiteId, unsure.flatMap((c) => [notes[c]?.main, ...(notes[c]?.not || [])].filter((x) => !!x && !could(c).has(x))), read),   // a noted person who was merged
  ]);
  for (const p of more) byId.set(String(p.id), p);
  const recordOf = new Map(clients.map((c) => [String(c.id), c])), linkOf = new Map([...links].reverse().map((l) => [String(l.customer_client_id), l]));
  const people = (c: string): OwnPerson[] => [...new Set([...could(c)].map((id) => byId.get(id)).filter((p): p is OwnPerson => !!p))];
  const signIn = (c: string) => [...new Set([recordOf.get(c)?.contact_email, recordOf.get(c)?.email].map(normEmail).filter(Boolean))];

  // who signs in may have that address as another one of theirs ("Also writes from")
  const elsewhere = unsure.filter((c) => signIn(c).length && !people(c).some((p) => signIn(c).includes(normEmail(p.email))));
  const others = await otherAddressesOf(read, on, elsewhere.flatMap((c) => people(c).map((p) => String(p.id))));

  const of = new Map<string, CustomerPeople>();
  for (const c of ids) {
    const all = people(c);
    if (!unsure.includes(c)) { const n = notes[c]; of.set(c, { people: all, own: (n?.said && all.find((p) => p.id === n.main)) || all[0] || null, sure: true }); continue; }
    const mine = linkedTo.get(c) || [], jobs = jobsOf.get(c) || [], n = notes[c], main = n?.main ? keptAs.get(n.main) || n.main : '';
    const made = [time(recordOf.get(c)?.created_at), time(linkOf.get(c)?.created_at)].filter(Number.isFinite), oldest = Math.min(...made);
    // (a helper merged into the main contact is the main contact: what was said of him isn't said of her)
    const not = new Set((n?.not || []).map((x) => keptAs.get(x) || x).filter((x) => x !== main)), may = (p?: OwnPerson): p is OwnPerson => !!p && !not.has(String(p.id));
    const onJob = (f: (d: any) => boolean) => jobs.filter(f).map((d) => byId.get(String(d.contact_id))).find(may);
    const chosen = (n?.said && mine.find((p) => p.id === main))
      || signIn(c).map((e) => all.find((p) => normEmail(p.email) === e)).find(Boolean)
      || signIn(c).map((e) => all.find((p) => others.get(String(p.id))?.includes(e))).find(Boolean);
    const first = onJob((d) => made.some((m) => Math.abs(time(d.converted_at) - m) <= MADE_THEM_MS))
      || mine.find((p) => may(p) && made.some((m) => time(p.created_at) >= m - BEFORE_MS && time(p.created_at) <= m + SAVED_WITH_MS));
    const own = chosen || (n && !n.said && all.find((p) => p.id === main)) || first;
    // never asked about: today's people, the ones who were there before the customer first
    const asWas = () => {
      const there = mine.filter((p) => !(time(p.created_at) >= oldest)), name = words(recordOf.get(c)?.name);
      return onJob(() => true) || there.find((p) => name && words(p.name) === name) || there.find((p) => name && words(p.company) === name) || there[0] || mine[0];
    };
    of.set(c, { people: all, own: own || (n ? null : asWas()) || null, sure: !!own && (own === chosen || own === first) });
  }
  return { of, byId };
}

async function hundreds(read: ReadRows, ids: string[], path: (list: string) => string): Promise<any[]> {
  const parts: Promise<any[]>[] = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(read(path(ids.slice(i, i + 100).join(','))));
  return (await Promise.all(parts)).flat();
}
/** Whose record each of these is now: a merged one's is the record that was kept, however often it was merged since. */
export async function keptRecords(studioSiteId: string, ids: unknown[], read: ReadRows = rowsOrThrow): Promise<Map<string, string>> {
  const start = uuids(ids), to = new Map<string, string>(start.map((x) => [x, x])); let left = start;
  for (let hop = 0; left.length && hop < 6; hop++) {
    const into = new Map((await hundreds(read, left, (l) => `presence_contacts?site_id=eq.${studioSiteId}&id=in.(${l})&merged_into=not.is.null&select=id,merged_into`)).map((p) => [String(p.id), String(p.merged_into)]));
    for (const x of start) { const next = into.get(to.get(x)!); if (next) to.set(x, next); }
    left = uuids([...into.values()]);
  }
  return to;
}

/** One customer's own person; null when they have none. Throws when it couldn't be read. */
export async function ownPersonOf(studioSiteId: string, clientId: string, read: ReadRows = rowsOrThrow): Promise<OwnPerson | null> {
  return (await ownPeople(studioSiteId, [clientId], read)).of.get(clientId)?.own || null;
}

/** Which of a customer's people has this address: as their own, else as another one on their record. Null when none has. */
export async function whoseAddress(studioSiteId: string, people: OwnPerson[], address: unknown, read: ReadRows = rowsOrThrow): Promise<OwnPerson | null> {
  const e = normEmail(address);
  if (!e || !people.length) return null;
  const own = people.find((p) => normEmail(p.email) === e);
  if (own) return own;
  const others = await otherAddressesOf(read, `site_id=eq.${studioSiteId}`, people.map((p) => String(p.id)));
  return people.find((p) => others.get(String(p.id))?.includes(e)) || null;
}
async function otherAddressesOf(read: ReadRows, on: string, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>(), list = uuids(ids);
  for (let i = 0; i < list.length; i += 100) for (const o of await read(`presence_person_emails?${on}&contact_id=in.(${list.slice(i, i + 100).join(',')})&select=contact_id,email&limit=1000`)) out.set(String(o.contact_id), [...(out.get(String(o.contact_id)) || []), normEmail(o.email)]);
  return out;
}

/** Keeps who a customer's main contact is; `change` gets what was kept, null when nobody was ever asked. False when it didn't save. */
async function noteMain(studioSiteId: string, clientId: string, change: (cur: MainNote | null) => MainNote, by: string): Promise<boolean> {
  return !!(await updateReservedJson(studioSiteId, RESERVED_NAMES.mainContact, (v) => { const all = notesFrom(v); return { ...all, [clientId]: change(all[clientId] || null) }; }, by));
}

/** Somebody is put on them as not their main contact: who it is now (`main`, unless a note says it), and that it isn't that one. */
export const noteBeside = (studioSiteId: string, clientId: string, main: string, id: string, by: string): Promise<boolean> =>
  noteMain(studioSiteId, clientId, (was) => { const at = was || noted(main, false); return id === main ? at : noted(at.main, at.said, [...(at.not || []), id]); }, by);
/** These people are their main contact no more: they went with the website that was sold. */
export const noteNotMain = (studioSiteId: string, clientId: string, ids: string[], by: string): Promise<boolean> =>
  noteMain(studioSiteId, clientId, (was) => (was && !ids.includes(was.main) ? noted(was.main, was.said, [...(was.not || []), ...ids]) : noted('', false, [...(was?.not || []), ...ids])), by);
/** This person is their main contact from now on. `said`: the studio chose them. */
export const noteIsMain = (studioSiteId: string, clientId: string, id: string, said: boolean, by: string): Promise<boolean> =>
  noteMain(studioSiteId, clientId, (was) => noted(id, said, was?.not), by);

/** Erasing these people: no customer's note names them any more. It stays a customer who was asked about, or somebody added as
 *  not their main contact would become it. False when it couldn't be read or saved. */
export async function forgetMain(studioSiteId: string, contactIds: string[], by: string): Promise<boolean> {
  const gone = new Set(contactIds), named = (v: unknown) => Object.entries(notesFrom(v)).filter(([, n]) => [n.main, ...(n.not || [])].some((x) => gone.has(x)));
  try { if (!named(await readReservedJsonOrThrow(studioSiteId, RESERVED_NAMES.mainContact)).length) return true; } catch { return false; }
  return !!(await updateReservedJson(studioSiteId, RESERVED_NAMES.mainContact, (v) => ({ ...notesFrom(v), ...Object.fromEntries(named(v).map(([c, n]) => [c, noted(gone.has(n.main) ? '' : n.main, !gone.has(n.main) && n.said, (n.not || []).filter((x) => !gone.has(x)))])) }), by));
}
