// ── What each client uses (builder list item 210, Nov 2026) ─────────────────────────
// Review file 03, findings 1, 6 and 11: every publish and every restore of a client's site
// is its own deploy at Netlify, about 10 cents each (15 credits), and nobody was watching
// it. The studio now sees, per client, the publishes that went up this month and what they
// cost, the ones skipped because nothing had changed (item 208), the storage their files
// take, and their visits.
//
// Builder list item 269 (full review of Nov 22, 2026): the plan gauge used to be two typed-in
// numbers ("330 publishes a month") counting client publishes only, so it read 0% with the
// plan half spent by the app's own updates. Now `host` is the host's own answer about the
// team's plan (lib/netlify.ts readHostPlan): the credits a period includes, when it renews,
// whether publishes are paused, and the credits used only when the host's figure can be
// believed. When it can't, the page says "not known".
//
// Builder list item 448 (full review of Nov 29, 2026): the host's 0 is never believed now. The
// credits used are counted from the host's own deploy lists since the billing period began, the
// app's own releases included (lib/host_credits.ts readHostCredits), and the page says "about N
// credits, counted from the publishes", with a link to the host's billing page.
//
//   GET /agency/usage?month=YYYY-MM   (this month by default, UTC)
//     { data: { [site_id]: SiteUsage }, totals, days, month, month_label, visits_month,
//       visits_label, prior_label, plan: { cost_cents, host }, partial }
//
// A number that can't be known says why (`*_why`), never a zero. Reading needs `read`.
import { json } from '../../_shared/http.ts';
import { svc, readAll } from '../lib/db.ts';
import { can, agencySiteIds } from './auth.ts';
import type { AgencyMember } from './auth.ts';
import { monthsCompared } from './site_numbers.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { mediaQuota } from '../lib/media_guard.ts';
import { readHostCredits, withHostCount, CREDITS_PER_PUBLISH, type HostCredits } from '../lib/host_credits.ts';
import { publishedOnce } from '../lib/site_live.ts';
import { studioList, roomOf, roomNearWords, ROOM_LIMIT_MIN, ROOM_LIMIT_MAX } from '../lib/site_room.ts';   // builder item 551
import { utcToWall, wallToUtc } from '../lib/zoned_time.ts';   // builder item 647
import { STUDIO_DEFAULT_TZ } from '../lib/studio_clock.ts';
import { estimateTextCostUsd, IMAGE_PRICE_PER_IMAGE } from '../commerce/pricing.ts';   // builder item 874: the monthly limit's own price list
import { SMALL_MODEL } from '../../_shared/ai_model.ts';

/** About what one deploy costs at Netlify, in cents (15 credits; $10 buys 1,500). */
export const PUBLISH_COST_CENTS = 10;
/** The credits one production deploy costs at Netlify (its pricing page, Nov 2026). */
export const PUBLISH_CREDITS = CREDITS_PER_PUBLISH;
/** Builder item 448: how long the page waits for a count of the host's publishes not made yet. */
export const USAGE_COUNT_WAIT_MS = 3000;
/** This many deploys of one site inside an hour is worth a word to the studio. */
export const BURST_AT = 5;

export interface PublishRow { site_id: string; kind: string; status: string; netlify_deploy_id: string | null; unchanged?: boolean | null; created_at: string }
export interface SiteUsage {
  publishes: number | null; restores: number; skipped: number; cost_cents: number; publishes_why: 'hosted_elsewhere' | 'not_live' | null;
  burst: { count: number; day: string } | null;
  storage: { bytes: number; files: number } | null;
  visits: { value: number; prior: number } | null; visits_why: 'hosted_elsewhere' | 'not_live' | 'not_ready' | 'unavailable' | null;
  asks?: AskUse;   // builder item 235: the questions asked in the client's portal this month, and what the AI answers cost
  cost?: ClientCost;   // builder item 373: what the client cost this month, beside their retainer
}
export interface AskUse { count: number; cost_cents: number }

/** Builder item 647: the day a moment falls on, on the clock in `tz` ("2026-12-06"). Pure. */
export function dayIn(at: string | number, tz: string): string {
  const ms = typeof at === 'number' ? at : Date.parse(at);
  return Number.isFinite(ms) ? new Date(utcToWall(ms, tz)).toISOString().slice(0, 10) : '';
}

/** The month asked for (YYYY-MM, else this one) and the moments it starts and ends, on the
 *  clock in `tz`. Builder item 647: the route asks it on the studio's own clock, so a publish at
 *  4:18 PM Pacific on Dec 6 is Dec 6's, not the 7th's, and December starts at its midnight. Pure. */
export function usageMonth(asked: string | null | undefined, nowIso: string, tz = 'UTC'): { month: string; startIso: string; endIso: string; label: string } {
  const now = new Date(utcToWall(Date.parse(nowIso), tz));   // the wall clock there, read with the UTC getters
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(asked || ''));
  const y = m ? Number(m[1]) : now.getUTCFullYear(), mo = m ? Number(m[2]) - 1 : now.getUTCMonth();
  const start = new Date(wallToUtc(Date.UTC(y, mo, 1), tz)), end = new Date(wallToUtc(Date.UTC(y, mo + 1, 1), tz));
  return { month: `${y}-${String(mo + 1).padStart(2, '0')}`, startIso: start.toISOString(), endIso: end.toISOString(), label: new Date(Date.UTC(y, mo, 1)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }) };
}

/** The most deploys of one site inside any hour, and the day it began, when that's at
 *  least BURST_AT. Pure. */
export function burstOf(times: string[], tz = 'UTC'): { count: number; day: string } | null {
  const t = times.map((x) => Date.parse(x)).filter(Number.isFinite).sort((a, b) => a - b);
  let best = 0, at = 0;
  for (let i = 0, j = 0; j < t.length; j++) {
    while (t[j] - t[i] >= 3_600_000) i++;
    if (j - i + 1 > best) { best = j - i + 1; at = t[i]; }
  }
  return best >= BURST_AT ? { count: best, day: dayIn(at, tz) } : null;
}

/** Each site's usage, the month's totals and the publishes on each day, from the batched
 *  reads. A deploy that reached the host is a paid one, a restore too, whatever came of it;
 *  a publish that sent nothing (item 208) is counted as skipped. Pure. */
export function foldUsage(i: {
  sites: Array<{ id: string; edition: string | null; status: string | null; last_published_at: string | null }>;
  publishes: PublishRow[] | null; storage: Map<string, { bytes: number; files: number }>;
  visits: Array<{ site_id: string; month: string; visitors: number }> | null; visitsReady: boolean; visitsMonth: string; priorMonth: string;
  startIso: string; endIso: string;
  /** builder item 647: the clock its days are counted on (UTC when not given) */
  tz?: string;
}): { data: Record<string, SiteUsage>; totals: { publishes: number; restores: number; skipped: number; cost_cents: number; bytes: number; files: number; visits: number }; days: Array<{ day: string; publishes: number }> } {
  const data: Record<string, SiteUsage> = {};
  const tz = i.tz || 'UTC';
  const totals = { publishes: 0, restores: 0, skipped: 0, cost_cents: 0, bytes: 0, files: 0, visits: 0 };
  const perDay = new Map<string, number>();
  const bySite = new Map<string, PublishRow[]>();
  for (const p of i.publishes || []) bySite.set(p.site_id, [...(bySite.get(p.site_id) || []), p]);
  const visitsOf = (siteId: string, month: string) => (i.visits || []).filter((v) => v.site_id === siteId && v.month === month).reduce((n, v) => n + (Number(v.visitors) || 0), 0);
  for (const s of i.sites) {
    const elsewhere = s.edition === 'monitor';
    const live = publishedOnce(s);   // item 261: the one rule
    const rows = bySite.get(s.id) || [];
    const paid = rows.filter((p) => p.netlify_deploy_id && p.unchanged !== true);
    const skipped = rows.filter((p) => p.unchanged === true).length;
    const restores = paid.filter((p) => p.kind === 'restore').length;
    for (const p of paid) { const d = dayIn(p.created_at, tz); perDay.set(d, (perDay.get(d) || 0) + 1); }
    const storage = i.storage.get(s.id) || null;
    const visits = !elsewhere && live && i.visits ? { value: visitsOf(s.id, i.visitsMonth), prior: visitsOf(s.id, i.priorMonth) } : null;
    data[s.id] = {
      publishes: i.publishes ? paid.length : null, restores, skipped, cost_cents: paid.length * PUBLISH_COST_CENTS,
      publishes_why: elsewhere ? 'hosted_elsewhere' : (!live && !paid.length ? 'not_live' : null),
      burst: burstOf(paid.map((p) => p.created_at), tz),
      storage,
      visits, visits_why: elsewhere ? 'hosted_elsewhere' : !live ? 'not_live' : !i.visitsReady ? 'not_ready' : !i.visits ? 'unavailable' : null,
    };
    totals.publishes += paid.length; totals.restores += restores; totals.skipped += skipped; totals.cost_cents += paid.length * PUBLISH_COST_CENTS;
    if (storage) { totals.bytes += storage.bytes; totals.files += storage.files; }
    if (visits) totals.visits += visits.value;
  }
  // each day of the month on that clock, the 1st to its last
  const days: Array<{ day: string; publishes: number }> = [];
  const first = dayIn(i.startIso, tz), last = dayIn(Date.parse(i.endIso) - 1, tz);
  for (let t = Date.parse(first + 'T00:00:00Z'); first && last; t += 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    days.push({ day: d, publishes: perDay.get(d) || 0 });
    if (d >= last) break;
  }
  return { data, totals, days };
}

// ── Builder item 373: what each client costs, beside what they pay ──
// Usage stopped at publishes and storage: AI, map scans and emails were known elsewhere, and
// nothing set the cost beside the client's retainer. Each row now carries `cost` for the month:
//   publishes  the deploys above, about 10 cents each
//   ai         the words and the pictures the client's AI made (presence_ai_usage), their monthly
//              AI check (presence_ai_checks) and the questions in their portal (item 235). Builder
//              item 874: the pictures were kept and never read. Both are priced from the monthly
//              limit's list (commerce/pricing.ts), the words as the small model every in-app call
//              runs on; they were priced as the sales AI's, twenty times dearer.
//   scans      Google's charge for each map grid scan (presence_rank_grid_scans)
//   emails     emails sent for the website (presence_email_site_months, migration 0437)
//   retainer   the studio's active recurring invoice for the client, as a month
// A part that can't be read is null and says why (`*_why`), never a zero, and the total is of the rest.
/** What one email costs on the email plan in use (Nov 2026: $20 a month for 50,000), in cents. */
export const EMAIL_CENTS_EACH = 0.04;
const EVERY_MONTHS: Record<string, number> = { month: 1, quarter: 3, year: 12 };
export interface ClientCost {
  publishes_cents: number;
  /** all of it, the pictures in it too; null when any read behind it failed */
  ai: { cents: number; pictures: { count: number; cents: number } } | null; ai_why: 'unavailable' | null;
  scans: { count: number; cents: number } | null;
  emails: { count: number; cents: number } | null; emails_why: 'not_ready' | 'unavailable' | null;
  total_cents: number;
  retainer: { monthly_cents: number; currency: string } | null; retainer_why: 'unavailable' | null;
}
const cents3 = (n: number) => Math.round(n * 1000) / 1000;
/** Each site's cost for the month and its client's retainer, from the batched reads. Pure. */
export function foldCosts(i: {
  sites: Array<{ id: string; client_id?: string | null }>;
  usage: Record<string, SiteUsage>;
  ai: Array<{ client_id?: unknown; input_tokens?: unknown; output_tokens?: unknown; images?: unknown }> | null;
  /** false when the portal's questions couldn't be read, so a client's `asks` is missing, not none */
  asksRead?: boolean;
  checks: Array<{ site_id?: unknown; cost_usd?: unknown }> | null;
  scans: Array<{ site_id?: unknown; cost_usd?: unknown }> | null;
  emails: Array<{ site_id?: unknown; sent?: unknown }> | null; emailsReady: boolean;
  deals: Array<{ id?: unknown; converted_site_id?: unknown }> | null;
  recurring: Array<{ deal_id?: unknown; amount_cents?: unknown; every?: unknown; currency?: unknown }> | null;
}): Map<string, ClientCost> {
  const low = (v: unknown) => String(v || '').toLowerCase();
  const num = (v: unknown) => Math.max(0, Number(v) || 0);
  const aiBy = new Map<string, { words: number; pictures: number }>();
  for (const r of i.ai || []) {
    const x = aiBy.get(low(r.client_id)) || { words: 0, pictures: 0 };
    x.words += estimateTextCostUsd(SMALL_MODEL, num(r.input_tokens), num(r.output_tokens)) * 100;
    x.pictures += Math.floor(num(r.images));
    aiBy.set(low(r.client_id), x);
  }
  // every read behind the AI figure, or no figure: the month's row failing alone read as a month with no AI
  const aiRead = !!i.ai && !!i.checks && i.asksRead !== false, retainersRead = !!i.deals && !!i.recurring;
  const sumBy = (list: Array<{ site_id?: unknown; cost_usd?: unknown }> | null) => {
    const m = new Map<string, { count: number; cents: number }>();
    for (const r of list || []) { const k = low(r.site_id), x = m.get(k) || { count: 0, cents: 0 }; x.count++; x.cents += Math.max(0, Number(r.cost_usd) || 0) * 100; m.set(k, x); }
    return m;
  };
  const checksBy = sumBy(i.checks), scansBy = sumBy(i.scans);
  const mailBy = new Map<string, number>();
  for (const r of i.emails || []) mailBy.set(low(r.site_id), (mailBy.get(low(r.site_id)) || 0) + Math.max(0, Math.floor(Number(r.sent) || 0)));
  const dealSite = new Map<string, string>();
  for (const d of i.deals || []) if (d.id && d.converted_site_id) dealSite.set(low(d.id), low(d.converted_site_id));
  const retain = new Map<string, { monthly_cents: number; currency: string }>();
  for (const r of i.recurring || []) {
    const site = dealSite.get(low(r.deal_id)); const months = EVERY_MONTHS[String(r.every || 'month')] || 1;
    const amount = Math.max(0, Number(r.amount_cents) || 0);
    if (!site || !amount) continue;
    const x = retain.get(site) || { monthly_cents: 0, currency: String(r.currency || 'usd').toLowerCase() };
    x.monthly_cents = Math.round(x.monthly_cents + amount / months);
    retain.set(site, x);
  }
  const out = new Map<string, ClientCost>();
  for (const s of i.sites) {
    const id = low(s.id), u = i.usage[s.id];
    if (!u) continue;
    const askCents = u.asks ? u.asks.cost_cents : 0;
    const made = (s.client_id && aiBy.get(low(s.client_id))) || { words: 0, pictures: 0 };
    const pictures = { count: made.pictures, cents: cents3(made.pictures * IMAGE_PRICE_PER_IMAGE * 100) };
    const ai = aiRead ? { cents: cents3(made.words + (checksBy.get(id)?.cents || 0) + askCents + pictures.cents), pictures } : null;
    const sc = scansBy.get(id);
    const scans = i.scans ? { count: sc ? sc.count : 0, cents: cents3(sc ? sc.cents : 0) } : null;
    const sent = mailBy.get(id) || 0;
    const emails = i.emails && i.emailsReady ? { count: sent, cents: cents3(sent * EMAIL_CENTS_EACH) } : null;
    const publishes_cents = u.publishes === null ? 0 : u.cost_cents;
    out.set(s.id, {
      publishes_cents, ai, ai_why: ai ? null : 'unavailable', scans, emails, emails_why: emails ? null : i.emailsReady ? 'unavailable' : 'not_ready',
      total_cents: cents3(publishes_cents + (ai ? ai.cents : 0) + (scans ? scans.cents : 0) + (emails ? emails.cents : 0)),
      retainer: retainersRead ? retain.get(id) || null : null, retainer_why: retainersRead ? null : 'unavailable',
    });
  }
  return out;
}

/** Builder item 235: each client's questions in their portal this month and what the AI answers
 *  cost, and the studio's total; null when they couldn't be read (before 0378). Pure. */
export function foldAsks(list: Array<{ client_site_id?: unknown; cost_cents?: unknown }> | null): { by: Map<string, AskUse>; totals: AskUse } | null {
  if (!list) return null;
  const by = new Map<string, AskUse>();
  const totals: AskUse = { count: 0, cost_cents: 0 };
  for (const r of list) {
    const id = String(r?.client_site_id || '').toLowerCase();
    if (!id) continue;
    const c = Math.max(0, Number(r.cost_cents) || 0);
    const u = by.get(id) || { count: 0, cost_cents: 0 };
    u.count++; u.cost_cents = Math.round((u.cost_cents + c) * 1000) / 1000;
    by.set(id, u);
    totals.count++; totals.cost_cents = Math.round((totals.cost_cents + c) * 1000) / 1000;
  }
  return { by, totals };
}

const rowsOf = <T,>(q: unknown): T[] | null => (q && (q as { ok?: boolean }).ok && Array.isArray((q as { json?: unknown }).json)) ? (q as { json: T[] }).json : null;

/** GET /agency/usage, or null when the route is someone else's. */
export async function handleUsage(req: Request, route: string, method: string, member: AgencyMember, cors: Record<string, string>, nowIso = new Date().toISOString(), staff = false, zoneOf?: () => Promise<string>): Promise<Response | null> {
  if (route !== '/agency/usage' || method !== 'GET') return null;
  if (!can(member.role, 'read')) return json({ error: 'forbidden', message: 'Your role can’t see this.' }, 403, cors);
  // builder item 647: the month and its days on the studio's own clock, as its money is (lib/studio_clock.ts):
  // its own site's zone, Pacific when it has none. A caller that names no clock keeps UTC.
  const tz = zoneOf ? ((await zoneOf().catch(() => '')) || STUDIO_DEFAULT_TZ) : 'UTC';
  const um = usageMonth(new URL(req.url).searchParams.get('month'), nowIso, tz);
  const vm = monthsCompared(nowIso);   // visits: the last whole month against the one before, as Sites shows them
  // item 269: the host's plan, as the host tells it; item 448: with the credits used counted from
  // the host's own deploy lists since the billing period began (a 0 from the host is never
  // believed). It goes out first and is waited for beside the database's reads.
  const hostP: Promise<HostCredits> = readHostCredits(nowIso, { waitMs: USAGE_COUNT_WAIT_MS }).catch(() => withHostCount({ ok: false, team: null, plan: null, credits_included: null, credits_used: null, period_start: null, next_period_start: null, exceeded: false, read_at: nowIso, why: 'unreadable' }, null));
  // builder item 551: the studio's sites against its plan (the Trash doesn't count), its last change,
  // and whether the one reading may change it: the platform's owner, on this page
  const roomP = Promise.all([studioList(member.agency_id), svc(`presence_agencies?id=eq.${member.agency_id}&select=client_limit_set&limit=1`).catch(() => null)])
    .then(([list, setQ]) => {
      const room = list ? roomOf(list.map((l) => l.status), member.client_limit) : null;
      const set = setQ && setQ.ok && Array.isArray(setQ.json) ? ((setQ.json[0] as { client_limit_set?: unknown } | undefined)?.client_limit_set ?? null) : null;   // before 0356: none
      return { room: room ? { ...room, archived: (list || []).filter((l) => l.status === 'archived').length, near_words: roomNearWords(room) } : null, room_limit: { can_change: staff, min: ROOM_LIMIT_MIN, max: ROOM_LIMIT_MAX, set } };
    }).catch(() => ({ room: null, room_limit: { can_change: staff, min: ROOM_LIMIT_MIN, max: ROOM_LIMIT_MAX, set: null } }));
  const ids = (await agencySiteIds(member.agency_id)).filter((x) => UUID_RE.test(String(x)));
  const roomHead = await roomP;
  // the host's own id for the team is for the count, not for the page
  const headOf = (host: HostCredits) => ({ month: um.month, month_label: um.label, visits_month: vm.month, visits_label: vm.label, prior_label: vm.priorLabel, plan: { cost_cents: PUBLISH_COST_CENTS, credits: PUBLISH_CREDITS, host: { ...host, account_id: undefined } }, storage_limit: mediaQuota().maxBytes, ...roomHead });
  if (!ids.length) return json({ data: {}, totals: null, days: [], ...headOf(await hostP), partial: false }, 200, cors);
  const IN = `in.(${ids.join(',')})`;
  const soft = () => ({ ok: false, status: 0, json: null as unknown, text: '' });
  const pubPath = (cols: string) => `presence_publishes?site_id=${IN}&created_at=gte.${encodeURIComponent(um.startIso)}&created_at=lt.${encodeURIComponent(um.endIso)}&select=${cols}`;
  // builder item 679 (review 22 #6, F82): every page in an order that never ties (created_at, then id), and
  // a failed page is no list at all
  const pubsOf = (cols: string) => readAll(pubPath(cols), { order: 'created_at.asc', what: 'publishes', max: 50_000 }).then((x) => ({ rows: x.rows, truncated: x.cut })).catch(() => null);
  const monthRows = (path: string, order: string, what: string) => readAll(path, { order, what }).then((x) => ({ ok: true, status: 200, json: x.rows as unknown, text: '', cut: x.cut })).catch(() => ({ ...soft(), cut: false }));
  const [siteQ, pubs0, visQ, storage, host, asksQ] = await Promise.all([
    svc(`presence_sites?id=${IN}&select=id,client_id,edition,status,last_published_at&limit=1000`).catch(soft),
    pubsOf('site_id,kind,status,netlify_deploy_id,unchanged,created_at'),
    svc('rpc/presence_month_visitors', { method: 'POST', body: JSON.stringify({ p_site_ids: ids, p_since: vm.sinceIso }) }).catch(soft),
    storageOf(ids),
    hostP,
    // builder item 235: the questions the studio's clients asked in their portal this month (0378)
    monthRows(`presence_portal_asks?client_site_id=${IN}&created_at=gte.${encodeURIComponent(um.startIso)}&created_at=lt.${encodeURIComponent(um.endIso)}&select=client_site_id,cost_cents`, 'created_at.asc', 'portal questions'),   // builder item 679: asked for 5,000, got 1,000
  ]);
  const head = headOf(host);
  const sites = rowsOf<{ id: string; client_id: string | null; edition: string | null; status: string | null; last_published_at: string | null }>(siteQ);
  if (!sites) return json({ data: {}, totals: null, days: [], ...head, partial: true }, 200, cors);
  // before migration 0205 there is no `unchanged`: every deploy is a paid one, as it was
  const pubs = pubs0 ?? await pubsOf('site_id,kind,status,netlify_deploy_id,created_at');
  const visitsReady = !((visQ as { status?: number }).status === 404 || /PGRST202|42883/.test(String((visQ as { text?: string }).text || '')));
  const out = foldUsage({ tz, sites, publishes: pubs ? pubs.rows as PublishRow[] : null, storage, visits: rowsOf<{ site_id: string; month: string; visitors: number }>(visQ), visitsReady, visitsMonth: vm.month, priorMonth: vm.prior, startIso: um.startIso, endIso: um.endIso });
  const partial = !pubs || !!pubs?.truncated || storage.size < sites.length || (visitsReady && !(visQ as { ok?: boolean }).ok);
  // builder item 235: each client's questions and what the AI answers cost, and the month's total (null before 0378)
  const asks = foldAsks(rowsOf<{ client_site_id: string; cost_cents: number }>(asksQ));
  if (asks) for (const id of Object.keys(out.data)) out.data[id].asks = asks.by.get(id.toLowerCase()) || { count: 0, cost_cents: 0 };
  // builder item 373: each client's AI, map scans and emails this month, and their retainer
  const clientIds = [...new Set(sites.map((s) => String(s.client_id || '')).filter((x) => UUID_RE.test(x)))];
  const none = () => Promise.resolve({ ok: true, json: [] as unknown[] });
  const [aiQ, checkQ, scanQ, mailQ, dealQ] = await Promise.all([
    clientIds.length ? svc(`presence_ai_usage?client_id=in.(${clientIds.join(',')})&period=eq.${um.month}&select=client_id,input_tokens,output_tokens,images&limit=1000`).catch(soft) : none(),
    svc(`presence_ai_checks?site_id=${IN}&month=eq.${um.month}&select=site_id,cost_usd&limit=1000`).catch(soft),
    monthRows(`presence_rank_grid_scans?site_id=${IN}&scanned_at=gte.${encodeURIComponent(um.startIso)}&scanned_at=lt.${encodeURIComponent(um.endIso)}&select=site_id,cost_usd`, 'scanned_at.asc', 'map scans'),   // builder item 679: asked for 5,000, got 1,000
    svc(`presence_email_site_months?site_id=${IN}&month=eq.${um.month}-01&select=site_id,sent&limit=1000`).catch(soft),
    svc(`presence_deals?converted_site_id=${IN}&select=id,converted_site_id&limit=1000`).catch(soft),
  ]);
  const deals = rowsOf<{ id: string; converted_site_id: string }>(dealQ);
  const dealIds = (deals || []).map((d) => String(d.id)).filter((x) => UUID_RE.test(x));
  const recQ = dealIds.length ? await svc(`presence_recurring_invoices?deal_id=in.(${dealIds.join(',')})&status=eq.active&deleted_at=is.null&select=deal_id,amount_cents,every,currency&limit=1000`).catch(soft) : await none();
  // before 0437 the per-website email count isn't there: the page says so, never a zero
  const mailReady = !((mailQ as { status?: number }).status === 404 || /PGRST205|42P01/.test(String((mailQ as { text?: string }).text || '')));
  const costs = foldCosts({ sites, usage: out.data, ai: rowsOf(aiQ), asksRead: !!asks, checks: rowsOf(checkQ), scans: rowsOf(scanQ), emails: rowsOf(mailQ), emailsReady: mailReady, deals, recurring: rowsOf(recQ) });
  let costTotal = 0, retainerTotal = 0;
  for (const [id, c] of costs) { out.data[id].cost = c; costTotal += c.total_cents; retainerTotal += c.retainer ? c.retainer.monthly_cents : 0; }
  const cost_totals = { cost_cents: cents3(costTotal), retainer_cents: retainerTotal };
  // builder item 874: a cost or a retainer that couldn't be read is said, as a publish count is
  const unread = [...costs.values()].some((c) => c.ai_why || !c.scans || c.emails_why === 'unavailable' || c.retainer_why);
  // builder item 679: a list cut at its bound says so, as a failed one does
  const cut = (asksQ as { cut?: boolean }).cut === true || (scanQ as { cut?: boolean }).cut === true;
  return json({ ...out, ...head, asks: asks ? asks.totals : null, cost_totals, partial: partial || cut || unread }, 200, cors);
}

/** Each site's live files and the bytes they take, counted by the database (0165), ten
 *  sites at a time. A site the database couldn't count is left out. */
async function storageOf(ids: string[]): Promise<Map<string, { bytes: number; files: number }>> {
  const out = new Map<string, { bytes: number; files: number }>();
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(async (id) => {
      const r = await svc('rpc/presence_media_usage', { method: 'POST', body: JSON.stringify({ p_site: id }) }).catch(() => null);
      const row = r && r.ok && Array.isArray(r.json) ? r.json[0] : null;
      const files = Number(row?.files), bytes = Number(row?.bytes);
      if (row && Number.isFinite(files) && Number.isFinite(bytes)) out.set(id, { bytes, files });
    }));
  }
  return out;
}
