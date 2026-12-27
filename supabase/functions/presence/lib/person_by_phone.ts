// ── Who has this phone number here (builder item 867) ───────────────────────
// Settings' "Someone asks about their data" took an email address and nothing else, so a customer who had only rung,
// used the call back form or booked without an address couldn't be looked up, downloaded or erased
// (routes/erase_person.ts). A phone number names, on one business:
//   one person   the record that has it (a merged one's main record; a deleted and a live record under one address are
//                one person, as the erase takes them), the record a booking with it is on, or the address a message or
//                booking with it gave (a message in Recently deleted too: it is kept whole for 30 days)
//   several      a household or an office: listed for the owner to pick from, never guessed
//   nobody       what was left with the number and no address, which the erase and the copy find by the number
// A number is read however it was typed, with an extension or a word after it too, and kept only when it is the same one,
// as the erase matches it (phoneTails, lib/person_copy.ts). Null when a read failed: that is never "nobody".
import { svcPages } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { cleanEmail, phoneTails } from './person_copy.ts';
import { phonePattern } from './record_search.ts';

/** One of several: their record, or an address with none. `added` tells two of the same name apart. */
export type SharesNumber = { label: string; added?: string } & ({ contact: string } | { email: string });
export type ByPhone = { contactId: string } | { email: string } | { phone: string } | { several: SharesNumber[] };

type Rec = { id: string; name?: string; company?: string; email?: string; phone?: string; phone2?: string; merged_into?: string | null; deleted_at?: string | null; created_at?: string };
const COLS = 'id,name,company,email,phone,phone2,merged_into,deleted_at,created_at';

export async function byPhone(siteId: string, digits: string): Promise<ByPhone | null> {
  const like = `ilike.${phonePattern(digits)}`, has = (v: unknown) => phoneTails(v).includes(digits);
  let failed = false;
  // deno-lint-ignore no-explicit-any
  const read = async (path: string): Promise<any[]> => {
    const r = await svcPages(path, 'id');   // to its end: a list cut short names one person where there are two (builder item 1026)
    if (!r || r.truncated) { failed = true; return []; }
    return r.rows;
  };
  const people = (filter: string): Promise<Rec[]> => read(`presence_contacts?site_id=eq.${siteId}&${filter}&select=${COLS}`);
  const idList = (xs: unknown[]) => [...new Set(xs.map((x) => String(x || '')).filter((x) => UUID_RE.test(x)))];

  const [found, messages, deleted, bookings] = await Promise.all([
    people(`or=(phone.${like},phone2.${like})`),
    read(`presence_form_submissions?site_id=eq.${siteId}&phone=${like}&select=email,phone`),
    read(`presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&row->>phone=${like}&select=phone:row->>phone,email:row->>email`),
    read(`presence_appointments?site_id=eq.${siteId}&customer_phone=${like}&select=contact_id,customer_email,customer_phone`),
  ]);
  const hits = found.filter((x) => has(x.phone) || has(x.phone2)), booked = bookings.filter((x) => has(x.customer_phone));
  const mails = [...new Set([...messages.concat(deleted.map((x) => x.row || x)).filter((x) => has(x.phone)).map((x) => x.email), ...booked.map((x) => x.customer_email)].map(cleanEmail).filter(Boolean))];
  // who has an address left with the number, then the main record of any that was merged and the record a booking is on
  const byMail = (await Promise.all(mails.map((e) => people(`email=ilike.${encodeURIComponent(e)}`)))).flat().filter((x) => mails.includes(cleanEmail(x.email)));
  const known = new Map([...hits, ...byMail].map((x) => [String(x.id), x])), more: Rec[] = [];
  // a record merged into one that was merged into another leads on to the last of them (builder item 1026)
  for (let next = [...known.values()].map((x) => x.merged_into).concat(booked.map((x) => x.contact_id)); next.length;) {
    const behind = idList(next).filter((id) => !known.has(id)), got = behind.length ? await people(`id=in.(${behind.join(',')})`) : [];
    got.forEach((x) => known.set(String(x.id), x)); more.push(...got); next = got.map((x) => x.merged_into);
  }
  const mainOf = (x: Rec): Rec => { let m = x; for (let i = 0; i < 20 && known.has(String(m.merged_into || '')); i++) m = known.get(String(m.merged_into))!; return m; };

  // one entry a person: by the main address of their main record, or the record itself; a live record leads a deleted one
  const all = new Map<string, Rec>();
  const put = (x: Rec) => {
    const main = mainOf(x), key = cleanEmail(main.email) || String(main.id), had = all.get(key);
    if (!had || (had.deleted_at && !main.deleted_at)) all.set(key, main);
  };
  hits.forEach(put); more.filter((x) => booked.some((b) => String(b.contact_id) === String(x.id))).forEach(put); byMail.forEach(put);
  // a deleted record with no address, and the name and the number of another one here, is that person's too, as the erase takes
  // it (gatherPerson, routes/erase_person.ts); beside two living ones it is nobody's for certain, and is listed
  const same = (v: unknown) => String(v ?? '').trim().toLowerCase(), holds = (x: Rec) => has(x.phone) || has(x.phone2);
  for (const [k, x] of [...all]) {
    if (!x.deleted_at || cleanEmail(x.email) || !same(x.name) || !holds(x)) continue;
    const named = [...all.values()].filter((y) => y !== x && same(y.name) === same(x.name) && holds(y));
    if (named.length && named.filter((y) => !y.deleted_at).length < 2) all.delete(k);
  }
  // an address with no record of its own is its own entry, unless it is an other address of somebody already listed
  let loose = mails.filter((e) => !all.has(e) && !byMail.some((x) => cleanEmail(x.email) === e));
  if (loose.length && all.size) {
    const theirs = (await read(`presence_person_emails?site_id=eq.${siteId}&contact_id=in.(${[...all.values()].map((x) => x.id).join(',')})&select=email`)).map((x) => cleanEmail(x.email));
    loose = loose.filter((e) => !theirs.includes(e));
  }
  if (failed) return null;

  const list: SharesNumber[] = [];
  list.push(
    ...[...all.values()].map((x) => ({ contact: String(x.id), added: String(x.created_at || ''),
      label: `${[String(x.name || x.company || '').trim(), String(x.email || '').trim()].filter(Boolean).join(', ') || 'A record with no name'}${x.deleted_at ? ', in Recently deleted' : ''}` })),
    ...loose.map((e) => ({ email: e, label: e })),
  );
  list.sort((a, b) => a.label.localeCompare(b.label) || String(a.added || '').localeCompare(String(b.added || '')));
  if (!list.length) return { phone: digits };
  if (list.length === 1) return 'contact' in list[0] ? { contactId: list[0].contact } : { email: list[0].email };
  return { several: list.map(({ added, ...x }) => (added && list.filter((y) => y.label === x.label).length > 1 ? { ...x, added } : x) as SharesNumber) };
}
