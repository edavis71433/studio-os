// ── Time logged on a customer: the rules (sales item 199, the light version) ────
// Pure words and checks, the month's read, and the one line a client's monthly report may carry.
// presence_customer_time (0675) is keyed by the business that logged it, never the client's site.
import { svc, svcPages } from './db.ts';
import { UUID_RE } from './uuid.ts';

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
    const m = typeof b?.minutes === 'number' || /^\s*\d+\s*$/.test(String(b?.minutes ?? '')) ? Number(b.minutes) : NaN;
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

/** One month of one customer's entries. Null when the read failed: never "none". `missing`: before 0675. */
export async function monthTime(studioSiteId: string, clientId: string, month: string, cols = 'id,minutes,day,note,made_by,created_at'): Promise<any[] | null> {
  const span = monthSpan(month);
  if (!span || !UUID_RE.test(studioSiteId) || !UUID_RE.test(clientId)) return null;
  const r = await svcPages(`presence_customer_time?site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&day=gte.${span.from}&day=lt.${span.to}&select=${cols}`, 'id');
  return r && !r.truncated ? r.rows : null;
}
export const totalMinutes = (rows: any[]): number => rows.reduce((n, r) => n + Math.max(0, Math.round(Number(r?.minutes) || 0)), 0);

/** The report's one line: the total only, never a note or a day. '' when nothing was logged. When the
 *  read failed it says so, as the visit counts do, so the studio's preview never hides it. */
export async function timeLineForReport(studioSiteId: string | null, clientId: string | null | undefined, month: string): Promise<string> {
  if (!studioSiteId || !clientId) return '';
  const rows = await monthTime(studioSiteId, String(clientId), month, 'id,minutes').catch(() => null);
  if (!rows) return 'We couldn’t read the time we spent for you this time.';
  const total = totalMinutes(rows);
  return total ? `Time we spent for you this month: ${timeWords(total)}.` : '';
}
