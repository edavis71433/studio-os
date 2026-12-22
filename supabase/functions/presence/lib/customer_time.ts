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
const NOT_A_NAME = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'rev', 'sir', 'jr', 'sr', 'ii', 'iii', 'iv', 'phd', 'md', 'dds', 'esq', 'de', 'la', 'las', 'los', 'del', 'da', 'di', 'du', 'van', 'von', 'der', 'den', 'the', 'and', 'of']);
/** The words of a person's name worth looking for, first name first: no titles, no initials, no "de la". Pure. */
export function nameWords(name: unknown): string[] {
  const t = plain(name);
  if (t.includes('@')) return [];
  return [...new Set(t.split(/[\s\-,/&()"]+/).map((w) => w.replace(/^[.']+|[.']+$/g, '')).filter((w) => /^\p{L}[\p{L}\p{N}.']+$/u.test(w) && !NOT_A_NAME.has(w)))];
}
const literal = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** These words in a text as whole words: "tim" is not in "estimate". Pure. */
const hasWord = (text: string, w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${literal(w)}(?![\\p{L}\\p{N}])`, 'u').test(text);
const hasEmail = (text: string, e: string) => new RegExp(`(?<![\\p{L}\\p{N}._%+-])${literal(e)}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`, 'u').test(text);
/** Does this note name them: 'sure' (their email address; on their own customer's time, their full name), 'maybe'
 *  (their surname alone, or a full name on another customer's time; on their own customer's, their first name alone
 *  too), or not at all. Pure. */
export function namesThem(note: unknown, who: { names: string[]; emails: string[] }, theirCustomer: boolean): 'sure' | 'maybe' | '' {
  const t = plain(note);
  if (!t) return '';
  if (who.emails.some((e) => plain(e).includes('@') && hasEmail(t, plain(e)))) return 'sure';
  let maybe = false;
  for (const name of who.names) {
    const w = nameWords(name), first = w[0], last = w[w.length - 1];
    if (!first) continue;
    if (w.length > 1 && theirCustomer && [plain(name), `${first} ${last}`, `${last}, ${first}`].some((x) => hasWord(t, x))) return 'sure';
    maybe = maybe || (w.length === 1 || theirCustomer ? w : w.slice(1)).some((x) => hasWord(t, x));
  }
  return maybe ? 'maybe' : '';
}

export interface TimeNotes { sure: any[]; maybe: any[]; any: boolean }
/** The notes on time logged that are about a person (Erase this person, Download what we keep), from every note the
 *  business has. `clientIds` are the customers their records belong to: every note there is theirs when they are that
 *  customer's only person. The rest go by namesThem: `sure` ones go on their own, `maybe` ones are only ever offered
 *  for a person to tick. `any`: the business has notes at all. All empty before 0675; null when a read failed:
 *  nothing is guessed. */
export async function timeNotesAbout(siteId: string, clientIds: string[], who: { ids: string[]; names: string[]; emails: string[] }, bound = ''): Promise<TimeNotes | null> {
  const at = `presence_customer_time?site_id=eq.${siteId}&note=neq.${bound}&select=*`;
  const got = await svcPages(at, 'id');
  if (!got || got.truncated) {
    const r = got ? null : await svc('presence_customer_time?select=id&limit=1').catch(() => null);
    return r && !r.ok && tableMissing(r) ? { sure: [], maybe: [], any: false } : null;
  }
  const notes = got.rows.filter((r) => String(r.note || '').trim()).sort((a, z) => String(a.day).localeCompare(String(z.day)) || String(a.id).localeCompare(String(z.id)));
  const ids = [...new Set(clientIds.filter((x) => UUID_RE.test(x)))], mine = new Set(ids);
  const shared = new Set<string>();
  if (notes.some((r) => mine.has(String(r.customer_client_id)))) {
    // the customer's other people: on its record, or on a deal it was won by
    const [people, deals] = await Promise.all([
      svcPages(`presence_contacts?site_id=eq.${siteId}&client_id=in.(${ids.join(',')})&deleted_at=is.null&select=id,client_id`, 'id'),
      svcPages(`presence_deals?site_id=eq.${siteId}&converted_client_id=in.(${ids.join(',')})&contact_id=not.is.null&deleted_at=is.null&select=id,contact_id,converted_client_id`, 'id'),
    ]);
    if (!people || !deals) return null;
    for (const p of people.rows) if (!who.ids.includes(String(p.id))) shared.add(String(p.client_id));
    for (const d of deals.rows) if (!who.ids.includes(String(d.contact_id))) shared.add(String(d.converted_client_id));
  }
  const out: TimeNotes = { sure: [], maybe: [], any: notes.length > 0 };
  for (const r of notes) {
    const c = String(r.customer_client_id), theirs = mine.has(c);
    const how = theirs && !shared.has(c) ? 'sure' : namesThem(r.note, who, theirs);
    if (how) out[how].push(r);
  }
  return out;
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
