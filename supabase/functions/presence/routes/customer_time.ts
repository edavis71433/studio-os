// ── Log time on a customer (sales item 199, the light version) ──────────────────
//   GET    /sales/time?client_id=&month=YYYY-MM   the month's entries, their total, and the report tick
//   POST   /sales/time                            { client_id, minutes, day?, note? }
//   PUT    /sales/time/report                     { client_id, show }  "Show the month's time in their report"
//   PATCH  /sales/time/:id                        { minutes?, day?, note? }
//   DELETE /sales/time/:id
// The business's side only, and only for a customer of the business the request is on
// (the rule their own page opens by: routes/crm.ts customerOfThisStudio). Whoever logged an entry, or the
// owner, changes or removes it. Days are the business's own. Before APPLY-0675 every call answers 503,
// and a read that failed answers 502: never "no time logged".
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { tableMissing } from '../lib/table_missing.ts';
import { teamSeatHere } from '../lib/studio_home.ts';
import { studioZone, localClock } from '../lib/studio_clock.ts';
import { checkTime, monthSpan, monthTime, totalMinutes, timeWords, TIME_NOTE_MAX } from '../lib/customer_time.ts';

type Cors = Record<string, string>;
const rows = (r: unknown) => (Array.isArray((r as any)?.json) ? (r as any).json : []) as any[];
const COLS = 'id,site_id,customer_client_id,minutes,day,note,made_by,created_at';
const unread = (cors: Cors, what = 'the time') => json({ error: 'read_failed', message: `Couldn’t load ${what} just now. Try again.` }, 502, cors);
const notYet = (cors: Cors) => json({ error: 'unavailable', message: 'Logging time needs one database step first. Nothing was saved.' }, 503, cors);
const notHere = (cors: Cors) => json({ error: 'not_found', message: 'That customer isn’t on your list.' }, 404, cors);
const unsaved = (cors: Cors) => json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);

/** Is the table there yet? null when that couldn't be told. */
async function tableState(): Promise<'here' | 'missing' | null> {
  const r = await svc('presence_customer_time?select=id&limit=1').catch(() => null);
  if (r?.ok) return 'here';
  if (!r) return null;
  return tableMissing(r) ? 'missing' : null;
}
/** The caller on the business's side: a place on the team of the studio whose home this is, and are they its owner?
 *  Null when that couldn't be read. */
async function whoAsks(site: SiteRow, principal: Principal): Promise<{ studio: boolean; owner: boolean; agencyId: string } | null> {
  // lib/customer_time.ts readsTimeHere answers by this same rule for Erase this person and Download what we keep
  if (principal.kind === 'staff' || principal.kind === 'system') return { studio: true, owner: principal.kind === 'system' || principal.role === 'owner', agencyId: '' };
  const m = await teamSeatHere(site, principal);
  return m.ok ? { studio: !!m.seat, owner: m.seat?.role === 'owner', agencyId: String(m.seat?.agency_id || '') } : null;
}
/** Is this customer the business's, and their website? The rule customerOfThisStudio reads, but a read
 *  that failed throws: it must not say "isn't on your list". */
async function customerHere(siteId: string, clientId: string): Promise<{ ok: boolean; customerSiteId: string }> {
  const read = async (path: string) => { const r = await svc(path); if (!r.ok) throw new Error('customer read failed'); return rows(r)[0]; };
  const lk = await read(`presence_service_links?agency_site_id=eq.${siteId}&customer_client_id=eq.${clientId}&status=eq.active&select=customer_site_id&order=created_at.desc&limit=1`);
  if (lk) return { ok: true, customerSiteId: String(lk.customer_site_id || '') };
  const d = await read(`presence_deals?site_id=eq.${siteId}&converted_client_id=eq.${clientId}&deleted_at=is.null&select=converted_site_id&limit=1`);
  return d ? { ok: true, customerSiteId: String(d.converted_site_id || '') } : { ok: false, customerSiteId: '' };
}
async function names(agencyId: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!agencyId || !ids.length) return out;
  const r = await svc(`presence_agency_members?agency_id=eq.${agencyId}&user_id=in.(${ids.join(',')})&select=user_id,email,display_name&limit=200`).catch(() => null);
  for (const m of rows(r)) out.set(String(m.user_id), String(m.display_name || '').trim() || String(m.email || ''));
  return out;
}

export async function handleCustomerTime(req: Request, route: string, site: SiteRow, principal: Principal, cors: Cors): Promise<Response> {
  const who = await whoAsks(site, principal);
  if (!who) return unread(cors, 'your place on the team');
  if (!who.studio) return json({ error: 'forbidden', message: 'Only your studio can see or log time.' }, 403, cors);
  const me = UUID_RE.test(String(principal.userId || '')) ? String(principal.userId) : '';
  const method = req.method;
  const id = route.match(/^\/sales\/time\/([0-9a-f-]{36})$/)?.[1] || '';
  let b: any = {};
  if (method !== 'GET' && method !== 'DELETE') { try { b = await req.json(); } catch { /* checked below */ } }

  // the entry's own customer, or the one asked for
  let entry: any = null;
  if (id) {
    const r = await svc(`presence_customer_time?id=eq.${id}&site_id=eq.${site.id}&select=${COLS}&limit=1`).catch(() => null);
    if (!r || !r.ok) return (await tableState()) === 'missing' ? notYet(cors) : unread(cors, 'that entry');
    entry = rows(r)[0];
    if (!entry) return json({ error: 'not_found', message: 'That entry isn’t here any more.' }, 404, cors);
  }
  const u = new URL(req.url);
  const clientId = String(entry?.customer_client_id || (method === 'GET' ? u.searchParams.get('client_id') : b?.client_id) || '');
  if (!UUID_RE.test(clientId)) return json({ error: 'bad_request', message: 'Say which customer.' }, 400, cors);
  const [st, cust] = await Promise.all([entry ? Promise.resolve('here' as const) : tableState(), customerHere(site.id, clientId).catch(() => null)]);
  if (!cust) return unread(cors, 'that customer');
  if (!cust.ok) return notHere(cors);
  if (st === 'missing') return notYet(cors);
  if (!st) return unread(cors);

  if (route === '/sales/time/report' && method === 'PUT') {
    if (typeof b?.show !== 'boolean') return json({ error: 'bad_request', message: 'Say whether their report shows the time.' }, 400, cors);
    if (!UUID_RE.test(cust.customerSiteId)) return json({ error: 'no_report', message: 'They have no website here, so there is no monthly report to show it in.' }, 409, cors);
    const { updateReservedJson, RESERVED_NAMES } = await import('../lib/reserved_store.ts');
    const { normalizeReportSetting } = await import('../ops/monthly_report.ts');
    const show = b.show as boolean;
    const saved = await updateReservedJson(cust.customerSiteId, RESERVED_NAMES.monthlyReport, (cur) => ({ ...normalizeReportSetting(cur), show_time: show, updated_by: principal.email || null, updated_at: new Date().toISOString() }), principal.email || 'studio');
    return saved ? json({ data: { show_in_report: show } }, 200, cors) : unsaved(cors);
  }

  let today = '';
  try { today = localClock((await studioZone(site.id)) || undefined, Date.now()).ymd; } catch { return unread(cors, 'your business’s own day'); }

  if (route === '/sales/time' && method === 'GET') {
    const month = u.searchParams.get('month') || today.slice(0, 7);
    if (!monthSpan(month)) return json({ error: 'bad_request', message: 'Pick a month.' }, 400, cors);
    const hasReport = UUID_RE.test(cust.customerSiteId);
    const [list, setting] = await Promise.all([
      monthTime(site.id, clientId, month).catch(() => null),
      hasReport ? import('../ops/monthly_report.ts').then((m) => m.readReportSetting(cust.customerSiteId)).catch(() => null) : Promise.resolve(null),
    ]);
    if (!list) return unread(cors);
    const by = await names(who.agencyId, [...new Set(list.map((r) => String(r.made_by || '')).filter((x) => UUID_RE.test(x) && x !== me))]);
    const total = totalMinutes(list);
    list.sort((a, z) => String(z.day).localeCompare(String(a.day)) || String(z.created_at).localeCompare(String(a.created_at)));
    return json({ data: {
      month, today, total_minutes: total, total_words: timeWords(total), note_max: TIME_NOTE_MAX,
      entries: list.map((r) => { const mine = !!me && String(r.made_by || '') === me; return { id: r.id, minutes: r.minutes, words: timeWords(r.minutes), day: String(r.day).slice(0, 10), note: String(r.note || ''), by: mine ? 'You' : by.get(String(r.made_by || '')) || 'A teammate', can_change: mine || who.owner }; }),
      // null: there is a report, but whether it shows the time couldn't be read
      has_report: hasReport, show_in_report: hasReport ? (setting ? setting.show_time === true : null) : false, report_on: !!setting?.enabled,
    } }, 200, cors);
  }
  if (route === '/sales/time' && method === 'POST') {
    const v = checkTime(b, today);
    if (!v.ok) return json({ error: 'bad_request', message: v.message }, 400, cors);
    const w = await svc('presence_customer_time', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, customer_client_id: clientId, made_by: me || null, ...v.value }) }).catch(() => null);
    if (!w?.ok || !rows(w)[0]) return unsaved(cors);
    return json({ data: { id: rows(w)[0].id, message: `Logged ${timeWords(Number(v.value.minutes))}.` } }, 201, cors);
  }
  if (entry && (method === 'PATCH' || method === 'DELETE')) {
    if (!who.owner && !(me && String(entry.made_by || '') === me)) return json({ error: 'forbidden', message: 'Only the person who logged this, or the owner, can change it.' }, 403, cors);
    const at = `presence_customer_time?id=eq.${id}&site_id=eq.${site.id}`;
    if (method === 'DELETE') {
      const d = await svc(at, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
      return d?.ok ? json({ data: { ok: true, message: 'Removed.' } }, 200, cors) : unsaved(cors);
    }
    const v = checkTime(b, today, true);
    if (!v.ok) return json({ error: 'bad_request', message: v.message }, 400, cors);
    if (!Object.keys(v.value).length) return json({ error: 'bad_request', message: 'Nothing to change.' }, 400, cors);
    const w = await svc(at, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...v.value, updated_at: new Date().toISOString() }) }).catch(() => null);
    return w?.ok && rows(w)[0] ? json({ data: { ok: true, message: 'Saved.' } }, 200, cors) : unsaved(cors);
  }
  return json({ error: 'not_found' }, 404, cors);
}
