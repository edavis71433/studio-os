// ── Sales item 261: the monthly care round for retainer clients ──────────────────────────
// A retainer charges by itself and the monthly report sends by itself, but nothing said which
// retainer clients still needed something this month, nothing showed which were done, and nothing
// told the client what was done. Now:
//   - the "This month" board (care.html, GET /sales/care) has one row per running retainer: the
//     client, their site's health, what they asked for this month, and a box "what I did";
//   - saving it (PUT /sales/care/:dealId) keeps it for the month (presence_care_months, 0359), puts
//     a line in the client's portal the first time (a note they can read), and the client's next
//     monthly report says it ("What we did this month");
//   - from the 20th, Home's Needs you says which retainer clients have nothing yet (runCareNudge).
// Pure helpers up top; the reads and writes below.
import { svc, svcPages } from './db.ts';
import { studioZone, studioZones, monthIn, localClock, STUDIO_DEFAULT_TZ } from './studio_clock.ts';
import { knownTimeZone, wallToUtc } from './zoned_time.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : []);
const ID = /^[0-9a-f-]{36}$/i;
/** The longest "what I did" (the table allows 2,000). */
export const CARE_MAX = 2000;
/** From this day of the month Home says who has nothing yet. */
export const CARE_NUDGE_DAY = 20;

/** "2026-11-01" for an instant or a day, the month's first day. Pure. */
export function monthOf(isoOrDay: string): string { return `${String(isoOrDay).slice(0, 7)}-01`; }
const namedMonth = (raw: unknown): string => /^\d{4}-(0[1-9]|1[0-2])$/.exec(String(raw ?? '').trim())?.[0] || '';
/** "YYYY-MM" from a page's ask, else this month's where the studio is (builder item 735: at 4 PM on Dec 31 in Burbank
 *  London is in January already). Pure. */
export function askedMonth(raw: unknown, nowIso: string, tz?: string): string { return `${namedMonth(raw) || monthIn(nowIso, tz)}-01`; }
/** The same for a save, which asks the studio's clock only when the page names no month. Null when it can't be read. */
export async function monthToSave(siteId: string, raw: unknown, nowIso: string): Promise<string | null> {
  const tz = namedMonth(raw) ? '' : await studioZone(siteId).catch(() => null);
  return tz === null ? null : askedMonth(raw, nowIso, tz);
}
/** "November 2026". Pure. */
export function monthWords(month: string): string {
  const t = Date.parse(`${month.slice(0, 7)}-15T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : month;
}
/** One line of the words: no control characters, at most 2,000 characters. Pure. */
export function cleanCare(v: unknown): string {
  return String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim().slice(0, CARE_MAX);
}
/** A site's health in a few words, from its newest daily check. Pure. */
export function healthWords(h: { score?: unknown; critical?: unknown; warning?: unknown; day?: unknown } | null | undefined): { words: string; tone: 'good' | 'warn' | 'bad' | 'none' } {
  if (!h || h.score == null) return { words: 'Not checked yet', tone: 'none' };
  const crit = Number(h.critical) || 0, warn = Number(h.warning) || 0, score = Math.round(Number(h.score) || 0);
  if (crit) return { words: `${score}, ${crit} to fix now`, tone: 'bad' };
  if (warn) return { words: `${score}, ${warn} to look at`, tone: 'warn' };
  return { words: `${score}, all clear`, tone: 'good' };
}
/** Home's words on the 20th: who has nothing yet this month. Pure. */
export function nudgeWords(names: string[], month: string): { headline: string; body: string } {
  const n = names.length;
  const list = names.slice(0, 4).join(', ') + (n > 4 ? ` and ${n - 4} more` : '');
  return {
    headline: `${n} retainer ${n === 1 ? 'client has' : 'clients have'} nothing yet for ${monthWords(month)}`,
    body: `${list}. Open Monthly care and write what you did for each, so they see it in their portal and their next report.`,   // round ten: the page's name
  };
}

/** The running retainers of a studio's site: active or past due. */
async function retainerDeals(siteId: string): Promise<any[] | null> {
  const r = await svc(`presence_deals?site_id=eq.${siteId}&deleted_at=is.null&retainer->>status=in.(active,past_due)&select=id,title,contact_id,converted_client_id,converted_site_id,created_project_id,retainer&order=title.asc&limit=200`);
  return r.ok ? rows(r) : null;
}

export interface CareRow {
  deal_id: string; title: string; client: string; amount_cents: number; interval: string; status: string;
  site_id: string | null; health: { words: string; tone: string };
  asked: Array<{ subject: string; at: string; status: string }>;
  what_i_did: string; done_at: string | null; done_by: string | null; has_project: boolean;
}

/** The board for the month asked for, or this one. `ready: false` before migration 0359; null when the deals, or the
 *  studio's clock, can't be read. */
export async function loadCareBoard(siteId: string, named: unknown, nowIso: string): Promise<{ ready: boolean; month: string; rows: CareRow[] } | null> {
  const [deals, tz] = await Promise.all([retainerDeals(siteId), studioZone(siteId).catch(() => null)]);
  if (!deals || tz === null) return null;
  const month = askedMonth(named, nowIso, tz);
  const care = await svc(`presence_care_months?site_id=eq.${siteId}&month=eq.${month}&select=deal_id,what_i_did,done_at,done_by&limit=500`);
  if (!care.ok) return { ready: false, month, rows: [] };
  const byDeal = new Map(rows(care).map((c) => [String(c.deal_id), c]));
  const clientIds = [...new Set(deals.map((d) => String(d.converted_client_id || '')).filter((x) => ID.test(x)))];
  const contactIds = [...new Set(deals.map((d) => String(d.contact_id || '')).filter((x) => ID.test(x)))];
  const siteIds = [...new Set(deals.map((d) => String(d.converted_site_id || '')).filter((x) => ID.test(x)))];
  // builder item 735: from the month's first midnight where the studio is to the next one's, not London's
  const [from, next] = [month, addMonth(month)].map((day) => new Date(wallToUtc(Date.parse(day), knownTimeZone(tz) ? tz : STUDIO_DEFAULT_TZ)).toISOString());
  const [clients, contacts, health, asks] = await Promise.all([
    clientIds.length ? svc(`clients?id=in.(${clientIds.join(',')})&select=id,name&limit=500`) : Promise.resolve(null),
    contactIds.length ? svc(`presence_contacts?id=in.(${contactIds.join(',')})&select=id,name,company&limit=500`) : Promise.resolve(null),
    siteIds.length ? svc(`presence_health_days?site_id=in.(${siteIds.join(',')})&select=site_id,day,score,critical,warning&order=day.desc&limit=${siteIds.length * 3}`) : Promise.resolve(null),
    clientIds.length ? svc(`presence_support_requests?site_id=eq.${siteId}&client_id=in.(${clientIds.join(',')})&deleted_at=is.null&created_at=gte.${from}&created_at=lt.${next}&select=client_id,subject,status,created_at&order=created_at.desc&limit=500`) : Promise.resolve(null),
  ]);
  const nameOf = new Map(rows(clients).map((c) => [String(c.id), String(c.name || '')]));
  const contactOf = new Map(rows(contacts).map((c) => [String(c.id), String(c.company || c.name || '')]));
  const healthOf = new Map<string, any>();
  for (const h of rows(health)) if (!healthOf.has(String(h.site_id))) healthOf.set(String(h.site_id), h);
  const asked = new Map<string, any[]>();
  for (const a of rows(asks)) { const k = String(a.client_id); asked.set(k, [...(asked.get(k) || []), a]); }
  const out: CareRow[] = deals.map((d) => {
    const c = byDeal.get(String(d.id));
    const r = d.retainer || {};
    return {
      deal_id: String(d.id), title: String(d.title || 'Retainer'),
      client: nameOf.get(String(d.converted_client_id)) || contactOf.get(String(d.contact_id)) || String(d.title || ''),
      amount_cents: Number(r.amount_cents) || 0, interval: r.interval === 'year' ? 'year' : 'month', status: String(r.status || ''),
      site_id: d.converted_site_id ? String(d.converted_site_id) : null,
      health: d.converted_site_id ? healthWords(healthOf.get(String(d.converted_site_id))) : { words: 'No website here', tone: 'none' },
      asked: (asked.get(String(d.converted_client_id)) || []).slice(0, 3).map((a) => ({ subject: String(a.subject || 'A request'), at: String(a.created_at || ''), status: String(a.status || '') })),
      what_i_did: String(c?.what_i_did || ''), done_at: c?.done_at ? String(c.done_at) : null, done_by: c?.done_by ? String(c.done_by) : null,
      has_project: !!d.created_project_id,
    };
  });
  return { ready: true, month, rows: out };
}

/** The first day of the next month. Pure. */
export function addMonth(month: string): string {
  const [y, m] = month.slice(0, 7).split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/** Save "what I did" for a deal's month. The first time it has words, the client's portal gets a
 *  line (a note they can read, on the deal's project). Empty words clear it (not done). */
export async function saveCare(siteId: string, dealId: string, month: string, words: string, by: string | null, nowIso: string): Promise<{ ok: true; row: Record<string, unknown>; portal: boolean } | { ok: false; status: number; error: string; message: string }> {
  const deal = rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&select=id,created_project_id,retainer&limit=1`))[0];
  if (!deal) return { ok: false, status: 404, error: 'not_found', message: 'That retainer isn’t here.' };
  const text = cleanCare(words);
  // sales item 348: a read that failed is not "never done": it set a new done day and put a second
  // line in the client's portal
  const bq = await svc(`presence_care_months?deal_id=eq.${dealId}&month=eq.${month}&select=id,done_at&limit=1`).catch(() => null);
  if (!bq || (!bq.ok && bq.status !== 404)) return { ok: false, status: 502, error: 'read_failed', message: 'That didn’t save. Try again.' };
  const before = rows(bq)[0];
  const row = { site_id: siteId, deal_id: dealId, month, what_i_did: text, done_at: text ? (before?.done_at || nowIso) : null, done_by: text ? by : null, updated_at: nowIso };
  const w = await svc('presence_care_months?on_conflict=deal_id,month', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(row) });
  if (!w.ok) return { ok: false, status: w.status === 404 ? 503 : 502, error: 'write_failed', message: w.status === 404 ? 'This needs one database step first.' : 'That didn’t save. Try again.' };
  let portal = false;
  if (text && !before?.done_at && deal.created_project_id) {
    const ev = await svc('presence_project_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ project_id: deal.created_project_id, site_id: siteId, kind: 'note', actor: by || 'studio', actor_kind: 'client', client_visible: true, detail: { care_month: month.slice(0, 7), text } }) }).catch(() => null);
    portal = !!ev?.ok;
  }
  return { ok: true, row: rows(w)[0] || row, portal };
}

/** "What we did this month" for a client site's report: the words saved for its retainer deal at
 *  its studio for that month, or ''. Never throws. */
export async function careForReport(clientSiteId: string, month: string): Promise<string> {
  try {
    const deal = rows(await svc(`presence_deals?converted_site_id=eq.${clientSiteId}&deleted_at=is.null&retainer=not.is.null&select=id&order=updated_at.desc&limit=1`))[0];
    if (!deal) return '';
    const c = rows(await svc(`presence_care_months?deal_id=eq.${deal.id}&month=eq.${monthOf(month)}&select=what_i_did&limit=1`))[0];
    return cleanCare(c?.what_i_did);
  } catch { return ''; }
}

/** From the 20th: for each studio with running retainers that have nothing yet this month, one
 *  notice (Home's Needs you), once a month. Builder item 735: the 20th, and the month, on the studio's own clock. */
export async function runCareNudge(nowIso = new Date().toISOString()): Promise<{ told: number; failures?: number }> {
  const now = Date.parse(nowIso);
  // clocks run from 12 hours behind London to 14 ahead: until one of them says the 20th, nothing is read
  if (![-12, 14].some((h) => new Date(now + h * 3_600_000).getUTCDate() >= CARE_NUDGE_DAY)) return { told: 0 };
  // every page of both (a read returns 1,000 at most; the second asked for 2,000 and was cut)
  const all = await svcPages(`presence_deals?deleted_at=is.null&retainer->>status=in.(active,past_due)&select=id,site_id,title,converted_client_id`, 'id', 1000, 20);
  if (!all) return { told: 0, failures: 1 };
  const zones = new Map<string, string>(), sites = [...new Set(all.rows.map((d) => String(d.site_id)))];
  try { for (let i = 0; i < sites.length; i += 100) for (const [id, tz] of await studioZones(sites.slice(i, i + 100))) zones.set(id, tz); }
  catch { return { told: 0, failures: 1 }; }   // whose 20th it is can't be guessed: the next run asks again
  const months = new Map<string, string>();   // the studios whose clock says the 20th or later, and the month it says
  for (const id of sites) { const { ymd } = localClock(zones.get(id), now); if (Number(ymd.slice(8, 10)) >= CARE_NUDGE_DAY) months.set(id, monthOf(ymd)); }
  if (!months.size) return { told: 0 };
  const done = await svcPages(`presence_care_months?month=in.(${[...new Set(months.values())].join(',')})&done_at=not.is.null&select=deal_id,month`, 'id', 1000, 20);
  if (!done) return { told: 0, failures: 1 };
  const doneIds = new Set(done.rows.map((d) => `${d.deal_id} ${monthOf(d.month)}`));
  const bySite = new Map<string, any[]>();
  for (const d of all.rows) { const month = months.get(String(d.site_id)); if (month && !doneIds.has(`${d.id} ${month}`)) bySite.set(String(d.site_id), [...(bySite.get(String(d.site_id)) || []), d]); }
  let told = 0;
  const { raiseNotice } = await import('./notice.ts');
  for (const [siteId, list] of bySite) {
    const owner = rows(await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`))[0];
    if (!owner?.client_id) continue;
    const ids = [...new Set(list.map((d) => String(d.converted_client_id || '')).filter((x) => ID.test(x)))];
    const names = ids.length ? new Map(rows(await svc(`clients?id=in.(${ids.join(',')})&select=id,name&limit=500`)).map((c) => [String(c.id), String(c.name || '')])) : new Map();
    const month = months.get(siteId)!, w = nudgeWords(list.map((d) => names.get(String(d.converted_client_id)) || String(d.title || 'A retainer')), month);
    if (await raiseNotice({ siteId, clientId: String(owner.client_id), kind: 'care_month', period: `care:${month.slice(0, 7)}`, headline: w.headline, body: w.body }).catch(() => false)) told++;
  }
  return { told };
}
