// ── L1 · Self-serve provisioning — service role, idempotent ─────────────────
// Turns a paid/trial signup into a working workspace with NO operator action.
// Idempotent end to end: rerunning (webhook re-delivery, a resumed signup)
// repairs a partial run and never duplicates — the unique(client_id) guard on
// presence_sites and merge-duplicates on the entitlement do the deduping.
//
// Reuses the same Netlify lib the operator provisioner uses (no second hosting
// path). The two differences from operator provisioning are deliberate:
//   • edition is set explicitly (Monitor sites host NOTHING — no Netlify).
//   • the entitlement carries the plan + billing state (operator sets status only).
// Everything else (site get-or-create, identity seed, status→ready, provenance)
// follows the established shape.

import { svc } from '../lib/db.ts';
import { createSite, getSite, netlifyConfigured } from '../lib/netlify.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { TENANT_ID } from '../../_shared/auth.ts';
import type { Principal } from '../../_shared/auth.ts';
import { editionFor } from './catalog.ts';
import type { PlanKey } from './catalog.ts';
import type { EntitlementPatch } from './subscriptions.ts';
import { hostedName, SITE_COLS } from '../lib/site.ts';
import { keepRecordedAddress, moveRecordedAddress, OLD_ADDRESS_FACTS, readRecordedAddress, recordedHost } from '../lib/portal_address.ts';
import { sameSiteName } from '../lib/old_addresses.ts';

export interface ProvisionResult {
  ok: boolean;
  siteId?: string;
  edition?: 'monitor' | 'presence';
  hosted?: boolean;
  netlifyUrl?: string | null;
  created?: boolean;   // true only when THIS run created the site row (benchmark 12: the example-data seed keys on it)
  error?: string;
  /** Dec 19 2026: the outside service's answer at a hosting step (Netlify's HTTP status; 0: no answer at all) */
  status?: number;
}

// ── Dec 19 2026: a failed provision says where it stopped ─────────────────────
// + New site failed five times on the live app with "We created the account but hit a snag provisioning
// the workspace", and nothing said which step stopped it or what Netlify answered: every caller dropped the
// step for one word. Now each failure logs one line naming the step and, at a Netlify step, Netlify's
// status code ("hosting_create_failed 401"), and the result carries the status beside the step's name,
// which stays as it was for the callers that read it.
function failed(step: string, status?: number, detail?: string, clientId?: string): ProvisionResult {
  const code = provisionCode({ error: step, status });
  console.error(`[provision] a new workspace stopped at ${code}${clientId ? ` for client ${clientId}` : ''}${detail ? `: ${String(detail).replace(/\s+/g, ' ').slice(0, 200)}` : ''}`);
  return { ok: false, error: step, ...(typeof status === 'number' ? { status } : {}) };
}
/** The step that stopped, with the outside service's status when it answered: "hosting_create_failed 401". Pure. */
export function provisionCode(r: Pick<ProvisionResult, 'error' | 'status'>): string {
  const step = r.error || 'provision_incomplete';
  return typeof r.status === 'number' && r.status > 0 ? `${step} ${r.status}` : step;
}
/** The sentence a person reads for it, plain, no codes. Pure. */
export function provisionWords(r: Pick<ProvisionResult, 'error'>): string {
  const step = String(r.error || '');
  if (step === 'hosting_unconfigured') return 'The account was created but hosting isn’t available in this environment.';
  if (step.startsWith('hosting_')) return 'We couldn’t set up its hosting at Netlify just now, so nothing was made. Try again in a few minutes. If it keeps happening, the Netlify connection needs a look.';
  if (step === 'entitlement_failed' || step === 'site_create_failed' || step === 'site_update_failed' || step === 'site_deleting') return 'We couldn’t save the new site just now, so nothing was made. Try again in a moment.';
  return 'We created the account but hit a snag provisioning the workspace.';
}

function systemPrincipal(email: string | null): Principal {
  return { kind: 'system', userId: null, tenantId: TENANT_ID, role: null, email, jwt: null, requestId: 'commerce-provision' };
}

// Apply the entitlement (plan + billing state). Always upserts on
// (client_id, product); only defined patch keys are written so a partial
// patch never nulls a good column.
async function upsertEntitlement(clientId: string, plan: PlanKey, patch: EntitlementPatch): Promise<boolean> {
  const body: Record<string, unknown> = { client_id: clientId, product: 'presence', plan, status: patch.status };
  const carry: (keyof EntitlementPatch)[] = [
    'term', 'founder', 'trial_ends_at', 'stripe_customer_id', 'stripe_subscription_id',
    'current_period_end', 'cancel_at_period_end', 'canceled_at', 'grace_until',
  ];
  for (const k of carry) if (patch[k] !== undefined) body[k] = patch[k] as unknown;
  // PR 696 review (L03 #2): a resubscribe clears an old lapse date (0550), or a later lapse counted from it and
  // could take the hosting down at once; before 0550 the column isn't there and the upsert goes without it.
  // Round nine: only a plan that is active again clears it. Any other status kept the row's 60-day clock from
  // being wiped by a pause or a cancel written over a lapsed plan (whose wind-down then started again from zero)
  if (patch.status === 'active') body.lapsed_at = null;
  const send = (b: Record<string, unknown>) => svc('presence_entitlements?on_conflict=client_id,product', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(b),
  });
  let r = await send(body);
  if (!r.ok && 'lapsed_at' in body) { const { lapsed_at: _gone, ...before0550 } = body; r = await send(before0550); }
  return r.ok;
}

// ── Builder item 887: a website on its own host becomes a site hosted here ────────────────────
/** What changes on the site's row beside its kind when that happens (Move this website here, a plan that
 *  brings hosting, the operator's switch), or null when it couldn't be made sure of: then nothing may change.
 *  The address typed on its card on Sites is where the website lives now, but it sits in the column that means
 *  "connected here". Left there, the launch steps said the domain had switched, and the daily check of where
 *  domains point wrote to the client that theirs was wrong. So it goes to the watched-site record, where the
 *  moving steps and Search Console look for the old website, and the site starts with no domain until one is
 *  connected in the editor. A domain its own hosting here still answers to, from an earlier time as a hosted
 *  site, really is connected, and stays. */
export async function oldAddressOff(site: { id: string; custom_domain?: string | null; netlify_site_id?: string | null }): Promise<Record<string, unknown> | null> {
  if (!String(site.custom_domain || '').trim()) return OLD_ADDRESS_FACTS;   // builder item 945: an address on record alone is looked up each day too
  if (site.netlify_site_id) {
    const here = netlifyConfigured() ? await getSite(String(site.netlify_site_id)).catch(() => null) : null;
    if (here?.ok && here.site) { if ([here.site.custom_domain, ...(here.site.domain_aliases || [])].some((d) => sameSiteName(d, site.custom_domain))) return {}; }
    else if (here?.status !== 404) return null;   // the host didn't say
  }
  const host = recordedHost({ domain: site.custom_domain });
  const kept = await readRecordedAddress(site.id);
  if (kept === 'failed') return null;
  if (host && !recordedHost(kept) && !(await (kept ? moveRecordedAddress : keepRecordedAddress)(site.id, host))) return null;
  return { custom_domain: null, ...OLD_ADDRESS_FACTS };
}

export async function provisionForSignup(opts: {
  clientId: string;
  businessName: string;
  plan: PlanKey;
  patch: EntitlementPatch;
  actorEmail?: string | null;
  skipHosting?: boolean;   // an agency's own workspace: full edition, no hosting attach (connect later)
}): Promise<ProvisionResult> {
  const { clientId, plan, patch } = opts;
  const edition = editionFor(plan);
  const needsHosting = edition === 'presence' && !opts.skipHosting;

  // 1) entitlement (plan + billing) — the gate the whole platform reads
  if (!(await upsertEntitlement(clientId, plan, patch))) {
    return failed('entitlement_failed', undefined, undefined, clientId);
  }

  // 2) site row get-or-create with edition set
  let site = (await svc(`presence_sites?client_id=eq.${clientId}&select=${SITE_COLS}&limit=1`)).json?.[0];
  let created = false;
  if (site && site.status === 'deleting') return failed('site_deleting', undefined, undefined, clientId);
  if (!site) {
    const ins = await svc('presence_sites', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ client_id: clientId, edition, status: 'provisioning' }),
    });
    if (ins.status === 409) {
      site = (await svc(`presence_sites?client_id=eq.${clientId}&select=${SITE_COLS}&limit=1`)).json?.[0];
    } else if (!ins.ok || !ins.json?.[0]) {
      return failed('site_create_failed', undefined, `database ${ins.status}`, clientId);
    } else { site = ins.json[0]; created = true; }
  }
  if (!site) return failed('site_create_failed', undefined, undefined, clientId);

  // keep edition in sync with the plan (an upgrade Monitor→Presence flips it)
  // builder item 887: a website on its own host leaves its old address behind in the same write
  if (site.edition !== edition) {
    const off = edition === 'presence' ? await oldAddressOff(site) : {};
    const turned = off && await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ edition, ...off }) });
    if (!turned || !turned.ok) return failed('site_update_failed', undefined, off ? `database ${turned && turned.status}` : 'its address on its own host wasn’t put on record', clientId);
    site.edition = edition;
  }

  // 3) hosting — Presence editions only; Monitor never hosts anything
  let netlifyUrl: string | null = null;
  if (needsHosting) {
    if (!netlifyConfigured()) return failed('hosting_unconfigured', undefined, undefined, clientId);
    const desiredName = hostedName(site.id);
    let netlifyId = site.netlify_site_id as string | null;
    // Dec 19 2026: Netlify that doesn't answer at all (a dropped connection) is a step that stopped too, said as one
    let step = 'hosting_lookup_failed';
    try {
      if (netlifyId) {
        const found = await getSite(netlifyId);
        if (!found.ok && found.status === 404) netlifyId = null;
        else if (!found.ok) return failed('hosting_lookup_failed', found.status, undefined, clientId);
      }
      if (!netlifyId) {
        step = 'hosting_create_failed';
        const made = await createSite(desiredName);
        if (made.ok && made.site) netlifyId = made.site.id;
        else if (made.status === 422) {
          step = 'hosting_name_taken';
          const adopt = await getSite(`${desiredName}.netlify.app`);
          if (adopt.ok && adopt.site) netlifyId = adopt.site.id;
          else return failed('hosting_name_taken', adopt.status, undefined, clientId);
        } else return failed('hosting_create_failed', made.status, made.error, clientId);
        await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ netlify_site_id: netlifyId }) });
      }
      step = 'hosting_verify_failed';
      const verify = await getSite(netlifyId!);
      if (!verify.ok || !verify.site) return failed('hosting_verify_failed', verify.status, undefined, clientId);
      netlifyUrl = `https://${verify.site.default_domain}`;
    } catch (e) {
      return failed(step, 0, `no answer from Netlify: ${String(e)}`, clientId);
    }
  }

  // 4) seed the starter records the room expects (all create-only, idempotent)
  const haveIdentity = await svc(`presence_identity?site_id=eq.${site.id}&select=site_id&limit=1`);
  if (!Array.isArray(haveIdentity.json) || haveIdentity.json.length === 0) {
    await svc('presence_identity', { method: 'POST', body: JSON.stringify({ site_id: site.id, business_name: String(opts.businessName || '').slice(0, 120) }) });
  }
  const haveBrand = await svc(`presence_brand_profile?site_id=eq.${site.id}&select=site_id&limit=1`);
  if (!Array.isArray(haveBrand.json) || haveBrand.json.length === 0) {
    await svc('presence_brand_profile', { method: 'POST', body: JSON.stringify({ site_id: site.id }) });
  }
  const haveFirstRun = await svc(`presence_first_run?site_id=eq.${site.id}&select=site_id&limit=1`);
  if (!Array.isArray(haveFirstRun.json) || haveFirstRun.json.length === 0) {
    await svc('presence_first_run', { method: 'POST', body: JSON.stringify({ site_id: site.id }) });
  }

  // 5) provisioning postcondition: draft/provisioning → ready (never disturb live/paused)
  if (site.status === 'draft' || site.status === 'provisioning') {
    await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'ready' }) });
    site.status = 'ready';
  }

  if (created) {
    await writeChangeEvent({
      siteId: site.id, entityType: 'site', entityId: site.id, action: 'create',
      summary: `Provisioned ${edition === 'monitor' ? 'a Monitor workspace' : 'a Presence website'} (self-serve)`,
      principal: systemPrincipal(opts.actorEmail || null), provenance: 'human',
    });
  }

  return { ok: true, siteId: String(site.id), edition, hosted: needsHosting, netlifyUrl, created };
}
