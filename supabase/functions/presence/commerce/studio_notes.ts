// ── Three notes to the studio, once a day each ────────────────────────────────────────────────
// A support request that waits, a plan that renews, an agreement that ends. Only the studio gets them, never a client.
// They were in commerce/lifecycle.ts, which loads every 15 minutes; it hands them on when their turn comes (sales item 475).
import { appBase } from '../../_shared/app_url.ts';   // builder item 388
import { svc, svcCount } from '../lib/db.ts';
import { renewalReminderWindow, renewalNoticePeriod, renewalReminderCopy } from '../lib/commercial.ts';
import { supportAgingDue, supportAgingPeriod, SUPPORT_AGING_DAYS } from '../lib/intake.ts';
import { planWords } from './catalog.ts';   // builder item 426: plans in the words Sites uses
import { emailOperator, studioRecipient } from '../lib/service_bridge.ts';
import { studioZones } from '../lib/studio_clock.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { raiseNoticeDetailed } from '../lib/notice.ts';
import { agreementRenewalWindow, agreementRenewalPeriod, agreementRenewalCopy } from './retainers.ts';
import { theTrash, leaveOut } from '../lib/trash_quiet.ts';   // builder item 750
import { listUnread, PLAN_URL } from './lifecycle.ts';

/** Sales item 475: the studio a line is for, read with its address before the line is written. The line is written once and its
 *  email goes with it, so with an address that couldn't be read that email never went. Null: nobody answered, and the once-a-day
 *  job that asks is told, so it is tried again in 15 minutes. */
const studiosToTell = (): ((siteId: string) => Promise<{ clientId: string } | null>) => {
  const known = new Map<string, Promise<{ clientId: string } | null>>();
  return (siteId) => known.get(siteId) || known.set(siteId, studioRecipient(siteId).then((r) => (r.unread ? null : { clientId: r.ownerClientId }), () => null)).get(siteId)!;
};

// ── SUPPORT AGING: nudge the OWNER about a request that has waited (service edge #3) ─
// A submitted support request that sits open/in_progress with no movement for a
// few days would otherwise wait until someone happens to look. Mirroring the
// lead/deal follow-up pattern exactly: same 15-min sweep, same notices rail,
// send-once per request PER WEEK (period = the request id + a 7-day bucket, so a
// still-open request re-nudges rather than going quiet). The nudge goes to the OWNER
// ONLY — the customer already got the calm auto-ack on submit; we never auto-
// message them again here. Best-effort + graceful: pre-0095 the 'support_aging'
// notice fails the kind check and raiseNotice returns false (no email, no throw).
export async function runSupportAging(limit = 20): Promise<{ nudged: number; failures?: number }> {
  const nowIso = new Date().toISOString();
  const from = new Date(Date.now() - 30 * 86400_000).toISOString();                 // not ancient (<30d)
  const to = new Date(Date.now() - SUPPORT_AGING_DAYS * 86400_000).toISOString();   // quiet at least N days
  const trash = await theTrash();
  if (!trash) return { nudged: 0, failures: 1 };   // builder item 750; said, so this once-a-day job is tried again in 15 minutes
  const q = await svc(`presence_support_requests?deleted_at=is.null&status=in.(open,in_progress)&updated_at=gte.${encodeURIComponent(from)}&updated_at=lte.${encodeURIComponent(to)}${leaveOut('site_id', trash.sites)}&select=id,site_id,subject,status,priority,updated_at,assigned_to&order=updated_at.asc&limit=${limit}`);   // assigned_to: sales item 214
  if (listUnread(q)) return { nudged: 0, failures: 1 };   // sales item 457
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const base = appBase();
  let nudged = 0, failures = 0;
  const toTell = studiosToTell();
  for (const r of (Array.isArray(q.json) ? q.json : []) as Array<{ id: string; site_id: string; subject?: string; status: string; priority?: string; updated_at: string; assigned_to?: string | null }>) {
    if (!supportAgingDue(r, nowIso) || trash.sites.has(String(r.site_id))) continue;   // pure guard (defends the SQL window); builder item 750
    const studio = await toTell(String(r.site_id)), clientId = studio?.clientId;
    if (!studio) failures++;
    if (!clientId) continue;
    const subject = r.subject || 'a support request';
    const urgent = r.priority === 'high' || r.priority === 'urgent';
    const body = urgent
      ? `A ${r.priority}-priority support request has been waiting a few days without a reply — worth a look soon.`
      : 'A support request has been open a few days without a reply — a quick response keeps the customer confident.';
    // WEEKLY, not once-ever. `support:<id>` muted a request permanently after one
    // fire — a ticket that genuinely stalled went silent while still waiting on the
    // owner. supportAgingPeriod buckets by 7 days: send-once inside the week (the
    // sweep runs every 15 min), and it speaks up again next week if it's STILL
    // open. Resolve/close clears every bucket at once (clearNoticePrefix).
    const now = Date.now(), week = supportAgingPeriod(r.id, now);
    // One closed and opened again within the week has this week's line already, put away when it was closed: it is another wait, told once more.
    const had = await svc(`presence_plan_notices?client_id=eq.${clientId}&kind=eq.support_aging&period=eq.${encodeURIComponent(week)}&status=eq.dismissed&created_at=lt.${encodeURIComponent(r.updated_at)}&select=id&limit=1`).catch(() => null);
    const again = had?.ok && Array.isArray(had.json) && had.json.length > 0;
    const fresh = await raiseNoticeDetailed({ siteId: r.site_id, clientId, kind: 'support_aging', period: supportAgingPeriod(r.id, now, again ? r.updated_at : ''), headline: `Waiting on you — ${subject}`, body });
    if (fresh === 'failed') failures++;
    if (fresh === 'created') {
      nudged++;
      // Parity with lead/deal nudges: the owner also gets the email once (send-once
      // gated on the notice insert above), on their own brand. The name holds when it last moved: one closed, opened again
      // and gone quiet within the same week is told again.
      try {
        const brand = await loadEmailBrand(r.site_id);
        await emailOperator(r.site_id, `A support request is waiting — ${subject}`,
          `<p>${esc(body)}</p><p class="cta"><a href="${base}/projects.html?support=${r.id}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Open the request →</a></p>`, 'support_aging', undefined, { owner: r.assigned_to, once: `support:${supportAgingPeriod(r.id, now)}:${Date.parse(r.updated_at)}` }).catch(() => false);   // sales item 214: to whoever has it
      } catch { /* the owner notice already carries it */ }
    }
  }
  return { nudged, ...(failures ? { failures } : {}) };
}

// ── PP-2 / CP-3.1: the annual renewal heads-up ───────────────────────────────
// Never surprise a customer with a yearly charge. For annual terms not set to
// cancel, a calm note goes out ~30 days and again ~7 days before the renewal
// date — the plan, the date, what they built this year, and a link to manage it.
// Same notices rail + send-once (period = renewal-date:window) + email.
export async function runRenewalReminders(limit = 50): Promise<{ reminded: number; failures?: number }> {
  const nowIso = new Date().toISOString();
  const within = new Date(Date.now() + 31 * 86400_000).toISOString();
  const trash = await theTrash();
  if (!trash) return { reminded: 0, failures: 1 };   // builder item 750; said, so this once-a-day job is tried again in 15 minutes
  // builder item 905: renewalReminderWindow goes by the term, which this read never asked for, so none was ever told.
  // Builder item 926: only a plan that will renew by itself. One canceled at once, or set in Stripe to end on a chosen day,
  // keeps its old end date and was told it renews; so was one paused, unpaid, on trial or waiting to close its account.
  const q = await svc(`presence_entitlements?product=eq.presence&status=eq.active&term=eq.annual&cancel_at_period_end=eq.false&canceled_at=is.null&grace_until=is.null&trial_ends_at=is.null&deletion_requested_at=is.null&current_period_end=gte.${encodeURIComponent(nowIso)}&current_period_end=lte.${encodeURIComponent(within)}${leaveOut('client_id', trash.clients)}&select=client_id,plan,term,cancel_at_period_end,current_period_end&order=current_period_end.asc&limit=${limit}`);
  if (listUnread(q)) return { reminded: 0, failures: 1 };   // sales item 457
  let reminded = 0, failures = 0;
  const toTell = studiosToTell();
  for (const e of (Array.isArray(q.json) ? q.json : []) as Array<{ client_id: string; plan: string; term: string; cancel_at_period_end: boolean; current_period_end: string }>) {
    const win = renewalReminderWindow(e, nowIso);
    if (!win || trash.clients.has(String(e.client_id))) continue;
    const siteQ = await svc(`presence_sites?client_id=eq.${encodeURIComponent(e.client_id)}&select=id&order=created_at.asc&limit=1`).catch(() => null);
    const siteId = siteQ?.json?.[0]?.id;
    if (!siteQ?.ok || (siteId && !(await toTell(String(siteId))))) { failures++; continue; }
    if (!siteId) continue;
    // builder item 929: the past year's updates, as the note says; every one ever published was counted
    const published = (await svcCount(`presence_publishes?site_id=eq.${siteId}&status=eq.live&created_at=gte.${encodeURIComponent(new Date(Date.now() - 365 * 86400_000).toISOString())}`)) ?? 0;
    const planName = planWords(e.plan) || 'your';   // item 426: "Your Website + tools plan renews", the words Sites uses
    const copy = renewalReminderCopy(planName, e.current_period_end, win, published, (await studioZones([siteId])).get(siteId));   // builder item 735
    const fresh = await raiseNoticeDetailed({ siteId, clientId: e.client_id, kind: 'renewal_reminder', period: renewalNoticePeriod(e.current_period_end, win), headline: copy.headline, body: copy.body });
    if (fresh === 'failed') failures++;
    if (fresh === 'created') {
      reminded++;
      await emailOperator(siteId, copy.subject, `<p>${copy.body}</p><p><a href="${PLAN_URL}">Review or manage your plan →</a></p>`, 'renewal_reminder', undefined, { once: `renewal:${e.client_id}:${renewalNoticePeriod(e.current_period_end, win)}` }).catch(() => false);
    }
  }
  return { reminded, ...(failures ? { failures } : {}) };
}

// ── AGREEMENT RENEWAL: nudge the OWNER before a signed agreement's term ends ──
// DISTINCT from the SaaS renewal_reminder (that watches presence_entitlements'
// annual plan). This watches the studio's OWN signed service agreements: a
// term-end date set on a signed contract (terms_snapshot.term_end, 0096) gets ONE
// calm owner nudge ~30 and again ~7 days out — never an auto-renew or auto-charge.
// Same notices rail + send-once (period = term_end:window) + owner email. Pre-0096
// nothing has a term_end, so the jsonb filter matches nothing → a clean no-op.
export async function runAgreementRenewalReminders(limit = 50): Promise<{ reminded: number; failures?: number }> {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const within = new Date(Date.now() + 31 * 86400_000).toISOString().slice(0, 10);
  const base = appBase();
  // ISO date strings compare correctly as text, so the jsonb ->> filter windows by date.
  // L03 #6: every agreement ending in the window, a page at a time (it read the first 50 only)
  const ending: Array<{ id: string; site_id: string; deal_id: string | null; title?: string; terms_snapshot?: { term_end?: string } }> = [];
  let failures = 0;
  for (let page = 0; page < 20; page++) {
    const q = await svc(`presence_contracts?status=eq.signed&deleted_at=is.null&terms_snapshot->>term_end=gte.${today}&terms_snapshot->>term_end=lte.${within}&select=id,site_id,deal_id,title,terms_snapshot&order=created_at.asc&limit=${limit}&offset=${page * limit}`);
    if (listUnread(q)) failures = 1;   // sales item 457
    if (!q.ok || !Array.isArray(q.json)) break;   // pre-0096 / older data → clean no-op
    ending.push(...q.json);
    if (q.json.length < limit) break;
  }
  let reminded = 0;
  const trash = await theTrash(), toTell = studiosToTell();
  if (!trash) return { reminded, failures: 1 };   // builder item 750; said, so this once-a-day job is tried again in 15 minutes
  for (const c of ending) {
    const termEnd = c.terms_snapshot?.term_end;
    const win = agreementRenewalWindow(termEnd, nowIso);
    if (!win || trash.sites.has(String(c.site_id))) continue;
    const studio = await toTell(String(c.site_id)), clientId = studio?.clientId;
    if (!studio) failures++;
    if (!clientId) continue;
    const copy = agreementRenewalCopy(c.title || '', String(termEnd), win);
    // L03 #4: one reminder per agreement (the key names it), not one per end date across every client
    const fresh = await raiseNoticeDetailed({ siteId: c.site_id, clientId, kind: 'agreement_renewal', period: agreementRenewalPeriod(String(termEnd), win, String(c.id)), headline: copy.headline, body: copy.body });
    if (fresh === 'failed') failures++;
    if (fresh === 'created') {
      reminded++;
      const link = c.deal_id ? `${base}/pipeline.html?deal=${c.deal_id}` : `${base}/pipeline.html`;
      await emailOperator(c.site_id, copy.subject, `<p>${copy.body}</p><p><a href="${link}">Open the deal →</a></p>`, 'agreement_renewal', undefined, { deal: c.deal_id, once: `renewal:${agreementRenewalPeriod(String(termEnd), win, String(c.id))}` }).catch(() => false);   // waited for (L03 #3's rule)
    }
  }
  return { reminded, ...(failures ? { failures } : {}) };
}
