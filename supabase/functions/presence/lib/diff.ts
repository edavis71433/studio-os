// ── The change-sentence engine (reconciliation R2) ──────────────────────────
// ONE engine explains what will change: the publish sheet, the draft pill,
// and history summaries all speak through it. Sentences are computed at read
// time by diffing the draft snapshot against the live snapshot — NEVER from
// provenance (which stores field names only, by contract G1 §14).
import { normalizeSnapshotContent } from './render_types.ts';
import type { HoursDay, SnapshotContent } from './render_types.ts';
import { siteVocab, tradeWords } from './industry_vocab.ts';

export interface Change {
  section: 'business' | 'offerings' | 'faqs' | 'testimonials' | 'updates' | 'media' | 'site';
  sentence: string;
  entity_id?: string;
}

export interface ChangeSet { count: number; changes: Change[]; first_publish: boolean }

const DAY: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

function fmtT(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const am = h < 12 || h === 24; const hr = ((h + 11) % 12) + 1;
  return `${hr}${m ? ':' + String(m).padStart(2, '0') : ''}${am ? 'am' : 'pm'}`;
}
const dayText = (d: HoursDay | undefined): string =>
  !d || d.closed || !d.intervals?.length ? 'Closed' : d.intervals.map((i) => `${fmtT(i.open)}–${fmtT(i.close)}`).join(', ');
const q = (s: string, max = 48): string => `“${s.length > max ? s.slice(0, max - 1) + '…' : s}”`;
// builder item 643: the owner's own words, quoted at the end of a sentence; words that already
// end with a full stop keep it inside the quote, and no second one is added after it
const saidAs = (s: string): string => (/[.!?]$/.test(s.trim()) ? `“${s}”` : `“${s}”.`);
// Item 262: the live version comes back from the database with its keys in another order
// (Postgres stores JSON that way), so plain JSON text called every section, page and forward
// "changed" the moment it was published: "Publish 6 changes" seconds after a publish of 6.
// Compared with the keys in one fixed order, the same words are the same words.
// Round eight (PR 695's review): a photo's focus of 0,0 is the same as none. Versions published before
// the focus fix (lib/serializer.ts) carry 0,0 for every photo whose focus was never set, and a draft now
// carries none, so the change list said "gets a new photo" for each of them.
const zeroFocal = (f: unknown): boolean => !!f && typeof f === 'object' && Number((f as { x?: unknown }).x) === 0 && Number((f as { y?: unknown }).y) === 0;
export function canon(v: unknown): string {
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      return Object.fromEntries(Object.keys(o).filter((k) => !(k === 'focal' && zeroFocal(o[k]))).sort().map((k) => [k, walk(o[k])]));
    }
    return x;
  };
  return JSON.stringify(walk(v ?? null));
}
const jeq = (a: unknown, b: unknown): boolean => canon(a) === canon(b);
// a map whose keys were saved in another order is the same map
const sortedKeys = (o: Record<string, unknown>): Array<[string, string]> => Object.keys(o).sort().map((k) => [k, JSON.stringify(o[k] && typeof o[k] === 'object' ? Object.fromEntries(Object.entries(o[k] as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : o[k])]);

// Builder item 57: a Blocks section that changed says which blocks did, by name:
// "“Our story” on your home page: a button added." Counted by kind, so moving one block
// reads "blocks moved", and editing words or photos reads "2 blocks changed".
const BLOCK_WORD: Record<string, [string, string]> = {
  heading: ['a heading', 'headings'], text: ['a text block', 'text blocks'], image: ['a photo', 'photos'],
  button: ['a button', 'buttons'], video: ['a video', 'videos'], form: ['a form', 'forms'],
  spacer: ['a space', 'spaces'], divider: ['a line', 'lines'], map: ['a map', 'maps'],
};
function stackChange(a: any, b: any, where: string): string {
  const items = (x: any): any[] => (Array.isArray(x?.items) ? x.items : []);
  const tally = (x: any) => items(x).reduce((m: Map<string, number>, it: any) => m.set(String(it?.kind || ''), (m.get(String(it?.kind || '')) || 0) + 1), new Map<string, number>());
  const ta = tally(a), tb = tally(b);
  const word = (k: string, n: number) => { const w = BLOCK_WORD[k] || ['a block', 'blocks']; return n === 1 ? w[0] : `${n} ${w[1]}`; };
  const bits: string[] = [];
  for (const [k, n] of tb) if (n > (ta.get(k) || 0)) bits.push(`${word(k, n - (ta.get(k) || 0))} added`);
  for (const [k, n] of ta) if (n > (tb.get(k) || 0)) bits.push(`${word(k, n - (tb.get(k) || 0))} removed`);
  if (!bits.length) {
    const ja = items(a).map((x) => canon(x)), jb = items(b).map((x) => canon(x));
    const edited = ja.filter((x, i) => x !== jb[i]).length;
    if (!edited) bits.push('its look changed');
    else if ([...ja].sort().join('\n') === [...jb].sort().join('\n')) bits.push('blocks moved');
    else bits.push(`${edited} block${edited > 1 ? 's' : ''} changed`);
  }
  const h = items(b).find((it) => it && it.kind === 'heading' && it.text) || items(a).find((it) => it && it.kind === 'heading' && it.text);
  return `${h ? q(String(h.text)) : 'A Blocks section'}${where}: ${bits.join(', ')}.`;
}

// "1 service appears", "3 services appear"
const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many} ${n === 1 ? 'appears' : 'appear'}`;

/** Describe every difference between the draft and what is live, in plain language. Builder
 *  item 464: what the business offers is named in its own trade's words ("3 services appear on
 *  your Services page"), the ones its site is drawn with; `template` is the site's design, since
 *  Restaurant Classic always draws a menu. */
export function describeChanges(draftC: SnapshotContent, liveC: SnapshotContent | null, opts: { template?: string | null } = {}): ChangeSet {
  const d = normalizeSnapshotContent(draftC);
  const out: Change[] = [];
  const v = siteVocab(d.settings?.industry, opts.template), tw = tradeWords(v);

  if (!liveC) {
    // first publish — summarize what goes up
    const l0 = d.locations[0];
    out.push({ section: 'site', sentence: 'Your website goes live for the first time.' });
    if (d.identity.business_name) out.push({ section: 'business', sentence: `${q(d.identity.business_name)} — name, description, and contact details go up.` });
    if (l0) out.push({ section: 'business', sentence: 'Your address and weekly hours go up.' });
    if (d.offerings.length) out.push({ section: 'offerings', sentence: `${counted(d.offerings.length, tw.one, tw.many)} on your ${tw.page}.` });
    if (d.faqs.length) out.push({ section: 'faqs', sentence: `${counted(d.faqs.length, 'answered question', 'answered questions')} on your FAQ page.` });
    if (d.testimonials.length) out.push({ section: 'testimonials', sentence: `${counted(d.testimonials.length, `kind word from ${tw.people}`, `kind words from ${tw.people}`)}.` });
    if (d.locations[1]) out.push({ section: 'business', sentence: 'Your second location goes up beside the first.' });
    if (d.posts.length) out.push({ section: 'updates', sentence: `${counted(d.posts.length, 'blog post', 'blog posts')} on your Updates page.` });
    return { count: out.length, changes: out, first_publish: true };
  }
  const l = normalizeSnapshotContent(liveC);

  // ── business: identity ──
  const di = d.identity, li = l.identity;
  const idPairs: Array<[keyof typeof di, (a: string, b: string) => string]> = [
    ['business_name', (a, b) => `Your business name changes from ${q(a)} to ${q(b)}.`],
    ['tagline', (_a, b) => b ? `Your tagline changes to ${q(b)}.` : 'Your tagline is removed.'],
    ['description', () => 'Your business description is updated.'],
    ['phone', (_a, b) => b ? `Your phone number changes to ${b}.` : 'Your phone number is removed.'],
    ['email', (_a, b) => b ? `Your email changes to ${b}.` : 'Your email is removed.'],
    ['story', () => 'Your story on the About page is updated.'],
    ['service_area', () => 'Your “where to find us” text is updated.'],
    ['booking_url', (_a, b) => b ? `Your ${tw.bookingLink} is updated.` : `Your ${tw.bookingLink} is removed.`],
    ['ordering_url', (_a, b) => b ? 'Your online-ordering link is updated.' : 'Your online-ordering link is removed.'],
    ['seo_title', () => 'Your search-listing title is updated.'],
    ['seo_description', () => 'Your search-listing description is updated.'],
    ['short_description', (_a, b) => b ? 'Your short description, the line Google and AI assistants quote, is updated.' : 'Your short description is removed.'],   // builder list item 127
    ['emergency_line', (_a, b) => b ? `Your emergency line beside Open now reads ${saidAs(b)}` : 'Your emergency line is removed.'],   // builder list item 469
    ['opening_more', (_a, b) => b ? 'The second line at the top of your home page is updated.' : 'The second line at the top of your home page is removed.'],   // builder item 619
    ['booking_label', (_a, b) => b ? `Your booking button says ${saidAs(b)}` : 'Your booking button says its usual words again.'],   // builder item 619
  ];
  for (const [f, s] of idPairs) {
    const a = String(li[f] ?? ''), b = String(di[f] ?? '');
    if (a !== b) out.push({ section: 'business', sentence: s(a, b) });
  }
  if (!jeq(di.social, li.social)) out.push({ section: 'business', sentence: 'Your social links change.' });

  // ── business: location + hours ──
  const dl = d.locations[0] ?? null, ll = l.locations[0] ?? null;
  if (dl && !ll) out.push({ section: 'business', sentence: 'Your address and hours go up.' });
  else if (!dl && ll) out.push({ section: 'business', sentence: 'Your address and hours are removed.' });
  else if (dl && ll) {
    const addrA = [ll.address_line1, ll.city, ll.region, ll.postal_code].join(', ');
    const addrB = [dl.address_line1, dl.city, dl.region, dl.postal_code].join(', ');
    if (addrA !== addrB) out.push({ section: 'business', sentence: `Your address changes to ${dl.address_line1}, ${dl.city}.` });
    if ((dl.phone || '') !== (ll.phone || '')) out.push({ section: 'business', sentence: dl.phone ? `Your location phone changes to ${dl.phone}.` : 'Your location phone is removed.' });
    const lByDay = new Map((ll.hours || []).map((x) => [x.day, x]));
    for (const dd of dl.hours || []) {
      const prev = lByDay.get(dd.day);
      if (!jeq(dd, prev)) out.push({ section: 'business', sentence: `${DAY[dd.day] || dd.day} hours change from “${dayText(prev)}” to “${dayText(dd)}”.` });
    }
    if (!jeq(dl.holiday_exceptions || [], ll.holiday_exceptions || [])) out.push({ section: 'business', sentence: 'Your special dates are updated.' });
    if (!!dl.temporarily_closed !== !!ll.temporarily_closed) {
      out.push({ section: 'business', sentence: dl.temporarily_closed ? 'Your site will show a temporarily-closed notice.' : 'The temporarily-closed notice comes down.' });
    } else if (dl.temporarily_closed && (dl.temporarily_closed_note || '') !== (ll.temporarily_closed_note || '')) {
      out.push({ section: 'business', sentence: 'Your temporarily-closed notice is reworded.' });
    }
  }

  // ── business: a second location (builder list item 127) ──
  const d2 = d.locations[1] ?? null, l2 = l.locations[1] ?? null;
  if (d2 && !l2) out.push({ section: 'business', sentence: `Your second location${d2.city ? ` in ${d2.city}` : ''} goes up beside the first.` });
  else if (!d2 && l2) out.push({ section: 'business', sentence: 'Your second location comes off your site.' });
  else if (d2 && l2 && !jeq(d2, l2)) out.push({ section: 'business', sentence: 'Your second location is updated.' });

  // ── offerings ──
  const lOff = new Map(l.offerings.map((o) => [o.id, o]));
  const dOff = new Map(d.offerings.map((o) => [o.id, o]));
  for (const o of d.offerings) {
    const prev = lOff.get(o.id);
    if (!prev) { out.push({ section: 'offerings', sentence: `${q(o.name)} joins ${o.category}${o.price_text ? ` at ${o.price_text}` : ''}.`, entity_id: o.id }); continue; }
    if (prev.name !== o.name) out.push({ section: 'offerings', sentence: `${q(prev.name)} is renamed ${q(o.name)}.`, entity_id: o.id });
    if ((prev.price_text || '') !== (o.price_text || '')) out.push({ section: 'offerings', sentence: `${q(o.name)} changes from ${prev.price_text || 'no price'} to ${o.price_text || 'no price'}.`, entity_id: o.id });
    if ((prev.description || '') !== (o.description || '')) out.push({ section: 'offerings', sentence: `${q(o.name)}’s description is updated.`, entity_id: o.id });
    if (prev.category !== o.category) out.push({ section: 'offerings', sentence: `${q(o.name)} moves to ${o.category}.`, entity_id: o.id });
    if (!jeq(prev.media, o.media)) out.push({ section: 'media', sentence: o.media ? `${q(o.name)} gets a ${prev.media ? 'new' : ''} photo.`.replace('  ', ' ') : `${q(o.name)}’s photo is removed.`, entity_id: o.id });
  }
  for (const o of l.offerings) if (!dOff.has(o.id)) out.push({ section: 'offerings', sentence: v.isMenu ? `${q(o.name)} comes off the menu.` : `${q(o.name)} comes off your ${tw.page}.`, entity_id: o.id });
  if (!jeq(d.settings?.category_order || [], l.settings?.category_order || []) && d.offerings.length) {
    out.push({ section: 'offerings', sentence: v.isMenu ? 'Menu sections are reordered.' : `The groups on your ${tw.page} are reordered.` });
  }

  // ── faqs ──
  const lF = new Map(l.faqs.map((f) => [f.id, f])), dF = new Map(d.faqs.map((f) => [f.id, f]));
  for (const f of d.faqs) {
    const prev = lF.get(f.id);
    if (!prev) out.push({ section: 'faqs', sentence: `New answer to ${q(f.question)}.`, entity_id: f.id });
    else if (prev.question !== f.question || prev.answer !== f.answer) out.push({ section: 'faqs', sentence: `The answer to ${q(f.question)} is updated.`, entity_id: f.id });
  }
  for (const f of l.faqs) if (!dF.has(f.id)) out.push({ section: 'faqs', sentence: `${q(f.question)} comes off the FAQ page.`, entity_id: f.id });

  // ── testimonials ──
  const lT = new Map(l.testimonials.map((t) => [t.id, t])), dT = new Map(d.testimonials.map((t) => [t.id, t]));
  for (const t of d.testimonials) {
    const prev = lT.get(t.id);
    if (!prev) out.push({ section: 'testimonials', sentence: `${q(t.quote, 40)} from ${t.author} is featured.`, entity_id: t.id });
    else if (prev.quote !== t.quote || prev.author !== t.author) out.push({ section: 'testimonials', sentence: `${t.author}’s testimonial is edited.`, entity_id: t.id });
  }
  for (const t of l.testimonials) if (!dT.has(t.id)) out.push({ section: 'testimonials', sentence: `${t.author}’s testimonial is unfeatured.`, entity_id: t.id });

  // ── updates (posts) ──
  const lP = new Map(l.posts.map((p) => [p.id, p])), dP = new Map(d.posts.map((p) => [p.id, p]));
  for (const p of d.posts) {
    const prev = lP.get(p.id);
    if (!prev) out.push({ section: 'updates', sentence: `New blog post: ${q(p.title)}.`, entity_id: p.id });
    // builder list item 40: a post's category, author and photos count as edits too
    else if (prev.title !== p.title || prev.body_md !== p.body_md || (prev.excerpt || '') !== (p.excerpt || '') || !jeq(prev.hero, p.hero)
      || !jeq(prev.category ?? null, p.category ?? null) || !jeq(prev.author ?? null, p.author ?? null) || !jeq(prev.images ?? null, p.images ?? null)) {
      out.push({ section: 'updates', sentence: `The blog post ${q(p.title)} is edited.`, entity_id: p.id });
    }
  }
  for (const p of l.posts) if (!dP.has(p.id)) out.push({ section: 'updates', sentence: `The blog post ${q(p.title)} comes off your site.`, entity_id: p.id });

  // ── the pop-up (item 148) ──
  if (!jeq(d.settings?.popup ?? null, l.settings?.popup ?? null)) {
    out.push({ section: 'site', sentence: !d.settings?.popup ? 'The pop-up comes off your site.' : !l.settings?.popup ? 'Your site gets its pop-up.' : 'The pop-up is changed.' });
  }

  // ── the "Message us" button (item 514) ──
  // review Dec 13 (report 11 #4): the announcement bar was never a change, so a holiday notice typed on its own was
  // "up to date", Publish stayed unlit, and it never reached the site
  if (!jeq((d.settings as { announcement?: unknown } | undefined)?.announcement ?? null, (l.settings as { announcement?: unknown } | undefined)?.announcement ?? null)) {
    const da = (d.settings as { announcement?: unknown } | undefined)?.announcement, la = (l.settings as { announcement?: unknown } | undefined)?.announcement;
    out.push({ section: 'site', sentence: !da ? 'The announcement bar comes off your site.' : !la ? 'Your site gets its announcement bar.' : 'The announcement bar is changed.' });
  }
  if (!jeq(d.settings?.message_bubble ?? null, l.settings?.message_bubble ?? null)) {
    out.push({ section: 'site', sentence: !d.settings?.message_bubble ? 'The “Message us” button comes off your site.' : !l.settings?.message_bubble ? 'Your site gets its “Message us” button.' : 'The “Message us” button is changed.' });
  }

  // ── the visit counter (item 61): the counting and the privacy page change together ──
  if ((d.settings?.visit_counter !== false) !== (l.settings?.visit_counter !== false)) {
    out.push({ section: 'site', sentence: d.settings?.visit_counter === false
      ? 'Your site stops counting visits, and its privacy page says so.'
      : 'Your site starts counting visits again, and its privacy page says so.' });
  }
  // ── the AI crawler switch (item 175): robots.txt changes with it ──
  if ((d.settings?.ai_crawlers !== false) !== (l.settings?.ai_crawlers !== false)) {
    out.push({ section: 'site', sentence: d.settings?.ai_crawlers === false
      ? 'AI assistants like ChatGPT, Claude and Perplexity are asked not to read your site. Google and Bing search are not affected.'
      : 'AI assistants can read your site again.' });
  }
  // ── Hide from search and llms.txt (item 124) ──
  if ((d.settings?.search_hidden === true) !== (l.settings?.search_hidden === true)) {
    out.push({ section: 'site', sentence: d.settings?.search_hidden === true
      ? 'Your site is hidden from search engines: every page asks Google and Bing not to list it.'
      : 'Search engines can list your site again.' });
  }
  if (String(d.settings?.llms_txt || '') !== String(l.settings?.llms_txt || '')) {
    out.push({ section: 'site', sentence: d.settings?.llms_txt ? 'Your llms.txt for AI tools is updated.' : 'Your llms.txt is taken down.' });
  }
  // ── ad tags (item 152): the cookie notice and the privacy page change with them ──
  if (!jeq(d.settings?.ad_tags || null, l.settings?.ad_tags || null)) {
    const t = d.settings?.ad_tags || {};
    const names = [t.google ? 'the Google tag' : '', t.meta ? 'Meta’s pixel' : ''].filter(Boolean).join(' and ');
    out.push({ section: 'site', sentence: names
      ? `Your site asks visitors about cookies and, for those who say yes, loads ${names}. Its privacy page says so.`
      : 'Your site stops loading ad tags and stops asking visitors about cookies.' });
  }

  // ── custom section blocks (home + pages) — without this, two versions that
  //    differ ONLY in blocks reported "identical" (G9 finding). Coarse but
  //    honest: count add/remove/change per page by stable id (type+index else).
  //    They live in the settings: read at the top of the content, as this did until
  //    Nov 2026, they were never found, so a draft that only changed sections said
  //    "nothing to publish" (builder items 48 and 120 found it).
  const blockDelta = (a: unknown[], b: unknown[], where: string) => {
    const key = (x: any, i: number) => (x && typeof x.id === 'string' && x.id ? `id:${x.id}` : `ix:${x?.type}#${i}`);
    const am = new Map((a || []).map((x: any, i: number) => [key(x, i), x]));
    const bm = new Map((b || []).map((x: any, i: number) => [key(x, i), x]));
    let added = 0, removed = 0, changed = 0;
    const stacks: string[] = [];
    for (const [k, v] of bm) {
      if (!am.has(k)) added++;
      else if (!jeq(am.get(k), v)) { if ((v as any)?.type === 'stack' && (am.get(k) as any)?.type === 'stack') stacks.push(stackChange(am.get(k), v, where)); else changed++; }
    }
    for (const k of am.keys()) if (!bm.has(k)) removed++;
    // builder item 587: the first count names what it counts, so a change alone reads
    // "1 section changed on your home page", never "1 changed on your home page"
    const bits: string[] = [];
    const sections = (n: number) => `${n} section${n > 1 ? 's' : ''}`;
    if (added) bits.push(`${sections(added)} added`);
    if (removed) bits.push(`${bits.length ? removed : sections(removed)} removed`);
    if (changed) bits.push(`${bits.length ? changed : sections(changed)} changed`);
    if (bits.length) out.push({ section: 'site', sentence: `${bits.join(', ')}${where}.` });
    for (const sentence of stacks) out.push({ section: 'site', sentence });
  };
  type Settings = NonNullable<SnapshotContent['settings']>;
  const ds: Settings = d.settings || {}, ls: Settings = l.settings || {};
  blockDelta(ls.blocks || [], ds.blocks || [], ' on your home page');

  // ── the owner's own pages: added, removed, renamed, their sections, and who can see
  //    them (items 48 and 120) ──
  type OwnPage = NonNullable<Settings['pages']>[number];
  const lPages = new Map<string, OwnPage>((ls.pages || []).map((p) => [p.slug, p]));
  const dPages = new Map<string, OwnPage>((ds.pages || []).map((p) => [p.slug, p]));
  // item 262: a page whose address changed used to read as a new page plus a removed page.
  // The editor writes a forward from the old address to the new one, so that forward pairs
  // them; failing that, a gone page and a new page with the same sections are the same page.
  const moved = new Map<string, OwnPage>();          // new slug → the page as it was live
  const movedFrom = new Set<string>();               // the old slugs, left out of "removed"
  const renameForwards = new Set<string>();          // the forwards that only explain a rename
  const slugOf = (path: unknown): string => { const m = /^\/([a-z0-9-]+)\/?$/.exec(String(path || '')); return m ? m[1] : ''; };
  for (const r of d.redirects || []) {
    const from = slugOf(r.from_path), to = slugOf(r.to_path);
    if (from && to && lPages.has(from) && !dPages.has(from) && dPages.has(to) && !lPages.has(to) && !moved.has(to)) { moved.set(to, lPages.get(from)!); movedFrom.add(from); renameForwards.add(r.from_path); }
  }
  for (const p of ds.pages || []) {
    if (lPages.has(p.slug) || moved.has(p.slug)) continue;
    const twin = (ls.pages || []).find((lp) => !dPages.has(lp.slug) && !movedFrom.has(lp.slug) && jeq(lp.blocks || [], p.blocks || []) && (lp.blocks || []).length > 0);
    if (twin) { moved.set(p.slug, twin); movedFrom.add(twin.slug); }
  }
  for (const p of ds.pages || []) {
    const prev = lPages.get(p.slug) || moved.get(p.slug);
    if (!prev) {
      out.push({ section: 'site', sentence: p.access === 'private' ? `New page ${q(p.title)}, kept private.` : `New page: ${q(p.title)}.` });
      continue;
    }
    if (moved.has(p.slug)) out.push({ section: 'site', sentence: prev.title !== p.title ? `Renamed ${q(prev.title)} to ${q(p.title)}; its old address forwards to the new one.` : `${q(p.title)} moves to a new address; the old one forwards to it.` });
    else if (prev.title !== p.title) out.push({ section: 'site', sentence: `The page ${q(prev.title)} is renamed ${q(p.title)}.` });
    blockDelta(prev.blocks || [], p.blocks || [], ` on ${q(p.title)}`);
    const was = prev.access || 'everyone', now = p.access || 'everyone';
    if (was !== now) {
      out.push({ section: 'site', sentence: now === 'password' ? `${q(p.title)} will need a password to open.`
        : now === 'private' ? `${q(p.title)} comes off your live site and stays private.`
        : `${q(p.title)} is open to everyone.` });
    } else if (now === 'password' && prev.lock !== p.lock) out.push({ section: 'site', sentence: `${q(p.title)} gets a new password.` });
    const hdr = !!prev.noHeader !== !!p.noHeader, ftr = !!prev.noFooter !== !!p.noFooter;
    if (hdr && ftr && !!p.noHeader === !!p.noFooter) out.push({ section: 'site', sentence: p.noHeader ? `${q(p.title)} leaves out the header and footer.` : `${q(p.title)} shows the header and footer again.` });
    else {
      if (hdr) out.push({ section: 'site', sentence: p.noHeader ? `${q(p.title)} leaves out the header.` : `${q(p.title)} shows the header again.` });
      if (ftr) out.push({ section: 'site', sentence: p.noFooter ? `${q(p.title)} leaves out the footer.` : `${q(p.title)} shows the footer again.` });
    }
  }
  for (const p of ls.pages || []) if (!dPages.has(p.slug) && !movedFrom.has(p.slug)) out.push({ section: 'site', sentence: `The page ${q(p.title)} is removed.` });

  // ── redirects (rare; keep honest) ──
  // item 262: a forward that only explains a rename above is not a second change
  if (!jeq((d.redirects || []).filter((r) => !renameForwards.has(r.from_path)), l.redirects)) out.push({ section: 'site', sentence: 'Link redirects are updated.' });

  // ── the menu and how pages show on Google ──
  if (!jeq(ds.nav || [], ls.nav || [])) out.push({ section: 'site', sentence: 'Your menu changes.' });
  if (!jeq(ds.footer?.columns || [], ls.footer?.columns || [])) out.push({ section: 'site', sentence: (ds.footer?.columns || []).length ? 'The links in your footer change.' : 'The links in your footer are taken off.' });   // builder item 622
  // builder item 529: the footer's own line and links, and the privacy page's own words or own page
  if ((ds.footer?.line || '') !== (ls.footer?.line || '')) out.push({ section: 'site', sentence: ds.footer?.line ? (ls.footer?.line ? 'The line of your own at the foot of every page changes.' : 'Every page’s footer shows a line of your own.') : 'The line of your own at the foot of every page is taken off.' });
  if (!jeq(ds.footer?.links || [], ls.footer?.links || [])) out.push({ section: 'site', sentence: (ds.footer?.links || []).length ? 'The links beside Privacy and Accessibility in your footer change.' : 'The links beside Privacy and Accessibility in your footer are taken off.' });
  if ((ds.privacy?.url || '') !== (ls.privacy?.url || '')) out.push({ section: 'site', sentence: ds.privacy?.url ? 'Your footer’s Privacy link opens your own privacy page, and ours is no longer published.' : 'Your footer’s Privacy link opens the privacy page we write for you again.' });
  if ((ds.privacy?.words || '') !== (ls.privacy?.words || '')) out.push({ section: 'site', sentence: ds.privacy?.words ? (ls.privacy?.words ? 'Your own words on the privacy page change.' : 'Your privacy page adds your own words under ours.') : 'Your own words come off the privacy page.' });
  if (!jeq([...(ds.pages_noindex || [])].sort(), [...(ls.pages_noindex || [])].sort())) out.push({ section: 'site', sentence: 'Which pages show on Google changes.' });
  if (!jeq(sortedKeys(ds.page_seo || {}), sortedKeys(ls.page_seo || {}))) out.push({ section: 'site', sentence: 'How your pages read on Google changes.' });

  return { count: out.length, changes: out, first_publish: false };
}
