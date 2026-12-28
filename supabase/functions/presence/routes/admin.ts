// ── /admin/* — operator surface (M6) ─────────────────────────────────────────
// Staff-only (enforced in index.ts before dispatch). Operates on ANY site by
// id. Deploy ids and error_text ARE allowed here — this is the operator view;
// raw Netlify responses still never pass through untranslated.
//
// Every mutating action writes exactly one provenance event (M6 §5).
// Publishing actions run the ONE pipeline exported by routes/publish.ts —
// force publish, retry and snapshot-restore are the same path with a staff
// actor, never a second renderer or deploy route.
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { plusDays } from '../lib/special_dates.ts';   // builder item 744
import { json } from '../../_shared/http.ts';
import { mustRows, svc } from '../lib/db.ts';
import { lacksColumn } from '../agency/auth.ts';   // builder 783b
import { estimateUsageCostUsd } from '../commerce/pricing.ts';
import { findClientByEmail, createAuthUser, createContactAndClient, deleteAuthUser, generateSetPasswordLink, sendEmail } from '../commerce/account.ts';
import { oldAddressOff, provisionForSignup } from '../commerce/provision.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { getTemplate } from '../lib/render.ts';
import { serializeDraft } from '../lib/serializer.ts';
import { validateSnapshot } from '../lib/manifest_validate.ts';
import { canTransition, allowedTransitions, isLifecycleState, PUBLISH_BLOCKED_STATES } from '../lib/lifecycle.ts';
import { runPipeline, handlePublish, CALM, republishForAddress } from './publish.ts';
import { runEvidence } from '../evidence/engine.ts';
import { runJudgment } from '../judgment/engine.ts';
import { runRecommendation } from '../recommendation/engine.ts';
import { runMoments } from '../moments/engine.ts';
import {
  netlifyConfigured, createSite, getSite, deleteSite, listDeploys,
  setCustomDomain, sslStatus, provisionSsl, restoreDeploy, deployState, setDomainAliases,
} from '../lib/netlify.ts';
import { computeReadiness } from './monitor.ts';
import { applyPlan } from './foundations.ts';
import { domainHealth, domainTruth, healthReached, twinName, dnsRecordsSure, lookupName, nameCheckFrom, netlifyAddresses, connectRecords, DOMAIN_WAIT } from '../lib/domain_health.ts';
import { connectTarget, hostingNameReady, claimHostingName, releaseHostingName } from '../lib/hosting_name.ts';   // builder item 550
import { byWhom, domainChangeEmail, tellOwnerAndStudio, afterResponse, escHtml, announceLiveOnce, forwardsOf } from '../lib/domain_notify.ts';
import { writeReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { rdapLookupDetailed, lookupPatch, whereToGo } from '../lib/rdap.ts';
import { notConnectedHere } from '../lib/domain_elsewhere.ts';   // builder item 944
import { rateAllow } from '../lib/ratelimit.ts';
import { describeEngine } from '../optimization/engine.ts';
import { computeHealthCenter, readRecentCrashes } from './system.ts';
import { inventory as connInventory, inventorySummary as connInventorySummary } from '../connected/inventory.ts';
import type { SiteRow } from '../lib/site.ts';
import { hostedName, SITE_COLS as SITE_ROW_COLS } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { Snapshot } from '../lib/render_types.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { aiMonth } from '../lib/studio_clock.ts';
import { requireFresh } from '../lib/fresh_code.ts';   // builder item 191

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const HOSTNAME_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const SITE_COLS = `${SITE_ROW_COLS},created_at,updated_at`;

async function loadSite(siteId: string): Promise<SiteRow & { created_at: string; updated_at: string } | null> {
  if (!UUID_RE.test(siteId)) return null;
  const r = await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`);
  return r.json?.[0] ?? null;
}

async function readBody(req: Request): Promise<any> {
  try { return await req.json(); } catch { return null; }
}

// ═══ 1. PROVISIONING — POST /admin/sites ════════════════════════════════════
// Idempotent end to end: rerunning repairs a partial run and never duplicates.
//   client exists → entitlement upsert → site row get-or-create →
//   Netlify site create-or-adopt (deterministic name) → verify → initial
//   draft (identity seeded from the client) → status 'ready' → provenance.
async function handleProvision(req: Request, principal: Principal, cors: Record<string, string>) {
  const body = await readBody(req);
  const clientId = String(body?.client_id || '');
  if (!UUID_RE.test(clientId)) return json({ error: 'bad_request', message: 'client_id (uuid) is required.' }, 400, cors);
  const templateSlug = String(body?.template_slug || 'restaurant-classic');
  const templateVersion = String(body?.template_version || '1.0.0');
  if (!getTemplate(templateSlug, templateVersion)) {
    return json({ error: 'bad_request', message: `Unknown template ${templateSlug}@${templateVersion}.` }, 400, cors);
  }
  const entStatus = String(body?.entitlement_status || 'active');
  if (!['active', 'paused'].includes(entStatus)) return json({ error: 'bad_request', message: 'entitlement_status must be active or paused.' }, 400, cors);
  if (!netlifyConfigured()) return json({ error: 'hosting_unconfigured', message: 'Hosting is not configured on this environment (NETLIFY_AUTH_TOKEN missing).' }, 502, cors);

  // client must exist
  const cl = await svc(`clients?id=eq.${clientId}&select=id,name&limit=1`);
  const client = cl.json?.[0];
  if (!client) return json({ error: 'not_found', message: 'No client with that id.' }, 404, cors);

  // entitlement upsert (unique client_id+product)
  const ent = await svc('presence_entitlements?on_conflict=client_id,product', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ client_id: clientId, product: 'presence', status: entStatus, actor: principal.userId }),
  });
  if (!ent.ok) return json({ error: 'provision_failed', message: 'Could not set up the Presence entitlement.' }, 502, cors);

  // site row get-or-create (unique client_id = the duplicate guard)
  let site = (await svc(`presence_sites?client_id=eq.${clientId}&select=${SITE_COLS}&limit=1`)).json?.[0];
  let created = false;
  if (site && site.status === 'deleting') {
    return json({ error: 'conflict', message: 'This client’s previous site is being deleted. Wait for deletion to finish before provisioning again.' }, 409, cors);
  }
  if (!site) {
    const ins = await svc('presence_sites', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ client_id: clientId, template_slug: templateSlug, template_version: templateVersion, status: 'provisioning' }),
    });
    if (ins.status === 409) { // lost a race with a concurrent provision — adopt
      site = (await svc(`presence_sites?client_id=eq.${clientId}&select=${SITE_COLS}&limit=1`)).json?.[0];
    } else if (!ins.ok || !ins.json?.[0]) {
      return json({ error: 'provision_failed', message: 'Could not create the site record.' }, 502, cors);
    } else { site = ins.json[0]; created = true; }
  }

  // Netlify site: adopt existing, repair a dangling id, or create fresh —
  // the deterministic name makes reruns converge instead of duplicating
  const desiredName = hostedName(site.id);
  let netlifyId = site.netlify_site_id as string | null;
  if (netlifyId) {
    const found = await getSite(netlifyId);
    if (!found.ok && found.status === 404) netlifyId = null; // deleted on Netlify's side → recreate
    else if (!found.ok) return json({ error: 'provision_failed', message: 'Hosting provider lookup failed — try again in a minute.' }, 502, cors);
  }
  if (!netlifyId) {
    // only a first-time provision walks draft → provisioning; repairing the
    // hosting of an already-ready/live/paused site must never disturb its
    // lifecycle state (the repair is transient, the site's state is not)
    if (site.status === 'draft') {
      await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'provisioning' }) });
      site.status = 'provisioning';
    }
    const made = await createSite(desiredName);
    if (made.ok && made.site) netlifyId = made.site.id;
    else if (made.status === 422) {
      // name taken — by our own previous partial run, ideally
      const adopt = await getSite(`${desiredName}.netlify.app`);
      if (adopt.ok && adopt.site) netlifyId = adopt.site.id;
      else return json({ error: 'provision_failed', message: 'The hosting name is taken by another account — contact support.' }, 502, cors);
    } else {
      if (site.status === 'provisioning') { // roll a FIRST-TIME provision back cleanly; repairs keep their state
        await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'draft' }) });
      }
      return json({ error: 'provision_failed', message: 'Hosting site creation failed — nothing was left half-made; rerun provisioning.' }, 502, cors);
    }
    await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ netlify_site_id: netlifyId }) });
  }

  // verify it exists (the provisioning postcondition)
  const verify = await getSite(netlifyId!);
  if (!verify.ok || !verify.site) return json({ error: 'provision_failed', message: 'Hosting site did not verify after creation — rerun provisioning.' }, 502, cors);

  // initial draft: identity singleton seeded from the client (create-only)
  const haveIdentity = await svc(`presence_identity?site_id=eq.${site.id}&select=site_id&limit=1`);
  if (!Array.isArray(haveIdentity.json) || haveIdentity.json.length === 0) {
    await svc('presence_identity', { method: 'POST', body: JSON.stringify({ site_id: site.id, business_name: String(client.name || '').slice(0, 120) }) });
  }

  // draft/provisioning → ready (never touch live/paused/archived on rerun)
  if (site.status === 'draft' || site.status === 'provisioning') {
    await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'ready' }) });
    site.status = 'ready';
  }

  if (created || !site.netlify_site_id) {
    await writeChangeEvent({ siteId: site.id, entityType: 'site', entityId: site.id, action: 'create', summary: 'Provisioned website hosting', principal, provenance: 'human' });
  }

  return json({
    data: {
      site_id: site.id, status: site.status, template: `${site.template_slug}@${site.template_version}`,
      netlify_site_id: netlifyId, netlify_url: `https://${verify.site.default_domain}`,
      already_existed: !created,
    },
  }, created ? 201 : 200, cors);
}

// ═══ 2. LIST / DETAIL ════════════════════════════════════════════════════════
async function handleList(cors: Record<string, string>) {
  const r = await svc(`presence_sites?select=${SITE_COLS},clients(name,email)&order=created_at.desc&limit=200`);
  const rows = Array.isArray(r.json) ? r.json : [];
  return json({
    data: rows.map((s: any) => ({
      id: s.id, client: s.clients?.name ?? null, client_email: s.clients?.email ?? null,
      status: s.status, template: `${s.template_slug}@${s.template_version}`,
      custom_domain: s.custom_domain, netlify_site_id: s.netlify_site_id,
      last_published_at: s.last_published_at, created_at: s.created_at,
    })),
  }, 200, cors);
}

// ═══ 3. DOMAIN OPERATIONS ═════════════════════════════════════════════════════
// DNS and the padlock are checked by lib/domain_health.ts, shared with the daily
// domain watch (commerce/lifecycle.ts) since the Nov 2026 review (item 134).
const domainStatus = domainHealth;

/** Item 162 (review domains findings 6 and 7): where the client goes to add records (the
 *  company that runs the DNS) and to renew (the seller), by name, with each one's sign-in
 *  page. A domain never looked up is looked up now, while the client reads the steps,
 *  instead of after the next daily check. */
async function domainFacts(site: SiteRow) {
  const r = await svc(`presence_sites?id=eq.${site.id}&select=domain_registered_name,domain_registrar,domain_dns_host,domain_lookup_status&limit=1`).catch(() => ({ json: [] as unknown[] }));
  let row = ((Array.isArray(r.json) && r.json[0]) || {}) as { domain_registered_name?: string | null; domain_registrar?: string | null; domain_dns_host?: string | null; domain_lookup_status?: string | null };
  if (site.custom_domain && !row.domain_lookup_status) {
    const patch = lookupPatch(await rdapLookupDetailed(site.custom_domain));
    await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => null);
    row = { ...row, ...(patch as typeof row) };
  }
  return { registered: row.domain_registered_name || null, provider: whereToGo(row.domain_registrar, row.domain_dns_host) };
}

/** GET /foundations/domain/lookup?name= — the client typed a domain: who sold it, who runs
 *  its records, and each one's steps, before anything is attached (finding 7). */
export async function handleDomainLookup(req: Request, site: SiteRow, cors: Record<string, string>) {
  const name = String(new URL(req.url).searchParams.get('name') || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  if (!HOSTNAME_RE.test(name)) return json({ error: 'bad_request', message: 'That doesn’t look like a domain name yet.' }, 400, cors);
  if (!(await rateAllow(`domlookup:${site.id}`, 40, 600))) return json({ error: 'rate_limited', message: 'Too many lookups just now. Try again in a few minutes.' }, 429, cors);
  const look = await rdapLookupDetailed(name);
  if (look.status !== 'ok') return json({ data: { name, found: look.status === 'not_found' ? false : null } }, 200, cors);
  return json({ data: { name, found: true, registered_name: look.name, ...whereToGo(look.info.registrar, look.facts.dns_host) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** Pure: the last few domain changes in the owner's words (item 163, review domains finding 11:
 *  the history was written and never shown), newest first. */
export function domainChanges(events: Array<{ summary?: string; actor_kind?: string; created_at?: string }>): Array<{ at: string; words: string }> {
  const who = (k?: string) => k === 'system' ? 'automatically' : k === 'operator' || k === 'staff' ? 'by your studio' : 'by someone on your account';
  return (events || []).filter((e) => e && e.created_at && e.summary).slice(0, 3).map((e) => ({ at: String(e.created_at), words: `${e.summary}, ${who(e.actor_kind)}` }));
}
/** Item 163 (finding 14): the domain's email records as they are when it's attached, so the
 *  daily check can say so if they vanish. The registered name isn't known yet: www. is dropped. */
async function saveMailBaseline(siteId: string, domain: string, nowIso: string) {
  const bare = domain.startsWith('www.') ? domain.slice(4) : domain;
  const mx = await dnsRecordsSure(bare, 'MX');
  if (mx === null) return;   // couldn't ask: the daily check takes the first picture instead
  await writeReservedJson(siteId, RESERVED_NAMES.domainMail, { domain: bare, mx: [...new Set(mx)].sort(), saved_at: nowIso, gone_alerted_at: null }, 'system');
}

/** POST | DELETE /foundations/domain/forward {domain} — item 174 (Namecheap's and Squarespace's
 *  plain redirect form): another domain the client owns sends its visitors to this site's main
 *  name, page for page, from the next publish (the rules item 163 writes at publish). It's kept
 *  on the site as an extra name. The site's current list is read first; when it can't be read,
 *  nothing is written, so a hiccup never wipes the forwards already there. */
export async function handleDomainForward(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (site.edition === 'monitor') return notConnectedHere(cors);
  if (!site.netlify_site_id) return json({ error: 'not_provisioned', message: 'This site isn’t set up for hosting yet.' }, 409, cors);
  if (!site.custom_domain) return json({ error: 'no_domain', message: 'Connect the main domain first: forwarding sends visitors to it.' }, 409, cors);
  const body = await readBody(req);
  const domain = String(body?.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  if (!HOSTNAME_RE.test(domain)) return json({ error: 'bad_request', message: 'That doesn’t look like a domain name, like oldname.com.' }, 400, cors);
  const main = site.custom_domain.toLowerCase();
  if (forwardsOf([domain], main).length === 0) return json({ error: 'is_main', message: 'That’s already this site’s main name.' }, 409, cors);
  const names = [...new Set([domain, twinName(domain, null)].filter(Boolean) as string[])];
  const nf = await getSite(site.netlify_site_id).catch(() => null);
  if (!nf || !nf.ok || !nf.site) return json({ error: 'read_failed', message: 'We couldn’t read this site’s domains just now. Try again in a minute.' }, 502, cors);
  const before = (nf.site.domain_aliases || []).map((a) => a.toLowerCase());
  const who = { id: site.id, client_id: (site as { client_id?: string | null }).client_id || null };
  if (method === 'POST') {
    const taken = await svc(`presence_sites?custom_domain=in.(${names.map(encodeURIComponent).join(',')})&id=neq.${site.id}&select=id,custom_domain&limit=5`)
      .then((r) => (Array.isArray(r.json) ? r.json as Array<{ id?: string; custom_domain?: string | null }> : []).some((x) => x.id !== site.id && names.includes(String(x.custom_domain || '').toLowerCase()))).catch(() => false);
    if (taken) return json({ error: 'taken_here', message: 'That domain is the main name of another website here. Remove it there first.' }, 409, cors);
    const next = [...new Set([...before, ...names])];
    const set = await setDomainAliases(site.netlify_site_id, next);
    if (!set.ok) { console.warn(`[domain] forward add refused for site ${site.id}: ${set.error || 'unknown'}`); return json({ error: 'domain_failed', message: 'That domain couldn’t be added. It may still be connected to a website somewhere else: remove it there first, or ask your studio.' }, 502, cors); }
    await provisionSsl(site.netlify_site_id).catch(() => null);   // the padlock covers the new name too
    await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'create', summary: `Added ${domain}, which forwards to ${main}`, principal, provenance: 'human' });
    await afterResponse(tellOwnerAndStudio(who, domainChangeEmail('forward_added', { domain, old: main, by: byWhom(principal) }), 'domain-forward'));
    return json({ data: { forwards: forwardsOf(next, main) } }, 200, cors);
  }
  if (!before.some((a) => names.includes(a))) return json({ error: 'not_found', message: 'That domain doesn’t forward here.' }, 404, cors);
  const next = before.filter((a) => !names.includes(a));
  const set = await setDomainAliases(site.netlify_site_id, next);
  if (!set.ok) { console.warn(`[domain] forward remove failed for site ${site.id}: ${set.error || 'unknown'}`); return json({ error: 'domain_failed', message: 'That didn’t go through just now. Try again in a minute.' }, 502, cors); }
  await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'delete', summary: `Stopped ${domain} forwarding to ${main}`, principal, provenance: 'human' });
  await afterResponse(tellOwnerAndStudio(who, domainChangeEmail('forward_stopped', { domain, old: main, by: byWhom(principal) }), 'domain-forward'));
  return json({ data: { forwards: forwardsOf(next, main) } }, 200, cors);
}

export async function handleDomain(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (method === 'GET') return json({ data: await domainSheetRead(site) }, 200, cors);
  return handleDomainWrite(req, method, site, principal, cors);
}

/** Pure: the client portal's domain card (Nov 12 review, finding 22), from the sheet's read.
 *  Only what the client needs: is it live, which records are still to add, where, and how long. */
export function clientDomainCard(d: Record<string, unknown>): Record<string, unknown> {
  if (!d || !d.custom_domain) return { domain: null };
  const names = (Array.isArray(d.names) ? d.names : []) as Array<{ name: string; points: boolean }>;
  const points = new Map(names.map((n) => [n.name, n.points]));
  const recs = (Array.isArray(d.records) ? d.records : []) as Array<{ type: string; host: string; name: string; value: string }>;
  const todo = recs.filter((r) => points.get(r.name) !== true).map((r) => ({ type: r.type, host: r.host, value: r.value }));
  const left = (Array.isArray(d.checklist) ? d.checklist as Array<{ ok: boolean; words: string }> : []).filter((c) => c && !c.ok).map((c) => String(c.words || ''));
  const state = d.health === 'ok' ? (!Array.isArray(d.checklist) ? 'unchecked' : d.all_ok === true ? 'live' : 'left')
    : todo.length ? 'records' : d.health === 'ssl_pending' ? 'padlock' : 'records';
  const at = ((d.provider as { records_at?: { company?: string; sign_in?: string } } | null)?.records_at) || null;
  return { domain: d.custom_domain, state, records: state === 'records' ? (todo.length ? todo : recs.map((r) => ({ type: r.type, host: r.host, value: r.value }))) : [], left,
    where: at && at.company ? { company: at.company, sign_in: at.sign_in || '' } : null, wait: DOMAIN_WAIT };
}
/** GET /client/domain: the same live check the Domain sheet runs, cut down for the portal.
 *  Opening it IS the check, so the card's Check button just asks again. */
export async function handleClientDomain(site: SiteRow, cors: Record<string, string>) {
  if (site.edition === 'monitor' || !site.custom_domain || !site.netlify_site_id) return json({ data: { domain: null } }, 200, cors);   // builder item 944: on its own host there is nothing here to add
  if (await import('../lib/portal_closing.ts').then((m) => m.workEnded(site))) return json({ data: { domain: null } }, 200, cors);   // builder item 1084: nor for somebody whose work with the studio has ended
  return json({ data: clientDomainCard(await domainSheetRead(site) as Record<string, unknown>) }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** Everything the Domain sheet shows about the domain, from one round of questions. */
async function domainSheetRead(site: SiteRow) {
  {
    // Nov 12 review, finding 25: one open asks each thing once. The hosting company used to be
    // asked for the site three times and the padlock twice, and the domain was looked up twice.
    const away = site.edition === 'monitor';   // builder item 944: on its own host, so no records and no hosting of ours to ask
    const hosted = !away && !!(site.custom_domain && site.netlify_site_id);
    const [facts, changes, nfs, ssl] = await Promise.all([
      site.custom_domain && !away ? domainFacts(site) : Promise.resolve({ registered: null, provider: null }),
      svc(`presence_change_events?site_id=eq.${site.id}&entity_type=eq.domain&select=summary,actor_kind,created_at&order=created_at.desc&limit=3`).then((r) => domainChanges(Array.isArray(r.json) ? r.json : [])).catch(() => []),
      hosted ? getSite(site.netlify_site_id!).catch(() => null) : Promise.resolve(null),
      hosted ? sslStatus(site.netlify_site_id!).catch(() => null) : Promise.resolve(null),
    ]);
    if (away) return { custom_domain: null, hosted_elsewhere: true, provider: null, changes, forwards: [] };
    if (!hosted || !site.custom_domain) return { ...(await domainStatus(site)), provider: facts.provider, changes, forwards: [] };
    const target = nfs && nfs.ok && nfs.site ? nfs.site.default_domain.toLowerCase() : null;
    // item 174: the other domains that send visitors here (kept on the site as extra names)
    const forwards = forwardsOf(nfs && nfs.ok && nfs.site ? nfs.site.domain_aliases || [] : [], site.custom_domain);
    // the registered name the lookup found tells "www." twins from sub-names (shop.example.com has none)
    const main = site.custom_domain.toLowerCase();
    const twin = twinName(main, facts.registered);
    const asked = [main, ...(twin ? [twin] : []), ...forwards];
    const [looked, ours] = await Promise.all([Promise.all(asked.map((n) => lookupName(n))), netlifyAddresses(target)]);   // item 265: every Netlify address counts
    const hosting = await hostingNameReady(site.id);   // builder item 550: the site's name on the studio's domain, once it is ready
    const checks = asked.map((n, i) => nameCheckFrom(n, target, looked[i].cnames, looked[i].aRecords, ours, hosting));
    const names = checks.slice(0, twin ? 2 : 1);
    const read = { nf: nfs, ssl, lookups: looked[0], names };
    const recordsSt = await domainStatus(site, read);
    // builder item 465 (Nov 29 review, back office finding 4): the page is compared whatever the
    // records say. Behind a proxy such as Cloudflare's the records are the proxy's addresses, so
    // the records test alone said "doesn't point at the site yet" for good, though the domain
    // showed our latest page. A name whose own page matches ours points here (the "www." twin's
    // page is compared too), and a main name that does counts as pointing here, through a proxy.
    const truth = await domainTruth({ id: site.id, custom_domain: site.custom_domain, netlify_site_id: site.netlify_site_id! }, facts.registered, read).catch(() => null);
    const st = truth ? healthReached(recordsSt, truth.names) : recordsSt;
    // finding 19: the records to add, as the provider's form wants them (a sub-name gets one)
    const records = connectRecords(main, facts.registered, connectTarget(hosting, target));
    // finding 20: a forwarded domain says "waiting" until a check sees its records, and shows them
    const forward_checks = checks.slice(names.length).map((c) => ({ name: c.name, points: c.points, records: c.points ? [] : connectRecords(c.name, null, connectTarget(hosting, target)).records.filter((r) => r.name === c.name) }));
    // finding 21: both names, so "nothing for you to do" is only said when it's true (item 465: a
    // name reached through a proxy is one of them)
    const more = { provider: facts.provider, changes, forwards, forward_checks, names: truth ? truth.names : names, records: records.records, shape: records.kind, wait: DOMAIN_WAIT };
    // review finding 4 (item 134): the padlock used to be asked for once, when the domain was
    // attached and before the client had changed anything. "Check if it's ready" asks again
    // whenever the records are right and the padlock still isn't on (Netlify: safe to repeat).
    if (st.health === 'ssl_pending') await provisionSsl(site.netlify_site_id!).catch(() => null);
    // item 134 (review findings 3 and 5): "live and secure" only when both names point here,
    // nothing old is left over, the padlock covers both, and the domain shows OUR latest site
    if (st.health === 'ok') {
      // item 164 (finding 13): the first time every check passes, the owner and the studio hear it's live
      if (truth && truth.all_ok) await afterResponse(announceLiveOnce({ id: site.id, client_id: (site as { client_id?: string | null }).client_id || null }, site.custom_domain, new Date().toISOString()));
      if (truth) return { ...st, ...more, serving: truth.serving, checklist: truth.checklist, all_ok: truth.all_ok };
      // Nov 12 review, finding 16: the checks couldn't run (the hosting company was slow, say). The
      // page used to read a missing checklist as "everything passed"; now it is told, and says so
      return { ...st, ...more, check_failed: true };
    }
    return { ...st, ...more };
  }
}

/** Builder item 523: after the main address changed, the live version goes up again with it
 *  (routes/publish.ts republishForAddress). When it can't (publishing locked, a publish already on
 *  its way, a failure), Publish shows the change as waiting, so the log line is all that's needed. */
async function republishSoon(siteId: string, principal: Principal): Promise<void> {
  const r = await republishForAddress(siteId, principal).catch((e) => ({ status: 'refused' as const, why: String(e).slice(0, 120) }));
  if (r.status === 'refused') console.warn(`[domain] site ${siteId}: the new address waits for a publish (${r.why || 'refused'})`);
}

async function handleDomainWrite(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (site.edition === 'monitor') return notConnectedHere(cors);   // builder item 944
  if (!site.netlify_site_id) return json({ error: 'not_provisioned', message: 'Provision hosting for this site before managing domains.' }, 409, cors);

  if (method === 'POST') {
    const body = await readBody(req);
    const domain = String(body?.domain || '').trim().toLowerCase();
    if (!HOSTNAME_RE.test(domain)) return json({ error: 'bad_request', message: 'That doesn’t look like a valid domain name (e.g. www.restaurant.com).' }, 400, cors);
    const who = { id: site.id, client_id: (site as { client_id?: string | null }).client_id || null };
    // item 163 (review domains finding 21): a name already on another of our sites is said plainly
    // (it used to fail later with the hosting company's words), and the studio is told
    const names = [...new Set([domain, twinName(domain, null)].filter(Boolean) as string[])];
    const taken = await svc(`presence_sites?custom_domain=in.(${names.map(encodeURIComponent).join(',')})&id=neq.${site.id}&select=id,custom_domain&limit=5`)
      .then((r) => (Array.isArray(r.json) ? r.json as Array<{ id?: string; custom_domain?: string | null }> : []).some((x) => x.id !== site.id && names.includes(String(x.custom_domain || '').toLowerCase()))).catch(() => false);
    if (taken) {
      await afterResponse(tellOwnerAndStudio(who, { subject: `${domain} is already connected to another website`,
        html: `<p>Someone tried to connect <strong>${escHtml(domain)}</strong> to a website you look after, but it is already connected to another of your websites.</p><p>If it belongs on the new one, remove it from the other site first.</p>` }, 'domain-taken', { studioOnly: true }));
      return json({ error: 'taken_here', message: 'That domain is already connected to another website here. Your studio has been told, and can move it if it belongs on this one.' }, 409, cors);
    }
    // item 163 (finding 12): changing the domain can keep the old name working, sent on to the new one
    const old = site.custom_domain && site.custom_domain.toLowerCase() !== domain ? site.custom_domain.toLowerCase() : null;
    // item 174 (Squarespace's "Use www"): the main name's own twin is a switch, not a change; the
    // host sends the other one to it by itself, so nothing is kept or forwarded
    const mainSwitch = !!old && twinName(old, null) === domain;
    const keepOld = !!old && !mainSwitch && body?.keep_old === true;
    const set = await setCustomDomain(site.netlify_site_id, domain);
    // item 164 (review domains finding 18): the hosting company's own words stay in the log, not on the client's screen
    if (!set.ok) { console.warn(`[domain] attach refused for site ${site.id}: ${set.error || 'unknown'}`); return json({ error: 'domain_failed', message: 'That domain couldn’t be connected. It may still be connected to a website somewhere else: remove it there first, or ask your studio.' }, 502, cors); }
    const aliasesBefore = (set.site?.domain_aliases || []).map((a) => a.toLowerCase());
    let aliasesChanged = false;
    if (old || aliasesBefore.length) {
      const before = aliasesBefore;
      const isNew = new Set(names);   // the new name (and its www. twin) is the main one now, never also an extra
      const kept = before.filter((a) => !isNew.has(a));
      const next = keepOld ? [...new Set([...kept, old!, ...(twinName(old!, null) ? [twinName(old!, null)!] : [])])] : kept;
      if (next.join('|') !== before.join('|')) aliasesChanged = (await setDomainAliases(site.netlify_site_id, next).catch(() => ({ ok: false }))).ok;
    }
    // Round eight, review 06 #10: the site must remember its domain, or every clean-up believes
    // nothing points here (lib/hosting_guard.ts) and may delete the hosting under it. A save that
    // didn't go puts the host back as it was, and says so.
    const remembered = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ custom_domain: domain }) }).catch(() => null);
    if (!remembered || !remembered.ok) {
      await setCustomDomain(site.netlify_site_id, site.custom_domain || null).catch(() => null);
      if (aliasesChanged) await setDomainAliases(site.netlify_site_id, aliasesBefore).catch(() => null);
      return json({ error: 'not_saved', message: 'The domain couldn’t be saved on the site just now, so it isn’t connected. Please try again in a moment.' }, 502, cors);
    }
    await provisionSsl(site.netlify_site_id); // kick cert issuance; DNS may still be pending — safe to repeat
    // builder item 550: the site's name on the studio's domain is held on its host and its record written
    // before the client is told to point anything at it; if it can't be, they get today's records
    const hostingReady = await claimHostingName(site, set.site?.default_domain || null, principal.email || 'studio').catch(() => '');
    await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: old ? 'update' : 'create',
      summary: mainSwitch ? `Made ${domain} the main name (${old} sends visitors there)` : old ? `Changed domain from ${old} to ${domain}${keepOld ? ` (${old} forwards)` : ''}` : `Attached domain ${domain}`, principal, provenance: 'human' });
    await saveMailBaseline(site.id, domain, new Date().toISOString()).catch(() => null);   // finding 14
    // builder item 523: every page names its address for Google, so the live version goes up again with this one
    await afterResponse(republishSoon(site.id, principal));
    // finding 11: the owner and the studio hear about every attach and change
    // Nov 12 review, finding 22: the email carries the records, the company that keeps them and a
    // link back to Check. The new name is looked up now (after the answer has gone), which also
    // replaces the old name's facts on the site.
    const hostName = set.site?.default_domain || null;
    await afterResponse((async () => {
      let where: { company?: string; sign_in?: string } | null = null; let registered: string | null = null;
      if (!mainSwitch) {
        const look = await rdapLookupDetailed(domain).catch(() => null);
        if (look) {
          await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify(lookupPatch(look)) }).catch(() => null);
          if (look.status === 'ok') { registered = look.name; where = whereToGo(look.info.registrar, look.facts.dns_host).records_at || null; }
        }
      }
      const base = appBase();
      await tellOwnerAndStudio(who, domainChangeEmail(mainSwitch ? 'main' : old ? 'changed' : 'attached', { domain, old, forwarded: keepOld, by: byWhom(principal),
        records: mainSwitch || body?.bought === true ? [] : connectRecords(domain, registered, connectTarget(hostingReady, hostName)).records, recordsAt: where?.company || null, signIn: where?.sign_in || null, link: `${base}/presence.html#domain` }),
        mainSwitch ? 'domain-main' : old ? 'domain-changed' : 'domain-attached');
    })());
    return json({ data: { ...(await domainStatus({ id: site.id, custom_domain: domain, netlify_site_id: site.netlify_site_id })), forwarding: keepOld ? old : null } }, 200, cors);
  }

  if (method === 'DELETE') {
    if (!site.custom_domain) return json({ error: 'not_found', message: 'This site has no custom domain to remove.' }, 404, cors);
    // item 163 (review domains finding 11): taking a live site off its address was one plain yes
    // away; now the name is typed back, here as well as on the page
    const body = await readBody(req);
    const typed = String(body?.confirm || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
    if (typed !== site.custom_domain.toLowerCase()) return json({ error: 'confirm_needed', message: `To remove it, type ${site.custom_domain} exactly.` }, 400, cors);
    // item 191: and a fresh code (their app's, or one we email them); the owner is told below, as since item 163
    const fresh = await requireFresh(principal, body, 'domain_remove', site.custom_domain, cors);
    if (fresh instanceof Response) return fresh;
    const removed = await setCustomDomain(site.netlify_site_id, null);
    if (!removed.ok) { console.warn(`[domain] remove failed for site ${site.id}: ${removed.error || 'unknown'}`); return json({ error: 'domain_failed', message: 'The domain couldn’t be removed just now. Try again in a minute.' }, 502, cors); }
    // builder item 671 (review 22 #14): the site must forget the domain too, before anything else
    // goes, or the app shows a domain the host no longer serves. A save that didn't go puts the
    // host back as it was, and says so; the hosting name and the forwards stay as they were.
    const forgot = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ custom_domain: null }) }).catch(() => null);
    if (!forgot || !forgot.ok) {
      await setCustomDomain(site.netlify_site_id, site.custom_domain).catch(() => null);
      return json({ error: 'not_saved', message: 'The domain couldn’t be removed just now, so it is still connected. Please try again in a moment.' }, 502, cors);
    }
    // builder item 550: the site's hosting name goes with the domain, its record first (it stays held if that fails)
    await releaseHostingName(site, principal.email || 'studio').catch(() => false);
    if ((removed.site?.domain_aliases || []).length) await setDomainAliases(site.netlify_site_id, []).catch(() => null);   // nothing left to send them on to
    await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'delete', summary: `Removed domain ${site.custom_domain}`, principal, provenance: 'human' });
    await afterResponse(republishSoon(site.id, principal));   // builder item 523: the pages give the built-in address again
    await afterResponse(tellOwnerAndStudio({ id: site.id, client_id: (site as { client_id?: string | null }).client_id || null },
      domainChangeEmail('removed', { domain: site.custom_domain, by: byWhom(principal), builtIn: removed.site?.default_domain || null }), 'domain-removed'));
    return json({ data: { ok: true, message: 'Domain removed. Your site is still online at its built-in address.' } }, 200, cors);
  }
  return null;
}

// ═══ 4. LIFECYCLE — POST /admin/sites/:id/lifecycle ══════════════════════════
async function handleLifecycle(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const body = await readBody(req);
  const to = String(body?.to || '');
  if (!isLifecycleState(to)) return json({ error: 'bad_request', message: `Unknown state "${to}".` }, 400, cors);
  if (!canTransition(site.status, to)) {
    return json({
      error: 'invalid_transition',
      message: `A site can’t go from "${site.status}" to "${to}".`,
      allowed: allowedTransitions(site.status),
    }, 409, cors);
  }

  // side effect: entering 'deleting' removes the hosting site NOW; content,
  // snapshots and history stay in the database (business recovery per PDR)
  if (to === 'deleting' && site.netlify_site_id) {
    // builder item 534: never under a domain that still points at the hosting (a stranger could take the name)
    const { domainStillPointsHere, heldWords } = await import('../lib/hosting_guard.ts');
    const full = (await svc(`presence_sites?id=eq.${site.id}&select=custom_domain,domain_serving,domain_registered_name&limit=1`).catch(() => null))?.json?.[0] || {};
    const hold = await domainStillPointsHere({ ...full, netlify_site_id: site.netlify_site_id });
    if (hold.held) return json({ error: 'domain_points_here', message: heldWords(hold) }, 409, cors);
    // builder item 550: its name on the studio's domain goes first, record then hold, or the hosting stays
    if (!(await releaseHostingName(site).catch(() => false))) return json({ error: 'hosting_name', message: 'The site’s name on the studio’s domain couldn’t be let go yet, so the hosting stays. Retry in a minute.' }, 502, cors);
    const del = await deleteSite(site.netlify_site_id);
    if (!del.ok) return json({ error: 'delete_failed', message: 'Hosting teardown failed — the site was NOT transitioned. Retry. Detail (operator): ' + (del.error || 'unknown') }, 502, cors);
    await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ netlify_site_id: null, custom_domain: null }) });
  }

  const upd = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: to }) });
  if (!upd.ok) return json({ error: 'update_failed', message: 'Could not update the site state.' }, 502, cors);
  if (['paused', 'archived', 'deleting'].includes(to)) await (await import('../lib/update_wait.ts')).holdWaitingUpdates(site.id, 'site');   // builder item 925
  await writeChangeEvent({ siteId: site.id, entityType: 'site', entityId: site.id, action: 'update', summary: `Site status: ${site.status} → ${to}`, principal, provenance: 'human', fields: ['status'] });
  return json({ data: { status: to, previous: site.status } }, 200, cors);
}

// ═══ 5. PUBLISH OPERATIONS ════════════════════════════════════════════════════
async function handleAdminPublishes(site: SiteRow, cors: Record<string, string>) {
  // operator view: full records including error_text + deploy ids
  const r = await svc(`presence_publishes?site_id=eq.${site.id}&select=id,kind,status,change_summary,error_text,netlify_deploy_id,snapshot_id,actor_kind,created_at,completed_at&order=created_at.desc&limit=50`);
  const rows = Array.isArray(r.json) ? r.json : [];
  return json({
    data: rows.map((p: any) => ({
      ...p,
      duration_seconds: p.completed_at ? Math.round((new Date(p.completed_at).getTime() - new Date(p.created_at).getTime()) / 1000) : null,
    })),
  }, 200, cors);
}

async function handleRetry(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (PUBLISH_BLOCKED_STATES.includes(site.status)) return json({ error: 'lifecycle_blocked', message: `The site is ${site.status}; reactivate it before publishing.` }, 409, cors);
  const body = await readBody(req);
  let q = `presence_publishes?site_id=eq.${site.id}&status=eq.failed&select=id,kind,snapshot_id,change_summary,created_at&order=created_at.desc&limit=1`;
  if (body?.publish_id) {
    if (!UUID_RE.test(String(body.publish_id))) return json({ error: 'bad_request', message: 'publish_id must be a uuid.' }, 400, cors);
    q = `presence_publishes?id=eq.${body.publish_id}&site_id=eq.${site.id}&status=eq.failed&select=id,kind,snapshot_id,change_summary,created_at&limit=1`;
  }
  const rec = mustRows(await svc(q), 'the publish that failed')[0];
  if (!rec) return json({ error: 'not_found', message: 'No failed publish to retry for this site.' }, 404, cors);
  if (!rec.snapshot_id) return json({ error: 'not_restorable', message: 'That publish’s snapshot is no longer retained — run a fresh publish instead.' }, 410, cors);
  // builder item 964: it kept the whole site as it was then, so it goes out only while nothing newer is live
  if (mustRows(await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&created_at=gt.${encodeURIComponent(rec.created_at)}&select=id&limit=1`), 'what went live since').length) return json({ error: 'newer_live', message: 'Something newer went live after that publish failed, so sending it again would take the site back. Publish the site instead: that sends what the editor has now.' }, 409, cors);
  const s = mustRows(await svc(`presence_snapshots?id=eq.${rec.snapshot_id}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization`), 'the version that publish kept')[0];
  if (!s) return json({ error: 'not_restorable', message: 'That publish’s snapshot is no longer retained — run a fresh publish instead.' }, 410, cors);
  const snapshot: Snapshot = { content: s.content, content_contract_version: s.content_contract_version, template_slug: s.template_slug, template_version: s.template_version, created_at: s.created_at, dev_customization: s.dev_customization ?? null };
  return runPipeline(site, principal, rec.kind === 'restore' ? 'restore' : 'publish',
    { snapshot, snapshotId: rec.snapshot_id, mediaManifest: s.media_manifest || [] },
    `Retry: ${rec.change_summary || 'previous publish'}`, cors);
}

async function handleCancel(site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // only QUEUED publishes cancel — a deploying one is already at the host and
  // will complete or fail atomically (never a partial live site)
  const upd = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.queued`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'canceled', error_text: `canceled by operator ${principal.email || principal.userId || ''}`.trim(), completed_at: new Date().toISOString() }),
  });
  const rows = Array.isArray(upd.json) ? upd.json : [];
  if (!rows.length) return json({ error: 'nothing_queued', message: 'No queued publish to cancel (a deploy already in progress can’t be canceled — it completes or fails atomically).' }, 409, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'publish', entityId: rows[0].id, action: 'update', summary: 'Canceled a queued publish (operator)', principal, provenance: 'human', fields: ['status'] });
  return json({ data: { ok: true, canceled: rows.length } }, 200, cors);
}

async function handleRestoreSnapshot(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  if (PUBLISH_BLOCKED_STATES.includes(site.status)) return json({ error: 'lifecycle_blocked', message: `The site is ${site.status}; reactivate it before restoring.` }, 409, cors);
  const body = await readBody(req);
  const snapId = String(body?.snapshot_id || '');
  if (!UUID_RE.test(snapId)) return json({ error: 'bad_request', message: 'snapshot_id (uuid) is required.' }, 400, cors);
  const s = (await svc(`presence_snapshots?id=eq.${snapId}&site_id=eq.${site.id}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization`)).json?.[0];
  if (!s) return json({ error: 'not_found', message: 'No retained snapshot with that id for this site.' }, 404, cors);
  const snapshot: Snapshot = { content: s.content, content_contract_version: s.content_contract_version, template_slug: s.template_slug, template_version: s.template_version, created_at: s.created_at, dev_customization: s.dev_customization ?? null };
  const when = new Date(s.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return runPipeline(site, principal, 'restore', { snapshot, snapshotId: snapId, mediaManifest: s.media_manifest || [] }, `Operator restored the snapshot from ${when}`, cors);
}

// ═══ 6. MONITORING — GET /admin/sites/:id/health ═════════════════════════════
async function handleHealth(site: SiteRow, cors: Record<string, string>) {
  // hosting: connected = the Netlify site actually answers
  let hosting: any = { connected: false, message: 'No hosting attached — run provisioning.' };
  if (site.netlify_site_id) {
    const nf = await getSite(site.netlify_site_id);
    hosting = nf.ok && nf.site
      ? { connected: true, netlify_site_id: site.netlify_site_id, url: `https://${nf.site.default_domain}`, state: nf.site.state }
      : nf.status === 404
        ? { connected: false, netlify_site_id: site.netlify_site_id, message: 'HOSTING DISCONNECTED: the Netlify site no longer exists. Rerun provisioning to repair.' }
        : { connected: false, netlify_site_id: site.netlify_site_id, message: 'Hosting lookup failed (provider or token issue).' };
  }

  // publishing: last record, last success, in-flight, durations — operator detail
  const pubs = (await svc(`presence_publishes?site_id=eq.${site.id}&select=id,kind,status,error_text,netlify_deploy_id,created_at,completed_at&order=created_at.desc&limit=20`)).json ?? [];
  const last = pubs[0] ?? null;
  const lastSuccess = pubs.find((p: any) => p.status === 'live') ?? null;
  const inFlight = pubs.some((p: any) => p.status === 'queued' || p.status === 'deploying');
  const lastFailed = pubs.find((p: any) => p.status === 'failed') ?? null;
  const dur = (p: any) => (p && p.completed_at ? Math.round((new Date(p.completed_at).getTime() - new Date(p.created_at).getTime()) / 1000) : null);
  let currentDeployState: string | null = null;
  if (lastSuccess?.netlify_deploy_id) currentDeployState = await deployState(lastSuccess.netlify_deploy_id);

  // content: template + contract versions and live draft validation
  const t = getTemplate(site.template_slug, site.template_version);
  let draft: any = { blockers: null, warnings: null };
  if (t) {
    try {
      const { snapshot } = await serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: new Date().toISOString() });
      const v = validateSnapshot(snapshot, t.manifest);
      draft = { blockers: v.blockers.length, warnings: v.warnings.length };
    } catch { draft = { blockers: null, warnings: null, note: 'draft validation unavailable' }; }
  }
  const lastSnap = (await svc(`presence_snapshots?site_id=eq.${site.id}&select=content_contract_version,template_slug,template_version&order=created_at.desc&limit=1`)).json?.[0] ?? null;

  // media: count + MISSING detection (manifest paths whose object is gone)
  const media = (await svc(`presence_media?site_id=eq.${site.id}&deleted_at=is.null&select=id,storage_path&limit=200`)).json ?? [];
  const missing: string[] = [];
  for (const m of media.slice(0, 25)) { // bounded: health stays fast
    const head = await fetch(`${SB_URL}/storage/v1/object/authenticated/presence-media/${m.storage_path}`, {
      method: 'HEAD', headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
    });
    if (head.status === 400 || head.status === 404) missing.push(m.storage_path);
  }

  return json({
    data: {
      site: { id: site.id, status: site.status, created_at: (site as any).created_at, updated_at: (site as any).updated_at },
      hosting,
      domain: await domainStatus(site),
      publishing: {
        in_flight: inFlight,
        last_publish: last ? { id: last.id, kind: last.kind, status: last.status, at: last.created_at, duration_seconds: dur(last), deploy_id: last.netlify_deploy_id } : null,
        last_successful_publish: lastSuccess ? { id: lastSuccess.id, at: lastSuccess.created_at, duration_seconds: dur(lastSuccess), deploy_id: lastSuccess.netlify_deploy_id, current_deploy_state: currentDeployState } : null,
        last_error: lastFailed ? { id: lastFailed.id, at: lastFailed.created_at, error_text: lastFailed.error_text } : null,
        last_published_at: site.last_published_at,
      },
      content: {
        template: `${site.template_slug}@${site.template_version}`,
        content_contract_version: lastSnap?.content_contract_version ?? 1,
        last_snapshot_template: lastSnap ? `${lastSnap.template_slug}@${lastSnap.template_version}` : null,
        draft,
      },
      media: { count: media.length, checked: Math.min(media.length, 25), missing },
    },
  }, 200, cors);
}

// ═══ SC-2: scoped-access audit ledger (read) ════════════════════════════════
// Staff-only (proven in index.ts). Read-only view over the operator drill-in
// ledger. Filters: client (site_id), operator (user_id or email substring),
// outcome (allowed|denied), since/until (ISO date), limit. Deliberately NOT a
// dashboard — a plain, filterable, chronological trail for forensics.
async function handleScopedAccessAudit(req: Request, cors: Record<string, string>) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const parts: string[] = ['select=id,operator_user_id,operator_email,agency_id,client_site_id,client_name,route,method,outcome,reason,request_id,ip,user_agent,created_at'];

  const client = q.get('client') || '';
  if (client) { if (!UUID_RE.test(client)) return json({ error: 'bad_request', message: 'client must be a site uuid.' }, 400, cors); parts.push(`client_site_id=eq.${client}`); }

  const operator = q.get('operator') || '';
  if (operator) {
    if (UUID_RE.test(operator)) parts.push(`operator_user_id=eq.${operator}`);
    else parts.push(`operator_email=ilike.*${encodeURIComponent(operator.slice(0, 254))}*`);
  }

  const outcome = q.get('outcome') || '';
  if (outcome) { if (!['allowed', 'denied'].includes(outcome)) return json({ error: 'bad_request', message: 'outcome must be allowed or denied.' }, 400, cors); parts.push(`outcome=eq.${outcome}`); }

  const agency = q.get('agency') || '';
  if (agency) { if (!UUID_RE.test(agency)) return json({ error: 'bad_request', message: 'agency must be a uuid.' }, 400, cors); parts.push(`agency_id=eq.${agency}`); }

  const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(s);
  const since = q.get('since') || '';
  if (since) { if (!isIso(since)) return json({ error: 'bad_request', message: 'since must be an ISO date (YYYY-MM-DD).' }, 400, cors); parts.push(`created_at=gte.${encodeURIComponent(since)}`); }
  const until = q.get('until') || '';
  // builder item 744 (review L11 #18e): a bare day means the whole of that day, so before the next one
  if (until) { if (!isIso(until)) return json({ error: 'bad_request', message: 'until must be an ISO date (YYYY-MM-DD).' }, 400, cors); parts.push(/^\d{4}-\d{2}-\d{2}$/.test(until) ? `created_at=lt.${plusDays(until, 1)}` : `created_at=lte.${encodeURIComponent(until)}`); }

  const limit = Math.min(Math.max(parseInt(q.get('limit') || '100', 10) || 100, 1), 500);
  parts.push(`order=created_at.desc`, `limit=${limit}`);

  const r = await svc(`presence_scoped_access_events?${parts.join('&')}`);
  const rows = Array.isArray(r.json) ? r.json : [];
  const denied = rows.filter((x: any) => x.outcome === 'denied').length;
  return json({ data: { count: rows.length, denied, allowed: rows.length - denied, events: rows } }, 200, cors);
}

// ═══ AI cost view (operator-only; governance) ════════════════════════════════
// Turns the metered token rollup (presence_ai_usage) into an estimated dollar
// figure per client + a total, for the current period (?period=YYYY-MM to pick).
// Customers never see this (Law 13); it exists so the owner can watch AI spend.
async function handleAiUsage(req: Request, cors: Record<string, string>) {
  const url = new URL(req.url);
  const period = /^\d{4}-\d{2}$/.test(url.searchParams.get('period') || '') ? url.searchParams.get('period')! : aiMonth(new Date());
  const r = await svc(`presence_ai_usage?period=eq.${period}&select=client_id,generative_ops,assistive_ops,input_tokens,output_tokens,images,last_at&order=output_tokens.desc.nullslast&limit=1000`);
  const rows = Array.isArray(r.json) ? r.json : [];
  const clients = rows.map((x: any) => ({
    client_id: x.client_id, generative_ops: x.generative_ops || 0, assistive_ops: x.assistive_ops || 0,
    input_tokens: x.input_tokens || 0, output_tokens: x.output_tokens || 0, images: x.images || 0, last_at: x.last_at,
    estimated_usd: estimateUsageCostUsd([{ input_tokens: x.input_tokens, output_tokens: x.output_tokens, images: x.images }]).total_usd,
  }));
  const totals = estimateUsageCostUsd(rows.map((x: any) => ({ input_tokens: x.input_tokens, output_tokens: x.output_tokens, images: x.images })));
  return json({ data: {
    period, client_count: clients.length,
    totals: { generative_ops: rows.reduce((a: number, x: any) => a + (x.generative_ops || 0), 0), assistive_ops: rows.reduce((a: number, x: any) => a + (x.assistive_ops || 0), 0), input_tokens: rows.reduce((a: number, x: any) => a + (x.input_tokens || 0), 0), output_tokens: rows.reduce((a: number, x: any) => a + (x.output_tokens || 0), 0), images: rows.reduce((a: number, x: any) => a + (x.images || 0), 0), ...totals },
    note: 'Text-token + image estimate at listed model prices; verify against the provider’s pricing page. Image spend (text_usd/image_usd) is now included.',
    clients,
  } }, 200, cors);
}

// ═══ M13: AGENCY PROVISIONING — POST /admin/agencies ═════════════════════════
// Idempotent end to end (mirrors sql/connect-studio-workspace.sql): the agency
// is found by lower(name) — there is NO unique(name) constraint, so a paused
// row is reactivated and never duplicated. The owner reuses the ONE account +
// provisioning path (commerce/account + provisionForSignup) with hosting
// skipped — the agency's own workspace is 'presence' edition with no hosting
// attached (connect later). Rolls back only what THIS call created on failure.
async function handleAgencyProvision(req: Request, cors: Record<string, string>) {
  const b = await readBody(req);
  const name = String(b?.name || '').trim().slice(0, 160);
  const ownerEmail = String(b?.owner_email || '').toLowerCase().trim();
  if (!name || !ownerEmail.includes('@')) return json({ error: 'bad_request', message: 'A name and an owner email are needed.' }, 400, cors);

  // 1) agency by lower(name) — reactivate, never duplicate. UNQUOTED ilike with
  //    only the LIKE metachars escaped = case-insensitive equality: PostgREST
  //    parses simple vertical-filter values verbatim (quote-stripping exists only
  //    inside in.() lists and or=/and= trees), so a quoted pattern would send
  //    literal quote characters into the LIKE and never match anything.
  const pat = encodeURIComponent(name.replace(/([\\%_])/g, '\\$1'));
  const AG_COLS = 'id,name,status,seat_limit,client_limit,plan';
  // builder 783b: and its home, so a studio found again keeps the one it has (before APPLY-0610, without it)
  let found = await svc(`presence_agencies?name=ilike.${pat}&select=${AG_COLS},home_site_id&limit=1`);
  if (lacksColumn(found, 'home_site_id')) found = await svc(`presence_agencies?name=ilike.${pat}&select=${AG_COLS}&limit=1`);
  let agency = found.json?.[0];
  let createdAgency = false, reactivatedFrom: string | null = null;
  if (agency && agency.status !== 'active') {
    reactivatedFrom = String(agency.status);
    await svc(`presence_agencies?id=eq.${agency.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) });
    agency.status = 'active';
  }
  if (!agency) {
    const ins = await svc(`presence_agencies?select=${AG_COLS}`, {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ name, seat_limit: Number(b?.seat_limit) || 5, client_limit: Number(b?.client_limit) || 25, plan: String(b?.plan || 'agency').slice(0, 40) }),
    });
    if (!ins.ok || !ins.json?.[0]) return json({ error: 'write_failed', message: 'The agency didn’t save.' }, 502, cors);
    agency = ins.json[0]; createdAgency = true;
  }
  const rollbackAgency = async () => {
    if (createdAgency) await svc(`presence_agencies?id=eq.${agency.id}`, { method: 'DELETE' }).catch(() => {});
    else if (reactivatedFrom) await svc(`presence_agencies?id=eq.${agency.id}`, { method: 'PATCH', body: JSON.stringify({ status: reactivatedFrom }) }).catch(() => {});
  };

  // 2) the owner's login + client record — reuse by email, never duplicate
  //    (the provisionCustomerAccount pattern; rollback tracks only what WE made)
  let clientId: string | null = null, createdAuthId: string | null = null, createdClient = false, alreadyExisted = false;
  const stop = async (e: unknown): Promise<never> => { await rollbackAgency(); throw e; };   // sales item 471: not read isn't "nobody"; what this press made goes
  const existing = await findClientByEmail(ownerEmail).catch(stop);
  if (existing) { clientId = existing.id; alreadyExisted = true; }
  else {
    const auth = await createAuthUser(ownerEmail, crypto.randomUUID() + 'Aa1!');
    if ('id' in auth) {
      createdAuthId = auth.id;
      const chain = await createContactAndClient(auth.id, ownerEmail, name);
      if ('error' in chain) { await deleteAuthUser(auth.id); await rollbackAgency(); return json({ error: 'client_failed', message: 'We couldn’t create the owner’s account — please try again.' }, 502, cors); }
      clientId = chain.clientId; createdClient = true;
    } else if (auth.error === 'account_exists') {   // they already sign in; link a client by email if missing
      alreadyExisted = true;
      clientId = (await findClientByEmail(ownerEmail).catch(stop))?.id || null;
      if (!clientId) { const ci = await svc('clients', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name, email: ownerEmail, contact_email: ownerEmail, status: 'active' }) }); clientId = ci.json?.[0]?.id || null; if (clientId) createdClient = true; }
    } else { await rollbackAgency(); return json({ error: 'auth_failed', message: 'We couldn’t set up the owner’s login — please try again.' }, 502, cors); }
  }
  if (!clientId) { await rollbackAgency(); return json({ error: 'client_failed', message: 'We couldn’t create the owner’s account — please try again.' }, 502, cors); }
  // round eight (Dec 13 review, 23 #2): says whether the owner's rows went; one that didn't is noted where Health shows it
  const { undoDelete, LEFT_BEHIND } = await import('../lib/undo_left.ts');
  const rollbackOwner = async (): Promise<boolean> => {
    let cleared = true;
    if (createdClient) { cleared = await undoDelete(`clients?id=eq.${clientId}`, 'a new studio owner’s customer record'); if (createdAuthId) { cleared = await undoDelete(`contacts?auth_user_id=eq.${createdAuthId}`, 'a new studio owner’s contact row') && cleared; await deleteAuthUser(createdAuthId); } }
    return cleared;
  };

  // 2b) an EXISTING customer's entitlement must never be clobbered into 'agency'
  //     (provisionForSignup upserts plan+status on conflict — that would overwrite
  //     a paying customer's plan or freely reactivate a lapsed one). Same-plan
  //     re-runs are the idempotent case and pass through.
  if (alreadyExisted) {
    const ent = (await svc(`presence_entitlements?client_id=eq.${clientId}&product=eq.presence&select=plan,status&limit=1`)).json?.[0];
    if (ent && ent.plan !== 'agency') {
      await rollbackAgency();
      return json({ error: 'owner_is_customer', message: 'That email belongs to an existing customer account — provisioning an agency on it would overwrite their subscription. Use a different owner email.' }, 409, cors);
    }
  }

  // 3) the agency's own workspace — the ONE idempotent provisioning path
  const prov = await provisionForSignup({ clientId, businessName: name, plan: 'agency', patch: { status: 'active' } as any, actorEmail: ownerEmail, skipHosting: true });
  if (!prov.ok) { const cleared = await rollbackOwner(); await rollbackAgency(); return json({ error: 'provision_incomplete', message: `We created the agency but hit a snag provisioning its workspace.${cleared ? '' : LEFT_BEHIND}` }, 502, cors); }

  // 3b) builder 783b: the workspace is the studio's home, on record (APPLY-0610). A studio found again keeps
  //     the home it has; before the database step the column isn't there, and the guess stands in for it.
  if (prov.siteId && !agency.home_site_id) {
    const h = await svc(`presence_agencies?id=eq.${agency.id}&home_site_id=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ home_site_id: prov.siteId }) }).catch(() => null);
    if (h && !h.ok && !lacksColumn(h, 'home_site_id')) console.error(`[presence] studio ${agency.id}: its home wasn't recorded (${h.status}); lib/studio_home.ts guesses it until it is`);
  }

  // 4) the owner seat (unique agency_id+email → clean upsert)
  const seat = await svc('presence_agency_members?on_conflict=agency_id,email', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ agency_id: agency.id, email: ownerEmail, role: 'owner', status: 'active' }),
  });
  if (!seat.ok) { const cleared = await rollbackOwner(); await rollbackAgency(); return json({ error: 'write_failed', message: `The owner seat didn’t save.${cleared ? '' : LEFT_BEHIND}` }, 502, cors); }

  // 5) the set-password invite (best-effort; the seat row is the truth)
  const base = appBase();
  const link = await generateSetPasswordLink(ownerEmail, `${base}/set-password.html?next=/agency.html`);
  const cta = link
    ? `<a href="${link}">Create your password &amp; sign in →</a> — you’ll land in your agency workspace.`
    : `<a href="${base}/studio.html">Sign in at the studio door →</a> — use “Forgot your password?” to set one any time.`;
  const nameHtml = name.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const invited = await sendEmail(ownerEmail, `Your agency workspace is ready — ${name}`,
    `<p>Welcome! <strong>${nameHtml}</strong> is set up on Studio OS.</p><p>${cta}</p>`,
    undefined, { critical: true, keep: 'sign_in' }).catch(() => false);   // login access = transactional; kept until it goes (item 393)

  return json({ data: { id: agency.id, agency_id: agency.id, client_id: clientId, site_id: prov.siteId, invited: !!invited, already_existed: alreadyExisted } }, 200, cors);
}

// ═══ ROUTER ═══════════════════════════════════════════════════════════════════
/** Dispatch /admin/* routes. Returns null when no admin route matches.
 *  Caller (index.ts) has already proven principal.kind === 'staff'. */
export async function handleAdmin(req: Request, route: string, method: string, principal: Principal, cors: Record<string, string>): Promise<Response | null> {
  if (route === '/admin/sites' && method === 'POST') return handleProvision(req, principal, cors);
  if (route === '/admin/sites' && method === 'GET') return handleList(cors);

  // ── L3: Optimization Engine coverage — operator introspection. Shows every
  //    optimization area, the providers serving it, and how many observations
  //    it can make. Derived live from the registry + catalog, so it can never
  //    drift from what actually runs.
  if (route === '/admin/optimization' && method === 'GET') return json({ data: describeEngine() }, 200, cors);
  if (route === '/admin/health-center' && method === 'GET') {   // PT-2C: operator-authed Health Center
    // builder item 416: the newest ten crashes ride along, read beside the counts
    const [hc, recent] = await Promise.all([computeHealthCenter(), readRecentCrashes(10)]);
    return json({ data: { ...hc, recent_crashes: recent } }, 200, cors);
  }
  // builder item 360: the Health Center's front, one row per website (lib/health_sites.ts). Reads only.
  if (route === '/admin/health-sites' && method === 'GET') return (await import('../lib/health_sites.ts')).handleHealthSites(cors);
  // sales item 131: ask Stripe about each permission the key holds, changing nothing (commerce/stripe_key.ts)
  if (route === '/admin/stripe-key' && method === 'GET') {
    if (!(await rateAllow(`stripekey:${principal.userId || 'staff'}`, 6, 600))) return json({ error: 'rate_limited', message: 'That was checked a moment ago. Try again in a few minutes.' }, 429, cors);
    const { checkStripeKey } = await import('../commerce/stripe_key.ts');
    const { heldKeyKind, stripeProbe } = await import('../commerce/stripe.ts');
    return json({ data: await checkStripeKey(heldKeyKind(), stripeProbe) }, 200, cors);
  }

  // builder item 398: the outside accounts Studio OS depends on, and the owner's tick each quarter
  if (route === '/admin/accounts' && method === 'GET') return (await import('./accounts_check.ts')).handleAccountsList(principal, cors);
  // builder item 533: this month's emails against the email plan, for Health's card of its own
  if (route === '/admin/email-month' && method === 'GET') return (await import('../lib/email_month.ts')).handleEmailMonth(cors);
  {
    const acc = route.match(/^\/admin\/accounts\/([a-z][a-z0-9_]{1,30})\/checked$/);
    if (acc && method === 'POST') return (await import('./accounts_check.ts')).handleAccountChecked(acc[1], principal, cors);
  }
  // builder item 548: "If I can't work" (each account's second person, never the codes) and the
  // notice at the top of every client's portal, both on the Health page
  if (route === '/admin/if-i-cant' && method === 'GET') return (await import('./accounts_check.ts')).handleIfICantList(principal, cors);
  {
    const bk = route.match(/^\/admin\/if-i-cant\/([a-z][a-z0-9_]{1,30})$/);
    if (bk && method === 'PUT') return (await import('./accounts_check.ts')).handleIfICantSave(req, bk[1], principal, cors);
  }
  if (route === '/admin/portal-notice') { const r = await (await import('./portal_notice.ts')).handlePortalNotice(req, method, principal, cors); if (r) return r; }

  // ── L4.0: Connected Platform inventory — the living, generated-from-registry
  //    profile of every provider (operator introspection; verifies one shared
  //    architecture, no drift).
  if (route === '/admin/connections' && method === 'GET') return json({ data: { summary: connInventorySummary(), providers: connInventory() } }, 200, cors);

  // ── SC-2: scoped-access audit ledger — who (agency operator) reached which
  //    client via drill-in, allowed AND denied. Staff-only accountability trail.
  if (route === '/admin/scoped-access' && method === 'GET') return handleScopedAccessAudit(req, cors);

  // ── AI cost view (operator/governance) — metered token usage → estimated $ ──
  if (route === '/admin/ai-usage' && method === 'GET') return handleAiUsage(req, cors);

  // ── P2-E W2: account-deletion queue (pending/executing/failed/completed) ──
  if (route === '/admin/deletions' && method === 'GET') {
    const r = await svc('presence_account_deletions?select=id,client_id,site_id,status,requested_at,scheduled_for,executed_at,error,attempts&order=scheduled_for.asc&limit=500');
    const rows = Array.isArray(r.json) ? r.json : [];
    const by = (s: string) => rows.filter((x: any) => x.status === s).length;
    return json({ data: { deletions: rows, counts: { pending: by('pending'), executing: by('executing'), failed: by('failed'), completed: by('completed'), canceled: by('canceled') } } }, 200, cors);
  }

  // ── M13: agency provisioning (operator creates the agency + its owner seat) ──
  if (route === '/admin/agencies' && method === 'POST') return handleAgencyProvision(req, cors);
  if (route === '/admin/agencies' && method === 'GET') {
    const r = await svc('presence_agencies?select=id,name,plan,status,seat_limit,client_limit,created_at&order=created_at.desc&limit=100');
    return json({ data: r.json ?? [] }, 200, cors);
  }

  // legacy M5 shape: POST /admin/restore-deploy {site_id, deploy_id}
  if (route === '/admin/restore-deploy' && method === 'POST') {
    const body = await readBody(req);
    const siteId = String(body?.site_id || ''); const deployId = String(body?.deploy_id || '');
    if (!siteId || !deployId) return json({ error: 'bad_request', message: 'site_id and deploy_id are required.' }, 400, cors);
    const site = await loadSite(siteId);
    if (!site?.netlify_site_id) return json({ error: 'not_found', message: 'Site not found or not connected to hosting.' }, 404, cors);
    const r = await restoreDeploy(site.netlify_site_id, deployId);
    if (!r.ok) return json({ error: 'restore_failed', message: CALM + ' Detail (operator): ' + (r.error || 'unknown') }, 502, cors);
    // G10: visitors now get that deploy. When a live publish of this site went up with it, they
    // see a real version, so the site is online and its offline mark goes; left alone, the next
    // Bring back online found that version up already, sent nothing and kept the mark for good.
    // Any other deploy (a holding page, one we have no record of) leaves the mark as it was.
    const real = await svc(`presence_publishes?site_id=eq.${site.id}&netlify_deploy_id=eq.${encodeURIComponent(deployId)}&status=eq.live&select=id&limit=1`);
    const online = real.ok && Array.isArray(real.json) && real.json.length > 0;
    const lifted = online ? await svc(`presence_sites?id=eq.${site.id}&offline_at=not.is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ offline_at: null }) })
      .then((w) => w.ok && Array.isArray(w.json) && w.json.length > 0).catch(() => false) : false;   // best-effort: before 0111 there is no column
    await writeChangeEvent({ siteId: site.id, entityType: 'restore', entityId: null, action: 'restore', summary: `Instant restore of a previous deploy (operator)${lifted ? ': the site is online again' : ''}`, principal, provenance: 'human', ...(lifted ? { fields: ['offline_at'] } : {}) });
    return json({ data: { ok: true, online } }, 200, cors);
  }

  const m = route.match(/^\/admin\/sites\/([0-9a-f-]{36})(\/[a-z0-9-]+(?:\/[a-z0-9-]+){0,2})?$/);
  if (!m) return null;
  const site = await loadSite(m[1]);
  if (!site) return json({ error: 'not_found', message: 'No site with that id.' }, 404, cors);
  const sub = m[2] || '';

  if (sub === '' && method === 'GET') return json({ data: site }, 200, cors);
  if (sub === '/health' && method === 'GET') return handleHealth(site, cors);
  if (sub === '/domain') { const r = await handleDomain(req, method, site, principal, cors); if (r) return r; }
  if (sub === '/lifecycle' && method === 'POST') return handleLifecycle(req, site, principal, cors);
  // ── M11: the additive upgrade path — Monitor ⇄ Presence is ONE column flip.
  //    Every site_id-keyed row (evidence, judgments, recommendations, moments,
  //    brand profile, growth, knowledge, concierge) survives untouched.
  if (sub === '/edition' && method === 'POST') {
    const body = await readBody(req);
    const edition = ['monitor', 'presence'].includes(body?.edition) ? body.edition : null;
    if (!edition) return json({ error: 'bad_request', message: 'edition must be monitor or presence.' }, 400, cors);
    // builder item 887: a website on its own host takes its old address off the site as it becomes one hosted here
    const off = edition === 'presence' && site.edition === 'monitor' ? await oldAddressOff(site) : {};
    if (!off) return json({ error: 'write_failed', message: 'Their address on their own host couldn’t be put on record, so nothing changed. Try again in a moment.' }, 502, cors);
    const w = await svc(`presence_sites?id=eq.${site.id}&select=id,edition`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ edition, ...off }),
    });
    if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'The edition change didn’t save.' }, 502, cors);
    await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Edition set to ${edition} (operator)`, principal, provenance: 'human', fields: ['edition'] });
    return json({ data: { id: site.id, edition } }, 200, cors);
  }
  // ── M12: apply an APPROVED Infrastructure Change Plan (approval law enforced inside)
  {
    const pm = sub.match(/^\/plans\/([0-9a-f-]{36})\/apply$/);
    if (pm && method === 'POST') return applyPlan(site, pm[1], principal, cors);
  }
  // ── M11: Migration Readiness — the operator's full-detail view (the client
  //    route speaks sentences; this one carries the working data)
  if (sub === '/migration-readiness' && method === 'GET') {
    const report = await computeReadiness(site);
    if (!report) return json({ error: 'not_ready', message: 'No verified monitor connection to assess.' }, 409, cors);
    return json({ data: report }, 200, cors);
  }
  if (sub === '/deploys' && method === 'GET') {
    if (!site.netlify_site_id) return json({ error: 'not_provisioned', message: 'This site has no hosting attached.' }, 409, cors);
    const d = await listDeploys(site.netlify_site_id, 25);
    if (!d.ok) return json({ error: 'lookup_failed', message: 'Could not read deploy history from the hosting provider.' }, 502, cors);
    return json({ data: d.deploys }, 200, cors);
  }
  if (sub === '/publishes' && method === 'GET') return handleAdminPublishes(site, cors);
  if (sub === '/publish' && method === 'POST') {
    // FORCE PUBLISH: staff actor, the same ONE pipeline (validation included) —
    // works even when the client's entitlement is paused (operator judgment)
    if (PUBLISH_BLOCKED_STATES.includes(site.status)) return json({ error: 'lifecycle_blocked', message: `The site is ${site.status}; reactivate it before publishing.` }, 409, cors);
    return handlePublish(null, site, principal, cors); // M4: operator force-publish — no client idempotency/cooldown (authoritative action)
  }
  if (sub === '/retry' && method === 'POST') return handleRetry(req, site, principal, cors);
  if (sub === '/cancel' && method === 'POST') return handleCancel(site, principal, cors);
  if (sub === '/restore-snapshot' && method === 'POST') return handleRestoreSnapshot(req, site, principal, cors);

  // ── M9.0: the Evidence Engine (observation only; operator surface) ──
  if (sub === '/observe' && method === 'POST') {
    const summary = await runEvidence(site, 'operator');
    return json({ data: summary }, summary.ok ? 200 : 502, cors);
  }
  if (sub === '/evidence' && method === 'GET') {
    const url = new URL(req.url);
    const runId = url.searchParams.get('run_id');
    const category = url.searchParams.get('category');
    let runFilter = runId && /^[0-9a-f-]{36}$/.test(runId) ? runId : null;
    if (!runFilter) {
      // default: the latest finished run — evidence reads as "current state"
      const latest = await svc(`presence_evidence_runs?site_id=eq.${site.id}&finished_at=not.is.null&error_text=is.null&select=id&order=started_at.desc&limit=1`);
      runFilter = latest.json?.[0]?.id ?? null;
      if (!runFilter) return json({ data: { run_id: null, items: [] } }, 200, cors);
    }
    const cat = category && /^[a-z_]+$/.test(category) ? `&category=eq.${category}` : '';
    const items = await svc(`presence_evidence?run_id=eq.${runFilter}${cat}&select=category,type,severity,confidence,source,resource,human,tech,next_action,facts,observed_at,fingerprint&order=severity.asc,category.asc,type.asc&limit=500`);
    return json({ data: { run_id: runFilter, items: items.json ?? [] } }, 200, cors);
  }
  if (sub === '/evidence/runs' && method === 'GET') {
    const runs = await svc(`presence_evidence_runs?site_id=eq.${site.id}&select=id,started_at,finished_at,trigger,item_count,providers,input,error_text&order=started_at.desc&limit=20`);
    return json({ data: runs.json ?? [] }, 200, cors);
  }

  // ── M9.1: the Judgment Engine (deterministic; consumes evidence only) ──
  if (sub === '/judge' && method === 'POST') {
    const summary = await runJudgment(site);
    return json({ data: summary }, summary.ok ? 200 : summary.error === 'no_evidence_run' ? 409 : 502, cors);
  }
  if (sub === '/judgments' && method === 'GET') {
    const url = new URL(req.url);
    const status = url.searchParams.get('status'); // active | suppressed | all (default active)
    const batch = url.searchParams.get('batch_id');
    let batchFilter = batch && /^[0-9a-f-]{36}$/.test(batch) ? batch : null;
    if (!batchFilter) {
      const latest = await svc(`presence_judgments?site_id=eq.${site.id}&select=batch_id&order=created_at.desc&limit=1`);
      batchFilter = latest.json?.[0]?.batch_id ?? null;
      if (!batchFilter) return json({ data: { batch_id: null, judgments: [] } }, 200, cors);
    }
    const statusFilter = status === 'all' ? '' : status === 'suppressed' ? '&status=eq.suppressed' : '&status=eq.active';
    const rows = await svc(`presence_judgments?site_id=eq.${site.id}&batch_id=eq.${batchFilter}${statusFilter}&select=judgment_hash,judgment_key,rule,category,priority,severity,confidence,reasoning,business_impact,customer_impact,timing,audience,status,suppression_reason,evidence_ids,evidence_count,first_seen_at,expires_at,created_at&order=priority.asc,rule.asc&limit=200`);
    return json({ data: { batch_id: batchFilter, judgments: rows.json ?? [] } }, 200, cors);
  }

  // ── M9.2: the Recommendation Engine (deterministic; consumes judgments only) ──
  if (sub === '/recommend' && method === 'POST') {
    const summary = await runRecommendation(site);
    return json({ data: summary }, summary.ok ? 200 : summary.error === 'no_judgment_batch' ? 409 : 502, cors);
  }
  if (sub === '/recommendations' && method === 'GET') {
    const url = new URL(req.url);
    const status = url.searchParams.get('status'); // active | suppressed | all (default active)
    const batch = url.searchParams.get('batch_id');
    let batchFilter = batch && /^[0-9a-f-]{36}$/.test(batch) ? batch : null;
    if (!batchFilter) {
      const latest = await svc(`presence_recommendations?site_id=eq.${site.id}&select=batch_id&order=created_at.desc&limit=1`);
      batchFilter = latest.json?.[0]?.batch_id ?? null;
      if (!batchFilter) return json({ data: { batch_id: null, recommendations: [] } }, 200, cors);
    }
    const statusFilter = status === 'all' ? '' : status === 'suppressed' ? '&status=eq.suppressed' : '&status=eq.active';
    const rows = await svc(`presence_recommendations?site_id=eq.${site.id}&batch_id=eq.${batchFilter}${statusFilter}&select=recommendation_hash,recommendation_key,rule,category,priority,action,title,description,reason,expected_benefit,value_dimensions,estimated_effort,estimated_risk,undoability,timing,audience,affected_resources,requires_ai,manual_available,approval_required,status,suppression_reason,supporting_judgment_ids,first_seen_at,expires_at,created_at&order=priority.asc,rule.asc&limit=200`);
    return json({ data: { batch_id: batchFilter, recommendations: rows.json ?? [] } }, 200, cors);
  }

  // ── M9.3: the Business Moments Engine (deterministic; consumes recommendations only) ──
  if (sub === '/moments-generate' && method === 'POST') {
    const summary = await runMoments(site);
    return json({ data: summary }, summary.ok ? 200 : summary.error === 'no_recommendation_batch' ? 409 : 502, cors);
  }
  if (sub === '/moments' && method === 'GET') {
    // operator view: full internal fields, latest batch (or all statuses)
    const url = new URL(req.url);
    const status = url.searchParams.get('status');
    const filter = status === 'all' ? '' : `&status=eq.${/^[a-z_]+$/.test(status || '') ? status : 'active'}`;
    const rows = await svc(`presence_moments?site_id=eq.${site.id}${filter}&select=*&order=created_at.desc&limit=60`);
    return json({ data: rows.json ?? [] }, 200, cors);
  }

  return null;
}
