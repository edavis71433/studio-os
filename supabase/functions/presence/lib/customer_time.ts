// ── Time logged on a customer: the rules (sales item 199, the light version) ────
// Pure words and checks, the month's read, and the one line a client's monthly report may carry.
// presence_customer_time (0675) is keyed by the business that logged it, never the client's site.
import { svc, svcPages } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { tableMissing } from './table_missing.ts';

export const TIME_NOTE_MAX = 500;
export const TIME_DAY_MAX = 1440;   // minutes: one entry is one day at most
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (d: string) => { const t = Date.parse(d + 'T12:00:00Z'); return YMD.test(d) && Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };

/** 200 → "3 hours 20 minutes". Pure. */
export function timeWords(min: number): string {
  const m = Math.max(0, Math.round(Number(min) || 0)), h = Math.floor(m / 60), r = m % 60;
  const n = (k: number, one: string) => `${k.toLocaleString('en-US')} ${one}${k === 1 ? '' : 's'}`;
  return [h ? n(h, 'hour') : '', r || !h ? n(r, 'minute') : ''].filter(Boolean).join(' ');
}
/** "2026-12" → its first day and the first day of the next month; null when it is no month. Pure. */
export function monthSpan(month: unknown): { from: string; to: string } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month ?? ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  return { from: `${m[1]}-${m[2]}-01`, to: mo === 12 ? `${y + 1}-01-01` : `${m[1]}-${String(mo + 1).padStart(2, '0')}-01` };
}
/** What an entry takes, checked against the business's own today. Pure. */
export function checkTime(b: any, today: string, partial = false): { ok: true; value: Record<string, unknown> } | { ok: false; message: string } {
  const value: Record<string, unknown> = {};
  if (b?.minutes !== undefined || !partial) {
    const m = typeof b?.minutes === 'number' || (typeof b?.minutes === 'string' && /^\s*\d+\s*$/.test(b.minutes)) ? Number(b.minutes) : NaN;
    if (!Number.isInteger(m) || m < 1) return { ok: false, message: 'Enter the minutes as a whole number, 1 or more.' };
    if (m > TIME_DAY_MAX) return { ok: false, message: 'One entry holds a day at most: 1,440 minutes. Log another day on its own.' };
    value.minutes = m;
  }
  if (b?.day !== undefined || !partial) {
    const d = String(b?.day || today).trim();
    if (!realDay(d)) return { ok: false, message: 'Pick the day you worked.' };
    if (d > today) return { ok: false, message: 'That day hasn’t come yet. Pick today or an earlier day.' };
    value.day = d;
  }
  if (b?.note !== undefined || !partial) {
    const note = String(b?.note ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ').trim();
    if (note.length > TIME_NOTE_MAX) return { ok: false, message: `Keep the note to ${TIME_NOTE_MAX} characters.` };
    value.note = note;
  }
  return { ok: true, value };
}

/** One month of one customer's entries. Null when the read failed: never "none". */
export async function monthTime(studioSiteId: string, clientId: string, month: string, cols = 'id,minutes,day,note,made_by,created_at'): Promise<any[] | null> {
  const span = monthSpan(month);
  if (!span || !UUID_RE.test(studioSiteId) || !UUID_RE.test(clientId)) return null;
  const r = await svcPages(`presence_customer_time?site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&day=gte.${span.from}&day=lt.${span.to}&select=${cols}`, 'id');
  return r && !r.truncated ? r.rows : null;
}
export const totalMinutes = (rows: any[]): number => rows.reduce((n, r) => n + Math.max(0, Math.round(Number(r?.minutes) || 0)), 0);

const plain = (v: unknown) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const NOT_A_NAME = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'rev', 'sir', 'jr', 'sr', 'ii', 'iii', 'iv', 'phd', 'md', 'dds', 'esq', 'the', 'and', 'of']);
/** Words that join a surname, dropped anywhere but first: Van Nguyen and Del Reyes are called Van and Del. */
const JOINS = new Set(['de', 'la', 'las', 'los', 'del', 'da', 'di', 'du', 'van', 'von', 'der', 'den']);
/** The words of a person's name worth looking for, first name first: no titles, no initials, no "de la". Pure. */
export function nameWords(name: unknown): string[] {
  const t = plain(name);
  if (t.includes('@')) return [];
  const words = t.split(/[\s\-,/&()"]+/).map((w) => w.replace(/^[.']+|[.']+$/g, '')).filter((w) => /^\p{L}[\p{L}\p{N}.']+$/u.test(w) && !NOT_A_NAME.has(w));
  return [...new Set(words.filter((w, i) => i === 0 || !JOINS.has(w)))];
}
const literal = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** These words in a text as whole words: "tim" is not in "estimate". Pure. */
const hasWord = (text: string, w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${literal(w)}(?![\\p{L}\\p{N}])`, 'u').test(text);
const hasEmail = (text: string, e: string) => new RegExp(`(?<![\\p{L}\\p{N}._%+-])${literal(e)}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`, 'u').test(text);
const LINE = /\b(jr|sr|junior|senior|ii|iii|iv)\b/;
const WHICH: Record<string, string> = { junior: 'jr', senior: 'sr' };
const which = (text: string) => { const m = LINE.exec(text)?.[1] || ''; return WHICH[m] || m; };
const digits10 = (v: unknown) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
const fullForms = (name: unknown) => { const w = nameWords(name); return w.length > 1 ? [...new Set([plain(name), `${w[0]} ${w[w.length - 1]}`, `${w[w.length - 1]}, ${w[0]}`])] : []; };
/** Their full name in a note: 'alone', or only 'inside' a longer or another one: a hyphen touches it ("Mary-Ann Lee"), a
 *  word of somebody else's name there stands beside it ("Ana Rosa Diaz", "Juan Lopez, Maria Cruz"), or it is said of the
 *  "Jr." when theirs has none. Pure. (Third read of sales item 199, 1.) */
function fullName(t: string, name: string, theirWords: Set<string>): 'alone' | 'inside' | '' {
  const own = which(plain(name)), another = (w: string) => nameWords(w.replace(/'s$/, '')).some((x) => theirWords.has(x));
  let seen: 'inside' | '' = '';
  for (const form of fullForms(name)) for (const m of t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${literal(form)}(?![\\p{L}\\p{N}])`, 'gu'))) {
    seen = 'inside';
    const before = t.slice(0, m.index), after = t.slice(m.index! + form.length);
    if (/[\p{L}\p{N}][-\u2010-\u2013]$/u.test(before) || /^[-\u2010-\u2013][\p{L}\p{N}]/u.test(after)) continue;
    if (another(/([\p{L}\p{N}.'-]+) $/u.exec(before)?.[1] || '') || another(/^(?:'s)? ([\p{L}\p{N}.'-]+)/u.exec(after)?.[1] || '')) continue;
    const line = /^[,\s]+(jr|sr|junior|senior|ii|iii|iv)(?![\p{L}\p{N}])/u.exec(after);
    if (!line || which(line[1]) === own) return 'alone';
  }
  return seen;
}
/** The first and last word of a name with two or more. Pure. */
const ends = (name: unknown): [string, string] | null => { const w = nameWords(name); return w.length > 1 ? [w[0], w[w.length - 1]] : null; };
/** Does this note name them: 'sure' (their email address; on their own customer's time, their full name standing alone),
 *  'maybe' (their surname alone, their phone number, or a full name on another customer's time; on their own customer's,
 *  their first name alone too), or not at all. `there`: the names of everybody else on that customer. When one of them
 *  holds both the first and the last word of theirs, a name alone never says which of them it is. Pure. */
export function namesThem(note: unknown, who: { names: string[]; emails: string[]; phones?: string[] }, theirCustomer: boolean, there: string[] = []): 'sure' | 'maybe' | '' {
  const t = plain(note);
  if (!t) return '';
  if (who.emails.some((e) => plain(e).includes('@') && hasEmail(t, plain(e)))) return 'sure';
  let maybe = false;
  const others = there.map((n) => nameWords(n)), theirWords = new Set(others.flat());
  for (const name of who.names) {
    const w = nameWords(name), e = ends(name);
    if (!w[0]) continue;
    if (theirCustomer && !(e && others.some((o) => o.includes(e[0]) && o.includes(e[1]))) && fullName(t, name, theirWords) === 'alone') return 'sure';
    maybe = maybe || (w.length === 1 || theirCustomer ? w : w.slice(1)).some((x) => hasWord(t, x));
  }
  const phones = (who.phones || []).map(digits10).filter(Boolean);
  maybe = maybe || (phones.length > 0 && (t.match(/\+?\d[\d\s().-]{8,}\d/g) || []).some((x) => { const d = x.replace(/\D/g, ''); return d.length <= 11 && phones.includes(d.slice(-10)); }));
  return maybe ? 'maybe' : '';
}

/** May this person read the notes on the time logged here? The rule /sales/time answers by (routes/customer_time.ts):
 *  a place on the team of the studio whose home this is, and nothing else: not a seat, a co-owner's included, nor a
 *  studio working inside this one. Null when it couldn't be read. (Second read of sales item 199.) */
export async function readsTimeHere(site: { id: string; client_id?: string | null }, principal: any): Promise<boolean | null> {
  if (principal?.kind === 'staff' || principal?.kind === 'system') return true;
  const { teamSeatHere } = await import('./studio_home.ts');
  const m = await teamSeatHere(site, principal);
  return m.ok ? !!m.seat : null;
}

export interface TimeNotes { sure: any[]; maybe: any[]; any: boolean }
type Known = { id: string; name: string; email: string };
const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();
/** The notes on time logged that are about a person (Erase this person, Download what we keep), from every note the
 *  business has. `clientIds` are the customers their records belong to; one they sign in to, or have a seat on the site
 *  of, is theirs too. Every note there is theirs only when they are the one person that customer has ever had: a
 *  deleted record or deal, its own sign-in address, a seat on its site and a hand-over each count as somebody else
 *  (second read, 3). The rest go by namesThem: `sure` ones go on their own, `maybe` ones are only ever offered for a
 *  person to tick; for somebody we have no name for, that is every note on their customer. `any`: the business has
 *  notes at all. All empty before 0675; null when a read failed: nothing is guessed. `mains`: which of `emails` are a
 *  record's main address. Any other may be shared (an office's), so it leads to nobody else's notes (the rule of Dec 20). */
export async function timeNotesAbout(siteId: string, clientIds: string[], who: { ids: string[]; names: string[]; emails: string[]; mains?: string[]; phones?: string[] }, bound = ''): Promise<TimeNotes | null> {
  const at = `presence_customer_time?site_id=eq.${siteId}&note=neq.${bound}&select=*`;
  const got = await svcPages(at, 'id');
  if (!got || got.truncated) {
    const r = got ? null : await svc('presence_customer_time?select=id&limit=1').catch(() => null);
    return r && !r.ok && tableMissing(r) ? { sure: [], maybe: [], any: false } : null;
  }
  const notes = got.rows.filter((r) => String(r.note || '').trim()).sort((a, z) => String(a.day).localeCompare(String(z.day)) || String(a.id).localeCompare(String(z.id)));
  if (!notes.length) return { sure: [], maybe: [], any: false };
  const theirAddress = new Set((who.mains || who.emails).map(lower).filter(Boolean)), ids = new Set(who.ids);
  const on = [...new Set(notes.map((r) => String(r.customer_client_id)).filter((x) => UUID_RE.test(x)))];
  let failed = false;
  const read = async (list: string[], path: (l: string) => string): Promise<any[]> => {
    const out: any[] = [];
    for (let i = 0; i < list.length; i += 80) { const r = await svcPages(path(list.slice(i, i + 80).join(',')), 'id'); if (!r || r.truncated) failed = true; else out.push(...r.rows); }
    return out;
  };
  const uuids = (xs: unknown[]) => [...new Set(xs.map(String).filter((x) => UUID_RE.test(x)))];
  const [clients, sites, links, people, deals, handed] = await Promise.all([
    read(on, (l) => `clients?id=in.(${l})&select=id,name,email,contact_email,contact_id`),
    read(on, (l) => `presence_sites?client_id=in.(${l})&select=id,client_id`),
    read(on, (l) => `presence_service_links?agency_site_id=eq.${siteId}&customer_client_id=in.(${l})&select=id,customer_client_id,customer_site_id`),
    read(on, (l) => `presence_contacts?site_id=eq.${siteId}&client_id=in.(${l})&select=id,client_id,name,email`),   // deleted ones too
    read(on, (l) => `presence_deals?site_id=eq.${siteId}&converted_client_id=in.(${l})&contact_id=not.is.null&select=id,contact_id,converted_client_id`),
    read(on, (l) => `presence_site_transfers?client_id=in.(${l})&status=eq.done&select=id,client_id,from_email,to_email`),
  ]);
  const siteOf = new Map<string, string>();
  for (const x of sites) siteOf.set(String(x.id), String(x.client_id));
  for (const l of links) if (UUID_RE.test(String(l.customer_site_id)) && !siteOf.has(String(l.customer_site_id))) siteOf.set(String(l.customer_site_id), String(l.customer_client_id));
  const [seats, dealPeople, signIns] = await Promise.all([
    read([...siteOf.keys()], (l) => `presence_site_members?site_id=in.(${l})&select=id,site_id,email`),
    read(uuids(deals.map((d) => d.contact_id)), (l) => `presence_contacts?site_id=eq.${siteId}&id=in.(${l})&select=id,name,email`),
    read(uuids(clients.map((c) => c.contact_id)), (l) => `contacts?id=in.(${l})&select=id,name,email`),
  ]);
  if (failed) return null;
  const mine = new Set(clientIds), others = new Map<string, Known[]>();
  const add = (client: unknown, k: Known) => {
    const c = String(client);
    if (ids.has(k.id) || theirAddress.has(k.email)) { if (!k.id || ids.has(k.id)) mine.add(c); return; }
    if (k.id || k.email) others.set(c, [...(others.get(c) || []), k]);
  };
  for (const p of people) add(p.client_id, { id: String(p.id), name: String(p.name || ''), email: lower(p.email) });
  const byId = new Map(dealPeople.map((p) => [String(p.id), p]));
  for (const d of deals) { const p = byId.get(String(d.contact_id)); add(d.converted_client_id, { id: String(d.contact_id), name: String(p?.name || ''), email: lower(p?.email) }); }
  // a sign-in brings its name, and the customer's own; one of theirs says nothing of who the other address is
  const signed = new Map(signIns.map((c) => [String(c.id), c]));
  for (const c of clients) {
    const s = signed.get(String(c.contact_id)), at2 = [c.email, c.contact_email].map(lower).filter(Boolean), theirs = at2.some((e) => theirAddress.has(e));
    for (const e of at2) for (const name of theirs ? [''] : [String(c.name || ''), String(s?.name || '')]) add(c.id, { id: '', name, email: e });
    if (lower(s?.email) && !at2.includes(lower(s.email))) add(c.id, { id: '', name: String(s.name || ''), email: lower(s.email) });
  }
  for (const m of seats) add(siteOf.get(String(m.site_id)), { id: '', name: '', email: lower(m.email) });
  for (const h of handed) for (const e of [h.from_email, h.to_email]) if (lower(e)) add(h.client_id, { id: '', name: '', email: lower(e) });
  // somebody with no record here may still have signed in with a name
  const them = { ...who, names: [...who.names, ...signIns.filter((c) => theirAddress.has(lower(c.email))).map((c) => String(c.name || ''))] };
  const named = them.names.some((n) => nameWords(n).length > 0);
  // somebody who left the customer is on no list of who is there, but is still in the business's people: a note with their
  // full name is only offered (third read, 5). Read once, and only when a note would go for want of anybody else
  let left: string[] | null = null;
  const leftNames = async (): Promise<string[]> => {
    if (left) return left;
    const mineToo = new Set(them.names.map((n) => ends(n)?.join(' ')).filter(Boolean));
    return left = (await read([siteId], (l) => `presence_contacts?site_id=eq.${l}&select=id,name`)).filter((p) => !ids.has(String(p.id)) && ends(p.name) && !mineToo.has(ends(p.name)!.join(' '))).map((p) => String(p.name));
  };
  const out: TimeNotes = { sure: [], maybe: [], any: true };
  for (const r of notes) {
    const c = String(r.customer_client_id), theirs = mine.has(c), there = others.get(c) || [];
    let how = namesThem(r.note, them, theirs, there.map((k) => k.name));
    if (theirs && !there.length && how !== 'sure') { const t = plain(r.note); how = them.names.some((n) => fullName(t, n, new Set())) || (await leftNames()).some((n) => fullName(t, n, new Set())) ? 'maybe' : 'sure'; }
    else if (theirs && !named && !how) how = 'maybe';
    if (how) out[how].push(r);
  }
  return failed ? null : out;
}

/** The report's one line: the total only, never a note or a day. '' when nothing was logged. When the
 *  read failed it says so, as the visit counts do, so the studio's preview never hides it. */
export async function timeLineForReport(studioSiteId: string | null, clientId: string | null | undefined, month: string): Promise<string> {
  if (!studioSiteId || !clientId) return '';
  const rows = await monthTime(studioSiteId, String(clientId), month, 'id,minutes').catch(() => null);
  if (!rows) return 'We couldn’t read the time we spent for you this time.';
  const total = totalMinutes(rows);
  return total ? `Time we spent for you this month: ${timeWords(total)}.` : '';
}
