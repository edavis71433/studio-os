// ── The client's own view of a retainer (sales item 117, Nov 12 2026 review) ──
// The retainer email says "you can cancel any time", and the portal showed no
// retainer and no way to cancel. Here the client sees each retainer their studio
// set up for them (how much, how often, where it stands, every charge so far)
// and can cancel one. Cancelling stops future charges at Stripe, the same call
// the studio's own Cancel makes; it never refunds, and the studio is told at once.
//
// Scoped like every /client/* route: the caller is on THEIR OWN site, and a
// retainer is theirs only when its deal is theirs: made into their client account, or
// their own person's (lib/customer_invoices.ts, sales item 388). Nothing from Stripe's side (subscription,
// customer or link ids) leaves the server; the one address that does is the
// approval link of a retainer still waiting for them.
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { dealOfCustomer, dealsOfCustomer } from '../lib/customer_invoices.ts';
import { mergeRetainerState, retainerPortalView, retainerSubscriptionIds, retainerNoticePeriodPrefix, retainerLine, cancelRetainerSubscriptions, updateRetainer, type RetainerCharge, type RetainerState } from '../commerce/retainers.ts';
import { raiseNotice } from '../lib/notice.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const usd = (c: unknown) => '$' + ((Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The retainers of one client account, newest first, each with its charges. Sales item 346: null when
 *  they couldn't be read, never [] ("none"); a retainer whose charges couldn't be read says so on its
 *  own (`charges_unread`). It never throws: the invoices above it must not blank because this did. */
export async function clientRetainers(clientId: string): Promise<Array<Record<string, unknown>> | null> {
  try {
    if (!UUID_RE.test(clientId)) return [];
    const read = await dealsOfCustomer(clientId, { select: 'title,retainer,created_at', filter: 'retainer=not.is.null' });
    if (!read) return null;
    const deals = read.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 20);
    if (!deals.length) return [];
    const er = await svc(`presence_deal_events?deal_id=in.(${deals.map((d) => d.id).join(',')})&kind=eq.invoice_paid&select=id,deal_id,site_id,detail,created_at&order=created_at.desc&limit=500`);
    // sales item 174: a charge refunded in Stripe (presence_money_returns, applies_to retainer, by its Stripe invoice) says so
    const rr = await svc(`presence_money_returns?deal_id=in.(${deals.map((d) => d.id).join(',')})&applies_to=eq.retainer&counted_cents=gt.0&select=stripe_invoice,counted_cents,counted_at&limit=500`).catch(() => ({ ok: false, json: null }));
    // without the refunds a charge given back would read as paid, so neither list is shown without the other
    const unread = !er.ok || !rr.ok;
    const back = new Map<string, { cents: number; at: string }>();
    for (const x of rr.ok ? rows(rr) : []) { const k = String(x.stripe_invoice || ''); if (!k) continue; const prev = back.get(k); back.set(k, { cents: (prev?.cents || 0) + (Number(x.counted_cents) || 0), at: String(x.counted_at || prev?.at || '') }); }
    // sales item 163: each charge's receipt is its own page (lib/documents.ts kind 'charge'), linked for 30 days
    const { signDocToken } = await import('../lib/documents.ts');
    const { linkSecret, docViewerUrl } = await import('./sales.ts');
    const secret = linkSecret();
    const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
    const charges = new Map<string, RetainerCharge[]>();
    for (const e of unread ? [] : rows(er)) {
      if (e?.detail?.retainer !== true) continue;
      const list = charges.get(String(e.deal_id)) || [];
      const b = back.get(String(e.detail.stripe_invoice || ''));
      const receipt = secret && e.id && e.site_id ? docViewerUrl(await signDocToken({ t: 'doc', k: 'charge', id: String(e.id), site_id: String(e.site_id), exp }, secret)) : null;
      list.push({ at: String(e.created_at || ''), amount: (Number(e.detail.amount_cents) || 0) / 100, id: String(e.id || ''), refunded: b ? b.cents / 100 : 0, refunded_at: b ? b.at : null, receipt_url: receipt });
      charges.set(String(e.deal_id), list);
    }
    // L15 #6: the retainer is named for the client by the work (sales item 273), never by the deal's title
    const { clientWorkName } = await import('../lib/client_words.ts');
    const works = await Promise.all(deals.map((d) => clientWorkName(String(d.site_id), d.id).catch(() => '')));
    return deals.map((d, i) => retainerPortalView({ ...d, title: works[i] || 'Retainer' }, charges.get(String(d.id)) || [], unread)).filter((x): x is Record<string, unknown> => !!x);
  } catch { return null; }
}

/** POST /client/retainers/:deal/cancel — the client stops their own retainer. */
export async function handleClientRetainerCancel(_req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>): Promise<Response> {
  const me = site.client_id ? String(site.client_id) : '';
  if (!UUID_RE.test(dealId) || !me) return json({ error: 'not_found', message: 'That retainer isn’t here.' }, 404, cors);
  // theirs only, by the one rule (sales item 388)
  const deal = await dealOfCustomer(me, dealId, 'title,retainer,updated_at');
  if (deal === null) return json({ error: 'read_failed', message: 'We couldn’t load your retainer just now, so nothing changed. Please try again in a moment.' }, 502, cors);   // 502: pages read a 503 as "not switched on"
  const prior: Partial<RetainerState> | null = deal?.retainer && typeof deal.retainer === 'object' ? deal.retainer : null;
  if (!deal || !prior) return json({ error: 'not_found', message: 'That retainer isn’t here.' }, 404, cors);
  const main = String(prior.stripe_subscription_id || '');
  const subs = retainerSubscriptionIds(prior);
  const extrasHeld = subs.filter((id) => id !== main);
  // sales item 140: an approval that landed after a cancel still charges, and Cancel stops it
  if (prior.status === 'canceled' && !extrasHeld.length) return json({ data: { canceled: true, already: true } }, 200, cors);
  if (prior.status !== 'active' && prior.status !== 'past_due' && prior.status !== 'canceled') return json({ error: 'bad_state', message: 'This retainer hasn’t started, so there is nothing to cancel.' }, 409, cors);
  // every subscription it has (one approved twice has two). Dec 13 2026 review, L12 #4: each answer
  // is read. When the first stopped and the second didn't, the client used to be told "nothing
  // changed" (one was cancelled), and the deal kept no id for the one still charging.
  const toStop = prior.status === 'canceled' ? extrasHeld : subs;
  const { stopped, failed } = await cancelRetainerSubscriptions(toStop);
  if (toStop.length && !stopped.length) return json({ error: 'cancel_failed', message: 'We couldn’t cancel it just now, so nothing changed. Please try again, or message your studio.' }, 502, cors);
  const now = new Date().toISOString();
  const mainStopped = prior.status === 'canceled' || !main || stopped.includes(main);
  const saved = await updateRetainer(dealId, String(deal.site_id), (cur) => {
    const extras = ((cur.extra_subscription_ids || []) as unknown[]).map(String).filter((id) => !stopped.includes(id));
    return mainStopped
      ? { ...mergeRetainerState(cur, { status: 'canceled', canceled_at: cur.canceled_at || now }, now), extra_subscription_ids: extras }
      : { ...mergeRetainerState(cur, {}, now), extra_subscription_ids: extras };
  }, deal);
  if (!saved.ok) return json({ error: 'write_failed', message: 'It is cancelled with Stripe, but we couldn’t save that here. Please message your studio so they can check.' }, 502, cors);
  if (!mainStopped) return json({ error: 'cancel_failed', message: 'We couldn’t cancel your retainer just now, so it is still running. A second charge on it did stop. Please try again in a moment, or message your studio.' }, 502, cors);
  const leftCharging = failed.filter((id) => id !== main);
  if (prior.status === 'canceled') {
    // only a second approval was left: it is stopped now, or still waiting for Stripe
    return leftCharging.length
      ? json({ error: 'cancel_failed', message: 'A second charge on your cancelled retainer didn’t stop just now. Please try again in a moment, or message your studio.' }, 502, cors)
      : json({ data: { canceled: true, by: principal.email || null } }, 200, cors);
  }
  await retainerLine(String(deal.site_id), dealId, { action: 'canceled', by: 'client' }, { actor: principal.email || 'client', actor_kind: principal.kind });   // sales item 482
  // the studio hears it from us, in words that say WHO cancelled (Stripe's own "ended"
  // event finds the retainer already cancelled here and stays quiet)
  try {
    const studioClient = String(rows(await svc(`presence_sites?id=eq.${deal.site_id}&select=client_id&limit=1`))[0]?.client_id || '');
    if (studioClient) {
      const name = String(deal.title || 'a retainer client').slice(0, 80);
      const per = prior.interval === 'year' ? 'year' : 'month';
      const headline = `The client canceled their retainer: ${name}`;
      const body = leftCharging.length
        ? `They canceled the ${usd(prior.amount_cents)} a ${per} retainer from their portal, but Stripe didn’t stop a second approval of it, so that one is still charging them. Press Cancel retainer on the deal to stop it. Nothing was refunded.`
        : `They canceled the ${usd(prior.amount_cents)} a ${per} retainer from their portal. It won’t charge again. Nothing was refunded. If that’s a surprise, a quick message to them is the next step.`;
      const fresh = await raiseNotice({ siteId: String(deal.site_id), clientId: studioClient, kind: 'retainer_status', period: `${retainerNoticePeriodPrefix(dealId)}clientcancel:${now.slice(0, 10)}`, headline, body });
      if (fresh) {
        const { emailOperator } = await import('../lib/service_bridge.ts');
        const base = appBase();
        await emailOperator(String(deal.site_id), headline, `<p>${body.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))}</p>`, 'retainer_status', { label: 'Open the deal', href: `${base}/pipeline.html?deal=${dealId}` }, { deal: dealId, business: leftCharging.length > 0 }).catch(() => false);   // still being charged: the business hears it whoever owns the deal
      }
    }
  } catch { /* it is cancelled either way */ }
  if (leftCharging.length) return json({ error: 'cancel_partial', message: 'Your retainer is cancelled, but a second charge on it didn’t stop just now. Please press Cancel again in a moment, or message your studio.' }, 502, cors);
  return json({ data: { canceled: true, by: principal.email || null } }, 200, cors);
}
