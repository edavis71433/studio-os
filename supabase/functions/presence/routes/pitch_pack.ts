// ── Pitch packs (Semrush review, sales item 113, Nov 2026) ───────────────────
// One link per prospect that makes the case for the studio: THEIR website's
// Site Review score and AI Visibility result, beside two nearby rivals. The
// same engines the free tools run — nothing here invents a number.
//
// Built ONE SCAN PER REQUEST: a full Site Review or AI check can take most of
// a minute, so POST /sales/prospects/:id/pack does the next missing piece and
// answers with honest progress; the page keeps calling until the pack is ready.
// Fresh reports are dear, so a tool_reports row under 30 days old is reused.
//
//   POST /sales/prospects/:id/pack — build the next piece (gate: edit)
//   GET  /sales/pack/:token        — the finished pack, PUBLIC by token alone
//   POST /sales/pack/:token/seen   — someone looked at it: a count and the time, nothing else (sales item 253)
//
// Rivals come from the saved prospects first (same town, has a website); with
// a PLACES_KEY they are topped up from a Places search. A piece that can't be
// built (no website, AI not configured, scan failed) is skipped WITH ITS REASON
// — the pack says what it knows, never pretends.
//
// Sales item 119: the reasons are the STUDIO's. The public read carries only what
// the prospect should see (scores, their names, whether they have a website); the
// notes on what couldn't be checked, and what to do about it, ride the studio's
// own reads (the build's progress and GET /sales/prospects, as `notes`).
import { json } from '../../_shared/http.ts';
import { insert, select } from '../../_shared/tools/db.ts';
import { logUsage, spendCapReached } from '../../_shared/tools/guard.ts';
import { TOOLS_BASE_URL } from '../../_shared/tools/config.ts';
import { assertPublicHttpUrl } from '../../_shared/tools/url_guard.ts';
import { runSiteReview, type ScanDeps } from '../../_shared/tools/site_review/scan.ts';
import { runAiVisibility, type AiScanDeps } from '../../_shared/tools/ai_visibility/scan.ts';
import { enabledEngines } from '../../_shared/tools/ai_visibility/engines.ts';
import { reportUrlFilter } from '../lib/search_visibility.ts';
import { svc } from '../lib/db.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { tableMissing } from './estimates.ts';
import { studioBrandOf } from './studio_brand.ts';
import { PAGE_WEIGHT_LIMIT_KB, TYPICAL_PAGE_KB } from '../lib/page_weight.ts';
import { townOf, addressParts } from '../lib/town.ts';
import { businessKey, onSharedHost } from '../lib/prospect_keys.ts';
import { packNotes, ownAddress } from '../lib/pitch_notes.ts';
import { parseUA } from '../lib/visits.ts';
import { raiseNotice } from '../lib/notice.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const clean = (s: unknown, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const needsUpdate = (cors: Record<string, string>) => json({ error: 'unavailable', message: 'Pitch packs need a one-time database update before they can be made.' }, 503, cors);
const PACKS_PER_DAY = 6;
const FRESH_DAYS = 30;

// Overridable for tests: the engines and the clock.
export const packDeps: { scan?: Partial<ScanDeps>; ai?: Partial<AiScanDeps>; now?: () => number } = {};
const now = () => (packDeps.now ? packDeps.now() : Date.now());

const host = (u: unknown) => businessKey(u);   // sales item 354: on a shared host the page is the business
const trade = (s: unknown) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export { townOf };   // item 119: one town reader (lib/town.ts) for the pack and the first-email draft

/** The small summary a pack keeps: the score and the three things to lead with. */
function packScore(row: any) {
  const scores = (row?.scores && typeof row.scores === 'object') ? row.scores : {};
  const overall = Number(scores.overall);
  if (!Number.isFinite(overall)) return null;
  const items = Array.isArray(row?.findings?.items) ? row.findings.items : [];
  return {
    overall: Math.round(overall),
    label: clean(scores.label, 40),
    top_issues: items.slice(0, 3).map((f: any) => clean(f.title, 120)).filter(Boolean),
    report_id: row.id ? String(row.id) : null,
    checked_at: String(row.created_at || ''),
    ...phoneSpeedOf(row.psi ?? row.raw_results?.psi),
  };
}

/** Builder list item 211: how long the homepage's main content took to show on a phone, in
 *  Google's own check (the Site Review's PageSpeed run, Largest Contentful Paint), and how
 *  Google rates it. Nothing when the check couldn't run. Pure. */
export function phoneSpeedOf(psi: any): { phone_lcp_ms?: number; phone_lcp_status?: 'good' | 'needs_work' | 'poor' } {
  const v = psi && psi.ok !== false && Array.isArray(psi.vitals) ? psi.vitals.find((x: any) => x?.key === 'lcp') : null;
  const ms = Number(v?.value);
  if (!v || !Number.isFinite(ms) || ms <= 0) return {};
  return { phone_lcp_ms: Math.round(ms), ...(['good', 'needs_work', 'poor'].includes(v.status) ? { phone_lcp_status: v.status } : {}) };
}
const fresh = (row: any) => !!row && (now() - Date.parse(String(row.created_at || 0))) < FRESH_DAYS * 86_400_000;

async function latestFresh(tool: 'site_review' | 'ai_visibility', domain: string) {
  const filter = reportUrlFilter(domain);
  if (!filter) return null;
  const got = await select(`tool_reports?tool=eq.${tool}&${filter}&select=id,input,scores,findings,created_at${tool === 'site_review' ? ',psi:raw_results->psi' : ''}&order=created_at.desc&limit=1`).catch(() => null);   // item 211: the phone speed
  const row = got && got[0];
  return fresh(row) ? row : null;
}

/** A full Site Review for one business, reusing a fresh report. null = couldn't. */
async function reviewFor(url: string, businessType: string, city: string, note: string): Promise<{ summary: any; why?: string }> {
  const domain = host(url);
  if (!domain) return { summary: null, why: 'no_site' };
  const kept = await latestFresh('site_review', domain);
  if (kept) { const s = packScore(kept); if (s) return { summary: s }; }
  if (await spendCapReached()) return { summary: null, why: 'resting' };
  const result = await runSiteReview({ url, businessType: clean(businessType, 60) || 'local business', city }, { guard: assertPublicHttpUrl, ...(packDeps.scan || {}) }).catch(() => null);
  if (!result) return { summary: null, why: 'failed' };
  if (!result.ok) return { summary: null, why: result.error };
  const row = await insert('tool_reports', { tool: 'site_review', input: result.input, raw_results: result.raw, findings: result.findings, scores: result.scores, unlocked: true, unlocked_at: new Date().toISOString() }).catch(() => null);
  if (!row) return { summary: null, why: 'failed' };
  await logUsage({ tool: 'site_review', kind: 'scan', report_id: String(row.id), cost_usd: result.costUsd, note }).catch(() => {});
  const s = packScore(row);
  return s ? { summary: s } : { summary: null, why: 'failed' };
}

/** Two rivals: saved prospects in the same town and the same trade, with websites of their own
 *  (best sites first — the contrast is the pitch), topped up from Places when a key is set, else
 *  fewer. Sales item 354: any saved prospect filled the gap, so a florist could be shown to a law
 *  firm in another city as a rival nearby. */
async function pickRivals(site: SiteRow, p: any, town: string): Promise<Array<{ name: string; website: string }>> {
  const mine = host(p.website);
  const kept = rows(await svc(`presence_prospects?site_id=eq.${site.id}&deleted_at=is.null&id=neq.${p.id}&website=not.is.null&select=business_name,website,address,search_query,industry,score&order=score.asc.nullslast&limit=200`).catch(() => null) || { json: [] });
  const townLc = town.toLowerCase();
  const sameTrade = (k: any) => (!!trade(p.industry) && trade(k.industry) === trade(p.industry)) || (!!trade(p.search_query) && trade(k.search_query) === trade(p.search_query));
  // sales item 385: the town itself. By its letters anywhere in the address, "Burbank Blvd, Van Nuys" was in Burbank
  const state = addressParts(p.address).state;
  const sameTown = (k: any) => { const s = addressParts(k.address).state; return townOf(k).toLowerCase() === townLc && (!state || !s || s === state); };
  const near = townLc ? kept.filter((k: any) => sameTown(k) && sameTrade(k)) : [];
  const out: Array<{ name: string; website: string }> = [];
  const seen = new Set<string>(mine ? [mine] : []);
  for (const k of near) {
    const h = host(k.website);
    if (!h || seen.has(h) || onSharedHost(k.website)) continue;
    seen.add(h);
    out.push({ name: clean(k.business_name, 120), website: clean(k.website, 300) });
    if (out.length === 2) return out;
  }
  const KEY = Deno.env.get('PLACES_KEY') || '';
  if (KEY && town) {
    try {
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': 'places.displayName,places.websiteUri' },
        body: JSON.stringify({ textQuery: `${clean(p.industry, 60) || 'businesses'} in ${town}`, maxResultCount: 10 }),
        signal: AbortSignal.timeout(15_000),
      });
      const d = await r.json().catch(() => ({}));
      for (const pl of (Array.isArray(d.places) ? d.places : [])) {
        const site_ = clean(pl?.websiteUri, 300), h = host(site_);
        const name = clean(pl?.displayName?.text, 120);
        if (!h || !name || seen.has(h) || onSharedHost(site_)) continue;
        seen.add(h);
        out.push({ name, website: site_ });
        if (out.length === 2) break;
      }
    } catch { /* rivals stay as found */ }
  }
  return out;
}

/** What the PROSPECT may read about each piece: scores and names, never a reason. `website`: theirs as the list has it
 *  now; one found since the pack was made is never told “No website found”. */
function publicPieces(pieces: any, website: unknown) {
  const p = pieces && typeof pieces === 'object' ? pieces : {};
  const you = p.you ? { name: clean(p.you.name, 200), domain: p.you.domain || null, summary: p.you.summary || null, no_site: p.you.why === 'no_site' && !ownAddress(p.you) && !(clean(website, 300) && !onSharedHost(website as string)) } : null;
  const rivals = (Array.isArray(p.rivals) ? p.rivals : []).map((r: any) => ({ name: clean(r?.name, 120), summary: r?.summary || null })).filter((r: any) => r.name);
  const ai = p.ai && p.ai.summary ? { summary: p.ai.summary } : null;
  return { you, rivals, ai };
}

async function loadProspect(siteId: string, id: string): Promise<any | null> {
  if (!UUID_RE.test(id)) return null;
  const r = await svc(`presence_prospects?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=id,business_name,phone,website,address,industry,site_health,score,search_query&limit=1`).catch(() => null);
  return r && (r as any).ok ? rows(r)[0] || null : null;
}
const token = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);

function progress(pack: any, prospect: any) {
  const pieces = pack.pieces || {};
  const total = 4;
  let done = 0;
  if (pieces.you) done++;
  if (Array.isArray(pieces.rivals)) done += pieces.rivals.filter((r: any) => r.summary || r.why).length ? (pieces.rivals.every((r: any) => r.summary || r.why) ? 2 : 1) : 0;
  if (pieces.ai !== undefined) done++;
  return {
    state: pack.status, done, total,
    share_url: pack.status === 'ready' ? `/pitch.html?t=${pack.token}` : null,
    business_name: prospect.business_name,
    notes: pack.status === 'ready' ? packNotes(pieces) : [],   // item 119: the studio's, never the public page's
  };
}

// ── build the next piece ──────────────────────────────────────────────────────
export async function handleProspectPack(req: Request, site: SiteRow, _principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  const p = await loadProspect(site.id, id);
  if (!p) return json({ error: 'not_found', message: 'That prospect isn’t on your list.' }, 404, cors);
  let body: any = {}; try { body = req.body ? await req.json() : {}; } catch { body = {}; }

  // one pack per prospect; making a NEW one is the rate-limited act
  let packR = await svc(`presence_pitch_packs?site_id=eq.${site.id}&prospect_id=eq.${p.id}&select=id,token,status,pieces,built_at,updated_at&limit=1`).catch(() => null);
  if (packR && !(packR as any).ok && tableMissing(packR as any)) return needsUpdate(cors);
  let pack = packR && (packR as any).ok ? rows(packR)[0] : null;
  if (pack && pack.status === 'ready' && body.rebuild) {
    if (!(await rateAllow(`pitch_pack:${site.id}`, PACKS_PER_DAY, 86_400, site.id))) return json({ error: 'too_many', message: 'That’s plenty of packs for today. Try again tomorrow.' }, 429, cors);
    const r = await svc(`presence_pitch_packs?id=eq.${pack.id}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ status: 'building', pieces: {}, built_at: null, updated_at: new Date().toISOString() }) }).catch(() => null);
    pack = r && (r as any).ok ? rows(r)[0] : null;
    if (!pack) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  }
  if (!pack) {
    if (!(await rateAllow(`pitch_pack:${site.id}`, PACKS_PER_DAY, 86_400, site.id))) return json({ error: 'too_many', message: 'That’s plenty of packs for today. Try again tomorrow.' }, 429, cors);
    const ins = await svc('presence_pitch_packs', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ site_id: site.id, prospect_id: p.id, token: token() }) }).catch(() => null);
    if (ins && !(ins as any).ok && tableMissing(ins as any)) return needsUpdate(cors);
    pack = ins && (ins as any).ok ? rows(ins)[0] : null;
    if (!pack) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  }
  if (pack.status === 'ready') return json({ data: progress(pack, p) }, 200, cors);
  // sales item 342 (L13 #10b): one build step at a time per pack. The step is claimed with a "started" stamp kept in
  // the pack's own pieces, written guarded on the pack as it was read, so only one caller wins it; while a step is
  // under three minutes old (a paid scan takes up to a minute) every other window answers how far it has got and
  // runs nothing (PR 704 review, S1: a window pressing Build seconds later used to win a claim of its own). The step's
  // save takes the stamp off; a stamp left by a worker that died goes stale and the next press carries on.
  const STEP_HOLD_MS = 180_000;
  const was = pack.pieces && typeof pack.pieces === 'object' ? pack.pieces : {};
  const stepAt = Date.parse(String((was as any).__step || '')) || 0;
  if (stepAt && now() - stepAt < STEP_HOLD_MS) return json({ data: { ...progress(pack, p), busy: true } }, 200, cors);
  const startedAt = new Date(now()).toISOString();
  const claim = await svc(`presence_pitch_packs?id=eq.${pack.id}&site_id=eq.${site.id}&updated_at=eq.${encodeURIComponent(String(pack.updated_at || ''))}&select=id`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ pieces: { ...was, __step: startedAt }, updated_at: startedAt }) }).catch(() => null);
  if (!claim || !(claim as any).ok || !rows(claim)[0]) return json({ data: { ...progress(pack, p), busy: true } }, 200, cors);

  const pieces: Record<string, any> = { ...was };
  delete pieces.__step;
  const town = townOf(p);

  // ONE expensive thing per request, in a fixed order
  if (!pieces.you) {
    if (!host(p.website) || onSharedHost(p.website)) {   // whatever the row's label was (review 2, 6); one our look couldn't open is tried here, and is "not checked" if it won't open
      pieces.you = { name: p.business_name, domain: host(p.website) || null, summary: null, why: 'no_site' };
    } else {
      const got = await reviewFor(String(p.website), String(p.industry || ''), town, 'pitch pack: the prospect');
      pieces.you = { name: p.business_name, domain: host(p.website), summary: got.summary, ...(got.why ? { why: got.why } : {}) };
    }
  } else if (!Array.isArray(pieces.rivals)) {
    const rivals = await pickRivals(site, p, town);
    pieces.rivals = rivals.map((r) => ({ name: r.name, domain: host(r.website), website: r.website, summary: null }));
  } else if (pieces.rivals.some((r: any) => !r.summary && !r.why)) {
    const r = pieces.rivals.find((x: any) => !x.summary && !x.why);
    const got = await reviewFor(String(r.website || ''), String(p.industry || ''), town, 'pitch pack: a rival');
    r.summary = got.summary;
    if (got.why) r.why = got.why;
    delete r.website;   // the public pack names rivals; it doesn't link them
  } else if (pieces.ai === undefined) {
    const kept = p.business_name && town ? await latestFresh('ai_visibility', host(p.website)) : null;
    if (kept) {
      pieces.ai = { summary: packScore(kept) };
    } else if (!town) {
      pieces.ai = { summary: null, why: 'no_town' };
    } else if (!((packDeps.ai?.engines ?? enabledEngines()).length)) {
      pieces.ai = { summary: null, why: 'ai_unavailable' };
    } else if (await spendCapReached()) {
      pieces.ai = { summary: null, why: 'resting' };
    } else {
      const result = await runAiVisibility(
        { businessName: String(p.business_name), city: town, businessType: '', searchPhrases: '', url: p.website ? String(p.website) : null, detail: '' },
        { guard: assertPublicHttpUrl, ...(packDeps.ai || {}) },
      ).catch(() => null);
      if (result && result.ok) {
        const row = await insert('tool_reports', { tool: 'ai_visibility', input: result.input, raw_results: result.raw, findings: result.findings, scores: result.scores, unlocked: true, unlocked_at: new Date().toISOString() }).catch(() => null);
        if (row) await logUsage({ tool: 'ai_visibility', kind: 'scan', report_id: String(row.id), cost_usd: result.costUsd, note: 'pitch pack' }).catch(() => {});
        pieces.ai = row ? { summary: packScore(row) } : { summary: null, why: 'engines_failed' };
      } else {
        const why = result && !result.ok ? String((result as any).error || 'engines_failed') : 'engines_failed';
        pieces.ai = { summary: null, why: why === 'not_configured' ? 'ai_unavailable' : why };
      }
    }
  }

  const ready = !!pieces.you && Array.isArray(pieces.rivals) && pieces.rivals.every((r: any) => r.summary || r.why) && pieces.ai !== undefined;
  const patch: Record<string, unknown> = { pieces, updated_at: new Date().toISOString() };
  if (ready) { patch.status = 'ready'; patch.built_at = new Date().toISOString(); }
  const upd = await svc(`presence_pitch_packs?id=eq.${pack.id}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify(patch) }).catch(() => null);
  const saved = upd && (upd as any).ok ? rows(upd)[0] : null;
  if (!saved) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  return json({ data: progress(saved, p) }, 200, cors);
}

// ── the finished pack, by token alone (pre-auth; pitch.html renders it) ───────
export async function handlePackPublic(tokenRaw: string, cors: Record<string, string>): Promise<Response> {
  const t = clean(tokenRaw, 64);
  if (!/^[0-9a-f]{24,64}$/.test(t)) return json({ error: 'not_found' }, 404, cors);
  const r = await svc(`presence_pitch_packs?token=eq.${t}&status=eq.ready&select=site_id,prospect_id,pieces,built_at&limit=1`).catch(() => null);
  if (r && !(r as any).ok && tableMissing(r as any)) return json({ error: 'not_found' }, 404, cors);
  // builder list item 200 (review file 06, finding 62): a read that failed is not a dead link, so
  // pitch.html says to try again rather than to ask for a fresh one
  if (!r || !(r as any).ok) return json({ error: 'unavailable', message: 'The report couldn’t load just now. Try again in a moment.' }, 503, cors);
  const pack = rows(r)[0];
  if (!pack) return json({ error: 'not_found' }, 404, cors);
  const p = rows(await svc(`presence_prospects?id=eq.${pack.prospect_id}&select=business_name,address,industry,site_health,search_query,website&limit=1`).catch(() => null) || { json: [] })[0];
  const brand = await studioBrandOf(pack.site_id).catch(() => null);
  // item 119: only what the prospect should read — no reasons, no notes, no rivals' addresses
  const pub = publicPieces(pack.pieces, p?.website);
  return json({ data: {
    business_name: clean(p?.business_name, 200) || String(pub.you?.name || ''),
    town: p ? townOf(p) : '',
    industry: clean(p?.industry, 80),
    you: pub.you,
    rivals: pub.rivals,
    ai: pub.ai,
    built_at: pack.built_at,
    brand: brand ? { name: brand.name, logo_url: brand.logo_url, accent: brand.accent } : null,
    report_base: TOOLS_BASE_URL,
    ours: { typical_kb: TYPICAL_PAGE_KB, limit_kb: PAGE_WEIGHT_LIMIT_KB },   // builder list item 211: what a page we build weighs (a test keeps it true)
  } }, 200, cors);
}

// ── sales item 253: someone looked at it ─────────────────────────────────────
// pitch.html calls this once the page has been in front of someone for a few seconds and they have scrolled or touched
// it, and never from a browser the studio uses: a mail scanner opens a link in an ordinary browser too. Kept: how many times, and when last. Nothing about the visitor is read into a row, and
// the answer is the same whether or not it counted. The first look tells the studio, as one Needs you row, which says someone opened it: who can't be known.
const SAME_LOOK_MS = 30 * 60_000;   // a reload, or the same person coming straight back
export async function handlePackSeen(req: Request, tokenRaw: string, cors: Record<string, string>): Promise<Response> {
  const done = () => json({ data: {} }, 200, cors);
  const t = clean(tokenRaw, 64), ua = req.headers.get('user-agent') || '';
  if (!/^[0-9a-f]{24,64}$/.test(t) || !ua || parseUA(ua).bot) return done();
  const pack = rows(await svc(`presence_pitch_packs?token=eq.${t}&status=eq.ready&select=id,site_id,prospect_id,views,last_viewed_at&limit=1`).catch(() => null) || { json: [] })[0];
  if (!pack || !Number.isInteger(pack.views)) return done();   // not a link, or before APPLY-0655
  if (now() - (Date.parse(String(pack.last_viewed_at || '')) || 0) < SAME_LOOK_MS) return done();
  const [p, s] = (await Promise.all([
    svc(`presence_prospects?id=eq.${pack.prospect_id}&site_id=eq.${pack.site_id}&deleted_at=is.null&select=id,business_name&limit=1`).catch(() => null),
    svc(`presence_sites?id=eq.${pack.site_id}&select=client_id&limit=1`).catch(() => null),
  ])).map((r) => rows(r || {})[0]);
  if (!p) return done();
  // guarded on the count as it was read: two at the same moment are one look
  const up = await svc(`presence_pitch_packs?id=eq.${pack.id}&views=eq.${pack.views}&select=id`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ views: pack.views + 1, last_viewed_at: new Date(now()).toISOString() }) }).catch(() => null);
  if (!up || !(up as any).ok || !rows(up)[0]) return done();
  // one row per prospect for good: raising it again when it is there, or was set aside, does nothing
  if (s?.client_id) await raiseNotice({ siteId: String(pack.site_id), clientId: String(s.client_id), kind: 'pack_looked', period: packLookedPeriod(String(p.id)), push: false,
    headline: `Someone opened ${possessive(clean(p.business_name, 120) || 'a prospect')} preview`, body: 'The pitch pack you made for them was open for a few seconds, and someone scrolled or touched it. If it wasn’t you, it’s a good time to call.' });
  return done();
}
const possessive = (n: string) => `${n}${/s$/i.test(n) ? '’' : '’s'}`;
/** The notice's own key: one per prospect (routes/workspace.ts reads the prospect back out of it). */
export const packLookedPeriod = (prospectId: string) => `pack:${prospectId}`;
