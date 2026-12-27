// ── /dev/* — Developer Mode (Phase B) ────────────────────────────────────────
// A capability of Studio OS, not a separate app. Reachable ONLY by an operator
// (Platform Admin) or a site member holding `use_developer_mode` (the developer
// role — which is how an Agency/Business/Enterprise Developer, or an entitled
// owner granted that role, gets in). Everyone else is 403 and never sees the
// nav entry. The surface authors the SAFE presentation layer — theme tokens,
// custom CSS, sanitized HTML — validated/sanitized server-side so nothing that
// could execute ever lands. Render-LOGIC (TS templates) stays a build-time SDK
// activity; the file explorer shows those files READ-ONLY.
//   GET  /dev/files              — the project structure (editable + read-only)
//   GET  /dev/customization      — the site's theme tokens + custom CSS/HTML
//   PUT  /dev/customization      — save (validated + sanitized); reports rejected tokens
import { FONT_LIBRARY } from '../lib/fonts.ts';
import { STYLE_LOOKS, LOOK_CLEAR } from '../lib/style_looks.ts';
import { openingOffer } from '../lib/template_openings.ts';   // builder item 476: the new opening, offered to an older site
import { familyOf } from '../lib/design_gallery.ts';
import { json } from '../../_shared/http.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { siteCan } from '../lib/site_roles.ts';
import type { SiteRole } from '../lib/site_roles.ts';
import { resolveSiteRoleCached } from '../lib/workspace.ts';
import { svc, mustRows } from '../lib/db.ts';
import { ALLOWED_TOKENS, buildCustomization, projectFiles, validateThemeTokens, sanitizeDevCss, sanitizeDevHtml } from '../lib/devmode.ts';
import type { DevCustomization } from '../lib/devmode.ts';
import { leaveDarkLook } from '../lib/site_looks.ts';
import { sanitizeBrandKit, deriveBrandTokens } from '../lib/brand_kit.ts';
import type { BrandKit } from '../lib/brand_kit.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { FONT_WEIGHTS } from '../lib/own_fonts.ts';

/** Access rule (route logic — the role model is NOT modified): the operator, or
 *  a member with `use_developer_mode`. Pure + exported for tests. */
export function devModeAllowed(role: SiteRole, principalKind: string): boolean {
  if (principalKind === 'staff' || principalKind === 'system') return true; // Platform Admin
  return siteCan(role, 'use_developer_mode');
}

/** Phase COMP (FD-T6-lite): the DESIGN surface — theme tokens only — is an
 *  OWNER capability, not a developer one. Picking a curated palette is everyday
 *  authoring; custom CSS/HTML remain Developer Mode. Builder item 220: a Designer
 *  holds it too (the `design` capability), and so saves colours and fonts but never
 *  custom code. Pure + exported for tests. */
export function designAllowed(role: SiteRole, principalKind: string): boolean {
  return devModeAllowed(role, principalKind) || role === 'business_owner' || siteCan(role, 'design');
}

async function requireDeveloper(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<{ role: SiteRole } | Response> {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  if (!devModeAllowed(role, principal.kind)) {
    return json({ error: 'forbidden', message: 'Developer Mode is available to developers on this account. Ask your studio to grant developer access.' }, 403, cors);
  }
  return { role };
}

export async function handleDevFiles(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const g = await requireDeveloper(jwt, site, principal, cors); if (g instanceof Response) return g;
  return json({ data: {
    template: { slug: site.template_slug, version: site.template_version },
    files: projectFiles(site.template_slug, site.template_version),
    note: 'Theme, CSS and HTML blocks are editable here. Template render files are read-only — they are authored with the SDK at build time and version-pinned.',
  } }, 200, cors);
}

/** Builder item 554: the site's own families as the Styles panel lists them, each file through a link that lasts an hour. */
async function ownFontLibrary(siteId: string) {
  const { readOwnFonts, fontLink } = await import('../lib/own_fonts_store.ts');
  const fonts = (await readOwnFonts(siteId)) || [];
  return Promise.all(fonts.map(async (f) => ({
    id: f.id, family: f.family, css: f.css, kind: 'own', own: true, fallback: 'system-ui, sans-serif',
    weights: FONT_WEIGHTS.filter((w) => f.files[w]).map(Number),
    src: Object.fromEntries(await Promise.all(FONT_WEIGHTS.filter((w) => f.files[w]).map(async (w) => [w, await fontLink(f.files[w]!.path)]))),
  })));
}
export async function handleDevCustomizationGet(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // Phase COMP: owners may READ the customization (the Design card shows the
  // current palette); full Developer Mode still gates the editor surface.
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  if (!designAllowed(role, principal.kind)) {
    return json({ error: 'forbidden', message: 'Developer Mode is available to developers on this account. Ask your studio to grant developer access.' }, 403, cors);
  }
  const [r, st] = await Promise.all([
    svc(`presence_dev_customizations?site_id=eq.${site.id}&select=theme_tokens,custom_css,custom_html,updated_at,updated_by&limit=1`),
    svc(`presence_settings?site_id=eq.${site.id}&select=hero_layout,industry_key&limit=1`).catch(() => null),
  ]);
  // builder item 937: a read that failed stops here (index.ts answers 502, try again). It was sent as empty boxes,
  // and a page that shows those can save them over the site's own colors, CSS and HTML
  const row = mustRows(r, 'the site’s own colors and code')[0] || null;
  const set = (st?.ok && Array.isArray(st.json) && st.json[0]) || null;   // unread: nothing is offered
  return json({ data: {
    theme_tokens: row?.theme_tokens ?? {},
    custom_css: row?.custom_css ?? '',
    custom_html: row?.custom_html ?? '',
    allowed_tokens: ALLOWED_TOKENS,
    // the curated library the Styles panel offers (lib/fonts.ts); the files are in the app at /fonts/library/;
    // builder item 554: then the site's own, each file through a link that lasts an hour (src)
    font_library: [...FONT_LIBRARY.map(({ id, family, css, kind, weights, fallback }) => ({ id, family, css, kind, weights, fallback })), ...await ownFontLibrary(site.id)],
    // the ready-made looks Styles offers, Original first, and what picking one clears (lib/style_looks.ts):
    // the one list + New site's openings start a site in too
    looks: STYLE_LOOKS,
    look_clear: LOOK_CLEAR,
    // builder item 476: a site still on Classic is offered the opening a new site on its design starts with
    opening: set ? openingOffer(site.template_slug, set.hero_layout, familyOf(set.industry_key)) : null,
    // Whether THIS caller may author custom CSS/HTML (full Developer Mode) vs. only
    // read it (an owner sees the palette but not the advanced CSS editor). The UI
    // gates the "Custom CSS (advanced)" area on this so non-technical owners never
    // trip over it.
    can_edit_css: devModeAllowed(role, principal.kind),
    updated_at: row?.updated_at ?? null,
    updated_by: row?.updated_by ?? null,
  } }, 200, cors);
}

// ── FD-T9: Brand Kit — one source of truth → the EXISTING dev-token layer ─────
// Owner-or-developer (designAllowed). Stores the kit on settings and DERIVES the
// same theme tokens Design Studio writes, so buttons/forms/links (all var(--accent))
// rebrand at once. No second theme engine; publishes through the normal flow.
export async function handleBrandKitGet(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  if (!designAllowed(role, principal.kind)) return json({ error: 'forbidden', message: 'Design is available to the account owner or a developer.' }, 403, cors);
  const r = await svc(`presence_settings?site_id=eq.${site.id}&select=brand_kit&limit=1`);
  return json({ data: { brand_kit: mustRows(r, 'the brand kit')[0]?.brand_kit || null } }, 200, cors);   // builder item 979: a read that failed isn't "no kit yet"
}

export async function handleBrandKitPut(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  if (!designAllowed(role, principal.kind)) return json({ error: 'forbidden', message: 'Design is available to the account owner or a developer.' }, 403, cors);
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const kit = sanitizeBrandKit(body?.brand_kit ?? body);
  if (!kit) return json({ error: 'bad_brand_kit', message: 'A brand colour is required (e.g. #2f5d8a).' }, 422, cors);
  // same-site guard on the logo reference; drop it if it isn't in this library
  if (kit.logo_media_id) {
    const m = await svc(`presence_media?id=eq.${kit.logo_media_id}&site_id=eq.${site.id}&deleted_at=is.null&select=id&limit=1`);
    // round eight: a check that failed is not "not in this library" (the logo was dropped from the kit)
    if (!m.ok || !Array.isArray(m.json)) return json({ error: 'read_failed', message: 'That didn’t save: we couldn’t check the logo just now. Please try again.' }, 502, cors);
    if (!m.json.length) delete kit.logo_media_id;
  }
  // builder item 1023: the kit from before goes back with the answer, so Undo can bring it back with the colors (unread: left out)
  const had = await svc(`presence_settings?site_id=eq.${site.id}&select=brand_kit&limit=1`);
  const was = had.ok && Array.isArray(had.json) ? { was: had.json[0]?.brand_kit || null } : {};
  // 1) persist the kit (the source of truth) on the settings row
  const s = await svc(`presence_settings?on_conflict=site_id`, {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: site.id, brand_kit: kit, ...(kit.logo_media_id ? { logo_media_id: kit.logo_media_id } : {}) }),
  });
  if (!s.ok) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  // 2) derive tokens and merge into the ONE dev-token layer (owner tier: tokens only)
  const applied = await applyKitTokens(site, kit, principal);
  if (!applied) return json({ error: 'write_failed', message: 'The brand was saved but couldn’t be applied — please try again.' }, 502, cors);
  return json({ data: { ok: true, brand_kit: kit, ...was, applied_tokens: applied, message: 'Brand kit saved and applied. Publish through your normal approval flow to take it live.' } }, 200, cors);
}

/** Derive the kit's tokens and merge them into the ONE dev-token layer (the same
 *  write the PUT does — shared so "apply" can never drift from "save"). Returns
 *  the applied theme tokens, or null on a write failure. */
async function applyKitTokens(site: SiteRow, kit: BrandKit, principal: Principal): Promise<Record<string, string> | null> {
  const derived = deriveBrandTokens(kit);
  const existing = await svc(`presence_dev_customizations?site_id=eq.${site.id}&select=theme_tokens&limit=1`);
  // Round eight (Dec 13 review, L13 #4): the colours already saved are merged with the kit's, so a
  // read that failed stops the apply. It was taken as "none", and the developer's CSS and HTML were
  // written back empty and every other colour dropped. The write carries the colours only, so the
  // CSS and HTML are never touched here at all.
  if (!existing.ok || !Array.isArray(existing.json)) return null;
  const cur = existing.json[0] || {};
  const clean = buildCustomization({ theme_tokens: { ...leaveDarkLook(cur.theme_tokens), ...derived } });   // item 333: never brand colours on a dark look's page
  const w = await svc(`presence_dev_customizations?on_conflict=site_id`, {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: site.id, theme_tokens: clean.theme_tokens, updated_by: principal.userId || 'owner', updated_at: new Date().toISOString() }),
  });
  return w.ok ? clean.theme_tokens : null;
}

// ── G30: one-tap "Apply my brand" — re-derive the STORED kit onto everything ──
// Express parity: applies the saved brand to existing content in one tap —
// palette + type + corners through the SAME token layer (no re-entering the
// kit), and reports which library images can honestly be re-made in the brand
// palette. Only AI-generated images (stored visual plans) qualify: re-generating
// them through /visual/generate with the brand palette is real; pixel-recoloring
// an uploaded photograph would misrepresent it, so we never offer that.
export async function handleBrandKitApply(jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  if (!designAllowed(role, principal.kind)) return json({ error: 'forbidden', message: 'Design is available to the account owner or a developer.' }, 403, cors);
  const r = await svc(`presence_settings?site_id=eq.${site.id}&select=brand_kit&limit=1`);
  // round eight: a read that failed is not "no brand kit yet"
  if (!r.ok || !Array.isArray(r.json)) return json({ error: 'read_failed', message: 'That didn’t apply: we couldn’t read your brand kit just now, so nothing was changed. Please try again.' }, 502, cors);
  const kit = sanitizeBrandKit(r.json[0]?.brand_kit || null);
  if (!kit) return json({ error: 'no_brand_kit', message: 'Set up your brand kit first — a brand colour is all it needs.' }, 409, cors);

  const applied = await applyKitTokens(site, kit, principal);
  if (!applied) return json({ error: 'write_failed', message: 'That didn’t apply — nothing was changed. Please try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: 'Applied the brand kit across the site', principal, provenance: 'human', fields: ['theme_tokens'] });

  // Imagery, honestly scoped: AI-made library images (their stored plans carry the
  // original brief) can be RE-GENERATED in the brand palette via the existing
  // approval-gated /visual routes. Uploaded photos are listed as not recolorable.
  const palette = [kit.primary, kit.secondary].filter(Boolean) as string[];
  let recolorable: Array<{ media_id: string; kind: string; brief: string; alt_text: string }> = [];
  let uploadedCount = 0;
  try {
    const [plansR, mediaR] = await Promise.all([
      svc(`presence_visual_plans?site_id=eq.${site.id}&status=eq.stored&media_id=not.is.null&select=media_id,kind,brief&order=created_at.desc&limit=100`),
      svc(`presence_media?site_id=eq.${site.id}&deleted_at=is.null&mime=like.image*&select=id,alt_text&limit=1000`),
    ]);
    const plans = (plansR.ok && Array.isArray(plansR.json) ? plansR.json : []) as Array<{ media_id: string; kind: string; brief: string }>;
    const media = (mediaR.ok && Array.isArray(mediaR.json) ? mediaR.json : []) as Array<{ id: string; alt_text?: string }>;
    const alive = new Map(media.map((m) => [m.id, m]));
    const seen = new Set<string>();
    for (const p of plans) {
      const m = alive.get(p.media_id);
      if (!m || seen.has(p.media_id)) continue;
      seen.add(p.media_id);
      recolorable.push({ media_id: p.media_id, kind: p.kind, brief: String(p.brief || '').slice(0, 200), alt_text: String(m.alt_text || '').slice(0, 200) });
    }
    recolorable = recolorable.slice(0, 24);
    uploadedCount = media.length - seen.size;
  } catch { /* the imagery report is best-effort; the token apply above already succeeded */ }

  return json({ data: {
    ok: true,
    brand_kit: kit,
    applied_tokens: applied,
    palette,
    imagery: {
      recolorable,
      not_recolorable_count: Math.max(0, uploadedCount),
      note: 'Only AI-made images can be re-created in your brand palette (each goes through the same review-and-approve step). Photos you uploaded are never recolored — repainting a real photo would misrepresent it.',
    },
    message: 'Brand applied — colours, type and corners follow your kit. Publish through your normal approval flow to take it live.',
  } }, 200, cors);
}

/** What a site's own style is made of, the colors first: all that an owner's or a Designer's save may write. */
const FIELDS = ['theme_tokens', 'custom_css', 'custom_html'] as const;

export async function handleDevCustomizationPut(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // Phase COMP: two tiers through ONE machinery — a developer edits everything;
  // a business owner edits THEME TOKENS ONLY (the Design card's curated
  // palettes). An owner's request never touches css/html: whatever a developer
  // saved there is preserved verbatim.
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  const isDev = devModeAllowed(role, principal.kind);
  if (!isDev && !designAllowed(role, principal.kind)) {
    return json({ error: 'forbidden', message: 'Developer Mode is available to developers on this account. Ask your studio to grant developer access.' }, 403, cors);
  }
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  // builder item 554: the site's own brand font rides this save, for whoever may restyle the site
  if (body && typeof body === 'object' && ('own_font' in body || 'remove_own_font' in body)) {
    const a = await (await import('../lib/own_fonts_store.ts')).saveOwnFont(site.id, body);
    if (!a.ok) return json({ error: a.error, message: a.message }, a.status, cors);
    await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: 'remove_own_font' in body ? 'Removed a font of the site’s own' : 'Added a font of the site’s own', principal, provenance: 'human', fields: ['own_fonts'] }).catch(() => {});
    return json({ data: { ok: true, own_fonts: a.fonts.map((f) => ({ id: f.id, family: f.family, css: f.css, weights: FONT_WEIGHTS.filter((w) => f.files[w]).map(Number) })), font_library_own: await ownFontLibrary(site.id) } }, 200, cors);
  }
  // Builder item 937: a save writes the fields it was sent and no others: one left out stays as it is stored,
  // an empty one clears it. The editor's color pick sends the colors alone, and for the studio or a Developer
  // the CSS and the HTML it left out were written empty. An owner's or a Designer's save is colors only.
  const sent = (isDev ? FIELDS : FIELDS.slice(0, 1)).filter((k) => body?.[k] !== undefined && body[k] !== null);
  if (!sent.length) {
    return !isDev && (body?.custom_css || body?.custom_html)
      ? json({ error: 'forbidden', message: 'Only a developer can change the site’s own CSS and HTML. Ask your studio to grant developer access.' }, 403, cors)
      : json({ error: 'nothing_to_save', message: 'There was nothing to save, so nothing was changed.' }, 400, cors);
  }
  // The answer shows the other fields as they are stored. A read of them that fails stops the save (round eight,
  // Dec 13 review, L13 #4: it was taken as "none", and the CSS and HTML were written back empty).
  let stored: Partial<DevCustomization> = {};
  if (sent.length < FIELDS.length) {
    const q = await svc(`presence_dev_customizations?site_id=eq.${site.id}&select=${FIELDS.join(',')}&limit=1`);
    if (!q.ok || !Array.isArray(q.json)) return json({ error: 'read_failed', message: 'That didn’t save: we couldn’t read the site’s design just now, so nothing was changed. Please try again.' }, 502, cors);
    stored = q.json[0] || {};
  }

  const all = buildCustomization(body);
  const clean: Partial<DevCustomization> = Object.fromEntries(sent.map((k) => [k, all[k]]));
  // report which tokens were rejected BEFORE we strip them (developer feedback)
  const rejected = 'theme_tokens' in clean ? validateThemeTokens(body.theme_tokens).rejected : [];
  // what did sanitization change? (honest signal, so a developer knows their
  // <script> was dropped rather than silently swallowed)
  const cssStripped = 'custom_css' in clean && String(body.custom_css) !== clean.custom_css;
  const htmlStripped = 'custom_html' in clean && sanitizeDevHtml(String(body.custom_html)) !== String(body.custom_html).trim();

  // Builder item 1023: Undo of a brand kit sends the kit from before with the colors from before (null: there was none).
  // It stayed saved, so the business's emails kept its color and "Apply my brand" offered to paint the site with it again.
  if ('theme_tokens' in clean && body.brand_kit !== undefined) {
    const kit = sanitizeBrandKit(body.brand_kit);
    if (!kit && body.brand_kit !== null) return json({ error: 'bad_brand_kit', message: 'A brand colour is required (e.g. #2f5d8a).' }, 422, cors);
    const k = await svc(`presence_settings?on_conflict=site_id`, {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ site_id: site.id, brand_kit: kit }),
    });
    if (!k.ok) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  }

  const r = await svc(`presence_dev_customizations?on_conflict=site_id`, {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ site_id: site.id, ...clean, updated_by: principal.userId || 'developer', updated_at: new Date().toISOString() }),
  });
  if (!r.ok) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  const now: Partial<DevCustomization> = { ...stored, ...(Array.isArray(r.json) ? r.json[0] : null), ...clean };
  return json({ data: {
    ok: true,
    saved: { theme_tokens: now.theme_tokens ?? {}, custom_css: now.custom_css ?? '', custom_html: now.custom_html ?? '' },
    rejected_tokens: rejected,
    sanitized: { css: cssStripped, html: htmlStripped },
    message: rejected.length || cssStripped || htmlStripped
      ? 'Saved. Some values weren’t allowed and were adjusted for safety.'
      : 'Saved. Publish through your normal approval flow to take it live.',
  } }, 200, cors);
}
