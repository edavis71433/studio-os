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
/** `place`: its words are the title of a page here, and it came in from an old website. */
export interface Known { row: PhotoRow; log: LogLine[]; place?: boolean }

/** The editor began filling a first description in from the file's name on Nov 22 2026 (item 317);
 *  until then it asked for the words before it took the photo, so an older one is a person's. */
const GUESSED_SINCE = Date.parse('2026-11-22T22:00:00Z');
const FILE_DETAILS = 'Updated file details';   // routes/assets.ts: until item 776 it named the words whenever any detail was saved

const meta = (r: PhotoRow): Record<string, unknown> => (r.metadata && typeof r.metadata === 'object' ? r.metadata : {});
const named = (l: LogLine, field: string): boolean => Array.isArray(l.detail?.fields) && (l.detail!.fields as unknown[]).includes(field);
const when = (v: unknown): number => Date.parse(String(v || '')) || 0;
const isStock = (r: PhotoRow): boolean => !!meta(r).stock_id || r.collection === 'stock';
const sameAsTitle = (r: PhotoRow): boolean => { const t = plain(meta(r).title); return !!t && t.toLowerCase() === plain(r.alt_text).toLowerCase(); };
/** A person stood by these very words: they wrote them, or checked them and pressed Save. */
const kept = (r: PhotoRow): boolean => { const w = plain(r.alt_text); return !!w && plain(meta(r).alt_ok) === w; };
/** The change log says someone wrote this photo's words. A file's name still standing as both its
 *  title and its words was never written, whatever an old "Updated file details" line says. */
const written = (k: Known): boolean => k.log.some((l) => l.action === 'update' && named(l, 'alt_text') && !(sameAsTitle(k.row) && l.summary === FILE_DETAILS));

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
    return kindOf({ row: { ...from.row, alt_text: row.alt_text }, log: from.log.filter((l) => when(l.created_at) <= when(row.created_at)) }, source, hops - 1);
  }
  // one that came from another site says what its words were there (routes/photo_words.ts withWordsKind)
  const were = KINDS.find((x) => x === m.words_were);
  if (were && needsWords(were)) return were;
  if (isStock(row)) return 'stock';
  if (k.place || m.source === 'content_form' || m.copied_from === 'their questionnaire answers') return 'place';
  if (sameAsTitle(row)) return 'file_name';
  if (!m.edited_from && when(row.created_at) >= GUESSED_SINCE && log.some((l) => l.action === 'create' && l.summary === 'Added a photo' && l.provenance === 'human' && named(l, 'alt_text'))) return 'guess';
  return 'described';
}
/** Does this photo still need someone to say what it shows? (A stand-in needs swapping, not words.) */
export const needsWords = (k: WordsKind): boolean => k !== 'described' && k !== 'stand_in';
/** Why it is on the list, in plain words. */
export function whyWords(k: WordsKind, words: string): string {
  switch (k) {
    case 'empty': return 'It has no description.';
    case 'placeholder': return `It only says “${words}”.`;
    case 'file_name': return 'That is the file’s name.';
    case 'guess': return 'That is a first guess from the file’s name.';
    case 'stock': return 'That is the stock photographer’s caption.';
    case 'place': return 'That says where the photo goes, not what it shows.';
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
const HEALTH_RULE = 'This is a health practice. Describe the place, the equipment and the people at work there. Never say or hint that anyone is a patient or is being cared for: leave such a person out of the description.';
/** The rules for the words, the same for one photo or eight. */
export const wordsRules = (a: Pick<About, 'health'>): string => [
  `One plain sentence, at most ${PHOTO_WORDS_MAX} characters, saying what the photo shows: the main thing first, then one or two details that matter.`,
  'Only what can be seen. No “image of” or “photo of” at the start, no selling words, no emoji, no quotation marks.',
  'Say “person” or “people”, or the job someone can be seen doing, such as “barber” or “cook”.',
  'Never say or guess who a person is, or their age, race, health or feelings.',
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
function firstSentence(s: string): string {
  let out = '';
  for (const part of s.split(/(?<=[.!?])\s+/)) { out = out ? `${out} ${part}` : part; if (!ABBREVIATED.test(part) && out.split(' ').length >= 3) break; }
  return out;
}
/** Quotation marks and stars around the whole of it go; the ones around a word on a sign stay. */
const unquoted = (s: string): string => s.replace(/^[`*_\s]+|[`*_\s]+$/g, '').replace(/^(?:["“”]([^"“”]*)["“”]|['‘]([^'‘’]*)['’])[.\s]*$/, (_all, a, b) => a ?? b);

// people, and the jobs they do: a job counts as a person only when what follows isn't a thing ("barber chair"),
// and neither does a person whose name is lent to one ("visitor chairs", "young adult novels")
const PEOPLE = 'man|woman|men|women|person|people|persons|boys?|girls?|child|children|kids?|baby|babies|infants?|toddlers?|teenagers?|teens?|adolescents?|seniors?|adults?|guys?|lady|ladies|gentleman|gentlemen|males?|females?|couples?|families|family|mothers?|fathers?|moms?|dads?|parents?|sons?|daughters?|brothers?|sisters?|husbands?|wife|wives|grand(?:mothers?|fathers?|parents?|child|children|sons?|daughters?|mas?|pas?)|friends?|groups?|teams?|crowds?|customers?|clients?|guests?|visitors?|shoppers?|diners?|workers?|employees?|owners?|brides?|grooms?|athletes?|runners?|cyclists?|swimmers?|dancers?|players?|musicians?|singers?|artists?|students?|volunteers?|neighbou?rs?';
const THINGS = 'chairs?|seats?|seating|parking|areas?|rooms?|restrooms?|bathrooms?|bedrooms?|entrances?|lounges?|corners?|tables?|desks?|books?|novels?|fiction|toys?|games?|scales?|badges?|signs?|clothes|clothing|shoes?|hats?|shirts?|photos?|portraits?|pictures?|beds?|cribs?|carriers?|strollers?|showers?|menus?|sizes?|sections?|class(?:es)?|swings?|slides?|pools?|meals?|dinners?|food|recipes?|products?|names?|reviews?|dress(?:es)?|gifts?|homes?|cars?|vans?|trucks?|trees?|farms?|jerseys?|blankets?|uniforms?|business(?:es)?';
const JOBS = 'barbers?|hairdressers?|stylists?|chefs?|cooks?|bakers?|waiters?|waitress(?:es)?|servers?|bartenders?|baristas?|dentists?|doctors?|nurses?|hygienists?|therapists?|assistants?|receptionists?|vets?|groomers?|trainers?|coach(?:es)?|instructors?|teachers?|lawyers?|attorneys?|agents?|contractors?|carpenters?|plumbers?|electricians?|roofers?|painters?|landscapers?|gardeners?|mechanics?|technicians?|drivers?|photographers?|builders?|florists?|tailors?|staff';
const DOES = 'smiles?|works?|cuts?|trims?|holds?|stands?|sits?|pours?|serves?|cooks?|helps?|talks?|checks?|uses?|looks?|waits?|prepares?|shows?|plates?|sweeps?|wash(?:es)?|cleans?|paints?|builds?|writes?|reads?|drives?|walks?|greets?|measures?|mix(?:es)?|slices?|combs?|shaves?|sprays?|fix(?:es)?|repairs?|installs?|lifts?|leans?|laughs?|waves?|poses?|wears?|gives?|gets?|has|have|teach(?:es)?|leads?|explains?|points?|arranges?|ties?|appears?|seems?|feels?';
const AFTER_A_PERSON = `(?=\\s*(?:$|[,.;:]|(?:in|at|on|of|with|by|beside|behind|near|next|and|or|who|that|is|are|from|under|over|inside|outside|aged?|about|around|likely|probably|possibly|perhaps|apparently|${DOES})\\b|[a-z]+ing\\b))`;
const PERSON = `(?:(?:${PEOPLE}|${JOBS.replace(/\?(?=\||$)/g, '')})\\b(?!\\s+(?:${THINGS})\\b)|(?:${JOBS})\\b${AFTER_A_PERSON})`;   // more than one of a job is always people
/** "A trainer spots a man": after "a", the word that ends in s is what they do. */
const ONE_AT_WORK = `(?:${JOBS})\\s+[a-z]*[^s\\W]s\\b`;
const ANYONE = new RegExp(`\\b${PERSON}|\\ban?\\s+(?:[\\w-]+,?\\s+){0,3}${ONE_AT_WORK}`, 'i');

// what nobody can see: how old someone is, where they are from, how they are, how they feel
const FEELING = 'happy|happier|sad|angry|excited|proud|relaxed|calm|nervous|worried|anxious|content|contented|satisfied|cheerful|joyful|joyous|delighted|pleased|confident|friendly|bored|tired|thoughtful|focused|concentrated|surprised|stressed|peaceful|serene|upset|lonely|grateful|hopeful|caring|loving|passionate|enthusiastic|dedicated|welcoming|warm-hearted|pensive|amused|comfortable|carefree';
const NUMBER = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen|\\w+ty(?:-\\w+)?)';
const AGE = `${NUMBER}[- ]years?[- ]old|young|younger|old|older|elderly|aged|aging|middle-aged|senior|teen(?:aged?)?|adolescent|preteen|youthful`;
const RACE = '(?:african|asian|mexican|latin|native|korean|chinese|japanese|arab|cuban)[- ]american|(?:east|south)[- ]asian|asian|caucasian|hispanic|latin[oax]|african|european|indian|arab|arabic|middle[- ]eastern|indigenous|biracial|multiracial|mixed[- ]race|ethnic|multi-?ethnic|multicultural|diverse|(?:dark|light|fair|pale|brown|black|white|tan|olive)[- ]skinned|chinese|japanese|korean|mexican|filipino|vietnamese|italian|irish|french|russian|jewish|muslim';
const HEALTH = 'sick|ill|unwell|injured|disabled|handicapped|overweight|obese|fat|pregnant|healthy|blind|deaf|autistic|frail';
const GUESS = `(?:${AGE}|${RACE}|${HEALTH}|${FEELING})`;
const VERY = '(?:(?:very|so|quite|rather|really|somewhat)\\s+)?';
const GUESSES = `${VERY}${GUESS}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${VERY}${GUESS})*`;

// 1. in front of a person: "a young, smiling man". Up to two words may stand between, but none that
//    starts a new thing ("a calm lake with people")
const BETWEEN = '(?:(?!(?:with|of|and|in|on|at|by|for|from|to|near|beside|behind|under|over|the|an?|or|where|while|next|is|are)\\b)[a-z][a-z-]*,?\\s+){0,2}';
const RUN_OF_GUESSES = `(?:${VERY}${GUESS}(?:-looking)?(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+))+`;
const BEFORE_A_PERSON = new RegExp(`(\\ban?\\s+)?(?<![\\w-])${RUN_OF_GUESSES}(?=${BETWEEN}${PERSON})|(?:(\\ban?\\s+)|(?<=\\ban?\\s+(?:[a-z-]+,?\\s+){1,2}))${RUN_OF_GUESSES}(?=${BETWEEN}${ONE_AT_WORK})`, 'gi');
// a colour is a guess only right before a person. "Black women's shoes" are shoes: a plural with an
// apostrophe names what is sold, not who is there
const SKIN = new RegExp(`(\\ban?\\s+)?\\b(?:black|white|brown)\\s+(?!\\w+(?:en|s|le)['’])(?=${PERSON})|(\\ban?\\s+)(?:black|white|brown)\\s+(?=${ONE_AT_WORK})`, 'gi');
// 2. the person's own word: "seniors", "a teenager"
const OF_AN_AGE = new RegExp(`(\\ban?\\s+)?\\b(senior\\s+citizens?|seniors?|pensioners?|retirees?|teenagers?|teens?|adolescents?|youths?)\\b${AFTER_A_PERSON}`, 'gi');
// 3. after the person, as a clause of its own
const DECADE = '(?:teens|twenties|thirties|forties|fifties|sixties|seventies|eighties|\\d0s)';
const TONE = '(?:(?:very|dark|light|fair|pale|brown|black|white|tan|tanned|olive|deep|medium|smooth)[\\s,-]+){1,3}(?:skin(?:\\s+tones?)?|complexions?)';
const CLAUSES = [
  `(?:(?:who|that)\\s+(?:is|are|looks?|appears?|seems?|feels?)|looking|appearing|seeming|feeling)(?:\\s+to\\s+be)?\\s+${GUESSES}|(?:both|all)\\s+${GUESSES}`,
  `(?:(?:(?:who|that)\\s+(?:is|are|looks?|appears?|seems?)|looking|appearing|likely|probably|possibly|perhaps|apparently|seemingly|maybe)(?:\\s+to\\s+be)?\\s+)*(?:in\\s+(?:his|her|their)\\s+(?:(?:early|mid|late)(?:\\s+(?:to|or)\\s+(?:mid|late))?[\\s-]+)?${DECADE}(?:\\s+(?:to|or|and)\\s+${DECADE})?|aged?\\s+(?:(?:about|around|roughly|over|under)\\s+)?${NUMBER}(?:\\s*(?:-|–|to)\\s*${NUMBER})?|(?:(?:about|around|roughly)\\s+)?${NUMBER}\\s+years?\\s+(?:old|of\\s+age))`,
  '(?:who\\s+(?:is|are)\\s+)?of\\s+(?:(?!of\\b)[\\w-]+\\s+){1,3}(?:descent|origin|heritage|ancestry|ethnicity)',
  `with\\s+${TONE}`,
].map((core) => new RegExp(`(\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)(?:${core})(\\s*,(?:\\s*and\\b)?|\\s+and\\b)?(?=\\s|[.,;:]|$)`, 'gi'));
const TONE_AND_MORE = new RegExp(`\\bwith\\s+${TONE}(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)(?![a-z]+ing\\b)`, 'gi'), AND_TONE = new RegExp(`(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${TONE}(?=\\s|[.,;:]|$)`, 'gi');
const FEELING_AFTER = new RegExp(`\\b((?:${PEOPLE}|${JOBS}))\\s+${VERY}(?:${FEELING})(?=\\s+(?:with|about|at|after|by|in|on|to|as|while|beside|near)\\b|[.,;]|$)`, 'gi');
const GLADLY = /\b(?:happily|proudly|sadly|nervously|confidently|cheerfully|contentedly|joyfully|lovingly|angrily|excitedly|enthusiastically|thoughtfully)\s*/gi;
// 4. what the sentence itself says: cut, it would have no verb
const SAYS_A_GUESS = new RegExp(`\\b(?:is|are|was|were|looks?|appears?|seems?|feels?)(?:\\s+to\\s+be)?\\s+${VERY}${GUESS}(?![\\w-])`, 'i');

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
function withoutGuesses(raw: string): string | null {
  let s = takeOut(takeOut(raw, BEFORE_A_PERSON), SKIN);
  s = s.replace(OF_AN_AGE, (_hit, art: string | undefined, who: string) => (/s$/i.test(who) ? 'people' : `${art ? 'a ' : ''}person`));
  if (!ANYONE.test(s)) return s.replace(GLADLY, '');
  s = s.replace(TONE_AND_MORE, 'with ').replace(AND_TONE, '');
  for (const re of CLAUSES) s = s.replace(re, unjoined);
  s = s.replace(FEELING_AFTER, '$1').replace(GLADLY, '');
  return SAYS_A_GUESS.test(s) ? null : s;
}
const capital = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Spaces and marks put right; the last dot stays only on "U.S." and "9 a.m.". */
const tidy = (s: string): string => plain(s).replace(/\s+([,.;:])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').replace(/^[\s,.;:–—-]+|(?<!\b[a-z]\.[a-z])[\s,.;:–—-]+$/gi, '');

// ── a health hint: "patient" for any business; at a health practice, anyone being looked after ──
// A draft lost here costs its owner one sentence to type; one kept says in public that somebody is ill.
// So at a practice a person who isn't dressed for the work is refused beside anything medical, anywhere
// people are cared for, waiting, or having something done to them. Rooms, tools and staff are fine.
const WHO = '\\b(?:someone|somebody|persons?|people|man|woman|men|women|boys?|girls?|child|children|kids?|baby|babies|infants?|toddlers?|teen(?:ager)?s?|adolescents?|seniors?|adults?|lady|ladies|gentlem[ae]n|guys?|couples?(?!\\s+of\\b)|famil(?:y|ies)|mothers?|fathers?|moms?|dads?|parents?|sons?|daughters?|husband|wife|grand(?:mother|father|parent)s?|customers?|clients?|visitors?|guests?)\\b';
const NOBODY_HERE = `(?!['’-]|\\s+(?:${THINGS}|dentist\\w*|doctors?|health|medicine|practice|clinic|law|owned)\\b)`;   // "children's books", "visitor chairs", "child-size", "a family dentist sign"
const SOMEONE = new RegExp(`${WHO}${NOBODY_HERE}`, 'i');
/** People dressed for the work are the ones who work there. */
const AT_WORK = new RegExp(`${SOMEONE.source}\\s+(?:in|wearing)\\s+(?:[\\w-]+\\s+){0,3}(?:scrubs|coats?|uniforms?)\\b`, 'gi');
// someone beside a doctor is taken for a patient, whatever the two are doing
const CARER = /\b(?:doctors?|physicians?|dentists?|nurses?|hygienists?|orthodontists?|surgeons?|chiropractors?|optometrists?|opticians?|pharmacists?|midwi(?:fe|ves)|therapists?|clinicians?|technicians?|assistants?|specialists?|practitioners?|(?:lab|white)\s+coats?|scrubs|uniforms?)\b/i;
const CARED_FOR = /\b(?:treat(?:s|ed|ing|ments?)?|undergo\w*|receiv\w+|recover\w*|examin\w+|exams?|check(?:ing|ed)?|check-?ups?|consult\w*|appointments?|procedures?|surg\w+|operat\w+|therap\w+|physio\w*|rehab\w*|massag\w+|adjust\w+|diagnos\w+|symptoms?|pain(?:s|ful)?|sore|ach(?:es?|ing)|ill(?:ness)?|sick\w*|injur\w+|wound\w*|bandag\w+|bruis\w+|swollen|crutch\w*|vaccin\w+|inject\w+|needles?|syringes?|acupuncture|jabs?|shots?(?!\s+of\b)|clean(?:s|ing)|inspect\w*|x-?rays?|scan(?:s|ned|ning)?|ultrasounds?|braces|aligners?|retainers?|fillings?|implants?|dentures?|casts?|splints?|slings?|wheelchairs?|walkers?|canes?|gowns?|bibs?|(?:ice|heat|cold)\s+packs?|stretchers?|oxygen|masks?|thermometers?|stethoscopes?|inhalers?|hearing\s+(?:aids?|tests?)|(?:eye|blood|allergy)\s+tests?|tested|testing|pills?|medicines?|medications?|prescriptions?|medical|dental|clinics?|hospitals?|pharmac(?:y|ies)|wards?|wait(?:s|ing)?|having|getting|gets|got|being)\b|\b(?:has|have)\s+(?:an?|his|her|their|some)\s+(?:[\w-]+\s+){1,3}(?:\w+ed|done|drawn|taken)\b/i;
const IN_THE_CHAIR = /\b(?:in|on|under)\s+(?:an?|the|his|her|their)\s+(?:[\w-]+\s+){0,2}(?:chair|recliner|table|bed|couch|blanket)\b|\b(?:lying|reclin\w+|lies)\b/i;
const BODY = '(?:[\\w-]+\\s+){0,2}(?:teeth|tooth|mouth|gums?|smile|eyes?|ears?|back|spine|neck|shoulders?|knees?|foot|feet|arms?|legs?|skin|heart|chest|hands?|face|head|stomach|cheeks?|blood)\\b';
const THEIR_BODY = new RegExp(`(?:['’]s|\\b(?:his|her|their))\\s+${BODY}|\\b(?:teeth|tooth|gums|tongue|jaw|spine|blood)\\b`, 'i'), SOMEONES_BODY = new RegExp(`${WHO}['’]s?\\s+${BODY}`, 'i');
const A_CLIENT = new RegExp(`\\bclients?\\b${NOBODY_HERE}`, 'i');
/** Do these words say or hint that someone is unwell or being looked after? Pure. */
export function hintsAtHealth(s: string, practice: boolean): boolean {
  if ((practice ? /\bpatients?\b/i : /\bpatients\b|\bpatient\b(?!\s+(?:smile|hands?|look|manner|teacher|instructor|dog|cat|horse)\b)/i).test(s)) return true;
  if (new RegExp(`\\b(?:is|are|was|were|being)\\s+(?:${HEALTH})\\b|\\bpregnant\\b`, 'i').test(s)) return true;
  if (!practice) return false;
  const others = s.replace(AT_WORK, 'staff in scrubs');
  return A_CLIENT.test(others) || SOMEONES_BODY.test(others) || (SOMEONE.test(others) && [CARER, CARED_FOR, IN_THE_CHAIR, THEIR_BODY].some((re) => re.test(others)));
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
/** Written as a name, with its capitals: a shop called Fresh Bread doesn't cost "loaves of fresh bread". */
const asName = (hit: string): boolean => hit.split(/[^\p{L}\p{N}'’]+/u).every((w) => !w || LITTLE.has(w.toLowerCase()) || !/^\p{Ll}/u.test(w));
/** What a one-word name owns, when it starts the sentence: any first word has a capital there. */
const ITS_OWN = /^\s+(?:store\w*|shop\w*|staff|team|owners?|interior|exterior|front|entrance|sign\w*|logo|counter|salon|studio|office|clinic|kitchen|employees?|products?|menu)\b/i;
const NAMED_AFTER = new RegExp(`\\b(?:${JOBS}|owner|founder|manager|director|artist|musician|singer|named|called|dr|mr|mrs|ms|prof|professor)\\.?\\s+([\\p{L}'’-]+)`, 'giu');
const A_TRADE = /^(?:shops?|salons?|studios?|offices?|clinics?|centers?|school|academy|supply|christmas|halloween|easter|thanksgiving)$|ing$/i;
const LIKE_A_PERSON = /^\s+(?:\p{Lu}[\p{L}'’-]+\s+)?(?:smil(?:es|ing)|trim(?:s|ming)|pos(?:es|ing)|laugh(?:s|ing)|talk(?:s|ing)|greet(?:s|ing)|wear(?:s|ing)|wav(?:es|ing)|cuts|cooks|helps|works)\b/u;
const ANY_ACT = new RegExp(`^\\s+(?:${DOES}|[a-z]+ing)\\b`);
const A_JOB_OR_ANYONE = new RegExp(`^(?:${PEOPLE}|${JOBS})$`, 'i');
/** Is a person named? After a job or a title; or by a word of the business's name, or one read in the photo,
 *  that does what a person does: nothing else could have told the AI a name. */
function namesAPerson(s: string, about: About, seen: unknown): boolean {
  for (const m of s.matchAll(NAMED_AFTER)) if (/^\p{Lu}\p{Ll}/u.test(m[1]) && !A_TRADE.test(m[1])) return true;
  const known = new Set([...partsOf(about.name), ...partsOf(String(seen ?? ''))]), whose = new Set([...plain(about.name).matchAll(/([\p{L}-]+)['’]s\b/gu)].map((m) => flat(m[1])));
  for (const m of s.matchAll(/(?<![\p{L}\p{N}'’-])\p{Lu}[\p{L}-]*/gu)) {
    const w = flat(m[0]), rest = s.slice(m.index! + m[0].length);
    if (w.length > 1 && !A_JOB_OR_ANYONE.test(w) && ((known.has(w) && LIKE_A_PERSON.test(rest)) || (whose.has(w) && ANY_ACT.test(rest)))) return true;
  }
  return false;
}
function withoutNames(s: string, about: About, seen: unknown): { words: string; named: boolean } {
  let out = s;
  const town = plain(about.town);
  if (town && !canRead(town, seen)) {
    const t = `${literal(town).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`;
    // "in Fairview, CA", "Main Street, Fairview"
    out = out.replace(new RegExp(`(?:,?\\s+(?:in|at|near|from|around)\\s+(?:downtown\\s+|central\\s+|the\\s+(?:city|town)\\s+of\\s+)?|\\s*,\\s*)${t}(?:\\s*,\\s*\\p{Lu}[\\p{L}.]*(?:\\s+\\p{Lu}\\p{L}+)?)?`, 'gu'), '');
    // "a Fairview street", "Fairview storefront": the town before a thing
    out = out.replace(new RegExp(`(^|\\b(?:[Aa]n?|[Tt]he)\\s+)${t}\\s+(?=(?!(?:at|in|on|is|are|and|or|with|by|from|of|to|as|has|have|during|after|before|under|over|near|behind|beside|where|when|while|seen)\\b)\\p{Ll})`, 'gu'),
      (hit, art: string, at: number, all: string) => (/^an?\s/i.test(art) ? `${article(all.slice(at + hit.length))} ` : art));
    if (new RegExp(`(?<![\\p{L}\\p{N}])${t}`, 'u').test(out)) return { words: out, named: true };
  }
  const biz = mainWords(about.name);
  if (biz.length && !canRead(about.name, seen)) {
    out = out.replace(new RegExp(`,?\\s+(?:at|in|inside|outside|near|from|by)\\s+(${nameSrc(biz)})`, 'giu'), (hit, name: string) => (asName(name) ? '' : hit));
    // the whole of it, or two words of it side by side
    const some = biz.length < 3 ? [biz] : [biz, ...biz.slice(1).map((w, i) => [biz[i], w])];
    for (const words of some) for (const m of out.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${nameSrc(words)}`, 'giu'))) {
      const first = words.length === 1 && m.index === 0 && !/['’]s?$/.test(m[0]);
      if (asName(m[0]) && (!first || ITS_OWN.test(out.slice(m[0].length)))) return { words: out, named: true };
    }
  }
  return { words: out, named: namesAPerson(out, about, seen) };
}

const LOOSE_END = /[\s,;:–—-]+(?:an?|the|and|or|of|in|on|at|by|with|to|for|from|as|while|his|her|their|its|beside|near|under|over|behind|next|that|which|who|is|are|one|two|three|another|some|into|through|between|against|around|across|inside|outside|above|below|along|very|small|large)$/i;
/** At most `max` letters: cut where a new part of the sentence starts when there is one, else between two
 *  words, and never left hanging on a small word. Pure. */
export function cutAt(s: string, max: number): string {
  if (s.length <= max) return s;
  let out = s.slice(0, max + 1);
  const joins = [...out.matchAll(/,\s|;\s|\s(?:while|as|and|with|beside|next to|near)\s/gi)].map((m) => m.index!).filter((i) => i >= max * 0.56);
  const space = out.lastIndexOf(' ');
  out = joins.length ? out.slice(0, joins[joins.length - 1]) : space > 0 ? out.slice(0, space) : out.slice(0, max);
  for (let was = ''; was !== out;) { was = out; out = out.replace(LOOSE_END, ''); }
  return tidy(out);
}

/** The AI's words made to follow the rules, or the plain reason they can't. `seen` is what it could
 *  read in the photo. Pure. */
export function checkDraft(raw: unknown, about: About, seen: unknown = ''): DraftCheck {
  const said = tidy(firstSentence(unquoted(plain(String(raw ?? '').replace(/<[^>]*>/g, ' ')))).replace(CLOSE_UP, '$1 of').replace(OPENER, ''));
  if (hintsAtHealth(said, about.health)) return { ok: false, reason: 'health' };
  const plainly = withoutGuesses(said);
  if (plainly === null) return { ok: false, reason: 'no_answer' };
  const place = withoutNames(plainly, about, seen);
  if (place.named) return { ok: false, reason: 'name' };
  const s = capital(cutAt(tidy(place.words), PHOTO_WORDS_MAX));
  if (notWords(s) || s.length < 5 || s.split(' ').length < 2) return { ok: false, reason: 'no_answer' };
  return { ok: true, words: s };
}
