// ── Signed by somebody else than the person it was sent to (sales item 595) ──
// Whoever holds the link can sign: a husband, a partner, a colleague it was forwarded to, or nobody they know. The signed copy
// went to the address the signer typed and nowhere else, and the studio was told "The client signed". Now the studio is told who
// signed and who it was sent to, and the person it was sent to gets the copy too, once, with a word to answer if it isn't right.
// Nothing is refused. That email goes only to an address this agreement was emailed to. Loaded at a signature, never at the start.
import { svc } from './db.ts';
import { askTwice } from './their_answer.ts';
import { idFrom } from './one_time_id.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r?.ok && Array.isArray(r.json) ? r.json as any[] : []);
const plain = (v: unknown) => String(v ?? '').trim().toLowerCase();
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
/** other: the address typed isn't the one on the deal. mailed: this agreement was emailed there. unread: nobody can say. */
export interface SignedFor { other: boolean; unread: boolean; name: string; email: string; mailed: boolean }

/** Who the agreement was sent to, against who signed it. */
export async function signedFor(siteId: string, dealId: string, id: string, sentAt: unknown, signerEmail: string): Promise<SignedFor> {
  const out: SignedFor = { other: false, unread: true, name: '', email: '', mailed: false };
  const d = await askTwice(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&select=contact_id&limit=1`);
  if (!d?.ok) return out;
  const contact = rows(d)[0]?.contact_id;
  const c = contact ? await askTwice(`presence_contacts?id=eq.${contact}&site_id=eq.${siteId}&select=name,email&limit=1`) : null;
  if (contact && !c?.ok) return out;
  Object.assign(out, { unread: false, name: String(rows(c)[0]?.name || '').trim(), email: String(rows(c)[0]?.email || '').trim() });
  out.other = !!signerEmail && !!(out.email || out.name) && plain(out.email) !== plain(signerEmail);
  const sent = Date.parse(String(sentAt || ''));
  if (out.other && out.email && sent) out.mailed = rows(await askTwice(`email_outbox?site_id=eq.${siteId}&to_email=eq.${encodeURIComponent(out.email)}&kind=eq.agreement&about->>contract_id=eq.${id}&status=in.(sent,queued)&created_at=gte.${encodeURIComponent(new Date(sent - 60_000).toISOString())}&select=id&limit=1`)).length > 0;
  return out;
}
// (not emailed from here: the studio gave them the link itself, so nobody can say who had it)
const whom = (f: SignedFor) => `${f.mailed ? 'You sent it to' : 'The deal is with'} ${f.name || f.email}`;
/** The first words of what Home says about it. */
export const signedWords = (f: SignedFor | null, name: string, email: string): string => (f?.other ? `${name}, ${email}, signed it. ${whom(f)}.` : 'The client signed.');
/** Who accepted, when the name they typed isn't the name on the deal: '' when it is, or can't be told. */
export const acceptedWords = (sentTo: string, typed: string): string => {
  const first = (s: string) => plain(s).split(/\s+/)[0];
  return first(sentTo) && first(typed) && first(sentTo) !== first(typed) ? ` ${typed.trim()} accepted it. You sent it to ${sentTo.trim()}.` : '';
};

/** The copy for the person it was sent to. Once per signature, whatever is pressed or tried again. */
export async function tellWhoItWasSentTo(siteId: string, id: string, f: SignedFor, by: { name: string; when: string; title: string }, pdf: { filename: string; content: Uint8Array } | null): Promise<'sent' | 'queued' | 'refused'> {
  if (!f.other || !f.mailed) return 'refused';
  const { sendEmail } = await import('../commerce/account.ts'), { loadEmailBrand, emailBand } = await import('./email_brand.ts');
  const brand = await loadEmailBrand(siteId);
  if (brand.unread) return 'refused';   // sales item 479: never in the name Studio OS because a question got lost
  const name = /[@/:]|\.\w{2}/.test(by.name) ? 'Somebody' : by.name;   // whoever holds the link types it: no address of theirs goes out in the studio's name
  const first = f.name.split(/\s+/)[0], result: { state?: 'sent' | 'queued' | 'refused' } = {};
  const ok = await sendEmail(f.email, `${name} signed the agreement you were sent`,
    emailBand('Signed agreement', `Signed by ${name}`) +
    `<p>${first ? `Hi ${esc(first)},` : 'Hi there,'}</p><p><strong>${esc(name)}</strong> signed the agreement you were sent, <strong>${esc(by.title)}</strong>${by.when ? `, on ${esc(by.when)}` : ''}. If that isn’t right, reply to this email.</p>` +
    (pdf ? '<p>A copy of the signed agreement is attached as a PDF.</p>' : ''),
    brand, { critical: true, asBusiness: true, siteId, keep: 'agreement', ...(pdf ? { attachments: [pdf] } : {}), result, once: await idFrom(`signed_told:${id}`) }).catch(() => false);
  return ok ? (result.state === 'queued' ? 'queued' : 'sent') : 'refused';
}
/** What the studio's email says about it. */
export const toldWords = (f: SignedFor, came: 'sent' | 'queued' | 'refused'): string => (f.unread ? 'We couldn’t check whether that is who you sent it to.'
  : !f.other ? '' : `${whom(f)}${f.name && f.email ? `, ${f.email}` : ''}. ${came === 'sent' ? 'They were emailed a copy too, and asked to reply if it isn’t right.' : came === 'queued' ? 'Their own copy is waiting to go out by email.' : 'They weren’t emailed about it, so check with them.'}`);
