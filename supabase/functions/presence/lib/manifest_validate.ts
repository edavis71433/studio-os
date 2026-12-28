// ── Publish validation: snapshot vs manifest (M3.75 §1.1 taxonomy) ──────────
// BLOCKERS refuse the publish with plain-language, field-anchored errors.
// WARNINGS ride along in the publish confirmation. Render never sees an
// invalid snapshot: this runs first, always.
import { sectionWords } from './section_words.ts';
import { forwardShape, folderHolds } from './redirect_import.ts';   // builder item 524
import { normalizeSnapshotContent } from './render_types.ts';
import type { Snapshot, TemplateManifest } from './render_types.ts';
import type { SiteBlock, SnapshotContent } from './render_types.ts';
import type { HeldQuestion } from './forms.ts';
import { sectionIdsFor } from './site_blocks.ts';
import { jumpTarget, sectionLinks } from './section_links.ts';
import { sampleWordWarnings, layoutLineBlockers } from './sample_words_check.ts';
import { isStandIn } from './stand_in.ts';
import { ownerNotes } from './owner_notes_check.ts';
import { siteVocab, tradeWords } from './industry_vocab.ts';
import { overLimitWarnings } from './site_limits.ts';   // builder item 527: a long list never stops a publish

export interface ValidationResult {
  ok: boolean;
  blockers: Array<{ field: string; message: string; at?: { page: string; index: number } }>;
  warnings: Array<{ field: string; message: string; at?: { page: string; index: number; q?: number }; held?: true }>;
}

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;   // builder item 747: 24:00 is midnight; 24:59 is no time

export function validateSnapshot(snapshot: Snapshot, manifest: TemplateManifest): ValidationResult {
  const b: ValidationResult['blockers'] = [];
  const w: ValidationResult['warnings'] = [];
  const c = normalizeSnapshotContent(snapshot.content);
  const i = c.identity;
  // builder item 464: what the business offers, in its own trade's words (the ones its site is drawn with)
  const v = siteVocab(c.settings?.industry, snapshot.template_slug), tw = tradeWords(v);

  // identity
  if (!i?.business_name?.trim()) b.push({ field: 'identity.business_name', message: 'Your business name is required before publishing.' });
  if (!i?.description?.trim()) b.push({ field: 'identity.description', message: 'A short description is required — it becomes your About section.' });
  if (!i?.phone?.trim() && !i?.email?.trim()) b.push({ field: 'identity.phone', message: 'Add a phone number or an email so customers can reach you.' });
  if (!i?.seo_title?.trim() || !i?.seo_description?.trim()) w.push({ field: 'identity.seo_title', message: 'Search title/description are empty — using your name and description instead.' });
  if (!i?.booking_url?.trim()) w.push({ field: 'identity.booking_url', message: `No ${tw.bookingLink}, so the site points people to your ${tw.page} instead.` });

  // locations + hours (a LIST by contract; v1 requires exactly one)
  // builder item 527: more locations than the site draws is a warning (overLimitWarnings below), never a blocker
  const l = c.locations?.[0] ?? null;
  if (!l) b.push({ field: 'location', message: 'Your address and hours are required before publishing.' });
  else {
    // Builder list item 334: a business that goes to its customers has no shopfront to show,
    // so it names the places it serves instead of a street, city, state and ZIP.
    const goes = l.goes_to_customers === true;
    if (goes && !i?.service_area?.trim()) b.push({ field: 'identity.service_area', message: 'Say where you work, the towns or areas you serve. It shows where an address would.' });
    for (const [f, label] of (goes ? [['timezone', 'timezone']] : [['address_line1', 'street address'], ['city', 'city'], ['region', 'state'], ['postal_code', 'ZIP code'], ['timezone', 'timezone']]) as ReadonlyArray<readonly [string, string]>) {
      if (!(l as any)[f]?.trim?.()) b.push({ field: `location.${f}`, message: `Your ${label} is required before publishing.` });
    }
    // builder item 472: by appointment or open 24 hours, there is no week to fill in
    const days = Array.isArray(l.hours) ? l.hours : [];
    const seen = new Set(days.map((d) => d.day));
    const weekly = !(l as { hours_mode?: string }).hours_mode;
    const need = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    if (!weekly) { /* no week to check */ } else if (days.length !== 7 || !need.every((d) => seen.has(d))) {
      b.push({ field: 'location.hours', message: 'Hours must cover all seven days (mark days you’re closed as closed).' });
    } else {
      for (const d of days) {
        if (d.closed) continue;
        if (!d.intervals?.length) { b.push({ field: `location.hours.${d.day}`, message: `${d.day}: add opening hours or mark the day closed.` }); continue; }
        if (d.intervals.length > 3) b.push({ field: `location.hours.${d.day}`, message: `${d.day}: at most 3 time ranges per day.` });
        for (const iv of d.intervals) {
          if (!TIME_RE.test(iv.open) || !TIME_RE.test(iv.close)) b.push({ field: `location.hours.${d.day}`, message: `${d.day}: times must be HH:MM (24-hour).` });
        }
      }
      if (days.every((d) => d.closed)) w.push({ field: 'location.hours', message: 'Every day is marked closed — publishing a site that says you’re never open.' });
    }
    if ((l.holiday_exceptions?.length ?? 0) > 40) b.push({ field: 'location.holiday_exceptions', message: 'At most 40 special dates.' });
  }

  // collections vs their limits. Builder item 527: one long list stopped the whole site from
  // publishing ("Too many posts (51), this template supports up to 50"). Now the site draws the
  // first ones (the newest updates) and the publish says which list is over and what comes off.
  for (const x of overLimitWarnings(c, manifest, { one: tw.one, many: tw.many, page: tw.page })) w.push(x);

  for (const o of c.offerings ?? []) {
    if (!o.name?.trim() || !o.category?.trim()) b.push({ field: `offerings.${o.id}`, message: `Every ${tw.one} needs a name and a group.` });
  }
  if ((c.offerings?.length ?? 0) === 0) w.push({ field: 'offerings', message: `Your ${tw.page} has nothing on it yet, so it will say it is being updated.` });
  if ((c.faqs?.length ?? 0) === 0) w.push({ field: 'faqs', message: 'No FAQs yet — they help customers and search engines alike.' });

  const slugs = new Set<string>();
  for (const p of c.posts ?? []) {
    if (!p.title?.trim() || !p.body_md?.trim()) b.push({ field: `posts.${p.id}`, message: 'Published posts need a title and body.' });
    if (!SLUG_RE.test(p.slug ?? '')) b.push({ field: `posts.${p.id}`, message: `Post link “${p.slug}” isn’t valid — lowercase letters, numbers, and dashes only.` });
    if (slugs.has(p.slug)) b.push({ field: `posts.${p.id}`, message: `Two posts share the link “${p.slug}”.` });
    slugs.add(p.slug);
  }

  // redirects: format + single-hop, loop-free (cross-row rules live here). Builder item 524: a
  // source may carry a "?" part of plain names (/page/?id) or end in /* (a folder rule); only a
  // folder rule's target may end in /* too; nothing may land inside a folder rule's folder.
  const froms = new Set((c.redirects ?? []).map((r) => r.from_path));
  const folders = (c.redirects ?? []).map((r) => forwardShape(String(r.from_path || '')).folder).filter((x): x is string => !!x);
  if ((c.redirects?.length ?? 0) > 500) b.push({ field: 'redirects', message: 'At most 500 redirects.' });
  for (const r of c.redirects ?? []) {
    const shape = forwardShape(String(r.from_path || ''));
    const query = String(r.from_path || '').includes('?');
    if (!r.from_path?.startsWith('/') || r.from_path.includes('://') || (query && !/^\/[^?*]*\?[A-Za-z0-9_-]+(&[A-Za-z0-9_-]+){0,3}$/.test(r.from_path)) || (!shape.folder && r.from_path.includes('*'))) b.push({ field: 'redirects', message: `Redirect source “${r.from_path}” must be a site path like /old-page.` });
    if (!(r.to_path?.startsWith('/') || /^https:\/\//.test(r.to_path ?? '')) || (!shape.folder && String(r.to_path || '').endsWith('*'))) b.push({ field: 'redirects', message: `Redirect target “${r.to_path}” must be a site path or an https link.` });
    if (r.to_path === r.from_path || (query && r.to_path === shape.path)) b.push({ field: 'redirects', message: `Redirect “${r.from_path}” points at itself.` });
    if (r.to_path?.startsWith('/') && froms.has(r.to_path)) b.push({ field: 'redirects', message: `Redirect “${r.from_path}” chains into another redirect (“${r.to_path}”) — point it at the final destination.` });
    const into = r.to_path?.startsWith('/') ? folders.find((fd) => fd !== shape.folder && folderHolds(fd, r.to_path.endsWith('/*') ? r.to_path.slice(0, -1) + 'x' : r.to_path)) : undefined;
    if (into || (shape.folder && r.to_path?.startsWith(shape.folder))) b.push({ field: 'redirects', message: `Redirect “${r.from_path}” lands inside the folder rule “${into || shape.folder}*”, which forwards it again — point it at the final destination.` });
  }

  // item 225: a menu item or a button that jumps to a link name no section has any more
  for (const message of deadJumps(c)) w.push({ field: 'links', message });
  // builder item 575: a ready-made page's own starter lines refuse the publish, as a note in square brackets does
  const starters = layoutLineBlockers(c);
  for (const s of starters) b.push(s);
  // item 275: sections still carrying the sample words a new section arrives with (a warning, never a block);
  // a section refused just above for a layout's line isn't named twice
  for (const warn of sampleWordWarnings(c, { except: new Set(starters.map((s) => s.field)) })) w.push(warn);
  // builder item 667 (review Dec 13, 25 #3): a section whose words are longer than it holds goes live
  // cut at a sentence; the owner is told which, and where (the Fix button opens it)
  const cutWarn = (page: string, pageTitle: string, blocks: Array<{ type: string; title?: string }> | undefined, src: number[] | undefined, cut: number[] | undefined) => {
    for (const index of cut || []) {
      const at = (src || []).indexOf(index);
      const b = at >= 0 ? (blocks || [])[at] : undefined;
      const name = b && String(b.title || '').trim() ? `“${String(b.title).trim()}”` : sectionWords(b?.type || 'richtext');
      w.push({ field: page ? `page:${page}.blocks.${index}` : `blocks.${index}`, message: `${name} on ${page ? `the ${pageTitle} page` : 'your home page'} is longer than it can show: its last words are left off. Shorten it, or split it into two sections.`, at: { page, index } });
    }
  };
  cutWarn('', 'Home', c.settings?.blocks as Array<{ type: string; title?: string }> | undefined, c.settings?.blocks_src, c.settings?.blocks_cut);
  for (const p of c.settings?.pages || []) cutWarn(p.slug, p.title || p.slug, p.blocks as Array<{ type: string; title?: string }>, p.blocks_src, p.blocks_cut);
  // builder item 1242: a form's question with no words, or a list with no choices, is left out by itself; it is
  // named here with its place (`q`, from 0), so Fix opens it. `held`: it is on no visitor's page, published or not
  const heldWarn = (page: string, pageTitle: string, held: Array<HeldQuestion & { at: number }> | undefined) => {
    const on = page ? `the ${pageTitle} page` : 'your home page';
    for (const h of held || []) {
      const it = h.label ? `“${h.label}”` : `Question ${h.q + 1}`, mute = h.mute ? ', and without it nobody can send the form' : '';
      const message = h.none ? `“${h.form}” on ${on} has no finished question yet, so visitors don’t see the form. Finish a question, or remove the form.`
        : `${it} in “${h.form}” on ${on} has no ${h.label ? 'choices' : 'words'} yet, so visitors don’t see it${mute}. ${h.label ? 'Add the choices' : 'Write it'}, or remove it.`;
      w.push({ field: page ? `page:${page}.blocks.${h.at}` : `blocks.${h.at}`, message, at: { page, index: h.at, q: h.q }, held: true });
    }
  };
  heldWarn('', 'Home', c.settings?.blocks_held);
  for (const p of c.settings?.pages || []) heldWarn(p.slug, p.title || p.slug, p.blocks_held);
  // builder item 439: a note for the owner in square brackets never goes live, wherever it is
  for (const n of ownerNotes(c, { template: snapshot.template_slug })) b.push({ field: n.field, message: n.message, ...(n.at ? { at: n.at } : {}) });
  // item 332: a first draft opens with a stand-in picture until a real photo is swapped in (a warning, never a block)
  if (isStandIn(c.settings?.cover?.alt)) w.push({ field: 'settings.cover', message: 'The photo at the top of your home page is a stand-in picture. Swap it for a photo of the business before people see it.' });

  // contract/template compatibility
  if (snapshot.content_contract_version !== manifest.content_contract_version) {
    b.push({ field: 'snapshot', message: 'This site’s template needs an upgrade before publishing (content version mismatch).' });
  }

  return { ok: b.length === 0, blockers: b, warnings: w };
}

/** Item 225: the menu items and section buttons that jump to a named part of a page that isn't
 *  there: the page is gone, or no section on it has that link name (renamed or deleted since).
 *  One plain sentence each, at most ten. Pure. */
export function deadJumps(c: SnapshotContent): string[] {
  const settings = (c.settings || {}) as NonNullable<SnapshotContent['settings']>;
  const pages = new Map<string, { title: string; blocks: SiteBlock[] }>([['', { title: 'Home', blocks: settings.blocks || [] }]]);
  for (const p of settings.pages || []) if (p && p.slug) pages.set(p.slug, { title: p.title || p.slug, blocks: p.blocks || [] });
  const ids = new Map<string, Set<string>>();
  const idsOn = (slug: string) => {
    if (!ids.has(slug)) ids.set(slug, new Set(sectionIdsFor((pages.get(slug)?.blocks || []).map((b) => (b.type === 'divider' || b.type === 'toc' ? null : b))).filter((x): x is string => !!x)));
    return ids.get(slug)!;
  };
  const named = (slug: string) => (slug === '' ? 'Home' : `the ${pages.get(slug)?.title || slug} page`);
  const out = new Set<string>();
  const check = (href: unknown, from: string, who: string) => {
    const t = jumpTarget(href); if (!t) return;
    const page = t.page === null ? from : t.page;
    if (!pages.has(page)) out.add(`${who} jumps to #${t.anchor} on a page that isn’t on the site any more.`);
    else if (!idsOn(page).has(t.anchor)) out.add(`${who} jumps to #${t.anchor} on ${named(page)}, and no section there has that link name.`);
  };
  for (const it of settings.nav || []) {
    check(it.href, '', `The menu item “${it.label}”`);
    for (const k of it.children || []) check(k.href, '', `The menu item “${k.label}”`);
  }
  for (const [slug, pg] of pages) for (const b of pg.blocks) {
    const title = String((b as { title?: unknown }).title || '').trim();
    for (const href of sectionLinks(b)) check(href, slug, `A button in ${title ? `“${title}”` : 'a section'} on ${named(slug)}`);
  }
  return [...out].slice(0, 10);
}
