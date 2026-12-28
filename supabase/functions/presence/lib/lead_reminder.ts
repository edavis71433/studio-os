// ── The email about a message nobody has marked as answered (sales items 443, 444 and 532) ──
// commerce/lifecycle.ts runLeadFollowups says which messages are owed one, and loads this only then.
import { svc } from './db.ts';
import { raiseNotice, leadFollowupPeriod, LEAD_AGAIN } from './notice.ts';
import { leadFollowupAgo, leadFollowupCopy } from './commercial.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
/** One reminder about it: a line in the bell, and its email once. Who gets it is the one rule (item 515), and when an address
 *  takes no email from us, the studio that looks after the website hears it instead. What became of it:
 *    'told'   it went, or may have. Or there is nobody to email, and the line in the bell is what there is
 *    'again'  it surely didn't go, or nobody could say to whom: the next run tries again. Its line stays in the bell meanwhile,
 *             under its own key and LEAD_AGAIN, so there is one line and one tap on the phone however often it is tried (`owed`)
 *    'taken'  another run has it */
export async function remindOfMessage(lead: { id: string; site_id: string; form_kind: string; name?: string; email?: string; created_at: string }, step: 1 | 2, owed: boolean, nowIso: string): Promise<'told' | 'again' | 'taken'> {
  const { siteAlertRecipient, studioAlertFor, alertForStudio } = await import('./service_bridge.ts');
  const who = await siteAlertRecipient(lead.site_id), clientId = who.ownerClientId;
  if (who.unread) return 'again';
  if (!clientId) return 'taken';
  const name = lead.name || lead.email || 'Someone', copy = leadFollowupCopy(lead.form_kind, name, step === 2), period = leadFollowupPeriod(lead.id, lead.created_at, step);
  const move = (from: string, to: Record<string, unknown>) => svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.lead_followup&period=eq.${encodeURIComponent(from)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(to) }).catch(() => null);
  const [{ sendEmail }, { loadEmailBrand }, { becameOf }, { isClientSite }, { appBase }] = await Promise.all([import('../commerce/account.ts'), import('./email_brand.ts'), import('./goes_by_itself.ts'), import('./sender.ts'), import('../../_shared/app_url.ts')]);
  const brand = await loadEmailBrand(lead.site_id);   // BR-1: on the owner's brand
  // sales item 444: a client's website is named beside the message, so a studio can open one its own Inbox
  // doesn't list; the business itself opens it in its own Inbox either way, so it is named when that can't be told, too
  const at = (await isClientSite(lead.site_id)) !== false ? `&amp;site=${encodeURIComponent(lead.site_id)}` : '';
  // everything it takes is there before its line is written.
  // The second reminder is counted from the first, so a line that was kept waiting gets the time its email goes
  if (!(owed ? ((await move(period + LEAD_AGAIN, { period, created_at: nowIso }))?.json as unknown[] | null)?.length : await raiseNotice({ siteId: lead.site_id, clientId, kind: 'lead_followup', period: leadFollowupPeriod(lead.id, lead.created_at, step), headline: copy.headline, body: copy.body }))) return 'taken';
  const send = async (to: string, studio: boolean, refused = false) => {
    const sc = studio ? alertForStudio({ via: 'studio', businessName: who.businessName }, copy.headline, refused) : { subject: copy.subject, why: '' }, result = {};
    const html = `<p>${esc(name)} reached out through ${studio ? `${esc(who.businessName || 'a client')}’s` : 'your'} website ${leadFollowupAgo(lead.created_at, nowIso)} and ${step === 2 ? 'still isn’t marked as answered in' : 'isn’t marked as answered in'} ${studio ? 'their' : 'your'} Inbox${step === 2 ? '' : ' yet'}.</p>${sc.why}<p class="cta"><a href="${appBase()}/inbox.html#enquiries?sel=lead:${encodeURIComponent(lead.id)}${at}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Open the enquiry →</a></p><p style="color:#6b6478;font-size:13px">Called them, or answered another way? Open it and press I’ve dealt with it. Nothing more is asked about it.</p>`;
    // the business's own news: it always arrives (critical), and a reply to it goes to a person, never to the site's inbound address
    return becameOf(await sendEmail(to, sc.subject, html, brand, { critical: true, result }).catch(() => false), result);
  };
  let came = who.to ? await send(who.to, who.via === 'studio') : 'stopped';
  if (who.to && who.via !== 'studio' && (came === 'bad' || came === 'stopped')) {
    const studio = (await studioAlertFor(lead.site_id)).to;
    if (studio && studio.toLowerCase() !== who.to.toLowerCase()) came = await send(studio, true, true);
  }
  if (came === 'again') { const wait = () => move(period, { period: period + LEAD_AGAIN }); if (!(await wait())?.ok) await wait(); return 'again'; }   // asked once more when nobody answers: it would count as told
  if (came !== 'sent' && came !== 'unsure') console.warn(`[lead-followup] nobody could be emailed about a message on site ${lead.site_id}: the line in the bell stands (non-fatal)`);
  return 'told';
}
