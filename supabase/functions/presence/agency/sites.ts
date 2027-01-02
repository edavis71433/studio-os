// ── The studio's Sites and Domains (builder list items 43, 45 and 52, Nov 2026) ─
// Squarespace's all-sites dashboard and Wix's Sites table, on our own rows: every
// client site as a card (a live thumbnail, the address, its status, the plan and
// when it renews, who can edit) and as a table (Name · Team · Plan · Published ·
// Last updated · Tags), pinned sites first, then the ones you opened last; every
// domain in one list (status, provider, expiry); Pin and Duplicate on each site's
// menu. Item 135 (Nov 10): + New site makes a site from a business name and,
// if picked, a starter kit, with nobody emailed; Invite the owner is the later
// step that gives the owner a login and makes them a customer. Item 198 (Nov 15):
// it also asks what kind of business it is and starts on one of the eight built-in
// designs (GET /agency/designs, lib/design_gallery.ts), and the list shows
// "8 of 25 sites" from the one site-limit rule (lib/site_room.ts).
// Item 154 (Nov 10): Move to trash takes a site offline and into the Trash
// at the foot of the page for 90 days (lib/site_trash.ts), where one press
// restores it; ops/site_trash.ts deletes it for good after that.
//
// Where each fact comes from. Nothing new is stored but the pins:
//   • the rows, names, tags and last changes: the portfolio gather (routes.ts), so
//     Home and Sites always name a client the same way;
//   • the plan and its renewal: the client's presence entitlement;
//   • who can edit: the studio's owners, admins and account managers (the roles
//     that may open a client, lib/scope.ts), the site's own seats that can edit,
//     and the owner when they use the full workspace (not the client portal);
//   • "last opened": the member's own visits inside each client, which
//     presence_scoped_access_events already records, so there is no extra write
//     and it follows them from the laptop to the phone;
//   • pins: one reserved JSON row on the studio's own site (lib/reserved_store.ts),
//     keyed by member, so no migration.
// The pure builders take batched reads, so a page costs a fixed number of queries
// whatever the client count. The routes are at the end; routes.ts hands them over.
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { can, agencySiteIds, STUDIO_ROLE_WORDS as STUDIO_ROLE_NAMES, homeReach } from './auth.ts';
import type { AgencyMember, AgencyRole } from './auth.ts';
import type { Principal } from '../../_shared/auth.ts';
import { buildPortfolio, filterPortfolio } from './portfolio.ts';
import type { PortfolioInput } from './portfolio.ts';
import { endOn, DOMAIN_SOON_DAYS, PADLOCK_SOON_DAYS, PADLOCK_STUCK_HOURS } from './needs_dates.ts';   // round ten: the small file, not the whole list builder
import { forwardChecksOf } from '../lib/forward_watch.ts';   // builder item 553
import { registryWarnings, sameCompany, whereToGo } from '../lib/rdap.ts';
import { mailHosts } from '../lib/domain_health.ts';   // builder item 363: a null mail record takes no email
import { accessGuide, accessCompanies, accessEmail, cleanInvite, normalizeAccess, askedAccess, tickAccess, accessBadge, firstWord } from '../lib/domain_access.ts';
import { siteState, publishedOnce, DOWN_THRESHOLD } from '../lib/site_live.ts';
import type { SiteExtra, StateKey } from '../lib/site_live.ts';
import { readReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { normalizeDomainNotes, saveDomainNotes, type DomainNotes } from '../lib/domain_notes.ts';
import { siteOrigin, hostedName, SITE_COLS } from '../lib/site.ts';
import { OLD_ADDRESS_FACTS, readRecordedAddress, forgetRecordedAddress, moveRecordedAddress, recordedHost, recordedHostsFor, elsewhereHost, freeAddressFrom } from '../lib/portal_address.ts';   // builder item 790
import type { SiteRow } from '../lib/site.ts';
import { getTemplate, renderForBuilder, latestTemplateVersion, listTemplates, withoutMotion } from '../lib/render.ts';
import { serializeDraft } from '../lib/serializer.ts';
import type { MediaManifestEntry } from '../lib/serializer.ts';
import { validateSnapshot } from '../lib/manifest_validate.ts';
import { snapshotContentUsable } from '../lib/render_types.ts';
import type { Snapshot } from '../lib/render_types.ts';
import { computeDrawnHash } from '../lib/draft_hash.ts';
import { previewCache, previewCacheKey } from '../lib/preview_cache.ts';
import { previewUrlMap } from '../lib/media.ts';
import { pageInOne } from '../lib/page_in_one.ts';
import { withSampleWords } from '../lib/sample_words.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { kitFromSite, applyKitTo, copyStopAnswer, copyBegan, layoutFromSite } from './kit_io.ts';
import type { KitPayload } from '../lib/kits.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { buildTrash, TRASH_DAYS, goesAt, trashedEmail, trashOwnerNotice } from '../lib/site_trash.ts';
import type { TrashLink } from '../lib/site_trash.ts';
import { takeSiteOffline } from '../routes/publish.ts';
import { normalizeCopied, holdsCopied } from '../lib/site_layout.ts';
import { keepCopied } from '../lib/copied_record.ts';
import { claimPortfolioSite } from '../lib/connect_requests.ts';
import { galleryPayload } from '../lib/design_gallery.ts';
import { isKnownIndustry, siteVocab, tradeWords } from '../lib/industry_vocab.ts';
import { roomOf, roomFullMessage, studioList, isSiteRow } from '../lib/site_room.ts';
import { attachOwnerLogin, validEmail, sendEmail } from '../commerce/account.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { ownerReplyTo, linksForCustomer } from '../lib/service_bridge.ts';
import { ownerWho, openTransfersFor, transferSummary, ownerFacts, hasOwnerFacts, ownerEmailsOf } from '../lib/site_transfer.ts';
import type { AttachOwnerError } from '../commerce/account.ts';
import { openingStartFor, openingSummary, kindOpeningStart } from '../lib/template_openings.ts';
import type { KindOpeningStart } from '../lib/template_openings.ts';
import { openingsPayload } from '../lib/kind_openings.ts';
import { LOOK_KEYS } from '../lib/style_looks.ts';
import { leavingRoute } from './client_leaving.ts';   // builder item 534: Client is leaving
import { pausePlanForTrash, resumePlanFromTrash } from '../lib/plan_pause.ts';   // builder item 534: a site in the Trash pauses its plan
import { leavingChip, type LeavingTold } from '../lib/client_leaving.ts';
import { studioZone } from '../lib/studio_clock.ts';
import { todayIn } from '../lib/special_dates.ts';
import { moneyState, invoiceNotSent, type MoneyRow } from '../lib/money_state.ts';   // builder item 492: the one money rule
import { validateThemeTokens } from '../lib/devmode.ts';

const rowsOf = <T,>(q: { ok?: boolean; json?: unknown } | null | undefined): T[] => (q && q.ok !== false && Array.isArray(q.json) ? (q.json as T[]) : []);

/* ── builder item 330: a new site opens the way its design does, in the design's own fonts ──
   lib/template_openings.ts names, per design, the front-page layout and the two library fonts
   (Eric's picks in Figma). + New site calls this once, after the site has its design (the one
   picked, or the database's default) and any starter kit. It fills only what is still empty: a
   site that already has a layout keeps it, one that already has fonts keeps them, and no other
   site is ever reached. The fonts are saved the way Styles saves them, the two style tokens
   beside the others, the developer's CSS and HTML kept as they are. Nothing here undoes the site:
   a write that doesn't go through is left out of the answer and the site stays as it was made. */
// Builder item 470: a new site starts with no search box in its header: a small site has little to
// search, and the box crowded the row. Header's "Show a search box in the header" turns it on. A
// starter kit's own choice stands, and a saved template brings its own look.
const NEW_SITE_TOKENS: Record<string, string> = { site_search: 'off' };
export interface OpeningOut { slug: string; layout: string; fonts: [string, string]; applied: { layout: boolean; fonts: boolean } }
export async function startOpening(siteId: string, principal: Principal): Promise<OpeningOut | null> {
  const site = rowsOf<{ template_slug?: string | null }>(await svc(`presence_sites?id=eq.${siteId}&select=template_slug&limit=1`).catch(() => null))[0];
  const start = openingStartFor(site?.template_slug);
  if (!start) return null;
  const out: OpeningOut = { slug: start.slug, layout: start.hero_layout, fonts: start.fonts, applied: { layout: false, fonts: false } };
  const [setQ, devQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=hero_layout&limit=1`).catch(() => null),
    svc(`presence_dev_customizations?site_id=eq.${siteId}&select=theme_tokens,custom_css,custom_html&limit=1`).catch(() => null),
  ]);
  if (!setQ?.ok || !devQ?.ok) return out;   // what the site has couldn't be read, so nothing is written over it
  if (!String(rowsOf<{ hero_layout?: string | null }>(setQ)[0]?.hero_layout || '')) {
    const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, hero_layout: start.hero_layout }) }).catch(() => null);
    out.applied.layout = !!w?.ok;
  }
  const dev = rowsOf<{ theme_tokens?: unknown; custom_css?: string | null; custom_html?: string | null }>(devQ)[0];
  const tokens = dev?.theme_tokens && typeof dev.theme_tokens === 'object' && !Array.isArray(dev.theme_tokens) ? dev.theme_tokens as Record<string, unknown> : {};
  if (!tokens.font_display && !tokens.font_body) {
    const w = await svc('presence_dev_customizations?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, theme_tokens: validateThemeTokens({ ...NEW_SITE_TOKENS, ...tokens, ...start.tokens }).tokens, custom_css: dev?.custom_css ?? '', custom_html: dev?.custom_html ?? '' }) }).catch(() => null);
    out.applied.fonts = !!w?.ok;
  }
  const summary = openingSummary(start, out.applied.layout, out.applied.fonts);
  if (summary) await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary, principal, provenance: 'human', fields: [...(out.applied.layout ? ['hero_layout'] : []), ...(out.applied.fonts ? ['theme_tokens'] : [])] }).catch(() => {});
  return out;
}

/* ── the openings made for a kind of business (lib/kind_openings.ts) ──
   + New site sends one of a kind's openings; this gives the site just made its layout, the name
   centred at the top for the centred editorial ones, and its style: a ready-made look whole (or
   the design's own new-site fonts), and the card on the photo, the panel's photo side or Type
   only on the page, saved as Styles saves them. It is the last step, after any starter kit, and like a look picked in
   Styles it replaces what a look sets (a kit's colours and fonts); everything else the site has,
   the developer's CSS and HTML too, stays. Only this site is reached. A write that doesn't go
   through is left out of the answer, and the site stays as it was made. */
export interface KindOpeningOut { key: string; name: string; slug: string; layout: string; applied: { layout: boolean; style: boolean } }
const OPENING_TOKENS = ['hero_card', 'hero_photo', 'hero_band'];
export async function applyKindOpening(siteId: string, start: KindOpeningStart, principal: Principal): Promise<KindOpeningOut> {
  const out: KindOpeningOut = { key: start.key, name: start.name, slug: start.slug, layout: start.hero_layout, applied: { layout: false, style: false } };
  const devQ = await svc(`presence_dev_customizations?site_id=eq.${siteId}&select=theme_tokens,custom_css,custom_html&limit=1`).catch(() => null);
  if (!devQ?.ok) return out;   // what the site has couldn't be read, so nothing is written over it
  const set = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, hero_layout: start.hero_layout, ...(start.nav_style ? { nav_style: start.nav_style } : {}) }) }).catch(() => null);
  out.applied.layout = !!set?.ok;
  const dev = rowsOf<{ theme_tokens?: unknown; custom_css?: string | null; custom_html?: string | null }>(devQ)[0];
  const had = dev?.theme_tokens && typeof dev.theme_tokens === 'object' && !Array.isArray(dev.theme_tokens) ? dev.theme_tokens as Record<string, unknown> : {};
  const kept = Object.fromEntries(Object.entries(had).filter(([k]) => !(LOOK_KEYS as readonly string[]).includes(k) && !OPENING_TOKENS.includes(k)));
  const w = await svc('presence_dev_customizations?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, theme_tokens: validateThemeTokens({ ...NEW_SITE_TOKENS, ...kept, ...start.tokens }).tokens, custom_css: dev?.custom_css ?? '', custom_html: dev?.custom_html ?? '' }) }).catch(() => null);
  out.applied.style = !!w?.ok;
  if (out.applied.layout || out.applied.style) {
    const fields = [...(out.applied.layout ? ['hero_layout', ...(start.nav_style ? ['nav_style'] : [])] : []), ...(out.applied.style ? ['theme_tokens'] : [])];
    await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Opens with “${start.name}”`, principal, provenance: 'human', fields }).catch(() => {});
  }
  return out;
}

/* ── plans, in the words a studio uses ── */
export const PLAN_WORDS: Record<string, string> = {
  presence_monitor: 'Watch', cms_only: 'Website', business_os_only: 'Business tools',
  presence: 'Website + tools', presence_managed: 'Managed', agency: 'Studio', enterprise: 'Enterprise',
};
export interface PlanRow { client_id: string; plan?: string | null; status?: string | null; term?: string | null; current_period_end?: string | null; trial_ends_at?: string | null; cancel_at_period_end?: boolean | null }
export interface SitePlan { key: string; words: string; status: string; term: string; renews: { kind: 'renews' | 'ends' | 'trial' | 'none'; at: string | null } }

/** The plan on a card and when it next changes: a trial's end, a renewal, or the
 *  day a cancelled plan stops. No entitlement row → "No plan on file". Pure. */
export function planOf(row: PlanRow | null | undefined, nowIso: string): SitePlan {
  if (!row) return { key: '', words: 'No plan on file', status: '', term: '', renews: { kind: 'none', at: null } };
  const key = String(row.plan || '');
  const words = PLAN_WORDS[key] || (key ? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : 'No plan on file');
  const status = String(row.status || 'active');
  const term = row.term === 'annual' || row.term === 'monthly' ? row.term : '';
  const future = (s: string | null | undefined) => !!s && String(s) > nowIso;
  let renews: SitePlan['renews'] = { kind: 'none', at: null };
  if (future(row.trial_ends_at)) renews = { kind: 'trial', at: String(row.trial_ends_at) };
  else if (row.current_period_end) renews = { kind: row.cancel_at_period_end ? 'ends' : 'renews', at: String(row.current_period_end) };
  return { key, words, status, term, renews };
}

/* ── the website's own state: ONE rule, lib/site_live.ts (builder list item 261) ── */
export { siteState };
export type { SiteExtra, StateKey };

/* ── who can edit ── */
export interface SeatRow { site_id: string; email: string; role: string; status?: string | null }
export interface StudioSeat { email: string; role: string }
export interface OwnerRow { id: string; name?: string | null; email?: string | null; contact_email?: string | null; contact_id?: string | null }
/** Item 135: does this client have an owner who can sign in? A site made with
 *  "+ New site" has none until Invite the owner: no email on the client row and
 *  no linked contact (the two ways my_client_ids() finds a client). Pure. */
export function hasOwner(c: OwnerRow | null | undefined): boolean {
  return !!c && !!(String(c.email || '').trim() || String(c.contact_email || '').trim() || c.contact_id);
}
export interface TeamMember { who: string; email: string; side: 'studio' | 'client'; role: string; me: boolean; invited: boolean }
/** The studio roles that may open a client's site at all (lib/scope.ts asks bulk_publish). */
export const STUDIO_EDITORS: readonly AgencyRole[] = ['owner', 'admin', 'account_manager'];
// builder item 573: one name for each studio role, Team's own (agency/auth.ts STUDIO_ROLE_WORDS)
const studioRoleWord = (role: string) => (STUDIO_ROLE_NAMES as Record<string, { name: string }>)[role]?.name || role;
/** A site's seats that carry `edit` (lib/site_roles.ts); a reviewer only reviews. Item 53:
 *  an owner seat is a Co-owner, since the site has one owner, the person the client record names.
 *  Item 220: a Designer edits the website too. */
const SEAT_WORDS: Record<string, string> = { business_owner: 'Co-owner', business_staff: 'Staff', developer: 'Developer', designer: 'Designer' };

/** Everyone who can change this site: the studio first, then their side. The
 *  owner counts when they use the full workspace; a client the studio serves
 *  through the portal (an active service link) reviews and approves instead, so
 *  they are not listed. One entry per email. Pure. */
export function teamOf(i: { studio: StudioSeat[]; seats: SeatRow[]; owner?: OwnerRow | null; portalClient: boolean; me: string }): TeamMember[] {
  const me = String(i.me || '').toLowerCase();
  const out: TeamMember[] = [];
  const seen = new Set<string>();
  const add = (m: TeamMember) => { const k = m.email || m.who.toLowerCase(); if (!k || seen.has(k)) return; seen.add(k); out.push(m); };
  for (const s of i.studio) {
    if (!STUDIO_EDITORS.includes(s.role as AgencyRole)) continue;
    const email = String(s.email || '').toLowerCase();
    add({ who: email, email, side: 'studio', role: studioRoleWord(s.role), me: !!me && email === me, invited: false });
  }
  if (i.owner && !i.portalClient && hasOwner(i.owner)) {
    const email = String(i.owner.email || '').toLowerCase();
    add({ who: String(i.owner.name || '').trim() || email, email, side: 'client', role: 'Owner', me: !!me && email === me, invited: false });
  }
  for (const s of i.seats) {
    if (!SEAT_WORDS[s.role] || s.status === 'revoked') continue;
    const email = String(s.email || '').toLowerCase();
    add({ who: email, email, side: 'client', role: SEAT_WORDS[s.role], me: !!me && email === me, invited: s.status === 'invited' });
  }
  return out;
}

/* ── last opened and pins ── */
/** The newest visit per site from rows read newest first. Pure. */
export function lastOpenedBySite(events: Array<{ client_site_id?: string | null; created_at?: string | null }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of events) {
    const id = String(e.client_site_id || ''), at = String(e.created_at || '');
    if (!id || !at) continue;
    if (!out[id] || at > out[id]) out[id] = at;
  }
  return out;
}
export const MAX_PINS = 50;
/** The stored pins: member id → their pinned site ids, newest pin first. Anything
 *  that isn't a uuid is dropped; each list is de-duplicated and capped. Pure. */
export function normalizePins(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [member, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!UUID_RE.test(member) || !Array.isArray(list)) continue;
    const ids = [...new Set(list.map((x) => String(x)).filter((x) => UUID_RE.test(x)))].slice(0, MAX_PINS);
    if (ids.length) out[member] = ids;
  }
  return out;
}
/** Pin (to the front) or unpin one site for one member, leaving everyone else's pins alone. Pure. */
export function setPinned(raw: unknown, memberId: string, siteId: string, pinned: boolean): Record<string, string[]> {
  const all = normalizePins(raw);
  const mine = (all[memberId] || []).filter((x) => x !== siteId);
  const next = pinned ? [siteId, ...mine].slice(0, MAX_PINS) : mine;
  if (next.length) all[memberId] = next; else delete all[memberId];
  return all;
}

/* ── the rows ── */
export interface SitesInput {
  portfolio: ReturnType<typeof buildPortfolio>;   // the active rows (archived stay on Home's Archived view)
  extras: SiteExtra[];
  plans: PlanRow[];
  seats: SeatRow[];
  owners: OwnerRow[];
  portalSites: string[];          // sites whose owner the studio serves through the client portal
  studio: StudioSeat[];
  me: string;
  opened: Record<string, string>;
  pins: string[];
  nowIso: string;
  /** item 145: the sites started from another site or a template, and whether the studio kept what came across */
  copied?: Record<string, { from: string; kept: boolean }>;
  /** builder list item 158: the sites whose Coming soon page is up (lib/coming_soon.ts) */
  comingSoon?: string[];
  /** item 53: the owners' contacts (their names) and any open transfer of ownership, by site */
  contacts?: Array<{ id: string; name?: string | null }>;
  transfers?: Record<string, ReturnType<typeof transferSummary>>;
}
export type SiteCard = ReturnType<typeof buildSites>[number];

/** One row per client site, pinned first (in pin order), then last opened, then
 *  by name. Pure. */
export function buildSites(i: SitesInput) {
  const extra = new Map(i.extras.map((x) => [x.id, x]));
  const planBy = new Map(i.plans.map((p) => [p.client_id, p]));
  const ownerBy = new Map(i.owners.map((o) => [o.id, o]));
  const contactName = new Map((i.contacts || []).map((c) => [c.id, c.name || '']));
  const portal = new Set(i.portalSites);
  const seatsBy = new Map<string, SeatRow[]>();
  for (const s of i.seats) seatsBy.set(s.site_id, [...(seatsBy.get(s.site_id) || []), s]);
  const pinAt = new Map(i.pins.map((id, n) => [id, n]));
  const soon = new Set(i.comingSoon || []);
  const rows = i.portfolio.map((p) => {
    const x = extra.get(p.site_id) || null;
    const clientId = String(x?.client_id || '');
    const state = siteState(p, x, soon.has(p.site_id));
    const hosted = p.edition !== 'monitor';
    return {
      site_id: p.site_id, name: p.name, edition: p.edition,
      state: state.key, state_words: state.words, ...(state.down ? { down: true } : {}),   // builder item 652
      // the address visitors use: their own domain, else the built-in one (never for a watch plan's site we don't host)
      address: hosted ? siteOrigin({ id: p.site_id, custom_domain: p.domain, netlify_site_id: x?.netlify_site_id }) : (p.domain ? `https://${p.domain}` : ''),
      domain: p.domain, domain_registrar: p.domain_registrar, domain_expires_at: p.domain_expires_at,
      plan: planOf(planBy.get(clientId), i.nowIso),
      team: teamOf({ studio: i.studio, seats: seatsBy.get(p.site_id) || [], owner: ownerBy.get(clientId) || null, portalClient: portal.has(p.site_id), me: i.me }),
      tags: p.tags,
      published_at: p.last_published_at,
      updated_at: p.last_change_at || p.last_published_at || x?.created_at || null,
      unpublished_changes: p.unpublished_changes,
      billing_issue: p.billing_issue,
      opened_at: i.opened[p.site_id] || null,
      pinned: pinAt.has(p.site_id),
      // what the thumbnail route can draw: the live page, else the draft; a site
      // we only watch lives on someone else's host, so there is nothing of ours to draw
      thumb: hosted ? (state.key === 'not_live' ? 'draft' : 'live') : null,
      copied: (i.copied && i.copied[p.site_id]) || null,
      // item 135: made with + New site and nobody invited yet (only said when the client was read)
      no_owner: !p.studio_own && ownerBy.has(clientId) && !hasOwner(ownerBy.get(clientId)),
      studio_own: p.studio_own === true,   // builder item 629: the studio's own, so nobody is invited to it
      // item 53: who owns it, in words, and a transfer of ownership still waiting
      owner: hasOwner(ownerBy.get(clientId)) ? ownerWho(ownerBy.get(clientId), contactName.get(String(ownerBy.get(clientId)?.contact_id || '')) || null) : null,
      transfer: (i.transfers && i.transfers[p.site_id]) || null,
    };
  });
  rows.sort((a, b) => {
    const pa = pinAt.has(a.site_id) ? pinAt.get(a.site_id)! : Infinity, pb = pinAt.has(b.site_id) ? pinAt.get(b.site_id)! : Infinity;
    if (pa !== pb) return pa - pb;
    const oa = a.opened_at || '', ob = b.opened_at || '';
    if (oa !== ob) return oa > ob ? -1 : 1;
    return String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });
  });
  return rows;
}

/** Builder item 492: each client site's invoices from the studio that are past due, by the one money
 *  rule (lib/money_state.ts): how many, how much, and the oldest due day. A draft nobody sent, a
 *  payment under way, a paid or void one is never unpaid. Pure. */
export function unpaidBySite(list: Array<MoneyRow & { customer_site_id?: unknown; stripe_url?: unknown; first_sent_at?: unknown; link_gen?: unknown }>, todayYmd: string): Map<string, { count: number; cents: number; since: string }> {
  const out = new Map<string, { count: number; cents: number; since: string }>();
  for (const i of list || []) {
    const site = String(i?.customer_site_id || '');
    if (!site || moneyState({ ...i, not_sent: invoiceNotSent(i) }, todayYmd) !== 'overdue') continue;
    const due = String(i.due_date || '').slice(0, 10);
    const u = out.get(site) || { count: 0, cents: 0, since: due };
    u.count++; u.cents += Math.max(0, Number(i.amount_cents) || 0);
    if (due && (!u.since || due < u.since)) u.since = due;
    out.set(site, u);
  }
  return out;
}

/* ── the domains ── */
export interface DomainIn {
  site_id: string; name: string; edition?: string | null; status?: string | null; last_published_at?: string | null;
  custom_domain?: string | null; domain_registrar?: string | null; domain_expires_at?: string | null; domain_checked_at?: string | null;
  netlify_site_id?: string | null; uptime_ok?: boolean | null; uptime_fail_streak?: number | null; offline_at?: string | null;
  own?: boolean;
  /** item 132: how the last registration lookup went (ok · not_found · failed) */
  domain_lookup_status?: string | null;
  /** item 134: the padlock's end date, and since when the records were right with no padlock on */
  cert_expires_at?: string | null; cert_pending_since?: string | null;
  /** item 134 (findings 3, 5): what the domain shows (latest · old_copy · other · unreachable), and the checklist */
  domain_serving?: string | null; domain_checks?: Array<{ key: string; ok: boolean; words: string; unsure?: boolean }> | null;
  /** item 162 (0162): the transfer lock, who runs the DNS, the registry's status words, since when */
  domain_lock?: boolean | null; domain_dns_host?: string | null; domain_statuses?: string[] | null; domain_registered_at?: string | null;
  /** item 174: from the studio's notes, whether it renews by itself (yes · no · unknown) and when that was confirmed */
  domain_renews?: string | null; domain_renews_confirmed_at?: string | null;
  /** item 222: the studio's ask for access to the records, as the list's pill shows it */
  domain_access?: { status: 'asked' | 'arrived'; since: string | null } | null;
  domain_mail_words?: string | null;   // builder item 363: which email records the daily watch found, in one line
  domain_signed?: boolean | null;      // builder item 364: signed records at the registry (0435)
  /** builder item 553 (0355): the record that keeps the padlock off, in words, and each domain that forwards here as the daily round saw it */
  cert_blocked_by?: string | null; forward_checks?: unknown;
}
export type DomainTone = 'good' | 'warn' | 'bad' | 'quiet';
/** One domain's status in a few words. Expiry first, on the same 30-day line as
 *  Needs you (needs_you.ts), then what the domain is doing for the site. Pure. */
export function domainStatus(d: DomainIn, nowIso: string, zone?: string | null): { key: string; words: string; tone: DomainTone; days_left: number | null } {
  const left = (at: unknown) => endOn(at, nowIso, zone)?.days ?? null;   // builder item 860: on the studio's calendar, as the day beside it is
  const days = left(d.domain_expires_at);
  const is = (key: string, words: string, tone: DomainTone) => ({ key, words, tone, days_left: days });
  const plural = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  // item 162 (review domains finding 6): the registry's own words beat our dates (a lapsed .com's date can jump a year ahead)
  const st = Array.isArray(d.domain_statuses) ? d.domain_statuses : [];
  if (st.includes('pending delete')) return is('registry', 'About to be deleted', 'bad');
  if (st.includes('redemption period')) return is('registry', 'In the redemption period', 'bad');
  if (st.includes('client hold') || st.includes('server hold')) return is('registry', 'On hold at the registry', 'bad');
  if (days !== null && days < 0) return is('expired', `Expired ${plural(-days)} ago`, 'bad');
  if (days !== null && days <= DOMAIN_SOON_DAYS) return is('expiring', days === 0 ? 'Expires today' : `Expires in ${plural(days)}`, 'warn');
  const pe = left(d.cert_expires_at), ends = pe !== null && pe <= PADLOCK_SOON_DAYS ? is('padlock', pe < 0 ? 'Padlock ended' : pe === 0 ? 'Padlock ends today' : `Padlock ends in ${plural(pe)}`, 'warn') : null;
  const down = (Number(d.uptime_fail_streak) || 0) >= DOWN_THRESHOLD ? is('down', 'Not answering', 'bad') : null;
  // builder item 657: the one live rule's word; item 947: while it isn't answering this says so too, or why when its padlock has ended, which its own host renews
  if (d.edition === 'monitor') return (pe !== null && pe < 0 ? ends : down || ends) || is('elsewhere', 'Hosted elsewhere', 'quiet');
  if (!publishedOnce(d)) return is('not_live', 'Site not live yet', 'quiet');
  if (d.offline_at) return is('offline', 'Site offline', 'warn');
  // item 134: the padlock, on the same lines as Home's Needs you (needs_you.ts)
  const stuckH = d.cert_pending_since ? (Date.parse(nowIso) - Date.parse(d.cert_pending_since)) / 3600_000 : null;
  if (d.edition !== 'monitor' && stuckH !== null && Number.isFinite(stuckH) && stuckH >= PADLOCK_STUCK_HOURS) return is('padlock', 'Padlock not on yet', 'warn');
  if (ends) return ends;
  if (down) return down;
  // item 134 (review findings 3 and 5): "Connected" needs the domain to show OUR latest site
  if (d.edition !== 'monitor' && d.domain_serving === 'old_copy') return is('old_copy', 'Showing an old copy', 'bad');
  if (d.edition !== 'monitor' && d.domain_serving === 'other') return is('other_site', 'Showing something else', 'bad');
  if (d.edition !== 'monitor' && Array.isArray(d.domain_checks) && d.domain_checks.some((c) => c && c.ok === false && !c.unsure && c.key !== 'serving')) return is('partly', 'Not fully set up', 'warn');   // a name nobody could look up is no fault (item 677)
  if (d.domain_serving === 'latest') return is('connected', 'Connected', 'good');
  // Nov 12 review, finding 24: "something answered" isn't Connected. Until the page comparison
  // has run (once a day, or Check now), the row says it hasn't been checked. A watched site on
  // its own host has no page of ours to compare, and left above as "Hosted elsewhere".
  return is('checking', 'Not checked yet', 'quiet');
}
/** Every custom domain with its status, provider and expiry, the most urgent
 *  first; and the hosted sites still on their built-in address. Pure. */
export function buildDomains(rows: DomainIn[], nowIso: string, zone?: string | null) {
  const RANK: Record<string, number> = { registry: 0, expired: 1, down: 2, old_copy: 3, other_site: 4, expiring: 5, padlock: 6, partly: 7, offline: 8, checking: 9, not_live: 10, elsewhere: 11, connected: 12 };
  const domains = rows.filter((r) => r.custom_domain && !(r.edition === 'monitor' && freeAddressFrom(r.custom_domain))).map((r) => {   // a builder's free address isn't a domain of theirs to look after
    const st = domainStatus(r, nowIso, zone);
    return {
      domain: String(r.custom_domain), site_id: r.site_id, name: r.name, own: !!r.own,
      status: st.key, status_words: st.words, tone: st.tone, days_left: st.days_left,
      provider: String(r.domain_registrar || ''),
      expires_at: r.domain_expires_at || null,
      expires_on: endOn(r.domain_expires_at, nowIso, zone)?.on || null,   // builder item 860: the day days_left counts to
      checked_at: r.domain_checked_at || null,
      // item 132: a lookup that failed or found no record is said, never a quiet "Not known yet"
      record: r.domain_lookup_status === 'failed' || r.domain_lookup_status === 'not_found' ? 'unreadable' : r.domain_lookup_status === 'ok' ? 'ok' : 'unknown',
      padlock_until: r.cert_expires_at || null,   // item 134; builder item 947: a watched website's too
      // item 134: what was checked, for the row. Builder item 553: a padlock that waits on a record says so first
      checks: [...(r.edition !== 'monitor' && st.key === 'padlock' && r.cert_blocked_by ? [{ ok: false, words: String(r.cert_blocked_by) }] : []),
        ...(r.edition !== 'monitor' && Array.isArray(r.domain_checks) ? r.domain_checks.filter((c) => c && typeof c.words === 'string').map((c) => ({ ok: c.ok === true, words: c.words })) : [])],
      padlock_blocked: r.edition !== 'monitor' && r.cert_blocked_by ? String(r.cert_blocked_by) : '',   // builder item 553
      forward_checks: r.edition !== 'monitor' ? forwardChecksOf(r.forward_checks) : [],   // builder item 553: each forward's renewal and padlock
      // item 162: who runs the DNS (when it isn't the seller), the lock, and what the registry's words mean
      dns_host: r.domain_dns_host && !sameCompany(r.domain_dns_host, r.domain_registrar) ? r.domain_dns_host : '',
      lock: typeof r.domain_lock === 'boolean' ? r.domain_lock : null,
      warnings: registryWarnings(Array.isArray(r.domain_statuses) ? { lock: typeof r.domain_lock === 'boolean' ? r.domain_lock : null, statuses: r.domain_statuses, signed: r.domain_signed === true } : null),   // { key, severity, words }; signed: builder item 364
      registered_at: r.domain_registered_at || null,
      // item 174 (Namecheap's auto-renew in every row): the one fact we can't read from outside, as the studio noted it
      renews: r.domain_renews === 'yes' || r.domain_renews === 'no' ? r.domain_renews : 'unknown',
      renews_confirmed_at: r.domain_renews_confirmed_at || null,
      access: r.domain_access || null,   // item 222: asked for access to the records, or it arrived
      mail_words: r.domain_mail_words || null,   // builder item 363
      hosted: r.edition !== 'monitor',
    };
  });
  domains.sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9)
    || (a.days_left ?? Infinity) - (b.days_left ?? Infinity)
    || a.domain.localeCompare(b.domain));
  const builtin = rows.filter((r) => !r.custom_domain && r.edition !== 'monitor' && r.netlify_site_id)
    .map((r) => ({ address: `${hostedName(r.site_id)}.netlify.app`, site_id: r.site_id, name: r.name, own: !!r.own }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  return { domains, builtin };
}

/* ── the live thumbnail ──
 * Published sites refuse to be framed (frame-ancestors 'none', lib/security_headers.ts),
 * and the app's own policy frames only Stripe, Calendly and Cloudflare, so a card
 * can't simply show the live address. Nor does it go to a screenshot service: that
 * would hand every client's address to a third party and widen the app's policy.
 * Instead the server draws the site's home page with the one renderer publish
 * uses, from the live version (or the draft before the first publish), and the
 * page shows it in a sandboxed frame with scripts off, scaled down. It stays cheap:
 *   • the render is the builder's own cached one (lib/preview_cache.ts, same key), so
 *     a site the builder just previewed costs nothing to draw;
 *   • one small photo per image is signed, not all six sizes (the builder's
 *     preview signs every variant of every photo);
 *   • scripts, frames, preloads and video downloads are taken out;
 *   • the page asks only for the cards on screen, two at a time, and keeps each picture
 *     per version in the browser (builder item 504): its photo links last THUMB_LINK_S,
 *     and keep_until tells the page to let it go an hour before they run out. */
export const THUMB_WIDTH = 800;   // the one photo size a scaled-down home page needs
export const THUMB_LINK_S = 12 * 3600;   // builder item 504: a kept picture's photo links last 12 hours
/** Builder item 504: until when the page may keep a picture drawn now, an hour short of its links. Pure. */
export function thumbKeepUntil(nowMs: number): string {
  return new Date(nowMs + (THUMB_LINK_S - 3600) * 1000).toISOString();
}
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const THUMB_STYLE = '<style>html,body{overflow:hidden!important;scrollbar-width:none}*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent}</style>';
export const THUMB_MAX_CHARS = 1_500_000;

/** The photo size a thumbnail uses for one image: the WebP closest to
 *  THUMB_WIDTH, else whatever is closest. Null for a file that isn't a photo. Pure. */
export function thumbVariant(m: MediaManifestEntry): MediaManifestEntry['variants'][number] | null {
  const imgs = (m.variants || []).filter((v) => v.format !== 'original');
  if (!imgs.length) return null;
  const near = (list: typeof imgs) => list.slice().sort((a, b) => Math.abs(a.width - THUMB_WIDTH) - Math.abs(b.width - THUMB_WIDTH))[0];
  const webp = imgs.filter((v) => v.format === 'webp');
  return near(webp.length ? webp : imgs);
}

/** A rendered home page made fit for a card: no scripts, frames, preloads,
 *  autoplaying video or srcsets, and every image pointed at ONE size. Returns the
 *  html with each image left at its chosen output path, plus the manifest entries
 *  to sign (only the photos the page shows, one size each). Pure. */
export function trimForThumb(html: string, manifest: MediaManifestEntry[]): { html: string; sign: MediaManifestEntry[]; pathOf: Record<string, string> } {
  let out = String(html || '');
  out = out.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, '')
    .replace(/<link\b[^>]*\brel="(?:preload|prefetch|modulepreload|preconnect|dns-prefetch|manifest|icon|apple-touch-icon|alternate|canonical)"[^>]*>/gi, '')
    .replace(/<source\b[^>]*>/gi, '')
    .replace(/\s(?:srcset|sizes)="[^"]*"/gi, '')
    .replace(/\sautoplay\b(?:="[^"]*")?/gi, '')
    .replace(/<video\b/gi, '<video preload="none"')
    .replaceAll('https://preview.invalid', '');
  const pathOf: Record<string, string> = {};   // any variant's output path → the one this thumbnail uses
  const sign: MediaManifestEntry[] = [];
  for (const m of manifest || []) {
    const shown = (m.variants || []).some((v) => out.includes(`"${v.output_path}"`));
    const pick = shown ? thumbVariant(m) : null;
    if (!pick) continue;
    for (const v of m.variants) pathOf[v.output_path] = pick.output_path;
    sign.push({ ...m, variants: [pick] });
  }
  for (const [from, to] of Object.entries(pathOf)) if (from !== to) out = out.replaceAll(`"${from}"`, `"${to}"`);
  out = out.includes('</head>') ? out.replace('</head>', () => `${THUMB_STYLE}</head>`) : THUMB_STYLE + out;
  return { html: out, sign, pathOf };
}

/** Point each chosen photo at its signed address; one that couldn't be signed
 *  becomes a blank pixel, never a broken-image box. Pure. */
export function signThumb(html: string, pathOf: Record<string, string>, signed: Record<string, string>): string {
  let out = html;
  for (const p of new Set(Object.values(pathOf))) out = out.replaceAll(`"${p}"`, `"${signed[p] || PIXEL}"`);
  return out;
}

async function liveSnapshot(siteId: string): Promise<{ snapshot: Snapshot; mediaManifest: MediaManifestEntry[] } | null> {
  const p = await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`);
  const snapId = rowsOf<{ snapshot_id: string | null }>(p)[0]?.snapshot_id;
  if (!snapId) return null;
  const s = await svc(`presence_snapshots?id=eq.${snapId}&site_id=eq.${siteId}&select=content,media_manifest,content_contract_version,template_slug,template_version,created_at,dev_customization`);
  const row = rowsOf<any>(s)[0];
  if (!row || !snapshotContentUsable(row.content)) return null;
  return {
    snapshot: { content: row.content, content_contract_version: row.content_contract_version, template_slug: row.template_slug, template_version: row.template_version, created_at: row.created_at, dev_customization: row.dev_customization ?? null } as Snapshot,
    mediaManifest: (row.media_manifest || []) as MediaManifestEntry[],
  };
}

/** The site's home page for a card: the live version, else the draft (with the
 *  sample words a new site is drawn with). The render goes through the builder's
 *  preview cache under the same key routes/preview.ts uses. Null when there's
 *  nothing to draw. `linkS`: how long its photo links last, in seconds. */
export async function renderThumb(site: SiteRow, linkS = 600): Promise<{ html: string; version: 'live' | 'draft' } | null> {
  const t = getTemplate(site.template_slug, site.template_version);
  if (!t) return null;
  let snapshot: Snapshot, mediaManifest: MediaManifestEntry[], version: 'live' | 'draft' = 'live';
  let blockers = 0, warnings = 0;
  const live = site.last_published_at ? await liveSnapshot(site.id) : null;
  if (live) ({ snapshot, mediaManifest } = live);
  else {
    version = 'draft';
    const d = await serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: new Date().toISOString() });
    const v = validateSnapshot(d.snapshot, t.manifest);   // kept with the cached render, as the builder's preview keeps them
    blockers = v.blockers.length; warnings = v.warnings.length;
    snapshot = withSampleWords(d.snapshot); mediaManifest = d.mediaManifest;
  }
  snapshot = withoutMotion(snapshot);   // builder item 941: a card is a still picture
  const key = previewCacheKey(site.id, 'draft', await computeDrawnHash(snapshot));
  const hit = previewCache.get(key);
  const fileMap = hit ? hit.fileMap : await renderForBuilder(snapshot);
  if (!hit) previewCache.set(key, { fileMap, mediaManifest, blockers, warnings });
  let html = fileMap['index.html'] as string | undefined;
  if (typeof html !== 'string') return null;
  html = pageInOne(html, fileMap, 'picture');
  const trimmed = trimForThumb(html, mediaManifest);
  const signed = trimmed.sign.length ? await previewUrlMap(trimmed.sign, linkS) : {};
  return { html: signThumb(trimmed.html, trimmed.pathOf, signed), version };
}

/* ── the routes ── */
export interface SitesDeps {
  gather: (agencyId: string, nowIso: string) => Promise<PortfolioInput>;
  ownSite: () => Promise<SiteRow | null>;
}
const forbid = (cors: Record<string, string>) => json({ error: 'forbidden', message: 'Your role doesn’t include this.' }, 403, cors);
const notYours = (cors: Record<string, string>) => json({ error: 'not_found', message: 'Not one of your clients.' }, 404, cors);
const EXTRA_COLS = 'id,client_id,netlify_site_id,offline_at,uptime_ok,uptime_fail_streak,domain_checked_at,template_slug,created_at';
/** the Domains page also reads the lookup's result and the padlock (items 132 and 134, migration 0149) */
const DOMAIN_COLS = `${EXTRA_COLS},domain_lookup_status,cert_expires_at,cert_pending_since,domain_serving,domain_checks,domain_lock,domain_dns_host,domain_statuses,domain_registered_at,cert_blocked_by,forward_checks,domain_signed`;   // domain_signed: builder item 364 (0435)   // domain_serving, domain_checks: 0153; domain_lock…domain_registered_at: 0162; cert_blocked_by, forward_checks: builder item 553 (0355)

// ── one domain's side panel (item 162) ──
export const CHECK_NOW_GAP_MS = 60_000;   // "Check now" at most once a minute per domain
// the notes themselves are lib/domain_notes.ts (builder item 822): a domain bought or moved here saves them too
export { normalizeDomainNotes };
export type { DomainNotes };
const RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT'] as const;   // the order the panel lists them in

/** Pure: mail on the domain in one line (review domains finding 23), from its MX and TXT
 *  records and the _dmarc name's TXT. */
export function mailHealth(mx: string[], txt: string[], dmarcTxt: string[]) {
  const spf = txt.some((v) => /^v=spf1\b/i.test(v)), dmarc = dmarcTxt.some((v) => /^v=dmarc1\b/i.test(v));
  const missing = [!spf && 'no SPF record', !dmarc && 'no DMARC record'].filter(Boolean) as string[];
  const takes = mailHosts(mx).length > 0;
  return { has_mail: takes, spf, dmarc,
    words: !takes ? 'No email runs on this domain.' : !missing.length ? 'Email runs here and is protected: SPF and DMARC are both set.' : `Email runs here but isn’t fully protected: ${missing.join(' and ')}.` };
}
const RUNG_WORDS: Record<string, string> = { '30': '30-day', '15': '15-day', '7': '7-day', '1': '1-day', expired: 'After-expiry' };
/** Pure: the domain's story, newest first (finding 23): attached, changed, removed and by
 *  whom, and each expiry reminder that went out. */
export function domainHistory(events: Array<{ action?: string; summary?: string; actor_kind?: string; created_at?: string }>, reminders: Array<{ period?: string; created_at?: string }>, own: boolean) {
  const who = (k?: string) => k === 'system' ? 'automatically' : k === 'operator' ? 'by your studio' : k === 'staff' ? 'by Studio OS' : own ? 'by your studio' : 'by the client';
  const out: Array<{ at: string; words: string }> = [];
  for (const e of events) if (e.created_at && e.summary) out.push({ at: e.created_at, words: `${e.summary}, ${who(e.actor_kind)}` });
  for (const n of reminders) {
    const rung = String(n.period || '').split(':').pop() || '';
    if (n.created_at && RUNG_WORDS[rung]) out.push({ at: n.created_at, words: `${RUNG_WORDS[rung]} reminder sent${own ? '' : /:studio:[^:]+$/.test(String(n.period)) ? ' to you' : ' to the client and you'}` });   // builder item 945
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 8);
}
/** Builder item 945: a website on its own host has the domain the one rule says (lib/portal_address.ts), wherever it was
 *  typed. A record that can't be read stops the step (502, try again): it never means there is no address. */
const atItsAddress = async <T extends { id: string; edition?: string | null; custom_domain?: string | null }>(row: T | undefined): Promise<(T & { studio_only?: true }) | undefined> => (row?.edition === 'monitor' ? (await import('../lib/watched_address.ts')).atItsAddress(row) : row);
/** Everything the side panel shows for one domain: the row, the registry's facts, the
 *  checklist, every record live (finding 24: the client's card stops at six), and the notes. */
async function domainDetail(siteId: string, nowIso: string, zone: string) {
  const row = await atItsAddress(rowsOf<DomainIn & { id: string; domain_registered_name?: string | null; netlify_site_id?: string | null }>(
    await svc(`presence_sites?id=eq.${siteId}&select=${DOMAIN_COLS},edition,status,last_published_at,custom_domain,domain_registrar,domain_expires_at,domain_registered_name&limit=1`).catch(() => ({ ok: false, json: [] })))[0]);   // client_id comes with EXTRA_COLS
  if (!row || !row.custom_domain) return null;
  const ident = rowsOf<{ business_name?: string }>(await svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).catch(() => ({ ok: false, json: [] })))[0];
  const built = buildDomains([{ ...row, site_id: siteId, name: String(ident?.business_name || 'This site') }], nowIso, zone).domains[0];
  const { dnsRecords, twinName } = await import('../lib/domain_health.ts');
  const names = [row.custom_domain, twinName(row.custom_domain, row.domain_registered_name || null)].filter(Boolean) as string[];
  const records: Array<{ name: string; type: string; value: string }> = [];
  await Promise.all(names.flatMap((n) => RECORD_TYPES.map(async (t) => { for (const v of await dnsRecords(n, t)) records.push({ name: n, type: t, value: v }); })));
  records.sort((a, b) => a.name.localeCompare(b.name) || RECORD_TYPES.indexOf(a.type as typeof RECORD_TYPES[number]) - RECORD_TYPES.indexOf(b.type as typeof RECORD_TYPES[number]) || a.value.localeCompare(b.value));
  const statuses = Array.isArray(row.domain_statuses) ? row.domain_statuses : [];
  // item 174: the other domains kept on the site that send their visitors to it
  const forwards = row.netlify_site_id ? await (async () => {
    const [{ getSite }, { forwardsOf }] = await Promise.all([import('../lib/netlify.ts'), import('../lib/domain_notify.ts')]);
    const nf = await getSite(String(row.netlify_site_id)).catch(() => null);
    return nf && nf.ok && nf.site ? forwardsOf(nf.site.domain_aliases || [], row.custom_domain || null) : [];
  })() : [];
  // item 162 (finding 23): mail on the registered name, and the domain's story
  const bare = row.domain_registered_name || (row.custom_domain.startsWith('www.') ? row.custom_domain.slice(4) : row.custom_domain);
  const clientId = (row as { client_id?: string | null }).client_id || null;
  const [mx, txt, dmarcTxt, evQ, ntQ] = await Promise.all([
    dnsRecords(bare, 'MX'), dnsRecords(bare, 'TXT'), dnsRecords(`_dmarc.${bare}`, 'TXT'),
    svc(`presence_change_events?site_id=eq.${siteId}&entity_type=eq.domain&select=action,summary,actor_kind,created_at&order=created_at.desc&limit=6`).catch(() => ({ ok: false, json: [] })),
    clientId ? svc(`presence_plan_notices?client_id=eq.${encodeURIComponent(clientId)}&kind=eq.domain_expiry&period=like.${encodeURIComponent(`exp:${row.custom_domain}:%`)}&select=period,created_at&order=created_at.desc&limit=6`).catch(() => ({ ok: false, json: [] })) : Promise.resolve({ ok: true, json: [] }),
  ]);
  return {
    ...built,
    ...(row.studio_only && !built.own ? { studio_only: true } : {}),   // builder item 945: its reminders go to the studio alone
    dns_host_full: row.domain_dns_host || '',   // the row's dns_host is blank when it's the seller; the panel names it either way
    where: whereToGo(row.domain_registrar, row.domain_dns_host),   // findings 6 and 7: records at the DNS company, renewal at the seller (not `provider`: the row's seller name)
    forwards,   // item 174: other domains that send visitors here
    mail: mailHealth(mx, txt, dmarcTxt),
    history: domainHistory(rowsOf(evQ), rowsOf(ntQ), built.own === true),
    statuses, all_checks: Array.isArray(row.domain_checks) ? row.domain_checks : [],
    records, notes: normalizeDomainNotes(await readReservedJson(siteId, RESERVED_NAMES.domainNotes)),
    // item 222: the studio's ask for access to the records, and where they're kept
    access: built.own ? null : normalizeAccess(await readReservedJson(siteId, RESERVED_NAMES.domainAccess), row.custom_domain),
    access_companies: accessCompanies(whereToGo(row.domain_registrar, row.domain_dns_host).records_at?.company || row.domain_registrar),
  };
}

// ── Ask for access (item 222, Nov 12 review, file 04, finding 2) ──
// POST { company, invite, note, preview }: with preview, the email the client would get and
// nothing written; without, it goes to the client (from the studio, replies to its Inbox) and
// the ask is kept on the client's site. PUT { arrived }: ticked off when access arrives, or
// back to waiting. DELETE: not needed any more. The studio's managers only.
async function domainAccessRoute(req: Request, method: string, siteId: string, own: SiteRow | null, member: AgencyMember, principal: Principal, now: string, cors: Record<string, string>): Promise<Response> {
  if (!can(member.role, 'manage_clients')) return forbid(cors);
  if (own && own.id === siteId) return json({ error: 'own_domain', message: 'This is your studio’s own domain, so there’s no one to ask.' }, 409, cors);
  const site = await atItsAddress(rowsOf<{ id: string; edition: string; custom_domain: string | null; domain_registrar: string | null; domain_dns_host: string | null; domain_serving: string | null }>(
    await svc(`presence_sites?id=eq.${siteId}&select=id,edition,custom_domain,domain_registrar,domain_dns_host,domain_serving&limit=1`).catch(() => ({ ok: false, json: [] })))[0]);
  if (!site || !site.custom_domain) return json({ error: 'no_domain', message: 'This site has no domain of its own to ask about.' }, 409, cors);
  const domain = site.custom_domain.toLowerCase();
  const by = member.email || 'studio';
  const studio = String(member.branding?.display_name || member.agency_name || 'Your studio').trim();
  const asStudio: Principal = { ...principal, scope: { site_id: siteId, name: studio } };   // the client's history says "by your studio"
  let b: Record<string, unknown> | null = null;
  if (method === 'POST' || method === 'PUT') { try { b = await req.json(); } catch { /* answered below */ } }
  if (method === 'PUT') {
    if (!b || typeof b.arrived !== 'boolean') return json({ error: 'bad_request', message: 'Say whether access arrived.' }, 400, cors);
    const arrived = b.arrived;
    const next = await updateReservedJson(siteId, RESERVED_NAMES.domainAccess, (cur) => tickAccess(normalizeAccess(cur, domain), { domain, arrived, by, now }) || {}, by);
    if (next === null) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    await writeChangeEvent({ siteId, entityType: 'domain', action: 'update', summary: arrived ? 'Access to the records arrived' : 'Access to the records marked as not here yet', principal: asStudio, provenance: 'human' }).catch(() => false);
    return json({ data: { access: normalizeAccess(next, domain) } }, 200, cors);
  }
  if (method === 'DELETE') {
    const next = await updateReservedJson(siteId, RESERVED_NAMES.domainAccess, () => ({}), by);
    if (next === null) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    return json({ data: { access: null } }, 200, cors);
  }
  if (method !== 'POST') return json({ error: 'not_found', message: `No route for ${method} access.` }, 405, cors);
  const where = whereToGo(site.domain_registrar, site.domain_dns_host);
  const guide = accessGuide(typeof b?.company === 'string' && b.company ? b.company : (where.records_at?.company || site.domain_registrar));
  if (!guide.shareable) return json({ error: 'cannot_share', message: guide.studio_note, company: guide.company }, 422, cors);
  const invite = cleanInvite(b?.invite, guide.asks);
  const inviteMessage = guide.asks === 'username' ? `Type your studio’s ${guide.company} username.` : 'Type the email address to invite.';
  const facts = await ownerFacts(siteId).catch(() => null);
  const to = ownerEmailsOf(facts)[0] || '';
  // a preview before an address is typed shows where it goes in the steps
  const shown = invite || (guide.asks === 'username' ? `[your ${guide.company} username]` : '[the email you invite]');
  const mail = accessEmail({ domain, company: guide.company, invite: shown, studio, firstName: firstWord(facts?.contact?.name), note: typeof b?.note === 'string' ? b.note : '', connected: site.domain_serving === 'latest' });
  const view = { to, to_name: String(facts?.client?.name || ''), studio, subject: mail.subject, text: mail.text, steps: mail.steps, company: guide.company, called: guide.called, exact: guide.exact, caveat: guide.caveat, studio_note: guide.studio_note, asks: guide.asks, sign_in: guide.sign_in, invite_ok: !!invite, ...(invite ? {} : { invite_message: inviteMessage }) };
  if (b?.preview === true) return json({ data: view }, 200, { ...cors, 'Cache-Control': 'no-store' });
  if (!invite) return json({ error: 'bad_invite', message: inviteMessage }, 400, cors);
  if (!to) return json({ error: 'no_email', message: 'This client has no email on their record yet. Add one there, or copy the message and send it yourself.' }, 409, cors);
  // from the studio, on its brand; a reply lands in the studio's Inbox (a known client: the siteId rule)
  const sent = await sendEmail(to, mail.subject.slice(0, 180), mail.html, own ? await loadEmailBrand(own.id) : undefined, { critical: true, asBusiness: true, ...(own ? { siteId: own.id } : {}) });
  if (!sent) return json({ error: 'send_failed', message: 'That email didn’t go out just now, so nothing changed. Try again in a moment.' }, 502, cors);
  // builder 677 (F254): the email is out and can't be taken back, so the note gets a second try, and when it still doesn't save the answer says so
  const keep = () => updateReservedJson(siteId, RESERVED_NAMES.domainAccess, (cur) => askedAccess(normalizeAccess(cur, domain), { domain, company: guide.company, invite, to, by, now }), by);
  const next = await keep() ?? await keep();
  await writeChangeEvent({ siteId, entityType: 'domain', action: 'update', summary: guide.company === 'Another company' ? 'Asked the client for access to the records' : `Asked the client for access to the records at ${guide.company}`, principal: asStudio, provenance: 'human' }).catch(() => false);
  return json({ data: { ...view, noted: !!next, ...(next ? { access: normalizeAccess(next, domain) } : {}) } }, 200, cors);
}

/** The studio's own time zone, '' when it has none or the read fails (then Pacific, lib/studio_clock.ts). */
async function ownZone(deps: SitesDeps): Promise<string> {
  const own = await deps.ownSite().catch(() => null);
  return own ? await studioZone(own.id).catch(() => '') : '';
}

/** The Sites and Domains routes, or null when the route is someone else's. */
export async function handleAgencySites(req: Request, route: string, method: string, member: AgencyMember, principal: Principal, cors: Record<string, string>, deps: SitesDeps): Promise<Response | null> {
  const now = new Date().toISOString();

  // ── every client site, with what its card and its table row show ──
  if (route === '/agency/sites' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const input = await deps.gather(member.agency_id, now);
    // builder item 615's follow-up: only the websites the studio made or looks after. A workspace made
    // only for a customer's portal (Invite to their portal, no website anywhere) stays off Sites; the
    // customer is on Customers, and their profile offers Create website.
    const portfolio = filterPortfolio(buildPortfolio(input), { own: true }).filter((r) => !r.portal_only);
    const ids = portfolio.map((r) => r.site_id);
    const clientIds = [...new Set((input.sites as Array<{ id: string; client_id?: string }>).filter((s) => ids.includes(s.id)).map((s) => String(s.client_id || '')).filter((x) => UUID_RE.test(x)))];
    const IN = `in.(${ids.join(',')})`;
    const none = Promise.resolve({ ok: true, json: [] as unknown[] });
    const soft = () => ({ ok: false, json: null as unknown });
    const userId = UUID_RE.test(String(principal.userId || '')) ? String(principal.userId) : '';
    // each read is best-effort: a failed one leaves its column empty and `partial` says so
    const [extraQ, planQ, seatQ, ownerQ, linkQ, studioQ, openQ, pins, copiedQ, comingQ] = await Promise.all([
      ids.length ? svc(`presence_sites?id=${IN}&select=${EXTRA_COLS}&limit=1000`).catch(soft) : none,
      clientIds.length ? svc(`presence_entitlements?client_id=in.(${clientIds.join(',')})&product=eq.presence&select=client_id,plan,status,term,current_period_end,trial_ends_at,cancel_at_period_end&limit=1000`).catch(soft) : none,
      ids.length ? svc(`presence_site_members?site_id=${IN}&status=in.(active,invited)&select=site_id,email,role,status&limit=2000`).catch(soft) : none,
      clientIds.length ? svc(`clients?id=in.(${clientIds.join(',')})&select=id,name,email,contact_email,contact_id&limit=1000`).catch(soft) : none,
      ids.length ? svc(`presence_service_links?customer_site_id=${IN}&status=eq.active&select=customer_site_id&limit=1000`).catch(soft) : none,
      svc(`presence_agency_members?agency_id=eq.${member.agency_id}&status=eq.active&select=email,role&limit=200`).catch(soft),
      // "last opened": this member's own visits inside clients, newest first (psae_operator_idx). Only the
      // page loads (the shell reads /portal/context once per page), not each of a page's thirty-odd
      // requests, so the thousand rows reach back a thousand pages, not thirty.
      userId && ids.length ? svc(`presence_scoped_access_events?operator_user_id=eq.${userId}&outcome=eq.allowed&route=eq.${encodeURIComponent('/portal/context')}&select=client_site_id,created_at&order=created_at.desc&limit=1000`).catch(soft) : none,
      deps.ownSite().then(async (own) => (own ? { ok: true, own: true, pins: normalizePins(await readReservedJson(own.id, RESERVED_NAMES.sitePins))[member.member_id] || [] } : { ok: true, own: false, pins: [] as string[] })).catch(() => ({ ok: false, own: false, pins: [] as string[] })),
      // item 145: which sites were started from another site or a template (their copy records)
      ids.length ? svc(`presence_sales_templates?site_id=${IN}&kind=eq.proposal&name=eq.${encodeURIComponent(RESERVED_NAMES.copiedFrom)}&deleted_at=is.null&select=site_id,body&limit=1000`).catch(soft) : none,
      // builder list item 158: which sites show a Coming soon page (it went up; siteState asks whether they've gone live since)
      ids.length ? svc(`presence_sales_templates?site_id=${IN}&kind=eq.proposal&name=eq.${encodeURIComponent(RESERVED_NAMES.comingSoon)}&deleted_at=is.null&select=site_id,body&limit=1000`).catch(soft) : none,
    ]);
    // item 53: the owners' names live on their contacts; one read for every site, and one for open transfers
    const contactIds = [...new Set(rowsOf<OwnerRow>(ownerQ).map((o) => String(o.contact_id || '')).filter((x) => UUID_RE.test(x)))];
    const [contactQ, transfers] = await Promise.all([
      contactIds.length ? svc(`contacts?id=in.(${contactIds.join(',')})&select=id,name&limit=1000`).catch(soft) : none,
      openTransfersFor(ids, now),
    ]);
    const copied: Record<string, { from: string; kept: boolean }> = {};
    for (const r of rowsOf<{ site_id: string; body: string }>(copiedQ)) {
      let rec = null; try { rec = normalizeCopied(JSON.parse(String(r.body || 'null'))); } catch { rec = null; }
      if (rec && holdsCopied(rec)) copied[r.site_id] = { from: rec.from, kept: rec.kept };
    }
    const comingSoon = rowsOf<{ site_id: string; body: string }>(comingQ).filter((r) => {
      try { return typeof (JSON.parse(String(r.body || 'null')) || {}).up_at === 'string'; } catch { return false; }
    }).map((r) => String(r.site_id));
    const rows = buildSites({
      comingSoon,
      portfolio, extras: rowsOf<SiteExtra>(extraQ), plans: rowsOf<PlanRow>(planQ), seats: rowsOf<SeatRow>(seatQ), owners: rowsOf<OwnerRow>(ownerQ),
      portalSites: rowsOf<{ customer_site_id: string }>(linkQ).map((l) => String(l.customer_site_id)),
      studio: rowsOf<StudioSeat>(studioQ), me: member.email, opened: lastOpenedBySite(rowsOf(openQ)),
      pins: pins.pins.filter((id) => ids.includes(id)), nowIso: now, copied,
      contacts: rowsOf<{ id: string; name?: string | null }>(contactQ), transfers,
    });
    // builder item 790: a website on its own host whose address is only in the watched-site record (saved from
    // their profile, or Add a customer) shows it, as their portal does; the card's Change and Remove then reach it.
    // `recorded` says a record is there, so the address box can say its ownership proof goes with Remove.
    const watchedIds = rows.filter((r) => r.edition === 'monitor').map((r) => r.site_id);
    const recorded = watchedIds.length ? await recordedHostsFor(watchedIds) : new Map<string, string>();
    if (recorded) for (const r of rows) {
      const h = recorded.get(r.site_id);
      if (!h || r.edition !== 'monitor') continue;
      (r as typeof r & { recorded?: boolean }).recorded = true;
      if (!r.address) r.address = `https://${h}`;
    }
    let partial = [extraQ, planQ, seatQ, ownerQ, linkQ, studioQ, openQ, copiedQ].some((q) => (q as { ok?: boolean }).ok === false) || !pins.ok || !recorded;
    // builder 668: the cards' days are the studio's own calendar day, not London's. Builder item 860: their domains' too
    const zone = await ownZone(deps), studioDay = todayIn(now, zone);
    for (const r of rows) { const e = endOn(r.domain_expires_at, now, zone); if (e) Object.assign(r, { domain_ends: e.on, domain_days: e.days }); }
    // builder item 534: a client who is leaving says so on their card, with their last day (before 0336: none)
    const leavingQ = ids.length ? await svc(`presence_agency_clients?agency_id=eq.${member.agency_id}&status=eq.active&leaving_until=not.is.null&select=site_id,leaving_until,leaving_told&limit=500`).catch(soft) : await none;
    for (const l of rowsOf<{ site_id: string; leaving_until: string; leaving_told?: LeavingTold | null }>(leavingQ)) {
      const r = rows.find((x) => x.site_id === l.site_id) as (typeof rows)[number] & { domain?: string | null; leaving?: unknown } | undefined;
      if (!r) continue;
      const until = String(l.leaving_until).slice(0, 10);
      r.leaving = { until, ...leavingChip({ until, today: studioDay, held: null, hasDomain: !!r.domain, told: l.leaving_told }) };
    }
    // builder item 909: their work with the studio is ending, and Sites was never told a last day: the card says it as Customers does
    const ownId = (await deps.ownSite().catch(() => null))?.id;
    if (ownId && clientIds.length) {
      const said = await import('../routes/customer_ending.ts').then((m) => m.endingStatuses(ownId, clientIds, studioDay)).catch(() => ({} as Record<string, { key: string; words: string; last_day: string }>));
      const clientOf = new Map((input.sites as Array<{ id: string; client_id?: string }>).map((s) => [s.id, String(s.client_id || '')]));
      for (const r of rows as Array<(typeof rows)[number] & { leaving?: unknown }>) {
        const e = said[clientOf.get(r.site_id) || ''];
        if (e && !r.leaving) r.leaving = { until: e.last_day, words: e.words, tone: e.key === 'ended' ? 'due' : 'calm' };
      }
    }
    // builder item 492: a client who owes the studio says so on their card: an invoice the studio sent
    // them that is past its due date. The card only says it; nothing is ever taken down by itself.
    // privacy-r10 (E): what a client owes is the studio's book, for the roles that reach all of it (plan 2.4)
    const book = ids.length && homeReach(member.role) === 'full' ? await deps.ownSite().catch(() => undefined) : null;
    const overdue = book === undefined ? null : book ? await (await import('./overdue_sites.ts')).overdueWithSites(book.id, (input.sites as Array<{ id: string; client_id?: string | null }>).filter((s) => ids.includes(s.id)), studioDay).catch(() => null) : [];
    if (!overdue) partial = true;
    for (const [siteId, u] of unpaidBySite(overdue || [], studioDay)) {
      const r = rows.find((x) => x.site_id === siteId) as (typeof rows)[number] & { unpaid?: unknown } | undefined;
      if (r) r.unpaid = u;
    }
    // item 154: the Trash (before migration 0154 there's no such state, so it's simply empty)
    const trashQ = await svc(`presence_agency_clients?agency_id=eq.${member.agency_id}&status=eq.trashed&select=site_id,trashed_at,trashed_by,trashed_was_live&order=trashed_at.desc&limit=200`).catch(soft);
    const trash = buildTrash(rowsOf<TrashLink>(trashQ), input.clientNames || {}, now);
    // a studio seat that can't open a client (lib/scope.ts asks bulk_publish) gets no doors into one,
    // and not the client's own people by name
    const canOpen = can(member.role, 'bulk_publish');
    if (!canOpen) for (const r of rows) {
      r.team = r.team.map((t) => (t.side === 'client' ? { ...t, who: 'Someone on their side', email: '' } : t));
      if (r.owner) r.owner = { name: 'The owner', email: '' };
      if (r.transfer) r.transfer = { ...r.transfer, to_email: '', from_email: '' };
    }
    const manage = can(member.role, 'manage_clients');
    // item 53: what the studio is on every client's site, said once (Wix's "Agency · Website Manager")
    // item 198: "8 of 25 sites", by the one rule every door uses (the Trash doesn't count)
    const room = roomOf((input.links || []).filter(isSiteRow).map((l) => l.status), member.client_limit);   // builder item 615: a portal-only workspace isn't a site
    return json({ data: rows, partial, can_open: canOpen, can_pin: pins.own, can_duplicate: manage, can_create: manage, can_trash: manage, can_people: manage, studio_role: canOpen ? 'Website manager' : 'View only', studio_name: member.agency_name || '', trash, trash_days: TRASH_DAYS, room }, 200, cors);
  }

  // ── + New site's gallery and the Templates tab (item 198): the eight built-in
  //    designs with their words, the kinds of business, and the three designs each
  //    kind sees first. The same for every studio, so the page may keep it a while. ──
  if (route === '/agency/designs' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    return json({ data: galleryPayload(listTemplates(), openingsPayload()) }, 200, { ...cors, 'Cache-Control': 'private, max-age=300' });
  }

  // ── + New site (item 135): a site from a business name and, if picked, one of
  //    the studio's starter kits. Nobody is emailed and nobody gets a login: the
  //    client record has no owner until Invite the owner (below). The site joins
  //    the studio's portfolio, so Sites, Home and the doors into it work; it joins
  //    the studio's customers when its owner is invited. The account and the site
  //    are made the one way every customer's are (routes/sales.ts
  //    provisionCustomerAccount, no email: "a studio-managed workspace"). ──
  // ── item 331: "See it full size", a kind's sample site drawn in one design ──
  const sm = route.match(/^\/agency\/designs\/([a-z0-9-]{1,60})\/sample$/);
  if (sm && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const { samplePage } = await import('../lib/kind_samples.ts');
    const q = new URL(req.url).searchParams, opening = q.get('opening') || '';
    const html = await samplePage(q.get('kind'), sm[1], opening);
    if (!html) return json({ error: 'not_found', message: opening ? 'That opening isn’t one of this design’s.' : 'That design isn’t one of the built-in ones.' }, 404, cors);
    return json({ data: { html } }, 200, cors);
  }

  // ── builder item 481: the draft beside + New site's questions, one page at a time, in the design picked. It saves
  //    nothing; it is a POST only so the typed answers ride in the body, out of the address and the logs ──
  const dp = route.match(/^\/agency\/designs\/([a-z0-9-]{1,60})\/draft$/);
  if (dp && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    let body: { photos?: unknown } = {}; try { body = await req.json(); } catch { /* drawn from nothing */ }
    const wantsPhotos = Array.isArray(body?.photos) && body.photos.length > 0;
    const { handleDraftPreview } = await import('./start_answers.ts');
    return handleDraftPreview(dp[1], body, wantsPhotos ? (await deps.ownSite().catch(() => null))?.id || null : null, cors);
  }

  // ── builder item 483: what a customer's questionnaire said, and the photos they sent, for + New site ──
  const sa = route.match(/^\/agency\/customers\/([0-9a-f-]{36})\/start-answers$/i);
  if (sa && method === 'GET') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    const { handleStartAnswers } = await import('./start_answers.ts');
    return handleStartAnswers(sa[1].toLowerCase(), (await deps.ownSite().catch(() => null))?.id || null, cors);
  }

  if (route === '/agency/sites' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    let b: { business_name?: unknown; kit_id?: unknown; template_slug?: unknown; industry_key?: unknown; client_id?: unknown; opening?: unknown; move?: unknown; about?: unknown; make?: unknown; photos?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
    const name = String(b.business_name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) return json({ error: 'bad_request', message: 'Name the business.' }, 400, cors);
    const kitId = b.kit_id == null || b.kit_id === '' ? '' : String(b.kit_id);
    if (kitId && !UUID_RE.test(kitId)) return json({ error: 'not_found', message: 'That starter kit isn’t one of yours.' }, 404, cors);
    // item 198: the look (one of the built-in designs) and the kind of business, both checked
    // before anything is made
    // the openings made for a kind of business: one that is offered, and made with the design sent
    const openingKey = b.opening == null || b.opening === '' ? '' : String(b.opening);
    const kindOpen = openingKey ? kindOpeningStart(openingKey) : null;
    if (openingKey && !kindOpen) return json({ error: 'bad_opening', message: 'That opening isn’t one of the ones offered.' }, 400, cors);
    const sentLook = b.template_slug == null || b.template_slug === '' ? '' : String(b.template_slug);
    if (kindOpen && sentLook && sentLook !== kindOpen.slug) return json({ error: 'bad_opening', message: 'That opening is made with another design.' }, 400, cors);
    const look = kindOpen ? kindOpen.slug : sentLook;
    const lookVersion = look ? latestTemplateVersion(look) : null;
    if (look && !lookVersion) return json({ error: 'bad_template', message: 'That design isn’t one of the built-in ones.' }, 400, cors);
    const industry = b.industry_key == null || b.industry_key === '' ? '' : String(b.industry_key);
    if (industry && !isKnownIndustry(industry)) return json({ error: 'bad_industry', message: 'Pick the kind of business from the list.' }, 400, cors);
    // item 241: Create website on a customer's profile makes the site for THAT customer's record
    const forClient = b.client_id == null || b.client_id === '' ? '' : String(b.client_id);
    if (forClient && !UUID_RE.test(forClient)) return json({ error: 'not_found', message: 'That customer isn’t one of yours.' }, 404, cors);
    // item 198: one rule at every door, the Trash doesn't count (lib/site_room.ts); for a customer, websiteForCustomer asks it
    const list = forClient ? null : await studioList(member.agency_id);
    const room = list ? roomOf(list.map((l) => l.status), member.client_limit) : null;
    if (room?.full) return json({ error: 'client_limit', message: roomFullMessage(room.limit, 'new'), room }, 409, cors);
    // the kit is checked before anything is made, so a wrong one makes nothing
    const kq = kitId ? await svc(`presence_starter_kits?id=eq.${kitId}&agency_id=eq.${member.agency_id}&select=name,payload&limit=1`).catch(() => ({ ok: false, json: null })) : null;
    if (kq && !kq.ok) return json({ error: 'read_failed', nothing: true, message: 'We couldn’t read that template or starter kit just now, so no site was made. Try again in a moment.' }, 502, cors);   // builder item 1237
    const kit = kq ? rowsOf<{ name: string; payload: KitPayload }>(kq)[0] : null;
    if (kitId && !kit) return json({ error: 'not_found', message: 'That starter kit isn’t one of yours.' }, 404, cors);
    let acct: { clientId: string; siteId: string };
    let studioOwn: { id: string } | null = null;   // builder items 483 and 484: where a customer's record and photos are
    if (forClient) {
      const { websiteForCustomer } = await import('../routes/customers.ts');
      // builder item 522: Move this website here asks for their site on its own host to be built here
      studioOwn = await deps.ownSite().catch(() => null);
      const made = await websiteForCustomer(forClient, name, member, studioOwn, { move: b.move === true });
      if (!made.ok) return json({ error: made.error, message: made.message, ...(made.room ? { room: made.room } : {}) }, made.status, cors);
      acct = { clientId: made.clientId, siteId: made.siteId };
    } else {
      const { provisionCustomerAccount } = await import('../routes/sales.ts');   // builder item 505: the sales code loads on first use, not at every wake
      const made = await provisionCustomerAccount({ email: '', businessName: name, plan: 'presence', actorEmail: member.email });
      if (!made.ok || !made.clientId || !made.siteId) return json({ error: made.error || 'provision_incomplete', message: made.message || 'We couldn’t make the site just now — please try again.' }, made.httpStatus || 502, cors);
      const claim = await claimPortfolioSite(member.agency_id, made.siteId, '');
      if (claim !== 'linked' && claim !== 'already') {
        // nothing lingers: the site and its plan go with the client (round eight: said when it doesn't).
        // Only a customer record this request made (with no email it always makes one), never one it found.
        const { undoDelete, noteLeftBehind, LEFT_BEHIND } = await import('../lib/undo_left.ts');
        const cleared = made.createdClient === true
          ? await undoDelete(`clients?id=eq.${made.clientId}`, 'a new site made with + New site, and its customer record')
          : (await noteLeftBehind('a new site made with + New site', 'its customer record was not made by this request, so it was kept'), false);
        return json({ error: 'write_failed', message: `The site didn’t save — please try again.${cleared ? '' : LEFT_BEHIND}` }, 502, cors);
      }
      acct = { clientId: made.clientId, siteId: made.siteId };
    }
    // item 198: the kind of business is the site's industry_key (Settings → Kind of business),
    // and the design its look, the way Styles sets it. A saved template brings its own look,
    // so a design isn't applied under one. Neither undoes the site if it doesn't save.
    let lookOut: { slug: string; name: string; applied: boolean } | null = null;
    let industryOut: { key: string; applied: boolean } | null = null;
    if (industry) {
      const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: acct.siteId, industry_key: industry }) }).catch(() => null);
      industryOut = { key: industry, applied: !!w?.ok };
    }
    if (look && lookVersion && !(kit && kit.payload.layout)) {
      const tpl = getTemplate(look, lookVersion);
      const w = await svc(`presence_sites?id=eq.${acct.siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ template_slug: look, template_version: lookVersion }) }).catch(() => null);
      lookOut = { slug: look, name: tpl?.manifest.name || look, applied: !!w?.ok };
      if (w?.ok) await writeChangeEvent({ siteId: acct.siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Started with the ${lookOut.name} design`, principal, provenance: 'human', fields: ['template_slug'] }).catch(() => {});
    }
    // the kit, on its own: a kit that won't apply never undoes the site (the page offers it again)
    let kitOut: { id: string; name: string; applied?: Record<string, unknown>; skipped?: string[]; failed?: boolean; part?: boolean } | null = null;
    if (kit) {
      // a template (item 145) brings pages too: its copied words and photos are recorded under its name, as Apply does;
      // item 512: and the rest of its set-up, switched off, with the site keeping which template it came from
      const tpl = !!kit.payload.layout;
      try { kitOut = { id: kitId, name: kit.name, ...(await applyKitTo(kit.payload, acct.siteId, principal, `Started from the “${kit.name}” ${tpl ? 'template' : 'starter kit'}`, { label: `your “${kit.name}” ${tpl ? 'template' : 'starter kit'}`, ...(tpl ? { kit: { id: kitId, name: kit.name } } : {}) })) }; }
      catch (e) { kitOut = { id: kitId, name: kit.name, failed: true, ...(copyStopAnswer(e)?.body.nothing ? {} : { part: true }) }; }   // `part`: some of it may be there (builder item 1231)
    }
    // item 330: the design's own opening and fonts, last, so a starter kit's colours still land
    // first; a saved template brings its own look, so it gets neither. An opening made for a kind
    // of business takes the design's place, and its look goes on over the kit's colours.
    const own = kit && kit.payload.layout;
    const opening = own ? null : kindOpen ? await applyKindOpening(acct.siteId, kindOpen, principal).catch(() => null) : await startOpening(acct.siteId, principal).catch(() => null);
    // builder item 454: every new site opens with a photo of its kind of business, so the opening
    // picked arrives as it was pictured: stock, else the kind's stand-in (lib/cover_photo.ts). The
    // card says which, or that none came. A saved template brings its own photos.
    // builder items 481 to 484: the sheet's answers land as they are, before any AI (agency/site_start.ts): their
    // services, town and own words, a booking page and a blog when ticked, their own photos in place of the
    // stand-ins, and a customer's phone and email from their record. A saved template brings its own words,
    // so it gets only the phone and email.
    const { cleanStart, startSite } = await import('./site_start.ts');
    const record = forClient ? await (await import('./first_draft.ts')).recordContact(forClient, studioOwn?.id || null).catch(() => null) : null;
    // builder item 809: a saved template never brings business details, so its site still takes the facts Publish needs
    const start = await startSite({ siteId: acct.siteId, name, industry: industry || 'generic', ask: cleanStart(own ? { facts: (b as { facts?: unknown }).facts } : b), principal, clientId: forClient || null, ownSiteId: studioOwn?.id || null, record }).catch(() => null);
    const cover = own ? null : await (await import('../lib/cover_photo.ts')).ensureCoverPhoto(acct.siteId, industry || 'generic', principal).catch(() => null);
    // builder item 873: the card calls what the business offers what the site's own pages call it ("3 products")
    const words = tradeWords(siteVocab(industryOut?.applied ? industry : '', own ? own.template_slug : lookOut?.applied ? look : ''));
    return json({ data: { site_id: acct.siteId, client_id: acct.clientId, name, kit: kitOut, look: lookOut, industry: industryOut, words, opening, photo: start?.cover_theirs ? 'theirs' : cover ? cover.photo : null, for_customer: !!forClient, start } }, 201, cors);
  }

  // ── every domain: the clients' and the studio's own ──
  if (route === '/agency/domains' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    const input = await deps.gather(member.agency_id, now);
    // builder item 615's follow-up: a workspace made only for a customer's portal has no domain, and is
    // no website, so it isn't on Sites' Domains either
    const portfolio = filterPortfolio(buildPortfolio(input), { own: true }).filter((r) => !r.portal_only);
    const ids = portfolio.map((r) => r.site_id);
    const soft = () => ({ ok: false, json: null as unknown });
    const [extraQ, own, zone] = await Promise.all([
      ids.length ? svc(`presence_sites?id=in.(${ids.join(',')})&select=${DOMAIN_COLS}&limit=1000`).catch(soft) : Promise.resolve({ ok: true, json: [] as unknown[] }),
      homeReach(member.role) === 'full' ? deps.ownSite().catch(() => null) : Promise.resolve(null),   // privacy-r10 (L4): the studio's own domain, whole-book roles only
      ownZone(deps),
    ]);
    const extra = new Map(rowsOf<SiteExtra>(extraQ).map((x) => [x.id, x]));
    const list: DomainIn[] = portfolio.map((p) => ({ ...(extra.get(p.site_id) || {}), site_id: p.site_id, name: p.name, edition: p.edition, status: p.status, last_published_at: p.last_published_at, custom_domain: p.domain, domain_registrar: p.domain_registrar, domain_expires_at: p.domain_expires_at }));
    if (own && !ids.includes(own.id)) {
      const ownQ = await svc(`presence_sites?id=eq.${own.id}&select=${DOMAIN_COLS},domain_registrar,domain_expires_at&limit=1`).catch(soft);
      const x = rowsOf<SiteExtra & { domain_registrar?: string; domain_expires_at?: string }>(ownQ)[0] || {};
      list.push({ ...x, site_id: own.id, name: String(member.branding?.display_name || member.agency_name || 'Your studio'), edition: own.edition, status: own.status, last_published_at: own.last_published_at, custom_domain: own.custom_domain, own: true });
    }
    // item 174: "renews by itself" from the studio's notes, every domain in one read
    const noteIds = list.filter((d) => d.custom_domain).map((d) => d.site_id);
    if (noteIds.length) {
      // item 222: and the asks for access, in the same read
      const nq = await svc(`presence_sales_templates?site_id=in.(${noteIds.join(',')})&kind=eq.proposal&name=in.(${encodeURIComponent(RESERVED_NAMES.domainNotes)},${encodeURIComponent(RESERVED_NAMES.domainAccess)},${encodeURIComponent(RESERVED_NAMES.domainMail)})&deleted_at=is.null&select=site_id,name,body,updated_at&order=updated_at.desc&limit=2000`).catch(soft);
      const notes = new Map<string, DomainNotes>(), asks = new Map<string, unknown>(), mail = new Map<string, unknown>();
      for (const row of rowsOf<{ site_id: string; name?: string; body?: string }>(nq)) {
        const into = row.name === RESERVED_NAMES.domainAccess ? asks : row.name === RESERVED_NAMES.domainMail ? mail : notes;
        if (into.has(row.site_id)) continue;   // the newest row wins, like every reserved read
        try { const v = JSON.parse(String(row.body || 'null')); if (into === notes) notes.set(row.site_id, normalizeDomainNotes(v)); else into.set(row.site_id, v); } catch { /* an unreadable row reads as none */ }
      }
      for (const d of list) {
        const n = notes.get(d.site_id); if (n) { d.domain_renews = n.renews; d.domain_renews_confirmed_at = n.renews_confirmed_at; }
        d.domain_access = d.own ? null : accessBadge(normalizeAccess(asks.get(d.site_id), d.custom_domain));
        const m = mail.get(d.site_id) as { words?: unknown } | undefined;
        d.domain_mail_words = m && typeof m.words === 'string' ? m.words : null;   // builder item 363
      }
    }
    return json({ data: buildDomains(list, now, zone), partial: (extraQ as { ok?: boolean }).ok === false || !!input.addressesUnread }, 200, cors);
  }

  // ── one domain: the side panel, the studio's notes, and "Check now" (item 162, review domains
  //    findings 9, 10, 23 and 24). A client of this studio's, or the studio's own site. ──
  {
    const dm = route.match(/^\/agency\/domains\/([0-9a-f-]{36})(?:\/(notes|check|access))?$/);
    if (dm) {
      const siteId = dm[1], what = dm[2] || '';
      if (!can(member.role, 'read')) return forbid(cors);
      const own = homeReach(member.role) === 'full' ? await deps.ownSite().catch(() => null) : null;   // privacy-r10 (L4)
      if (!(own && own.id === siteId) && !(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
      // privacy-r10 (L5): the studio's own domain is its settings: Owners and Admins change its notes and check it
      const manageCap = own && own.id === siteId ? 'manage_branding' as const : 'manage_clients' as const;
      if (what === 'notes' && method === 'PUT') {
        if (!can(member.role, manageCap)) return forbid(cors);
        let b: unknown = null; try { b = await req.json(); } catch { /* answered below */ }
        if (!b || typeof b !== 'object') return json({ error: 'bad_request', message: 'Send the notes to save.' }, 400, cors);
        // item 174: only the fields sent change (the list's "renews by itself" switch sends one),
        // merged compare-and-swap so two people saving at once both land
        const sent = Object.fromEntries(Object.entries(b as Record<string, unknown>).filter(([k]) => ['account', 'renews', 'renews_confirmed_at', 'note'].includes(k)));
        const next = await saveDomainNotes(siteId, sent, member.email || null, now, member.email || 'studio');
        if (!next) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
        return json({ data: next }, 200, cors);
      }
      if (what === 'check' && method === 'POST') {
        // builder item 396 (review file 06): a check can send the client's renewal reminder and
        // the "your site is live" email, so it asks for the manager role, as the notes and Ask for
        // access do. A view-only seat reads the panel and its last check.
        if (!can(member.role, manageCap)) return forbid(cors);
        const sq = await atItsAddress(rowsOf<{ id: string; client_id: string; custom_domain: string | null; netlify_site_id: string | null; edition: string | null; cert_pending_since: string | null; domain_checked_at: string | null; forward_checks?: unknown }>(
          await svc(`presence_sites?id=eq.${siteId}&select=id,client_id,custom_domain,netlify_site_id,edition,cert_pending_since,domain_checked_at,forward_checks&limit=1`))[0]);
        if (!sq || !sq.custom_domain) return json({ error: 'no_domain', message: 'This site has no domain of its own to check.' }, 409, cors);
        const since = sq.domain_checked_at ? Date.parse(now) - Date.parse(sq.domain_checked_at) : Infinity;
        if (since < CHECK_NOW_GAP_MS) return json({ error: 'too_soon', message: 'Checked a moment ago. Give it a minute before checking again.' }, 429, cors);
        await (await import('../commerce/lifecycle.ts')).checkOneDomain({ ...sq, custom_domain: sq.custom_domain }, now);
        const detail = await domainDetail(siteId, now, await ownZone(deps));
        return detail ? json({ data: { ...detail, access_invite: detail.own ? '' : member.email || '', can_manage: true } }, 200, cors) : notYours(cors);   // item 222: as the panel's read
      }
      if (what === 'access') return domainAccessRoute(req, method, siteId, own, member, principal, now, cors);   // item 222
      if (what === '' && method === 'GET') {
        const detail = await domainDetail(siteId, now, await ownZone(deps));
        // item 222: the address Ask for access invites, unless the studio types another
        // item 396: whether this seat may press Check now and save notes (the page greys them otherwise)
        return detail ? json({ data: { ...detail, access_invite: detail.own ? '' : member.email || '', can_manage: can(member.role, manageCap) } }, 200, { ...cors, 'Cache-Control': 'no-store' }) : notYours(cors);
      }
      return null;
    }
  }

  const m = route.match(/^\/agency\/sites\/([0-9a-f-]{36})\/(thumb|pin|duplicate|copied|invite|trash|restore|runs|first-draft|leaving|address)$/);
  if (!m) return null;
  const siteId = m[1], what = m[2];

  // ── + New site's optional first draft (item 332): the starter draft into the site's private draft ──
  if (what === 'first-draft' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const site = rowsOf<SiteRow>(await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`))[0];
    if (!site || site.edition === 'monitor') return notYours(cors);
    const { handleFirstDraft } = await import('./first_draft.ts');
    return handleFirstDraft(req, site, principal, cors, (await deps.ownSite().catch(() => null))?.id || null);
  }

  // ── a card's live thumbnail ──
  if (what === 'thumb' && method === 'GET') {
    if (!can(member.role, 'read')) return forbid(cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const site = rowsOf<SiteRow>(await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`))[0];
    if (!site) return notYours(cors);
    if (site.edition === 'monitor') return json({ error: 'hosted_elsewhere', message: 'This site lives on their own host.' }, 404, cors);
    try {
      const t = await renderThumb(site, THUMB_LINK_S);   // builder item 504: kept per version, so its links last
      if (!t) return json({ error: 'nothing_to_draw', message: 'There’s nothing to draw yet.' }, 404, cors);
      if (t.html.length > THUMB_MAX_CHARS) return json({ error: 'too_big', message: 'This page is too big to draw small.' }, 422, cors);
      // builder item 504: the page keeps it per version until keep_until; never a shared cache's
      return json({ data: { ...t, keep_until: thumbKeepUntil(Date.now()) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
    } catch (e) {
      console.error('thumb render failed:', (e as Error)?.message);
      return json({ error: 'render_failed', message: 'We couldn’t draw this site just now.' }, 500, cors);
    }
  }

  // ── pin a site to the top of YOUR Sites page (item 45) ──
  // ── Builder item 387: "They can publish and run their website", one switch per client. Off
  //    (the default), the studio keeps Publish, Take offline, the template, the domain and who
  //    works on the site; on, the client may do those too (lib/studio_holds.ts). Reading it is
  //    any seat's; changing it is a manager's, as the client's other settings are. ──
  if (what === 'runs' && (method === 'GET' || method === 'PUT')) {
    if (!can(member.role, 'read')) return forbid(cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const linkAt = `presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${member.agency_id}`;
    const answer = (row: { client_runs_site?: unknown; client_runs_site_at?: unknown; client_runs_site_by?: unknown } | null) => json({ data: {
      site_id: siteId, on: row?.client_runs_site === true, at: typeof row?.client_runs_site_at === 'string' ? row.client_runs_site_at : null,
      by: typeof row?.client_runs_site_by === 'string' && row.client_runs_site_by ? row.client_runs_site_by : null, can_change: can(member.role, 'manage_clients'),
    } }, 200, { ...cors, 'Cache-Control': 'no-store' });
    if (method === 'GET') {
      const r = await svc(`${linkAt}&select=client_runs_site,client_runs_site_at,client_runs_site_by&limit=1`);
      return answer(r.ok && Array.isArray(r.json) ? r.json[0] || null : null);   // before migration 0265: off
    }
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    let b: { on?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
    if (typeof b.on !== 'boolean') return json({ error: 'bad_request', message: 'Say on true or false.' }, 400, cors);
    const w = await svc(linkAt, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ client_runs_site: b.on, client_runs_site_at: new Date().toISOString(), client_runs_site_by: member.email || '' }) });
    const row = w.ok && Array.isArray(w.json) ? w.json[0] || null : null;
    if (!row) return json({ error: 'write_failed', message: 'That didn’t save just now. Try again in a moment.' }, 502, cors);
    return answer(row);
  }

  if (what === 'pin' && method === 'PUT') {
    if (!can(member.role, 'read')) return forbid(cors);
    let b: { pinned?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
    if (typeof b.pinned !== 'boolean') return json({ error: 'bad_request', message: 'Say pinned true or false.' }, 400, cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const own = await deps.ownSite();
    if (!own) return json({ error: 'no_studio_site', message: 'Pins are kept on your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    const pinned = b.pinned;
    const stored = await updateReservedJson(own.id, RESERVED_NAMES.sitePins, (cur) => setPinned(cur, member.member_id, siteId, pinned), member.email);
    if (!stored) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
    return json({ data: { site_id: siteId, pinned, pins: stored[member.member_id] || [] } }, 200, cors);
  }

  // ── Duplicate site (item 45): a NEW customer's site starts from this one. The
  //    page creates the customer first (POST /sales/customers, the Add a customer
  //    flow) and sends the new site here. Starter kits do the copying
  //    (agency/kit_io.ts): services, FAQs, voice, colors and industry, fill-only-
  //    empty; and since item 145 the pages too: every section with its words and
  //    copies of its photos, the menu, the look. The old business's name in the
  //    words becomes the new one, and publishing lists whatever is still exactly
  //    as copied until it is changed or kept (lib/site_layout.ts). Business
  //    details, reviews, testimonials, posts and contacts are never copied. ──
  if (what === 'duplicate' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    let b: { site_id?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
    const target = String(b.site_id || '');
    if (!UUID_RE.test(target) || target === siteId) return json({ error: 'bad_request', message: 'Send the new site to start.' }, 400, cors);
    const ids = await agencySiteIds(member.agency_id, true);
    if (!ids.includes(siteId) || !ids.includes(target)) return notYours(cors);
    const [src, dst] = await Promise.all([siteId, target].map(async (id) => rowsOf<SiteRow>(await svc(`presence_sites?id=eq.${id}&select=${SITE_COLS}&limit=1`))[0]));
    if (!src || !dst) return notYours(cors);
    if (publishedOnce(dst)) return json({ error: 'not_new', message: 'Duplicate only starts a new site — that one is already live.' }, 409, cors);
    if (src.edition === 'monitor' || dst.edition === 'monitor') return json({ error: 'hosted_elsewhere', message: 'A site that lives on their own host has no setup here to copy.' }, 409, cors);
    const names = rowsOf<{ id: string; name: string }>(await svc(`clients?id=eq.${src.client_id}&select=id,name&limit=1`).catch(() => null));
    const from = String(names[0]?.name || 'another site').trim();
    // builder item 1231: a press that stops says whether it left nothing on the new site, which it only knows when no
    // copy ever began there; and a press after one whose answer was lost goes on from what that one brought
    let applied: Awaited<ReturnType<typeof applyKitTo>>, read = false;
    try {
      const kit = await kitFromSite(src.id);
      kit.layout = await layoutFromSite(src.id, { label: from, studio: member });
      // a site with no pages of its own still passes on its look
      if (!kit.layout.template_slug) kit.layout.template_slug = src.template_slug || null;
      read = true;
      applied = await applyKitTo(kit, dst.id, principal, `Started from ${from}’s setup`, { again: true, studio: member, from: src.id });
    } catch (e) {
      const stop = copyStopAnswer(e);
      if (!stop) throw e;
      return json({ ...stop.body, ...(!read && !(await copyBegan(dst.id)) ? { nothing: true } : {}) }, stop.status, cors);
    }
    const paged = applied.layout && applied.layout.applied ? applied.layout : null;
    let look = paged ? paged.look : null;
    if (!paged) {
      // the look on its own, when no pages came across: the source's template at its latest version, as Styles would set it
      const version = latestTemplateVersion(src.template_slug);
      const tpl = version ? getTemplate(src.template_slug, version) : null;
      if (tpl && src.template_slug !== dst.template_slug) {
        const w = await svc(`presence_sites?id=eq.${dst.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ template_slug: src.template_slug, template_version: version }) });
        if (w.ok) {
          look = tpl.manifest.name;
          await writeChangeEvent({ siteId: dst.id, entityType: 'settings', entityId: null, action: 'update', summary: `Changed the site’s look to ${tpl.manifest.name}`, principal, provenance: 'human', fields: ['template_slug'] });
        } else { applied.skipped.push('the look (that didn’t save)'); applied.unfinished = true; }
      } else if (tpl) look = tpl.manifest.name;
    }
    const pages = paged ? { pages: paged.pages, sections: paged.sections, menu: paged.menu, photos: paged.photos, photos_failed: paged.photos_failed, ...(paged.photos_over ? { photos_over: paged.photos_over } : {}) } : null;
    return json({ data: { site_id: dst.id, from_site_id: src.id, look, applied: applied.applied, pages, skipped: applied.skipped, ...(applied.unfinished ? { unfinished: true } : {}) } }, 200, cors);
  }

  // ── Keep them as they are (item 145): the studio has looked at what Duplicate
  //    or a template copied onto this site, and it may publish as it is. ──
  if (what === 'copied' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    let b: { keep?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
    if (b.keep !== true) return json({ error: 'bad_request', message: 'Say keep: true.' }, 400, cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const rec = await keepCopied(siteId, member.email);
    if (!rec) return json({ error: 'not_found', message: 'Nothing was copied onto this site.' }, 404, cors);
    await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Kept the words and photos copied from ${rec.from} as they are`, principal, provenance: 'human' }).catch(() => {});
    return json({ data: { site_id: siteId, copied: { from: rec.from, kept: rec.kept } } }, 200, cors);
  }

  // ── Invite the owner (item 135): the later, separate step for a site made with
  //    + New site. Their login (commerce/account.ts attachOwnerLogin), then what
  //    Add a customer does for a new customer: the studio's project and portal
  //    link, the person in the studio's contacts, and the sign-in email on the
  //    studio's brand. An email that already has an account is refused, never
  //    attached. Nothing on the site changes and nothing is published. ──
  if (what === 'invite' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    let b: { email?: unknown; name?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
    const email = String(b.email ?? '').trim().toLowerCase().slice(0, 160);
    const person = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!validEmail(email)) return json({ error: 'validation', message: 'Enter their email — that’s where the sign-in link goes.' }, 422, cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const site = rowsOf<{ id: string; client_id: string | null }>(await svc(`presence_sites?id=eq.${siteId}&select=id,client_id&limit=1`))[0];
    const client = site?.client_id ? rowsOf<OwnerRow>(await svc(`clients?id=eq.${site.client_id}&select=id,name,email,contact_email,contact_id&limit=1`))[0] : null;
    if (!client) return notYours(cors);
    if (hasOwner(client)) return json({ error: 'has_owner', message: 'This site already has an owner.' }, 409, cors);
    const own = await deps.ownSite();
    if (!own) return json({ error: 'no_studio_site', message: 'Invitations go out from your studio’s own site, and this sign-in doesn’t have one.' }, 409, cors);
    // builder item 868: someone in Recently deleted comes back first, whole. When that can't be done nothing is made and nobody is emailed
    const back = await (await import('../lib/deleted_customer.ts')).bringBackDeleted(own.id, client.id, siteId).catch(() => 'failed' as const);
    if (back === 'failed') return json({ error: 'write_failed', message: 'We couldn’t get their project ready just now, so nothing was sent. Please try again in a moment.' }, 502, cors);
    // builder 888: read before the login is made, and after they are back. A failed read stops here, and Invite can be pressed again
    const links = await linksForCustomer(client.id);
    const login = await attachOwnerLogin(client.id, email, person || String(client.name || ''));
    if (!login.ok) return inviteRefused(login.error, cors);
    const label = String(client.name || '').trim() || 'New customer';
    // best-effort from here, as in Add a customer: the login is the truth
    const { bridgeCustomerToStudio, ensureConnectContact, linkContactToCustomer, sendCustomerInvite } = await import('../routes/sales.ts');   // builder item 505: the sales code loads on first use, not at every wake
    await bridgeCustomerToStudio({ agencySiteId: own.id, clientId: client.id, customerSiteId: siteId, label, links }).catch(() => null);
    const ct = await ensureConnectContact(own.id, email, person).catch(() => null);
    await linkContactToCustomer(own.id, ct?.id, client.id).catch(() => {});
    await svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${member.agency_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ owner_email: email }) }).catch(() => null);
    const invited = await sendCustomerInvite(own.id, email, true).catch(() => false);
    // builder item 192: the page to share when the email didn't go out (it shows this studio's name)
    const portal_url = `${appBase()}/portal.html?studio=${own.id}`;
    return json({ data: { site_id: siteId, email, invited, portal_url, ...(back ? { restored: back.name, people_note: back.people_note } : {}) } }, 200, cors);
  }

  // ── Move to trash (item 154): the site goes offline (the short "temporarily
  //    offline" page; nothing is deleted) and out of every list, into the Trash at
  //    the foot of Sites. For TRASH_DAYS one press restores it; then the daily job
  //    deletes it for good (ops/site_trash.ts). The state is written first, so a
  //    database without migration 0154 refuses before anything goes offline. ──
  if (what === 'trash' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    const own = await deps.ownSite().catch(() => null);
    return moveAnswer(await trashClientSite(siteId, member, principal, own), cors);
  }

  // ── Builder item 361: a site on its own host gets its address from its card ──
  // The real clients' sites stay on their own platforms (Eric, Dec 6), and their cards read
  // "Hosted elsewhere · No address yet", so Domains, the renewal reminders and the 15-minute
  // check had nothing to look at. The address is the site's domain here: the daily domain watch
  // reads its renewal date and the round checks it answers, padlock included. Nothing on their
  // website or their records is touched. A site Studio OS hosts connects its domain in the editor.
  // Builder item 649: once saved it can be changed, POST again, or taken off, DELETE. What the
  // daily watch learned about the old address goes with it, so its renewal date never shows
  // against the new one; the next round reads the new one afresh.
  if (what === 'address' && (method === 'POST' || method === 'DELETE')) {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const site = rowsOf<SiteRow>(await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`))[0];
    if (!site) return notYours(cors);
    if (site.edition !== 'monitor') return json({ error: 'hosted_here', message: 'This website is hosted here: connect its domain from Website, Domain.' }, 409, cors);
    const before = String(site.custom_domain || '');
    // Builder item 790 (live Dec 14): the address also lives in the watched-site record (Add a customer, "watch
    // it", the Monitor card), which the portal, Search Console and the 15-minute round read first. Remove took
    // off only the domain, so the client's portal kept saying "Your website is live" at the old address. Both
    // go now, and a change moves the record too. The record is read first: a read that fails changes nothing.
    const kept = await readRecordedAddress(siteId);
    if (kept === 'failed') return json({ error: 'read_failed', message: 'We couldn’t check their address just now, so nothing changed. Try again in a moment.' }, 502, cors);
    if (method === 'DELETE') {
      // PR 718 review: the domain first, then the record, whose ownership proof can't be put back. If the record
      // can't go after that, it is still read first everywhere, and pressing Remove again finishes it.
      if (before) {
        const off = await svc(`presence_sites?id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ custom_domain: null, ...OLD_ADDRESS_FACTS }) }).catch(() => null);
        if (!off || !off.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again in a moment.' }, 502, cors);
      }
      if (kept && !(await forgetRecordedAddress(siteId))) return json({ error: 'write_failed', message: 'That didn’t save. Press Remove the address again in a moment.' }, 502, cors);
      return json({ data: { site_id: siteId, domain: null, address: null, removed: before || recordedHost(kept) || null } }, 200, cors);
    }
    let b: { address?: unknown } = {}; try { b = await req.json(); } catch { /* checked below */ }
    // builder item 945: the checks the customer's page makes too. The address it is known at already, on their record alone or on
    // both, keeps what the daily watch read about it ("Remind them too" on Domains saves that one here)
    const { host, no } = await (await import('../lib/watched_address.ts')).typedAddress(b.address, siteId, cors);
    if (no) return no;
    const w = await svc(`presence_sites?id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify(host === elsewhereHost(site, kept) ? { custom_domain: host, domain_checked_at: null } : { custom_domain: host, ...OLD_ADDRESS_FACTS }) }).catch(() => null);
    if (!w || !w.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again in a moment.' }, 502, cors);
    // builder item 790: a record of another address moves to this one (a press again finishes it); none is made here.
    // PR 718 review: the proof was for the old address, so the checks that wait for one (health, speed, its pages)
    // wait again; the answer says so, and the card's words with it. The 15-minute check carries on meanwhile.
    const moved = !!kept && recordedHost(kept) !== host;
    if (moved && !(await moveRecordedAddress(siteId, host))) return json({ error: 'write_failed', message: 'That didn’t save. Try again in a moment.' }, 502, cors);
    return json({ data: { site_id: siteId, domain: host, address: `https://${host}`, ...(moved ? { proof_needed: true } : {}) } }, 200, cors);
  }

  // ── Client is leaving (builder item 534): the website stays up until a last day, the client
  //    gets their hand-over pack drawn from the live site, and the daily watch says when their
  //    domain has moved (agency/client_leaving.ts, ops/client_leaving.ts). DELETE: staying. ──
  if (what === 'leaving' && (method === 'POST' || method === 'DELETE')) {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notYours(cors);
    const own = await deps.ownSite().catch(() => null);
    return leavingRoute(req, method, siteId, member, principal, own, cors);
  }

  // ── Restore from the trash (item 154): back in every list. A site that was
  //    taken offline stays offline until it is published or brought back online. ──
  if (what === 'restore' && method === 'POST') {
    if (!can(member.role, 'manage_clients')) return forbid(cors);
    const own = await deps.ownSite().catch(() => null);
    return moveAnswer(await restoreClientSite(siteId, member, principal, own), cors);
  }
  return null;
}

// ── Move to trash and Restore, as functions (item 154; item 241: Delete customer sends a
//    customer's website to the Trash, and Restore brings it back, the same way) ──
export type SiteMove = { ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string; message: string; room?: unknown };
const moveAnswer = (m: SiteMove, cors: Record<string, string>) => m.ok ? json({ data: m.data }, 200, cors) : json({ error: m.error, message: m.message, ...(m.room ? { room: m.room } : {}) }, m.status, cors);

/** Move to trash (item 154): the site goes offline (the short "temporarily offline" page;
 *  nothing is deleted) and out of every list, into the Trash at the foot of Sites. For
 *  TRASH_DAYS one press restores it; then the daily job deletes it for good
 *  (ops/site_trash.ts). The state is written first, so a database without migration 0154
 *  refuses before anything goes offline. The caller has checked the member may manage clients. */
export async function trashClientSite(siteId: string, member: AgencyMember, principal: Principal, own: { id: string } | null): Promise<SiteMove> {
  const notOurs: SiteMove = { ok: false, status: 404, error: 'not_found', message: 'Not one of your clients.' };
  if (!(await agencySiteIds(member.agency_id)).includes(siteId)) return notOurs;
  const site = rowsOf<SiteRow & { offline_at?: string | null }>(await svc(`presence_sites?id=eq.${siteId}&select=${SITE_COLS}&limit=1`))[0];
  if (!site) return notOurs;
  const wasLive = site.edition !== 'monitor' && publishedOnce(site);
  const at = new Date().toISOString();
  const w = await svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${member.agency_id}&status=eq.active&select=site_id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'trashed', trashed_at: at, trashed_by: member.email, trashed_was_live: wasLive }),
  });
  if (!w.ok) {
    const missing = w.status === 400 || /trashed|status_check/.test(String(w.text || ''));
    return { ok: false, status: missing ? 503 : 502, error: missing ? 'unavailable' : 'write_failed', message: missing ? 'The trash needs one database step first.' : 'That didn’t save — please try again.' };
  }
  if (!rowsOf(w).length) return notOurs;
  let offline = false;
  if (wasLive) {
    const off = await takeSiteOffline(site, principal);
    offline = off.ok || off.error === 'already_offline' || off.error === 'not_live';
    if (!off.ok && !offline) {
      // it stays where it was: back in the list, live, and the answer says why
      await svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${member.agency_id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', trashed_at: null, trashed_by: null, trashed_was_live: false }) }).catch(() => null);
      return { ok: false, status: 502, error: 'offline_failed', message: `It couldn’t be taken offline (${off.message}), so it stays where it was.` };
    }
  }
  // builder item 534: a site in the Trash pauses its client's plan (and its Stripe collection), so nobody
  // pays for it there; Restore resumes it (lib/plan_pause.ts)
  await (await import('../lib/update_wait.ts')).holdWaitingUpdates(siteId, 'site');   // builder item 925: and it emails nobody
  const plan = await pausePlanForTrash((site as { client_id?: string | null }).client_id, siteId, own?.id || null);   // L07 #2: the studio hears it if Stripe keeps charging
  if (own) await writeChangeEvent({ siteId: own.id, entityType: 'site', entityId: siteId, action: 'update', summary: `Moved a client site to the trash${wasLive ? ' and took it offline' : ''}${plan.plan === 'paused' ? ', and paused its plan' : ''}`, principal, provenance: 'human' }).catch(() => {});
  // item 204: a site with an owner is theirs, so they hear it from us, and it shows in their history too
  // builder item 615: a site never published here sends its owner nothing, not even to their history (lib/site_trash.ts)
  const notice = trashOwnerNotice(site);
  // builder item 1389: the page says which it was. 'missed': it has an owner, or that couldn't be read, and no email is known to have gone
  const heard = notice.tell ? await tellOwnerTrashed(siteId, studioWord(member), wasLive, at, principal, own?.id || null).catch(() => 'missed' as const) : 'nobody';
  return { ok: true, data: { site_id: siteId, trashed_at: at, goes_at: goesAt(at, TRASH_DAYS), was_live: wasLive, offline, owner_told: heard === 'told', ...(heard === 'missed' ? { owner_missed: true } : {}), ...(notice.tell ? {} : { owner_quiet: notice.reason }), plan_paused: plan.plan === 'paused', billing: plan.billing } };
}

/** Restore from the trash (item 154): back in every list. A site that was taken offline
 *  stays offline until it is published or brought back online. Item 198: a site back from
 *  the Trash counts again, so a full plan says so first. */
export async function restoreClientSite(siteId: string, member: AgencyMember, principal: Principal, own: { id: string } | null): Promise<SiteMove> {
  const list = await studioList(member.agency_id);
  const inTrash = list?.some((l) => l.site_id === siteId && l.status === 'trashed');
  const room = list ? roomOf(list.map((l) => l.status), member.client_limit) : null;
  if (inTrash && room?.full) return { ok: false, status: 409, error: 'client_limit', message: roomFullMessage(room.limit, 'restore'), room };
  const w = await svc(`presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${member.agency_id}&status=eq.trashed&select=site_id,trashed_was_live`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'active', trashed_at: null, trashed_by: null, trashed_was_live: false }),
  });
  const row = rowsOf<{ site_id: string; trashed_was_live?: boolean }>(w)[0];
  if (!w.ok || !row) return { ok: false, status: 404, error: 'not_found', message: 'That site isn’t in your trash.' };
  // builder item 534: the plan the Trash paused comes back with the site
  const sr = rowsOf<{ client_id?: string | null }>(await svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`).catch(() => null as never))[0];
  const plan = await resumePlanFromTrash(sr?.client_id);
  if (own) await writeChangeEvent({ siteId: own.id, entityType: 'site', entityId: siteId, action: 'update', summary: `Restored a client site from the trash${plan.plan === 'resumed' ? ', and its plan' : ''}`, principal, provenance: 'human' }).catch(() => {});
  return { ok: true, data: { site_id: siteId, restored: true, plan_resumed: plan.plan === 'resumed', billing: plan.billing } };
}

/** The studio as its clients know it. */
function studioWord(member: AgencyMember): string {
  return String((member as { branding?: { display_name?: string } }).branding?.display_name || member.agency_name || 'Your studio').trim();
}
/** Item 204: the owner of a trashed site with an owner is emailed, on the site's own brand,
 *  and the move is written on their side. A reply reaches the studio. 'nobody' when the site has
 *  no owner; 'missed' when that couldn't be read, or the email isn't known to have gone. */
async function tellOwnerTrashed(siteId: string, studio: string, wasLive: boolean, at: string, principal: Principal, studioSiteId: string | null): Promise<'told' | 'nobody' | 'missed'> {
  const facts = await ownerFacts(siteId);
  if (!facts?.client) return 'missed';   // every site here has a client record, so this is a read that failed
  if (!hasOwnerFacts(facts)) return 'nobody';
  await writeChangeEvent({ siteId, entityType: 'site', entityId: siteId, action: 'update', summary: `${studio} moved this site to their trash${wasLive ? ' and took it offline' : ''}`, principal, provenance: 'human' }).catch(() => {});
  const to = ownerEmailsOf(facts)[0];
  if (!to) return 'missed';
  const [brand, studioEmail, tz] = await Promise.all([loadEmailBrand(siteId), studioSiteId ? ownerReplyTo(studioSiteId).catch(() => '') : Promise.resolve(''), studioZone(siteId).catch(() => '')]);
  const mail = trashedEmail({ studio, site: String(facts?.client?.name || '').trim() || 'your website', wasLive, goesAt: goesAt(at, TRASH_DAYS), studioEmail, tz });
  // to the owner, about their own website: it always arrives (critical), and a reply reaches the studio
  return await sendEmail(to, mail.subject, mail.html, brand, { critical: true, replyTo: studioEmail || undefined }) ? 'told' : 'missed';
}

const REFUSED: Record<AttachOwnerError, [number, string]> = {
  account_exists: [409, 'That email already has a Studio OS account, so it can’t be a new owner here. Use another address for this business.'],
  has_owner: [409, 'This site already has an owner.'],
  auth_failed: [502, 'We couldn’t set up their sign-in just now — please try again.'],
  contact_failed: [502, 'We couldn’t set up their sign-in just now — please try again.'],
};
function inviteRefused(error: AttachOwnerError, cors: Record<string, string>): Response {
  const [status, message] = REFUSED[error];
  return json({ error, message }, status, cors);
}
