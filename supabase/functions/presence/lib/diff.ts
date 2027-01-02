// ── The change-sentence engine (reconciliation R2) ──────────────────────────
// ONE engine explains what will change: the publish sheet, the draft pill,
// and history summaries all speak through it. Sentences are computed at read
// time by diffing the draft snapshot against the live snapshot — NEVER from
// provenance (which stores field names only, by contract G1 §14).
import { placeMapShown } from './place_map_core.ts';
import { isPhotoSize, normalizeSnapshotContent } from './render_types.ts';
import type { HoursDay, LocationContent, SnapshotContent } from './render_types.ts';
import { siteVocab, tradeWords } from './industry_vocab.ts';
import { hoursWords } from './phone_bar.ts';
import { sectionChanges, sectionSentences, type OffSection } from './section_changes.ts';   // builder item 857
import { companionKind } from './page_access.ts';
import { zoneWords } from './booking_words.ts';

export interface Change {
  section: 'business' | 'offerings' | 'faqs' | 'testimonials' | 'updates' | 'media' | 'site';
  sentence: string;
  entity_id?: string;
  /** The page it is on, when it is about one: '' for the home page, else one of the owner's own. */
  page?: string;
  /** builder item 858: that page isn't on the live site yet, so its status says so. */
  new_page?: true;
  /** builder item 921: the same for a blog post: its card never says Live before it is. */
  new_post?: true;
  /** The live site doesn't have it yet either: the page was private until now, or an FAQ or Updates page with nothing on it (builder item 1119). */
  opened?: true;
  /** That page is private, and was: a publish takes nothing of it to the live site, so nothing on it waits. */
  kept?: true;
}

export interface ChangeSet { count: number; changes: Change[]; first_publish: boolean }

const DAY: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

const dayText = (d: HoursDay | undefined): string => (!d || d.closed ? 'Closed' : hoursWords(d.intervals));   // builder item 867: said as the site says it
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
      return Object.fromEntries(Object.keys(o).filter((k) => !(k === 'focal' && zeroFocal(o[k])) && !isPhotoSize(o, k)).sort().map((k) => [k, walk(o[k])]));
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

// Builder item 826: only what there is goes up. A business that goes to its customers has no address,
// and the review said "Your address and weekly hours go up" all the same.
const HOURS_READ: Record<string, string> = { appointment: 'Your hours read “By appointment”.', always: 'Your hours read “Open 24 hours”.' };
const street = (l: LocationContent): boolean => [l.address_line1, l.city, l.region, l.postal_code].some((x) => String(x || '').trim());
function placeGoesUp(l: LocationContent, area: string): string[] {
  const goes = l.goes_to_customers === true, what = goes ? (area.trim() ? 'Where you work' : '') : street(l) ? 'Your address' : '';
  const read = HOURS_READ[l.hours_mode || ''], week = !read && (l.hours || []).length > 0;
  const first = what && week ? `${what} and ${goes ? 'your ' : ''}weekly hours go up.` : what ? `${what} goes up.` : week ? 'Your weekly hours go up.' : '';
  return [first, read || ''].filter(Boolean);
}
// “A”, “B” and 3 more
const named = (list: string[], max = 5): string => {
  const q2 = list.slice(0, max).map((x) => q(x)); if (list.length > max) q2.push(`${list.length - max} more`);
  return q2.length > 1 ? `${q2.slice(0, -1).join(', ')} and ${q2[q2.length - 1]}` : q2[0] || '';
};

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
    if (l0) for (const sentence of placeGoesUp(l0, d.identity.service_area || '')) out.push({ section: 'business', sentence });
    if (d.offerings.length) out.push({ section: 'offerings', sentence: `${counted(d.offerings.length, tw.one, tw.many)} on your ${tw.page}.` });
    if (d.faqs.length) out.push({ section: 'faqs', sentence: `${counted(d.faqs.length, 'answered question', 'answered questions')} on your FAQ page.` });
    if (d.testimonials.length) out.push({ section: 'testimonials', sentence: `${counted(d.testimonials.length, `kind word from ${tw.people}`, `kind words from ${tw.people}`)}.` });
    if (d.locations[1]) out.push({ section: 'business', sentence: 'Your second location goes up beside the first.' });
    if (d.posts.length) out.push({ section: 'updates', sentence: `${counted(d.posts.length, 'blog post', 'blog posts')} on your Updates page.` });
    // builder item 826: its own sections and pages, and the footer and privacy words (item 529)
    const s0 = d.settings || {}, own = (s0.pages || []).filter((p) => p.access !== 'private').map((p) => p.title || p.slug), secs = (s0.blocks || []).length;
    const up = (on: unknown, sentence: string) => { if (on) out.push({ section: 'site', sentence }); };
    up(secs, `${secs === 1 ? '1 section goes' : `${secs} sections go`} up on your home page.`);
    up(own.length, own.length === 1 ? `The page ${named(own)} goes up.` : `${own.length} pages go up: ${named(own)}.`);
    up(s0.footer?.line, 'Your footer’s own line goes up.');
    up((s0.footer?.links || []).length || (s0.footer?.columns || []).length, 'Your footer’s own links go up.');
    up(s0.privacy?.words, 'Your own words go up on the privacy page.');
    up(s0.privacy?.url, 'Privacy opens your own page; ours isn’t published.');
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
  if (dl && !ll) for (const sentence of placeGoesUp(dl, di.service_area || '')) out.push({ section: 'business', sentence });
  else if (!dl && ll) out.push({ section: 'business', sentence: 'Your address and hours are removed.' });
  else if (dl && ll) {
    const addrA = [ll.address_line1, ll.city, ll.region, ll.postal_code].join(', ');
    const addrB = [dl.address_line1, dl.city, dl.region, dl.postal_code].join(', ');
    const dg = dl.goes_to_customers === true, lg = ll.goes_to_customers === true;
    if (dg !== lg) out.push({ section: 'business', sentence: dg ? 'Your site says where you work in place of your address.' : street(dl) ? 'Your address shows on your site again.' : 'Your site no longer says you go to your customers.' });
    else if (!dg && addrA !== addrB) out.push({ section: 'business', sentence: street(dl) ? `Your address changes to ${[dl.address_line1, dl.city].filter((x) => String(x || '').trim()).join(', ') || [dl.region, dl.postal_code].filter(Boolean).join(' ')}.` : 'Your address comes off your site.' });
    if ((dl.phone || '') !== (ll.phone || '')) out.push({ section: 'business', sentence: dl.phone ? `Your location phone changes to ${dl.phone}.` : 'Your location phone is removed.' });
    const lByDay = new Map((ll.hours || []).map((x) => [x.day, x]));
    const dm = dl.hours_mode || '', lm = ll.hours_mode || '';   // item 472: the week isn't shown while one of these is picked
    if (dm !== lm) out.push({ section: 'business', sentence: HOURS_READ[dm] || 'Your weekly hours show on your site again.' });
    else if (!dm) for (const dd of dl.hours || []) {
      const prev = lByDay.get(dd.day);
      if (!jeq(dd, prev)) out.push({ section: 'business', sentence: `${DAY[dd.day] || dd.day} hours change from “${dayText(prev)}” to “${dayText(dd)}”.` });
    }
    const clock = (x: LocationContent) => zoneWords(x.timezone || 'America/Los_Angeles');   // builder item 998
    if (clock(dl) !== clock(ll)) out.push({ section: 'business', sentence: `Your site goes by ${clock(dl)}.` });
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
    if (!prev) out.push({ section: 'faqs', sentence: `New answer to ${q(f.question)}.`, entity_id: f.id, ...(l.faqs.length ? {} : { opened: true as const }) });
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
    if (!prev) out.push({ section: 'updates', sentence: `New blog post: ${q(p.title)}.`, entity_id: p.id, new_post: true, ...(l.posts.length ? {} : { opened: true as const }) });
    // builder list item 40: a post's category, author and photos count as edits too
    else if (prev.title !== p.title || prev.body_md !== p.body_md || (prev.excerpt || '') !== (p.excerpt || '') || !jeq(prev.hero, p.hero)
      || !jeq(prev.category ?? null, p.category ?? null) || !jeq(prev.author ?? null, p.author ?? null) || !jeq(prev.images ?? null, p.images ?? null)) {
      out.push({ section: 'updates', sentence: `The blog post ${q(p.title)} is edited.`, entity_id: p.id });
    }
  }
  for (const p of l.posts) if (!dP.has(p.id)) out.push({ section: 'updates', sentence: `The blog post ${q(p.title)} comes off your site.`, entity_id: p.id });

  // ── the look of the site and its pictures (builder item 826) ── a change to one of these alone was
  // "up to date", with nothing to publish. A version kept before a setting was carried has none of it,
  // which is the setting's usual, never a change.
  {
    const a = l.settings || {}, b = d.settings || {}, say = (on: boolean, sentence: string, section: Change['section'] = 'site') => { if (on) out.push({ section, sentence }); };
    say(!!a.industry && !!b.industry && a.industry !== b.industry, 'Your kind of business changes, and the words your site uses for what you offer with it.', 'business');
    say((a.hero_layout || '') !== (b.hero_layout || ''), 'The top of your home page has a new layout.');
    say((a.nav_style || '') !== (b.nav_style || ''), 'Your header has a new layout.');
    say(!jeq(a.sections?.hidden || [], b.sections?.hidden || []) || !jeq(a.sections?.order || [], b.sections?.order || []), 'Which of your home page’s sections show, or their order, changes.');
    say((a.footer?.hours !== false) !== (b.footer?.hours !== false) || (a.footer?.social !== false) !== (b.footer?.social !== false), 'What your footer shows changes.');
    // the same picture when the two share a file: a version may have been kept with other sizes of it
    type Pic = { variants?: Record<string, string>; original?: string } | null | undefined;
    const files = (m: Pic): string[] => (m ? [...Object.values(m.variants || {}), m.original || ''].filter(Boolean) : []);
    const swap = (was: Pic, now: Pic, on: string, changed: string, off: string) => {
      const x = files(was), y = files(now);
      if ((x.length || y.length) && !x.some((f) => y.includes(f))) out.push({ section: 'media', sentence: !x.length ? on : !y.length ? off : changed });
    };
    swap(a.logo, b.logo, 'Your logo goes on your site.', 'Your logo is changed.', 'Your logo comes off your site.');
    swap(a.icon, b.icon, 'Your own browser-tab icon goes on your site.', 'Your browser-tab icon is changed.', 'Your site goes back to its usual browser-tab icon.');
    swap(a.cover, b.cover, 'The photo at the top of your home page is changed.', 'The photo at the top of your home page is changed.', 'The photo you picked for the top of your home page comes off.');
    swap(a.og_image, b.og_image, 'The picture shown when your site is shared is changed.', 'The picture shown when your site is shared is changed.', 'The picture you picked for when your site is shared comes off.');
    const map = placeMapShown(b);   // builder item 749: the server draws it, so nobody saved it
    swap(placeMapShown(a).image, map.image, `Your ${map.contact ? 'Contact page' : 'site'} gets a map of your address.`, 'The map of your address is drawn again.', 'The map of your address comes off your site.');
    for (const [k, who] of [['google', 'Google'], ['bing', 'Bing']] as const) say((a.verification?.[k] || '') !== (b.verification?.[k] || ''), b.verification?.[k] ? `Your verification code for ${who} goes on your site.` : `Your verification code for ${who} comes off your site.`);
  }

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

  // ── the page's own sections (home + pages) ── they live in the settings: read at the top of the
  //    content, as this did until Nov 2026, they were never found, so a draft that only changed
  //    sections said "nothing to publish" (builder items 48 and 120 found it). Each change is said
  //    by name, and with its page (builder item 857, lib/section_changes.ts).
  type Listed = { blocks?: unknown[]; blocks_off?: OffSection[] };
  const blockDelta = (was: Listed, now: Listed, where: string, page: string, kept?: { kept: true }) => {
    const c = sectionChanges((was.blocks || []) as any[], (now.blocks || []) as any[], { live: was.blocks_off, draft: now.blocks_off }, canon);
    for (const sentence of sectionSentences(c, where, { quote: q, key: canon, stack: (x, y) => stackChange(x, y, ` on ${where}`) })) out.push({ section: 'site', sentence, page, ...kept });
  };
  type Settings = NonNullable<SnapshotContent['settings']>;
  const ds: Settings = d.settings || {}, ls: Settings = l.settings || {};
  blockDelta(ls, ds, 'your home page', '');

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
  // builder item 889: a page hidden from the menu, or picked for a wrong address, for Privacy or for Accessibility, was
  // saved ("Publish to apply") and never compared, so there was nothing to publish. The page in each place is the one the
  // drawing takes (lib/page_access.ts): the first that asks, open to everyone; an own privacy page elsewhere comes first.
  const PLACE: Record<string, string> = { lost: 'shows when someone opens an address that isn’t there', privacy: 'takes the place of your privacy page', accessibility: 'takes the place of your accessibility page', about: 'shows on your About page', contact: 'shows on your Contact page' };
  const inPlace = (s: Settings, k: string) => (s.pages || []).find((p) => !p.access && (k === 'lost' ? !!p.notFound : p.serves === k && !(k === 'privacy' && s.privacy?.url)))?.slug;
  const sameMenu = jeq(ds.nav || [], ls.nav || []), ownMenu = (ds.nav || []).length > 0;
  for (const p of ds.pages || []) {
    const prev = lPages.get(p.slug) || moved.get(p.slug), now = p.access || 'everyone', was = prev ? prev.access || 'everyone' : now;
    const kept = now === 'private' && was === now ? { kept: true as const } : undefined, say = (sentence: string, more?: { opened: true }) => out.push({ section: 'site', sentence, page: p.slug, ...kept, ...more });
    // builder item 858: the sections under About and Contact are kept as a page, and the page they show on is live
    // already: the first one added there read as "New page: “Contact”."
    if (!prev && companionKind(p)) { blockDelta({ ...p, blocks: [] }, p, q(p.title), p.slug); continue; }
    const places = () => { for (const k of Object.keys(PLACE)) {
      const had = !!prev && inPlace(ls, k) === prev.slug, there = inPlace(ds, k);
      if (had !== (there === p.slug) && (!had || !there)) say(`${q(p.title)} ${had ? 'no longer ' : ''}${PLACE[k]}.`);   // when another page takes over, that one says so
    } };
    if (!prev) {
      if (now === 'private') say(`New page ${q(p.title)}, kept private.`);
      else out.push({ section: 'site', sentence: `New page: ${q(p.title)}.`, page: p.slug, new_page: true });
      places();
      continue;
    }
    if (moved.has(p.slug)) say(prev.title !== p.title ? `Renamed ${q(prev.title)} to ${q(p.title)}; its old address forwards to the new one.` : `${q(p.title)} moves to a new address; the old one forwards to it.`);
    else if (prev.title !== p.title) say(`The page ${q(prev.title)} is renamed ${q(p.title)}.`);
    blockDelta(prev, p, q(p.title), p.slug, kept);
    if (was !== now) {
      say(now === 'password' ? `${q(p.title)} will need a password to open.`
        : now === 'private' ? `${q(p.title)} comes off your live site and stays private.`
        : `${q(p.title)} is open to everyone.`, was === 'private' ? { opened: true } : undefined);
    } else if (now === 'password' && prev.lock !== p.lock) say(`${q(p.title)} gets a new password.`);
    if (now === 'password' && was === now && ((prev.lockTitle || '') !== (p.lockTitle || '') || (prev.lockNote || '') !== (p.lockNote || ''))) say(`The words on ${q(p.title)}’s password box change.`);
    // a menu of the owner's own that changed says so below; in one it isn't in, only the site's own search follows
    if (now !== 'private' && sameMenu && !!prev.hideNav !== !!p.hideNav) {
      if (!ownMenu) say(`${q(p.title)} ${p.hideNav ? 'is hidden from' : 'shows in'} your menu.`);
      else if (now === 'everyone' && was === now && !(ds.pages_noindex || []).includes(`page:${p.slug}`)) say(`${q(p.title)} is ${p.hideNav ? 'left out of' : 'in'} your site’s search.`);
    }
    places();
    const hdr = !!prev.noHeader !== !!p.noHeader, ftr = !!prev.noFooter !== !!p.noFooter;
    if (hdr && ftr && !!p.noHeader === !!p.noFooter) say(p.noHeader ? `${q(p.title)} leaves out the header and footer.` : `${q(p.title)} shows the header and footer again.`);
    else {
      if (hdr) say(p.noHeader ? `${q(p.title)} leaves out the header.` : `${q(p.title)} shows the header again.`);
      if (ftr) say(p.noFooter ? `${q(p.title)} leaves out the footer.` : `${q(p.title)} shows the footer again.`);
    }
  }
  for (const p of ls.pages || []) {
    if (dPages.has(p.slug) || movedFrom.has(p.slug)) continue;
    if (companionKind(p)) blockDelta(p, { ...p, blocks: [] }, q(p.title), p.slug);
    else out.push({ section: 'site', sentence: `The page ${q(p.title)} is removed.` });
  }

  // ── redirects (rare; keep honest) ──
  // item 262: a forward that only explains a rename above is not a second change
  if (!jeq((d.redirects || []).filter((r) => !renameForwards.has(r.from_path)), l.redirects)) out.push({ section: 'site', sentence: 'Link redirects are updated.' });

  // ── the menu and how pages show on Google ──
  if (!jeq(ds.nav || [], ls.nav || [])) out.push({ section: 'site', sentence: 'Your menu changes.' });
  if (!jeq(ds.footer?.columns || [], ls.footer?.columns || [])) out.push({ section: 'site', sentence: (ds.footer?.columns || []).length ? 'The links in your footer change.' : 'The links in your footer are taken off.' });   // builder item 622
  // builder item 529: the footer's own line and links, the privacy page's own words and own page
  const own = (d: unknown, l: unknown, on: string, off: string) => { if (!jeq(d || '', l || '')) out.push({ section: 'site', sentence: d ? on : off }); };
  own(ds.footer?.line, ls.footer?.line, 'Your footer’s own line changes.', 'Your footer’s own line is taken off.');
  own(ds.footer?.links, ls.footer?.links, 'Your footer’s own links change.', 'Your footer’s own links are taken off.');
  own(ds.privacy?.url, ls.privacy?.url, 'Privacy opens your own page; ours isn’t published.', 'Privacy opens the page we write for you again.');
  own(ds.privacy?.words, ls.privacy?.words, 'Your own words on the privacy page change.', 'Your own words come off the privacy page.');
  if (!jeq([...(ds.pages_noindex || [])].sort(), [...(ls.pages_noindex || [])].sort())) out.push({ section: 'site', sentence: 'Which pages show on Google changes.' });
  if (!jeq(sortedKeys(ds.page_seo || {}), sortedKeys(ls.page_seo || {}))) out.push({ section: 'site', sentence: 'How your pages read on Google changes.' });

  return { count: out.length, changes: out, first_publish: false };
}
