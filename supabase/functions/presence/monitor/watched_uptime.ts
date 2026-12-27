// ── Builder item 359: a site we only watch is checked for being down, on the same round ──
// "Watch" is the plan most customers are on: their website lives on their own host, and the
// studio watches it (the address in its watched-site record, presence_monitor_connections, or,
// builder item 361, the one the studio gave it on its Sites card). A padlock that fails is a miss too: the probe
// goes over https, so a broken or expired certificate doesn't answer. Item 164 read such a site's
// health once a day and never asked whether it answered, and the 15-minute uptime round
// (monitor/heartbeat.ts) covers only the sites Studio OS hosts, so an outage went unseen for up to
// a day, with no email. Each round now probes each watched site's own address too, with the same
// two-misses rule (nextUptimeState), and tells the studio only: the client runs their own host,
// and the studio decides what to tell them. The state sits in the same uptime columns (0094), and
// the day's tally in the same place (presence_uptime_tick), as a hosted site's.
// READ-ONLY toward the website, as the hosted round is: a short HEAD or GET of its own address.

import { svc } from '../lib/db.ts';
import { probeSite, nextUptimeState, roundConcurrency, type UptimeState } from './heartbeat.ts';
import { elsewhereHost } from '../lib/portal_address.ts';
import { sameSiteName } from '../lib/old_addresses.ts';
import { studioSiteFor, clientReach } from '../lib/client_reach.ts';
import { emailOperator } from '../lib/service_bridge.ts';
import { recordedHost } from '../lib/portal_address.ts';
import { assertPublicHttpUrl, guardedFetch } from '../../_shared/tools/url_guard.ts';

export const WATCHED_ROUND_MAX = 100;
export const WATCHED_ROUND_BUDGET_MS = 15_000;
const rowsOf = <T>(r: { ok?: boolean; json?: unknown } | null | undefined): T[] => (r && r.ok && Array.isArray(r.json) ? r.json as T[] : []);
const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const hostOf = (url: string) => url.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');

/** The studio's email when a site it watches stops answering. The subject is plain text: a
 *  name with "&" stays "&" (builder item 490). Pure. */
export function watchedDownEmail(url: string, clientName: string | null): { subject: string; html: string } {
  const name = String(clientName || '').trim();
  return {
    subject: `${name || 'A site you watch'}: ${hostOf(url)} isn’t answering`,
    html: `<p><strong>${name ? esc(name) + '’s website' : 'A website you watch'}</strong> at <a href="${esc(url)}">${esc(hostOf(url))}</a> didn’t answer two checks in a row, so visitors may be seeing an error.</p>`
      + '<p>It is on their own host, so the fix is theirs or their host’s. They have not been emailed by us: you decide what to tell them. Their portal says it isn’t answering, and that you have been told.</p>'
      + '<p>We check it every 15 minutes and will tell you when it answers again.</p>',
  };
}
/** …and when it answers again. Pure. */
export function watchedUpEmail(url: string, clientName: string | null): { subject: string; html: string } {
  const name = String(clientName || '').trim();
  return { subject: `${name || 'A site you watch'}: ${hostOf(url)} is answering again`, html: `<p><a href="${esc(url)}">${esc(hostOf(url))}</a> is answering again. Nothing more to do.</p>` };
}

type WatchedSite = { id: string; client_id: string | null; uptime_ok: boolean | null; uptime_fail_streak: number | null };

/** One bounded, best-effort pass over the watched sites. Never throws. */
export async function runWatchedUptime(limit = WATCHED_ROUND_MAX, budgetMs = WATCHED_ROUND_BUDGET_MS): Promise<{ checked: number; confirmed_down: number; recovered: number }> {
  const out = { checked: 0, confirmed_down: 0, recovered: 0 };
  try {
    const [conns, addressed] = await Promise.all([
      svc(`presence_monitor_connections?select=site_id,url,domain,status&order=status.desc&limit=1000`).catch(() => null),   // 836: 'verified' sorts last, so desc puts the proven ones first
      // builder item 361: or the address the studio gave it on its Sites card (its domain here)
      svc(`presence_sites?edition=eq.monitor&custom_domain=not.is.null&select=id,custom_domain&limit=1000`).catch(() => null),
    ]);
    const urlOf = new Map<string, string>();
    type Conn = { site_id?: string; url?: string; domain?: string; status?: string };
    for (const c of rowsOf<Conn>(conns)) if (c.site_id && c.status === 'verified' && /^https?:\/\/[^/\s]+/i.test(String(c.url || ''))) urlOf.set(String(c.site_id), String(c.url));
    const recorded = new Map(rowsOf<Conn>(conns).map((c) => [String(c.site_id), c]));   // builder item 945: where the two differ, the one rule's
    for (const a of rowsOf<{ id?: string; custom_domain?: string }>(addressed)) if (a.id && a.custom_domain && !urlOf.has(String(a.id)) && sameSiteName(elsewhereHost({ edition: 'monitor', ...a }, recorded.get(String(a.id))), a.custom_domain)) urlOf.set(String(a.id), `https://${String(a.custom_domain).toLowerCase()}/`);
    // builder item 836 (which finishes 652): an address saved in the record but not proven yet (Add a customer,
    // "watch it") shows on its Sites card, which says it is checked every 15 minutes; no round visited it. Nobody
    // proved it, so one whose own address isn't a public one is left alone.
    const unproven = new Set<string>();
    for (const c of rowsOf<Conn>(conns)) { const host = c.site_id && !urlOf.has(String(c.site_id)) ? recordedHost(c) : ''; if (host) { urlOf.set(String(c.site_id), `https://${host}/`); unproven.add(String(c.site_id)); } }
    if (!urlOf.size) return out;
    // only a site on a studio's active list: the studio is who hears, and a site in the Trash is left alone
    const listed = new Set(rowsOf<{ site_id?: string }>(await svc(`presence_agency_clients?site_id=in.(${[...urlOf.keys()].join(',')})&status=eq.active&select=site_id&limit=1000`).catch(() => null)).map((r) => String(r.site_id)));
    const ids = [...urlOf.keys()].filter((id) => listed.has(id));
    if (!ids.length) return out;
    const sites = rowsOf<WatchedSite>(await svc(`presence_sites?id=in.(${ids.join(',')})&edition=eq.monitor&select=id,client_id,uptime_ok,uptime_fail_streak&order=uptime_checked_at.asc.nullsfirst&limit=${Math.max(1, Math.min(WATCHED_ROUND_MAX, limit))}`).catch(() => null));
    const probes: Array<{ site: WatchedSite; url: string; ok: boolean }> = [];
    let cursor = 0;
    const started = Date.now();
    const worker = async () => {
      while (cursor < sites.length) {
        if (Date.now() - started >= budgetMs) return;   // the rest are first in line next round
        const site = sites[cursor++];
        const url = urlOf.get(site.id);
        if (!url) continue;
        if (unproven.has(site.id) && !(await assertPublicHttpUrl(url).then(() => true, () => false))) continue;
        // every look at a watched website goes through the same guard, each step of it; one it refuses is a miss: nobody can open that address
        const probe = await probeSite(url, (u, init) => guardedFetch(u, init, { maxHops: 20 })).catch(() => ({ ok: false, error: '' }));
        if (probe.error === 'blocked_partly') continue;   // a public address beside one that isn't: a browser may well open it, so it is left as it was
        probes.push({ site, url, ok: !!probe.ok });
      }
    };
    await Promise.all(Array.from({ length: Math.min(roundConcurrency(sites.length), sites.length) }, () => worker()));
    const nowIso = new Date().toISOString();
    for (const { site, url, ok } of probes) {
      try {
        const prior: UptimeState = { ok: site.uptime_ok, fail_streak: Number(site.uptime_fail_streak) || 0 };
        const step = nextUptimeState(prior, ok);
        out.checked++;
        await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ uptime_ok: step.ok, uptime_fail_streak: step.fail_streak, uptime_checked_at: nowIso }) }).catch(() => {});
        await svc('rpc/presence_uptime_tick', { method: 'POST', body: JSON.stringify({ p_site: site.id, p_ok: ok }) }).catch(() => {});
        if (step.transition !== 'confirmed_down' && step.transition !== 'recovered') continue;
        const { keepTold } = await import('../lib/site_answers.ts');   // builder item 946: whether the studio was told, for the client's portal
        await keepTold(site.id, false).catch(() => {});
        const studio = await studioSiteFor(site.id).catch(() => null);
        if (!studio) continue;
        const name = site.client_id ? (await clientReach(site.client_id).catch(() => ({ name: null }))).name : null;
        const m = step.transition === 'confirmed_down' ? watchedDownEmail(url, name) : watchedUpEmail(url, name);
        const went = await emailOperator(studio, m.subject, m.html, step.transition === 'confirmed_down' ? 'watched-site-down' : 'watched-site-up').catch(() => false);
        if (went && step.transition === 'confirmed_down') await keepTold(site.id, true).catch(() => {});
        if (step.transition === 'confirmed_down') out.confirmed_down++; else out.recovered++;
      } catch { /* best-effort: one site never stops the round */ }
    }
  } catch { /* the round goes on without it */ }
  return out;
}
