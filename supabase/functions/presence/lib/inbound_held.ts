// ── Email that didn't land (sales item 202, Dec 2026) ──────────────────────────
// An email to a studio's Inbox from an address that isn't on anyone's record (a client writing from a
// personal address), or whose sender check failed, was dropped where nobody could see it, and the
// client thought they had replied. Now it is kept for HELD_DAYS (presence_inbound_held, 0520) and the
// Inbox lists it under "Didn't land": who, the subject, and why. "This is [name], let it in" adds the
// address to that person (presence_person_emails, so their next email lands by itself) and lands the
// email where it would have gone (routes/inbound_email.ts landInbound). Everything else the inbound
// door drops (auto-replies, the studio's own address, mail to no site) stays dropped: nobody wrote it.
import { svc, svcCount, ReadFailed } from './db.ts';

/** How long a held email is kept (ops/retention.ts clears older ones; the list shows no older). */
export const HELD_DAYS = 30;
/** The most one site keeps from one sender in a day, and the most the list shows. */
export const HELD_PER_SENDER_DAY = 10, HELD_LIST_MAX = 50;
/** What is kept of the email itself (the rest of a long thread below it is quoted history). */
export const HELD_BODY_MAX = 20_000;

export type HeldReason = 'unknown_sender' | 'sender_auth';

/** Why it didn't land, in the words the Inbox shows. Pure. */
export function heldWhy(reason: string, verdict = ''): string {
  if (reason === 'sender_auth') {
    return verdict === 'none'
      ? 'Their email service sent no proof that it came from them, so it might not be real. Let it in only if you know it is.'
      : 'It failed the check that it came from the address it says, so it might not be real. Let it in only if you know it is.';
  }
  return 'It came from an address that isn’t on anyone’s record here, such as a personal address.';
}

/** The row the Inbox lists. Pure. */
export function heldRow(r: { id?: unknown; from_email?: unknown; from_name?: unknown; subject?: unknown; body?: unknown; reason?: unknown; verdict?: unknown; created_at?: unknown }) {
  const body = String(r.body ?? '');
  return {
    id: String(r.id ?? ''), email: String(r.from_email ?? ''), name: String(r.from_name ?? '').trim(),
    subject: String(r.subject ?? '').trim(), preview: body.replace(/\s+/g, ' ').trim().slice(0, 400), body_cut: body.length > 4000,
    body: body.slice(0, 4000), reason: String(r.reason ?? ''), why: heldWhy(String(r.reason ?? ''), String(r.verdict ?? '')), at: String(r.created_at ?? ''),
  };
}

/** A person the "let it in" may name: a contact on this site, or one of this studio's customers. */
export type HeldPerson = { kind: 'contact' | 'client'; id: string; name: string; email: string };

/** A best guess at who wrote it, from people already found: the one with the sender's own address,
 *  else the only one whose name is the sender's name. Null when it isn't clear. Pure. */
export function guessPerson(people: HeldPerson[], fromEmail: string, fromName: string): HeldPerson | null {
  const e = String(fromEmail || '').trim().toLowerCase(), n = String(fromName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const byEmail = people.filter((p) => String(p.email || '').trim().toLowerCase() === e);
  if (byEmail.length) return byEmail[0];
  if (n.length < 3) return null;
  const byName = people.filter((p) => String(p.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === n);
  return byName.length === 1 ? byName[0] : null;
}

const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : []);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// a database before 0520 (PostgREST: PGRST205 "Could not find the table", or 42P01): such email is dropped as
// before. Any other failure is one a retry can fix, and the webhook asks for one.
// Sales item 357: only those two. "does not exist" alone also matched errors a retry fixes (a
// missing function, say), and that email was dropped instead of sent again.
const missingTable = (r: { status?: number; text?: string; json?: unknown }) => /PGRST205|42P01|Could not find the table/i.test(String(r.text || JSON.stringify(r.json || '')));

/** Keep one email that didn't land. 'kept' (or already kept: the same message id once), 'skipped'
 *  (one sender past the day's limit, or a database before 0520: dropped as before), 'failed' (a
 *  write a retry could fix: the webhook answers 502 so the email is sent again). */
export async function holdInbound(siteId: string, m: { from_email: string; from_name: string; subject: string; body: string; reason: HeldReason; verdict?: string; external_id: string; refs: string[] }): Promise<'kept' | 'skipped' | 'failed'> {
  if (!UUID.test(siteId)) return 'skipped';
  const email = String(m.from_email || '').trim().toLowerCase().slice(0, 320);
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const today = await svc(`presence_inbound_held?site_id=eq.${siteId}&from_email=eq.${encodeURIComponent(email)}&created_at=gte.${encodeURIComponent(since)}&select=id&limit=${HELD_PER_SENDER_DAY}`);
  if (!today.ok) return missingTable(today) ? 'skipped' : 'failed';
  if (rows(today).length >= HELD_PER_SENDER_DAY) return 'skipped';
  const ins = await svc('presence_inbound_held', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
    site_id: siteId, from_email: email, from_name: String(m.from_name || '').slice(0, 200), subject: String(m.subject || '').slice(0, 300),
    body: String(m.body || '').slice(0, HELD_BODY_MAX), reason: m.reason, verdict: String(m.verdict || '').slice(0, 40),
    external_id: String(m.external_id || '').slice(0, 300), refs: (m.refs || []).slice(0, 20).map((x) => String(x).slice(0, 300)),
    status: 'held', created_at: new Date().toISOString(),
  }) });
  if (ins.ok || ins.status === 409) return 'kept';   // 409: the same message, kept already
  return missingTable(ins) ? 'skipped' : 'failed';
}

/** The site's held emails from the last HELD_DAYS, newest first; null when they couldn't be read. */
export async function listHeld(siteId: string, nowMs = Date.now()): Promise<any[] | null> {
  const since = new Date(nowMs - HELD_DAYS * 86_400_000).toISOString();
  const r = await svc(`presence_inbound_held?site_id=eq.${siteId}&status=eq.held&created_at=gte.${encodeURIComponent(since)}&select=id,from_email,from_name,subject,body,reason,verdict,created_at&order=created_at.desc&limit=${HELD_LIST_MAX + 1}`);
  if (!r.ok) return missingTable(r) ? [] : null;
  return rows(r);
}

/** The Inbox's "Didn't land" count, last HELD_DAYS: every unknown sender, and (sales item 357) each email
 *  that failed the sender check from an address already on someone's record here (a contact, or an address
 *  let in for them). A failed sender check from a stranger is most often spam: listed, not counted. Null
 *  when it can't be read (the line stays away). */
export async function heldCount(siteId: string, nowMs = Date.now()): Promise<number | null> {
  if (!UUID.test(siteId)) return null;
  const since = encodeURIComponent(new Date(nowMs - HELD_DAYS * 86_400_000).toISOString());
  const [unknown, auth] = await Promise.all([
    svcCount(`presence_inbound_held?site_id=eq.${siteId}&status=eq.held&reason=eq.unknown_sender&created_at=gte.${since}`),
    svc(`presence_inbound_held?site_id=eq.${siteId}&status=eq.held&reason=eq.sender_auth&created_at=gte.${since}&select=from_email&limit=${HELD_LIST_MAX}`).catch(() => null),
  ]);
  if (unknown === null) return null;
  const emails = [...new Set(rows(auth).map((r) => String(r.from_email || '').trim().toLowerCase()).filter((e) => e.includes('@')))];
  if (!emails.length) return unknown;
  const q = (e: string) => `"${e.replace(/["\\]/g, '')}"`;
  const [c, pe] = await Promise.all([
    svc(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&or=(${emails.map((e) => `email.ilike.${q(e)}`).join(',')})&select=email&limit=${HELD_LIST_MAX}`).catch(() => null),
    svc(`presence_person_emails?site_id=eq.${siteId}&email=in.(${emails.map(q).join(',')})&select=email&limit=${HELD_LIST_MAX}`).catch(() => null),
  ]);
  const known = new Set([...rows(c), ...rows(pe)].map((r) => String(r.email || '').trim().toLowerCase()));
  return unknown + rows(auth).filter((r) => known.has(String(r.from_email || '').trim().toLowerCase())).length;
}

/** The person another address belongs to on this site (presence_person_emails), or null.
 *  Sales item 346: a read that failed throws ReadFailed; it read as "nobody", so a let-in put
 *  the address on the person picked whoever it belonged to. */
export async function personOfAddress(siteId: string, email: string): Promise<{ contact_id: string | null; client_id: string | null } | null> {
  const e = String(email || '').trim().toLowerCase();
  if (!e || !UUID.test(siteId)) return null;
  const r = await svc(`presence_person_emails?site_id=eq.${siteId}&email=eq.${encodeURIComponent(e)}&select=contact_id,client_id&limit=1`).catch(() => null);
  if (!r || !r.ok) {
    if (r && missingTable(r)) return null;   // a database before 0520
    throw new ReadFailed('other addresses', r?.status ?? 0);
  }
  const row = rows(r)[0];
  return row ? { contact_id: row.contact_id ? String(row.contact_id) : null, client_id: row.client_id ? String(row.client_id) : null } : null;
}
