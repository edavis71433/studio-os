// ── What else was copied from another site, and what of it still stands (builder item 1205) ─────
// The copy record (lib/site_layout.ts) held the page sections and the photos. A site made from
// another one also gets its services, its questions and the words of its set-up, and any of them
// can hold the other business's phone number, email or address. Each is printed as it lands, and
// so is every way to reach somebody, wherever it is: rewriting the words around an old address
// doesn't take it off the list, only taking it out does.
// Before a publish what still stands is named, the places that hold one of those first. Nothing
// is changed or taken out here. Pure; agency/kit_io.ts and lib/copied_record.ts do the reads and writes.
import { print53, sectionName, keptAt, NOT_WORDS, type CopiedRecord, type CopiedPlace, type CopiedWordsLeft } from './site_layout.ts';
import { waysIn, withoutOwn, sameWeb } from './contact_words.ts';
import { vocabFor } from './industry_vocab.ts';
import { UUID_RE } from './uuid.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const flat = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const clip = (v: unknown) => { const t = flat(v); return t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t; };

/** A service or a question by its words: its photo, its place in the list and its heading aren't rewriting. */
export const servicePrint = (o: Obj): string => print53(JSON.stringify([o.name, o.description, o.price_text].map(flat)));
export const questionPrint = (f: Obj): string => print53(JSON.stringify([f.question, f.answer].map(flat)));

// a link that calls, texts or writes to somebody
const REACH_LINK = /^(?:tel|sms|mailto):|^https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/[^\d+]*/i;
/** Every string in a value, with its key. The only words of a photo are its description: its files, its size and the
 *  video it is of are none. */
function eachString(value: unknown, on: (v: string, key: string) => void): void {
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 14) return;
    if (typeof v === 'string') on(v, key);
    else if (Array.isArray(v)) for (const x of v) walk(x, key, depth + 1);
    else if (isObj(v) && (isObj(v.variants) || typeof v.original === 'string')) walk(v.alt, 'alt', depth + 1);
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  walk(value, '', 0);
}
/** Every way to reach somebody in a value's words and links (lib/contact_words.ts waysIn). `own`: a line's own details
 *  taken out first. */
function waysOf(value: unknown, own: (line: string) => string = (l) => l): string[] {
  const out: string[] = [];
  eachString(value, (v, key) => {
    if (REACH_LINK.test(v)) out.push(...waysIn(own(v.replace(REACH_LINK, '').replace(/^(?=\d)/, '+'))));   // a number in a link may start with its 1
    // never a photo's or a form's id: one often has seven digits in a row, as a phone number does
    else if (!NOT_WORDS.has(key) && !/^(?:https?:|\/)/i.test(v) && !UUID_RE.test(v)) for (const line of v.split('\n')) out.push(...waysIn(own(line)));
  });
  return out;
}
/** Builder item 1235: every link that leaves the site (a button to a pay page, a booking tool), as it stays the same
 *  however it is written: without the part of the page it opens at. One typed in the words is a way above. */
function linksOf(value: unknown): string[] {
  const out: string[] = [];
  eachString(value, (v) => { if (/^https?:\/\/\S+$/i.test(v) && !REACH_LINK.test(v)) out.push(sameWeb(v.replace(/#.*$/, ''))); });
  return out;
}
/** A print of each: the record never holds the other business's number itself. */
export const wayPrints = (value: unknown): string[] => [...new Set(waysOf(value).map(print53))];
/** …and of each link that leaves the site, after them. */
export const reachPrints = (value: unknown): string[] => [...new Set([...waysOf(value), ...linksOf(value)].map(print53))];

/** The places on a snapshot's pages that hold words: every section, each page's own settings, the menu. `slug`: one page only. */
function placesOn(content: unknown, slug?: string): Array<{ value: unknown; place: CopiedPlace }> {
  const st = isObj(content) && isObj(content.settings) ? content.settings : {};
  const out: Array<{ value: unknown; place: CopiedPlace }> = [];
  const add = (blocks: unknown, page: string, at: string, src: unknown) => list(blocks).forEach((b, i) => out.push({ value: b, place: { words: `${page}: ${sectionName(b)}`, at: { page: at, index: keptAt(src, i) } } }));
  if (slug === undefined || slug === '') add(st.blocks, 'Home', '', st.blocks_src);
  for (const p of list(st.pages)) {
    if (slug !== undefined && p.slug !== slug) continue;
    const { blocks, blocks_src, ...rest } = p, name = clip(p.title || p.slug) || 'A page';
    add(blocks, name, String(p.slug || ''), blocks_src);
    out.push({ value: rest, place: { words: `the settings of the ${name} page`, go: `page_settings.${String(p.slug || '')}` } });
  }
  if (slug === undefined) out.push({ value: st.nav, place: { words: 'the menu', go: 'nav' } });
  return out;
}
/** The ways to reach somebody, and the links that leave the site, that just landed on the pages (all of them, or the one a saved page made), printed. Pure. */
export const pageWays = (content: unknown, slug?: string): string[] => reachPrints(placesOn(content, slug).map((x) => x.value));

/** Where a part of the set-up is changed, by its key (lib/kit_setup.ts setupBase). */
const SETUP_GO: Array<[RegExp, string]> = [[/^booking:/, 'bookings'], [/^followups:/, '/settings.html#automations'], [/^todo:/, '/todos.html'], [/^project:/, '/projects.html'], [/^proposal:/, '/pipeline.html']];

/** The words that aren't sections and still stand as copied, and every place that still holds a way to reach somebody else,
 *  or a link to their website (`hosts`: the site's own addresses, which are no one else's).
 *  `parts`: the site's set-up now (lib/kit_changes.ts siteParts), read only when the record holds some. Null when
 *  nothing is left. Pure. */
export function copiedWordsLeft(rec: CopiedRecord, content: unknown, parts: ReadonlyMap<string, { label: string; value: unknown; print: string }> | null, hosts: string[] = []): CopiedWordsLeft | null {
  const c = isObj(content) ? content : {}, id = isObj(c.identity) ? c.identity : {}, places = list(c.locations);
  const vocab = vocabFor(isObj(c.settings) ? String(c.settings.industry || '') : '');
  const offering: [string, string] = vocab.isMenu ? ['menu item', 'menu items'] : [vocab.offeringLabelSingular.toLowerCase(), vocab.offeringLabel.toLowerCase()];
  const kept = (prints: string[] | undefined) => new Set(prints || []);
  const services = kept(rec.services), questions = kept(rec.questions), ways = kept(rec.ways);
  const row = (o: Obj, words: string, view: string): CopiedPlace => ({ words, go: `${view}.${String(o.id || '')}` });
  const setup = [...(parts || [])].filter(([k, p]) => rec.setup?.[k] === p.print).map(([k, p]) => ({ k, p }));
  const partAt = (key: string, label: string): CopiedPlace => ({ words: label.charAt(0).toLowerCase() + label.slice(1), go: SETUP_GO.find(([re]) => re.test(key))?.[1], setup: true });

  // it stays on the list while it is there, whatever was rewritten around it; not when it is this business's own (the same
  // business's second site, or one put right in both)
  const mine = { emails: [id.email], phones: [id.phone, ...places.map((l) => l.phone)] };
  const theirs = (line: string) => places.reduce((rest, l) => withoutOwn(rest, { street: l.address_line1, zip: l.postal_code }), withoutOwn(line, mine));
  const found: CopiedPlace[] = [], links: CopiedPlace[] = [];
  // …and its own profiles and address aren't another website
  const myLinks = new Set(linksOf([id, places])), myHosts = new Set(hosts.map(sameWeb));
  const away = (l: string) => ways.has(print53(l)) && !myLinks.has(l) && !myHosts.has(l.split(/[/?]/)[0]);
  const look = (value: unknown, place: CopiedPlace) => {
    if (!ways.size) return;
    if (waysOf(value, theirs).some((w) => ways.has(print53(w)))) found.push(place);
    if (linksOf(value).some(away)) links.push(place);
  };
  for (const { value, place } of placesOn(content)) look(value, place);
  for (const o of list(c.offerings)) look([o.name, o.description, o.price_text], row(o, `the ${offering[0]} “${clip(o.name)}”`, 'offerings'));
  for (const f of list(c.faqs)) look([f.question, f.answer], row(f, `the question “${clip(f.question)}”`, 'faqs'));
  for (const [k, p] of parts || []) if (!k.startsWith('form:')) look(p.value, partAt(k, p.label));   // a form is a section of its page, named there

  const left = {
    ways: found, links, offering,
    services: list(c.offerings).filter((o) => services.has(servicePrint(o))).map((o) => row(o, clip(o.name), 'offerings')),
    questions: list(c.faqs).filter((f) => questions.has(questionPrint(f))).map((f) => row(f, clip(f.question), 'faqs')),
    setup: setup.map(({ k, p }) => partAt(k, p.label)),
  } satisfies CopiedWordsLeft;
  return left.ways.length || left.links.length || left.services.length || left.questions.length || left.setup.length ? left : null;
}

/** Builder item 1235: a post doesn't come along with a copy, or it was taken down, and the button to it stayed: it leads
 *  nowhere. Each place with such a link, as a note of the publish list (lib/publish_stops.ts): worth a look, on any site.
 *  A post is there once it is published, or while its old address forwards. The menu leaves out empty updates itself. Pure. */
export function postLinksLost(content: unknown): Array<{ field: string; message: string; at?: { page: string; index: number }; go?: string }> {
  const c = isObj(content) ? content : {}, posts = new Set(list(c.posts).map((p) => String(p.slug || ''))), old = list(c.redirects).map((r) => String(r.from_path || '').replace(/\/$/, ''));
  const there = (path: string) => old.some((from) => (from.endsWith('*') ? path.startsWith(from.slice(0, -1)) : from === path));
  const out: ReturnType<typeof postLinksLost> = [];
  const look = (value: unknown, place: CopiedPlace) => {
    let gone = '';
    eachString(value, (v) => {
      for (const [, slug = ''] of v.matchAll(/(?:^|\]\()\/updates(?:\/([^\s\/)?#.]+))?\/?(?=$|[?#)])/g)) {
        if (slug ? posts.has(slug) || there(`/updates/${slug}`) : posts.size || place.go === 'nav' || there('/updates')) continue;
        if (gone !== 'post') gone = slug ? 'post' : 'updates';
      }
    });
    if (!gone) return;
    const at = place.at, field = at ? `${at.page ? `page:${at.page}.` : ''}blocks.${at.index}` : String(place.go);
    out.push({ field, message: `A link in ${place.words} goes to ${gone === 'post' ? 'a post that isn’t on this site, so it leads nowhere. Send it somewhere else, or publish that post.' : 'your updates, and there are none yet, so it leads nowhere. Send it somewhere else, or publish one.'}`, ...(at ? { at } : { go: place.go }) });
  };
  for (const { value, place } of placesOn(content)) look(value, place);
  for (const f of list(c.faqs)) look([f.question, f.answer], { words: `the question “${clip(f.question)}”`, go: `faqs.${String(f.id || '')}` });
  for (const o of list(c.offerings)) look(o.description, { words: `“${clip(o.name)}”`, go: `offerings.${String(o.id || '')}` });
  for (const p of list(c.posts)) look(p.body_md, { words: `the post “${clip(p.title)}”`, go: `posts.${String(p.id || '')}` });
  const st = isObj(c.settings) ? c.settings : {};
  look(st.announcement, { words: 'the announcement bar', go: 'announcement' });
  look(st.popup, { words: 'the pop-up', go: 'popup' });
  return out;
}
