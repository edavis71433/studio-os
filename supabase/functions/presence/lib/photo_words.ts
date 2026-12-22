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
export interface Known { row: PhotoRow; log: LogLine[] }

/** The editor began filling a first description in from the file's name on Nov 22 2026 (item 317);
 *  until then it asked for the words before it took the photo, so an older one is a person's. */
const GUESSED_SINCE = Date.parse('2026-11-22T22:00:00Z');
const FILE_DETAILS = 'Updated file details';   // routes/assets.ts: until item 776 it named the words whenever any detail was saved

const meta = (r: PhotoRow): Record<string, unknown> => (r.metadata && typeof r.metadata === 'object' ? r.metadata : {});
const named = (l: LogLine, field: string): boolean => Array.isArray(l.detail?.fields) && (l.detail!.fields as unknown[]).includes(field);
const when = (v: unknown): number => Date.parse(String(v || '')) || 0;
const isStock = (r: PhotoRow): boolean => !!meta(r).stock_id || r.collection === 'stock';
const sameAsTitle = (r: PhotoRow): boolean => { const t = plain(meta(r).title); return !!t && t.toLowerCase() === plain(r.alt_text).toLowerCase(); };
/** A person looked at these very words and kept them (Save, on the screen). */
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
  if (m.source === 'content_form' || m.copied_from === 'their questionnaire answers') return 'place';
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
// The AI is told all of this too; it is checked here because telling isn't knowing. Only the AI's
// words are held to it: what a person types is theirs.
export type DraftCheck = { ok: true; words: string } | { ok: false; reason: 'no_answer' | 'health' | 'name' };

const CLOSE_UP = /^(?:(?:this|the|an?)\s+)?(close-?up)\s+(?:image|photo(?:graph)?|picture|shot|view)\s+of\b/i;   // "A close-up photo of a cake": "Close-up of a cake"
const OPENER = /^(?:in\s+(?:this|the)\s+(?:image|photo|photograph|picture),?\s+|(?:this|the|an?)?\s*(?:(?:beautiful|professional|high-quality|stock|colou?r|clear|bright|blurry|blurred),?\s+){0,2}(?:image|photo(?:graph)?|picture|pic|screenshot|snapshot)\s+(?:of|showing|shows|depicting|depicts|featuring|features|captures)\s+)/i;
const ABBREVIATED = /\b(?:st|dr|mr|mrs|ms|no|ave|rd|blvd|inc|co|jr|sr|est|vs)\.$/i;
function firstSentence(s: string): string {
  let out = '';
  for (const part of s.split(/(?<=[.!?])\s+/)) { out = out ? `${out} ${part}` : part; if (!ABBREVIATED.test(part) && out.split(' ').length >= 3) break; }
  return out;
}

// people, and the jobs they do: a job counts as a person only when what follows isn't a thing ("barber chair")
const PEOPLE = 'man|woman|men|women|person|people|persons|boys?|girls?|child|children|kids?|baby|babies|toddlers?|teenagers?|teens?|adults?|guys?|lady|ladies|gentleman|gentlemen|males?|females?|couples?|families|family|friends?|groups?|teams?|crowds?|customers?|clients?|guests?|visitors?|shoppers?|diners?|workers?|employees?|owners?|brides?|grooms?|athletes?|dancers?|players?|musicians?|artists?|students?|parents?';
const JOBS = 'barbers?|hairdressers?|stylists?|chefs?|cooks?|bakers?|waiters?|waitress(?:es)?|servers?|bartenders?|baristas?|dentists?|doctors?|nurses?|hygienists?|therapists?|assistants?|receptionists?|vets?|groomers?|trainers?|coach(?:es)?|instructors?|teachers?|lawyers?|attorneys?|agents?|contractors?|carpenters?|plumbers?|electricians?|roofers?|painters?|landscapers?|gardeners?|mechanics?|technicians?|drivers?|photographers?|builders?|florists?|tailors?|staff';
const AFTER_A_PERSON = '(?=\\s*(?:$|[,.;:]|(?:in|at|on|with|by|beside|behind|near|next|and|or|who|is|are|from|under|over|inside|outside|smiles?|works?|cuts?|trims?|holds?|stands?|sits?|pours?|serves?|cooks?|helps?|talks?|checks?|uses?|looks?|waits?|prepares?|shows?)\\b|[a-z]+ing\\b))';
const PERSON = `(?:(?:${PEOPLE})\\b|(?:${JOBS})\\b${AFTER_A_PERSON})`;
const ANYONE = new RegExp(`\\b${PERSON}`, 'i');
const FEELING = 'happy|happier|sad|angry|excited|proud|relaxed|calm|nervous|worried|anxious|content|contented|satisfied|cheerful|joyful|joyous|delighted|pleased|confident|friendly|bored|tired|thoughtful|focused|concentrated|surprised|stressed|peaceful|serene|upset|lonely|grateful|hopeful|caring|loving|passionate|enthusiastic|dedicated|welcoming|warm-hearted|pensive|amused|comfortable|carefree';
const NUMBER = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen|\\w+ty(?:-\\w+)?)';
const AGE = `${NUMBER}[- ]years?[- ]old|young|younger|old|older|elderly|aged|aging|middle-aged|senior|teenaged?|adolescent|preteen|youthful`;
const RACE = 'asian|caucasian|hispanic|latin[oax]|african[- ]american|african|european|indian|arab|arabic|middle[- ]eastern|native american|indigenous|biracial|multiracial|mixed[- ]race|ethnic|multi-?ethnic|multicultural|diverse|(?:dark|light|fair|pale|brown|black|white|tan|olive)[- ]skinned|chinese|japanese|korean|mexican|filipino|vietnamese|italian|irish|french|russian|jewish|muslim';
const HEALTH = 'sick|ill|unwell|injured|disabled|handicapped|overweight|obese|fat|pregnant|healthy|blind|deaf|autistic|frail';
const GUESS = `(?:${AGE}|${RACE}|${HEALTH}|${FEELING})`;
// up to two words may stand between ("a young smiling man"), but none that starts a new thing ("a calm lake with people")
const BETWEEN = '(?:(?!(?:with|of|and|in|on|at|by|for|from|to|near|beside|behind|under|over|the|an?|or|where|while|next|is|are)\\b)[a-z][a-z-]*,?\\s+){0,2}';
const BEFORE_A_PERSON = new RegExp(`(\\ban?\\s+)?(?<![\\w-])(?:${GUESS}(?:-looking)?(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+))+(?=${BETWEEN}${PERSON})`, 'gi');
// "black women's shoes" are shoes: a plural with an apostrophe names what is sold, not who is there
const SKIN = /(\ban?\s+)?\b(?:black|white|brown)\s+(?=(?:(?:men|women|people|boys|girls|children|kids|guys|ladies|gentlemen)\b(?!['’])|(?:man|woman|person|boy|girl|child|kid|guy|lady|gentleman|males?|females?|couples?)\b))/gi;
const SEEMING = new RegExp(`,?\\s+(?:(?:who\\s+)?(?:looking|looks?|appearing|appears?|feeling|feels?|seeming|seems?)|(?:who|that)\\s+(?:is|are)|both|all)\\s+(?:very\\s+|so\\s+|quite\\s+)?${GUESS}(?:\\s*(?:,|and)\\s+${GUESS})*(?=\\s|[,.;]|$)`, 'gi');
const IN_THEIR_YEARS = /,?\s+(?:aged|age)\s+(?:about\s+)?(?:\d{1,3}|[a-z]+)\b|,?\s+in\s+(?:his|her|their)\s+(?:(?:early|mid|late)[\s-]+)?(?:teens|twenties|thirties|forties|fifties|sixties|seventies|eighties|\d0s)\b/gi;
const GLADLY = /\b(?:happily|proudly|sadly|nervously|confidently|cheerfully|contentedly|joyfully|lovingly|angrily|excitedly|enthusiastically|thoughtfully)\s*/gi;

const article = (next: string): string => (/^(?:[aeio]|u(?!ni|se|s[aei]|r)|hour|honest|heir)/i.test(next) && !/^(?:one\b|eu)/i.test(next) ? 'an' : 'a');
/** Take the matches out, and put "a" or "an" right for the word that now follows it. */
function takeOut(s: string, re: RegExp): string {
  return s.replace(re, (hit: string, art: string | undefined, at: number, all: string) => (typeof art === 'string' && art ? `${article(all.slice(at + hit.length))} ` : ''));
}
const capital = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const tidy = (s: string): string => plain(s).replace(/\s+([,.;:])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '');

// ── a health hint: "patient" for any business; at a health practice, anyone being looked after ──
const SOMEONE = /\b(?:someone|somebody|persons?|people|man|woman|men|women|boys?|girls?|child|children|kids?|baby|toddlers?|teen(?:ager)?s?|adults?|lady|gentleman|guys?|couples?|famil(?:y|ies)|mother|father|parents?|customers?|visitors?|guests?)\b/i;
/** People dressed for the work are the ones who work there. */
const AT_WORK = new RegExp(`${SOMEONE.source}\\s+(?:in|wearing)\\s+(?:[\\w-]+\\s+){0,3}(?:scrubs|coats?|uniforms?)\\b`, 'gi');
// someone beside a doctor is taken for a patient, whatever the two are doing
const CARER = /\b(?:doctors?|physicians?|dentists?|nurses?|hygienists?|orthodontists?|surgeons?|chiropractors?|optometrists?|opticians?|therapists?|clinicians?|technicians?|assistants?|specialists?|practitioners?|(?:lab|white)\s+coats?|scrubs|uniforms?)\b/i;
const CARED_FOR = /\b(?:treat(?:s|ed|ing|ments?)?|undergo\w*|receiv\w+|recover\w*|examin\w+|exams?|check(?:ing|ed)?|check-?ups?|consult\w*|appointments?|procedures?|surger\w+|therapy|massag\w+|adjust\w+|diagnos\w+|symptoms?|pain\w*|ill(?:ness)?|sick\w*|injur\w+|wounds?|bandag\w+|crutch\w*|vaccin\w+|injections?|clean(?:s|ing)|inspect\w*)\b/i;
const IN_THE_CHAIR = /\b(?:in|on|under)\s+(?:an?|the|his|her|their)\s+(?:[\w-]+\s+){0,2}(?:chair|recliner|table|bed|couch|gown|bib|wheelchair|stretcher|blanket|waiting room)\b|\b(?:lying|reclin\w+|lies)\b/i;
const THEIR_BODY = /(?:’s|'s|\b(?:his|her|their))\s+(?:[\w-]+\s+){0,2}(?:teeth|tooth|mouth|gums?|smile|eyes?|ears?|back|spine|neck|shoulders?|knees?|foot|feet|arms?|legs?|skin|heart|chest|hands?|face|head|stomach|blood)\b/i;
/** Do these words say or hint that someone is unwell or being looked after? Pure. */
export function hintsAtHealth(s: string, practice: boolean): boolean {
  if (/\bpatients?\b/i.test(s) || new RegExp(`\\b(?:is|are|was|were|being)\\s+(?:${HEALTH})\\b|\\bpregnant\\b`, 'i').test(s)) return true;
  if (!practice) return false;
  const others = s.replace(AT_WORK, 'staff in scrubs');
  return /\bclients?\b/i.test(others) || (SOMEONE.test(others) && [CARER, CARED_FOR, IN_THE_CHAIR, THEIR_BODY].some((re) => re.test(others)));
}

// ── the business and its town: only when the photo itself shows the name ──
const flat = (v: unknown): string => plain(v).normalize('NFKD').replace(/\p{M}+/gu, '').replace(/&/g, ' and ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const LITTLE = new Set(['the', 'and', 'of', 'llc', 'inc', 'co', 'ltd', 'corp', 'a']);
const partsOf = (name: string): string[] => flat(name).split(' ').filter((w) => w && !LITTLE.has(w));
/** Can every word of this name be read in the photo? */
const canRead = (name: string, seen: unknown): boolean => { const have = new Set(flat(seen).split(' ')), want = partsOf(name); return want.length > 0 && want.every((w) => have.has(w)); };
const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The name as it may be written in a sentence: any marks, "&" or "and" between its words. A name of
 *  one word is matched with its capital, so a shop called Bloom doesn't cost "flowers in bloom". */
function nameRe(name: string): { src: string; flags: string } | null {
  const words = plain(name).split(/[\s&/,.–—-]+/).filter((w) => w && !LITTLE.has(w.toLowerCase().replace(/[^a-z]/g, '')));
  if (!words.length) return null;
  const src = `(?:the\\s+)?${words.map((w) => literal(w).replace(/['’]/g, "['’]?")).join("[\\s&/,.–—-]+(?:(?:and|of|the)\\s+)*")}(?:['’]s?)?`;
  return { src, flags: words.length === 1 ? 'gu' : 'giu' };
}
function withoutNames(s: string, about: About, seen: unknown): { words: string; named: boolean } {
  let out = s;
  const town = plain(about.town);
  if (town && !canRead(town, seen)) {
    const t = literal(town).replace(/\s+/g, '\\s+');
    out = out.replace(new RegExp(`,?\\s+(?:in|at|near|from|around)\\s+(?:downtown\\s+|central\\s+|the\\s+(?:city|town)\\s+of\\s+)?${t}(?![\\p{L}\\p{N}])(?:\\s*,\\s*\\p{Lu}[\\p{L}.]*(?:\\s+\\p{Lu}\\p{L}+)?)?`, 'gu'), '');
    out = takeOut(out, new RegExp(`(\\ban?\\s+)?(?<=\\s)${t}\\s+(?=\\p{Ll})`, 'gu'));
  }
  const biz = nameRe(about.name);
  if (biz && !canRead(about.name, seen)) {
    out = out.replace(new RegExp(`,?\\s+(?:at|in|inside|outside|near|from|by)\\s+${biz.src}(?![\\p{L}\\p{N}])`, biz.flags), '');
    if (new RegExp(`(?<![\\p{L}\\p{N}])${biz.src}(?![\\p{L}\\p{N}])`, biz.flags).test(biz.flags.includes('i') ? out : out.replace(/^\S+/, ''))) return { words: out, named: true };
  }
  return { words: out, named: false };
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
  let s = plain(String(raw ?? '').replace(/<[^>]*>/g, ' ')).replace(/^["'“”‘’`*\s]+|["'“”‘’`*\s]+$/g, '');
  s = tidy(firstSentence(s).replace(CLOSE_UP, '$1 of').replace(OPENER, ''));
  if (hintsAtHealth(s, about.health)) return { ok: false, reason: 'health' };
  for (const re of [BEFORE_A_PERSON, SKIN]) s = takeOut(s, re);
  if (ANYONE.test(s)) s = s.replace(SEEMING, '').replace(IN_THEIR_YEARS, '');
  s = s.replace(GLADLY, '');
  const place = withoutNames(s, about, seen);
  if (place.named) return { ok: false, reason: 'name' };
  s = capital(cutAt(tidy(place.words), PHOTO_WORDS_MAX));
  if (notWords(s) || s.length < 5 || s.split(' ').length < 2) return { ok: false, reason: 'no_answer' };
  return { ok: true, words: s };
}
