// Sales item 598: which of a studio's papers came back, read from its own lines (lib/came_back.ts writes them), and the
// line going once the paper has gone out again. Kept apart from came_back.ts: every send and the 15-minute job come
// here, and only the mail service's own messages need the rest. Nothing here sends.
import { svc } from './db.ts';
import { backOf } from './notice_deal.ts';
import { WENT_INSTEAD } from './went_out.ts';

const IS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r?.ok && Array.isArray(r.json) ? r.json as any[] : []);
const norm = (e: unknown) => String(e ?? '').trim().toLowerCase();

/** What kind of email it was, by what it says about an invoice, else by its subject. Pure. */
export type BackWhat = 'invoice' | 'receipt' | 'both' | 'proposal' | 'agreement' | 'estimate' | 'email';
export function whatBack(mail: { kind?: unknown; subject?: unknown; about?: { invoice_id?: unknown; status?: unknown } | null }): BackWhat {
  if (mail.about?.invoice_id) return mail.about.status === 'paid' ? 'receipt' : 'invoice';
  const s = String(mail.subject || '').toLowerCase();
  if (mail.kind !== 'proposal' && mail.kind !== 'agreement') return mail.kind === 'money' && /^your estimate\b/.test(s) ? 'estimate' : 'email';
  if (/^your signed copy\b|signed the agreement you were sent$/.test(s)) return 'email';   // a copy after a signature (routes/sales.ts, lib/who_signed.ts), never the agreement to sign
  if (/proposal and agreement/.test(s)) return 'both';
  return /agreement/.test(s) ? 'agreement' : mail.kind === 'proposal' || /proposal/.test(s) ? 'proposal' : 'email';
}

const LINES = (siteId: string) => `presence_plan_notices?site_id=eq.${siteId}&kind=eq.email_not_sent&period=like.cameback:*`;
/** Which of a studio's papers came back and haven't gone again since: an invoice's id, or "<deal id>:proposal", ":contract"
 *  and ":estimate". Only this site's own lines are read. Null: they couldn't be read, so nobody says that none came back. Never throws. */
export async function cameBackMarks(siteId: string): Promise<Set<string> | null> {
  const r = IS_ID.test(siteId) ? await svc(`${LINES(siteId)}&select=period&order=created_at.desc&limit=500`).catch(() => null) : null;
  if (!r?.ok) return null;
  const back = rows(r).map((n) => backOf(n.period));
  return new Set(back.flatMap((b) => !b ? [] : b.what === 'invoice' ? [b.invoice] : !b.deal ? [] : b.what === 'both' ? [`${b.deal}:proposal`, `${b.deal}:contract`] : b.what === 'agreement' ? [`${b.deal}:contract`] : b.what === 'proposal' || b.what === 'estimate' ? [`${b.deal}:${b.what}`] : []));
}

/** An email about a paper went out again, so its line and its mark go, but never its own (`id`): one whose answer was lost is
 *  tried again under the same key, and the service may say it came back before we have written down that it went. An invoice by its id; a proposal, an agreement or an
 *  estimate by the deal whose person has this address now. One read, which finds nothing for nearly every email. */
export async function settleCameBack(siteId: string | null | undefined, mail: { id: string; kind: string; to: string; subject: string; about?: { invoice_id: string; status: string } | null }): Promise<void> {
  const what = whatBack(mail);
  if (!siteId || what === 'email' || what === 'receipt') return;
  const lines = rows(await svc(`${LINES(siteId)}&select=id,period&limit=500`).catch(() => null)).map((n) => ({ id: String(n.id), own: String(n.period).endsWith(`:${mail.id}`), of: backOf(n.period) })).filter((n) => n.of && !n.own);
  let gone = lines.filter((n) => what === 'invoice' && n.of!.invoice === String(mail.about?.invoice_id).toLowerCase());
  if (what !== 'invoice') {
    const same = lines.filter((n) => n.of!.deal && (n.of!.what === what || what === 'both' && /^(?:proposal|agreement)$/.test(n.of!.what) || n.of!.what === 'both' && what !== 'estimate'));
    if (!same.length) return;
    const deals = rows(await svc(`presence_deals?site_id=eq.${siteId}&id=in.(${[...new Set(same.map((n) => n.of!.deal))].join(',')})&select=id,contact_id&limit=200`).catch(() => null)).filter((d) => IS_ID.test(String(d.contact_id || '')));
    const people = deals.length ? rows(await svc(`presence_contacts?site_id=eq.${siteId}&id=in.(${[...new Set(deals.map((d) => d.contact_id))].join(',')})&select=id,email&limit=200`).catch(() => null)).filter((c) => norm(c.email) === norm(mail.to)).map((c) => c.id) : [];
    const theirs = new Set(deals.filter((d) => people.includes(d.contact_id)).map((d) => String(d.id).toLowerCase()));
    gone = same.filter((n) => theirs.has(n.of!.deal));
  }
  if (gone.length) await svc(`presence_plan_notices?id=in.(${gone.map((n) => n.id).join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {});
}

interface Went { id: string; kind: string; to: string; subject: string; site_id: string | null; about?: { invoice_id?: string; status?: string } | null }
/** An email the service took (lib/email_outbox.ts). Sales item 631: any still waiting about the same invoice is dropped, or the
 *  client gets the same email twice (the service is down when Send is pressed, "nothing came", Resend goes, and then the kept
 *  one goes too). Sales item 598: and an older one about the same paper that came back is old news. Never throws. */
export async function wentAgain(m: Went): Promise<void> {
  const about = m.about && IS_ID.test(String(m.about.invoice_id || '')) ? m.about as { invoice_id: string; status: string } : null;
  if (about) {
    await svc(`email_outbox?status=eq.queued&id=neq.${m.id}&about->>invoice_id=eq.${about.invoice_id}&about->>status=eq.${about.status === 'paid' ? 'paid' : 'open'}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'dropped', payload: null, done_at: new Date().toISOString(), last_error: WENT_INSTEAD }),
    }).catch(() => {});
  }
  await settleCameBack(m.site_id, { ...m, about });
}
