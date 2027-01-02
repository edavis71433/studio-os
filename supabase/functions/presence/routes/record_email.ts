// ═══ EMAIL A PERSON FROM THEIR RECORD OR DEAL (sales item 80, Nov 2026) ═══════
//   POST /sales/email { deal_id? | contact_id? | client_id?, subject, body, files?, other_files_ok?, track? }
// Salesforce's Email tab on a record: write, send, and it is on the timeline. Before this a person
// with no project could only be emailed from your own mail app, and nothing was recorded.
//   to       the address on file for that deal's person, that person, or that customer: never
//            one typed here, so this can't mail a stranger
//   as       the studio (sendEmail asBusiness), from the studio's sending address; one person,
//            words the studio wrote, so it is critical (no unsubscribe link, like the Inbox's
//            reply to an enquiry) and a bounced or spam-reported address is refused up front
//   replies  go to the studio's inbound address (opts.siteId), so an answer lands in the Inbox
//   logged   on the deal when there is one (a deal event: activity_kind email, via 'app'), else on
//            the person or the customer (presence_person_events, APPLY-0173). The email still goes
//            before that update; the answer then says it couldn't be kept on the timeline.
//   GET /sales/email?deal_id= | contact_id= | client_id= is what the Email box reads before it
//            draws: who it goes to, whether that address still takes email, who it goes out as
//            and where a reply comes back. A missing or stopped address is said up front.
//   files    (sales item 391) another customer's file is refused (409 other_customer_file, naming it and
//            whose it is) until the person says yes to that file: its id in other_files_ok. Whose a file
//            is comes from lib/file_owners.ts, which also answers the box's list (GET … &files=1).
//   track    (sales item 203) the Email box's "Tell me when it's opened", off unless ticked: only then
//            does the email carry the open image updates carry (lib/email_engagement.ts), as the
//            privacy page says. Kept off by default for the same reason updates alone had it: an
//            image like that in one-to-one email can cost inbox placement.
import { json } from '../../_shared/http.ts';
import { mustRows, svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { sendEmail, replyToFor } from '../commerce/account.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { leadReplyHtml } from './commercial.ts';
import { customerOfThisStudio } from './crm.ts';
import { ownPeople, whoseAddress } from '../lib/own_person.ts';
import { loggedEmailBody } from '../lib/email_log.ts';
import { pickRecordFiles, recordFileUrl, filesBlock, RECORD_FILES_MAX } from '../lib/record_files.ts';   // sales item 203
import { openPixelTag, openPixelUrl } from '../lib/email_engagement.ts';   // sales item 203: the open counter updates use, when ticked
/** The first 16 hex of a SHA-256: an email's once-only key, without keeping its words (sales item 342). */
async function sha16(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const clean = (s: unknown, max = 500) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;
export const RECORD_EMAIL_MAX = 8000;

/** The customer's own address and name, for a deal with nobody on it, or for one of their people who has no address: then the
 *  address only when they are the main contact and it is nobody else's of theirs (sales item 453). `name` is '' once their
 *  website changed hands: they were saved under the old owner's. Null when that can't be read. */
async function customersOwn(siteId: string, clientId: string, contactId: string): Promise<{ email: string; name: string; business: string } | null> {
  try {
    const { handedOver } = await import('../lib/customer_names.ts');
    const [k, moved] = await Promise.all([svc(`clients?id=eq.${clientId}&select=name,email,contact_email,status&limit=1`).then((r) => mustRows(r, 'the customer')[0]), handedOver([clientId])]);
    if (k?.status === 'deleted') return { email: '', name: '', business: '' };   // sales item 533: their account is closed, and nobody reads the address it left
    let email = String((k && (k.contact_email || k.email)) || '').trim();
    if (email && contactId) {
      const theirs = (await ownPeople(siteId, [clientId])).of.get(clientId), whose = await whoseAddress(siteId, theirs?.people || [], email);
      if (String(theirs?.own?.id || '') !== contactId || (whose && String(whose.id) !== contactId)) email = '';
    }
    const called = String((k && k.name) || '').trim();
    return { email, name: moved.has(clientId) ? '' : called, business: called };
  } catch { return null; }
}
const UNREAD = { status: 503, error: 'try_again', message: 'We couldn’t check who this goes to just now. Try again in a moment.' };
type Recipient = { email: string; name: string; business?: string; deal_id: string | null; contact_id: string | null; client_id: string | null; customer_site_id?: string } | { status: number; error: string; message: string };
/** Who the email goes to, from what the studio has on file. What couldn't be read is never "no longer here", or no address. */
export const recipientFor = (siteId: string, b: any): Promise<Recipient> => whoItGoesTo(siteId, b).catch((): Recipient => UNREAD);
async function whoItGoesTo(siteId: string, b: any): Promise<Recipient> {
  const id = (k: string) => (UUID_RE.test(String(b?.[k] || '')) ? String(b[k]) : null);
  const dealId = id('deal_id'), contactId = id('contact_id'), clientId = id('client_id');
  if (dealId) {
    const d = mustRows<any>(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,contact_id,converted_client_id&limit=1`), 'the deal')[0];
    if (!d) return { status: 404, error: 'not_found', message: 'That deal is no longer here.' };
    // sales item 358: never a person who was deleted (the deal's person was read without the check the
    // person route has); with none, the customer's address is used, as when the person has no email
    let c = d.contact_id ? mustRows<any>(await svc(`presence_contacts?id=eq.${d.contact_id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email,company,client_id&limit=1`), 'the person')[0] : null;
    // sales item 453: the record names their main contact, and the job it opens on may be with somebody else of theirs. The
    // email goes to the one the record names, when they are one of that customer's people, and is kept on the job
    const customer = String(d.converted_client_id || c?.client_id || '');
    // (a job that is no customer's any more, taken off while the page was open, isn't theirs either: never the job's person instead)
    if (contactId && contactId !== String(d.contact_id || '')) {
      const theirs = customer ? await ownPeople(siteId, [customer]).catch(() => null) : { of: new Map() };
      if (!theirs) return UNREAD;
      c = theirs.of.get(customer)?.people.find((p: { id: unknown }) => String(p.id) === contactId);
      if (!c) return { status: 404, error: 'not_found', message: 'That person isn’t with this customer any more. Reload the page to see who is.' };
    }
    let email = String((c && c.email) || '').trim(), name = String((c && c.name) || ''), business = String((c && c.company) || '').trim();
    if (!email && customer) { const own = await customersOwn(siteId, customer, c ? String(c.id) : ''); if (!own) return UNREAD; email = own.email; name = name || own.name; business = business || own.business; }
    return { email, name, business, deal_id: dealId, contact_id: c ? String(c.id) : null, client_id: d.converted_client_id ? String(d.converted_client_id) : null };
  }
  if (contactId) {
    const c = mustRows<any>(await svc(`presence_contacts?id=eq.${contactId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,name,email,client_id,company&limit=1`), 'the person')[0];
    if (!c) return { status: 404, error: 'not_found', message: 'That person isn’t in this workspace.' };
    let email = String(c.email || '').trim();
    // sales item 453: a customer's main contact with no address of their own: the customer's, which the record shows beside their name
    if (!email && c.client_id) { const own = await customersOwn(siteId, String(c.client_id), String(c.id)); if (!own) return UNREAD; email = own.email; }
    return { email, name: String(c.name || ''), business: String(c.company || '').trim(), deal_id: null, contact_id: contactId, client_id: c.client_id ? String(c.client_id) : null };
  }
  if (clientId) {
    const mine = await customerOfThisStudio(siteId, clientId);
    if (!mine.ok) return { status: 404, error: 'not_found', message: 'That customer isn’t one of yours.' };
    const own = await customersOwn(siteId, clientId, ''); if (!own) return UNREAD;
    return { ...own, deal_id: null, contact_id: null, client_id: clientId, customer_site_id: mine.customerSiteId || '' };
  }
  return { status: 422, error: 'validation', message: 'Who is it to? Open their record and write it there.' };
}

/** Sales item 203 (review of PR 690): who {first name} and {business} are. A contact is a person, so
 *  their first name; a customer is a business AND a person, so the person on their record (their contact,
 *  or the won deal's: lib/customer_names.ts), never the customer's own name, which is most often the
 *  business ("Hi Corner,"); '' when no person is on file, so the saved reply reads "Hi,". Read only as the
 *  Email box opens, never on a send. */
async function fillInsFor(siteId: string, to: { email: string; name: string; business?: string; contact_id: string | null; client_id: string | null; customer_site_id?: string }): Promise<{ first_name: string; business: string }> {
  const { greetingName, loadCustomerNames } = await import('../lib/customer_names.ts');
  if (to.contact_id && to.name) return { first_name: greetingName({ person_name: to.name }), business: to.business || '' };
  if (to.client_id) {
    const named = await loadCustomerNames(siteId, [{ clientId: to.client_id, clientName: to.name, customerSiteId: to.customer_site_id || null, contactId: to.contact_id, to: to.email }]).catch(() => ({} as Record<string, { name: string; business_name: string; person_name: string }>));
    const nm = named[to.client_id];
    if (nm) return { first_name: nm.person_name ? greetingName({ person_name: nm.person_name }) : '', business: nm.business_name || to.business || '' };
  }
  return { first_name: '', business: to.business || '' };
}

/** GET /sales/email → { to: { name, email }, first_name, business, stopped, unsubscribed, as, from, replies, reply_to } */
export async function handleRecordEmailInfo(req: Request, site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const to = await recipientFor(site.id, { deal_id: q.get('deal_id'), contact_id: q.get('contact_id'), client_id: q.get('client_id') });
  if ('status' in to) return json({ error: to.error, message: to.message }, to.status, cors);
  // sales item 391: From Files, pressed: the files it can carry, and whose each one is
  if (q.get('files') === '1') { const { filesToPick } = await import('../lib/file_owners.ts'); return json({ data: await filesToPick(site.id, to) }, 200, cors); }
  const has = EMAIL_RE.test(to.email);
  const { suppressionDetail } = await import('./email_infra.ts');
  const sup = has ? await suppressionDetail(to.email, site.id).catch(() => null) : null;   // builder item 532: this business's list
  const [brand, fills] = await Promise.all([loadEmailBrand(site.id), fillInsFor(site.id, to)]);
  const { sendingFrom } = await import('./email_sending.ts');
  // the Reply-To the send will carry: the studio's inbound address (its Inbox) when that is set up
  const replyTo = replyToFor({ siteId: site.id });
  return json({ data: {
    to: { name: to.name, email: has ? to.email : '' },
    business: fills.business,      // sales item 203: {business} in a saved reply
    first_name: fills.first_name,  // sales item 203: {first name}: the person's, '' when no person is known
    files_max: RECORD_FILES_MAX,   // sales item 203: files from Files or the computer, as links
    track_opens: true,             // sales item 203: this server honours "Tell me when it's opened" (off unless ticked)
    // what the send refuses (a bounce or a spam report); an unsubscribe still lets one written email through
    stopped: sup && sup.reason !== 'opt_out' ? String(sup.reason) : null,
    ...(sup?.until ? { stopped_words: await restWords(site.id, to, sup.until) } : {}),   // builder item 1380: the box opens with this, and has no Send
    unsubscribed: !!(sup && sup.reason === 'opt_out'),
    as: brand.name, from: sendingFrom(),
    replies: replyTo.toLowerCase().startsWith(`${site.id}@`) ? 'inbox' : 'mailbox', reply_to: replyTo,
  } }, 200, cors);
}

/** Three emails in a row were refused, so the address rests till then. The button that ends it is on the record of the person
 *  whose own address it is, and a customer's record shows the address of their account when that is another one. So the button
 *  is only named to somebody who finds it there. */
async function restWords(siteId: string, to: { email: string; contact_id: string | null; client_id: string | null }, until: string): Promise<string> {
  const [{ dayWords }, { studioZone }, own] = await Promise.all([import('../lib/day_in.ts'), import('../lib/studio_clock.ts'),
    to.contact_id ? svc(`presence_contacts?id=eq.${to.contact_id}&site_id=eq.${siteId}&select=email,client_id&limit=1`).catch(() => null) : null]);
  const is = (e: unknown) => String(e || '').trim().toLowerCase() === to.email.toLowerCase(), c = own?.ok && Array.isArray(own.json) ? own.json[0] as any : null;
  const customer = to.client_id || c?.client_id, k = is(c?.email) && customer ? await svc(`clients?id=eq.${customer}&select=email,contact_email&limit=1`).catch(() => null) : null;
  const shown = k?.ok && Array.isArray(k.json) ? k.json[0] as any : null, at = shown?.contact_email || shown?.email;
  const theirs = is(c?.email) && (!customer || (!!shown && (!at || is(at))));
  return `Their mailbox refused the last three emails, so nothing goes to that address until ${dayWords(until, await studioZone(siteId).catch(() => ''))}.${theirs ? ' To write sooner, press Try this address again on their record.' : ''}`;
}

export async function handleRecordEmail(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const subject = clean(b.subject, 200);
  const body = typeof b.body === 'string' ? b.body.replace(/\r\n?/g, '\n').trim() : '';
  if (!subject) return json({ error: 'validation', message: 'Give the email a subject.' }, 422, cors);
  if (!body) return json({ error: 'validation', message: 'Write your message first.' }, 422, cors);
  if (body.length > RECORD_EMAIL_MAX) return json({ error: 'too_long', message: 'That message is too long to send. Keep it under 8,000 characters.' }, 422, cors);
  const to = await recipientFor(site.id, b);
  if ('status' in to) return json({ error: to.error, message: to.message }, to.status, cors);
  if (!EMAIL_RE.test(to.email)) return json({ error: 'no_email', message: 'There’s no email address on file for them. Add one on their details first.' }, 422, cors);
  // a bounced or spam-reported address is never mailed again (it would hurt every email you send)
  const { suppressionDetail } = await import('./email_infra.ts');
  const sup = await suppressionDetail(to.email, site.id).catch(() => null);
  if (sup?.until) return json({ error: 'stopped', message: await restWords(site.id, to, sup.until) }, 409, cors);   // builder item 1380
  if (sup && sup.reason !== 'opt_out') return json({ error: 'stopped', message: sup.reason === 'complaint' ? 'They marked an earlier email as spam, so no more email goes to them from here.' : 'Email to that address bounced, so it can’t be sent there. Check the address on their details.' }, 409, cors);
  // a studio writes a handful a day; this only stops a runaway loop
  if (!(await rateAllow(`record-email:${site.id}`, 60, 3600))) return json({ error: 'rate_limited', message: 'That’s a lot of emails in an hour. Try again in a little while.' }, 429, cors);
  // sales item 203: the files it carries (as links), checked before anything is kept or sent
  const picked = await pickRecordFiles(site.id, b.files);
  if ('error' in picked) return json({ error: 'bad_files', message: picked.error }, 422, cors);
  // sales item 391: another customer's file goes only with a yes to that very file; when whose it is can't be read, nothing goes.
  // 518: nor does a copy nobody can tell the owner of, without that yes. 529: which holds for that customer from then on (`newYes`)
  let newYes: string[] = [];
  if (picked.rows.length) {
    const { filesFor, filesToAsk } = await import('../lib/file_owners.ts');
    const whose = await filesFor(site.id, to, picked.rows).catch((e) => { console.error(`[record-email] whose file: ${String((e as Error)?.message || e)}`); return null; });
    if (!whose) return json({ error: 'try_again', message: 'We couldn’t check whose files these are just now, so nothing went out. Try again in a moment.' }, 503, cors);
    const yes = new Set((Array.isArray(b.other_files_ok) ? b.other_files_ok : []).map((x: unknown) => String(x).toLowerCase()));
    const asked = filesToAsk(whose), others = asked.filter((f) => !yes.has(String(f.id).toLowerCase()));
    newYes = asked.filter((f) => f.unknown).map((f) => f.id);
    if (others.length) return json({ error: 'other_customer_file', files: others,
      message: `Not sent. ${others.map((f) => (f.unknown ? `We can’t tell whose “${f.name}” is.` : `“${f.name}” is ${f.customer}’s file.`)).join(' ')} Take ${others.length === 1 ? 'it' : 'them'} off, or send again and say yes when it asks.` }, 409, cors);
  }
  // sales item 342 (L14 #15g): the same email to the same person a second time within a few minutes (a second
  // press, or a retry after a slow answer) is the first one, never a second email. Claimed once, on the studio's
  // ledger (a silent row); a send that fails gives the claim back, so trying again works
  const onceKey = site.client_id ? `recemail:${await sha16(`${to.email}\n${subject}\n${body}`)}:${Math.floor(Date.now() / 300_000)}` : '';
  if (onceKey) {
    const { raiseNoticeDetailed } = await import('../lib/notice.ts');
    const claimed = await raiseNoticeDetailed({ siteId: site.id, clientId: String(site.client_id), kind: 'deal_followup', period: onceKey, headline: 'Email sent from a record', body: subject.slice(0, 200), status: 'dismissed' });
    if (claimed === 'exists') return json({ data: { sent: true, again: true, to: to.email, name: to.name, message: 'That email went a moment ago, so it wasn’t sent again.' } }, 200, cors);
  }
  const giveBack = () => onceKey ? svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(String(site.client_id))}&kind=eq.deal_followup&period=eq.${encodeURIComponent(onceKey)}`, { method: 'DELETE' }).catch(() => {}) : Promise.resolve();
  const brand = await loadEmailBrand(site.id);
  // sales item 203: "Tell me when it's opened" is off unless ticked
  const track = b.track === true;
  // sales item 203: a row for this email first when it carries files (their links name it) or the open
  // counter updates use (lib/email_engagement.ts); a plain email keeps none. Before APPLY-0521 there is no
  // table: an email with no files still goes as before (no opened mark); one with files waits for the update.
  const keep = picked.files.length || track ? await svc('presence_sent_emails', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
    site_id: site.id, deal_id: to.deal_id, contact_id: to.contact_id, client_id: to.client_id, to_email: to.email, subject, files: picked.files, created_at: new Date().toISOString(),
  }) }).catch(() => null) : null;
  const sentId = keep && keep.ok && rows(keep)[0]?.id ? String(rows(keep)[0].id) : '';
  if (!sentId && picked.files.length) { await giveBack(); return json({ error: 'needs_update', message: 'Files in an email arrive with an update that’s on its way. Send it without them, or try again later.' }, 409, cors); }
  const links = sentId ? await Promise.all(picked.files.map(async (f, i) => ({ ...f, url: await recordFileUrl(sentId, i) }))) : [];
  const pixel = sentId && track ? openPixelTag(await openPixelUrl(sentId)) : '';
  const sent = await sendEmail(to.email, subject, leadReplyHtml(body, '') + filesBlock(links) + pixel, brand, { critical: true, asBusiness: true, siteId: site.id });
  if (!sent) {
    if (sentId) await svc(`presence_sent_emails?id=eq.${sentId}&site_id=eq.${site.id}`, { method: 'DELETE' }).catch(() => {});   // nothing went out: nothing to count
    await giveBack();
    return json({ error: 'not_sent', message: 'We couldn’t send that just now. Nothing went out. Try again in a moment, or use your email app.' }, 503, cors);
  }
  if (newYes.length) await import('../lib/file_owners.ts').then((f) => f.rememberYes(site.id, to, newYes)).catch((e) => console.error(`[record-email] the yes to a file: ${String((e as Error)?.message || e)}`));
  const at = new Date().toISOString();
  if (sentId) await svc(`presence_sent_emails?id=eq.${sentId}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ sent_at: at }) }).catch(() => {});
  const actor = principal.email || principal.userId || 'system';
  let logged = false;
  if (to.deal_id) {
    const ins = await svc('presence_deal_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      deal_id: to.deal_id, site_id: site.id, kind: 'note', actor, actor_kind: principal.kind,
      detail: { activity_kind: 'email', body: loggedEmailBody(subject, body), occurred_at: at, via: 'app', subject, ...(sentId ? { sent_id: sentId } : {}), ...(picked.files.length ? { files: picked.files.map((f) => f.name) } : {}) },   // sales item 203: its row (files, opened)
    }) }).catch(() => null);
    logged = !!(ins && ins.ok);
    await svc(`presence_deals?id=eq.${to.deal_id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ updated_at: at }) }).catch(() => {});
  } else {
    const ins = await svc('presence_person_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      site_id: site.id, contact_id: to.contact_id, client_id: to.client_id, kind: 'email', body: body.slice(0, 2000), subject, occurred_at: at, via: 'app',
      actor, actor_kind: principal.kind, ...(sentId ? { sent_id: sentId } : {}),   // sales item 203: its row (files, opened)
    }) }).catch(() => null);
    logged = !!(ins && ins.ok);
  }
  return json({ data: { sent: true, at, to: to.email, name: to.name, logged, sent_id: sentId || null, files: picked.files.map((f) => f.name), ...(logged ? {} : { message: 'Sent. It couldn’t be kept on their timeline just now.' }) } }, 200, cors);
}
