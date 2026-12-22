// ── A description for every photo on the site (builder item 776) ─────────────
//   GET  /assets/words  the photos on the site: which still need a description, why, and where they show
//   POST /assets/words  { ids, again? }  a draft for up to 8 of them, written by the AI. Saves nothing
//   POST /media/words   { items: [{ id, words, was, by, again?, sent?, had? }] }  the one Save
// The Save sits under /media so that an open editor is told the draft moved (lib/optimistic_lock.ts);
// the drafts sit under /assets, so a slow answer never holds up the editor's own saves.
// The rules (whose words a photo has, what a draft may say) are in lib/photo_words.ts.
import { json } from '../../_shared/http.ts';
import { mustRows, readAll, svc } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { isImageMime, signThumb } from '../lib/media.ts';
import { vocabFor } from '../lib/industry_vocab.ts';
import { fewAtATime } from '../lib/few_at_a_time.ts';
import { afterResponseOrNow } from '../lib/after_response.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { checkAiCeiling, ceilingDenial, recordUsage } from '../commerce/metering.ts';
import { anthropicPhotosModel, type NoAnswer, type PhotosAnswer } from '../writer/vision.ts';
import { aboutSite, smallCopy } from '../lib/photo_look.ts';
import { bytesToB64 } from '../lib/media_suggest.ts';
import {
  checkDraft, COPY_HOPS, inDoubt, kindOf, lineWords, madeFrom, needsWords, notWords, photoPlaces, photoWordsSystem, photoWordsTask,
  PHOTO_WORDS_SCHEMA, plain, postPhotos, readWords, reworded, showsOwnWords, titlesIn, whyWords,
  type LogLine, type PhotoRow, type PostRow, type SiteWords, type Titles, type WordsKind,
} from '../lib/photo_words.ts';
import type { LibraryItem } from '../lib/dam.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

type Cors = Record<string, string>;
type Site = Pick<SiteRow, 'id' | 'client_id'>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const DRAFT_MAX = 8;     // photos in one question to the AI: past 20 it reads them worse
export const SAVE_MAX = 25;     // descriptions in one Save; the page sends more in turns
const WORDS_MAX = 500;          // as long as Files' own details allow (routes/assets.ts)
const SENT_MAX = 5;             // Saves nobody answered, and words a post still has, told back with the next one
const DRAFTS_AN_HOUR = 60;      // questions a site may ask: 480 photos
const THUMBS_MAX = 300;         // small pictures signed for one list
const TYPE_IT = 'You can type each description yourself.';

const body = async (req: Request): Promise<Record<string, unknown>> => { try { const b = await req.json(); return b && typeof b === 'object' ? b as Record<string, unknown> : {}; } catch { return {}; } };

// ── the photos on the site ───────────────────────────────────────────────────
interface MediaRow extends PhotoRow { storage_path: string; mime?: string | null; client_private?: boolean | null; updated_at: string }
interface Shown { row: MediaRow; kind: WordsKind; uses: string[] }
const MEDIA_COLS = 'id,storage_path,alt_text,mime,collection,metadata,client_private,created_at,updated_at';

/** Ids are uuids of 37 letters, so a hundred at a time keeps a read's address a safe length. */
async function byHundreds<T>(ids: string[], read: (list: string) => Promise<T[]>): Promise<T[]> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  return (await Promise.all(parts.map((p) => read(p.join(','))))).flat();
}

/** These photos, and whose words each one has. `titles`: those of the site's pages, sections and posts. */
async function whoseWords(siteId: string, ids: string[], titles: Titles): Promise<Map<string, { row: MediaRow; kind: WordsKind }>> {
  const found = await byHundreds<MediaRow>(ids.filter((id) => UUID.test(id)), (list) => svc(`presence_media?site_id=eq.${siteId}&deleted_at=is.null&id=in.(${list})&select=${MEDIA_COLS}`).then((r) => mustRows(r, 'the photos')));
  const rows = new Map(found.filter((r) => isImageMime(r.mime || '') && r.client_private !== true).map((r) => [r.id, r]));
  // an edited copy, or a new version, began with the words of the photo it came from, which may be a copy
  // too, and may be in the Trash: each is read, so whose words those were can be said
  const asked = new Map<string, PhotoRow>([...rows].filter(([, r]) => inDoubt(r)));
  for (let hop = 0, last = [...asked.values()]; hop < COPY_HOPS && last.length; hop++) {
    const next = [...new Set(last.map(madeFrom).filter((id): id is string => !!id && !asked.has(id)))];
    last = await byHundreds<PhotoRow>(next, (list) => svc(`presence_media?site_id=eq.${siteId}&id=in.(${list})&select=id,alt_text,collection,metadata,created_at`).then((r) => mustRows(r, 'the photos')));
    for (const r of last) asked.set(r.id, r);
  }
  const log = new Map<string, LogLine[]>();
  for (const l of await byHundreds<LogLine>([...asked.keys()], (list) => readAll<LogLine>(`presence_change_events?site_id=eq.${siteId}&entity_type=eq.media&action=in.(create,update)&entity_id=in.(${list})&select=entity_id,action,summary,provenance,detail,created_at`, { order: 'created_at.asc', what: 'the change log' }).then((g) => g.rows))) {
    const id = String(l.entity_id); log.set(id, [...(log.get(id) || []), l]);
  }
  const known = (id: string) => { const row = asked.get(id); return row ? { row, log: log.get(id) || [] } : null; };
  return new Map([...rows].map(([id, row]) => [id, { row, kind: kindOf({ row, log: log.get(id) || [], titles }, known) }]));
}

/** Every photo whose own words a visitor meets on the draft site, in page order, with whose words they
 *  are. `only` reads just those photos, and one inside a post is then on the site whatever that post says
 *  for it: those may be the photo's old words, which wouldn't change with it. Any read that fails is
 *  thrown: a count with a hole in it is worse than none. */
async function photosOnSite(siteId: string, only?: ReadonlySet<string>): Promise<{ photos: Map<string, Shown>; words: SiteWords }> {
  const [set, library, offerings, posts] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=cover_media_id,blocks,pages,page_seo,industry_key,post_authors&limit=1`).then((r) => mustRows<Record<string, unknown>>(r, 'the site’s pages')),
    readAll<LibraryItem>(`presence_content_library?site_id=eq.${siteId}&select=id,name,payload`, { order: 'created_at.asc', what: 'the saved sections' }),
    readAll(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&media_id=not.is.null&select=id,media_id,name,is_visible`, { order: 'sort_order.asc', what: 'the services' }),
    readAll<PostRow>(`presence_posts?site_id=eq.${siteId}&deleted_at=is.null&or=(hero_media_id.not.is.null,body_md.like."*media:*")&select=id,title,status,hero_media_id,body_md,updated_at`, { order: 'created_at.desc', what: 'the updates' }),
  ]);
  const settings = set[0] || null;
  const words: SiteWords = { settings, library: library.rows, offerings: offerings.rows, posts: posts.rows, offeringLabel: vocabFor(settings?.industry_key as string | undefined).offeringLabel };
  const { uses, inPosts } = photoPlaces(words);
  const ids = [...new Set([...uses.keys(), ...inPosts.keys()])].filter((id) => UUID.test(id) && (!only || only.has(id)));
  const photos = new Map<string, Shown>();
  if (!ids.length) return { photos, words };
  const whose = await whoseWords(siteId, ids, titlesIn([settings?.blocks, settings?.pages, settings?.page_seo, library.rows, posts.rows]));
  for (const id of ids) {
    const it = whose.get(id); if (!it) continue;
    const row = it.row, at = [...(uses.get(id) || []), ...(inPosts.get(id) || []).filter((p) => only || showsOwnWords(p.alt, row.alt_text)).map((p) => p.label)];
    if (!at.length) continue;   // only inside a post, under words of its own
    photos.set(id, { ...it, uses: [...new Set(at)] });
  }
  return { photos, words };
}

/** The photos on the site that need a description, for Files' line about them, or null when that
 *  couldn't be worked out, for whatever reason: the rest of the page doesn't wait on it. */
export async function photosNeedingWords(siteId: string): Promise<Set<string> | null> {
  try { return new Set([...(await photosOnSite(siteId)).photos].filter(([, p]) => needsWords(p.kind)).map(([id]) => id)); }
  catch (e) { console.warn(`[photo-words] site=${siteId}: ${String(e).slice(0, 160)}`); return null; }
}

/** Photos on their way to another site, in a saved page or a template, each with what its words are
 *  here when nobody has written them: the change log that says so stays behind. `on`: the pages and
 *  sections they are on. */
export async function withWordsKind<T extends { id: string }>(siteId: string, media: T[], on: unknown = null): Promise<Array<T & { words?: string }>> {
  if (!media.length) return media;
  try {
    const whose = await whoseWords(siteId, media.map((m) => m.id.toLowerCase()), titlesIn(on));
    return media.map((m) => { const kind = whose.get(m.id.toLowerCase())?.kind; return kind && needsWords(kind) ? { ...m, words: kind } : m; });
  } catch (e) { console.warn(`[photo-words] copying from site=${siteId}: ${String(e).slice(0, 160)}`); return media; }
}

// ── GET /assets/words ────────────────────────────────────────────────────────
async function aiNow(clientId: string): Promise<{ ready: boolean; message?: string }> {
  if (!anthropicPhotosModel()) return { ready: false, message: `AI descriptions aren’t switched on right now. ${TYPE_IT}` };
  if (!(await checkAiCeiling(clientId)).allowed) return { ready: false, message: `This month’s AI is used up on your plan. It starts again next month. ${TYPE_IT}` };
  return { ready: true };
}
export async function handlePhotoWordsList(site: Site, cors: Cors) {
  const [{ photos }, ai] = await Promise.all([photosOnSite(site.id), aiNow(site.client_id)]);
  const rank = (k: WordsKind) => (needsWords(k) ? 0 : k === 'stand_in' ? 1 : 2);
  const all = [...photos.values()].sort((a, b) => rank(a.kind) - rank(b.kind));   // stable: page order within each
  const thumbs = await fewAtATime(all.slice(0, THUMBS_MAX), 12, (p) => signThumb(p.row.storage_path, p.row.mime || ''));
  const counts = { total: all.length, described: 0, need: 0, stand_in: 0 };
  for (const p of all) counts[needsWords(p.kind) ? 'need' : p.kind === 'stand_in' ? 'stand_in' : 'described']++;
  return json({ data: {
    photos: all.map((p, i) => {
      const words = plain(p.row.alt_text), title = plain((p.row.metadata || {}).title);
      return { id: p.row.id, thumb: thumbs[i] || null, words, kind: p.kind, needs: needsWords(p.kind), why: whyWords(p.kind, p.row), uses: p.uses, ...(title && title !== words ? { name: title } : {}) };
    }),
    counts, ai, draft_max: DRAFT_MAX, save_max: SAVE_MAX,
  } }, 200, cors);
}

// ── POST /assets/words: drafts, never saved ──────────────────────────────────
type Miss = 'not_here' | 'stand_in' | 'has_words' | 'unreadable' | 'refused' | 'no_answer' | 'busy' | 'health' | 'patient' | 'name';
const MISSED: Record<Miss, string> = {
  not_here: 'This photo isn’t on the site any more.',
  stand_in: 'This is a stand-in picture. Swap it for a photo of the business first.',
  has_words: 'Someone already described this photo, so it was left alone.',
  unreadable: 'This photo wouldn’t open, so there is no draft. Try again, or type a description yourself.',
  refused: 'The AI wouldn’t describe this photo. Please type a description yourself.',
  no_answer: 'No description you could use came back. Try again, or type one yourself.',
  busy: 'The AI didn’t answer about this one. Try again in a minute, or type a description yourself.',
  health: 'The draft could be read as saying something about someone’s health, so it was dropped. Please type a description yourself.',
  patient: 'The draft could make someone look like a patient, so it was dropped. Please type a description yourself.',
  name: 'The draft named the business, the town or a person, so it was dropped. Try again, or type one yourself.',
};
const WHY: Record<NoAnswer, Miss> = { refused: 'refused', cut: 'no_answer', photo: 'unreadable', down: 'busy' };

export async function handlePhotoWordsDraft(req: Request, site: Site, principal: Principal, cors: Cors) {
  void principal;   // the router has checked who they are, and the site is theirs
  const b = await body(req);
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => String(x).toLowerCase()))];
  if (!ids.length || ids.length > DRAFT_MAX || ids.some((id) => !UUID.test(id))) return json({ error: 'bad_request', message: `Choose from 1 to ${DRAFT_MAX} photos to describe at a time.` }, 400, cors);
  const again = b.again === true && ids.length === 1;   // over someone's own words only one at a time, when asked
  const ask = anthropicPhotosModel();
  if (!ask) return json({ error: 'suggest_unavailable', message: `AI descriptions aren’t switched on right now. ${TYPE_IT}` }, 503, cors);
  if (!(await checkAiCeiling(site.client_id)).allowed) {
    const d = ceilingDenial(cors);
    return json({ ...d.body, message: `This month’s AI is used up on your plan. It starts again next month. ${TYPE_IT}` }, d.status, cors);
  }
  if (!(await rateAllow(`photo-words:${site.id}`, DRAFTS_AN_HOUR, 3600))) return json({ error: 'rate_limited', message: `That’s as many drafts as one site can have in an hour. Try again in an hour. ${TYPE_IT}` }, 429, cors);

  const { photos, words } = await photosOnSite(site.id, new Set(ids));
  const missed: Array<{ id: string; reason: Miss; message: string }> = [], drafts: Array<{ id: string; words: string }> = [];
  const miss = (id: string, reason: Miss) => { missed.push({ id, reason, message: MISSED[reason] }); };
  const wanted: MediaRow[] = [];
  for (const id of ids) {
    const p = photos.get(id);
    if (!p) miss(id, 'not_here');
    else if (p.kind === 'stand_in') miss(id, 'stand_in');
    else if (p.kind === 'described' && !again) miss(id, 'has_words');
    else wanted.push(p.row);
  }
  const about = wanted.length ? await aboutSite(site.id, words.settings?.industry_key) : null;
  const opened = (await fewAtATime(wanted, 4, async (row) => ({ id: row.id, copy: await smallCopy(row) })))
    .flatMap(({ id, copy }) => { if (copy) return [{ id, copy: { b64: bytesToB64(copy.bytes), mime: copy.mime } }]; miss(id, 'unreadable'); return []; });
  if (!about || !opened.length) return json({ data: { drafts, missed } }, 200, cors);

  const spent: PhotosAnswer[] = [];
  const question = async (group: typeof opened, ms: number) => {
    const r = await ask(group.map((p) => p.copy), photoWordsSystem(about), photoWordsTask(group.length, about), { schema: PHOTO_WORDS_SCHEMA, maxTokens: 1000 + 300 * group.length, ms });
    if (r.input_tokens || r.output_tokens) spent.push(r);
    return { why: r.why, said: r.ok ? readWords(r.text, group.length) : null };
  };
  const settle = (id: string, d: { description: string; seen: string } | undefined, why?: NoAnswer) => {
    if (!d) return miss(id, why ? WHY[why] : 'no_answer');
    const checked = checkDraft(d.description, about, d.seen);
    if (checked.ok) drafts.push({ id, words: checked.words }); else miss(id, checked.reason === 'health' && about.health ? 'patient' : checked.reason);
  };
  const first = await question(opened, 40_000);
  // one photo it declines, or can't read, must not cost the others theirs: whatever the group's answer
  // left out is asked about again, each photo alone. When nothing answers at all, asking again won't help.
  const alone = first.why === 'down' || opened.length === 1 ? [] : opened.filter((_, i) => !first.said?.has(i + 1));
  opened.forEach((p, i) => { if (!alone.includes(p) && first.why !== 'down') settle(p.id, first.said?.get(i + 1), first.why); });
  await fewAtATime(alone, 4, async (p) => { const one = await question([p], 25_000); settle(p.id, one.said?.get(1), one.why); });
  await afterResponseOrNow(Promise.all(spent.map((r) => recordUsage({ siteId: site.id, clientId: site.client_id, agent: 'media_suggest' }, r.model, r.input_tokens ?? null, r.output_tokens ?? null))));
  if (first.why === 'down') return json({ error: 'suggest_failed', message: `The AI didn’t answer. Nothing was changed. Try again in a minute. ${TYPE_IT}` }, 502, cors);
  return json({ data: { drafts, missed } }, 200, cors);
}

// ── POST /media/words: the one Save ──────────────────────────────────────────
type Left = 'not_here' | 'stand_in' | 'too_short' | 'not_words' | 'changed' | 'has_words' | 'failed' | 'no_answer';
const LEFT: Record<Left, string> = {
  not_here: 'This photo isn’t on the site any more, so nothing was saved for it.',
  stand_in: 'This is a stand-in picture. Swap it for a photo of the business first.',
  too_short: 'Say what the photo shows, in a few words.',
  not_words: 'That still reads as a file’s name or a placeholder. Say what the photo shows.',
  changed: 'Someone changed this photo’s description a moment ago, so theirs was kept.',
  has_words: 'Someone already described this photo, so it was left alone.',
  failed: 'This one didn’t save. Press Save again.',
  no_answer: 'No answer came for this one, so it may not have saved. Press Save again.',
};
interface Saved { id: string; words: string; posts_left?: string[] }

// The database gives up on a slow answer after its time limit (lib/db.ts), and throws. Here that is a
// failure like any other, so one slow write can't leave the rest of the Save half done and unsaid.
const unthrown = (asked: ReturnType<typeof svc>) => asked.catch((e) => ({ ok: false, status: 0, json: null, text: String((e as Error)?.message || e) }));
/** 'silent': no word from the database, so it may have landed, or may land yet: no answer at all, or a gateway's error page
 *  (the database's own errors have a code). 'failed': the database turned it down. */
const patched = async (path: string, change: Record<string, unknown>): Promise<'done' | 'moved' | 'failed' | 'silent'> => {
  const r = await unthrown(svc(path, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(change) }));
  if (r.ok) return !Array.isArray(r.json) ? 'silent' : r.json.length ? 'done' : 'moved';
  return !r.status || (r.status >= 500 && typeof r.json?.code !== 'string') ? 'silent' : 'failed';
};
/** One row as it is now; undefined when it has gone, null when no answer came. */
const rowNow = async (path: string): Promise<Record<string, unknown> | undefined | null> => {
  const r = await unthrown(svc(`${path}&limit=1`));
  return r.ok && Array.isArray(r.json) ? r.json[0] : null;
};

/** The words, and the note that a person stood by them (`alt_ok`), in one write: with only the change log to say so,
 *  a lost line called a person's words the stock photographer's. It lands only on the photo as it was read, so a name
 *  or a tag given meanwhile is kept, by going again from there. `there`: another press had just saved the same words.
 *  `sent`: words of theirs from a Save nobody answered, which may land only now. */
type Kept = { out: 'done' | 'there' | 'gone' | 'failed' | 'silent' | 'quiet' } | { out: 'theirs'; words: string };
async function keepWords(mine: string, now: string, first: MediaRow, sent: string[]): Promise<Kept> {
  const has = plain(first.alt_text), stood = (r: MediaRow) => plain((r.metadata || {}).alt_ok);
  let row = first;
  for (let go = 0; go < 3; go++) {
    const out = await patched(`${mine}&updated_at=eq.${encodeURIComponent(String(row.updated_at))}`, { ...(plain(row.alt_text) === now ? {} : { alt_text: now }), metadata: { ...(row.metadata || {}), alt_ok: now } });
    if (out === 'done') return { out };
    const read = await rowNow(`${mine}&select=alt_text,metadata,updated_at`);
    if (!read) return { out: read === null ? 'quiet' : 'gone' };
    const it = read as unknown as MediaRow, says = plain(it.alt_text);
    if (says === now && stood(it) === now) return { out: out === 'moved' ? 'there' : 'done' };   // it had landed
    // somebody wrote words of their own since, or stood by the ones it has
    if (says !== now && !sent.includes(says) && (says !== has || (stood(it) === says && stood(first) !== says))) return { out: 'theirs', words: says };
    if (out === 'failed' || out === 'silent') return { out };
    row = it;
  }
  return { out: 'failed' };
}
/** Is a change of this photo's words since then in the change log? "Yes" when it can't be read: a second line is worse. */
async function inHistory(siteId: string, id: string, since: string): Promise<boolean> {
  const r = await unthrown(svc(`presence_change_events?site_id=eq.${siteId}&entity_type=eq.media&entity_id=eq.${id}&action=eq.update&created_at=gte.${encodeURIComponent(since)}&select=detail&limit=20`));
  return !r.ok || !Array.isArray(r.json) || (r.json as LogLine[]).some((l) => Array.isArray(l.detail?.fields) && l.detail!.fields.includes('alt_text'));
}

/** A post keeps a copy of a photo's words in its own text. Where that copy is still the old words, it
 *  follows; words a person wrote for the post stay. Gives back the new text of each post it changed,
 *  and, by photo, the titles of the ones that wouldn't save; `quiet`: no answer came, so they may have. */
async function rewordPosts(site: Site, principal: Principal, posts: PostRow[], changes: Array<{ id: string; was: string; now: string }>) {
  const left = new Map<string, Set<string>>(), texts: Array<{ id: string; body_md: string }> = [];
  const redo = (text: string) => changes.reduce((t, c) => reworded(t, c.id, c.was, c.now), text);
  let quiet = false, lost = false;   // quiet: the database stopped answering, so the other posts are named, not waited for. lost: a write nobody answered may land yet
  for (let post of posts) {
    const mine = changes.filter((c) => postPhotos(post.body_md).some((p) => p.id === c.id && p.alt && p.alt === lineWords(c.was)));
    if (!mine.length) continue;
    const at = `presence_posts?id=eq.${post.id}&site_id=eq.${site.id}&deleted_at=is.null`;
    let done = false, ours = false, silent = false;
    for (let go = 0; !quiet; go++) {
      const text = String(post.body_md || ''), next = redo(text);
      if (next === text) { done = true; break; }
      if (go === 2) break;
      const out = await patched(`${at}&updated_at=eq.${encodeURIComponent(String(post.updated_at))}`, { body_md: next });
      ours = out !== 'moved'; silent = out === 'silent';
      if (out === 'done') { done = true; post = { ...post, body_md: next }; break; }
      // someone was typing in it, or no answer came: read it as it is now, and go again from there
      const now = await rowNow(`${at}&select=id,title,status,hero_media_id,body_md,updated_at`);
      if (now) { post = now as unknown as PostRow; continue; }
      if (now === null) quiet = true; else { done = true; ours = false; }   // deleted meanwhile: nothing left to say
      break;
    }
    if (done) texts.push({ id: post.id, body_md: String(post.body_md || '') });
    if (done && ours) await writeChangeEvent({ siteId: site.id, entityType: 'post', entityId: post.id, action: 'update', summary: 'Updated a photo description in a blog post', principal, provenance: 'human', fields: ['body_md'] });
    lost ||= !done && silent;
    if (!done) for (const c of mine) left.set(c.id, (left.get(c.id) || new Set<string>()).add(plain(post.title) || 'Untitled'));
  }
  return { left, texts, quiet: quiet || lost };
}
/** A photo was described somewhere else, in Files' own details: the posts that copied its old words follow, or they would
 *  keep them for good. Gives back what to tell the person, or '' when all is well. */
export async function postsFollow(site: Site, principal: Principal, id: string, was: unknown, now: string): Promise<string> {
  try {
    const { rows } = await readAll<PostRow>(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&body_md=ilike.*media:${id}*&select=id,title,status,hero_media_id,body_md,updated_at`, { order: 'created_at.desc', what: 'the updates' });
    const { left, quiet } = await rewordPosts(site, principal, rows, [{ id: id.toLowerCase(), was: plain(was), now }]);
    const titles = [...(left.get(id.toLowerCase()) || [])], one = titles.length === 1;
    return titles.length ? `Saved. ${one ? `“${titles[0]}”` : `${titles.length} of your posts`} ${quiet ? 'may still have' : one ? 'still has' : 'still have'} the old description in the ${one ? 'post' : 'posts'}. Change it there.` : '';
  } catch (e) { console.warn(`[photo-words] posts of site=${site.id}: ${String(e).slice(0, 160)}`); return 'Saved. We couldn’t check your blog posts just now. One that shows this photo may still have its old description.'; }
}

export async function handlePhotoWordsSave(req: Request, site: Site, principal: Principal, cors: Cors) {
  const b = await body(req);
  const items = new Map((Array.isArray(b.items) ? b.items : []).map((x) => { const it = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>; return [String(it.id || '').toLowerCase(), it] as const; }));
  if (!items.size) return json({ error: 'bad_request', message: 'There is nothing to save yet.' }, 400, cors);
  if (items.size > SAVE_MAX) return json({ error: 'too_many', message: `Save up to ${SAVE_MAX} descriptions at a time.` }, 400, cors);
  const { photos, words: siteWords } = await photosOnSite(site.id, new Set(items.keys()));

  const saved: Saved[] = [], left: Array<{ id: string; reason: Left; message: string; words?: string }> = [], changes: Array<{ id: string; was: string; now: string }> = [];
  const leave = (id: string, reason: Left, words?: string) => { left.push({ id, reason, message: LEFT[reason], ...(words !== undefined ? { words } : {}) }); };
  let quiet = false;   // the database stopped answering: the rest are said, not waited for one by one
  await fewAtATime([...items], 5, async ([id, it]) => {
    const p = photos.get(id), byAi = it.by === 'ai';
    if (!p) return leave(id, 'not_here');
    if (p.kind === 'stand_in') return leave(id, 'stand_in');
    const was = String(it.was ?? ''), typed = plain(it.words), has = String(p.row.alt_text ?? ''), now = typed === plain(has) ? typed : typed.slice(0, WORDS_MAX).trim();   // words kept as they are are never cut
    if (now.length < 3) return leave(id, 'too_short');
    if (notWords(now)) return leave(id, 'not_words');
    if (quiet) return leave(id, 'no_answer');
    // the words it has already: either a Save sent twice, or a person keeping them. `sent`: what the page sent for this
    // photo before, when no answer came; found here, that Save had landed, and the words are nobody else's. `had`: the
    // words a post of theirs still has, from a Save that couldn't change it.
    const few = (v: unknown): string[] => (Array.isArray(v) ? v : []).slice(-SENT_MAX).map(plain);
    const same = plain(has) === now, sent = few(it.sent);
    if (!same && !sent.includes(plain(has))) {
      if (plain(has) !== plain(was)) return leave(id, 'changed', plain(has));
      if (byAi && p.kind === 'described' && it.again !== true) return leave(id, 'has_words', plain(has));
    }
    const kept: Kept = same && !needsWords(p.kind) && !sent.length ? { out: 'there' } : await keepWords(`presence_media?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null`, now, p.row, sent);
    if (kept.out === 'theirs') return leave(id, 'changed', kept.words);
    if (kept.out === 'gone') return leave(id, 'not_here');
    if (kept.out === 'quiet') { quiet = true; return leave(id, 'no_answer'); }
    if (kept.out === 'silent') return leave(id, 'no_answer');   // read since, and not there yet: it may still land
    if (kept.out === 'failed') return leave(id, 'failed');
    saved.push({ id, words: now });
    // the posts may still have any words this page knew it by: a Save that stopped part way hadn't got to them
    for (const old of new Set([was, has, ...sent, ...few(it.had)])) if (plain(old) !== now) changes.push({ id, was: old, now });
    // words kept as they are change nothing on the site, so that is no change to publish, and none in the history
    const news = same ? plain(was) !== now && !(await inHistory(site.id, id, p.row.updated_at)) : kept.out === 'done';
    if (news) await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: id, action: 'update', summary: byAi ? 'Saved a photo description drafted by AI' : 'Updated a photo description', principal, provenance: byAi ? 'ai_approved' : 'human', fields: ['alt_text'] });
  });
  const inPosts = await rewordPosts(site, principal, siteWords.posts, changes);
  for (const s of saved) if (inPosts.left.has(s.id)) s.posts_left = [...inPosts.left.get(s.id)!];
  if (!saved.length && left.some((l) => l.reason === 'failed' || l.reason === 'no_answer')) {
    return json({ error: 'save_failed', message: left.some((l) => l.reason === 'no_answer') ? 'No answer came, so those descriptions may not have saved. Press Save again in a minute.' : 'Those descriptions didn’t save. Nothing was changed. Press Save again.', data: { saved, left } }, 502, cors);
  }
  return json({ data: { saved, left, posts: inPosts.texts, ...(inPosts.quiet ? { posts_unsure: true } : {}) } }, 200, cors);
}
