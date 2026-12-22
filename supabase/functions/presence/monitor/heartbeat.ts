// ── Uptime heartbeat — "always up" made TRUE, not asserted ───────────────────
// The DNS/hosting study's #1 business-continuity gap: website_health.ts only
// INFERRED health from publish state — nothing ever fetched the live URL. If a
// hosted site went dark (DNS lapse, Netlify incident, cert expiry) the platform
// was silent and the owner heard it from a customer first. This closes that.
//
// READ-ONLY, structurally — same safety posture as monitor/external.ts: a
// bounded, short-timeout GET/HEAD of the site's OWN live URL. It can only
// observe; no method here writes to a customer's website.
//
// Reuse (no parallel systems):
//   • the safe-fetch shape (timed() abort + swallow) from monitor/external.ts
//   • the ONE notice model (raiseNotice/clearNotice → bell + email + push) —
//     mirrors publish.ts's publish_failed and connected/store.ts's
//     connection_expired raise-on-fail / clear-on-recover pattern exactly
//   • the branded email path (sendEmail + loadEmailBrand), as runDomainWatch uses
//
// FALSE-ALARM GUARD: a single blip never pages the owner. We alert only on the
// SECOND consecutive failed probe (DOWN_THRESHOLD), remembering the prior probe
// per site in presence_sites.uptime_* (see migration 0094 — owner-apply). The
// decision is a PURE state machine (nextUptimeState) tested without a network.

import { svc } from '../lib/db.ts';
import { raiseNotice, clearNotice, clearNoticePrefix, siteDownPeriod, siteDownPeriodPrefix, siteDownLegacyPeriod } from '../lib/notice.ts';
import { sendEmail } from '../commerce/account.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { siteOrigin } from '../lib/site.ts';
import { clientReach, studioSiteFor } from '../lib/client_reach.ts';
import { tellsClientDown } from '../lib/site_notify.ts';
import { emailOperator, studioRecipient } from '../lib/service_bridge.ts';
import { readOpsState, writeOpsState } from '../lib/ops_state.ts';   // builder item 526: the one alarm for most sites down at once
import { readHostCredits } from '../lib/host_credits.ts';

/** Consecutive failed probes required before we call a site confirmed-down.
 *  Two = one blip is forgiven; a real outage still alerts within ~2 ticks. */
export { DOWN_THRESHOLD } from '../lib/site_live.ts';
import { DOWN_THRESHOLD } from '../lib/site_live.ts';

const timed = (ms: number) => AbortSignal.timeout(ms);

// ── URL selection (PURE) ─────────────────────────────────────────────────────
// The live address a visitor actually hits: the customer's own domain first,
// then the Netlify default. Mirrors publish.ts's baseUrl choice so the probe
// hits the SAME origin we publish to.
export interface HeartbeatSite { id: string; custom_domain?: string | null; netlify_site_id?: string | null }
export function pickLiveUrl(site: HeartbeatSite): string | null {
  return siteOrigin(site) || null;
}

// ── The probe (injectable I/O — mocked in tests) ─────────────────────────────
export interface ProbeResult { ok: boolean; https: boolean; status: number; error: string }
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** HEAD (cheap) then GET fallback. "ok" = the site answered 2xx/3xx — reachable
 *  from a visitor's point of view — or 401, a site asking for its visitor password
 *  (list item 175), which is up and answering. A thrown fetch (timeout, connection
 *  refused, TLS/cert failure) IS an outage → ok:false, error captured, NEVER re-thrown. */
export async function probeSite(url: string, fetchImpl: FetchLike = fetch): Promise<ProbeResult> {
  const reachable = (r: Response): ProbeResult => ({ ok: (r.status >= 200 && r.status < 400) || r.status === 401, https: r.url.startsWith('https://'), status: r.status, error: '' });
  try {
    const h = await fetchImpl(url, { method: 'HEAD', redirect: 'follow', signal: timed(10_000) });
    // Some hosts reject HEAD (405/501) — fall back to a GET before believing it's down.
    if (h.status === 405 || h.status === 501) {
      const g = await fetchImpl(url, { method: 'GET', redirect: 'follow', signal: timed(10_000) });
      return reachable(g);
    }
    return reachable(h);
  } catch (e1) {
    // HEAD threw — some environments block HEAD entirely. Try GET once before
    // declaring an outage; only if THAT also fails is the site really unreachable.
    try {
      const g = await fetchImpl(url, { method: 'GET', redirect: 'follow', signal: timed(10_000) });
      return reachable(g);
    } catch (e2) {
      return { ok: false, https: url.startsWith('https://'), status: 0, error: String((e2 as Error)?.message || (e1 as Error)?.message || 'unreachable').slice(0, 120) };
    }
  }
}

// ── Confirmed-down state machine (PURE — the tested heart of the feature) ─────
export interface UptimeState { ok: boolean | null; fail_streak: number }   // ok:null = never probed
export type UptimeTransition = 'none' | 'confirmed_down' | 'recovered';
export interface UptimeStep { ok: boolean; fail_streak: number; transition: UptimeTransition }

/** Fold a fresh probe into the prior per-site state. Deterministic, no I/O.
 *   ok → fail  : streak 1, still calm (a single blip never alerts)
 *   fail → fail: streak 2 → 'confirmed_down' (alert once)
 *   down → ok  : 'recovered' (clear + reassure once)
 *   blip → ok  : streak 1 then ok → 'none' (never alerted, so nothing to clear) */
export function nextUptimeState(prior: UptimeState | null, probeOk: boolean): UptimeStep {
  const priorStreak = prior?.fail_streak ?? 0;
  const wasConfirmedDown = priorStreak >= DOWN_THRESHOLD;
  if (probeOk) {
    return { ok: true, fail_streak: 0, transition: wasConfirmedDown ? 'recovered' : 'none' };
  }
  const streak = Math.min(priorStreak + 1, 9);   // capped — no unbounded growth
  const crossed = streak >= DOWN_THRESHOLD && priorStreak < DOWN_THRESHOLD;
  return { ok: false, fail_streak: streak, transition: crossed ? 'confirmed_down' : 'none' };
}

// ── Alert copy (calm, owner-facing) ──────────────────────────────────────────
const DOWN_HEADLINE = 'Your website didn’t respond just now';
const DOWN_BODY = 'We checked your website twice and it didn’t answer — visitors may be seeing an error right now. We’re watching closely and will tell you the moment it’s back. Often this clears on its own within minutes; if it doesn’t, it’s usually the domain or hosting, and we’ll reach out.';
const UP_SUBJECT = 'Good news — your website is back online';
const UP_BODY = '<p>Your website is answering again — visitors can reach it. Nothing more you need to do.</p><p>We’ll keep watching around the clock, as always.</p>';

/** Item 267: the studio's own words about a client's outage, sent before the client's. Pure. */
export function studioDownEmail(url: string, clientTold: boolean, clientName: string | null): { subject: string; html: string } {
  const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const who = clientName ? `${esc(clientName)}’s website` : 'A client’s website';
  return {
    // builder item 490: a subject is plain text, so a name with "&" arrived as "&amp;"
    subject: `${clientName || 'A client'}: ${url.replace(/^https?:\/\//, '')} isn’t answering`,
    html: `<p><strong>${who}</strong> at <a href="${esc(url)}">${esc(url)}</a> didn’t answer two checks in a row, so visitors may be seeing an error.</p>`
      + `<p>${clientTold ? 'Your client has been emailed the same news, in calm words, and will be told when it’s back.' : 'Your client has NOT been emailed: you chose to tell them yourself for this site (Settings, Notifications). Their portal says it isn’t answering, and that you have been told.'}</p>`
      + '<p>Often this clears on its own within minutes. If it doesn’t, it’s usually the domain or the hosting: open the site’s Domains sheet to check.</p>',
  };
}
export function studioUpEmail(url: string, clientName: string | null): { subject: string; html: string } {
  const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  return { subject: `${clientName || 'A client'}: ${url.replace(/^https?:\/\//, '')} is answering again`, html: `<p><a href="${esc(url)}">${esc(url)}</a> is back. Nothing more to do.</p>` };   // item 490: plain text
}

// ── Builder item 526: most sites down in the same round is ONE alarm ─────────────────────
// Every client site shares one hosting account, and at zero credits the host pauses all of
// them at once (whole-product check of Nov 29 2026). The round below then confirmed each one
// down and sent one alarm per site to the studio, to the platform, and to every client whose
// "tell the client" switch is on, all for one cause the clients can do nothing about. Now, when
// most of the sites checked in one round fail (MASS_DOWN_MIN sites or more, and more than half),
// the round holds every site's own alarm: no client is emailed, and no per-site email goes to
// the studio. The studio and the platform get ONE alarm instead, on the second such round in a
// row (one blip of a round is forgiven, as one blip of a site is), and one "answering again"
// when the round is no longer mostly down. A held site is marked (presence_sites.uptime_held_at,
// migration 0335): back up quietly, it says nothing to anyone, since nobody was told it went
// down; still down once the rest are back, it gets its own alarm then, as usual. Its marks
// (uptime_ok, uptime_fail_streak) stay true throughout, so Sites and the portal still say
// "Not answering" while it isn't. Before 0335 the round reads and does what it did before.
/** At least this many sites failing in one round… */
export const MASS_DOWN_MIN = 3;
/** …and more than this share of the round's sites, is "most sites down at once". */
export const MASS_DOWN_SHARE = 0.5;
/** Pure: did most of the round's sites fail? */
export function massOutage(checked: number, failed: number): boolean {
  return checked >= MASS_DOWN_MIN && failed >= MASS_DOWN_MIN && failed / checked > MASS_DOWN_SHARE;
}
/** Pure: what the round does about the one alarm, from whether it was mostly down and what the
 *  ops row remembers: note the first such round, tell on the second, say "answering again" once
 *  after a told one, or forget a one-round blip. */
export function massStep(mass: boolean, seenAt: string | null | undefined, toldAt: string | null | undefined): 'seen' | 'tell' | 'none' | 'clear' | 'forget' {
  if (mass) return !seenAt ? 'seen' : !toldAt ? 'tell' : 'none';
  return toldAt ? 'clear' : seenAt ? 'forget' : 'none';
}

/** Pure: the one alarm, in plain words. */
export function massDownEmail(checked: number, failed: number, billing?: { url: string; words: string } | null): { subject: string; html: string } {
  const b = billing && /^https:\/\/app\.netlify\.com\//.test(billing.url) ? billing : { url: 'https://app.netlify.com/', words: 'Open Netlify, then Usage & billing' };
  const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  return {
    subject: `Most client sites aren’t answering: ${failed} of ${checked}`,
    html: `<p><strong>${failed} of the ${checked} client sites checked didn’t answer two uptime checks in a row, all at the same time.</strong> When nearly every site goes down together, the cause is almost always the hosting account, not each site.</p>`
      + `<p>Look first at the host’s Usage &amp; billing page: at zero credits the host pauses every client site unless auto recharge is on. Then look at the host’s status page, in case the host itself is having trouble.</p>`
      + '<p>Your clients have not been emailed about this, and no site sends its own alarm while most are down. A site still down once the rest are back gets its own email then, as usual. You’ll get one more email when the sites answer again.</p>'
      + `<p><a href="${esc(b.url)}">${esc(b.words)}</a> · <a href="https://www.netlifystatus.com/">The host’s status page</a></p>`,
  };
}
/** Pure: the "answering again" email after the one alarm. `stillDown`: the held sites that
 *  still don't answer, each of which gets its own alarm in the same round. */
export function massUpEmail(checked: number, answering: number, stillDown: number, sinceIso: string | null | undefined, nowIso: string): { subject: string; html: string } {
  const mins = Math.round((Date.parse(nowIso) - Date.parse(String(sinceIso || ''))) / 60_000);
  const lasted = Number.isFinite(mins) && mins > 0 ? (mins < 120 ? ` It lasted about ${mins} minutes.` : ` It lasted about ${Math.round(mins / 60)} hours.`) : '';
  return {
    subject: 'Your client sites are answering again',
    html: `<p>${answering} of the ${checked} client sites checked answer again, so whatever took most of them down at once is over.${lasted}</p>`
      + `<p>${stillDown ? `${stillDown} still ${stillDown === 1 ? 'doesn’t' : 'don’t'} answer, so ${stillDown === 1 ? 'it gets' : 'each gets'} its own alarm now, as usual.` : 'Nothing more to do. Your clients were never emailed about it.'}</p>`,
  };
}

/** The one alarm's recipients: the studio that looks after each site in the round, once per
 *  address, then the platform's own address when it is a different one. How many it went to. */
export async function tellStudiosOnce(studios: readonly string[], subject: string, html: string): Promise<number> {
  const seen = new Set<string>();
  let sent = 0;
  for (const id of studios) {
    const { to } = await studioRecipient(id).catch(() => ({ to: '' }));
    const key = String(to || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const brand = await loadEmailBrand(id).catch(() => undefined);
    if (await sendEmail(to, subject, html, brand, { critical: true }).catch(() => false)) sent++;
  }
  const ops = String(Deno.env.get('OPS_ALERT_EMAIL') || '').trim();
  if (ops && !seen.has(ops.toLowerCase())) {
    if (await sendEmail(ops, `[Studio OS ops] ${subject}`, html, undefined, { critical: true }).catch(() => false)) sent++;
  }
  return sent;
}

// ── The sweep — one bounded, best-effort tick over live hosted sites ─────────
export interface HeartbeatResult { ok: true; run_type: 'heartbeat'; checked: number; confirmed_down: number; recovered: number; skipped_unmigrated?: boolean;
  /** builder item 526: sites whose own alarm this round held, 1 when the round was mostly down, emails the one alarm went to */
  held?: number; mass_down?: number; told?: number;
  /** builder item 359: the sites we only watch, checked on the same round (monitor/watched_uptime.ts) */
  watched?: number; watched_down?: number }

const COLS = 'id,client_id,custom_domain,netlify_site_id,uptime_ok,uptime_fail_streak,uptime_checked_at';
// Builder item 501 (the Nov 29 review, file 06 finding 10): a round probed 25 sites, so at 50 live
// sites each was probed every 30 minutes and "two misses in a row" took up to an hour. Now a round
// probes every live site (up to UPTIME_ROUND_MAX), more of them at once as the fleet grows, and
// starts no new probe after UPTIME_ROUND_BUDGET_MS, so a round that meets many slow sites still
// ends in time: the ones it didn't reach are the oldest checked, first in line next round.
export const UPTIME_ROUND_MAX = 200;
// Builder item 605 (the Nov 30 speed test): the round rewrote every live site's row on every run,
// though nothing changed (48,721 row changes on an 11-row table since May). Now a site's row is
// written only when its state changes (up or down, the miss count, the held mark), or when its
// stamp is UPTIME_STAMP_EVERY_MS old, so "last checked" stays within the hour and the round's
// order (oldest stamp first) still turns. The day's tally (presence_uptime_tick) still counts every probe.
export const UPTIME_STAMP_EVERY_MS = 60 * 60_000;
/** Must this round write the site's row? Pure. */
export function uptimeWriteNeeded(prior: { ok: boolean | null; fail_streak: number; checked_at?: string | null }, next: { ok: boolean; fail_streak: number }, heldChanges: boolean, nowMs: number): boolean {
  if (heldChanges || prior.ok !== next.ok || prior.fail_streak !== next.fail_streak) return true;
  const last = Date.parse(String(prior.checked_at || ''));
  return !Number.isFinite(last) || nowMs - last >= UPTIME_STAMP_EVERY_MS;
}
export const UPTIME_ROUND_BUDGET_MS = 45_000;
/** How many probes run at once for a round of n sites: 6, up to 16 for a large fleet. Pure. */
export function roundConcurrency(n: number): number { return Math.min(16, Math.max(6, Math.ceil(n / 8))); }
type RoundSite = HeartbeatSite & { client_id: string; uptime_ok: boolean | null; uptime_fail_streak: number | null; uptime_held_at?: string | null; uptime_checked_at?: string | null };

/** Probe each live hosted site, remember the result, and alert only on a
 *  CONFIRMED outage (2 consecutive fails) / clear on recovery. Best-effort: any
 *  one site's failure — or the whole feature being un-migrated — never throws.
 *  Builder item 526: every site is probed first, then the round is judged: mostly down holds
 *  each site's own alarm and sends the one alarm instead. */
export async function runUptimeHeartbeat(limit = UPTIME_ROUND_MAX, budgetMs = UPTIME_ROUND_BUDGET_MS): Promise<HeartbeatResult> {
  const nowIso = new Date().toISOString();
  // Only HOSTED sites we actually serve: edition 'presence', ready/live, with a
  // reachable address. Monitor-edition sites observe someone ELSE's website — not
  // ours to page on. Rotation cursor (uptime_checked_at nulls-first) = fair at scale.
  // Builder item 458: and only a site that has been published. Before its first publish
  // there is nothing at its address to answer, so a probe read "not answering", Sites and
  // the record said so, and a "your website is down" notice went up for a site nobody
  // can visit yet (Nov 29: one such site, marked down since Nov 11).
  await clearNeverPublishedDown().catch(() => {});
  // builder item 750 (Dec 13 review, 06 #8): a site in a studio's Trash is no longer watched; probing it kept
  // a trashed site "not answering" for ever. Left out in the read itself, so it never holds a place at the head
  // of the round's order. A read of the Trash that fails leaves the round as it was.
  const trashQ = await svc(`presence_agency_clients?status=eq.trashed&select=site_id&limit=200`).catch(() => null);
  const trashedIds = (trashQ && trashQ.ok && Array.isArray(trashQ.json) ? trashQ.json : []).map((r: { site_id: string }) => String(r.site_id)).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x));
  const notTrashed = trashedIds.length ? `&id=not.in.(${trashedIds.join(',')})` : '';
  const want = (cols: string) => svc(
    `presence_sites?edition=eq.presence&status=in.(ready,live)&last_published_at=not.is.null&or=(custom_domain.not.is.null,netlify_site_id.not.is.null)${notTrashed}&select=${cols}&order=uptime_checked_at.asc.nullsfirst&limit=${Math.max(1, Math.min(UPTIME_ROUND_MAX, limit))}`,
  ).catch(() => ({ ok: false, json: null }));
  // item 526: the held mark (migration 0335); before it, the round reads without it and holds nothing
  let q = await want(`${COLS},uptime_held_at`);
  let canHold = !!q.ok && Array.isArray(q.json);
  if (!canHold) q = await want(COLS);
  // Pre-apply (migration 0094 not yet run on this env): the uptime_* columns don't
  // exist, PostgREST 400s → we no-op cleanly rather than break the sweep. The
  // feature is simply dormant until the owner applies 0094 (same posture as the
  // P2-D routes awaiting 0075-0079).
  if (!q.ok || !Array.isArray(q.json)) return { ok: true, run_type: 'heartbeat', checked: 0, confirmed_down: 0, recovered: 0, skipped_unmigrated: true };

  const sites = q.json as RoundSite[];
  // the ops row remembers the one alarm; without it (before 0335) nothing is held
  const ops = canHold ? await readOpsState('mass_down_seen_at,mass_down_told_at,mass_down') : null;
  if (!ops) canHold = false;

  // 1. every site probed first (bounded concurrency: a large fleet without hundreds of sockets)
  const probes: Array<{ site: RoundSite; url: string; ok: boolean }> = [];
  let cursor = 0;
  const startedAt = Date.now();
  const worker = async () => {
    while (cursor < sites.length) {
      if (Date.now() - startedAt >= budgetMs) return;   // item 501: the rest wait for the next round, first in line
      const site = sites[cursor++];
      try {
        const url = pickLiveUrl(site);
        if (!url) continue;
        const probe = await probeSite(url);   // swallows its own errors → ok:false
        probes.push({ site, url, ok: probe.ok });
      } catch { /* best-effort — one site never stops the sweep */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(roundConcurrency(sites.length), sites.length) }, () => worker()));

  // 2. the round judged: most sites failing together is one alarm, not one per site
  const failedNow = probes.filter((p) => !p.ok).length;
  const mass = canHold && massOutage(probes.length, failedNow);
  let checked = 0, confirmed_down = 0, recovered = 0, held = 0, late = 0;
  for (const { site, url, ok } of probes) {
    try {
      const prior: UptimeState = { ok: site.uptime_ok, fail_streak: Number(site.uptime_fail_streak) || 0 };
      const nextStep = nextUptimeState(prior, ok);
      checked++;
      const wasHeld = canHold && !!site.uptime_held_at;
      // what this site says now: hold its alarm, tell it late (it outlived the round), or let go of a hold
      const holdNow = nextStep.transition === 'confirmed_down' && mass;
      const tellLate = wasHeld && !ok && !mass;
      const heldAt = holdNow ? nowIso : (wasHeld && (ok || tellLate)) ? null : undefined;
      // Persist the new per-site state (best-effort; a PATCH failure is non-fatal). Item 605: only
      // when something changed, or the stamp is an hour old
      if (uptimeWriteNeeded({ ok: site.uptime_ok, fail_streak: Number(site.uptime_fail_streak) || 0, checked_at: site.uptime_checked_at }, nextStep, heldAt !== undefined, Date.parse(nowIso))) await svc(`presence_sites?id=eq.${site.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ uptime_ok: nextStep.ok, uptime_fail_streak: nextStep.fail_streak, uptime_checked_at: nowIso, ...(heldAt !== undefined ? { uptime_held_at: heldAt } : {}) }),
      }).catch(() => {});
      // List item 151: the day's tally, so Site health can say how much of the month it was up.
      // Before migration 0160 the function isn't there and this quietly does nothing.
      await svc('rpc/presence_uptime_tick', { method: 'POST', body: JSON.stringify({ p_site: site.id, p_ok: ok }) }).catch(() => {});

      if (holdNow) held++;
      else if (nextStep.transition === 'confirmed_down' || tellLate) {
        confirmed_down++;
        if (tellLate) late++;
        await notifyConfirmedDown(site, url).catch(() => {});
      } else if (nextStep.transition === 'recovered') {
        recovered++;
        // item 526: back from a held outage nobody was told about: nothing to say to anyone
        if (!wasHeld) await notifySiteRecovered(site).catch(() => {});
      }
    } catch { /* best-effort — one site never stops the sweep */ }
  }

  // 3. the one alarm, remembered on the ops row so it goes once
  let told = 0;
  if (canHold && ops) {
    const act = massStep(mass, ops.mass_down_seen_at, ops.mass_down_told_at);
    const studiosOf = async () => [...new Set((await Promise.all(probes.filter((p) => !p.ok).map((p) => studioSiteFor(p.site.id).catch(() => null)))).filter((x): x is string => !!x))];
    if (act === 'seen') await writeOpsState({ mass_down_seen_at: nowIso, mass_down: { checked: probes.length, failed: failedNow, at: nowIso } });
    else if (act === 'tell') {
      const studios = await studiosOf();
      // the host's billing page, from its kept plan, never waiting long on the host
      let t: ReturnType<typeof setTimeout> | undefined;
      const host = await Promise.race([readHostCredits(nowIso, { waitMs: 0 }).catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), 3000); })]).finally(() => clearTimeout(t));
      const m = massDownEmail(probes.length, failedNow, host?.billing ?? null);
      told = await tellStudiosOnce(studios, m.subject, m.html).catch(() => 0);
      await writeOpsState({ mass_down_told_at: nowIso, mass_down: { checked: probes.length, failed: failedNow, at: nowIso, studios } });
    } else if (act === 'clear') {
      const studios = Array.isArray(ops.mass_down?.studios) ? ops.mass_down!.studios!.map(String) : await studiosOf();
      const m = massUpEmail(probes.length, probes.length - failedNow, late, ops.mass_down_seen_at, nowIso);
      told = await tellStudiosOnce(studios, m.subject, m.html).catch(() => 0);
      await writeOpsState({ mass_down_seen_at: null, mass_down_told_at: null, mass_down: null });
    } else if (act === 'forget') await writeOpsState({ mass_down_seen_at: null, mass_down: null });
  }
  // builder item 359: then the sites we only watch, which the studio alone hears about
  const w = await import('./watched_uptime.ts').then((m) => m.runWatchedUptime()).catch(() => null);
  return { ok: true, run_type: 'heartbeat', checked, confirmed_down, recovered, ...(canHold ? { held, mass_down: mass ? 1 : 0, told } : {}), ...(w ? { watched: w.checked, watched_down: w.confirmed_down } : {}) };
}

/** Builder item 458: a site that was never published is never "down". The probe no longer
 *  checks one; this puts back the uptime marks an earlier probe left on such a site and takes
 *  down its outage notice, quietly (no "it's back" email: it was never up). One small read a
 *  tick, nothing written when there is nothing to put back. */
export async function clearNeverPublishedDown(): Promise<number> {
  const q = await svc(`presence_sites?edition=eq.presence&last_published_at=is.null&uptime_ok=is.false&select=id,client_id,uptime_ok,last_published_at&limit=50`).catch(() => null);
  const rows = (q && q.ok && Array.isArray(q.json) ? q.json as Array<{ id: string; client_id: string | null; uptime_ok?: boolean | null; last_published_at?: string | null }> : [])
    .filter((r) => r && r.id && r.uptime_ok === false && !r.last_published_at);   // only what the read asked for, whatever answered it
  for (const site of rows) {
    await svc(`presence_sites?id=eq.${site.id}&last_published_at=is.null`, { method: 'PATCH', body: JSON.stringify({ uptime_ok: null, uptime_fail_streak: 0 }) }).catch(() => null);
    if (site.client_id) {
      await clearNoticePrefix(site.client_id, 'site_down', siteDownPeriodPrefix(site.id)).catch(() => false);
      await clearNotice(site.client_id, 'site_down', siteDownLegacyPeriod(site.id)).catch(() => false);
    }
  }
  return rows.length;
}

/** Builder item 946: whether the studio was told of this outage, for the client's portal (lib/site_answers.ts). */
const keepTold = (siteId: string, told: boolean) => import('../lib/site_answers.ts').then((m) => m.keepTold(siteId, told)).catch(() => {});

// Confirmed outage → the ONE notice model (bell + push, both idempotent via the
// unique client/kind/period key) + a calm branded email, sent exactly once per
// outage.
//
// The period is OUTAGE-SCOPED (site + the UTC day it was confirmed —
// siteDownPeriod), not the bare site id. The static `site:<id>` key made this
// alert ONCE PER SITE, EVER: recovery only PATCHed the row dismissed, the row
// kept the unique key, and outage #2 of the same site was silent forever — the
// most dangerous possible failure for the one alert whose whole job is "the
// thing you sell is broken right now". The day bucket means a NEW outage on a
// later day alerts again, while a site flapping within one day pages at most
// once (the confirmed-down state machine already keeps a CONTINUING outage from
// re-raising at all — this only dedupes distinct outages inside one day).
// Exported (with an injectable clock) so the second-outage behaviour is
// testable without a network.
export async function notifyConfirmedDown(site: HeartbeatSite & { client_id: string }, url: string, nowMs: number = Date.now()): Promise<void> {
  let fresh = await raiseNotice({ siteId: site.id, clientId: site.client_id, kind: 'site_down', period: siteDownPeriod(site.id, nowMs), headline: DOWN_HEADLINE, body: DOWN_BODY });
  // Builder item 698 (Dec 13 review, L10 #2): the day's row a recovery dismissed held the key, so a second
  // outage the same UTC day told no one, and then everyone got "it's back". A dismissed row is an outage
  // that ended: a new confirmed outage brings it back and tells again. An active row is the same outage
  // still going, and stays quiet as before.
  if (!fresh) {
    const back = await svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(site.client_id)}&kind=eq.site_down&period=eq.${encodeURIComponent(siteDownPeriod(site.id, nowMs))}&status=eq.dismissed`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'active', headline: DOWN_HEADLINE, body: DOWN_BODY }),
    }).catch(() => null);
    fresh = !!(back && back.ok && Array.isArray(back.json) && back.json.length);
  }
  if (!fresh) return;   // already raised for this outage — don't re-email/re-push
  await keepTold(site.id, false);
  // item 267: the studio that looks after the site hears FIRST, in its own words, and chooses per
  // client whether the client is emailed too; item 268: the client's address from wherever their record keeps it
  const [studioSite, reach] = await Promise.all([studioSiteFor(site.id), clientReach(site.client_id)]);
  const tellClient = await tellsClientDown(studioSite, site.id);
  let told = false;
  if (studioSite) { const m = studioDownEmail(url, tellClient && !!reach.email, reach.name); told = await emailOperator(studioSite, m.subject, m.html, 'site-down').catch(() => false); if (told) await keepTold(site.id, true); }
  // customer email, on their brand (reuses the ONE branded send path)
  const email = tellClient ? reach.email : null;
  let wrote = false;
  if (email) {
    const brand = await loadEmailBrand(site.id).catch(() => undefined);
    wrote = await sendEmail(email, DOWN_HEADLINE, `<p>${DOWN_BODY}</p>`, brand, { critical: true }).catch(() => false);
  }
  // operator heads-up too — a customer outage is worth an ops eye. critical:true
  // for the same reason the customer's copy above carries it: this is
  // OPERATIONAL mail to the platform operator about his own platform, and a
  // marketing opt-out must not be able to silence "a site is down". (A
  // bounce/complaint still suppresses it — account.ts:112-116.)
  const ops = Deno.env.get('OPS_ALERT_EMAIL') || '';
  // builder item 678: waited for, as the two above, so a run that ends can't cut it off; and it says who was told only when they were
  if (ops) await sendEmail(ops, `[Studio OS ops] Site down: ${url}`, `<p>${url} failed ${DOWN_THRESHOLD} consecutive uptime probes. ${told ? 'The studio has been told' : 'No studio could be told'}${wrote ? ', and the owner was emailed' : email ? '; the email to the owner didn’t go' : tellClient ? '; there is no email address for the owner' : '; the owner was not, by the studio’s choice'}; we clear it automatically on recovery.</p>`, undefined, { critical: true }).catch(() => {});
}

// Recovery → clear the down notice (idempotent) + one calm "back online" email.
// Prefix clear, because the period now carries the outage's day bucket and the
// recovery can't know (and must not care) which day the outage was confirmed —
// every `site:<id>:*` row goes at once. The legacy exact key (`site:<id>`,
// pre-bucket rows) is cleared too: the LIKE's trailing colon deliberately can't
// reach it (same both-shapes teardown as supportAgingLegacyPeriod).
export async function notifySiteRecovered(site: HeartbeatSite & { client_id: string }): Promise<void> {
  await keepTold(site.id, false);
  await clearNoticePrefix(site.client_id, 'site_down', siteDownPeriodPrefix(site.id));
  await clearNotice(site.client_id, 'site_down', siteDownLegacyPeriod(site.id));
  // items 267 and 268: the studio first; the client only if the studio tells them about outages
  const [studioSite, reach] = await Promise.all([studioSiteFor(site.id), clientReach(site.client_id)]);
  const tellClient = await tellsClientDown(studioSite, site.id);
  if (studioSite) { const url = pickLiveUrl(site) || ''; const m = studioUpEmail(url, reach.name); await emailOperator(studioSite, m.subject, m.html, 'site-up').catch(() => false); }
  const email = tellClient ? reach.email : null;
  if (email) {
    const brand = await loadEmailBrand(site.id).catch(() => undefined);
    await sendEmail(email, UP_SUBJECT, UP_BODY, brand, { critical: true }).catch(() => {});
  }
}
