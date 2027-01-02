// ── An email that came back (sales item 598, builder item 1380) ──────────────
// The mail service tells us when an email to a client bounced, or never left. We put the address
// on the do-not-email list and told nobody, so an invoice sent to "gmial.com" read "Sent" until the
// money didn't come. Now the email itself is found again (email_outbox, by the id it was sent with,
// else by its address and subject) and the studio that sent it gets one line in Needs you and on the
// bell, which says whose email it was, why, and opens their record. Once for each email, however
// often the service tells it: the line's own key is the email's id.
// The line is also what the lists go by: an invoice, a proposal or an agreement whose email came back
// reads "Came back" in place of "Sent", until an email about it goes out again (lib/came_back_marks.ts).
// Nothing here writes to a client.
import { svc } from './db.ts';
import { raiseNoticeDetailed } from './notice.ts';
import { whatBack, type BackWhat } from './came_back_marks.ts';
import { countSoftBounce, forgetBounces, stopForGood } from './bounces.ts';

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const IS_ID = new RegExp(`^${ID}$`, 'i');
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r?.ok && Array.isArray(r.json) ? r.json as any[] : []);
const norm = (e: unknown) => String(e ?? '').trim().toLowerCase();

/** Why an email didn't arrive. 'gone': there is no such address. 'full': it couldn't take it just now.
 *  'size' and 'content': this one email was refused, not the address. 'held': the mail service itself
 *  sends nothing to this address. 'unsent': it couldn't send it, and the address isn't why. */
export type BackWhy = 'gone' | 'full' | 'size' | 'content' | 'held' | 'unsent';
/** What one of the mail service's messages says came back, or null for any other message. Only a bounce
 *  it calls Permanent is for good; one with no kind, or one it doesn't know, is not. Pure. */
export function whyBack(evt: any): BackWhy | null {
  const type = String(evt?.type || ''), b = evt?.data?.bounce || {}, sub = String(b.subType || '').toLowerCase();
  if (type === 'email.suppressed') return 'held';
  if (type === 'email.failed') return 'unsent';
  if (type !== 'email.bounced') return null;
  if (String(b.type || '').toLowerCase() === 'permanent') return /suppress/.test(sub) ? 'held' : 'gone';
  return sub === 'messagetoolarge' ? 'size' : sub === 'contentrejected' || sub === 'attachmentrejected' ? 'content' : 'full';
}

const CALLED: Record<BackWhat, string> = { invoice: 'invoice', receipt: 'receipt', both: 'proposal and agreement', proposal: 'proposal', agreement: 'agreement', estimate: 'estimate', email: 'email' };

/** The studio's words. Pure. */
export function backWords(p: { what: BackWhat; why: BackWhy; who: string; to: string; subject?: string; rests?: boolean }): { headline: string; body: string } {
  const left = p.why === 'held' || p.why === 'unsent';
  const named = p.what === 'email' && p.subject ? `email “${p.subject.replace(/\s+/g, ' ').trim().slice(0, 80)}”` : CALLED[p.what];
  const headline = `Your ${named} to ${p.who || p.to} ${left ? 'didn’t go out' : 'came back'}`;
  const body = p.why === 'gone' ? `${p.to} doesn’t take email. Check the address and send it again.`
    : p.why === 'held' ? `The email service sends nothing to ${p.to}, because an earlier email to it came back. Check the address and send it again, or ask support to let it through.`
    : p.why === 'unsent' ? `The email service couldn’t send it to ${p.to}. Send it again, or reach them another way.`
    : p.why === 'size' ? `It was too large for the mailbox of ${p.to}. Send them the link instead.`
    : p.why === 'content' ? `The mail service of ${p.to} didn’t accept what was in it. Send them the link instead.`
    : `${p.to} couldn’t take it just now, so their mailbox may be full. ${p.rests ? 'That is the third in a row, so no emails go to it for three days. Reach them another way.' : 'Send it again in a day or two, or reach them another way.'}`;
  return { headline, body };
}

/** The line's key: cameback:<deal>:<person>:<what>:<invoice>:<the email>, with "-" for what isn't known. Pure. */
export const backPeriod = (p: { deal?: string; contact?: string; what: BackWhat; invoice?: string; mail: string }): string =>
  `cameback:${p.deal || '-'}:${p.contact || '-'}:${p.what}:${p.invoice || '-'}:${p.mail}`;

interface Mail { id: string; kind: string; to_email: string; subject: string; site_id: string | null; created_at: string; status?: string; last_error?: string | null; about?: { invoice_id?: string; contract_id?: string; status?: string } | null }
const COLS = 'id,kind,to_email,subject,site_id,created_at,last_error,about,status';
/** The kept email a message of the mail service is about: by the id it was sent with (its `outbox` tag), else, for one
 *  sent before emails carried it, the newest to that address with that subject. Undefined: it couldn't be looked up. */
async function mailOf(evt: any, to: string): Promise<Mail | null | undefined> {
  const tags = evt?.data?.tags, tag = Array.isArray(tags) ? tags.find((t: any) => t?.name === 'outbox')?.value : tags?.outbox;
  const subject = String(evt?.data?.subject || '');
  const q = IS_ID.test(String(tag || '')) ? `id=eq.${tag}` : subject ? `to_email=eq.${encodeURIComponent(to)}&subject=eq.${encodeURIComponent(subject.replace(/\s+/g, ' ').trim().slice(0, 300))}&status=eq.sent&order=created_at.desc` : '';
  if (!q) return null;
  const r = await svc(`email_outbox?${q}&select=${COLS}&limit=1`).catch(() => null);
  return r?.ok ? rows(r)[0] || null : undefined;
}

/** Whose email it was and which deal it was about: the deal of its invoice or agreement, else the deal of this person whose proposal or
 *  agreement went out nearest to the email. What can't be read is left out: the line still goes up. */
async function about(mail: Mail, what: BackWhat): Promise<{ deal: string; contact: string; who: string }> {
  const site = mail.site_id, e = norm(mail.to_email);
  const people = rows(await svc(`presence_contacts?site_id=eq.${site}&email=ilike.${encodeURIComponent(e.replace(/([\\%_])/g, '\\$1'))}&deleted_at=is.null&select=id,name,email&order=created_at.asc&limit=25`).catch(() => null)).filter((c) => norm(c.email) === e);
  const named = (id: unknown) => people.find((c) => c.id === id) || people[0];
  const as = (deal: unknown, c: any) => ({ deal: String(deal || ''), contact: String(c?.id || ''), who: String(c?.name || '').trim().slice(0, 80) });
  const [from, id] = mail.about?.invoice_id ? ['presence_invoices', mail.about.invoice_id] : ['presence_contracts', String(mail.about?.contract_id || '')];   // an email kept with its paper's own id
  if (IS_ID.test(id)) {
    const inv = rows(await svc(`${from}?id=eq.${id}&site_id=eq.${site}&select=deal_id&limit=1`).catch(() => null))[0];
    const deal = inv?.deal_id ? rows(await svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${site}&select=contact_id&limit=1`).catch(() => null))[0] : null;
    return as(inv?.deal_id, named(deal?.contact_id));
  }
  const table = what === 'proposal' ? 'presence_proposals' : what === 'agreement' || what === 'both' ? 'presence_contracts' : what === 'estimate' ? 'presence_estimates' : '';
  const deals = table && people.length ? rows(await svc(`presence_deals?site_id=eq.${site}&contact_id=in.(${people.map((c) => c.id).join(',')})&deleted_at=is.null&select=id,contact_id&order=updated_at.desc&limit=50`).catch(() => null)) : [];
  if (!deals.length) return as('', people[0]);
  const went = rows(await svc(`${table}?site_id=eq.${site}&deal_id=in.(${deals.map((d) => d.id).join(',')})&status=neq.draft&deleted_at=is.null&select=deal_id,sent_at&limit=200`).catch(() => null));
  const off = (d: any) => Math.abs((Date.parse(String(d.sent_at || '')) || 0) - Date.parse(mail.created_at));
  const near = went.sort((a, b) => off(a) - off(b))[0], deal = deals.find((d) => d.id === near?.deal_id) || (deals.length === 1 ? deals[0] : null);
  return as(deal?.id, named(deal?.contact_id));
}

const SAID = 'Came back: ';
/** Did a later email about the same invoice go, and not come back? A bounce can take hours: by then the address may be put right and
 *  the invoice sent again, and the line would say "Came back" of one the client has. Null: it couldn't be read. */
async function wentSince(mail: Mail): Promise<boolean | null> {
  const id = String(mail.about?.invoice_id || ''), of = mail.about?.status === 'paid' ? 'paid' : 'open';
  if (!IS_ID.test(id)) return false;
  const r = await svc(`email_outbox?about->>invoice_id=eq.${id}&about->>status=eq.${of}&status=eq.sent&id=neq.${mail.id}&created_at=gt.${encodeURIComponent(mail.created_at)}&select=last_error&limit=50`).catch(() => null);
  return r?.ok ? rows(r).some((m) => !String(m.last_error || '').startsWith(SAID)) : null;
}
/** Tell the studio whose email it was, once. False: something couldn't be read or saved, so the service should tell us again. */
async function tell(evt: any, to: string, why: BackWhy, rests: boolean): Promise<boolean> {
  const mail = await mailOf(evt, to);
  if (mail === undefined) return false;
  if (!mail || !mail.site_id || String(mail.last_error || '').startsWith(SAID)) return true;   // not one we keep, the platform's own, or told already
  const [s, later] = await Promise.all([svc(`presence_sites?id=eq.${mail.site_id}&select=client_id&limit=1`).catch(() => null), wentSince(mail)]);
  if (!s?.ok || later === null) return false;
  if (later) return true;
  const clientId = String(rows(s)[0]?.client_id || '');
  if (!clientId) return true;
  const what = whatBack(mail), a = await about(mail, what), w = backWords({ what, why, who: a.who, to: mail.to_email, subject: mail.subject, rests });
  const told = await raiseNoticeDetailed({ siteId: mail.site_id, clientId, kind: 'email_not_sent', period: backPeriod({ ...a, what, invoice: mail.about?.invoice_id, mail: mail.id }), headline: w.headline, body: w.body });
  if (told === 'failed') return false;
  const at = new Date().toISOString();   // still waiting, since only the service's answer was lost: it did take it, so it isn't tried again
  await svc(`email_outbox?id=eq.${mail.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_error: `${SAID}${why}`, ...(mail.status === 'queued' ? { status: 'sent', payload: null, sent_at: at, done_at: at } : {}) }) }).catch(() => {});
  return true;
}

/** One message of the mail service, about one address. False: it should be sent to us again. */
export async function takeBack(evt: any, to: string): Promise<boolean> {
  if (evt?.type === 'email.delivered') { await forgetBounces(to, 'soft'); return true; }   // it took one: the count of passing bounces starts over
  const why = whyBack(evt);
  if (!why) return true;
  let saved = true, rests = false;
  if (why === 'gone' || why === 'held') saved = await stopForGood(to).catch(() => false);
  else if (why === 'full') {
    const soft = await countSoftBounce(to, String(evt?.data?.email_id || '')).catch(() => ({ saved: false, until: null }));
    saved = soft.saved; rests = !!soft.until;
  }
  return (await tell(evt, to, why, rests).catch(() => false)) && saved;
}
