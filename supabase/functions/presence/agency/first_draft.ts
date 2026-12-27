// ── + New site's first draft (builder list item 332) ──────────────────────────
//   POST /agency/sites/:id/first-draft   {services: [up to 3], town, tone}
// A new site used to start as "This is sample text". The server could already draft a
// starter site (the writer's starter_site, writer/engine.ts), but only the client's own
// first-run page (get-started.html) asked for it. + New site now has one optional step,
// three things the business offers, the town and how it should sound, and right after the
// site is made the page sends them here. This runs that same starter draft and accepts it
// into the site's private draft: Home, About, Services and Contact get real words (the
// tagline, the description, the story, the services, three questions answered), every one
// editable, nothing published, nobody emailed. Then photos: the one the site opens with (since
// item 454 every new site gets one when it is made, lib/cover_photo.ts; this keeps it) and, from
// the stock library, one on each service.
// The same plan rule, cost ceiling and honest "not switched on" answer as /writer/generate.
//
// Builder item 453: one first draft per site. Try again after a dropped connection wrote a second
// set (every service and question twice, and a second AI charge). The site's first draft is now
// marked when it starts (presence_first_drafts, migration 0320): a try while it is being written
// answers "still being written", a try after it landed answers "already written" with what it
// holds, and only a draft that failed can be tried again.
import { json } from '../../_shared/http.ts';
import { svc, svcCount } from '../lib/db.ts';
import { generateDraft, acceptDraft, sameName, plainName } from '../writer/engine.ts';
import { anthropicModel } from '../writer/model.ts';
import { loadPlan, draftingDenial } from '../commerce/enforce.ts';
import { meterModel, raiseCapacityNoticeIfNeeded, checkAiCeiling, ceilingDenial } from '../commerce/metering.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { DRAFT_TONES, OLD_TONES } from '../lib/design_gallery.ts';
import { ensureCoverPhoto, kindWords, stockPhoto } from '../lib/cover_photo.ts';
import type { CoverOutcome } from '../lib/cover_photo.ts';
import type { WriterRequest } from '../writer/contract.ts';
import { ownWordsPlace, welcomePost } from '../lib/new_site_answers.ts';
import { zoneOfPlace } from '../lib/business_clock.ts';   // builder item 998
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

export interface FirstDraftAsk { services: string[]; town: string; tone: string; different?: string; blog?: boolean }
/** Builder item 584: a town as typed on the new-site sheet, split for the City and State boxes: "Burbank, CA" is
 *  Burbank in CA, "Austin" a city alone. Pure. */
export function townParts(town: unknown): { city: string; region: string } {
  const [city, ...rest] = String(town ?? '').split(',').map((x) => x.replace(/\s+/g, ' ').trim());
  return { city: (city || '').slice(0, 80), region: rest.join(', ').slice(0, 40) };
}
const line = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The three answers, made safe: up to three services of 80 characters, a town of 80, one of
 *  the five tones (friendly when none). Something to draft from is needed: a service or a
 *  town. Builder item 481: what makes them different, in their words (300 at most), and
 *  item 482: whether the blog was ticked, so the draft writes a post only then. Pure. */
export function cleanAsk(b: unknown): FirstDraftAsk | { error: string; message: string } {
  const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const services = (Array.isArray(o.services) ? o.services : []).map((s) => line(s, 80)).filter(Boolean).slice(0, 3);
  const town = line(o.town, 80);
  const asked = typeof o.tone === 'string' ? (OLD_TONES[o.tone] || o.tone) : '';
  const tone = DRAFT_TONES.some((t) => t.key === asked) ? asked : 'friendly';
  const different = line(o.different, 300);
  if (!services.length && !town && !different) return { error: 'nothing_to_draft', message: 'Add one thing they offer, or the town, so there’s something to write from.' };
  return { services, town, tone, ...(different ? { different } : {}), ...(o.blog === true ? { blog: true } : {}) };
}

/** The kind of business in words ("Hair salon"): lib/cover_photo.ts, where a new site's photo is searched by it. */
export { kindWords };

/** What the writer is asked: the services and the town are the owner's facts, said verbatim;
 *  the tone is the one direction it writes in. Pure. */
export function starterRequest(ask: FirstDraftAsk, kind: string, name: string): WriterRequest {
  const tone = DRAFT_TONES.find((t) => t.key === ask.tone) || DRAFT_TONES[0];
  // builder item 481: what makes them different is their own words, a fact the writer may use and keeps as said
  const own = ask.different ? `What makes them different, in their own words: “${ask.different}”.` : '';
  return {
    kind: 'starter_site',
    tones: [tone.words],
    // review Dec 13 (report 11 #3): with the blog ticked, the welcome post is asked for in so many words; it was left to the task's list
    instructions: `A ${kind} called ${name}${ask.town ? ` in ${ask.town}` : ''}. Write the words for the Home, About, Services and Contact pages, ${tone.words}. Say only what the facts say.${own ? ' Use their own words for what makes them different, as they said them.' : ''}${ask.blog !== true ? ' Write no update post.' : ' Write one short update post welcoming visitors to the new website, for its blog.'}`.slice(0, 600),
    starter: { services: ask.services.map((s) => ({ name: s })), goals: [own, ask.town ? `Based in ${ask.town}.` : ''].filter(Boolean).join(' ') },
  };
}

/* ── builder item 739: only the services they typed ──
   The writer is told to keep their names, and still words one its own way ("Water heater installation" for "Water
   heaters", "Drain cleaning."). Each landed as another service beside theirs, and theirs stayed without a line. */
const SMALL_WORDS = new Set(['a', 'an', 'and', 'the', 'of', 'for', 'in', 'with', 'our', 'your', 'service', 'services']);
/** A service's words without their endings, so "Water heaters" and "water heater" are the same. */
const stems = (name: unknown): Set<string> => new Set(plainName(name).split(' ').filter((w) => w && !SMALL_WORDS.has(w)).map((w) => {
  const s = w.replace(/ies$/, 'y').replace(/(?:ations?|ments?|ings?|ers?|ed|es|s|e)$/, '');
  return (s.length >= 3 ? s : w.replace(/s$/, '')).replace(/(.)\1$/, '$1');
}));
const within = (a: Set<string>, b: Set<string>) => a.size > 0 && [...a].every((w) => b.has(w));
/** What was drafted for each service they typed, under the name they typed: the one with the same name, else the same
 *  words, else one whose words hold all of the other's. Each is used once; one that fits none is left out. Pure. */
export function onlyTheirServices<T extends { name: string }>(typed: readonly string[], drafted: readonly T[]): T[] {
  const left = [...drafted], got = new Map<string, T>();
  const fits: Array<(typed: string, drafted: string) => boolean> = [
    (a, b) => sameName(a) === sameName(b),
    (a, b) => !!plainName(a) && plainName(a) === plainName(b),
    (a, b) => within(stems(a), stems(b)) && within(stems(b), stems(a)),
    (a, b) => within(stems(a), stems(b)) || within(stems(b), stems(a)),
  ];
  for (const fit of fits) for (const t of typed) {
    const at = got.has(t) ? -1 : left.findIndex((d) => fit(t, d?.name));
    if (at >= 0) got.set(t, { ...left.splice(at, 1)[0], name: t });
  }
  return typed.flatMap((t) => got.get(t) ?? []);
}

/** Builder items 481, 482 and 739: what the draft lands with, from what the writer gave. Its line under the name stays
 *  the owner's own words when they gave some. Its services are the ones they typed. Its update post goes only when the
 *  blog was ticked, and with the blog ticked there is always one: a short welcome from their own answers when the
 *  writer sent none. Null when nothing needs changing (the writer's words land as written). Pure. */
export function draftEdits(payload: Record<string, unknown> | null | undefined, ask: FirstDraftAsk, name = ''): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object') return null;
  const out: Record<string, unknown> = structuredClone(payload);
  let changed = false;
  const ident = out.identity && typeof out.identity === 'object' ? out.identity as Record<string, unknown> : null;
  // their words fit the line under the name (140) only when short; longer ones sit whole in the opening's second line,
  // put there at Create, and the writer's line under the name stays
  const own = ownWordsPlace(ask.different);
  if (own.tagline && ident && 'tagline' in ident && ident.tagline !== own.tagline) { ident.tagline = own.tagline; changed = true; }
  if (ask.blog !== true && out.post) { delete out.post; changed = true; }
  if (ask.blog === true && !out.post) {
    const own = welcomePost(name, { services: ask.services, town: ask.town, different: ask.different || '' });
    if (own) { out.post = { title: own.title, body_md: own.body_md, excerpt: own.excerpt }; changed = true; }
  }
  if (Array.isArray(out.offerings_new)) {
    const theirs = onlyTheirServices(ask.services, out.offerings_new as Array<{ name: string }>);
    if (JSON.stringify(theirs) !== JSON.stringify(out.offerings_new)) { out.offerings_new = theirs; changed = true; }
  }
  return changed ? out : null;
}

/* ── builder item 439: the facts the draft had but didn't use ──
   The first draft wrote "Call [your phone number] or email [your email address]" for a site made
   from a customer's record that held the phone, and Business details said "How you sound: Not
   chosen yet" after a tone was picked. The record's phone and email now go into Business details
   when it has none (so the writer's facts hold them, and the site shows them), and the tone picked
   becomes the site's voice when none is chosen, the one every later draft and rewrite reads. */

/** The customer record's phone and email: the studio's contact for this customer (its own site's
 *  contacts linked to the customer), then the record's own address. '' for what isn't there. */
export async function recordContact(clientId: string, ownSiteId: string | null): Promise<{ phone: string; email: string }> {
  const out = { phone: '', email: '' };
  if (!/^[0-9a-f-]{36}$/i.test(String(clientId || ''))) return out;
  const [people, client] = await Promise.all([
    svc(`presence_contacts?client_id=eq.${clientId}${ownSiteId ? `&site_id=eq.${ownSiteId}` : ''}&deleted_at=is.null&select=phone,email&order=created_at.asc&limit=5`).catch(() => null),
    svc(`clients?id=eq.${clientId}&select=email,contact_email&limit=1`).catch(() => null),
  ]);
  for (const p of (Array.isArray(people?.json) ? people!.json : []) as Array<{ phone?: string; email?: string }>) {
    if (!out.phone && String(p.phone || '').trim()) out.phone = String(p.phone).trim().slice(0, 32);
    if (!out.email && String(p.email || '').trim()) out.email = String(p.email).trim().slice(0, 254);
  }
  const c = ((Array.isArray(client?.json) && client!.json[0]) || {}) as { email?: string; contact_email?: string };
  if (!out.email) out.email = String(c.contact_email || c.email || '').trim().slice(0, 254);
  return out;
}

/** What Business details takes from the record: only what it doesn't have yet. Pure. */
export function contactToFill(has: { phone?: string | null; email?: string | null }, record: { phone: string; email: string }): { phone?: string; email?: string } {
  const out: { phone?: string; email?: string } = {};
  if (!String(has.phone || '').trim() && record.phone) out.phone = record.phone;
  if (!String(has.email || '').trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) out.email = record.email;
  return out;
}

export type PhotoOutcome = CoverOutcome;

/** The photo the site opens with (the one it was made with, else one now: lib/cover_photo.ts),
 *  then, with the stock library on, one on each of up to three services. Never throws. */
async function addPhotos(site: SiteRow, industryKey: string, kind: string, principal: Principal): Promise<PhotoOutcome> {
  const cover = await ensureCoverPhoto(site.id, industryKey, principal);
  if (cover.photo !== 'stock') return cover.photo;
  const offs = await svc(`presence_offerings?site_id=eq.${site.id}&deleted_at=is.null&media_id=is.null&select=id,name&order=sort_order.asc&limit=3`).catch(() => null);
  const rows = (Array.isArray(offs?.json) ? offs!.json : []) as Array<{ id: string; name: string }>;
  await Promise.all(rows.map(async (o) => {
    const id = await stockPhoto(site.id, `${o.name} ${kind}`, false, o.name).catch(() => null);
    if (id) await svc(`presence_offerings?id=eq.${o.id}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ media_id: id }) }).catch(() => null);
  }));
  return 'stock';
}

/* ── builder item 453: one first draft per site ── */
/** How long a draft marked as being written is taken to be under way: the writer gives up at
 *  25 seconds, so one older than this died with its worker and may be written again. */
export const WRITING_FOR_MS = 3 * 60 * 1000;
export interface DraftMark { state?: string; started_at?: string | null; result?: Record<string, unknown> | null }
/** What a site's mark says to a new try: written (answer "already written"), writing (answer
 *  "still being written") or free (write it). Pure. */
export function markSays(mark: DraftMark | null | undefined, nowMs: number): 'written' | 'writing' | 'free' {
  if (!mark) return 'free';
  if (mark.state === 'written') return 'written';
  if (mark.state === 'writing' && nowMs - Date.parse(String(mark.started_at || '')) < WRITING_FOR_MS) return 'writing';
  return 'free';
}
const one = <T,>(q: { ok?: boolean; json?: unknown } | null | undefined): T | null => (q && q.ok !== false && Array.isArray(q.json) && q.json[0] ? q.json[0] as T : null);
/** The site's mark, or null for none; `missing` when the table isn't there yet (before 0320). */
async function readMark(siteId: string): Promise<{ mark: DraftMark | null; missing: boolean }> {
  const q = await svc(`presence_first_drafts?site_id=eq.${siteId}&select=state,started_at,result&limit=1`).catch(() => null);
  return { mark: one<DraftMark>(q), missing: !q || q.ok === false };
}
/** Takes the site for this try: true when this try may write the draft. A fresh site is taken by
 *  inserting its row (the key refuses a second); a failed or abandoned one by moving its row back
 *  to writing, only if it still says what was read, so two tries can't both take it. With no
 *  table yet (before 0320) every try may write, as before. */
async function takeSite(siteId: string, nowIso: string, nowMs: number): Promise<'taken' | 'written' | 'writing'> {
  const ins = await svc('presence_first_drafts?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify({ site_id: siteId, state: 'writing', started_at: nowIso }) }).catch(() => null);
  if (!ins || ins.ok === false) return 'taken';   // no table yet: as before 0320
  if (one(ins)) return 'taken';
  const { mark } = await readMark(siteId);
  const says = markSays(mark, nowMs);
  if (says !== 'free' || !mark) return says === 'free' ? 'writing' : says;
  const back = await svc(`presence_first_drafts?site_id=eq.${siteId}&state=eq.${encodeURIComponent(String(mark.state))}&started_at=eq.${encodeURIComponent(String(mark.started_at))}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ state: 'writing', started_at: nowIso, finished_at: null }) }).catch(() => null);
  return one(back) ? 'taken' : 'writing';
}
async function markDone(siteId: string, state: 'written' | 'failed', result: Record<string, unknown> = {}): Promise<void> {
  await svc(`presence_first_drafts?site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ state, finished_at: new Date().toISOString(), result }) }).catch(() => null);
}
/** What the site's draft holds now, for the page to say in plain words. */
// review Dec 13 (report 11 #3): and the blog's posts, so the ready sheet says whether the blog got one
// (it said "The first draft writes the blog's first post" after the draft was written with none).
// A count that can't be read is left out, never said to be none.
async function draftCounts(siteId: string): Promise<{ services: number; questions: number; posts?: number }> {
  const [services, questions, posts] = await Promise.all([
    svcCount(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null`).catch(() => null),
    svcCount(`presence_faqs?site_id=eq.${siteId}&deleted_at=is.null`).catch(() => null),
    svcCount(`presence_posts?site_id=eq.${siteId}&deleted_at=is.null`).catch(() => null),
  ]);
  return { services: services ?? 0, questions: questions ?? 0, ...(posts == null ? {} : { posts }) };
}
/** Whether a first try is tried once more: anything the writer's words, its answer or its time can mend, so every
 *  failure but a kind of draft the writer doesn't know (the plan and the switch were checked before it was asked). Pure. */
export const quietRetry = (gen: { ok: boolean; error?: string }): boolean => !gen.ok && gen.error !== 'unknown_kind';
const ALREADY = 'The first draft was already written, so nothing was written twice. Open the editor to see it.';
const STILL = 'The first draft is still being written. Give it half a minute, then press Try again to see it.';

/** POST /agency/sites/:id/first-draft. The caller has already checked the site is the studio's;
 *  `ownSiteId` is the studio's own site, where its customers' records are kept. */
export async function handleFirstDraft(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>, ownSiteId: string | null = null): Promise<Response> {
  let body: unknown = null; try { body = await req.json(); } catch { /* answered below */ }
  const ask = cleanAsk(body);
  if ('error' in ask) return json(ask, 400, cors);
  // builder item 453: a site's first draft is written once. One that landed answers "already
  // written" with what it holds; one being written answers "still being written". A site drafted
  // before the mark existed is known by its accepted starter draft.
  const nowIso = new Date().toISOString(), nowMs = Date.parse(nowIso);
  const already = async (photos: unknown) => json({ data: { written: true, already: true, ...(await draftCounts(site.id)), photos: ['stock', 'stand_in', 'none'].includes(String(photos)) ? String(photos) : 'none', message: ALREADY } }, 200, cors);
  const { mark } = await readMark(site.id);
  const said = markSays(mark, nowMs);
  if (said === 'written') return already(mark?.result?.photos);
  if (said === 'writing') return json({ error: 'still_writing', message: STILL }, 409, cors);
  const accepted = await svc(`presence_ai_drafts?site_id=eq.${site.id}&kind=eq.starter_site&status=eq.accepted&select=id&limit=1`).catch(() => null);
  if (one(accepted)) return already(null);
  const plan = await loadPlan(site.client_id);
  const denied = draftingDenial(plan, cors);
  if (denied) return denied;
  const ceil = await checkAiCeiling(site.client_id);
  if (!ceil.allowed) { const d = ceilingDenial(cors); return json(d.body, d.status, d.cors); }
  const model = meterModel(anthropicModel(), { siteId: site.id, clientId: site.client_id, agent: 'writer' });
  if (!model) return json({ error: 'writer_unavailable', message: 'Writing the first draft isn’t switched on right now. The site is ready, with sample words to change by hand.' }, 503, cors);
  // the site is taken for this try before anything is written or the writer is asked
  const took = await takeSite(site.id, nowIso, nowMs);
  if (took === 'written') return already((await readMark(site.id)).mark?.result?.photos);
  if (took === 'writing') return json({ error: 'still_writing', message: STILL }, 409, cors);
  let landed = false;
  try {

    const [identR, setR, voiceR, record, locR] = await Promise.all([
      svc(`presence_identity?site_id=eq.${site.id}&select=business_name,service_area,phone,email&limit=1`).catch(() => null),
      svc(`presence_settings?site_id=eq.${site.id}&select=industry_key&limit=1`).catch(() => null),
      svc(`presence_brand_profile?site_id=eq.${site.id}&select=voice_characteristics&limit=1`).catch(() => null),
      recordContact(site.client_id, ownSiteId).catch(() => ({ phone: '', email: '' })),
      svc(`presence_locations?site_id=eq.${site.id}&select=id,city,region&order=created_at.asc&limit=1`).catch(() => null),   // builder item 584
    ]);
    const ident = ((Array.isArray(identR?.json) && identR!.json[0]) || {}) as { business_name?: string; service_area?: string; phone?: string; email?: string };
    const industry = String(((Array.isArray(setR?.json) && setR!.json[0]) || {}).industry_key || 'generic');
    const kind = kindWords(industry);
    // the town is where the site says it works, unless it already says; the record's phone and
    // email where Business details has none (facts the writer can use, item 439)
    const fill: Record<string, string> = { ...contactToFill(ident, record) };
    // builder item 584: the town alone ("Burbank, CA"), where the site says it works; it was "Serving Burbank, CA",
    // the opening's own words, and Google was told that as the area served. The City box gets it too, below.
    if (ask.town && !String(ident.service_area || '').trim()) fill.service_area = ask.town;
    let town = false;   // the City box took it
    const place = townParts(ask.town), loc = (Array.isArray(locR?.json) && locR!.json[0]) as { id?: string; city?: string; region?: string } | undefined;
    if (place.city && locR?.ok && !String(loc?.city || '').trim()) {
      const region = String(loc?.region || '').trim() || place.region;
      const at = { city: place.city, ...(place.region && !String(loc?.region || '').trim() ? { region: place.region } : {}), ...(loc?.id ? {} : zoneOfPlace({ city: place.city, region })) };   // builder item 998: a new address starts on its town's clock
      const put = await (loc?.id ? svc(`presence_locations?id=eq.${loc.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(at) })
        : svc('presence_locations', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ site_id: site.id, ...at }) })).catch(() => null);
      town = !!put?.ok;
    }
    const filled = Object.keys(fill).length && identR?.ok
      ? !!(await svc(`presence_identity?site_id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fill) }).catch(() => null))?.ok
      : false;
    const fromRecord = filled ? (['phone', 'email'] as const).filter((k) => k in fill) : [];
    if (fromRecord.length) await writeChangeEvent({ siteId: site.id, entityType: 'identity', entityId: null, action: 'update', summary: `Added their ${fromRecord.join(' and ')} from their record`, principal, provenance: 'human', fields: [...fromRecord] }).catch(() => {});
    // the tone picked is the site's voice when it has none yet: Business details' How you sound
    const tone = DRAFT_TONES.find((t) => t.key === ask.tone) || DRAFT_TONES[0];
    const hadVoice = String(((Array.isArray(voiceR?.json) && voiceR!.json[0]) || {}).voice_characteristics || '').trim();
    let voice = hadVoice;
    if (!hadVoice && voiceR?.ok) {
      const w = await svc('presence_brand_profile?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: site.id, voice_characteristics: tone.label }) }).catch(() => null);
      if (w?.ok) voice = tone.label;
    }
    // builder item 677 (F237): the facts above are saved before the words are asked for, so a try that fails says so
    const kept = filled || town || voice !== hadVoice ? 'Business details are filled in, and the words are still the sample ones.' : 'Nothing was changed; the site is ready with sample words.';
    // review Dec 13 (report 11 #2): the first try of a new owner's first draft failed and the second worked in 21 s.
    // A try that doesn't come through is tried once more, quietly, before the owner reads a failure.
    const req1 = starterRequest(ask, kind, String(ident.business_name || 'the business'));
    let gen = await generateDraft(site, req1, model);
    if (quietRetry(gen)) gen = await generateDraft(site, req1, model);
    // (a try that fails anywhere below leaves the site free for Try again: the finally marks it)
    if (!gen.ok || !gen.draft_id) {
      const msg = gen.error === 'all_options_failed_fact_guard'
        ? 'The draft came back saying things we can’t check, so it was set aside. Try again, or write the words by hand.'
        : `The first draft didn’t come through. ${kept} Try again in a moment.`;
      return json({ error: 'generate_failed', message: msg }, 502, cors);
    }
    // builder items 481, 482 and 739: their own words and services stay their own, and a post when the blog is ticked, never else
    const opt = await svc(`presence_ai_drafts?id=eq.${gen.draft_id}&site_id=eq.${site.id}&select=options&limit=1`).catch(() => null);
    const edits = draftEdits(((one<{ options?: Array<{ payload?: Record<string, unknown> }> }>(opt)?.options || [])[0] || {}).payload, ask, String(ident.business_name || ''));
    const acc = await acceptDraft(site, gen.draft_id, 0, edits, principal);
    if (!acc.ok) console.warn('[first-draft] the accept didn’t land:', acc.error);
    if (!acc.ok) return json({ error: 'apply_failed', message: acc.partial ? 'The draft was written, but only part of it landed in the site. Try again in a moment.' : `The draft was written but didn’t land in the site. ${kept} Try again in a moment.` }, 502, cors);
    raiseCapacityNoticeIfNeeded(site, plan).catch(() => {});
    const photos = await addPhotos(site, industry, kind, principal);
    // what the draft now holds, for the page to say in plain words
    const { services, questions, posts } = await draftCounts(site.id);
    await markDone(site.id, 'written', { services, questions, photos });
    landed = true;
    return json({ data: { written: true, services, questions, ...(posts === undefined ? {} : { posts }), photos, from_record: fromRecord, voice: voice && !hadVoice ? voice : '' } }, 200, cors);
  } finally {
    if (!landed) await markDone(site.id, 'failed');
  }
}
