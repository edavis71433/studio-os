// ── P2-E W2: Account deletion lifecycle (request → cooling-off → execute) ─────
// Makes the "we'll delete your account within N days" promise real. A request
// starts a cancelable cooling-off; a scheduled executor then, per tenant and
// idempotently, revokes access, cancels Stripe billing, takes the hosted site
// down, anonymizes PII, and RETAINS required financial/audit evidence. Staged +
// safe: it soft-takes-down rather than hard-cascading the site row itself.
// Builder item 205 (Nov 12 review, finding 97): it also clears each site of the
// business's customers' details and uploaded files (commerce/erase.ts), and a
// deletion is completed only when every step saved: a step that didn't stops the run
// with its name, and the request goes back to pending for the next run.
import { svc } from '../lib/db.ts';
import { sendEmail } from './account.ts';
import { cancelSubscription } from './stripe.ts';
import { deleteSite } from '../lib/netlify.ts';
// commerce/erase.ts loads when a deletion runs (round eight: its table lists grew, and every wake of the server paid for them)
import { domainStillPointsHere } from '../lib/hosting_guard.ts';   // builder item 534: never under a domain that points here
import { UUID_RE } from '../lib/uuid.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const nowIso = () => new Date().toISOString();
const enc = encodeURIComponent;
/** Cooling-off window (days). Env override; the customer-facing copy reads it. */
export function coolingOffDays(): number { const n = Number(Deno.env.get('ACCOUNT_DELETION_DAYS')); return Number.isFinite(n) && n >= 0 ? n : 30; }

/** Record (or refresh) a deletion request — idempotent per client. `created` is
 *  true only when a NEW open request was inserted, so the caller can send the
 *  confirmation email once rather than on every (idempotent) re-request.
 *
 *  `id` is the OPEN request's row id — the newly inserted one, or the existing
 *  one an idempotent re-click resolved to. It is the stable identity of THIS
 *  request, and routes/commerce.ts uses it as the deletion notice's dedupe
 *  `period` so a second request (after a cancel) raises a genuinely new notice
 *  instead of colliding with the first one's row forever. */
export async function requestDeletion(clientId: string, siteId: string, requestedBy: string): Promise<{ ok: boolean; scheduled_for: string; created: boolean; id: string | null }> {
  const scheduled = new Date(Date.now() + coolingOffDays() * 86400_000).toISOString();
  // reactivate a canceled one or create fresh; never duplicate an open request
  const open = rows(await svc(`presence_account_deletions?client_id=eq.${enc(clientId)}&status=in.(pending,executing)&select=id,scheduled_for&limit=1`))[0];
  if (open) return { ok: true, scheduled_for: open.scheduled_for, created: false, id: open.id ? String(open.id) : null };
  const ins = await svc('presence_account_deletions', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ client_id: clientId, site_id: siteId, requested_by: requestedBy, requested_at: nowIso(), scheduled_for: scheduled, status: 'pending' }) });
  await svc(`presence_entitlements?client_id=eq.${enc(clientId)}&product=eq.presence`, { method: 'PATCH', body: JSON.stringify({ deletion_requested_at: nowIso() }) }).catch(() => {}); // compat
  const row = rows(ins)[0];
  return { ok: !!row, scheduled_for: row?.scheduled_for || scheduled, created: !!row, id: row?.id ? String(row.id) : null };
}

/** Cancel a pending deletion during the cooling-off window. */
export async function cancelDeletion(clientId: string): Promise<boolean> {
  const up = await svc(`presence_account_deletions?client_id=eq.${enc(clientId)}&status=eq.pending&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'canceled' }) });
  await svc(`presence_entitlements?client_id=eq.${enc(clientId)}&product=eq.presence`, { method: 'PATCH', body: JSON.stringify({ deletion_requested_at: null }) }).catch(() => {});
  return !!rows(up)[0];
}

/** The idempotent per-tenant executor for ONE eligible deletion. Each step is safe
 *  to repeat; retains financial records (entitlement row, stripe_payments, invoices). */
async function executeOne(d: any): Promise<{ ok: boolean; error?: string; held?: boolean }> {
  const clientId = d.client_id;
  try {
    // 1) STOP BILLING FIRST (keep the Stripe customer + past invoices for tax/audit).
    //    Ordering matters: if we revoked access before a failing cancel, a retry
    //    loop would leave the customer locked out AND still billed. Cancelling
    //    first means a cancel failure just retries with access intact.
    const ent = rows(await svc(`presence_entitlements?client_id=eq.${enc(clientId)}&product=eq.presence&select=stripe_subscription_id&limit=1`))[0] || {};
    if (ent.stripe_subscription_id) { const c = await cancelSubscription(ent.stripe_subscription_id); if (!c.ok) return { ok: false, error: `stripe_cancel: ${c.error}` }; }
    // 2) revoke access (the entitlement STATUS gate denies everything but export/legal)
    const ent2 = await svc(`presence_entitlements?client_id=eq.${enc(clientId)}&product=eq.presence`, { method: 'PATCH', body: JSON.stringify({ status: 'deleted' }) });
    if (!ent2.ok) return { ok: false, error: 'entitlement: access not revoked' };
    // 3) take the hosted site(s) down + mark the workspace row(s) deleting, then (item 205)
    //    clear each of the business's customers' details and files. A read that fails is a
    //    failed step, never "no sites".
    const cq = await svc(`clients?id=eq.${enc(clientId)}&select=id`);
    if (!cq.ok) return { ok: false, error: 'sites: the account could not be read' };
    const sq = rows(cq).length ? await svc(`presence_sites?client_id=eq.${enc(clientId)}&select=id,netlify_site_id,status,custom_domain,domain_serving,domain_registered_name`) : null;
    if (sq && !sq.ok) return { ok: false, error: 'sites: the sites could not be read' };
    const sites = sq ? rows(sq) : [];
    const { eraseSiteData } = await import('./erase.ts');
    const heldSites: string[] = [];
    for (const s of sites) {
      // Builder item 534: never delete hosting under a domain that still points at it (a stranger
      // could take the name). The site goes to its "temporarily offline" page instead, keeps its
      // hosting and its domain, and its customers' details are cleared as below; the request stays
      // open and is looked at again tomorrow, when a domain that has moved lets the hosting go.
      // round eight, review L06 #4: asked of every hosted site, not only one with a main domain: an old forwarding domain may still point here
      if (s.netlify_site_id && (await domainStillPointsHere(s)).held) {
        heldSites.push(String(s.id));
        await offlineWhileHeld(String(s.id)).catch(() => null);
        const kept = await svc(`presence_sites?id=eq.${s.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'deleting' }) });
        if (!kept.ok) return { ok: false, error: `site ${s.id}: not marked deleting` };
        const erasedHeld = await eraseSiteData(String(s.id));
        if (!erasedHeld.ok) return { ok: false, error: `customer data on site ${s.id}: ${erasedHeld.step}` };
        continue;
      }
      // Takedown must SUCCEED before we erase the pointer — a failed delete with
      // the id nulled leaves the "deleted" customer's site live on Netlify
      // forever. Failure here fails the whole run → back to pending → retried.
      if (s.netlify_site_id) {
        // builder item 550: its name on the studio's domain goes first (record, then hold), or this run waits
        const { releaseHostingName } = await import('../lib/hosting_name.ts');
        if (!(await releaseHostingName(s).catch(() => false))) return { ok: false, error: `hosting_name: site ${s.id}` };
        const del = await deleteSite(s.netlify_site_id).catch(() => ({ ok: false }));
        if (!(del as { ok?: boolean }).ok) return { ok: false, error: `netlify_takedown: site ${s.id}` };
      }
      const marked = await svc(`presence_sites?id=eq.${s.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'deleting', netlify_site_id: null, custom_domain: null }) });
      if (!marked.ok) return { ok: false, error: `site ${s.id}: not marked deleting` };
      const erased = await eraseSiteData(String(s.id));
      if (!erased.ok) return { ok: false, error: `customer data on site ${s.id}: ${erased.step}` };
    }
    // builder item 863: what this account answered to its studio's project survey is filed under the account, on no site
    const said = await svc(`survey_responses?client_id=eq.${enc(clientId)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    if (!said.ok) return { ok: false, error: 'survey answers: not erased' };
    // 4) DELETE THE AUTH USER — without this the login (and its email/last-IP
    //    metadata) survived "deletion". Runs BEFORE anonymization: a failure here
    //    retries with the lookup email intact (after anonymizing, the user would
    //    be unfindable and orphaned forever). GoTrue admin API; 404 = already done.
    //    L02 #9: a failed read stops the run. The sign-ins: the contact's linked one and the email's.
    const cr = await svc(`clients?id=eq.${enc(clientId)}&select=email,contact_email,contact_id&limit=1`);
    if (!cr.ok) return { ok: false, error: 'account: could not be read' };
    const before = rows(cr)[0] || {};
    const SB = Deno.env.get('SUPABASE_URL') || '';
    const KEY = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const signIns = new Set<string>();
    if (UUID_RE.test(String(before.contact_id || ''))) {
      const c = await svc(`contacts?id=eq.${before.contact_id}&select=auth_user_id&limit=1`);
      if (!c.ok) return { ok: false, error: 'auth_lookup: the contact could not be read' };
      const linked = String(rows(c)[0]?.auth_user_id || '');
      if (UUID_RE.test(linked)) signIns.add(linked);
    }
    for (const em of [before.email].filter((e: string) => e && !String(e).toLowerCase().endsWith('@deleted.invalid'))) {
      try {
        const uq = await fetch(`${SB}/auth/v1/admin/users?page=1&per_page=100&filter=${enc(em)}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
        const body = uq.ok ? await uq.json().catch(() => null) : null;
        if (!uq.ok) await uq.body?.cancel().catch(() => {});
        if (!body || !Array.isArray(body.users)) return { ok: false, error: `auth_lookup: ${uq.status}` };
        for (const u of body.users) if (String(u?.email || '').toLowerCase() === String(em).toLowerCase() && UUID_RE.test(String(u?.id || ''))) signIns.add(String(u.id));
      } catch (e) { return { ok: false, error: `auth_lookup: ${String((e as Error)?.message || e)}` }; }
    }
    // only a sign-in that is this account's alone goes: staff, a studio's team and other accounts keep theirs
    const kept: string[] = [];
    for (const id of [...signIns]) {
      const [st, am, ct] = await Promise.all([
        svc(`memberships?user_id=eq.${id}&select=user_id&limit=1`),
        svc(`presence_agency_members?user_id=eq.${id}&status=eq.active&select=id&limit=1`),
        svc(`contacts?auth_user_id=eq.${id}&select=id&limit=20`),
      ].map((p) => p.catch(() => null)));
      if (![st, am, ct].every((r) => r && r.ok)) return { ok: false, error: 'auth_lookup: who else uses the sign-in could not be read' };
      const others = rows(ct!).map((c: any) => String(c.id)).filter((c: string) => UUID_RE.test(c) && c !== String(before.contact_id || ''));
      let elsewhere = false;
      if (others.length) {
        const cl = await svc(`clients?contact_id=in.(${others.join(',')})&id=neq.${enc(clientId)}&status=neq.deleted&select=id&limit=1`).catch(() => null);
        if (!cl || !cl.ok) return { ok: false, error: 'auth_lookup: other accounts could not be read' };
        elsewhere = rows(cl).length > 0;
      }
      if (rows(st!).length || rows(am!).length || elsewhere) { signIns.delete(id); kept.push(id); }
    }
    if (before.email && signIns.size) {
      const same = await svc(`clients?email=ilike.${enc(String(before.email).trim())}&id=neq.${enc(clientId)}&status=neq.deleted&select=email&limit=5`).catch(() => null);
      if (!same || !same.ok) return { ok: false, error: 'auth_lookup: other accounts could not be read' };
      if (rows(same).some((c: any) => String(c.email || '').trim().toLowerCase() === String(before.email).trim().toLowerCase())) { for (const id of signIns) kept.push(id); signIns.clear(); }
    }
    if (kept.length) console.log(`[deletion] client=${clientId}: ${kept.length} sign-in(s) kept, used elsewhere`);
    for (const id of signIns) {
      try {
        const del = await fetch(`${SB}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
        await del.body?.cancel().catch(() => {});
        if (!del.ok && del.status !== 404) return { ok: false, error: `auth_delete: ${del.status}` };
      } catch (e) { return { ok: false, error: `auth_delete: ${String((e as Error)?.message || e)}` }; }
      // builder item 797 (PR 717 review): the questions that person pressed in Ask for help go with them
      const asks = await svc(`presence_help_asks?asked_by=eq.${enc(id)}`, { method: 'DELETE' });
      if (!asks.ok && asks.status !== 404) return { ok: false, error: 'help questions: not erased' };
    }
    // 5) anonymize the CRM traces keyed by email. L02 #1: before the account's own row loses its email,
    //    so a run that stops here still finds the real address next time.
    for (const em of [before.email, before.contact_email].filter(Boolean).map((e: string) => e.trim().toLowerCase())) {
      if (em.endsWith('@deleted.invalid')) continue;
      // push subscriptions carry email/endpoint/user-agent — hard-delete (they're
      // device tokens, not business records); free-tool submissions by the same
      // person are anonymized too ("your personal details are anonymized").
      // Item 205: each must save, or the run stops here and the next one repeats it.
      const steps: Array<[string, string, RequestInit]> = [
        ['contacts', `contacts?email=eq.${enc(em)}`, { method: 'PATCH', body: JSON.stringify({ name: 'Deleted account', email: `deleted-${clientId}@deleted.invalid`, phone: null, owner_notes: '' }) }],
        ['signups', `presence_signups?email=eq.${enc(em)}`, { method: 'PATCH', body: JSON.stringify({ email: `deleted-${clientId}@deleted.invalid`, business_name: 'Deleted account' }) }],
        ['devices', `presence_push_subscriptions?email=eq.${enc(em)}`, { method: 'DELETE' }],
        ['help questions', `presence_help_asks?asked_by=eq.${enc(em)}`, { method: 'DELETE' }],   // builder item 797: kept by email when there was no id
        ['free-tool leads', `audit_leads?client_email=eq.${enc(em)}`, { method: 'PATCH', body: JSON.stringify({ client_email: `deleted-${clientId}@deleted.invalid`, business_name: 'Deleted account' }) }],
      ];
      for (const [name, path, init] of steps) {
        const r = await svc(path, init);
        if (!r.ok) return { ok: false, error: `${name}: not anonymised` };
      }
      // builder items 863 and 883: what a studio keeps under this address alone
      const { forgetAddress } = await import('../lib/survey_answers.ts');
      const left = await forgetAddress(em);
      if (left) return { ok: false, error: `${left}: not erased` };
    }
    // 6) anonymize the customer PII (retain the row so entitlement/payment FKs survive for tax/audit), last
    const anon = await svc(`clients?id=eq.${enc(clientId)}`, { method: 'PATCH', body: JSON.stringify({ name: 'Deleted account', email: `deleted-${clientId}@deleted.invalid`, contact_email: null, status: 'deleted' }) });
    if (!anon.ok) return { ok: false, error: 'account: not anonymised' };
    // builder item 534: everything else is done; the hosting of a site whose domain points here waits
    if (heldSites.length) return { ok: false, held: true, error: `hosting kept: the domain of ${heldSites.length === 1 ? 'one site' : `${heldSites.length} sites`} still points at it` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
}

/** Builder item 534: a site kept for its domain shows its "temporarily offline" page, not the
 *  business's website, while it waits. Best effort: one that is offline already, or has never
 *  been published, stays as it is. */
async function offlineWhileHeld(siteId: string): Promise<void> {
  const [{ SITE_COLS }, { takeSiteOffline }] = await Promise.all([import('../lib/site.ts'), import('../routes/publish.ts')]);
  const site = rows(await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`))[0];
  if (!site) return;
  await takeSiteOffline(site, { kind: 'system', userId: null, tenantId: null, role: 'operator', email: 'Studio OS', jwt: null, requestId: 'deletion' });
}

/** Scheduled sweep: execute eligible deletions (past their cooling-off). Bounded;
 *  claims each row atomically so two ticks can't double-run one. */
/** Round eight, review L02 #9: a run that stopped part-way (a timeout, a restart) left its request
 *  "executing" for good: the sweep reads only pending ones, and a new request found the stuck one
 *  and did nothing. A claim older than this goes back to pending and runs again (every step is
 *  safe to repeat). */
export const DELETION_CLAIM_MS = 60 * 60 * 1000;
/** Round eight, review 07 #5: the AI helper's drafts and the portal's questions were never cleared
 *  by anything. Past a year they go, on every site. */
export const KEEP_AI_AND_ASKS_MS = 365 * 86_400_000;
/** Builder item 797: the questions pressed in Ask for help (0618) are kept 90 days, long enough to
 *  see which found no answer and write it. */
export const KEEP_HELP_ASKS_MS = 90 * 86_400_000;

export async function runDeletionSweep(limit = 25): Promise<{ due: number; completed: number; failed: number; held?: number; retaken?: number; unread?: true }> {
  const now = nowIso();
  const stuck = await svc(`presence_account_deletions?status=eq.executing&updated_at=lt.${enc(new Date(Date.now() - DELETION_CLAIM_MS).toISOString())}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'pending', error: 'the last run stopped part-way, so it runs again', updated_at: now }) }).catch(() => null);
  const retaken = stuck && stuck.ok ? rows(stuck).length : 0;
  const yearAgo = enc(new Date(Date.now() - KEEP_AI_AND_ASKS_MS).toISOString());
  await svc(`presence_sales_ai?created_at=lt.${yearAgo}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
  await svc(`presence_portal_asks?created_at=lt.${yearAgo}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
  await svc(`presence_help_asks?created_at=lt.${enc(new Date(Date.now() - KEEP_HELP_ASKS_MS).toISOString())}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
  const dueQ = await svc(`presence_account_deletions?status=eq.pending&scheduled_for=lte.${enc(now)}&select=*&order=scheduled_for.asc&limit=${Math.max(1, Math.min(100, limit))}`);
  if (!dueQ.ok) return { due: 0, completed: 0, failed: 0, unread: true, ...(retaken ? { retaken } : {}) };   // a failed read is not "nothing due": the next run reads again
  const due = rows(dueQ);
  let completed = 0, failed = 0, held = 0;
  for (const d of due) {
    // atomic claim: only one worker moves pending → executing (stamped, so a run that dies is taken back)
    const claim = await svc(`presence_account_deletions?id=eq.${d.id}&status=eq.pending&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'executing', attempts: (d.attempts || 0) + 1, updated_at: nowIso() }) });
    if (!rows(claim)[0]) continue;
    const res = await executeOne(d);
    // item 205: completed only when that, too, saved; otherwise it goes back for the next run
    const done = res.ok ? await svc(`presence_account_deletions?id=eq.${d.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed', executed_at: nowIso(), error: '' }) }) : null;
    if (res.ok && done?.ok) {
      completed++;
      // OPERATIONAL, to the platform operator: an executed deletion is
      // irreversible, so this is the one notice that must never be lost to a
      // marketing opt-out (critical:true; a bounce/complaint still suppresses it).
      const ops = Deno.env.get('OPS_ALERT_EMAIL') || '';
      if (ops) await sendEmail(ops, `[Studio OS ops] Account deletion completed: ${d.client_id}`, `<p>Deletion executed for client ${d.client_id}: access, hosting, the sign-in, and the business's customers' details and files are gone. Financial records retained for tax/audit.</p>`, undefined, { critical: true }).catch(() => {});   // round eight (review L02 #19): waited for, so the run's end doesn't cut it off
    } else if (res.held) {
      // builder item 534: done but for hosting kept under a domain that points at it: not a failure,
      // and looked at again tomorrow rather than every run
      held++;
      await svc(`presence_account_deletions?id=eq.${d.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'pending', scheduled_for: new Date(Date.now() + 86_400_000).toISOString(), error: res.error || 'hosting kept' }) });
    } else {
      // failed → back to pending for retry, record the reason (operator-visible)
      const failure = res.ok ? 'completed, but the record didn’t save' : (res.error || 'unknown');
      await svc(`presence_account_deletions?id=eq.${d.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'pending', error: failure }) });
      console.error(`[deletion] execute failed client=${d.client_id}: ${res.error}`);
      failed++;
    }
  }
  return { due: due.length, completed, failed, ...(held ? { held } : {}), ...(retaken ? { retaken } : {}) };
}
