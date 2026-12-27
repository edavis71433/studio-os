// ── Domain changes, told and kept safe (Nov 2026 review, builder list item 163) ──
// Findings 11, 12 and 14 of the domains file:
// - Taking a live site off its address was the most damaging single click in the
//   product, and nobody was told. Now the site's owner and the studio that looks after
//   it are emailed whenever a domain is attached, changed or removed.
// - Changing to a new domain dropped the old one cold. An old name kept on the site
//   (a Netlify "domain alias") now forwards to the current one, path and all, from the
//   next publish: Netlify serves an alias as-is, and only a domain-level rule at the very
//   top of _redirects makes it a permanent move (docs: Redirect options, "Domain-level
//   redirects"; the alias has to be on the site first).
// - The client's email records are saved when a domain is attached; if they vanish
//   later (usually deleted while connecting the website), owner and studio are told at
//   once, with the old values to put back.
import { emailOperator, shownProjects } from './service_bridge.ts';
import { studioWantsEmail } from './site_notify.ts';
import { clientReach, studioSiteFor } from './client_reach.ts';
import { loadEmailBrand } from './email_brand.ts';

export const escHtml = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Pure: who made a change, in the words the owner reads. A studio member acting inside the
 *  client's site, or platform staff, is "your studio"; anyone else is named by their email. */
export function byWhom(p: { scope?: unknown; kind?: string; email?: string | null }): string {
  if (p.scope || p.kind === 'staff') return 'your studio';
  return p.email ? String(p.email) : 'someone on your account';
}

export type DomainChange = 'attached' | 'changed' | 'removed' | 'mail_gone' | 'live' | 'main' | 'forward_added' | 'forward_stopped';
/** Pure: the email for one change, plain words, no hosting company's name. */
/** Pure: what to do next, for the "connected" and "changing" emails (Nov 12 review, finding 22).
 *  The client is often the only person who can sign in where the domain is kept, and the email
 *  used to say only that a domain was connected: no records, no company, no link. */
export function nextStepsHtml(o: { records?: Array<{ type: string; host: string; value: string }>; recordsAt?: string | null; signIn?: string | null; link?: string | null }): string {
  const recs = (o.records || []).filter((r) => r && r.value);
  if (!recs.length) return '<p>It goes live once its records are added where the domain’s settings are kept.</p>';
  const where = o.recordsAt ? `at ${escHtml(o.recordsAt)}` : 'where the domain’s settings are kept (usually the company it was bought from)';
  const signIn = o.recordsAt && o.signIn && /^https:\/\//.test(o.signIn) ? ` <a href="${escHtml(o.signIn)}">Sign in to ${escHtml(o.recordsAt)}</a>.` : '';
  return `<p>It goes live once ${recs.length === 1 ? 'this record is' : `these ${recs.length === 2 ? 'two' : recs.length} records are`} added ${where}.${signIn}</p>` +
    `<table cellpadding="6" style="border-collapse:collapse;font-family:monospace;font-size:14px"><tr><th align="left">Type</th><th align="left">Name</th><th align="left">Value</th></tr>${recs.map((r) => `<tr><td>${escHtml(r.type)}</td><td>${escHtml(r.host)}</td><td>${escHtml(r.value)}</td></tr>`).join('')}</table>` +
    '<p>Leave anything marked MX or Mail alone: that’s your email.</p>' +
    (o.link && /^https:\/\//.test(o.link) ? `<p><a href="${escHtml(o.link)}">Check if it’s ready</a>. Usually within an hour of adding the records, sometimes a day or two.</p>` : '<p>Usually within an hour of adding the records, sometimes a day or two.</p>');
}

export function domainChangeEmail(kind: DomainChange, o: { domain: string; old?: string | null; forwarded?: boolean; by?: string; builtIn?: string | null; mx?: string[]; recordsAt?: string | null; records?: Array<{ type: string; host: string; value: string }>; signIn?: string | null; link?: string | null }): { subject: string; html: string } {
  const d = escHtml(o.domain), by = escHtml(o.by || 'someone on your account');
  const unexpected = '<p>If this wasn’t expected, reply to this email.</p>';
  // item 174: the www. switch, and another domain forwarding here
  if (kind === 'main') return {
    subject: `Your website’s main address is now ${o.domain}`,
    html: `<p>Your website’s main address is now <strong>${d}</strong>, by ${by}. <strong>${escHtml(o.old)}</strong> still works: it sends visitors there.</p>${unexpected}`,
  };
  if (kind === 'forward_added') return {
    subject: `${o.domain} now sends visitors to your website`,
    html: `<p><strong>${d}</strong> was added by ${by}. From the next publish it sends its visitors to ${escHtml(o.old)}, to the same page, once its two records point at your website too.</p>${unexpected}`,
  };
  if (kind === 'forward_stopped') return {
    subject: `${o.domain} no longer sends visitors to your website`,
    html: `<p><strong>${d}</strong> was taken off your website by ${by}, so it no longer sends visitors to ${escHtml(o.old)}.</p>${unexpected}`,
  };
  // item 164 (review domains finding 13): the moment it's live, said once
  if (kind === 'live') {
    const bare = o.domain.startsWith('www.') ? o.domain.slice(4) : o.domain;
    const pair = /^[^.]+\.[^.]+$/.test(bare) ? ` Visitors who type ${escHtml(bare)} or www.${escHtml(bare)} end up there.` : '';
    return { subject: `Your website is live at ${o.domain}`, html: `<p>Your website is live at <a href="https://${d}">${d}</a>, with the padlock on.${pair}</p><p>Share it anywhere: it’s the address to print, post and hand out.</p>` };
  }
  if (kind === 'attached') return {
    subject: `${o.domain} was connected to your website`,
    html: `<p><strong>${d}</strong> was connected to your website by ${by}.</p>${nextStepsHtml(o)}${unexpected}`,
  };
  if (kind === 'changed') return {
    subject: `Your website’s address is changing to ${o.domain}`,
    html: `<p>Your website is moving from <strong>${escHtml(o.old)}</strong> to <strong>${d}</strong>, by ${by}.</p>` +
      (o.forwarded ? `<p>${escHtml(o.old)} keeps working: from the next publish, visitors who use it are sent on to ${d}, to the same page.</p>` : `<p>${escHtml(o.old)} no longer shows your website.</p>`) + (o.records && o.records.length ? nextStepsHtml(o) : '') + unexpected,
  };
  if (kind === 'removed') return {
    subject: `${o.domain} was removed from your website`,
    html: `<p><strong>${d}</strong> was removed from your website by ${by}.</p><p>Your site is still online${o.builtIn ? ` at its built-in address, <a href="https://${escHtml(o.builtIn)}">${escHtml(o.builtIn)}</a>` : ' at its built-in address'}.</p>${unexpected}`,
  };
  const recs = (o.mx || []).map((v) => `<li><code>MX ${escHtml(v)}</code></li>`).join('');
  return {
    subject: `Email for ${o.domain} may have stopped arriving`,
    html: `<p>The records that bring email to <strong>${d}</strong> are gone, so mail sent to addresses at ${d} may not arrive.</p>` +
      (recs ? `<p>They were:</p><ul>${recs}</ul>` : '') +
      `<p>Add them back ${o.recordsAt ? `at ${escHtml(o.recordsAt)}` : 'where the domain’s settings are kept'}. This usually happens when records are deleted while connecting a website: records marked MX are the email’s.</p>`,
  };
}

/** Tell the site's owner (its client's email, on the site's brand) and the studio that looks
 *  after it (the same service link the expiry reminders use). Never throws. */
export async function tellOwnerAndStudio(site: { id: string; client_id?: string | null }, mail: { subject: string; html: string }, what: string, opts: { studioOnly?: boolean; studioNote?: string } = {}): Promise<{ client: boolean; studio: boolean; tried?: { client: boolean; studio: boolean } }> {
  // builder item 760: `tried` says which emails were attempted, so a caller can tell "nobody to tell" from "the send failed"
  const out = { client: false, studio: false, tried: { client: false, studio: false } };
  try {
    // items 267 and 268: the client from wherever their record keeps the address; the studio through the link or its list
    const [reach, studioSite] = await Promise.all([
      !opts.studioOnly && site.client_id ? clientReach(site.client_id) : Promise.resolve({ email: null, name: null }),
      studioSiteFor(site.id),
    ]);
    const to = String(reach.email || '');
    if (to) {
      out.tried.client = true;
      const { sendEmail } = await import('../commerce/account.ts');
      // Sales item 74: a removed domain or lost email records is the owner's own business, so it always arrives (critical)
      out.client = await sendEmail(to, mail.subject.slice(0, 180), mail.html, await loadEmailBrand(site.id), { critical: true }).catch(() => false);
    }
    // item 126: the studio's copy only while it still hears about this site by email
    if (studioSite && await studioWantsEmail(String(studioSite), site.id)) { out.tried.studio = true; out.studio = await emailOperator(String(studioSite), mail.subject, mail.html + (opts.studioNote ? `<p>${opts.studioNote}</p>` : ''), what); }
  } catch { /* telling is best-effort: the change itself already happened */ }
  return out;
}

/** Hand work to the runtime so it outlives the response (Supabase Edge Functions have
 *  EdgeRuntime.waitUntil); anywhere else wait at most capMs. The same policy as
 *  notifyStudioOfClientAction (lib/service_bridge.ts). Never throws. */
export async function afterResponse(work: Promise<unknown>, capMs = 3000): Promise<void> {
  try {
    const safe = work.catch(() => null);
    const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (rt && typeof rt.waitUntil === 'function') { rt.waitUntil(safe); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([safe, new Promise((res) => { timer = setTimeout(res, capMs); })]);
    if (timer !== undefined) clearTimeout(timer);
  } catch { /* best-effort */ }
}

/** Item 164 (review domains finding 13): "your website is live" goes to the owner and the studio
 *  the first time a domain passes every check, once per domain (a settings row remembers it,
 *  written compare-and-swap so two checks at once still send one). The studio's delivery
 *  checklist ticks "Domain connected" at the same moment. True when it went out now. */
export async function announceLiveOnce(site: { id: string; client_id?: string | null }, domain: string, nowIso: string): Promise<boolean> {
  try {
    const { readReservedJson, updateReservedJson, RESERVED_NAMES } = await import('./reserved_store.ts');
    const seen = await readReservedJson(site.id, RESERVED_NAMES.domainLive) as { domain?: string } | null;
    if (seen && seen.domain === domain) return false;   // the usual case: told already, nothing written
    let fresh = false, before: unknown = null;
    const r = await updateReservedJson(site.id, RESERVED_NAMES.domainLive, (cur) => {
      const c = cur as { domain?: string; at?: string; retry?: { domain?: string; tries?: number } } | null;
      // PR 703 review S10: after three tries that all failed for this domain, it stops asking
      fresh = !(c && c.domain === domain) && !(c && c.retry && c.retry.domain === domain && Number(c.retry.tries) >= 3);
      before = c;
      return fresh ? { domain, at: nowIso, ...(c && c.retry && c.retry.domain === domain ? { retry: c.retry } : {}) } : c;
    }, 'system');
    if (r === null || !fresh) return false;
    const sent = await tellOwnerAndStudio(site, domainChangeEmail('live', { domain }), 'domain-live');
    // builder item 760 (review Dec 13, L05 #15c): the mark was kept when every email failed, so the
    // client was never told. When something was tried and nothing went, the mark is given back and
    // the next check tries again (the mark still stops two checks at once sending twice).
    if (sent.tried && (sent.tried.client || sent.tried.studio) && !sent.client && !sent.studio) {
      await updateReservedJson(site.id, RESERVED_NAMES.domainLive, (cur) => {
        const c = cur as { domain?: string; at?: string; retry?: { domain?: string; tries?: number } } | null;
        if (!(c && c.domain === domain && c.at === nowIso)) return c;
        const b = (before ?? {}) as { retry?: { domain?: string; tries?: number } };
        const tries = (b.retry && b.retry.domain === domain ? Number(b.retry.tries) || 0 : 0) + 1;
        return { ...b, retry: { domain, tries } };
      }, 'system').catch(() => null);
      return false;
    }
    const { tickChecklistForCustomerSite } = await import('./service_bridge.ts');
    await tickChecklistForCustomerSite(site.id, 'domain_connected', 'domain-live', 'system').catch(() => false);
    await oldHostTodo(site.id, domain, nowIso).catch(() => false);   // builder item 525
    return true;
  } catch { return false; }
}

/** Builder item 525: a site that moved here from another website went live on its domain, so a
 *  to-do goes on the studio's list for 30 days later: the old website's plan can be cancelled then
 *  (it stayed paid as the way back), and the domain kept. Once per project (its source says so);
 *  a site with no old website on file, or no studio project, gets none. Best-effort. */
export async function oldHostTodo(siteId: string, domain: string, nowIso: string): Promise<boolean> {
  const { svc } = await import('./db.ts');
  const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : []);
  const [conn, old, link, ident] = await Promise.all([
    svc(`presence_monitor_connections?site_id=eq.${siteId}&select=domain&limit=1`).catch(() => null),
    svc(`presence_old_sites?site_id=eq.${siteId}&select=host,facts&limit=1`).catch(() => null),
    svc(`presence_service_links?customer_site_id=eq.${siteId}&status=eq.active&select=project_id,agency_site_id&order=created_at.desc&limit=1`).catch(() => null),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).catch(() => null),
  ]);
  const on = String(rows(link)[0]?.project_id || '');
  if (on && !(await shownProjects([on], rows(link)[0]?.agency_site_id, true).catch(() => [on])).length) return false;   // builder 954: that project was deleted, and its steps with it
  const host = String(rows(old)[0]?.host || rows(conn)[0]?.domain || '');
  const l = rows(link)[0];
  if (!host || !l?.project_id || !l?.agency_site_id) return false;
  const [{ studioDay }, { dayWords, LONG_DAY }, { plusDays }] = await Promise.all([import('./studio_clock.ts'), import('./day_in.ts'), import('./special_dates.ts')]);
  const [had, day] = await Promise.all([
    svc(`presence_tasks?project_id=eq.${l.project_id}&source=eq.move_old_host&select=id&limit=1`).catch(() => null),
    studioDay(String(l.agency_site_id), nowIso),   // builder item 735: the day it went live, and the to-do's, are the studio's
  ]);
  if (rows(had).length) return false;
  const { platformName, OLD_HOST_KEEP_DAYS } = await import('./old_addresses.ts');
  const company = platformName(rows(old)[0]?.facts?.platform);
  const name = String(rows(ident)[0]?.business_name || '').trim();
  const due = plusDays(day, OLD_HOST_KEEP_DAYS);
  const w = await svc('presence_tasks', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
    site_id: l.agency_site_id, project_id: l.project_id, status: 'todo', priority: 'normal', client_visible: false, client_action_required: false, sort_order: 900, due_date: due, source: 'move_old_host',
    title: `Cancel ${name ? name + '’s' : 'the'} old website plan${company ? ' at ' + company : ''}`.slice(0, 200),
    detail: `${domain} went live here on ${dayWords(day, null, LONG_DAY)}, and the old site at ${host} stayed paid for ${OLD_HOST_KEEP_DAYS} days as the way back. Keep the domain itself, and check first that their email and the domain's records don't live with the old plan.`.slice(0, 1000),
  }) }).catch(() => null);
  return !!w?.ok;
}

/** Pure: the extra names on the site, without the main name and its www. twin (item 174). */
export function forwardsOf(aliases: string[], main: string | null): string[] {
  const m = String(main || '').toLowerCase();
  const own = new Set([m, m.startsWith('www.') ? m.slice(4) : `www.${m}`]);
  return [...new Set((aliases || []).map((a) => String(a || '').toLowerCase()).filter((a) => a && !own.has(a)))].sort();
}

// ── forwarding an old name (finding 12) ──
/** Pure: the domain-level rules that send each kept name to the main one, path kept, for
 *  both http and https. The main name and its www. twin are Netlify's own business. */
export function forwardingRules(aliases: string[], primary: string | null): string {
  const p = String(primary || '').toLowerCase().trim();
  if (!p) return '';
  const own = new Set([p, p.startsWith('www.') ? p.slice(4) : `www.${p}`]);
  const names = [...new Set((aliases || []).map((a) => String(a || '').toLowerCase().trim()).filter((a) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(a) && !own.has(a)))];
  return names.flatMap((a) => [`https://${a}/* https://${p}/:splat 301!`, `http://${a}/* https://${p}/:splat 301!`]).join('\n');
}
/** Pure: the site's _redirects with the forwarding rules on top (Netlify reads it top down,
 *  so a path rule never catches a forwarded name first). */
export function withForwarding(redirects: string, aliases: string[], primary: string | null): string {
  const rules = forwardingRules(aliases, primary);
  if (!rules) return redirects;
  return `# old addresses, sent on to ${String(primary).toLowerCase()} (domain changes keep them working)\n${rules}\n${redirects || ''}`;
}

// ── the client's email records (finding 14) ──
export interface DomainMail { domain: string; mx: string[]; saved_at: string; gone_alerted_at?: string | null; words?: string }   // words: builder item 363
/** Pure: compare the email records saved for a domain with what answers now. `alert` is true
 *  once, when saved records have vanished; `next` is what to keep (null: nothing to write). */
export function mailWatch(saved: DomainMail | null, domain: string, nowMx: string[], nowIso: string): { alert: boolean; next: DomainMail | null } {
  const mx = [...new Set(nowMx.map((v) => String(v).toLowerCase()))].sort();
  if (!saved || saved.domain !== domain) return { alert: false, next: mx.length ? { domain, mx, saved_at: nowIso, gone_alerted_at: null } : null };
  if (mx.length) {
    const same = mx.join('|') === [...saved.mx].sort().join('|');
    return { alert: false, next: same && !saved.gone_alerted_at ? null : { domain, mx, saved_at: nowIso, gone_alerted_at: null } };   // changed on purpose, or came back
  }
  if (!saved.mx.length || saved.gone_alerted_at) return { alert: false, next: null };   // nothing to lose, or already told
  return { alert: true, next: { ...saved, gone_alerted_at: nowIso } };
}
