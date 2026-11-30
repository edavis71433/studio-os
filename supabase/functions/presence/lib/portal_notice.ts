// ── Builder item 548: one notice at the top of every client's portal ─────────────────────
// Whole-product check of Nov 29 2026 (operations and trust gap "no kit for a bad day"): when
// something goes wrong for everyone at once (an outage, a leak, the email service down), the only
// way to tell clients was email, which may be the thing that's down. Now the platform's owner
// writes one short notice on the Health page and every client's portal shows it at the top until
// it is taken down or its end time passes. It is kept on the platform's one ops row
// (presence_ops_state.portal_notice, migration 0357) and read by the portal's context, at most
// once a minute in each worker.
import { svc } from './db.ts';

export const NOTICE_MAX = 300;
export type NoticeTone = 'info' | 'warn';
export interface PortalNotice { text: string; tone: NoticeTone; until: string | null; set_by: string; set_at: string }

/** Pure: the notice as written, checked, or why it can't be. The text is plain words: no links, no
 *  markup (the portal shows it as text), at most 300 characters. `until` is optional and must be
 *  in the future. */
export function checkNotice(b: unknown, nowIso: string): { ok: true; notice: Omit<PortalNotice, 'set_by' | 'set_at'> } | { ok: false; message: string } {
  const x = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const text = String(x.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, message: 'Write the notice first.' };
  if (text.length > NOTICE_MAX) return { ok: false, message: `Keep it to ${NOTICE_MAX} characters: it shows at the top of every client’s portal.` };
  if (/[<>]/.test(text)) return { ok: false, message: 'Plain words only: no < or > in the notice.' };
  const tone: NoticeTone = x.tone === 'warn' ? 'warn' : 'info';
  let until: string | null = null;
  if (x.until !== undefined && x.until !== null && x.until !== '') {
    const t = Date.parse(String(x.until));
    if (!Number.isFinite(t)) return { ok: false, message: 'That end time isn’t a date and time.' };
    if (t <= Date.parse(nowIso)) return { ok: false, message: 'The end time has already passed.' };
    until = new Date(t).toISOString();
  }
  return { ok: true, notice: { text, tone, until } };
}

/** Pure: the notice clients see now, or null (none written, or its end time has passed). */
export function liveNotice(raw: unknown, nowIso: string): PortalNotice | null {
  const x = raw as Record<string, unknown> | null;
  if (!x || typeof x !== 'object' || typeof x.text !== 'string' || !x.text.trim()) return null;
  const until = typeof x.until === 'string' && Number.isFinite(Date.parse(x.until)) ? x.until : null;
  if (until && Date.parse(until) <= Date.parse(nowIso)) return null;
  return { text: x.text.slice(0, NOTICE_MAX), tone: x.tone === 'warn' ? 'warn' : 'info', until, set_by: String(x.set_by || ''), set_at: String(x.set_at || '') };
}

/** How long a worker keeps the notice it read. */
export const NOTICE_MEMO_MS = 60_000;
let memo: { at: number; raw: unknown } | null = null;
/** Forget the kept notice (after the owner changes it here, and for tests). */
export function forgetPortalNotice(): void { memo = null; }

/** The notice as stored (live or not), read at most once a minute. Null when there is none, or
 *  before migration 0357 (the column is refused) or on a failed read: no notice is shown then. */
export async function readPortalNoticeRaw(nowMs = Date.now()): Promise<unknown> {
  if (memo && nowMs - memo.at < NOTICE_MEMO_MS) return memo.raw;
  const r = await svc('presence_ops_state?id=eq.1&select=portal_notice&limit=1').catch(() => null);
  const raw = r && r.ok && Array.isArray(r.json) ? ((r.json[0] as { portal_notice?: unknown } | undefined)?.portal_notice ?? null) : null;
  memo = { at: nowMs, raw };
  return raw;
}

/** What the portal shows: the live notice's words and tone, nothing about who wrote it. */
export async function portalNoticeForClients(nowIso = new Date().toISOString()): Promise<{ text: string; tone: NoticeTone } | null> {
  const n = liveNotice(await readPortalNoticeRaw(Date.parse(nowIso)), nowIso);
  return n ? { text: n.text, tone: n.tone } : null;
}
