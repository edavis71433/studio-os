// ── The AI Writer engine (M9.5A) ─────────────────────────────────────────────
// generate: fact sheet → task prompt → model (injectable) → parse → per-option
//           Fact Guard + Self-Check → store a PROPOSAL. Nothing touches the
//           site draft. Options that violate the Fact Law are dropped; if all
//           violate, the proposal fails honestly.
// accept:   compose the chosen option into a merged snapshot (pure) and apply
//           it through the UNMODIFIED Draft Writer — safety snapshot,
//           provenance, hide-not-delete semantics all inherited. Document-only
//           kinds are simply marked accepted; they publish nowhere. A blog post is
//           kept as a draft of its own (builder item 1243).
// Nothing here can publish. The ritual still stands between all of it and the world.
import { svc } from '../lib/db.ts';
import { serializeDraft } from '../lib/serializer.ts';
import type { MediaManifestEntry } from '../lib/serializer.ts';
import { getTemplate } from '../lib/render.ts';
import { buildFactSheet } from './facts.ts';
import { factGuard, selfCheck, withoutUncheckable } from './guard.ts';
import { packFor } from './pack.ts';
import { WRITER_SYSTEM_BASE } from './model.ts';
import { CONTRACT_KINDS, DOCUMENT_KINDS, FIELD_CAPS } from './contract.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { dropNotes, noteIn } from '../lib/owner_notes_check.ts';
import { siteVocab, tradeWords, vocabFor } from '../lib/industry_vocab.ts';
import { addressOf } from '../../_shared/letters.ts';
import type { WriterRequest, WriterKind, WriterOption, WriterPayload } from './contract.ts';
import type { ModelFn } from './model.ts';
import type { FactSheet } from './facts.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { Snapshot, SnapshotContent } from '../lib/render_types.ts';

/* ── task prompts per kind (what fields the model may fill) ── */
const TASKS: Record<WriterKind, { summary: string; fields: string; optionCount: number }> = {
  identity_copy: { summary: 'business voice copy', optionCount: 3,
    fields: 'payload.identity with any of: tagline, description, story, service_area, seo_title, seo_description — only the ones the task asks for or that are empty on the fact sheet' },
  faqs: { summary: 'answered questions', optionCount: 2,
    fields: 'payload.faqs: 2-4 {question, answer} pairs customers actually ask this kind of business; answers only from facts on the sheet, leaving out any the sheet cannot answer' },
  // builder item 464: what the business offers, described in its own trade's words (the pack says which)
  offering_descriptions: { summary: 'descriptions of what the business offers', optionCount: 2,
    fields: 'payload.offering_descriptions: {id, description} for items on the fact sheet that lack descriptions (use their exact ids); concrete, in the words of this kind of business, nothing invented presented as fact' },
  post: { summary: 'an update', optionCount: 3,
    fields: 'payload.post: {title, body_md, excerpt?} — news/seasonal/holiday/promotion/event per the instructions; markdown allowed, no invented dates or offers' },
  testimonial_request: { summary: 'a note asking a customer for kind words', optionCount: 2,
    fields: 'payload.document: {title, body} — a short warm note the OWNER can send a happy customer asking for a testimonial. Never write the testimonial itself.' },
  policy_doc: { summary: 'a policy draft', optionCount: 1,
    fields: 'payload.document: {title, body} — a plain-language privacy or terms draft with [bracketed placeholders] wherever legal specifics are unknown; note that a professional should review it' },
  social_post: { summary: 'a social post', optionCount: 3,
    fields: 'payload.document: {title, body} — the post text for the named platform; hashtags sparing; facts only from the sheet' },
  email_doc: { summary: 'an email draft', optionCount: 2,
    fields: 'payload.document: {title, body} — subject line as title, body as the email; facts only from the sheet' },
  page_copy: { summary: 'page copy', optionCount: 2,
    fields: 'payload.document: {title, body} — the requested page copy as a document (the site template does not have this page type yet)' },
  starter_site: { summary: 'a starter website draft', optionCount: 1,
    fields: 'payload.identity (tagline, description, story, seo_title, seo_description), payload.faqs (3 {question, answer}), payload.post ({title, body_md, excerpt?}, one welcome update), and payload.offerings_new ({name, description?, price_text?}) built ONLY from the services provided in the task (their names/prices verbatim; you may write descriptions)' },
};

export interface GenerateSummary {
  ok: boolean; draft_id: string | null; kind: WriterKind; options: number;
  dropped_options: number; missing_facts: string[]; error?: string; model: string; ms: number;
}

function parseModelJson(text: string): { options?: Array<{ label?: string; tone?: string; payload?: WriterPayload }>; missing_facts?: string[]; assumptions?: string[] } | null {
  const cleaned = text.replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
  try { return JSON.parse(cleaned); } catch { /* try embedded */ }
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* no */ } }
  return null;
}

/** Closed-shape sanitizer: only known payload fields survive, as strings. Builder item 439: in
 *  website words a sentence holding a note for the owner ("Call [your phone number]") is left
 *  out, so a question it empties is dropped; a document keeps its notes, it is never published.
 *  Builder item 464: a new service is filed under the trade's own word, never "Menu" for a
 *  plumber. Exported for its test. */
export function sanitizePayload(raw: WriterPayload | undefined, kind: WriterKind, facts: FactSheet): WriterPayload {
  const p: WriterPayload = {};
  if (!raw || typeof raw !== 'object') return p;
  const words = !DOCUMENT_KINDS.includes(kind);
  const s = (v: unknown, cap: number) => typeof v === 'string' ? (words ? dropNotes(v.trim()) : v.trim()).slice(0, cap).trim() : '';
  if (raw.identity && (kind === 'identity_copy' || kind === 'starter_site')) {
    p.identity = {};
    for (const [k, cap] of [['tagline', 140], ['description', 1000], ['story', 4000], ['service_area', 300], ['seo_title', 70], ['seo_description', 170]] as const) {
      const v = s((raw.identity as Record<string, unknown>)[k], cap);
      if (v) (p.identity as Record<string, string>)[k] = v;
    }
  }
  if (Array.isArray(raw.faqs) && (kind === 'faqs' || kind === 'starter_site')) {
    p.faqs = raw.faqs.slice(0, 5).map((f) => ({ question: noteIn(f?.question) ? '' : s(f?.question, 200), answer: s(f?.answer, 2000) })).filter((f) => f.question && f.answer);
  }
  if (Array.isArray(raw.offering_descriptions) && kind === 'offering_descriptions') {
    const ids = new Set(facts.offerings.map((o) => o.id));
    p.offering_descriptions = raw.offering_descriptions.slice(0, 20)
      .map((o) => ({ id: String(o?.id || ''), description: s(o?.description, 500) }))
      .filter((o) => ids.has(o.id) && o.description);   // only EXISTING offerings — never invents items
  }
  if (raw.post && (kind === 'post' || kind === 'starter_site')) {
    // builder item 739: a site's first draft wasn't told what a post's parts are called, and one whose words came as
    // "body" was dropped without a word: six drafts in a row landed with no post
    const said = raw.post as Record<string, unknown>;
    const post = { title: noteIn(raw.post.title) ? '' : s(raw.post.title, 160), body_md: s(said.body_md ?? said.body ?? said.content ?? said.text, FIELD_CAPS.post_body), excerpt: s(raw.post.excerpt, 300) || undefined };
    if (post.title && post.body_md) p.post = post;
  }
  if (Array.isArray(raw.offerings_new) && kind === 'starter_site') {
    // the studio's services are one list, filed under the trade's word ("Services", "Classes")
    const category = tradeWords(vocabFor(facts.industry || 'generic')).category;
    p.offerings_new = raw.offerings_new.slice(0, 30).map((o) => ({
      name: noteIn(o?.name) ? '' : s(o?.name, 120), category,
      description: s(o?.description, 500) || undefined, price_text: noteIn(o?.price_text) ? undefined : s(o?.price_text, 40) || undefined,
    })).filter((o) => o.name);
  }
  if (raw.document && DOCUMENT_KINDS.includes(kind)) {
    const doc = { title: s(raw.document.title, 160), body: s(raw.document.body, 12000) };
    if (doc.title && doc.body) p.document = doc;
  }
  return p;
}

export async function generateDraft(site: SiteRow, req: WriterRequest, model: ModelFn): Promise<GenerateSummary> {
  const t0 = Date.now();
  const task = TASKS[req.kind];
  if (!task) return { ok: false, draft_id: null, kind: req.kind, options: 0, dropped_options: 0, missing_facts: [], error: 'unknown_kind', model: '', ms: 0 };

  const facts = await buildFactSheet(site);
  const pack = packFor(site.template_slug, facts.industry);   // builder item 464: the trade’s own pack
  const tones = (req.tones && req.tones.length ? req.tones : pack.toneDefaults).slice(0, 3);
  const optionCount = Math.min(task.optionCount, tones.length) || task.optionCount;

  // starter facts provided by the CUSTOMER are facts too
  const starterFacts = req.kind === 'starter_site' && req.starter
    ? `\nCUSTOMER-PROVIDED SERVICES (verbatim facts): ${JSON.stringify(req.starter.services || [])}\nGOALS: ${String(req.starter.goals || '').slice(0, 500)}`   // builder item 481: room for their own words and the town
    : '';

  const system = WRITER_SYSTEM_BASE +
    `\n\nVERTICAL GUARDRAILS (${pack.slug}): ${pack.voiceGuardrails}\nVOCABULARY: ${pack.vocabularyHints}`;
  const user =
    `<<<FACTS\n${JSON.stringify(facts)}${starterFacts}\nFACTS>>>\n` +
    `<<<TASK\nWrite ${task.summary}. Fill: ${task.fields}\n` +
    `Directions to offer (${optionCount}): ${tones.slice(0, optionCount).join(', ')}\n` +
    `Owner's instructions: ${String(req.instructions || '').slice(0, 600) || '(none)'}\nTASK>>>`;

  const res = await model(system, user);
  if (!res.ok) return { ok: false, draft_id: null, kind: req.kind, options: 0, dropped_options: 0, missing_facts: [], error: res.error || 'model_failed', model: res.model, ms: Date.now() - t0 };

  const parsed = parseModelJson(res.text);
  if (!parsed || !Array.isArray(parsed.options)) return { ok: false, draft_id: null, kind: req.kind, options: 0, dropped_options: 0, missing_facts: [], error: 'unparseable_output', model: res.model, ms: Date.now() - t0 };

  // sanitize → guard → self-check, per option; violating options are dropped
  // Review Dec 13 (report L16 #2): what the owner typed is theirs to say. "Write a post: 20% off colour
  // this Friday" had its "20%" and "off" refused as invented, since the guard never saw the instructions.
  const starterAllowed = [req.kind === 'starter_site' ? JSON.stringify(req.starter || {}) : '', String(req.instructions || '').slice(0, 600)].join('|');
  const options: WriterOption[] = [];
  let dropped = 0;
  for (const [i, o] of parsed.options.slice(0, 3).entries()) {
    let payload = sanitizePayload(o?.payload, req.kind, facts);
    if (!Object.keys(payload).length) { dropped++; continue; }
    let guard = factGuard(payload, facts, starterAllowed);
    // review Dec 13 (report 25 #2): a first draft is one option, so a sentence the guard can't check is
    // taken out, not the whole draft (withoutUncheckable never adds a word); what's left is checked whole
    if (!guard.ok && req.kind === 'starter_site') {
      const kept = withoutUncheckable(payload, facts, starterAllowed), again = factGuard(kept, facts, starterAllowed);
      if (again.ok && Object.keys(kept).length) { payload = kept; guard = again; }
    }
    const check = selfCheck(payload, facts);
    if (!guard.ok || !check.field_limits_ok) { dropped++; continue; }
    options.push({
      label: String(o?.label || `Direction ${i + 1}`).slice(0, 60),
      tone: String(o?.tone || tones[i] || 'warm').slice(0, 30),
      payload, self_check: check, fact_guard: guard,
    });
  }
  const missing = Array.isArray(parsed.missing_facts) ? parsed.missing_facts.slice(0, 8).map((m) => String(m).slice(0, 200)) : [];
  const assumptions = Array.isArray(parsed.assumptions) ? parsed.assumptions.slice(0, 8).map((m) => String(m).slice(0, 200)) : [];

  if (!options.length) {
    return { ok: false, draft_id: null, kind: req.kind, options: 0, dropped_options: dropped, missing_facts: missing, error: 'all_options_failed_fact_guard', model: res.model, ms: Date.now() - t0 };
  }

  const conf = Math.max(0.5, 0.95 - 0.15 * missing.length - 0.1 * assumptions.length);
  const ins = await svc('presence_ai_drafts?select=id', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      site_id: site.id, kind: req.kind,
      origin: req.recommendation_hash ? 'recommendation' : 'customer_request',
      prompt_summary: `${task.summary}${req.instructions ? ` — “${String(req.instructions).slice(0, 80)}”` : ''}`,
      instructions: String(req.instructions || '').slice(0, 600),
      options, confidence: Math.round(conf * 100) / 100,
      missing_facts: missing, assumptions,
      evidence_used: req.recommendation_hash ? [req.recommendation_hash] : [],
      model: res.model,
    }),
  });
  const id = ins.json?.[0]?.id ?? null;
  if (!id) return { ok: false, draft_id: null, kind: req.kind, options: options.length, dropped_options: dropped, missing_facts: missing, error: 'store_failed', model: res.model, ms: Date.now() - t0 };
  return { ok: true, draft_id: id, kind: req.kind, options: options.length, dropped_options: dropped, missing_facts: missing, model: res.model, ms: Date.now() - t0 };
}

/* ── acceptance: compose (pure) + the unmodified Draft Writer ── */
/** Builder item 758: a question by its words alone (case, spaces and punctuation aside), to tell a drafted
 *  question the site already asks. Pure. */
export const sameQuestion = (q: unknown) => String(q || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

/** A service's name as typed, for finding the same one, and in plain words: letters of any alphabet, no accents, no
 *  punctuation but the + and # that tell two names apart (builder item 739). Pure. */
export const sameName = (n: unknown) => String(n || '').trim().toLowerCase();
export const plainName = (n: unknown) => String(n || '').normalize('NFKD').toLowerCase().replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();

/** Builder item 758: a post's address from its title, numbered past any address the site has used (deleted
 *  and draft posts too: the database holds one address per post for a site, migration 0015). Pure. */
export function freePostSlug(title: string, taken: ReadonlySet<string>): string {
  const base = addressOf(title, 80) || 'update';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) { const s = `${addressOf(base, 79 - String(n).length)}-${n}`; if (!taken.has(s)) return s; }
}

export function composeMerged(current: SnapshotContent, payload: WriterPayload, edits: WriterPayload | null, opts: { takenSlugs?: ReadonlySet<string> } = {}): SnapshotContent {
  const p = edits && Object.keys(edits).length ? edits : payload;  // the customer's edits win entirely
  const merged: SnapshotContent = structuredClone(current);
  if (p.identity) merged.identity = { ...merged.identity, ...p.identity };
  if (p.faqs?.length) {
    // builder item 758 (review Dec 13, 25 #7): a drafted question the site already asks isn't added a second time
    const asked = new Set((merged.faqs || []).map((f) => sameQuestion(f.question)));
    const fresh = p.faqs.filter((f) => { const k = sameQuestion(f.question); if (!k || asked.has(k)) return false; asked.add(k); return true; });
    merged.faqs = [...(merged.faqs || []), ...fresh.map((f, i) => ({
      id: crypto.randomUUID(), question: f.question, answer: f.answer,
      sort_order: (merged.faqs || []).length + i + 1,
    }))];
  }
  if (p.offering_descriptions?.length) {
    const byId = new Map(p.offering_descriptions.map((o) => [o.id, o.description]));
    merged.offerings = (merged.offerings || []).map((o) => byId.has(o.id) ? { ...o, description: byId.get(o.id)! } : o);
  }
  if (p.offerings_new?.length) {
    // builder item 481: + New site puts the owner's services on the site when it is made, so a first draft's
    // service with the same name is the same service: it gets the line written for it (and a price, when it
    // had none), never a second copy
    // builder item 739: nor does a full stop or a space make it another one ("Drain cleaning.")
    const names = (merged.offerings || []).map((o) => o.name);
    const find = (n: string) => {
      const at = names.findIndex((x) => sameName(x) === sameName(n));
      return at >= 0 || !plainName(n) ? at : names.findIndex((x) => plainName(x) === plainName(n));
    };
    const fresh = p.offerings_new.filter((o) => {
      const at = find(o.name);
      if (at < 0) return true;
      const had = merged.offerings[at];
      merged.offerings[at] = { ...had, ...(!String(had.description || '').trim() && o.description ? { description: o.description } : {}), ...(!String(had.price_text || '').trim() && o.price_text ? { price_text: o.price_text } : {}) };
      return false;
    });
    merged.offerings = [...(merged.offerings || []), ...fresh.map((o, i) => ({
      id: crypto.randomUUID(), name: o.name, category: o.category,
      description: o.description, price_text: o.price_text,
      sort_order: (merged.offerings || []).length + i + 1,
    }))];
  }
  if (p.post) {
    // builder item 758 (review Dec 13, 25 #7): "Holiday Hours" beside last year's "Holiday hours" got the same
    // address, the database refused the post, and the receipt still said accepted. It is numbered instead.
    const taken = new Set([...(opts.takenSlugs || []), ...(merged.posts || []).map((x) => String(x.slug || ''))]);
    merged.posts = [...(merged.posts || []), {
      id: crypto.randomUUID(), title: p.post.title,
      slug: freePostSlug(p.post.title, taken),
      body_md: p.post.body_md, excerpt: p.post.excerpt, published_at: new Date().toISOString(),
    }];
  }
  // M9.5B — in-place edits: the same entities, improved (never appended)
  if (p.faqs_edit?.length) {
    const byId = new Map(p.faqs_edit.map((f) => [f.id, f]));
    merged.faqs = (merged.faqs || []).map((f) => byId.has(f.id) ? { ...f, question: byId.get(f.id)!.question, answer: byId.get(f.id)!.answer } : f);
  }
  if (p.posts_edit?.length) {
    const byId = new Map(p.posts_edit.map((x) => [x.id, x]));
    merged.posts = (merged.posts || []).map((x) => byId.has(x.id) ? { ...x, title: byId.get(x.id)!.title, body_md: byId.get(x.id)!.body_md, excerpt: byId.get(x.id)!.excerpt ?? x.excerpt } : x);
  }
  return merged;
}

export interface AcceptResult { ok: boolean; applied_summary: string; error?: string; safety_snapshot_id?: string; partial?: boolean; post_only?: true }   // partial (builder item 677): it stopped with some of the words in the draft; post_only (item 1243): a blog post was kept, and nothing else

// Review Dec 13 (L16 #7): two presses both passed the "proposed" read and added everything twice. An
// accept claims the draft first (resolved_at, set while unclaimed or claimed over two minutes ago), and lets
// go if it doesn't land. No new status: the table's check allows only the four it has.
export const ACCEPT_CLAIM_MS = 120_000;
async function claimDraft(siteId: string, draftId: string): Promise<boolean> {
  const stale = new Date(Date.now() - ACCEPT_CLAIM_MS).toISOString();
  const r = await svc(`presence_ai_drafts?id=eq.${draftId}&site_id=eq.${siteId}&status=eq.proposed&or=(resolved_at.is.null,resolved_at.lt.${encodeURIComponent(stale)})`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ resolved_at: new Date().toISOString() }),
  }).catch(() => null);
  return !!(r && r.ok && Array.isArray(r.json) && r.json.length);
}
const letGo = (siteId: string, draftId: string) => svc(`presence_ai_drafts?id=eq.${draftId}&site_id=eq.${siteId}&status=eq.proposed`, {
  method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ resolved_at: null }),
}).catch(() => null);

export async function acceptDraft(site: SiteRow, draftId: string, optionIndex: number, edits: WriterPayload | null, principal: Principal, current?: { snapshot: Snapshot; mediaManifest: MediaManifestEntry[] } | null): Promise<AcceptResult> {
  const q = await svc(`presence_ai_drafts?id=eq.${draftId}&site_id=eq.${site.id}&status=eq.proposed&select=id,kind,options,prompt_summary&limit=1`);
  if (!q.ok) return { ok: false, applied_summary: '', error: 'read_failed' };   // a read that fails is never "not there"
  const row = q.json?.[0];
  if (!row) return { ok: false, applied_summary: '', error: 'not_found' };
  const opt = (row.options || [])[optionIndex];
  if (!opt) return { ok: false, applied_summary: '', error: 'bad_option' };
  if (!(await claimDraft(site.id, draftId))) return { ok: false, applied_summary: '', error: 'already_accepting' };
  const landed = await acceptClaimed(site, draftId, row, optionIndex, opt, edits, principal, current).catch((e) => ({ ok: false, applied_summary: '', error: String((e as Error)?.message || e).slice(0, 120) }));
  if (!landed.ok) await letGo(site.id, draftId);
  return landed;
}

async function acceptClaimed(site: SiteRow, draftId: string, row: { kind: WriterKind; prompt_summary: string }, optionIndex: number, opt: WriterOption, edits: WriterPayload | null, principal: Principal, current?: { snapshot: Snapshot; mediaManifest: MediaManifestEntry[] } | null): Promise<AcceptResult> {
  const EDIT_CONTRACT = ['edit_identity', 'edit_faq', 'edit_offering', 'edit_post', 'site_polish'];
  let summary = '';
  let safetyId: string | undefined, postOnly = false;
  if (CONTRACT_KINDS.includes(row.kind) || EDIT_CONTRACT.includes(row.kind)) {
    const t = getTemplate(site.template_slug, site.template_version);
    if (!t) return { ok: false, applied_summary: '', error: 'template_missing' };
    // the draft as it is now: the starting point, and the safety copy applySnapshotToDraft sets aside
    const cur = current || await serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: new Date().toISOString() });
    const { snapshot, mediaManifest } = cur;
    // builder item 758: a drafted post is numbered past every address the site has used, deleted and draft
    // posts too, which the draft doesn't hold; a read that fails stops the accept rather than guessing
    const wantsPost = !!(edits && Object.keys(edits).length ? edits : opt.payload).post;
    let takenSlugs: Set<string> | undefined;
    if (wantsPost) {
      const used = await svc(`presence_posts?site_id=eq.${site.id}&select=slug&limit=1000`);
      if (!used.ok || !Array.isArray(used.json)) return { ok: false, applied_summary: '', error: 'read_failed' };
      takenSlugs = new Set(used.json.map((r: { slug?: string }) => String(r.slug || '')));
    }
    // what lands: the edits whole when there are some, as composeMerged lands them (builder item 482: a post the
    // edits took out isn't named as added)
    const landed = edits && Object.keys(edits).length ? edits : opt.payload;
    // builder item 1243: the post is kept as a draft, like one written by hand, and a person publishes it. It came in as
    // published, dated now, so its card said Live and the next publish took it along. The one that still comes in ready
    // is a new site's own first post, before the site has ever been live: the new-site question asked for it.
    const post = landed.post && !(row.kind === 'starter_site' && !site.last_published_at) ? landed.post : undefined;
    const rest: WriterPayload = post ? { ...landed, post: undefined } : landed;
    postOnly = !!post && !Object.values(rest).some((v) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v));
    const merged = composeMerged(snapshot.content, rest, null, { takenSlugs });
    const parts: string[] = [];
    if (landed.identity) parts.push('business copy');
    const nFaq = (landed.faqs || []).length; if (nFaq) parts.push(`${nFaq} answered question${nFaq > 1 ? 's' : ''}`);
    const nOff = (landed.offering_descriptions || []).length; if (nOff) parts.push(`${nOff} item description${nOff > 1 ? 's' : ''}`);
    // builder item 464: in the trade's words ("3 services"), the ones the site is drawn with
    const tw = tradeWords(siteVocab((snapshot.content.settings as { industry?: string } | undefined)?.industry, site.template_slug));
    const nNew = (landed.offerings_new || []).length; if (nNew) parts.push(`${nNew} ${nNew > 1 ? tw.many : tw.one}`);
    if (landed.post) parts.push(post ? 'a blog post, as a draft' : 'an update');
    const nFqE = (landed.faqs_edit || []).length; if (nFqE) parts.push(`${nFqE} improved answer${nFqE > 1 ? 's' : ''}`);
    const nPoE = (landed.posts_edit || []).length; if (nPoE) parts.push(`${nPoE} improved update${nPoE > 1 ? 's' : ''}`);
    summary = `Accepted a drafted proposal: ${parts.join(', ') || row.prompt_summary}`;
    // the draft's own colours, fonts and custom code go through as they are: the gate writes
    // the style layer it's handed (REPLACE), so leaving it out cleared them
    if (!postOnly) {
      const { applySnapshotToDraft } = await import('../lib/draft_writer.ts');   // loaded when words are written, not at every wake
      const applied = await applySnapshotToDraft(
        site,
        { content: merged, media_manifest: mediaManifest, content_contract_version: snapshot.content_contract_version, template_slug: site.template_slug, template_version: site.template_version, dev_customization: snapshot.dev_customization ?? null },
        principal, summary, cur,
      );
      if (!applied.ok) return { ok: false, applied_summary: '', error: applied.error || 'apply_failed', partial: applied.partial };
      safetyId = applied.safety_snapshot_id;   // review Dec 13 (01 #4): the draft set aside, so Versions can keep it
    }
    if (post) {
      const id = crypto.randomUUID();
      const w = await svc('presence_posts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id, site_id: site.id, title: post.title, slug: freePostSlug(post.title, takenSlugs || new Set()), body_md: post.body_md, excerpt: post.excerpt || '', status: 'draft', noindex: false }) }).catch(() => null);
      if (!w || !w.ok) return { ok: false, applied_summary: '', error: 'post_not_saved', ...(postOnly ? {} : { partial: true }) };
      await writeChangeEvent({ siteId: site.id, entityType: 'post', entityId: id, action: 'create', summary: 'Added a blog post drafted with help', principal, provenance: 'ai_approved', fields: ['title', 'body_md'] }).catch(() => {});
    }
  } else {
    summary = `Kept as a document: ${row.prompt_summary}`;
  }

  // the site's draft holds it now: the mark is tried three times. Only if all three fail could a press
  // more than two minutes later (the claim's limit) apply it again; the log says so (review of PR 698)
  const mark = () => svc(`presence_ai_drafts?id=eq.${draftId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'accepted', chosen_option: optionIndex, applied_summary: summary, resolved_at: new Date().toISOString() }),
  }).catch(() => null);
  let done = await mark();
  for (let i = 0; i < 2 && !(done && done.ok); i++) done = await mark();
  if (!done || !done.ok) console.warn('[writer] accepted, but the draft row wasn’t marked after three tries; a press after two minutes could apply it again');
  return { ok: true, applied_summary: summary, ...(safetyId ? { safety_snapshot_id: safetyId } : {}), ...(postOnly ? { post_only: true as const } : {}) };
}

export async function discardDraft(site: SiteRow, draftId: string): Promise<boolean> {
  const r = await svc(`presence_ai_drafts?id=eq.${draftId}&site_id=eq.${site.id}&status=eq.proposed`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'discarded', resolved_at: new Date().toISOString() }),
  });
  return r.ok && Array.isArray(r.json) && r.json.length > 0;
}
