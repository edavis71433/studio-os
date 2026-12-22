// ── Builder item 776: a description for every photo on the site ──────────────
// The review of Dec 13: a competitor has one helper that looks at every photo on the site and drafts
// its description, each one checked before a single Save. Ours reused whatever came with the photo: a
// file's name, a guess from it, or a stock photographer's caption about somewhere else.
//
// This file is the pure part: whose words a photo has today and whether they still need writing, where on
// the site a photo's own words show, what the AI is asked for, and the rules a draft must pass before
// a person sees it. The routes are in routes/photo_words.ts. No I/O, no clock.
import { isStandIn } from './stand_in.ts';
import { settingsMediaUses, type LibraryItem } from './dam.ts';
import { normalizeAuthors, POST_IMAGE_LINE_RE } from './blog.ts';
import { notWords, plain } from './not_words.ts';
export { notWords, plain };

/** About what a screen reader says in one breath; the store takes 300. */
export const PHOTO_WORDS_MAX = 125;

// ── 1. whose words does it have? ─────────────────────────────────────────────
const KINDS = ['described', 'empty', 'placeholder', 'file_name', 'guess', 'stock', 'place', 'stand_in'] as const;
export type WordsKind = typeof KINDS[number];
export interface PhotoRow { id: string; alt_text?: string | null; collection?: string | null; metadata?: Record<string, unknown> | null; created_at?: string | null }
export interface LogLine { entity_id?: string | null; action?: string | null; summary?: string | null; provenance?: string | null; detail?: { fields?: unknown } | null; created_at?: string | null }
/** The site's titles, which an old website's photo may have for words: its pages' and posts' own, and its sections' headings. */
export interface Titles { pages: Set<string>; headings: Set<string> }
export interface Known { row: PhotoRow; log: LogLine[]; titles?: Titles }

/** The editor began filling a first description in from the file's name on Nov 22 2026 (item 317);
 *  until then it asked for the words before it took the photo, so an older one is a person's. */
const GUESSED_SINCE = Date.parse('2026-11-22T22:00:00Z');
const FILE_DETAILS = 'Updated file details';   // routes/assets.ts: until item 776 it named the words whenever any detail was saved

const meta = (r: PhotoRow): Record<string, unknown> => (r.metadata && typeof r.metadata === 'object' ? r.metadata : {});
const named = (l: LogLine, field: string): boolean => Array.isArray(l.detail?.fields) && (l.detail!.fields as unknown[]).includes(field);
const when = (v: unknown): number => Date.parse(String(v || '')) || 0;
const isStock = (r: PhotoRow): boolean => !!meta(r).stock_id || r.collection === 'stock';
const fromOldSite = (r: PhotoRow): boolean => meta(r).source === 'old_site';
const sameAsTitle = (r: PhotoRow): boolean => { const t = plain(meta(r).title); return !!t && t.toLowerCase() === plain(r.alt_text).toLowerCase(); };
/** A person stood by these very words: they wrote them, or checked them and pressed Save. */
const kept = (r: PhotoRow): boolean => { const w = plain(r.alt_text); return !!w && plain(meta(r).alt_ok) === w; };
/** The change log says someone wrote this photo's words. A file's name still standing as both its
 *  title and its words was never written, whatever an old "Updated file details" line says. */
const written = (k: Known): boolean => k.log.some((l) => l.action === 'update' && named(l, 'alt_text') && !(sameAsTitle(k.row) && l.summary === FILE_DETAILS));

/** A page brought in keeps the first 120 letters of its title (routes/site_import.ts). */
const titleKey = (v: unknown): string => plain(v).slice(0, 120).trim().toLowerCase();
/** Every title in these pages, sections and posts, and in what Google shows for them: "About us | Maple Barbers" is
 *  the page "About us" too. Pure. */
export function titlesIn(v: unknown, out: Titles = { pages: new Set(), headings: new Set() }, section = false, depth = 0): Titles {
  if (!v || typeof v !== 'object' || depth > 12) return out;
  const inside = section || typeof (v as { type?: unknown }).type === 'string';
  for (const [key, x] of Object.entries(v)) {
    if (key === 'title' && typeof x === 'string') { for (const t of [x, x.split(/\s+[|·•–—-]\s+/)[0]]) if (plain(t).length >= 3) (inside ? out.headings : out.pages).add(titleKey(t)); }
    else titlesIn(x, out, inside, depth + 1);
  }
  return out;
}
/** What a page is usually called says nothing about a photo, whoever wrote it under one. */
const A_USUAL_PAGE = /^(?:home(?:\s?page)?|welcome|about(?:\s+(?:us|me))?|(?:our|the)\s+(?:story|team|work|services|company|menu)|(?:meet\s+the\s+)?team|contact(?:\s+(?:us|me))?|get\s+in\s+touch|(?:photo\s+)?gallery|portfolio|projects|services|what\s+we\s+do|menu|blog|news|updates|events|shop|store|products|pricing|prices|rates|faqs?|testimonials|reviews|locations?|hours|directions|find\s+us|book(?:\s+(?:now|online))?|appointments|careers)$/i;
/** An old website's photo with nothing said about it was given the title of its page for words. Its page may have been
 *  renamed since, so the page's old address says so too: /our-story.html, or the old site's own name. The old home page's
 *  title became a heading here; the headings of any other page may be words its owner took from the photo. Pure. */
function underAPagesName(r: PhotoRow, titles?: Titles): boolean {
  if (!fromOldSite(r)) return false;
  const words = titleKey(r.alt_text);
  if (A_USUAL_PAGE.test(words) || titles?.pages.has(words)) return true;
  const bare = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  try { const at = new URL(String(meta(r).page)), last = decodeURIComponent(at.pathname).split('/').filter(Boolean).pop(); return ((!last || /^(?:index|home|default)\b/i.test(last)) && !!titles?.headings.has(words)) || bare(last ? last.replace(/\.\w{2,5}$/, '') : at.hostname.replace(/^www\./, '').split('.')[0]) === bare(plain(r.alt_text)); } catch { return false; }
}

/** The photo a duplicate, an edited copy, or a new version, was made from. */
export const madeFrom = (r: PhotoRow): string | null => { const m = meta(r), id = String(m.copy_of || m.edited_from || m.replaces || '').toLowerCase(); return /^[0-9a-f-]{36}$/.test(id) && id !== r.id ? id : null; };
/** A copy of a copy of a copy: how far back its first words are looked for. */
export const COPY_HOPS = 4;
/** Can the change log still say anything about this photo's words? */
export const inDoubt = (r: PhotoRow): boolean => !isStandIn(r.alt_text) && !notWords(r.alt_text) && !kept(r);

/** Whose words a photo has, from its row and the change log. "described" when nothing says otherwise:
 *  what a person wrote is never called a guess. `source` finds the photo it was made from. Pure. */
export function kindOf(k: Known, source: (id: string) => Known | null = () => null, hops = COPY_HOPS): WordsKind {
  const { row, log } = k;
  if (isStandIn(row.alt_text)) return 'stand_in';
  const look = notWords(row.alt_text);
  if (look) return look;
  if (kept(row) || written(k)) return 'described';
  const m = meta(row), src = madeFrom(row), from = src && hops > 0 ? source(src) : null;
  // a copy began with its source's words, and so does a new version that still has them: whose were they
  // on the source, when the copy was made?
  if (from && (m.copy_of || m.edited_from || plain(from.row.alt_text) === plain(row.alt_text))) {
    return kindOf({ row: { ...from.row, alt_text: row.alt_text }, log: from.log.filter((l) => when(l.created_at) <= when(row.created_at)), titles: k.titles }, source, hops - 1);
  }
  // one that came from another site says what its words were there (routes/photo_words.ts withWordsKind)
  const were = KINDS.find((x) => x === m.words_were);
  if (were && needsWords(were)) return were;
  if (isStock(row)) return 'stock';
  // what an old website itself said of a photo describes it, even where its page has the same name: "Brown leather wallet"
  if (were === 'described' && !A_USUAL_PAGE.test(plain(row.alt_text))) return 'described';
  if (underAPagesName(row, k.titles) || m.source === 'content_form' || m.copied_from === 'their questionnaire answers') return 'place';
  if (sameAsTitle(row)) return 'file_name';
  if (!m.edited_from && when(row.created_at) >= GUESSED_SINCE && log.some((l) => l.action === 'create' && l.summary === 'Added a photo' && l.provenance === 'human' && named(l, 'alt_text'))) return 'guess';
  return 'described';
}
/** Does this photo still need someone to say what it shows? (A stand-in needs swapping, not words.) */
export const needsWords = (k: WordsKind): boolean => k !== 'described' && k !== 'stand_in';
/** Why it is on the list, in plain words. */
export function whyWords(k: WordsKind, r: PhotoRow): string {
  switch (k) {
    case 'empty': return 'It has no description.';
    case 'placeholder': return `It only says “${plain(r.alt_text)}”.`;
    case 'file_name': return 'That is the file’s name.';
    case 'guess': return 'That is a first guess from the file’s name.';
    case 'stock': return 'That is the stock photographer’s caption.';
    case 'place': return fromOldSite(r) ? 'That is a title from the old website, not what the photo shows.' : meta(r).source === 'content_form' || meta(r).copied_from ? 'That says where the photo goes, not what it shows.' : 'That doesn’t say what the photo shows.';
    case 'stand_in': return 'This is a stand-in picture. Swap it for a photo of the business, then describe that.';
    default: return '';
  }
}

// ── 2. where on the site do a photo's own words show? ────────────────────────
const PHOTO_KEYS = new Set(['image_id', 'image_media_id', 'media_id', 'poster_id']);
/** A section without the photos whose own words a visitor never gets: one drawn behind the words, one
 *  marked as decoration, one given words of its own there (a file's name is none), and a file offered as a
 *  download. The words and the mark always sit beside the photo's id (lib/site_blocks.ts). Pure. */
export function onlyShown(v: unknown, depth = 0): unknown {
  if (v === null || typeof v !== 'object' || depth > 12) return v;
  if (Array.isArray(v)) return v.map((x) => onlyShown(x, depth + 1));
  const o = v as Record<string, unknown>;
  const own = o.decorative === true || !notWords(o.alt);
  const out: Record<string, unknown> = {};
  for (const [key, x] of Object.entries(o)) {
    if (key === 'file_id' || (own && PHOTO_KEYS.has(key))) continue;
    if (key === 'look' && x && typeof x === 'object') { const { photo_id: _behind, ...rest } = x as Record<string, unknown>; out[key] = rest; continue; }
    out[key] = onlyShown(x, depth + 1);
  }
  return out;
}

export interface PostRow { id: string; title?: string | null; status?: string | null; hero_media_id?: string | null; body_md?: string | null; updated_at?: string | null }
export interface SiteWords {
  settings: Record<string, unknown> | null; library: LibraryItem[]; offeringLabel: string;
  offerings: Array<{ media_id?: string | null; name?: string | null; is_visible?: boolean | null }>;
  posts: PostRow[];
}
export interface PhotoPlaces { uses: Map<string, string[]>; inPosts: Map<string, Array<{ alt: string; label: string }>> }
/** The photo lines in a post's text. */
export function postPhotos(body: unknown): Array<{ id: string; alt: string }> {
  const out: Array<{ id: string; alt: string }> = [];
  for (const line of String(body ?? '').split('\n')) { const m = line.trim().match(POST_IMAGE_LINE_RE); if (m) out.push({ id: m[2].toLowerCase(), alt: plain(m[1]) }); }
  return out;
}
/** Every place on the site where a photo's own words are read out, named as Files names them. Pure. */
export function photoPlaces(s: SiteWords): PhotoPlaces {
  const uses = new Map<string, string[]>(), inPosts: PhotoPlaces['inPosts'] = new Map();
  const add = (id: unknown, label: string) => { const k = String(id || '').toLowerCase(); if (!k) return; const list = uses.get(k) || []; if (!list.includes(label)) list.push(label); uses.set(k, list); };
  const st = s.settings || {};
  const shown = {
    cover_media_id: st.cover_media_id as string | null, blocks: onlyShown(st.blocks),
    pages: Array.isArray(st.pages) ? st.pages.map((p) => (p && typeof p === 'object' ? { ...(p as Record<string, unknown>), blocks: onlyShown((p as Record<string, unknown>).blocks) } : p)) : [],
  };
  const library = s.library.map((it) => ({ ...it, payload: onlyShown(it.payload) }));
  for (const [id, refs] of settingsMediaUses(shown, { library, offeringLabel: s.offeringLabel })) for (const r of refs) if (r.site !== false) add(id, r.label);
  for (const o of s.offerings) add(o.media_id, `“${plain(o.name)}” on your ${s.offeringLabel} page${o.is_visible === false ? ' (hidden)' : ''}`);
  for (const a of normalizeAuthors(st.post_authors)) if (a.photo_media_id) add(a.photo_media_id, `the photo of ${a.name}, who writes on your blog`);
  for (const p of s.posts) {
    const post = `the update “${plain(p.title)}”${p.status !== 'published' ? ' (draft)' : ''}`;
    add(p.hero_media_id, post);
    for (const { id, alt } of postPhotos(p.body_md)) inPosts.set(id, [...(inPosts.get(id) || []), { alt, label: `a photo inside ${post}` }]);
  }
  return { uses, inPosts };
}
/** Does a photo line in a post show the photo's own words? It does with none of its own, with a file's
 *  name (lib/post_render.ts falls back), or with a copy of the words the photo has. */
export const showsOwnWords = (alt: string, words: unknown): boolean => !!notWords(alt) || alt === lineWords(words);

/** A description as it can stand in a post's photo line: no square brackets, 200 letters at most. */
export function lineWords(words: unknown): string { return cutAt(plain(words).replace(/\[/g, '(').replace(/\]/g, ')'), 200); }
/** A post's text with the photo's old words swapped for its new ones, in that photo's lines only;
 *  a line with words of its own is left. Pure. */
export function reworded(body: string, id: string, was: string, now: string): string {
  return body.split('\n').map((line) => {
    const m = line.trim().match(POST_IMAGE_LINE_RE);
    if (!m || m[2].toLowerCase() !== id || !plain(m[1]) || plain(m[1]) !== lineWords(was)) return line;
    const at = line.indexOf('![') + 2;
    return line.slice(0, at) + lineWords(now) + line.slice(at + m[1].length);
  }).join('\n');
}

// ── 3. what the AI is asked for ──────────────────────────────────────────────
export interface About { name: string; town: string; kind: string; health: boolean }
export const NOBODY: About = { name: '', town: '', kind: '', health: false };
const HEALTH_RULE = 'This is a health practice. Describe the place, the equipment and the people plainly at work there, by their job. Never say or hint that anyone is a patient or is being cared for: leave everyone else out of the description.';
/** The rules for the words, the same for one photo or eight. */
export const wordsRules = (a: Pick<About, 'health'>): string => [
  `One plain sentence of about 15 words, never more than ${PHOTO_WORDS_MAX} characters, saying what the photo shows: the main thing first, then one or two details that matter.`,
  'Only what can be seen. No “image of” or “photo of” at the start, no selling words, no emoji, no quotation marks.',
  'Say “person” or “people”, or the job someone can be seen doing, such as “barber” or “cook”.',
  'Never say or guess who a person is, or their age, race, health or feelings.',
  'Nothing unkind about how someone looks or what they seem to be like, such as “scruffy”, “balding”, “suspicious” or “an addict”.',
  'Name the business or its town only when that name can be read in the photo itself.',
  'If a photo is unclear, say plainly what can be made out.',
  ...(a.health ? [HEALTH_RULE] : []),
].map((r) => `- ${r}`).join('\n');
export const photoWordsSystem = (a: Pick<About, 'health'>): string => `You write the descriptions (alt text) of the photos on a small business’s website. A screen reader says them to people who can’t see the photo, and search engines read them.
Each photo comes after its number. For every photo give:
- "words_in_picture": the main words you can read in it, such as a sign or a label, 12 at most, or "" when there are none.
- "description": its description.
The rules for a description:
${wordsRules(a)}`;
export const PHOTO_WORDS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['photos'],
  properties: { photos: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['photo', 'words_in_picture', 'description'],
    properties: { photo: { type: 'integer' }, words_in_picture: { type: 'string' }, description: { type: 'string' } },
  } } },
} as const;
/** The task, after the photos. The business's name is what its owner typed: data, like the photos. */
export function photoWordsTask(n: number, a: About): string {
  const biz = [a.name ? `“${a.name.slice(0, 120)}”` : '', a.kind ? `(${a.kind})` : '', a.town ? `in ${a.town.slice(0, 80)}` : ''].filter(Boolean).join(' ');
  return `${biz ? `The business, for context only: ${biz}.\n` : ''}Describe ${n === 1 ? 'photo 1' : `photos 1 to ${n}, one entry for each`}.`;
}
/** The answer, by photo number; null when it isn't the shape asked for. */
export function readWords(text: string, n: number): Map<number, { description: string; seen: string }> | null {
  let j: unknown; try { j = JSON.parse(String(text || '')); } catch { return null; }
  const list = (j as { photos?: unknown } | null)?.photos;
  if (!Array.isArray(list)) return null;
  const out = new Map<number, { description: string; seen: string }>();
  for (const p of list as Array<Record<string, unknown>>) {
    const at = Number(p?.photo);
    if (Number.isInteger(at) && at >= 1 && at <= n && !out.has(at)) out.set(at, { description: plain(p.description), seen: plain(p.words_in_picture) });
  }
  return out;
}

// ── 4. the rules a draft must pass ───────────────────────────────────────────
// The AI is told all of this too; it is checked here because telling isn't knowing. Only the AI's words
// are held to it: what a person types is theirs. A guess is cut where the sentence still reads without
// it, and the draft is dropped where it wouldn't: a broken sentence is worse than none.
export type DraftCheck = { ok: true; words: string } | { ok: false; reason: 'no_answer' | 'health' | 'name' };

const CLOSE_UP = /^(?:(?:this|the|an?)\s+)?(close-?up)\s+(?:image|photo(?:graph)?|picture|shot|view)\s+of\b/i;   // "A close-up photo of a cake": "Close-up of a cake"
const OPENER = /^(?:in\s+(?:this|the)\s+(?:image|photo|photograph|picture),?\s+|(?:this|the|an?)?\s*(?:(?:beautiful|professional|high-quality|stock|colou?r|clear|bright|blurry|blurred),?\s+){0,2}(?:image|photo(?:graph)?|picture|pic|screenshot|snapshot)\s+(?:of|showing|shows|depicting|depicts|featuring|features|captures)\s+)/i;
const ABBREVIATED = /\b(?:st|dr|mr|mrs|ms|no|ave|rd|blvd|inc|co|jr|sr|est|vs|[a-z])\.$/i;   // one letter: U.S., 9 a.m.
const LABEL = /^(?:(?:photo|image|picture|description|caption|alt(?:\s+text)?)\s*\d*\s*:|\d[.)])\s+/i;   // "Photo 1: a red door"
function firstSentence(s: string): string {
  let out = '';
  for (const part of s.split(/(?<=[.!?])\s+/)) { out = out ? `${out} ${part}` : part; if (!ABBREVIATED.test(part) && out.split(' ').length >= 3) break; }
  return out;
}
/** Quotation marks and stars around the whole of it go; the ones around a word on a sign stay. */
const unquoted = (s: string): string => s.replace(/^[`*_\s]+|[`*_\s]+$/g, '').replace(/^(?:["“”]([^"“”]*)["“”]|['‘]([^'‘’]*)['’])[.\s]*$/, (_all, a, b) => a ?? b);

/** What a sign says is the sign's: nobody's feelings, name or health. */
const A_SIGN = /["“”][^"“”]*["“”]/g;

// people, and the jobs they do: a job counts as a person only when what follows isn't a thing ("barber chair"),
// and neither does a person whose name is lent to one ("visitor chairs", "young adult novels")
const ANYBODY = 'man|woman|men|women|person|people|persons|boys?|girls?|child|children|kids?|baby|babies|newborns?|infants?|toddlers?|preschoolers?|tweens?|teenagers?|teens?|adolescents?|seniors?|adults?|guys?|lady|ladies|gentleman|gentlemen|males?|females?|couples?(?!\\s+of\\b)|families|family|mothers?|fathers?|moms?|dads?|parents?|sons?|daughters?|brothers?|sisters?|siblings?|twins?|husbands?|wife|wives|newlyweds?|grand(?:mothers?|fathers?|parents?|child|children|sons?|daughters?|mas?|pas?)|friends?|customers?|clients?|guests?|visitors?|shoppers?|diners?|patrons?|passengers?|pedestrians?|tourists?|residents?|homeowners?|graduates?|brides?|grooms?|athletes?|runners?|cyclists?|swimmers?|dancers?|players?|musicians?|singers?|artists?|students?|neighbou?rs?';
const PEOPLE = `${ANYBODY}|couples?|groups?|teams?|crowds?|workers?|employees?|owners?|volunteers?|colleagues?|co-?workers?|teammates?|(?:business|sales|crafts|trades|fire|police|fisher|handy|repair)(?:m[ae]n|wom[ae]n|people|persons?)`;
// a word for what someone does ("a woman signs", "a boy swings") is a thing only when there is one of it ("a visitor sign")
const THINGS = 'chairs?|seats?|seating|parking|areas?|rooms?|restrooms?|bathrooms?|bedrooms?|entrances?|lounges?|corners?|tables?|desks?|books?|novels?|fiction|toys?|games?|scale|badges?|sign|clothes|clothing|shoes?|hats?|shirts?|photos?|portraits?|pictures?|beds?|cribs?|carriers?|strollers?|shower|menus?|sizes?|sections?|class(?:es)?|swing|slide|pools?|meals?|dinners?|food|recipes?|products?|names?|review|dress|gifts?|homes?|cars?|vans?|trucks?|trees?|farm|jerseys?|blankets?|uniforms?|business(?:es)?|restaurants?|markets?';
const JOBS = 'barbers?|hairdressers?|stylists?|chefs?|cooks?|bakers?|butchers?|waiters?|waitress(?:es)?|servers?|hosts?|hostess(?:es)?|bartenders?|baristas?|cashiers?|clerks?|dentists?|doctors?|nurses?|surgeons?|pharmacists?|hygienists?|therapists?|assistants?|receptionists?|vets?|veterinarians?|groomers?|trainers?|coach(?:es)?|instructors?|teachers?|lawyers?|attorneys?|agents?|realtors?|managers?|professionals?|contractors?|carpenters?|plumbers?|electricians?|welders?|roofers?|painters?|landscapers?|gardeners?|farmers?|mechanics?|technicians?|engineers?|architects?|designers?|drivers?|riders?|officers?|firefighters?|pastors?|priests?|photographers?|builders?|florists?|tailors?|seamstress(?:es)?|performers?|models?|pianists?|guitarists?|hikers?|joggers?|climbers?|surfers?|golfers?|skat(?:er|eboarder)s?|staff|a?xq[a-z]qs?';   // the last: a stand-in, see MORE_JOBS
/** More of them, for the rules about people only: in a business's name "Potter" and "Weaver" are still somebody's. None
 *  that is as often a thing: a speaker, a pitcher, a fan, a camper, a boxer. Those rules know each by a stand-in, "xqaq" for
 *  one and "xqaqs" for more, so that the list is read once: in every rule it would double what a cold server needs. */
const MORE_JOBS = new RegExp(`\\b(?:${[
  'individuals?|hairstylists?|manicurists?|beauticians?|cosmetologists?|a?estheticians?|masseu(?:r|se)s?|tattooists?|techs?|(?:shop|store|house|bee|zoo|goal|book|grounds|inn)keepers?|(?:wine|watch|dress|shoe|candle|cheese|cabinet|hat|film)makers?|executives?|entrepreneurs?|accountants?|advis[eo]rs?|consultants?|bankers?|brokers?|paralegals?|notar(?:y|ies)|secretar(?:y|ies)|judges?|presenters?|lecturers?|professors?|principals?|tutors?|librarians?|scientists?|researchers?|chiropractors?|optometrists?|orthodontists?|physicians?|psychologists?|counsell?ors?|paramedics?',
  'participants?|attendees?|members?|spectators?|travell?ers?|commuters?|pupils?|learners?|trainees?|apprentices?|helpers?|associates?|attendants?|representatives?|vendors?|sellers?|merchants?|ranchers?|brewers?|vintners?|potters?|sculptors?|jewell?ers?|bricklayers?|movers?|couriers?|janitors?|custodians?|maids?|nann(?:y|ies)|babysitters?|caregivers?|caterers?|decorators?|sommeliers?|(?:fish|cheese)mongers?|grocers?|stockers?|upholsterers?|(?:lock|black|gold|silver)smiths?|installers?|inspectors?|surveyors?|forem[ae]n|operators?|machinists?|fabricators?|weavers?|knitters?|quilters?|crafters?|arborists?|detailers?|supervisors?|tellers?|handlers?|breeders?|farmhands?',
  'drummers?|violinists?|cellists?|vocalists?|bassists?|saxophonists?|flutists?|harpists?|rappers?|choirs?|congregations?|audiences?|crews?|ballerinas?|act(?:ors?|ress(?:es)?)|comedians?|clowns?|magicians?|jugglers?|acrobats?|gymnasts?|wrestlers?|skiers?|snowboarders?|sailors?|soldiers?|veterans?|cow(?:boy|girl)s?|cheerleaders?|bridesmaids?|groomsm[ae]n|school(?:boy|girl)s?|fellows?|lads?|bowlers?|referees?|umpires?|quarterbacks?|jockeys?|equestrians?|lifeguards?|guards?|gamers?|hunters?|anglers?|rowers?|divers?|weightlifters?|bodybuilders?|bikers?|motorcyclists?|bicyclists?|writers?|authors?|bloggers?|poets?|journalists?|reporters?|listeners?|worshipp?ers?|parishioners?|monks?|nuns?|rabbis?|imams?|deacons?|preachers?|astronauts?|pilots?|sheriffs?|detectives?|captains?|boss(?:es)?|busse(?:r|rs)|barbacks?|piercers?|fighters?|scouts?|youngsters?|emts?|djs?|(?:dog|cat|pet)[- ](?:walkers?|sitters?)|tree[- ]trimmers?',
].join('|')})\\b`, 'gi');
/** The sentence with its stand-ins, and what puts the words back. */
function stoodIn(s: string): [string, (t: string) => string] {
  const words: string[] = [];
  const stand = (word: string, kind: 'q' | 'u', many = ''): string => {
    let i = words.findIndex((w) => w.toLowerCase() === word.toLowerCase());
    if (i < 0) i = words.push(word) - 1;
    return i > 25 ? word : `${/^[aeiou]/i.test(word) ? 'a' : ''}x${kind}${String.fromCharCode(97 + i)}q${many}`;
  };
  const out = s.replace(MORE_JOBS, (word: string) => stand(word, 'q', /(?:[^s]s|sses|men)$/i.test(word) ? 's' : '')).replace(UNKIND, (word: string) => stand(word, 'u'))
    .replace(ROUGH_WORD, (word: string, at: number, all: string) => (SAID_AHEAD.test(all.slice(at + word.length)) || SAID_BEHIND.test(all.slice(0, at)) ? stand(word, 'u') : word));
  return [out, (t) => t.replace(/a?x[qu]([a-z])qs?/g, (_hit, at: string) => words[at.charCodeAt(0) - 97] ?? '')];
}
const DOES = 'smiles?|works?|cuts?|trims?|holds?|stands?|sits?|pours?|serves?|cooks?|helps?|talks?|checks?|uses?|looks?|waits?|prepares?|shows?|plates?|sweeps?|wash(?:es)?|cleans?|paints?|builds?|writes?|reads?|drives?|walks?|greets?|measures?|mix(?:es)?|slices?|combs?|shaves?|sprays?|fix(?:es)?|repairs?|installs?|lifts?|leans?|laughs?|waves?|poses?|wears?|gives?|gets?|has|have|teach(?:es)?|leads?|explains?|points?|arranges?|ties?|plays?|picks?|rides?|jumps?|carr(?:y|ies)|folds?|speaks?|hands?|signs?|reviews?|kneels?|appears?|seems?|feels?';
const AFTER_A_PERSON = `(?=\\s*(?:$|[,.;:]|(?:in|at|on|of|with|by|beside|behind|near|next|and|or|who|that|is|are|from|under|over|inside|outside|aged?|about|around|likely|probably|possibly|perhaps|apparently|${DOES})\\b|[a-z]+ing\\b))`;
const PERSON = `(?:(?:${PEOPLE}|${JOBS.replace(/\?(?=\||$)/g, '')})\\b(?!\\s+(?:${THINGS})\\b)|(?:${JOBS})\\b${AFTER_A_PERSON})`;   // more than one of a job is always people
/** "A trainer spots a man", "a stylist blow-dries hair": after "a", the word that ends in s is what they do. */
const ONE_AT_WORK = `(?:${JOBS})\\s+(?:[a-z]+-){0,2}[a-z]*[^s\\W]s\\b`;
const ANYONE = new RegExp(`\\b${PERSON}|\\ban?\\s+(?:[\\w-]+,?\\s+){0,3}${ONE_AT_WORK}`, 'i');

// what nobody can see: how old someone is, where they are from, how they are, how they feel
const FEELING = 'happy(?!\\s+(?:hour|birthday|holidays|anniversary|new|thanksgiving|halloween|easter|(?:mother|father|valentine)\\W?s\\W?\\s+day)\\b)|happier|sad|angry|excited|proud|relaxed|calm|nervous|worried|anxious|content|contented|satisfied|cheerful|cheery|joyful|joyous|delighted|pleased|confident|friendly|bored|tired|thoughtful|focused|concentrated|determined|serious|curious|eager|surprised|shocked|amazed|scared|confused|frustrated|stressed|peaceful|serene|upset|lonely|grateful|hopeful|caring|loving|passionate|enthusiastic|dedicated|warm-hearted|pensive|amused|comfortable|carefree';
const NUMBER = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen|\\w+ty(?:-\\w+)?)';
const TENS = '(?:\\d\\d|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\\w+)?|\\w+teen)';
const AGE = `${NUMBER}[- ](?:year|month|week|day)s?[- ]old|${TENS}-something|(?:pre-?school|school|college|kindergarten)[- ]aged?|young|younger|youngest|youngish|old|older|oldest|oldish|eldest|elderly|mature|aged|aging|middle[- ]aged?|senior|retired|tween|teen(?:aged?)?|adolescent|preteen|youthful`;
const RACE = '(?:(?:african|asian|mexican|latin|native|korean|chinese|japanese|arab|cuban)[- ]american|(?:east|south)[- ]asian|asian|caucasian|hispanic|latin[oax]|african|american|european|indian|arab|arabic|middle[- ]eastern|indigenous|biracial|interracial|multiracial|mixed[- ]race|(?:racially|ethnically)\\s+mixed|ethnic|multi-?ethnic|multicultural|diverse|(?:dark|light|fair|pale|brown|black|white|tan|olive)[- ](?:skinned|toned|complexioned)|(?:chinese|japanese|korean|mexican|filipino|vietnamese|thai|italian|irish|french|german|greek|spanish|portuguese|polish|russian|ukrainian|turkish|persian|iranian|israeli|pakistani|brazilian|colombian|cuban|dominican|jamaican|haitian|puerto\\s+rican|nigerian|ethiopian|egyptian|hawaiian|polynesian|pacific\\s+islander|british|english|dutch|swedish|australian|canadian|christian|catholic|jewish|muslim|hindu|sikh|buddhist)(?!\\s+(?:shepherd|bulldog|terrier|setter|spaniel|mastiff|retriever|greyhound|shorthair|pointer|poodle|cattle|water)\\b))';
const HEALTH = 'sick|ill|unwell|injured|disabled|handicapped|overweight|obese|fat|pregnant|healthy|blind|deaf|autistic|frail|(?:visually|hearing|physically|mentally)[- ](?:impaired|challenged)|hard[- ]of[- ]hearing|special[- ]needs';
const GUESS = `(?:${AGE}|${RACE}|${HEALTH}|${FEELING}|plus-?sized?|chubby|skinny|heavy-?set|stout|portly|full-figured|curvy|homeless|drunk|same-sex|gay|lesbian|queer|transgender|interfaith|(?:multi-?|inter)generational|a?xu[a-z]q)`;   // the last: a stand-in, see UNKIND
const VERY = '(?:(?:very|so|quite|rather|really|somewhat|much|(?!(?:family|only|early)\\b)[a-z]+ly)\\s+)?';
const GUESSES = `${VERY}${GUESS}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${VERY}${GUESS})*`;

// 1. in front of a person: "a young, smiling man". Up to two words may stand between, but none that
//    starts a new thing ("a calm lake with people", "looks happy holding her baby")
const BETWEEN = '(?:(?!(?:with|of|and|in|on|at|by|for|from|to|near|beside|behind|under|over|the|an?|or|where|while|next|is|are|his|her|their|its|two|three|four|five|six|some|several|many|each|every|other|another)\\b)[a-z][a-z-]*,?\\s+){0,2}';
const RUN_OF_GUESSES = `(?:${VERY}${GUESS}(?:-looking)?(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+))+`;
const BEFORE_A_PERSON = new RegExp(`(\\ban?\\s+)?(?<![\\w-])${RUN_OF_GUESSES}(?=${BETWEEN}(?:${PERSON}|(?<!\\b(?:wooden|brass|metal|steel|iron|plastic|clock)\\s+)hands\\b(?!\\s+(?:an?|the|out|over|off|back|him|her|them|his|their|one|two|three|some|it)\\b)))|(?:(\\ban?\\s+)|(?<=\\ban?\\s+(?:[a-z-]+,?\\s+){1,2}))${RUN_OF_GUESSES}(?=${BETWEEN}${ONE_AT_WORK})`, 'gi');

// Builder item 1013: words that judge how somebody looks or what they are like. The AI is told to use none, and none should
// reach the person who reads the drafts. Said of somebody, a word goes the way a guess does; said of a dog or a shed, it stays.
/** Said of people or animals. Read once, like MORE_JOBS: each gets a stand-in the rules know as a guess ("xuaq"). */
const ODDLY = '(?:poorly|badly|shabbily|sloppily|cheaply|scantily|suspiciously|oddly|strangely|weirdly)';
const UNKIND = new RegExp(`(?<![\\w-])(?:${[
  'scruffy|unkempt|dishevell?ed|slovenly|haggard|gaunt|unattractive|homely|frumpy|dowdy|scrawny|stocky|lanky|pudgy|tubby|flabby|gangly|crippled|hunchbacked|balding|toothless|pimply|pockmarked|unwashed|sexy|seductive|busty|disgusting|repulsive|grotesque',
  'suspicious|shifty|creepy|sleazy|sinister|menacing|threatening|aggressive|hostile|unfriendly|unpleasant|lazy|stupid|idiotic|ignorant|clueless|incompetent|uneducated|illiterate|arrogant|smug|snobb(?:y|ish)|snooty|bossy|pathetic|pitiful|worthless|deranged|unhinged|psychotic|demented|retarded|perverted|effeminate|mannish|nerdy|geeky|dorky|grumpy|grouchy|surly|cranky|sullen|hung-?over|stoned|intoxicated|tipsy|immigrant|refugee',
  `(?:odd|strange|weird|funny|rough|tough|mean|poor|plain|shady|scary|evil|dumb|sickly|cheap|dirty|shabby|seedy|sketchy|ugly)-looking|${ODDLY}[- ](?:dressed|clad)`,
].join('|')})(?:-looking)?(?![\\w-]|\\s+susans?\\b)`, 'gi');
/** Said of things just as often ("dirty hands", "a shady patio", "an ugly sweater"): these go only right before somebody, or
 *  after "the man looks". */
const ROUGH = '(?:ugly|dirty|filthy|grimy|shabby|ragged|shady|sketchy|seedy|trashy|sloppy|poor|strange|weird|odd|rude|crazy|insane|smelly|greasy|rough|wrinkled|wrinkly|hideous|bony|saggy)', AND_NEXT = '(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)';
const ROUGH_WORD = new RegExp(`(?<![\\w-])${ROUGH}(?![\\w-])`, 'gi');
const SAID_AHEAD = new RegExp(`^${AND_NEXT}(?:(?:${ROUGH}|${VERY}${GUESS})${AND_NEXT})*${PERSON}`, 'i'), SAID_BEHIND = new RegExp(`\\b(?:${PEOPLE}|${JOBS})\\s+(?:(?:who|that)\\s+)?(?:is|are|was|were|looks?|appears?|seems?|looking|appearing|seeming)\\s+(?:to\\s+be\\s+)?${VERY}$`, 'i');
/** "An addict", "two thugs": the word for the person is the judgment, or a guess at where they come from. */
const ONES = 'addict|junkie|crackhead|druggie|drunkard|wino|hobo|vagrant|beggar|panhandler|thug|goon|gangster|gangbanger|hoodlum|hooligan|thie(?:f|ve)|burglar|robber|felon|delinquent|pervert|weirdo|loser|liar|slob|snob|nerd|dork|redneck|hillbill(?:y|ie)|idiot|moron|lunatic|psycho|maniac|midget|prostitute|hooker|whore|slut|bimbo|hag|immigrant|refugee|foreigner';
const A_DEED_TOO = 'creep|jerk|tramp|bum|freak|geek|cripple', A_KIND_TOO = 'criminal|alcoholic|convict|drunk';   // "ivy creeps over a wall"; "a criminal lawyer", "an alcoholic drink"
const UNKIND_ONE = new RegExp(`(\\ban?\\s+)?(?<![\\w-])(?:(?:recovering|reformed|former|known|suspected|convicted|petty|violent|illegal|drug|heroin|meth|crack)\\s+){0,2}(?:(${A_DEED_TOO})|(${A_KIND_TOO})|${ONES})(s)?(?![\\w'’-]|\\s+(?:[a-z]+\\s+)?(?:sign|posters?|costumes?|masks?|movies?|films?|figurines?|dolls?|toys?|bags?|hats?|oils?|markets?)\\b)`, 'gi');
const COUNTED = /(?:^|\b(?:two|three|four|five|six|some|several|many|few|the|these|those|of|other|more)\s+)$/i, RIGHT_AFTER_THE = /\b(?:the|this|that|one|another)\s+$/i;
const ONE_BEFORE = new RegExp(`\\b(?:an?|the|this|that|one|another|his|her|their)\\s+(?:(?!(?:bit|little|lot|half|tad|and|or|is|are|was|were|looks?|gets?|${PEOPLE}|${JOBS})\\b)[a-z-]+,?\\s+){0,2}$`, 'i');
const DOES_SOMETHING = new RegExp(`^(?:${AFTER_A_PERSON}|(?=\\s+(?:sleeps?|lies?|begs?|smokes?|steals?|runs?|climbs?|sit|stand)\\b))`, 'i');
const LIKE_ONE = new RegExp(`(?:\\s+(?:dressed|dressing|acting|behaving)|\\b(looks?|looking|seems?|seeming))\\s+(?:just\\s+)?like\\s+(?:an?\\s+)?(?:[a-z]+\\s+)?(?:${ONES}|${A_DEED_TOO}|${A_KIND_TOO})s?(?![\\w-])`, 'gi');
/** The unkind words that are no plain adjective, put kindly, or as an adjective the rules know what to do with. */
const kindly = (said: string): string => said.replace(LIKE_ONE, (_hit, looks: string | undefined) => (looks ? `${looks} suspicious` : ''))
  .replace(new RegExp(`(\\b(?:is|are|was|were))?\\s+dressed\\s+(?:(?:very|rather|quite)\\s+)?${ODDLY}(?![\\w-])`, 'gi'), (_hit, is: string | undefined) => (is ? `${is} unkempt` : ''))
  .replace(UNKIND_ONE, (hit: string, art: string | undefined, deed: string | undefined, kind: string | undefined, many: string | undefined, at: number, all: string) => {
    const before = all.slice(0, at), after = all.slice(at + hit.length);
    if (/\bas\s+$/i.test(before)) return hit;                                             // a boy dressed as a gangster
    if (many) return deed && !COUNTED.test(before) ? hit : 'people';
    if (!art && !(deed ? RIGHT_AFTER_THE : ONE_BEFORE).test(before)) return hit;          // "vines creep", "hobo bags"
    return DOES_SOMETHING.test(after) || (!kind && /^\s+[a-z]+s\b/i.test(after)) ? `${art ? 'a ' : ''}person` : hit;
  });
/** "with crooked teeth", "in shabby clothes": nobody needs that said of them. A comb may have missing teeth. */
const BAD = '(?:a?xu[a-z]q|ugly|hideous|shabby|ragged|tattered|sloppy|trashy|tacky|cheap|mean|strange|weird|odd)', BADS = `${BAD}(?:${AND_NEXT}${BAD})*`;
const FLAW = `(?:(?:an?|his|her|their|some|several|very|visibly|badly|rather)\\s+){0,2}(?:(?:crooked|missing|rott(?:en|ing)|yellow(?:ed|ing)?|bad|stained|broken|chipped|buck|decay(?:ed|ing)|discolou?red|few|no)\\s+(?:(?:front|top|upper|bottom|lower)\\s+)?(?:teeth|tooth)|(?:thinning|receding|greasy|dirty|matted|unwashed|stringy)\\s+(?:hair(?:line)?|beard)|double\\s+chin|(?:beer|pot|big|large|fat|round)[\\s-]*belly|paunch|unibrow|acne|pimples|bad\\s+skin|(?:big|large|crooked|hooked)\\s+(?:nose|ears)|wrinkles|wrinkled\\s+(?:skin|face)|(?:dark\\s+circles|bags)\\s+under\\s+(?:his|her|their)\\s+eyes|too\\s+much\\s+make-?up|${BADS}\\s+(?:hair|face|skin|eyes|clothes|clothing|scars?))(?![\\w-])`;
const NOT_A_BODYS = '(?<!\\b(?:gear|saw|blade|comb|zipper|cog|sprocket|rake|pumpkin|lantern|mask|costume|model|cast|mou?ld|statue|dog|shark)s?)', HAS_ON = '(?:with|in|wearing|dressed\\s+in)';
const FLAW_AND_MORE = new RegExp(`${NOT_A_BODYS}(\\s+${HAS_ON}\\s+)${FLAW}(?:\\s+and\\s+(?!(?:${DOES}|sit|stand|[a-z]+ing|(?!glasses|braces|tattoos|freckles)[a-z]+s)\\b)|\\s*,\\s*(?:and\\s+)?(?=(?:an?|his|her|their|two)\\b))`, 'gi');
const AND_A_FLAW = new RegExp(`(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${FLAW}`, 'gi'), WITH_A_FLAW = new RegExp(`${NOT_A_BODYS}\\s+${HAS_ON}\\s+${FLAW}`, 'gi');
/** "a scruffy beard", "a cheap suit": what they have on may stay. And how a thing is done: "lies lazily on a couch". */
const THEIR_LOOKS = new RegExp(`(\\ban?\\s+)?(?<![\\w-])${BADS}\\s+(?=(?:beard|mustache|moustache|smile|grin|outfit|coat|jacket|suit|dress|shirt|tie|hat|shoes|haircut|hairstyle|tattoos?)\\b)`, 'gi');
const DONE_BADLY = /\s+(?:lazily|creepily|suspiciously|menacingly|threateningly|aggressively|stupidly|drunkenly|rudely|arrogantly|smugly|sloppily|seductively)(?![\w-])/gi;
const withoutFlaws = (s: string): string => takeOut(s.replace(FLAW_AND_MORE, '$1').replace(AND_A_FLAW, '').replace(WITH_A_FLAW, ''), THEIR_LOOKS).replace(DONE_BADLY, '');
/** Does a caption or a tag judge somebody? Pure. */
export function unkindly(said: string): boolean {
  const s = plain(said), [t] = stoodIn(s), someone = ANYONE.test(t), tag = s.split(' ').length < 3 ? `a ${s}` : s;   // a tag says "addict", with no "an" before it
  return kindly(tag) !== tag || (/xu[a-z]q/.test(t) && (someone || /^a?xu[a-z]q$/.test(t))) || (someone && withoutFlaws(t) !== t);
}
/** Only the living are young or elderly, so that is somebody's age whatever the word for them, but for an animal's or a
 *  plant's: "a young quilter". Young's, with its capital, is a name. */
const ANIMALS = 'dogs?|cats?|pupp(?:y|ies)|kittens?|horses?|pon(?:y|ies)|pets?|animals?|birds?|parrots?|rabbits?|bunn(?:y|ies)|goats?|sheep|lambs?|cows?|bulls?|pigs?|chickens?|hens?|roosters?|ducks?|goose|geese|fish|crabs?|lobsters?|turtles?|frogs?|llamas?|alpacas?|donkeys?|bears?|lions?|tigers?|elephants?|monkeys?|giraffes?|wol(?:f|ves)|fox(?:es)?|deer|eagles?|owls?|bees?|butterfl(?:y|ies)|dragons?|dinosaurs?|unicorns?';
const BREEDS = 'retrievers?|labradors?|shepherds?|terriers?|bulldogs?|spaniels?|poodles?|\\w*doodles?|beagles?|collies?|corgis?|pugs?|husk(?:y|ies)|dachshunds?|chihuahuas?|dalmatians?|rottweilers?|greyhounds?|hounds?|mastiffs?|schnauzers?|yorkies?|tabb(?:y|ies)|colts?|foals?|fill(?:y|ies)|fawns?|cubs?|pups?|chicks?|ducklings?|piglets?|calf|calves|gorillas?|seals?|zebras?|camels?|squirrels?|hamsters?|hawks?|swans?|penguins?';
const PLANTS = 'trees?|saplings?|seedlings?|sprouts?|shoots?|plants?|vines?|vineyards?|palms?|pines?|oaks?|maples?|firs?|birch(?:es)?|willows?|bamboo|cact(?:us|i)|succulents?|orchards?|forests?|hedges?|shrubs?|crops?|corn|wheat|lettuce|greens|leaves|grass|coconuts?|herbs?';
/** What "the elderly" do. A verb of their own reads the same as a thing's name, so "the young dance teacher" isn't one. */
const THEY_DO = `(?:${DOES}|sit|stand|is|are|have|has|(?:exercise|dance|swim|stretch|gather|eat|sing|knit|learn|listen|watch|enjoy|share|rest|relax|chat|march|practi[cs]e|sleep|take|visit|receive|join|make|meet)(?!\\s+(?:(?!(?:with|in|on|at|for|by|to|and|near|beside)\\b)[\\w-]+\\s+)?${PERSON}))`;
const SOMEBODYS_AGE = new RegExp(`(\\b[Aa]n?\\s+)?(?:(?<![\\w-]|\\b(?:[Tt]he|is|are|was|were|be|looks?|looking|appears?|appearing|seems?|seeming)\\s+(?:[a-z]+ly\\s+|very\\s+|quite\\s+)?)(?:young(?:er|est|ish)?|elderly|middle[- ]aged|teenaged?|preteen)|(?<=\\b[Tt]he\\s+)(?:young(?:er|est|ish)?|elderly|middle[- ]aged|teenaged?)(?!\\s+${THEY_DO}\\b)|^(?:Young(?:er|est|ish)?|Elderly|Middle[- ]aged|Teenaged?))(?:-looking)?\\s+(?=[a-z])(?!${BETWEEN}(?:${ANIMALS}|${BREEDS}|${PLANTS})\\b(?!\\s+(?:${JOBS}|owners?)\\b)|adults?\\s+(?:${THINGS})\\b|(?:and|or|at|to|of|in|on|with|enough|than|who|that|as)\\b)`, 'g');
/** "The elderly sit on benches": people do. But the blind on a window is only that, and "the young and old" is no guess. */
const THE_ELDERLY = new RegExp(`\\bthe\\s+(?:(?:elderly|young|aged|disabled|deaf|homeless)(?=\\s+(?:${THEY_DO}|in|at|on|who|and)\\b)(?!\\s+and\\s+(?:the\\s+)?(?:young|old|elderly)\\b)|blind(?=\\s+(?:sit|stand|walk|wait|read|cross|are|have|who)\\b))`, 'gi');
// a colour is a guess only right before a person, or before the word that says which kind of job is theirs. "Black
// women's shoes" are shoes: a plural with an apostrophe names what is sold, not who is there
const KIND_OF_JOB = '(?:(?:hair|nail|lash|makeup|beauty|massage|tattoo|pastry|sous|head|line|security|crossing|personal|fitness|gym|yoga|pilates|dance|ballet|swim|music|piano|art|math|science|preschool|kindergarten|high[- ]school|middle[- ]school|college|university|nursing|medical|dental|vet|veterinary|lab|physical|real[- ]estate|sales|store|shop|retail|office|bank|business|restaurant|construction|factory|farm|warehouse|postal|delivery|truck|bus|taxi|flight|police|fire|army|navy|basketball|baseball|soccer|football|tennis|volleyball|hockey|golf|street|dog|horse|tree|fast[- ]food)\\s+)?';
const SKIN = new RegExp(`(\\ban?\\s+)?(?<!\\b(?:in|wearing|(?:black|white|brown|red|blue|gr[ae]y|green)\\s+(?:and|or))\\s+|[\\w]-)\\b(?:all-)?(?:black|white|brown)\\s+(?!${KIND_OF_JOB}\\w+(?:en|s|le)['’])(?=${KIND_OF_JOB}${PERSON})|(\\ban?\\s+)(?:black|white|brown)\\s+(?=${KIND_OF_JOB}${ONE_AT_WORK})`, 'gi');
const COLOUR = '(?:black|white|brown)', A_GUESS = `(?:${COLOUR}|${VERY}${GUESS})`;
/** "Black and Asian women", "a Black, Hispanic, and white group of friends": all of it goes, or half would be left. */
const MIXED = new RegExp(`(\\ban?\\s+)?(?<!\\b(?:in|wearing)\\s+|[\\w-])(?:${A_GUESS}(?:\\s*,\\s*(?:(?:and|or)\\s+)?|\\s+(?:and|or)\\s+))+${A_GUESS}\\s+(?!\\w+(?:en|s|le)['’])(?=${PERSON})`, 'gi');
const ONE_OF_EACH = new RegExp(`\\ban?\\s+${A_GUESS}\\s+and\\s+an?\\s+${A_GUESS}\\s+(?=${PERSON})([a-z-]+)`, 'gi');   // "a Black and a white man"
/** "A Latina smiles", "a group of Asians": the word for the person is the guess. */
const FROM_THERE = '(?:african|native|mexican|asian|arab|latin|korean|chinese|japanese|indian|cuban)[- ]american';
const BY_RACE = new RegExp(`\\b(an?\\s+)(?:latin[oax]|asian|hispanic|caucasian|${FROM_THERE})\\b(?!\\s+(?:and|or)\\b)${AFTER_A_PERSON}|\\b(?:latin[oax]s|asians|hispanics|caucasians|${FROM_THERE}s|mexicans|arabs|africans)\\b`, 'gi');
// what describes the person and stays, joined to a guess that goes: "a tall, older man", "a smiling and happy woman"
const LOOKS = '(?:(?!(?:\\w*building|ceiling|painting|railing|clothing|dressing|wedding|awning|ring|king|swing|string|bed|shed|sled|seed|red)\\b)[a-z-]+(?:ing|ed)|tall|short|slim|slender|thin|blonde?|bald|barefoot|muscular|petite|burly|stocky)';
const HANGING = new RegExp(`((?:^|\\b(?:an?|the|two|three|four|five|six|several|some|many|few|other|all|these|those|his|her|their|of|with|by|and|from)\\s+)(?:${LOOKS}\\s*,\\s*)*${LOOKS})(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)(?=(?:${RUN_OF_GUESSES}|(?:black|white|brown)\\s+)${BETWEEN}(?:${PERSON}|${ONE_AT_WORK}))`, 'gi');
// 2. the person's own word: "seniors", "a teenager"; but a senior living community and a youth swimming class are places and things
const FOR_AN_AGE = '(?:living|housing|dining|parking|[a-z]+ing\\s+(?:communit(?:y|ies)|centers?|apartments?|rooms?|halls?|complex|homes?|lessons?|class(?:es)?|match(?:es)?|sessions?|teams?|leagues?|camps?|programs?|tournaments?|practice|meets?|schools?|clubs?|nooks?|corners?|areas?|pools?|events?))';
const OF_AN_AGE = new RegExp(`(\\ban?\\s+)?\\b(?:(high[- ]school|college)\\s+)?(senior\\s+citizens?|seniors?|pensioners?|retirees?|teenagers?|teens?|tweens?|adolescents?|youths?|elders?)\\b(?!\\s+${FOR_AN_AGE}\\b)${AFTER_A_PERSON}`, 'gi');
/** "…, possibly a teenager, …", "who appears to be a teenager": it goes whole. */
const AN_AGE_GROUP = '(?:an?\\s+)?(?:(?:senior\\s+citizen|senior|pensioner|retiree|teenager|teen|tween|adolescent|youth|elder)s?|(?:young|older|elderly|middle[- ]aged)\\s+(?:adults?|people|persons?|m[ae]n|wom[ae]n|couples?))', PERHAPS = '(?:both|all|each|possibly|probably|(?:most\\s+)?likely|perhaps|maybe|apparently|seemingly|presumably)';
const SAID_OF_THEM = new RegExp(`\\s*,\\s*(?:and\\s+)?${PERHAPS}\\s+${AN_AGE_GROUP}(?:\\s*,|(?=\\s*(?:$|[.;])))|(?:\\s*,)?\\s+(?:who|that)\\s+(?:(?:is|are|looks?|appears?|seems?)(?:\\s+to\\s+be|\\s+like)?|(?:may|might|could)\\s+be)\\s+(?:${PERHAPS}\\s+)?${AN_AGE_GROUP}(?:\\s*,)?(?![\\w-])`, 'gi');
/** "The bride looks happy hugging her father": "the bride hugging her father". */
const LOOKING_SO = new RegExp(`(?:\\s*,)?\\s+(?:(?:who|that)\\s+)?(?:is|are|was|were|looks?|appears?|seems?|feels?)(?:\\s+to\\s+be)?\\s+${GUESSES}(?:\\s+while)?(?=\\s+[a-z]+ing\\b)`, 'gi');
/** "A man (likely in his 40s) stands", "a woman — perhaps Hispanic — waves": said in passing, it goes whole. */
const IN_PASSING = /\s*\(([^()]*)\)|(?:\s+-\s+|\s*[–—]\s*)([^–—()]{1,80}?)(?:\s+-(?=\s)|\s*[–—]|(?=\s*(?:[.;]|$)))/g, A_GUESS_IN_IT = new RegExp(`(?<![\\w-])(?:${GUESS}|teens|twenties|thirties|forties|fifties|sixties|seventies|eighties|\\d0s|${AN_AGE_GROUP})(?![\\w-])`, 'i');
const A_TEENS = /\ban?\s+(?:teen(?:ager)?|tween|adolescent|pensioner|retiree|senior)(?=['’]s\b)/gi;
// 3. after the person, as a clause of its own
const DECADE = '(?:teens|twenties|thirties|forties|fifties|sixties|seventies|eighties|\\d0s)';
const TONE = '(?:(?:very|dark|light|fair|pale|brown|black|white|tan|tanned|olive|deep|medium|smooth)[\\s,-]+){1,3}(?:skin(?:\\s+tones?)?|complexions?)';
const BY_THEM = `(?<=\\b(?:${PEOPLE}|${JOBS})\\s*,?\\s*)`;   // right after the person
const CLAUSES = [
  `(?:(?:who|that)\\s+(?:is|are|looks?|appears?|seems?|feels?)|looking|appearing|seeming|feeling)(?:\\s+to\\s+be)?\\s+${GUESSES}|(?:both|all)\\s+${GUESSES}|${BY_THEM}(?<=,\\s*)${GUESSES}(?=\\s*,)`,
  `(?:(?:(?:who|that)\\s+(?:is|are|looks?|appears?|seems?)|looking|appearing|likely|probably|possibly|perhaps|apparently|seemingly|maybe)(?:\\s+to\\s+be)?\\s+)*(?:in\\s+(?:his|her|their)\\s+(?:(?:early|mid|late)(?:\\s+(?:to|or)\\s+(?:mid|late))?[\\s-]+)?${DECADE}(?:\\s+(?:to|or|and)\\s+(?:(?:early|mid|late)[\\s-]+)?${DECADE})?|(?:in|past)\\s+(?:middle|old)\\s+age|in\\s+(?:his|her|their)\\s+(?:golden|later|teenage|teen)\\s+years|aged?\\s+(?:(?:about|around|roughly|over|under)\\s+)?${NUMBER}(?:\\s*(?:-|–|to)\\s*${NUMBER})?(?!\\s+(?:year|month|week|day)s?\\b)|${BY_THEM}aged?\\s+${NUMBER}\\s+(?:year|month)s?|${BY_THEM}ages\\s+${NUMBER}(?:\\s*(?:-|–|to|and|or)\\s*${NUMBER})?|(?:(?:about|around|roughly|over|under|nearly|almost|at\\s+least)\\s+)?${NUMBER}\\s+(?:year|month|week)s?\\s+(?:old|of\\s+age))`,
  `(?:who\\s+(?:is|are)\\s+)?of\\s+(?:(?!of\\b)[\\w-]+\\s+){1,3}(?:descent|origin|heritage|ancestry|ethnicity)|of\\s+mixed\\s+race|${BY_THEM}of\\s+colou?r`,
  `with\\s+(?:an?\\s+)?${TONE}|(?:with|wearing)\\s+an?\\s+${GUESSES}\\s+(?:expression|look|face|gaze|mood|demeanou?r|manner|attitude)(?:\\s+on\\s+(?:his|her|their)\\s+faces?)?|(?:deep|lost)\\s+in\\s+(?:thought|concentration)|in\\s+deep\\s+(?:thought|concentration)|with\\s+${RACE}\\s+(?:facial\\s+)?features|with\\s+(?:joy|pride|delight|excitement|happiness|sadness|enthusiasm)(?=\\s*(?:$|[,.;:])|\\s+(?:as|while|and|in|at|on|by|beside|after|before)\\b)|${BY_THEM}in\\s+love`,
].map((core) => new RegExp(`(\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)(?:${core})(\\s*,(?:\\s*and\\b)?|\\s+and\\b)?(?=\\s|[.,;:]|$)`, 'gi'));
/** What sets them side by side goes whole, however many sides it has: "two men, one older, one younger, shake hands",
 *  "people, mostly young adults, sit". Said of two loaves a baker holds, it stays. */
const EACH = '(?:and\\s+)?(?:one|some|most|mostly|mainly|largely|many|a\\s+few|several|both|all|each|another|(?:the\\s+)?others?|the\\s+(?:first|second|rest))\\b';
const SIDES = new RegExp(`(?:\\s*,\\s*${EACH}[^,.;]*)+(,?)`, 'gi');
const A_SIDE = new RegExp(`\\b${EACH}(?:\\s+(?:of\\s+(?:them|whom)|is|are|looks?|appears?|seems?|an?|the|much|[a-z]+ly|${PEOPLE}|${JOBS})\\b)*\\s+${A_GUESS}(?![\\w-])(?=\\s*(?:$|,)|\\s+(?:and|or|than|with|in|at|on)\\b|\\s+${PERSON})|\\bin\\s+(?:his|her|their)\\s+(?:(?:early|mid|late)[\\s-]+)?${DECADE}\\b`, 'i');
const ANYONE_THERE = new RegExp(`\\b${PERSON}`, 'gi'), SEVERAL = /(?:s|men|women|people|children|family|couple|group|team|crowd|staff)$/i, ITS_VERB = new RegExp(`\\b(?:${DOES}|sit|stand|is|are)\\b`, 'i');
const withoutSides = (s: string): string => s.replace(SIDES, (hit: string, comma: string, at: number, all: string) => {
  const before = all.slice(0, at), who = before.match(ANYONE_THERE) || [];
  if (!A_SIDE.test(hit) || /\bnew(?:er)?\b/i.test(hit) || !(who.length > 1 || SEVERAL.test(who[0] || ''))) return hit;
  return comma && ITS_VERB.test(before) ? ',' : '';
});
const KINDS_OF = '(?:(?:all|different|various|many|mixed|varying|diverse|several|ethnic|cultural)\\s+)', OF_WHAT = '(?:ages|races|ethnicities|backgrounds|cultures|nationalities|generations|genders|walks\\s+of\\s+life|skin\\s+(?:tones|colou?rs))';
const OF_ALL_KINDS = new RegExp(`(?<=\\b(?:${PEOPLE}|${JOBS}))\\s*,?\\s+(?:of|from)\\s+${KINDS_OF}+${OF_WHAT}(?:\\s*,?\\s*(?:and\\s+)?${KINDS_OF}*${OF_WHAT})*\\b`, 'gi');
/** "beside an older one", "the other younger": a guess with nobody's word after it. */
const AN_OLDER_ONE = new RegExp(`\\b(?:an?|the)\\s+${VERY}${GUESS}\\s+ones?\\b`, 'i');
const TONE_AND_MORE = new RegExp(`\\bwith\\s+${TONE}(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)(?![a-z]+ing\\b)`, 'gi'), AND_TONE = new RegExp(`(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${TONE}(?=\\s|[.,;:]|$)`, 'gi');
const FEELING_AFTER = new RegExp(`\\b((?:${PEOPLE}|${JOBS}))\\s+${VERY}(?:${FEELING})(?=\\s+(?:with|about|at|after|by|in|on|to|as|while|beside|near)\\b|[.,;]|$)`, 'gi');
const A_SMILE = new RegExp(`(?:(\\ban?\\s+)|(?<=\\b(?:with|his|her|their)\\s+))(?:${VERY}(?:${FEELING})(?:\\s*,\\s*|\\s+and\\s+|\\s+))+(?=(?:smiles?|grins?)\\b)`, 'gi');
// "a man around 40 stands", "a boy of six"; never what is counted after it, as in "people around 40 tables"
const ABOUT = '(?:\\s+(?:about|around|approximately|over|under|nearly|almost|roughly|past|perhaps|maybe|probably|possibly|likely))+', AND_THEN = `(?=\\s*(?:$|[,.;:])|\\s+(?:in|at|on|with|by|beside|and|who|(?!plates?\\b)(?:${DOES})|[a-z]+ing)\\b)`;
const AGED_ABOUT = new RegExp(`(?<=\\b(?:${PEOPLE}|${JOBS}))(?:\\s*,(?:${ABOUT}\\s+${NUMBER}|\\s*\\d{1,3}|\\s*(?:(?:early|mid|late)[\\s-]+)?\\d0s)\\s*,|(?:\\s+of)?${ABOUT}\\s+${TENS}${AND_THEN})|(?<=\\b(?:child|kid|boy|girl))(?:\\s+of(?:${ABOUT})?|${ABOUT})\\s+${NUMBER}(?:\\s+(?:or|to)\\s+${NUMBER})?${AND_THEN}|(?:(\\s*,)?\\s+)(?:who|that)\\s+(?:is|are|looks?|appears?|seems?)(?:\\s+to\\s+be)?(?:${ABOUT})?\\s+${NUMBER}(?:\\s+(?:or|to)\\s+${NUMBER})?(?:\\s*,|${AND_THEN})`, 'gi');
const GLADLY = /\b(?:happily|proudly|sadly|nervously|confidently|cheerfully|contentedly|joyfully|lovingly|angrily|excitedly|enthusiastically|thoughtfully)\s*/gi;
// 4. what the sentence itself says: cut, it would have no verb
const SAYS_A_GUESS = new RegExp(`\\b(?:is|are|was|were|looks?|appears?|seems?|feels?)(?:\\s+to\\s+be)?\\s+${VERY}${GUESS}(?![\\w-])`, 'i');
// 5. and what is left of a guess no rule above could cut: no draft is better than half a guess
const STILL = new RegExp(`\\b(?:elderly|middle\\s+age|ethnicit(?:y|ies)|(?:different|various|many|mixed)\\s+races|diverse|millennials?|mourning|grieving)\\b|\\b(?:${PEOPLE}|${JOBS})\\s*,\\s*${VERY}${GUESS}(?=\\s*(?:$|[,.;])|\\s+(?:and|or)\\b)`, 'i');

const article = (next: string): string => (/^(?:[aeio]|u(?!ni|se|s[aei]|r)|hour|honest|heir)/i.test(next) && !/^(?:one\b|eu)/i.test(next) ? 'an' : 'a');
/** Take the matches out, and put "a" or "an" right for the word that now follows it. */
function takeOut(s: string, re: RegExp): string {
  return s.replace(re, (hit: string, ...m: unknown[]) => { const all = m.at(-1) as string, at = m.at(-2) as number; return m.slice(0, -2).some(Boolean) ? `${article(all.slice(at + hit.length))} ` : ''; });
}
/** Take a clause out with the comma or "and" that joined it: "smiling and looking happy", "a man, likely in
 *  his 30s, sits", "a man looking happy and holding a cup"; but "a man looking happy and a dog" keeps its "and". */
const unjoined = (hit: string, before: string, after: string | undefined, at: number, all: string): string => {
  const goesOn = new RegExp(`^\\s+(?:${DOES}|[a-z]+ing)\\b`, 'i').test(all.slice(at + hit.length)), and = /and/i.test(after || '');
  if (/and/i.test(before)) return after || '';
  if (and) return goesOn ? '' : ' and';
  return before.trim() && !after ? ',' : '';
};
/** The guesses about people cut, or null when one can't be without breaking the sentence. */
function withoutGuesses(said: string): string | null {
  const [raw, back] = stoodIn(kindly(said)), out = guessesCut(raw);
  return out === null ? null : back(out);
}
function guessesCut(raw: string): string | null {
  const alone = ANYONE.test(raw) ? withoutSides(raw.replace(IN_PASSING, (hit: string, a?: string, b?: string) => (A_GUESS_IN_IT.test(a ?? b ?? '') ? ' ' : hit))).replace(SAID_OF_THEM, '').replace(LOOKING_SO, '').replace(OF_ALL_KINDS, '') : raw;
  const paired = alone.replace(HANGING, '$1 ').replace(ONE_OF_EACH, (_hit, who: string) => `${article(who)} ${who} and another ${who}`);
  let s = takeOut(takeOut(takeOut(takeOut(paired, MIXED), BEFORE_A_PERSON), SKIN), SOMEBODYS_AGE);
  if (s !== alone && AN_OLDER_ONE.test(s) && !/\bnew(?:er)?\b/i.test(s)) return null;   // "a new sofa beside an old one" is no person
  s = s.replace(BY_RACE, (_hit, one: string | undefined) => (one ? 'a person' : 'people')).replace(THE_ELDERLY, 'people');
  s = s.replace(A_TEENS, 'a person').replace(OF_AN_AGE, (_hit, art: string | undefined, school: string | undefined, who: string) => (/s$/i.test(who) ? (school ? 'students' : 'people') : `${art ? 'a ' : ''}${school ? 'student' : 'person'}`));
  if (!ANYONE.test(s)) return s.replace(GLADLY, '');
  s = takeOut(s, A_SMILE).replace(AGED_ABOUT, (hit: string) => (/^[^,]*,$/.test(hit) ? ',' : ''));
  s = withoutFlaws(s);
  s = s.replace(TONE_AND_MORE, 'with ').replace(AND_TONE, '');
  for (const re of CLAUSES) s = s.replace(re, unjoined);
  s = s.replace(FEELING_AFTER, '$1').replace(GLADLY, '');
  return SAYS_A_GUESS.test(s) || STILL.test(s) ? null : s === raw ? s : another(s);
}
/** "An older man and a younger man in a suit" would be left as "a man and a man": the second is "another man", which is
 *  true whatever follows, where "two men in a suit" is not. Never "a man and a man-made pond", or "a man's dog". */
const ONE_PERSON = new RegExp(`\\ban?\\s+(?=${PERSON})([a-z][a-z-]*)(?!['’\\w-])`, 'gi');
function another(s: string): string {
  const met = new Set<string>();
  return s.replace(ONE_PERSON, (hit: string, who: string) => { const w = who.toLowerCase(); if (met.has(w)) return `another ${who}`; met.add(w); return hit; });
}
const capital = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Spaces and marks put right; the last dot stays only on "U.S." and "9 a.m.". */
const tidy = (s: string): string => plain(s).replace(/\s+([,.;:])/g, '$1').replace(/[,;:]+(["”])$/, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').replace(/^[\s,.;:–—-]+|(?<!\b[a-z]\.[a-z])[\s,.;:–—-]+$/gi, '');

// ── a health hint: "patient" for any business; at a health practice, anyone being looked after ──
// A draft lost here costs its owner one sentence to type; one kept says in public that somebody is ill.
// So at a practice anyone who isn't dressed for the work is taken for a patient, unless the words say plainly
// that they are posing, at a desk or out of doors; and so is a body with a hand on it. Rooms, tools, staff,
// and what a sign or a picture on the wall shows, are fine.
const WHO = `\\b(?:someone|somebody|individuals?|figures?|(?:groups?|crowds?)(?!\\s+of\\b)|models?(?=\\s+(?:smil|pos|wear))|${ANYBODY})\\b`;
const NOBODY_HERE = `(?!['’-]|\\s+(?:${THINGS}|${JOBS}|health|medicine|practice|clinic|law|owned)\\b)`;   // "children's books", "visitor chairs", "child-size", "a family dentist sign"
const SOMEONE = new RegExp(`${WHO}${NOBODY_HERE}`, 'i');
/** The practice's own people, by their job. Anybody else may be there to be looked after, whatever the word for them is: a
 *  gymnast, a teacher, a retiree, a businessman, "the elderly". Each of those is read as "somebody" before anything is
 *  asked, but not a word lent to a thing: "hunter green walls", "a toy soldier". */
const ON_STAFF = /^(?:dentists?|doctors?|nurses?|surgeons?|pharmacists?|hygienists?|therapists?|chiropractors?|optometrists?|orthodontists?|physicians?|psychologists?|counsell?ors?|a?estheticians?|masseu(?:r|se)s?|paramedics?|emts?|assistants?|receptionists?|secretar(?:y|ies)|technicians?|techs?|trainers?|instructors?|managers?|supervisors?|professionals?|associates?|attendants?|helpers?|caregivers?|representatives?|operators?|handlers?|apprentices?|trainees?|scientists?|researchers?|janitors?|custodians?|maids?|guards?|agents?|sellers?|models?|staff)$/i;
const EVERYBODY_ELSE = new RegExp(`\\b(?:${[
  '(?:construction|factory|farm|office|warehouse|postal|delivery|steel|iron|road|railroad|utility|dock|mine|oil)\\s+workers?|(?:business|corporate|young|busy)\\s+professionals?|(?:real[- ]estate|travel|insurance)\\s+agents?|(?:base|foot|basket|volley|soft)ball\\s+(?:teams?|squads?)|(?:soccer|hockey|rugby|swim|track|cheer|sports?|school|youth)\\s+(?:teams?|squads?)',
  '(?:business|sales|crafts|trades|fire|police|fisher|handy|repair|mail|camera)(?:m[ae]n|wom[ae]n|people|persons?)|step(?:mothers?|fathers?|sons?|daughters?|child(?:ren)?)|school(?:child(?:ren)?|kids?)|kindergart(?:e)?ners?|aunts?|uncles?|cousins?|nieces?|nephews?|relatives?|spouses?|partners?|teammates?|elders?|youths?|pensioners?|retirees?|octogenarians?',
  'blondes?|brunettes?|redheads?|everyone|everybody|anyone|(?:trio|duo)s?(?!\\s+of\\b)|users?|donors?|amputees?|survivors?|boxers?|campers?|the\\s+(?:elderly|disabled|deaf|homeless|injured|wounded|sick)', JOBS,
].join('|')})\\b`, 'gi');
const A_THING = /^\s+(?:green|lights?|jets?|racks?|kni(?:fe|ves)|poles?|tape|stoves?|rails?|walls?|cent(?:er|re)s?|programs?|camps?|care|manuals?|guides?|frames?(?!\s+(?:an?|the|his|her|their|one|two)\b)|(?:sun)?glasses|eyewear|blocks?)\b/i, A_TOY = /\b(?:toy|wooden|plastic|tin|clay|paper|stuffed|cartoon|painted|carved|bronze|stone)\s+$/i;
const somebodyElse = (s: string): string => [MORE_JOBS, EVERYBODY_ELSE].reduce((t, re) => t.replace(re, (word: string, ...m: unknown[]) => {
  const all = m.at(-1) as string, at = m.at(-2) as number, before = all.slice(0, at), after = all.slice(at + word.length);
  const ofTheirs = /^members?$/i.test(word) && (/\b(?:staff|team|crew)\s+$/i.test(before) || /^\s+of\s+(?:[\w-]+\s+){0,3}(?:staff|team|crew)\b/i.test(after));
  return ofTheirs || ON_STAFF.test(word) || A_THING.test(after) || A_TOY.test(before) ? word : 'somebody';
}), s);
/** Grown people dressed for the work are the ones who work there. */
const AT_WORK = new RegExp(`\\b(?:someone|persons?|people|m[ae]n|wom[ae]n|adults?|lady|ladies|guys?)(?:\\s+with\\s+(?:[\\w-]+\\s+){1,3}(?:hair|beard|glasses|smile|ponytail))?\\s+(?:in|wearing)\\s+(?:(?!(?:beside|next|with|near|by|behind|while|as|at|on|to|chair|table|bed|couch|gown|winter|soccer|baseball|football|school)\\b)[\\w-]+\\s+){0,6}(?:scrubs|(?:lab|white)\\s+coats?|uniforms?|gloves|aprons?|lanyards?|name\\s?tags?)\\b`, 'gi');
const PICTURED = new RegExp(`\\b(?:paintings?|posters?|murals?|drawings?|statues?|prints?|framed\\s+(?:photo(?:graph)?s?|pictures?|portraits?))\\s+of\\s+(?:[\\w-]+\\s+){0,4}?${WHO}`, 'gi'), MEANT_FOR = /(?<!\bcar(?:es?|ing)\s)\bfor\s+(?:(?:small|little|young)\s+)?(?:children|kids|toddlers|babies|families|visitors|guests)\b/gi;
// not there to be cared for: posing, dressed for or working at a desk, outside
const PLAINLY_NOT = /\b(?:portraits?|head-?shots?|poses|posing|at\s+the\s+camera|side\s+by\s+side|suits?|blazers?|neckties?|an?\s+(?:[\w-]+\s+)?tie|laptops?|computers?|shak(?:es?|ing)\s+hands|behind\s+(?:an?|the|his|her|their)\s+(?:[\w-]+\s+){0,2}(?:desk|counter)|walk(?:s|ing)?\s+past|outside|outdoors|streets?|sidewalks?|parks?|gardens?|beach(?:es)?|trails?|lawns?|in\s+front\s+of\s+(?:an?|the)\s+(?:[\w-]+\s+){0,3}(?:buildings?|signs?|storefronts?|wall))\b/i;
// someone beside a doctor is taken for a patient, whatever the two are doing
const CARER = /\b(?:doctors?|physicians?|dentists?|nurses?|hygienists?|orthodontists?|surgeons?|chiropractors?|optometrists?|ophthalmologists?|opticians?|podiatrists?|dermatologists?|acupuncturists?|pharmacists?|midwi(?:fe|ves)|therapists?|masseu(?:se|r)s?|osteopaths?|(?:a?e)stheticians?|audiologists?|phlebotomists?|psychologists?|counsell?ors?|clinicians?|technicians?|assistants?|specialists?|practitioners?|(?:lab|white)\s+coats?|scrubs|uniforms?)\b/i;
const CARED_FOR = /\b(?:treat(?:s|ed|ing|ments?)?|undergo\w*|receiv\w+|recover\w*|examin\w+|exams?|check(?:ing|ed)?|check-?ups?|consult\w*|appointments?|procedures?|surg\w+|operat\w+|therap\w+|physio\w*|rehab\w*|massag\w+|adjust\w+|diagnos\w+|symptoms?|pain(?:s|ful)?|sore|ach(?:es?|ing)|ill(?:ness)?|sick\w*|injur\w+|wound\w*|bandag\w+|bruis\w+|swollen|crutch\w*|blood\s+pressure|vaccin\w+|inject\w+|needles?|syringes?|acupuncture|jabs?|shots?(?!\s+of\b)|clean(?:s|ing)|inspect\w*|x-?rays?|scan(?:s|ned|ning)?|ultrasounds?|braces?|aligners?|retainers?|fillings?|implants?|dentures?|casts?|splints?|slings?|wheelchairs?|walkers?|canes?|gowns?|bibs?|(?:ice|heat|cold)\s+packs?|stretchers?|oxygen|masks?|thermometers?|stethoscopes?|inhalers?|hearing\s+(?:aids?|tests?)|(?:eye|blood|allergy)\s+tests?|tested|testing|pills?|medicines?|medications?|prescriptions?|medical|dental|clinics?|hospitals?|pharmac(?:y|ies)|wards?|wait(?:s|ing)?|having|getting|gets|got|being)\b|\b(?:has|have)\s+(?:an?|his|her|their|some)\s+(?:[\w-]+\s+){1,3}(?:\w+ed|done|drawn|taken)\b/i;
const IN_THE_CHAIR = /\b(?:in|on|under)\s+(?:an?|the|his|her|their)\s+(?:[\w-]+\s+){0,2}(?:chair|recliner|table|bed|couch|blanket)\b|\b(?:lying|reclin\w+|lies)\b/i;
const PART = 'mouth|smile|bite|tooth|molars?|gum|lip|jaw(?:line)?|tongue|tonsils|throat|nose|nostrils?|cheeks?|chin|forehead|hairline|temples|eyebrows?|eyelash(?:es)?|lashes|face|head|scalp|eye(?:lid)?s?|ear(?:lobe)?s?|neck|collarbones?|shoulder\\s+blades?|shoulders?|armpits?|chest|belly|abdomen|stomach|waist|torso|rib\\s?cage|ribs|spine|back|pelvis|tailbone|hips?|glutes?|thighs?|hamstrings?|quads?|knees?|legs?|calf|calves|shins?|ankles?|heels?|foot|feet|toe(?:nail)?s?|elbows?|forearms?|biceps?|triceps|arms?|wrists?|knuckles?|muscles?|joints?|tendons?|veins?|body';
const BODY = `(?:[\\w-]+\\s+){0,2}(?:${PART}|teeth|gums|lips|skin|heart|blood|hands?|fingers?|thumbs?|palms?)\\b`;
const THEIR_BODY = new RegExp(`(?:['’]s|\\b(?:his|her|their))\\s+${BODY}|\\b(?:teeth|tooth|gums|tongue|jaw|spine|blood)\\b`, 'i'), SOMEONES_BODY = new RegExp(`${WHO}['’]s?\\s+${BODY}`, 'i');
const A_CLIENT = new RegExp(`\\bclients?\\b${NOBODY_HERE}`, 'i');
// a body without its person: "a gloved hand holds a mirror inside an open mouth", "a nurse wraps a bandage around a
// hand". What follows tells a body from a thing: "tape on a knee", but "a knee brace on a table"
const MADE_OF = 'false|fake|artificial|prosthetic|anatomical|anatomy|model|plaster|plastic|wooden|metal|glass|rubber|foam|paper|toy|giant|cartoon|inflatable|stuffed|neon|painted|carved|ceramic|marble|stone|bronze|robotic|mechanical|jointed|adjustable|folding|swivel|flexible|movable|hinged|long';
const TWO_AT_MOST = `(?:(?!(?:with|of|and|in|on|at|by|for|from|to|near|beside|behind|under|over|the|an?|or|where|while|next|is|are|${MADE_OF})\\b)[a-z][\\w-]*,?\\s+){0,2}`;
const IS_THE_THING = '(?=\\s*(?:$|[,.;:])|\\s+(?:in|at|on|onto|into|with|by|beside|against|across|around|over|under|above|below|beneath|behind|near|next|between|before|after|during|while|and|or|as|to|from|for|through|inside|overhead|is|are|wide|open|rests|hangs?|held|seen|[a-z]+(?:ing|ed|ly))\\b)';
/** Teeth and skin are somebody's, whatever comes next, but for the things sold for them: "a teeth whitening kit". */
const SOLD_FOR_IT = '(?![\\s-]+(?:(?:whitening|cleaning|care|straightening|polishing|repair)[\\s-]+)?(?:kits?|products?|tools?|supplies|strips?|gels?|trays?|pens?|mou?lds?|impressions?|creams?|lotions?|oils?|serums?|masks?|balms?|care|guards?|machines?|lights?|lamps?|systems?|brochures?|displays?|shades?|samples?)\\b)';
const A_BODY = new RegExp(`\\b(?:an?|one|two|both|bare|open|closed|the(?!\\s+back\\b)|pair\\s+of)\\s+${TWO_AT_MOST}(?:${PART})\\b${IS_THE_THING}|(?<!\\b(?:${MADE_OF})\\s+)\\b(?:(?:teeth|gums|lips|skin|lungs|toenails|calves|ribs|temples|eyebrows|eyelashes|molars|knuckles|forearms|hamstrings|muscles|tonsils|heartbeat|pulse|moles?|rash(?:es)?)\\b${SOLD_FOR_IT}|(?:feet|legs|toes|shoulders)\\s+(?:under|beneath|showing|visible|sticking|peeking|poking|covered|draped|wrapped|exposed|resting|stretched|propped|raised)\\b|(?:feet|toes)\\s+(?:in|on)\\b)|\\bblood(?!\\s+(?:pressure\\s+(?:cuffs?|monitors?|machines?|gauges?)|tests?|tubes?|samples?|drive|bank)\\b)`, 'i');
// hands are mostly the staff's own: they are someone else's with a thing put on them, held, or in a bed
const HAND = `(?:hands?|palms?|fingers?|fingertips?|thumbs?)\\b${IS_THE_THING}`;
const A_HAND = new RegExp(`(?<!\\bgloves?\\s+)\\b(?:on|onto|around|over|against|from|(?:back|inside|palm|tip|top)\\s+of)\\s+(?:an?|the|two|both)\\s+(?:[\\w-]+\\s+)?${HAND}|\\b(?:holds?|holding|held|clasps?|clasping|takes?|taking|massag\\w+|bandag\\w+|wrap\\w*)\\s+(?:an?|the|two)\\s+(?:(?!gloved\\b)[\\w-]+\\s+)?${HAND}|\\b(?:an?|two|the)\\s+(?:(?!gloved\\b)[\\w-]+\\s+)?hands?\\b(?=.*\\b(?:iv|bed|blankets?|bracelet|wristband|(?:white|bed)\\s+sheets?)\\b)`, 'i');
/** A chair's back, a clock's face, a nurse's own smile, and a doctor's own neck under a stethoscope; but not the bare
 *  feet showing under a towel, or the head on a headrest. */
const ITS_OWN_PART = new RegExp(`\\bwith\\s+(?:an?|the|his|her|their|two|both)\\s+(?!(?:[\\w-]+\\s+)?bare\\b|(?:[\\w-]+\\s+){0,2}(?:head|face)\\s+(?:on|in|under|against)\\s+(?:an?|the)\\s+(?:[\\w-]+\\s+)?(?:head\\s?rest|rest|cradle|pillow|cushion|table|bed|chair|towel|blanket|sheet)\\b)${TWO_AT_MOST}(?:${PART})\\b(?!\\s+(?:covered|lined|wide|open|resting|lying|being|wrapped|taped|draped|showing|visible|exposed|sticking|peeking|poking|in\\s+an?\\s+(?:sling|cast|brace|boot))\\b)|\\b(?:stethoscopes?|lanyards?|ties?|scar(?:f|ves)|towels?)\\s+(?:[a-z]+\\s+)?(?:around|over)\\s+(?:the|an?|his|her|their)\\s+(?:neck|shoulders?)\\b|\\b(?:arms?|hands?)\\s+(?:crossed|folded)\\s+(?:over|across|on|in\\s+front\\s+of)\\s+(?:the|an?|his|her|their)\\s+chest\\b`, 'gi');
const ON_IT = /\b(?:hands?|thumbs?|fingers?|fingertips?|palms?|gloved|swabs?|touch(?:es|ing)|press(?:es|ing)|push(?:es|ing)|cups|tubs?|basins?|soak\w*|(?:padded|treatment)\s+(?:table|chair|bench)|work(?:s|ing)?\s+on|held|pressed|placed|laid|lined\s+up|applied|wrapped|strapped|taped?|attached|polished|drills?|laser|wand|probe|stones?|cupping|cream|lotion|gel|oil|machine|bed|lights?|lamps?|tools?|tweezers|cotton|gauze|scales?|rollers?|(?:exercise|therapy|medicine|balance|stability|foam|massage)\s+balls?|(?:resistance|stretch|elastic)\s+bands?|pedals?|treadmills?)\b/i;
/** What a model, a poster or a sign shows is nobody's body: "a model of a knee", "a smile logo", "a knee on a chart". Only
 *  that much is left out: the teeth being cleaned beside the poster are still someone's. */
const SHOWN = '(?:models?|posters?|charts?|diagrams?|statues?|sculptures?|skeletons?|mannequins?|drawings?|paintings?|murals?|cartoons?|logos?|symbols?|stickers?|decals?|illustrations?|figurines?|signs?|images?|photos?|pictures?|prints?|x-?rays?|scans?)';
const ANY_PART = `(?:${PART}|teeth|gums|lips|skin|lungs|hands?|fingers?|palms?)`;
/** "of a knee joint", "of the muscles of the leg", "of hands and feet": what the picture is of, to its end. */
const OF_THESE = `\\s+(?:(?!(?:on|in|at|beside|near|behind|under|over|above|below|and)\\b)[\\w-]+,?\\s+){0,4}?${ANY_PART}\\b(?:(?:\\s+(?:and|of)\\s+(?:(?:an?|the|two)\\s+)?(?:[\\w-]+\\s+){0,2}?|\\s+)${ANY_PART}\\b)*`;
const IN_A_PICTURE = new RegExp([
  `(?:shaped\\s+like|(?:casts?|mou?lds?|impressions?|replicas?)\\s+of|${SHOWN}\\s+(?:of|about|showing|shows|with))${OF_THESE}`,
  `(?:(?:an?|the|two)\\s+)?${TWO_AT_MOST}${ANY_PART}(?:[\\s-]shaped)?\\s+${SHOWN}`,
  `(?:(?:an?|the|two)\\s+)?${TWO_AT_MOST}${ANY_PART}\\s+(?:(?:painted|printed|drawn|displayed|shown)\\s+)?on\\s+(?:an?|the)\\s+(?:[\\w-]+\\s+){0,2}${SHOWN}`,
  `(?:mannequin|skeleton|statue|sculpture|model|cartoon|doll)(?:['’]s)?\\s+(?:[\\w-]+\\s+)?${ANY_PART}`,
].map((x) => `\\b${x}\\b`).join('|'), 'gi');
/** What is wrong with a body, or was, says that somebody is being treated: "a cheek with acne scars", "teeth before and
 *  after whitening". Only a model or a chart is nobody's here, for a photo of teeth is of someone's. */
const ON_A_CHART = new RegExp(`\\b(?:shaped\\s+like|(?:models?|posters?|charts?|diagrams?|statues?|sculptures?|skeletons?|mannequins?|drawings?|paintings?|murals?|illustrations?|casts?|mou?lds?|impressions?|replicas?)\\s+(?:of|about|showing|shows|with))${OF_THESE}|\\b(?:models?|mannequins?|dolls?|skeletons?|statues?|stuffed\\s+\\w+)(?:['’]s)?\\s+(?:with\\s+)?(?:an?\\s+)?(?:[\\w-]+\\s+)?${ANY_PART}\\b`, 'gi');
const WRONG_WITH_IT = /\b(?:acne|pimples?|blemish\w*|rash(?:es)?|eczema|psoriasis|rosacea|warts?|hives|blisters?|bunions?|callus(?:es)?|cysts?|lesions?|sores?|moles?|bumps?|bumpy|swollen|swelling|puffy|inflamed|infected|bruis\w*|scar(?:s|red|ring)?|scab\w*|stitches|sutures?|stretch\s+marks?|stain(?:s|ed)(?![\s-]+(?:glass|wood|concrete|oak|pine))|discolou?r\w*|crooked|crowded|misaligned|chipped|cracked|missing|decay\w*|rotten|cavit(?:y|ies)|plaque|tartar|wrinkle[sd]?|(?:fine|fewer|deep|frown)\s+lines|redness|(?:red|dark|brown|yellow|white|purple|age|sun|liver)\s+(?:\w+\s+)?(?:patch(?:es)?|spots?|marks?|circles?|blotch(?:es)?|stains?)|red\s+gums|thinning|balding|receding|flaky|peeling|dry,?\s+(?:\w+\s+)?skin|oily\s+skin|ingrown|cellulite|sunburn\w*|cloudy|(?:large|enlarged|open)\s+pores|(?:purple|blue|spider|varicose|visible)\s+veins?|curved\s+spine)\b/i;
const BEFORE_AND_AFTER = /\bbefore(?:[\s-]+and[\s-]+|\s*[\/&]\s*)after\b|\b(?:before|after)\s+(?:(?:an?|the)\s+)?(?:[\w-]+\s+)?(?:whitening|cleanings?|treatments?|surgery|braces|veneers?|implants?|aligners?|procedures?|fillers?|botox|peels?|therapy|sessions?)\b|\bside[\s-]by[\s-]side\s+(?:[\w-]+\s+)?(?:photos?|pictures?|images?|views?|shots?|close-?ups?)\b|\btwo\s+(?:[\w-]+\s+)?(?:photos?|pictures?|images?|views?|shots?|close-?ups?)\s+of\s+the\s+same\b/i;
/** A chair has a back, arms and feet, and a clock a face, but only a body has these. */
const ONLY_A_BODYS = new RegExp(`(?<!\\b(?:${MADE_OF})\\s+)\\b(?:teeth|tooth|molars?|gums|skin|smile|cheeks?|chin|forehead|scalp|nose|jaw(?:line)?|tongue|stomach|belly|knees?|elbows?|ankles?|wrists?|thighs?|shins?|forearms?|toe(?:nail)?s?)\\b${SOLD_FOR_IT}(?![\\s-]+(?:${THINGS}|braces?|pads?|wraps?|rests?|supports?|sleeves?|clips?|socks?|high|deep)\\b)|\\b(?:hands?|fingers?|thumbs?|(?:finger)?nails?)\\s+with\\b`, 'i');
const YELLOW_TEETH = /\bteeth\b.*\b(?:yellow\w*|gaps?)\b|\byellow\w*\s+teeth\b/i;
/** Someone is there, though nobody is said to be: "a dental exam in progress", "a nurse gives an injection". */
const IN_A_BRACE = new RegExp(`\\b(?:${PEOPLE}|${JOBS})\\s+(?:with|wearing|in)\\s+an?\\s+(?:[\\w-]+\\s+){0,2}(?:brace|cast|sling|splint|bandage|eye\\s?patch|walking\\s+boot)\\b`, 'i');
const SOMEONE_THERE = /\bin\s+progress\b|\bunder\s?way\b|\boccupied\b|\bduring\s+an?\s+(?:[\w-]+\s+){0,2}(?:exam\w*|test|treatment|session|procedure|surgery|check-?up|appointment|visit|cleaning|massage|adjustment|scan)\b|\b(?:giv(?:es?|ing)|administer\w*|perform\w*)\s+(?:an?\s+|the\s+)?(?:[\w-]+\s+){0,2}(?:injections?|shots?|jabs?|vaccin\w+|exam\w*|treatments?|massages?|adjustments?|cleanings?|whitening|fillings?|surger(?:y|ies)|procedures?|check-?ups?|x-?rays?|scans?|ultrasounds?)\b|\boperat(?:es?|ing)\s+on\b|\btak(?:es?|ing)\s+an?\s+temperature\b/i;
/** And so are teeth while an impression is taken of them, a molar being filled, and whoever does the squat. */
const AT_THEM = new RegExp([
  `(?:tak|mak|captur)(?:es?|ing)\\s+(?:(?:an?|the|some|two|several)\\s+)?(?:[\\w-]+\\s+){0,2}(?:impressions?|mou?lds?|casts?|scans?|x-?rays?|photos?|pictures?|images?)\\s+of\\s+(?:[\\w-]+,?\\s+){0,5}?${ANY_PART}`,
  `(?:impressions?|mou?lds?|scans?|x-?rays?|photos?|pictures?|images?)\\s+(?:of\\s+(?:[\\w-]+\\s+){1,4})?(?:being|is|are)\\s+(?:being\\s+)?(?:taken|made|captured)`,
  `(?:perform|plac|fit|cement|bond|fill|prepar|drill)(?:s|es|t(?:s|ing)|ing)?\\s+(?:an?\\s+|the\\s+)?(?:[\\w-]+\\s+){0,2}(?:root\\s+canals?|cavit(?:y|ies)|(?:crowns?|veneers?|fillings?|fillers?)\\b(?!\\s+(?:on|onto|in|into)\\s+(?:an?|the)\\s+(?:[\\w-]+\\s+){0,2}(?:models?|casts?|trays?|box|case|stand|display)\\b))`,
  `(?:light|lamp|laser|drill|mirror|probe|tool|instrument)s?\\s+(?:to|on|at|over|near|against)\\s+an?\\s+(?:[\\w-]+\\s+)?(?:fillings?|crowns?|veneers?)`,
  `(?:scal|scrap|remov|clean|polish)(?:es?|s|ing)\\s+(?:away\\s+)?(?:plaque|tartar)`,
  `(?:massages|massaging(?!\\s+(?:chairs?|tables?|cushions?|pads?|insoles?|devices?|tools?|jets?|guns?)\\b)|kneads|kneading|injects|injecting|numbs|numbing)(?!\\s+(?:the\\s+|an?\\s+)?(?:[\\w-]+\\s+)?(?:dough|clay|putty)\\b)`,
  `(?:lean|bend)(?:s|ing)?\\s+over\\s+(?:an?|the)\\s+(?:[\\w-]+\\s+){0,2}(?:dental|exam|examination|treatment|massage|reclin\\w+|hospital)\\s+(?:chair|table|bed)`,
  `over\\s+(?:an?|the)\\s+reclined\\s+(?:[\\w-]+\\s+)?chair`,
  `(?:dentists?|surgeons?|hygienists?|orthodontists?|doctors?|assistants?)\\s+(?:in\\s+[\\w\\s-]{1,40}?\\s+)?work(?:s|ing)?\\s+(?:under|beneath|below|over)`,
  `(?:hold|us)(?:s|es|ing)?\\s+(?:an?|the)\\s+(?:[\\w-]+\\s+){0,2}suction\\s+(?:tube|tip|hose|wand)`,
  `hands?\\s+(?:clasped|folded|resting)\\s+(?:on|in)\\s+(?:an?|the|his|her|their)\\s+lap`,
  `watch(?:es|ing)\\s+an?\\s+(?:[\\w-]+\\s+)?(?:squat|lunge|plank|stretch|exercise)`,
  `hands?\\s+squeez\\w+\\s+(?:an?|the)\\s+(?:[\\w-]+\\s+){0,3}(?:balls?|putty|grips?)`,
  `(?:wires?|brackets?|(?:rubber|elastic)\\s+bands?)\\s+on\\s+(?:an?\\s+|the\\s+)?(?:[\\w-]+\\s+){0,2}(?:braces?|teeth|tooth)`,
  // whoever it is: "a pitcher gets his shoulder taped", "a nurse gets a flu shot"
  `(?:gets?|getting|has|have|having)\\s+(?:his|her|their)\\s+(?:[\\w-]+\\s+){0,2}(?:${ANY_PART}|hearing|vision|eyesight|pressure|temperature|pulse)\\s+(?:[a-z]+ly\\s+)?(?!(?:crossed|folded|raised)\\b)(?:[a-z]+ed|done|drawn|taken|read)`,
  `(?:gets?|getting|receiv(?:es?|ing)|undergo(?:es|ing)?)\\s+(?:an?\\s+|the\\s+)?(?:[\\w-]+\\s+){0,2}(?:injections?|shots?|jabs?|vaccin\\w+|exams?|tests?|treatments?|massages?|adjustments?|cleanings?|fillings?|surger(?:y|ies)|check-?ups?|x-?rays?|scans?)\\b(?!\\s+(?:${THINGS}|machines?|kits?)\\b)`,
].map((x) => `\\b${x}\\b`).join('|'), 'i');
/** Said of anyone, for any business. */
const OWN_HEALTH = new RegExp(`\\b(?:is|are|was|were|being)\\s+(?:${HEALTH})\\b|\\bpregnan\\w+|\\bbaby\\s+bump\\b|\\bmothers?-to-be\\b|\\bexpect(?:ant|ing)\\s+(?:mothers?|moms?|couples?|parents?|wom[ae]n)\\b|\\bcancer\\s+survivors?\\b|\\bwith\\s+(?:an?\\s+)?(?:[a-z]+\\s+)?(?:down\\s+syndrome|autism|dementia|alzheimer\\w*|cancer|diabetes|disabilit(?:y|ies))\\b(?!\\s+(?:symbol|sign|logo|ramp|awareness))`, 'i');
/** Do these words say or hint that someone is unwell or being looked after? Pure. */
export function hintsAtHealth(s: string, practice: boolean): boolean {
  if ((practice ? /\bpatients?\b/i : /\bpatients\b|\bpatient\b(?!\s+(?:smile|hands?|look|manner|teacher|instructor|dog|cat|horse)\b)/i).test(s)) return true;
  if (OWN_HEALTH.test(s)) return true;
  if (!practice) return false;
  const others = somebodyElse(s).replace(PICTURED, 'a picture').replace(MEANT_FOR, '').replace(AT_WORK, 'staff in scrubs');
  if (A_CLIENT.test(others) || SOMEONES_BODY.test(others)) return true;
  if (SOMEONE.test(others)) return !PLAINLY_NOT.test(others) || [CARER, CARED_FOR, IN_THE_CHAIR, THEIR_BODY].some((re) => re.test(others));
  if ([SOMEONE_THERE, AT_THEM, IN_A_BRACE].some((re) => re.test(others))) return true;
  const real = others.replace(ON_A_CHART, 'a picture'), theirs = real.replace(ITS_OWN_PART, '');
  if ((ONLY_A_BODYS.test(real) || A_BODY.test(theirs)) && [WRONG_WITH_IT, BEFORE_AND_AFTER, YELLOW_TEETH].some((re) => re.test(real))) return true;
  const body = others.replace(IN_A_PICTURE, 'a picture').replace(ITS_OWN_PART, '');
  return A_HAND.test(body) || (A_BODY.test(body) && [ON_IT, CARER, CARED_FOR].some((re) => re.test(body)));
}

// ── names: the business and its town only when the photo itself shows them, and never a person ──
const flat = (v: unknown): string => plain(v).normalize('NFKD').replace(/\p{M}+/gu, '').replace(/&/g, ' and ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const LITTLE = new Set(['the', 'and', 'of', 'llc', 'inc', 'co', 'ltd', 'corp', 'a']);
const partsOf = (name: string): string[] => flat(name).split(' ').filter((w) => w && !LITTLE.has(w));
/** Can every word of this name be read in the photo? */
const canRead = (name: string, seen: unknown): boolean => { const have = new Set(flat(seen).split(' ')), want = partsOf(name); return want.length > 0 && want.every((w) => have.has(w)); };
const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mainWords = (name: string): string[] => plain(name).split(/[\s&/,.–—-]+/).filter((w) => w && !LITTLE.has(w.toLowerCase().replace(/[^a-z]/g, '')));
/** These words as they may stand in a sentence: any marks, "&" or "and" between them. */
const nameSrc = (words: string[]): string => `(?:the\\s+)?${words.map((w) => literal(w).replace(/['’]/g, "['’]?")).join("[\\s&/,.–—-]+(?:(?:and|of|the)\\s+)*")}(?:['’]s?)?(?![\\p{L}\\p{N}])`;
const KIND = "gym|barber\\s?shop|(?:[a-z]+\\s+)?(?:shop|studio|store)|salon|spa|office|clinic|restaurant|caf[eé]|bakery|bar|garage|church|school|boutique|market|deli|diner|pub|tavern|bistro|pizzeria|hotel|motel|brewery|winery|nursery|pharmacy|gallery|lounge";
const A_KIND = new RegExp(`^(?:${KIND})$`, 'i'), A_PLACE = new RegExp(`^(?:${KIND}|house|room|center|kitchen|parlou?r|lodge|inn|grill|ranch|farm|academy|dental|medical|law|legal|veterinary|animal|family)$`, 'i');
/** What a business is often called by, and what a description often opens with: "Dog standing in a tub" names nobody at
 *  Happy Paws Dog Grooming, nor does "Coffee pours into a cup" at Joe's Coffee. */
const ORDINARY = new RegExp(`^(?:${KIND}|${THINGS}|${ANIMALS}|${BREEDS}|boxers?|${PLANTS}|${[
  '\\w+(?:shop|store|house|room|yard)s?|kitchens?|librar(?:y|ies)|museums?|theat(?:er|re)s?|laundromats?|lobb(?:y|ies)|halls?|crews?|mirrors?|cact(?:us|i)|succulents?|sunflowers?|roses|tulips?|orchids?|herbs?',
  'hands?|fingers?|feet|hair|nails?|robots?|dolls?|puppets?|mannequins?|statues?|snowm[ae]n|scarecrows?|skeletons?|santa|flowers?|plants?|palms?|leaves|branches|vines?|grass|lawns?|gardens?',
  'coffee|espresso|tea|wine|beer|whisk(?:e?)y|juice|water|milk|honey|syrup|chocolate|sauce|oil|sand|gravel|concrete|cement|paint|rain|light|sunlight|smoke|steam|bread|pizzas?|burgers?|tacos?|sandwich(?:es)?|cakes?|cupcakes?|pies?|cookies?|do(?:ugh)?nuts?|bagels?|pasta|noodles?|rice|sushi|salads?|soups?|steaks?|cheese|fruit|apples?|lemons?|ice|cream|muffins?|croissants?|pastr(?:y|ies)|brownies?|waffles?|pancakes?|tarts?|eggs?|bacon|fries|wings|ribs|tamales?|burritos?|dumplings?|kebabs?|gelato|yogurt|smoothies?|cocktails?|bourbon|merlot|cider|sake|lattes?|candies',
  'jars?|bottles?|glass(?:es)?|cups?|mugs?|bowls?|pots?|pans?|vases?|baskets?|buckets?|barrels?|box(?:es)?|crates?|bags?|trays?|racks?|shel(?:f|ves)|stands?|stools?|bench(?:es)?|lamps?|lanterns?|lights|candles?|signs|banners?|flags?|doors?|windows?|walls?|fences?|gates?|roofs?|stairs|ladders?|houses?|buildings?|barns?|sheds?|towers?|bridges?|garages?|cranes?|machines?|mixers?|saws?|lasers?|blades?|mowers?|drills?|hammers?|tools?|engines?|tractors?|excavators?|trailers?|wagons?|carts?|bus(?:es)?|bikes?|bicycles?|motorcycles?|scooters?|boats?|ships?|trains?|planes?|drones?|music|guitars?|pianos?|drums?|balloons?|balls?|umbrellas?|auto|phones?',
].join('|')})$`, 'i');
/** What a long name may begin with and still only describe: "Mobile dog grooming van". */
const PLAIN_FIRST = new RegExp(`^(?:[a-z]+(?:ing|ed)|${[
  'karaoke|escape|bounce|thrift|ballet|pawn|consignment|resale|discount|dollar|convenience|general|variety|department|surplus|artisan|gourmet|pressure|power|steam|carpet|day|night|child|play|guest|community|event|conference|storage|recovery|emergency|urgent|animal|veterinary|physical|speech|rooftop|sidewalk|basement|loft|cigar|hookah|vape|tapas|ramen|poke|boba|bubble|oyster|dive|cocktail|sound|film|sign|yarn|fabric|bead|hobby|game|arcade|pool|billiards?|paintball|trampoline|karate|judo|gymnastics|cheer|spin|barre|language|flight|bible|senior|preschool|elementary',
  'mobile|modern|custom|family|new|old|big|little|small|great|best|fresh|classic|local|clean|fine|fast|quick|quality|professional|outdoor|indoor|residential|commercial|electric|organic|natural|home|main|city|town|american|italian|mexican|chinese|thai|indian|japanese|french|greek|red|blue|green|white|black|brown|gray|grey|yellow|pink|gold|golden|silver|bright|warm|cozy|open|two|three',
  'grand|royal|historic|famous|luxury|fancy|pretty|lively|wild|tropical|sleek|cool|dark|light|heavy|high|low|deep|thick|thin|soft|smooth|steep|lush|tidy|single|double|triple|mini|tall|long|round|tiny|large|huge|wide|narrow|empty|busy|quiet|sunny|sunlit|airy|spacious|rustic|vintage|retro|antique|urban|industrial|elegant|stylish|trendy|chic|charming|quaint|simple|plain|traditional|contemporary|colou?rful|rusty|dusty|frosty|smoky|snowy|sandy|rocky|leafy|hot|cold|frozen|crispy|juicy|sweet|spicy|used|public|private|corner|roadside|neighbou?rhood|downtown|country|coastal|waterfront|river|lake|beach|ocean|sea|mountain|valley|forest|hill|harbou?r|island|desert|creek|bay|street',
  'dental|medical|health|wellness|vision|eye|foot|print|copy|photo|mail|travel|nail|hair|music|book|beauty|tattoo|massage|fitness|yoga|pilates|dance|art|pottery|craft|sports?|golf|tennis|ski|surf|skate|swim|martial|pet|dog|auto|car|truck|tire|motorcycle|floral|flower|garden|lawn|landscape|roof|window|door|kitchen|bath|cabinet|furniture|jewelry|watch|shoe|clothing|bridal|wedding|party|gift|comic|hardware|lumber|electrical|grocery|butcher|barbecue|bbq|grill|seafood|vegan|liquor|cigar|candy|dessert|breakfast|brunch|lunch|law|tax|insurance',
  'wood|wooden|iron|steel|metal|stone|brick|oak|pine|cedar|maple|walnut|bamboo|copper|brass|bronze|leather|denim|cotton|silk|wool|velvet|linen|paper|marble|granite|tile|clay|ceramic|log|neon',
].join('|')})$`, 'i');
/** "Tony's": a word that owns the business, by itself a name. "Children's" and "Farmer's" are nobody's. */
const anOwner = (w: string): boolean => { const who = /^([\p{L}-]{2,})['’]s$/u.exec(w)?.[1]; return !!who && !A_JOB_OR_ANYONE.test(who) && !ORDINARY.test(who); };
const describes = (w: string): boolean => ORDINARY.test(w) || A_JOB_OR_ANYONE.test(w) || PLAIN_FIRST.test(w);
/** Written as a name, with its capitals: a shop called Fresh Bread doesn't cost "loaves of fresh bread". The kind of place
 *  it is may lose its own after the rest: "Iron Works gym". `opens`: it starts the sentence, where any first word has a
 *  capital, so only a later one tells: "Barber shop interior" is no name. "Tony's barber shop" is one wherever it stands. */
function asName(hit: string, opens = false): boolean {
  const all = hit.split(/[^\p{L}\p{N}'’]+/u).filter((w) => w && !LITTLE.has(w.toLowerCase()));
  if (/^\p{Lu}/u.test(all[0] || '') && anOwner(all[0])) return true;
  // "Luna cafe with small round tables": nothing in a photo says Luna. "Dental office" and "Copper kettle" only describe,
  // and so does what a shop is named for: "Artisan bread on a board"
  if (opens && !all.slice(1).some((w) => /^[\p{Lu}\p{N}]/u.test(w))) return !describes(all[0]) && all.slice(1).some((w) => A_PLACE.test(w));
  return all.every((w, i) => !/^\p{Ll}/u.test(w) || (i > 0 && A_KIND.test(w)));
}
/** A name is cut only where the sentence reads on without it: "in Burbank Boulevard traffic" doesn't. */
const READS_ON = `(?=\\s*(?:$|[.,;:!?])|\\s+(?:at|in|on|is|are|and|or|with|by|from|to|as|during|after|before|under|over|near|behind|beside|next|where|when|while|that|who|holding|wearing|sitting|standing|looking|showing|featuring|${DOES})\\b)`;
/** Towns whose name is an ordinary word: "Orange juice in a glass" and "Orange street signs" name no town, "Orange city
 *  hall" and "Boulder street at dusk" do. Nor does "Mobile salon in a van", but "Flint barber shop" does. */
const PLAIN_WORD = /^(?:orange|reading|mobile|bath|eagle|golden|sandy|rose|buffalo|walnut|cedar|aspen|olive|palm|pearl|crystal|diamond|marble|granite|slate|flint|coral|boulder|bell|globe|page|surprise|superior|spring|sunrise|ocean|lake|garden|magnolia|laurel|holly)$/i, A_KIND_OF = /^(?:orange|golden|rose|olive|pearl|coral|crystal|mobile|garden|reading|bath|superior|marble|granite)$/i;
const OF_A_TOWN = "city|town|downtown|neighbou?rhood|high\\s+school|police|main\\s+street|storefronts?|skyline|street(?!\\s+(?:signs?|lights?|lamps?|food|vendors?|carts?|art|clothes|shoes)\\b)", ITS_PLACES = `|park(?!\\s+bench)|(?:${KIND})(?=\\s*(?:$|,)|\\s+(?:with|at|in|on|by|beside|near|where|interior|exterior|entrance|full|filled|lined)\\b)`;
/** What a one-word name owns, when it starts the sentence: any first word has a capital there. */
const ITS_OWN = /^\s+(?:store\w*|shop\w*|staff|team|owners?|interior|exterior|front|entrance|sign\w*|logo|counter|salon|studio|office|clinic|kitchen|employees?|products?|menu)\b/i;
const NAMED_AFTER = new RegExp(`\\b(?:(?:${PEOPLE}|${JOBS}|owner|founder|manager)\\s+(?:named|called)|${JOBS}|owner|founder|manager|director|artist|musician|singer|dr|mr|mrs|ms|prof|professor)\\.?\\s+(?=([\\p{L}'’-]+))`, 'giu');
const TITLE = /^(?:dr|mrs?|ms|prof|professor|chef|coach|pastor|officer)\b/i;
const A_TRADE = /^(?:only|wanted|special|appreciation|pepper|bags?|street|avenue|road|lane|college|shops?|salons?|studios?|offices?|clinics?|centers?|school|academy|supply|markets?|christmas|halloween|easter|thanksgiving)$|ing$/i;
const LIKE_A_PERSON = /^\s+(?:\p{Lu}[\p{L}'’-]+\s+)?(?:is\s+)?(?:smil(?:es|ing)|crouch(?:es|ing)|squat(?:s|ting)|look(?:s|ing)\s+(?:at|through|into|down|up)\b|lean(?:s|ing)\s+(?:on|over|against|in)\b|walk(?:s|ing)\s+(?:on|along|past|with|through|a|the)\b|fix(?:es|ing)|teach(?:es|ing)|explain(?:s|ing)|sweep(?:s|ing)|kneel(?:s|ing)|sing(?:s|ing)|danc(?:es|ing)|knead(?:s|ing)|trim(?:s|ming)|pos(?:es|ing)|laugh(?:s|ing)|talk(?:s|ing)|greet(?:s|ing)|wear(?:s|ing)|wav(?:es|ing)|hold(?:s|ing)|shak(?:es|ing)\s+hands|brush(?:es|ing)|cuts|cooks|helps|works|pours|speaks|stand(?:s|ing)|(?:sits|sitting|seated)\s+(?:at|behind|with|in\s+an?\s+(?:[\w-]+\s+)?chair))\b/u;
/** "Maria and her team", "Maria in a blue apron", "Jane with a client", "Smith at a desk". */
const WORN = '(?:suits?|blazers?|ties?|aprons?|t-?shirts?|shirts?|polos?|jackets?|coats?|sweaters?|dress(?:es)?|hats?|caps?|uniforms?|scrubs|vests?|hoodies?|jeans|overalls|gowns?|skirts?|blouses?|glasses|gloves|helmets?)\\b';
const AT_A_DESK = '(?:at|behind)\\s+(?:an?|the|his|her|their)\\s+(?:[\\w-]+\\s+){0,2}(?:desk|counter|stove|register|podium|workbench|easel|sewing\\s+machine)\\b', IN_CLOTHES = `(?:in(?!\\s+(?:[\\w-]+\\s+){0,4}?glasses\\b)|wearing)\\s+(?:[\\w-]+\\s+){0,4}?${WORN}`;
const AS_A_PERSON_IS = new RegExp(`^\\s+(?:and\\s+(?:his|her|their)\\b|${IN_CLOTHES}|(?:with|beside|next\\s+to|and)\\s+(?:an?|the|two|three|several|his|her|their)\\s+(?:[\\w-]+\\s+){0,2}(?:customers?|clients?|guests?|students?|famil(?:y|ies)|couples?|child|children|kids?|colleagues?|coworkers?|team)\\b|${AT_A_DESK})`, 'i');
/** Words for an animal or a thing that are family names too: a name when it does what only people do. "Fox sits behind a
 *  desk", "Crane fixes a sink"; not "Crane lifts a beam". */
const A_FAMILY_TOO = /^(?:fox|wolf|bird|lamb|fish|bull|rice|crane|glass|gates?|walls?|bridges?|house|berry|hammer|barn(?:es)?|banks?|bush|stone|woods?)$/i;
const ONLY_PEOPLE = new RegExp(`^\\s+(?:(?:fix|teach|explain|greet|trim|knead|sweep|talk|speak|writ|read|wear|smil|laugh|measur|install|repair|shav|help)[a-z]*|shak(?:es|ing)\\s+hands|(?:(?:sits|stands|works|sitting|standing|working|seated)\\s+)?${AT_A_DESK})\\b|^(?:(?!\\b(?:${ANYBODY}|${JOBS})\\b).)*?\\b${IN_CLOTHES}`, 'i');
/** "Movers wearing blue shirts" is what they do; "Rogers holding a hammer" is who he is. */
const WHAT_THEY_DO = (w: string, rest: string): boolean => /(?:ers|ors|ists|ians)$/.test(w) && /^\s+[a-z]+ing\b/.test(rest) && !/^(?:rod?gers|sa(?:u)?nders|me?yers|peters|masters|sellers|wal?ters|winters|su?mmers|somers|chambers|powers|flowers|bowers|flanders|childers|landers|vickers|withers|carr?u?thers|ayers|akers|evers|rivers|connors|nabors|majors)$/.test(w);
/** Given names nobody takes for a thing. "Rose", "Ivy" and "Grace" are left out: those need to do what a person does. */
const GIVEN = new Set(('james john robert michael william david richard joseph thomas charles charlie christopher daniel danny matthew matt anthony tony steven steve stephen paul andrew andy joshua josh kenneth kevin brian bryan george timothy tim ronald jason edward eddie jeffrey jeff ryan jacob jake gary nicholas eric erik jonathan larry justin scott brandon benjamin ben samuel sam gregory greg alexander alex patrick raymond dennis jerry tyler aaron adam nathan henry zachary douglas doug peter pete kyle noah ethan jeremy keith roger sean gerald carl harold arthur jesse billy bruce gabriel joe joey logan alan albert elijah wayne randy vincent vinny ralph bobby bob russell bradley philip phillip eugene tom tommy jim jimmy johnny mike dave dan rob ron don jon chris ken kenny fred freddie leo louis louie luke marcus martin marvin neil oscar otto hugo felix simon stan ted theo toby victor walter '
  + 'jose juan luis carlos jorge miguel pedro manuel antonio francisco mario marco ricardo fernando diego rafael alejandro javier sergio hector ivan omar ali ahmed hassan mohammed muhammad raj wei hans lars sven pierre giovanni giuseppe luigi gino carlo paolo dmitri boris igor '
  + 'mary patricia jennifer jenny linda elizabeth barbara susan susie jessica sarah sara karen lisa nancy betty sandra margaret ashley kimberly kim emily donna michelle carol amanda melissa deborah debbie stephanie rebecca becky sharon laura cynthia dorothy amy kathleen kathy cathy angela angie shirley brenda emma anna ana anne ann annie pamela nicole samantha katherine kate katie christine christina helen debra rachel carolyn janet maria catherine diane olivia julie julia joyce ruth lauren kelly joan evelyn judith judy andrea hannah megan cheryl jacqueline jackie martha teresa theresa gloria janice kathryn abigail sophia sofia frances jean alice isabella denise danielle marilyn natalie diana brittany doris kayla alexis lori marie elena carmen rosa lucia lucy gabriela valentina camila mariana adriana veronica claudia monica silvia sylvia yolanda leticia guadalupe esperanza priya fatima aisha leila nadia olga natasha ingrid heidi gina tina nina mia zoe chloe ella ava sadie molly maggie rosie betsy peggy wendy cindy mandy tammy tracy stacy jill jane janie josie ellen eileen erin shannon colleen bridget fiona').split(' '));
/** Written with a capital wherever they stand, so not a sign of a name: "an American flag", "a red Toyota". */
const ALWAYS_CAPITAL = new RegExp(`^(?:${RACE}|swiss|cuban|hawaiian|scottish|welsh|norwegian|danish|belgian|austrian|roman|asian|western|victorian|tudor|georgian|gothic|persian|mediterranean|scandinavian|neapolitan|christmas|halloween|easter|thanksgiving|hanukkah|bible|buddha|christ|jesus|catholic|baptist|santa|toyota|honda|ford|chevy|chevrolet|jeep|tesla|bmw|mercedes|porsche|volkswagen|vw|subaru|nissan|dodge|harley|mustang|corvette|vespa|airstream|texas|california|florida|arizona|nevada|oregon|colorado|alaska|hawaii|chicago|boston|philly|philadelphia|york|jersey|hollywood|brooklyn|monday|tuesday|wednesday|thursday|friday|saturday|sunday|${BREEDS})$`, 'i');
/** "Lopez takes a photo of a dog": a word, what it does, and to what. Not what a thing does: "Ivy covers the wall". */
const DOES_A_THING = /^\s+(?!(?:covers|fills|lines|surrounds|frames|overlooks|lights|shades|marks|meets|faces|reads|says|shows|shines|hangs|has|is|was|borders|crosses|tops|hides|reflects|casts|brightens|dots|climbs|runs|leads|rises|sets|drapes|wraps)\b)[a-z]+(?:[^s\W]s)\s+(?:an?|the|his|her|their|two|three|some|several|photos?|dough|food|hair|paint|wood|flowers|coffee|water)\b/;
const NAME_TAG = /\bname\s?(?:tag|badge|plate)s?\s+(?:that\s+)?(?:says|reads|reading|saying|for)\s+["“]?(?!Hello|Welcome|Staff)\p{Lu}/u;
const ANY_ACT = new RegExp(`^\\s+(?:${DOES}|[a-z]+ing)\\b`);
const A_JOB_OR_ANYONE = new RegExp(`^(?:${PEOPLE}|${JOBS})$`, 'i');
/** Is a person named? After a job or a title; or by a word of the business's name, or one read in the photo,
 *  that does what a person does: nothing else could have told the AI a name. */
function namesAPerson(s: string, about: About, seen: unknown): boolean {
  if (NAME_TAG.test(s)) return true;
  const unsigned = s.replace(A_SIGN, (q) => ' '.repeat(q.length));
  // one word of the business's own name, that can't be read in the photo. With a capital inside the sentence it's the name:
  // "the owner, Tony, tosses dough", "a cup from Luna". Where the sentence starts any word has one, so there it needs to be
  // a given name or do what a person does: "Maria at a wedding", "Lopez adjusts a tripod"
  const own = new Set(canRead(about.name, seen) ? [] : mainWords(about.name).map((w) => flat(w.replace(/['’]s$/i, ''))).filter((w) => w.length > 2 && !describes(w) && !A_PLACE.test(w) && !A_TRADE.test(w) && !canRead(w, seen)));
  if (own.size) for (const m of unsigned.matchAll(/(?<![\p{L}\p{N}'’-])\p{Lu}[\p{L}-]*/gu)) {
    const w = flat(m[0]);
    if (own.has(w) && (GIVEN.has(w) || /^['’]s\b/.test(unsigned.slice(m.index! + m[0].length)) || (m.index ? !ALWAYS_CAPITAL.test(w) : DOES_A_THING.test(unsigned.slice(m[0].length)) || (mainWords(about.name).length === 2 && ITS_OWN.test(unsigned.slice(m[0].length)))))) return true;
  }
  // "a Staff Only door" and "on Baker Street" have a capital where a job would have none
  for (const m of unsigned.matchAll(NAMED_AFTER)) if (/^\p{Lu}\p{Ll}/u.test(m[1]) && !A_TRADE.test(m[1]) && (!m.index || !/^\p{Lu}/u.test(m[0]) || TITLE.test(m[0]))) return true;
  // a word of the business's name by itself: "a headshot of Jane in a blazer"
  for (const w of canRead(about.name, seen) ? [] : mainWords(about.name)) if (/^\p{L}{2,}$/u.test(w) && !A_JOB_OR_ANYONE.test(w) && !A_TRADE.test(w) && new RegExp(`\\b(?:headshot|portrait)\\s+of\\s+${literal(capital(w))}(?![\\p{L}\\p{N}'’-])`, 'u').test(s)) return true;
  const known = new Set([...partsOf(about.name), ...partsOf(String(seen ?? ''))]), whose = new Set([...plain(about.name).matchAll(/([\p{L}-]+)['’]s\b/gu)].map((m) => flat(m[1])));
  for (const m of s.matchAll(/(?<![\p{L}\p{N}'’-])\p{Lu}[\p{L}-]*/gu)) {
    const w = flat(m[0]), rest = s.slice(m.index! + m[0].length);
    if (w.length < 2 || A_JOB_OR_ANYONE.test(w) || !(known.has(w) || whose.has(w))) continue;
    if (!m.index && ORDINARY.test(w)) { if (A_FAMILY_TOO.test(w) && ONLY_PEOPLE.test(rest)) return true; continue; }
    if (((known.has(w) && LIKE_A_PERSON.test(rest)) || (whose.has(w) && ANY_ACT.test(rest)) || AS_A_PERSON_IS.test(rest)) && !WHAT_THEY_DO(w, rest)) return true;
  }
  return false;
}
function withoutNames(s: string, about: About, seen: unknown): { words: string; named: boolean } {
  let out = s;
  const town = plain(about.town);
  if (town && !canRead(town, seen)) {
    const t = `${literal(town).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, plainWord = PLAIN_WORD.test(town);
    // "in Fairview, CA 91502", "Main Street, Fairview", "at Fairview High School"
    out = out.replace(new RegExp(`(?:,?\\s+(?:in|at|near|from|around|outside)\\s+(?:(?:downtown|central|north|south|east|west|old)\\s+|the\\s+(?:city|town)\\s+of\\s+)?|\\s*,\\s*)${t}(?:['’]s)?(?:\\s+\\p{Lu}[\\p{L}.]*)*(?:\\s*,\\s*\\p{Lu}[\\p{L}.]*(?:\\s+\\p{Lu}\\p{L}+)*)?(?:\\s+\\d{5})?${READS_ON}`, 'gu'), '');
    // "a Fairview street", "Fairview storefront": the town before a thing
    out = out.replace(new RegExp(`(^${plainWord ? `(?=${t}\\s+(?:${OF_A_TOWN}${A_KIND_OF.test(town) ? '' : ITS_PLACES})\\b)` : ''}|\\b(?:[Aa]n?|[Tt]he)\\s+)${t}\\s+(?=(?!(?:at|in|on|is|are|and|or|with|by|from|of|to|as|has|have|during|after|before|under|over|near|behind|beside|where|when|while|seen)\\b)\\p{Ll})`, 'gu'),
      (hit, art: string, at: number, all: string) => (/^an?\s/i.test(art) ? `${article(all.slice(at + hit.length))} ` : art));
    if (new RegExp(`(?<![\\p{L}\\p{N}])${plainWord ? `(?:(?<!^)${t}(?!\\s+(?:wings?|sauce))|${t}['’])` : t}`, 'u').test(out)) return { words: out, named: true };
  }
  const biz = mainWords(about.name);
  if (biz.length && !canRead(about.name, seen)) {
    const short = biz.length > 1 ? biz.filter((w) => anOwner(w) && !canRead(w, seen)).map((w) => [w]) : [];   // "at Tony's"
    for (const words of [biz, ...short]) {
      out = out.replace(new RegExp(`,?\\s+(?:at|in|inside|outside|near|from|by)\\s+(${nameSrc(words)})${READS_ON}`, 'giu'), (hit, name: string) => (asName(name) ? '' : hit));
      // "at Iron Works gym": "at a gym"
      out = out.replace(new RegExp(`(\\s(?:at|in|inside|outside|near|from|by)\\s+)(${nameSrc(words)})\\s+(${KIND})${READS_ON}`, 'giu'), (hit, before: string, name: string, kind: string) => (asName(name) ? `${before}${article(kind)} ${kind.toLowerCase()}` : hit));
    }
    // the whole of it, or two words of it side by side that say more than what kind of place it is
    const pairs = biz.length < 3 ? [] : biz.slice(1).map((w, i) => [biz[i], w]).filter((two) => !two.every((w) => ORDINARY.test(w) || A_JOB_OR_ANYONE.test(w)));
    for (const words of [biz, ...pairs, ...short]) for (const m of out.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${nameSrc(words)}`, 'giu'))) {
      const opens = m.index === 0 && !/^the\s/i.test(m[0]), alone = words.length === 1 && opens && !/['’]s?$/.test(m[0]);
      if (!canRead(m[0], seen) && (alone ? !ORDINARY.test(m[0]) && ITS_OWN.test(out.slice(m[0].length)) : asName(m[0], opens))) return { words: out, named: true };
    }
  }
  return { words: out, named: namesAPerson(out, about, seen) };
}

const LOOSE_END = new RegExp(`[\\s,;:–—-]+(?:${[
  "an?|the|and|or|of|in|on|at|by|with|to|for|from|as|while|his|her|their|its|beside|near|under|over|behind|next|that|which|who|whose|where|is|are|one|two|three|another|some|several|both|each|into|onto|through|between|against|around|across|inside|outside|above|below|beneath|along|past|among|atop|without|during|toward|very|such|like|full|in\\s+front|on\\s+top|as\\s+well",
  // what says nothing without the rest: "a sedan parked", "a workshop lined", "tomato plants growing"
  'lined|covered|filled|surrounded|parked|topped|scattered|framed|tied|made|shaped|painted|decorated|wrapped|arranged|stacked|mounted|attached|dressed|seated|placed|loaded|flanked|splattered|sprinkled|served|painted\\s+to\\s+look',
  'growing|standing|sitting|hanging|leading|overlooking|facing|holding|wearing|containing|showing|featuring|displaying|resting|leaning|lying|looking|pointing|reaching|sits?|lies|leans|rests|hangs',
].join('|')})$`, 'i');
/** Where a new part of a sentence starts, so that what stands before it reads on its own. A comma is one only before a
 *  word that starts a part, or after the things of a list: not in "a clean, bright kitchen". Nor is "and" before the
 *  second half of "salt and pepper", or the "in" of "arm in arm". */
const A_START = `(?:an?|the|his|her|their|its|one|two|three|four|five|some|several|other|another|each|both|all|${DOES}|[a-z]+ing)\\b`;
const PLACES = 'with|beside|next\\s+to|near|in(?!\\s+hand\\b)|on|at|inside|outside|along|above|against|behind|beneath|below|under|over|through|across|onto|into|around|between|by(?=\\s+(?:an?|the|two|his|her|their)\\b)|(?:up|down)(?=\\s+(?:an?|the|two|his|her|their)\\b)|past|among|atop|without|during|for|from|toward|filled|covered|lined|surrounded|topped|framed|painted|parked|overlooking|holding|wearing|featuring';
const JOINT = new RegExp(`[,;]\\s+(?=(?:and|or|while|as|who|that|which|where|whose|${PLACES})\\b|${A_START})|(?<=[^su\\s]s),\\s(?=.*,\\s+(?:and|or)\\s)|\\s(?:while|as|who|that|which|where|whose)\\s|\\sand\\s(?=${A_START})|\\s(${PLACES})\\s`, 'gi');
/** Words that need the one after them: "beside a red", "small and tall". After "in" or "of" a colour is enough. */
const COLOURS = 'red|orange|yellow|green|blue|purple|pink|brown|black|white|gr[ae]y|gold|golden|silver|beige|teal|turquoise|navy';
const HALF_SAID = new RegExp(`(?<!\\b(?:in|of|all|painted|dyed)\\s+(?:(?:${COLOURS})\\s+and\\s+)?)\\b(?:${COLOURS}|small|large|big|tall|short|long|wide|narrow|low|thick|thin|deep|tiny|huge|little|giant|round|rectangular|oval|curved|flat|arched|wooden|woven|dark|bright|pale|soft|warm|cool|shiny|modern|old|new|vintage|rustic|fresh|clean|empty|hot|cold|wet|dry|sunny|colou?rful|patterned|striped|checkered|plaid|floral|leafy|grassy|snowy|rocky|sandy|dusty|outdoor|indoor|other|same|various|many|few|different|matching|simple|plain|polished)$|\\b(?:an?|the)\\s+(?:metal|leather|plastic|marble|granite|concrete|steel|ceramic|velvet|denim|cotton|square)$`, 'i');
/** Done to the thing before it, and unfinished without the rest: "small lights stretched", "a ring held". */
const DONE_TO = /(?<=\S)\s+(?:(?!(?:red|bed|shed|sled|seed|weed|reed|feed|speed|breed|steed|\w*(?:shed|bed|seed|weed)|hundred|naked|kindred|infrared)\b)[a-z]+ed|hung|held|lit|strung|laid|built|drawn|woven|worn|sewn|grown|thrown|written|kept|shown|seen|made|hidden|bound|wound|(?<=s\s)(?:set|cut|spread|left|put)|(?<=table\s)set)$/i;
/** "Eggs, bacon" had "and toast" after it: "eggs and bacon". */
const LAST_OF_A_LIST = new RegExp(`,\\s+(?!(?:${PLACES}|while|as|who|that|which|where|[a-z]+ing)\\b)((?:(?!(?:and|or)\\b|(?<!\\b(?:an?|the|two|three|four)\\s)[a-z]+ing\\b)[\\w'’-]+\\s*){1,4})$`, 'i');
const IT_DOES = new RegExp(`\\b(?!(?:plates?|hands?|signs?|ties?|points?|reviews?)\\b)(?:${DOES}|is|are|watch(?:es)?|[a-z]+ing)\\b`, 'i');
/** "…a row of green shutters stands", cut before "among tall oaks": after a plural, that is what the first thing does.
 *  "Two dogs run" may stay, and "two cake stands" are things. And "…and drops them", cut before "into a crate". */
const DOES_IT_THERE = /(?<=[^su\W]s)\s+(?:stands|runs|waits|leads|goes|comes|stretches|winds|curves|opens|extends|faces|rises|climbs|grows|spreads|reaches)$|\s+and\s+[a-z]+s\s+(?:it|them|him|her)$/i;
/** What is left before a cut, without the words that hang on what was cut. `place`: it was cut before "on", "across"… */
function ended(head: string, place: boolean): string {
  let out = head;
  for (let was = ''; was !== out;) {
    was = out; out = out.replace(LOOSE_END, '');
    if (place) out = out.replace(DONE_TO, '');
    out = out.replace(/\s+(?:that|which|who)\s+[a-z]+(?:\s+(?:out|up|down|over|back|away|off|on(?:to)?|into))?$/i, '').replace(DOES_IT_THERE, '');   // "a path that runs", "windows that look out"
    const more = /^(.*\S)\s+(?:while|as|where|who|whose|that|which)\s+([^,;]*)$/i.exec(out);   // "while the customer", with no verb left
    if (more && !IT_DOES.test(more[2])) out = more[1];
    const pair = /^(.*\S)\s+between\s+([^,;]*)$/i.exec(out);   // "between a white fence", and what?
    if (pair && !/\band\b|(?:s|people|m[ae]n|wom[ae]n|children|feet|teeth)$/i.test(pair[2])) out = pair[1];
  }
  return out;
}
/** At most `max` letters: cut where a new part of the sentence starts, and never left hanging on a word that needs the
 *  rest. With no such place, `clean` gives nothing and otherwise it is cut between two words. Pure. */
export function cutAt(s: string, max: number, clean = false): string {
  if (s.length <= max) return s;
  let out = '';
  const joins = [...s.slice(0, max + 24).matchAll(JOINT)].filter((m) => m.index! >= max * 0.4 && m.index! <= max);
  for (const m of joins.reverse()) {
    const head = s.slice(0, m.index), word = /[\w-]+$/.exec(head)?.[0];
    if (word && new RegExp(`^${word}\\b`, 'i').test(s.slice(m.index! + m[0].length))) continue;   // "arm in arm"
    out = ended(head, !!m[1]);
    if (/^,\s/.test(s.slice(out.length)) && !/^(?:in|on|at|under|behind|inside|outside|near|beside|above|with)\b[^,]*,[^,]*$/i.test(out)) out = ended(out.replace(LAST_OF_A_LIST, ' and $1'), false);
    if (out.length >= max * 0.3 && out.length <= max && !HALF_SAID.test(out)) break;
    out = '';
  }
  if (!out && clean) return '';
  if (!out) { const cut = s.slice(0, max + 1), space = cut.lastIndexOf(' '); out = ended(space > 0 ? cut.slice(0, space) : cut.slice(0, max), false); }
  out = tidy(out);
  // a sign's words cut short keep both their marks
  const open = (out.match(/(?<!\d)"/g) || []).length % 2 ? '"' : (out.match(/“/g) || []).length > (out.match(/”/g) || []).length ? '”' : '';
  return out.length + open.length > max ? cutAt(s, max - 1, clean) : out + open;
}

/** The AI's words made to follow the rules, or the plain reason they can't. `seen` is what it could
 *  read in the photo. Pure. */
export function checkDraft(raw: unknown, about: About, seen: unknown = ''): DraftCheck {
  const text = typeof raw === 'string' ? raw.slice(0, 800) : '';   // far more than is kept: the rules read it many times over
  const said = tidy(firstSentence(unquoted(plain(text.replace(/<[^>]*>/g, ' ')).replace(LABEL, ''))).replace(CLOSE_UP, '$1 of').replace(OPENER, ''));
  const signs = said.match(A_SIGN) || [], unsigned = said.replace(A_SIGN, '"\u0001"');
  if (hintsAtHealth(unsigned, about.health)) return { ok: false, reason: 'health' };
  const plainly = withoutGuesses(unsigned);
  if (plainly === null) return { ok: false, reason: 'no_answer' };
  const place = withoutNames(plainly.replace(/"\u0001"/g, () => signs.shift() || ''), about, plain(seen).slice(0, 2000));
  if (place.named) return { ok: false, reason: 'name' };
  const s = capital(cutAt(tidy(place.words), PHOTO_WORDS_MAX, true));
  // asked again of the words as they will stand: "a retiree" is "a person" by now, and "smiling at the camera" may be cut off
  if (hintsAtHealth(s.replace(A_SIGN, '""'), about.health)) return { ok: false, reason: 'health' };
  if (notWords(s) || s.length < 5 || s.split(' ').length < 2) return { ok: false, reason: 'no_answer' };
  return { ok: true, words: s };
}
