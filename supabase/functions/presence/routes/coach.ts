// ── Client-facing Growth Coach routes (M9.5E) ────────────────────────────────
//   POST /coach/run                        — refresh the opportunity list
//   GET  /coach/opportunities              — open (+ matured deferred) opportunities
//   POST /coach/opportunities/:id/decide   — {decision: accept|dismiss|defer, until?}
// The Coach observes, plans, and prepares. Nothing here writes content,
// publishes, schedules, or sends. "Accept" returns the prepared handoff and
// the room invokes the EXISTING Writer/Editor flow — proposal, approval,
// Draft Writer, all unchanged. Ignoring an opportunity is always free.
import { json } from '../../_shared/http.ts';
import { svc, svcCount, type SiteDb } from '../lib/db.ts';
import { draftChangesOnly } from '../lib/provenance.ts';
import { runGrowthCoach, decideOpportunity } from '../coach/engine.ts';
import { coachRead } from '../lib/health_coach.ts';
import { buildTimeline } from '../lib/customer_timeline.ts';
import { anthropicModel } from '../writer/model.ts';
import { waitsForDomain, type SiteRow } from '../lib/site.ts';
import { daysLeft } from '../agency/needs_dates.ts';
import { loadPlan } from '../commerce/enforce.ts';
import { raiseCapacityNoticeIfNeeded, checkAiCeiling, ceilingDenial } from '../commerce/metering.ts';
import { studioDay, studioZone } from '../lib/studio_clock.ts';

const OPP_SELECT = 'id,area,opportunity,why_it_matters,supporting_evidence,expected_benefit,estimated_effort,timing_starts,timing_ends,timing_phrase,suggested_next_step,manual_possible,approval_required,ai_can_draft,handoff,status,deferred_until,created_at';

export async function handleCoachRun(site: SiteRow, cors: Record<string, string>) {
  // Coach is observational — available on every plan (Monitor included). When the
  // AI tier is on, a run is a metered generative op (counts toward capacity).
  const aiOn = anthropicModel() !== null;
  if (aiOn) { const ceil = await checkAiCeiling(site.client_id); if (!ceil.allowed) { const d = ceilingDenial(cors); return json(d.body, d.status, d.cors); } }
  const summary = await runGrowthCoach(site, true);   // AI-1: explicit user request → model tier allowed + metered in-engine (real tokens)
  if (!summary.ok) return json({ error: 'coach_failed', message: 'The look-ahead didn’t come through — nothing was changed, because the coach never changes anything.' }, 502, cors);
  if (aiOn) {
    // token metering now happens inside runGrowthCoach via meterModel (real counts);
    // here we only raise the calm capacity notice if they've outgrown their plan.
    loadPlan(site.client_id).then((plan) => raiseCapacityNoticeIfNeeded(site, plan)).catch(() => {});
  }
  return json({ data: summary }, 200, cors);
}

export async function handleCoachList(db: SiteDb, site: SiteRow, cors: Record<string, string>) {
  const today = await studioDay(site.id);   // builder item 735: an idea put off until the 21st is back on the site's 21st, not at 4 PM the day before
  const r = await db(`presence_growth_opportunities?site_id=eq.${site.id}&or=(status.eq.open,and(status.eq.deferred,deferred_until.lte.${today}))&select=${OPP_SELECT}&order=timing_ends.asc.nullslast,created_at.desc&limit=12`);
  if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t open the opportunity list just now.' }, 502, cors);
  return json({ data: r.json ?? [] }, 200, cors);
}

// ── PT-6: the Business Health Coach — one plain-English read, never a score ──
// Composes signals the platform already stores into the coach's calm sentence +
// at most three suggestions. Reuses the notices/approvals/leads/domain state.
export async function handleCoachHealth(site: SiteRow, cors: Record<string, string>) {
  const nowIso = new Date().toISOString();
  // the three counts are counted by the database (item 144): fetching the ids to count
  // them came back in pages of 1,000 rows, so a busy site's count stopped at 1,000
  const [infra, writes, conns, leads, meta0] = await Promise.all([
    svcCount(`presence_infra_plans?site_id=eq.${site.id}&status=eq.proposed`),
    svcCount(`presence_connection_writes?site_id=eq.${site.id}&status=eq.proposed`),
    svc(`presence_connections?site_id=eq.${site.id}&select=status,health`),
    svcCount(`presence_form_submissions?site_id=eq.${site.id}&status=eq.new&spam=is.false`),
    svc(`presence_sites?id=eq.${site.id}&select=domain_expires_at,last_change_at&limit=1`),   // last_change_at: item 209 (0206)
  ]);
  const arr = (r: { json?: unknown }): any[] => (Array.isArray((r as { json?: unknown[] }).json) ? (r as { json: any[] }).json : []);
  const connAttn = arr(conns).filter((c) => ['error', 'expired', 'revoked'].includes(c.status) || ['attention', 'down'].includes(c.health)).length;
  // Item 209: the site's own latest change, which a publish doesn't count as. Before 0206
  // that read is refused: the newest change in the history, as before.
  let meta = meta0, lastChangeAt: string | null = arr(meta0)[0]?.last_change_at || null;
  if (!meta0.ok) {
    const [m, lastChange] = await Promise.all([
      svc(`presence_sites?id=eq.${site.id}&select=domain_expires_at&limit=1`),
      svc(`presence_change_events?site_id=eq.${site.id}&${draftChangesOnly()}&select=created_at&order=created_at.desc&limit=1`),
    ]);
    meta = m; lastChangeAt = arr(lastChange)[0]?.created_at || null;
  }
  const domExp = arr(meta)[0]?.domain_expires_at || null;
  const domainDays = domExp ? daysLeft(domExp, nowIso, await studioZone(site.id).catch(() => '')) : null;   // builder item 860: as Domains counts them
  const read = coachRead({
    live: site.status === 'live',
    lastPublishedAt: site.last_published_at || null,
    pendingApprovals: (infra ?? 0) + (writes ?? 0),
    connectedNeedingAttention: connAttn,
    searchIssues: 0,
    leadsWaiting: leads ?? 0,
    unpublishedChanges: !!lastChangeAt && (!site.last_published_at || lastChangeAt > site.last_published_at),
    domainExpiringDays: domainDays,
  }, nowIso);
  return json({ data: read }, 200, cors);
}

// ── PT-7: the Customer Timeline — the business journey, from existing events ──
export async function handleCoachJourney(site: SiteRow, cors: Record<string, string>) {
  const nowIso = new Date().toISOString();
  const [firstPub, firstLead, firstVisit, codes, ent, meta, lastLive] = await Promise.all([
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=created_at,completed_at&order=created_at.asc&limit=1`),
    svc(`presence_form_submissions?site_id=eq.${site.id}&spam=is.false&select=created_at&order=created_at.asc&limit=1`),
    svc(`presence_visits?site_id=eq.${site.id}&kind=eq.pageview&select=ts&order=ts.asc&limit=1`),
    // builder item 558: the codes are with the site's settings, where Search reads them. This asked the business details
    // for a "settings" column they never had, so the read failed every time and "Findable on search" never ticked
    svc(`presence_settings?site_id=eq.${site.id}&select=google_site_verification,bing_site_verification&limit=1`),
    site.client_id ? svc(`presence_entitlements?client_id=eq.${encodeURIComponent(site.client_id)}&product=eq.presence&select=status,created_at,current_period_end&limit=1`) : Promise.resolve({ json: [] }),
    svc(`presence_sites?id=eq.${site.id}&select=created_at&limit=1`),
    // builder item 827: the version live now, to see whether a code is on the live site
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id,created_at,completed_at&order=created_at.desc&limit=1`),
  ]);
  const arr = (r: { json?: unknown }): any[] => (Array.isArray((r as { json?: unknown[] }).json) ? (r as { json: any[] }).json : []);
  const code = arr(codes)[0] || {};
  const saved = !!(String(code.google_site_verification || '').trim() || String(code.bing_site_verification || '').trim());
  // builder item 827 (live check, Dec 21): "Findable on search" ticked as a code was typed, before any publish. It ticks
  // when the version live on the site carries a code (read only when one is typed, and there is a live version; only
  // the codes' part of it, as routes/sales.ts reads a proposal page's price)
  const live = arr(lastLive)[0];
  let onLive = false;
  if (saved && live?.snapshot_id) {
    const snap = arr(await svc(`presence_snapshots?id=eq.${live.snapshot_id}&site_id=eq.${site.id}&select=v:content->settings->verification&limit=1`).catch(() => ({ json: [] })))[0];
    const v = snap?.v && typeof snap.v === 'object' ? snap.v : {};
    onLive = !!(String(v.google || '').trim() || String(v.bing || '').trim());
  }
  const e = arr(ent)[0] || {};
  const journey = buildTimeline({
    createdAt: arr(meta)[0]?.created_at || nowIso,
    firstPublishedAt: arr(firstPub)[0]?.completed_at || arr(firstPub)[0]?.created_at || null,
    searchVerified: onLive, searchCodeSaved: saved, searchLiveAt: onLive ? (live.completed_at || live.created_at || null) : null,
    firstVisitorAt: arr(firstVisit)[0]?.ts || null,
    firstInquiryAt: arr(firstLead)[0]?.created_at || null,
    firstCustomerAt: e.status === 'active' ? (e.created_at || null) : null,
    renewsAt: e.current_period_end || null,
    waitsForDomain: waitsForDomain(site),   // builder item 309
  }, nowIso);
  return json({ data: journey }, 200, cors);
}

export async function handleCoachDecide(req: Request, site: SiteRow, oppId: string, cors: Record<string, string>) {
  let body: { decision?: string; until?: string } = {};
  try { body = await req.json(); } catch { /* below */ }
  const decision = ['accept', 'dismiss', 'defer'].includes(body?.decision || '') ? body!.decision as 'accept' | 'dismiss' | 'defer' : null;
  if (!decision) return json({ error: 'bad_request', message: 'Decide with accept, dismiss, or defer.' }, 400, cors);
  const r = await decideOpportunity(site.id, oppId, decision, body?.until);
  if (!r.ok) return json({ error: 'not_found', message: 'That opportunity isn’t open anymore.' }, 404, cors);
  return json({ data: { ok: true, handoff: r.handoff ?? null } }, 200, cors);
}
