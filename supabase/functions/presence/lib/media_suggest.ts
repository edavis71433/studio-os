// ── AI-proposed alt text + tags + caption for a photograph (propose-then-approve)
// The chore we make owners do by hand — writing alt text — becomes ONE TAP: the
// vision model PROPOSES alt + a few tags + a caption from the image; the owner
// accepts or edits before anything is saved. Nothing here writes to the media
// row; the proposal is returned to the UI and applied only on the owner's word.
//
// This file is the PURE, deterministic core: the tight prompt, and the parsing /
// sanitizing / clamping / junk-rejection of the model's reply. It never fabricates
// a suggestion and never trusts the model's output — every field is bounded and
// scrubbed before it can reach a field the owner sees. The model call is injected
// (VisionFn) so the whole flow is testable with no network.
import type { VisionFn } from '../writer/vision.ts';
import { checkDraft, hintsAtHealth, NOBODY, PHOTO_WORDS_MAX, unkindly, wordsRules, type About } from './photo_words.ts';   // builder item 776: one set of rules for the words

export const SUGGEST_MAX_ALT = PHOTO_WORDS_MAX;      // alt text is short by law of good a11y
export const SUGGEST_MAX_CAPTION = 160;  // one calm line
export const SUGGEST_MAX_TAGS = 6;       // a few, not a pile

export interface Suggestion { alt: string; tags: string[]; caption: string; }

// The tight, injection-hardened task the model answers. Kept deterministic so the
// prompt is part of the frozen, testable surface.
export const suggestSystem = (about: Pick<About, 'health'>): string => `You describe ONE business photograph for a website's media library.
Respond with ONLY a JSON object, nothing else:
{ "alt": string, "words_in_picture": string, "tags": string[], "caption": string }
The rules for "alt", the description a screen reader says:
${wordsRules(about)}
The rest:
- "words_in_picture": the words you can read in the photo, such as a sign, or "".
- "tags": 3 to ${SUGGEST_MAX_TAGS} short lowercase keyword tags (one or two words each) from what's visible.
- "caption": one short human caption, at most ${SUGGEST_MAX_CAPTION} characters, with the same rules about people.
- Describe only what you can see. Never invent names, prices, or claims. If unclear, describe it generally.`;
export const SUGGEST_SYSTEM = suggestSystem(NOBODY);

export const SUGGEST_USER = 'Describe this photograph as JSON with alt, tags, and caption. Only what is visible.';

// Control characters to strip from any model-supplied line (C0 range + DEL).
const CONTROL = /[\x00-\x1f\x7f]+/g;

// ── sanitizers ────────────────────────────────────────────────────────────────
/** One display line: strip HTML-ish, control chars, collapse whitespace, clamp. */
function cleanLine(v: unknown, max: number): string {
  let s = String(v ?? '');
  s = s.replace(/<[^>]*>/g, ' ');    // no markup ever
  s = s.replace(CONTROL, ' ');       // no control chars
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > max) s = s.slice(0, max).trim();
  return s;
}

/** Tags: lowercase, keep letters/digits/space/hyphen, dedupe, cap the count. */
function cleanTags(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : (typeof v === 'string' ? String(v).split(/[,;]/) : []);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    let tag = String(t ?? '').toLowerCase();
    tag = tag.replace(/<[^>]*>/g, ' ').replace(/[^a-z0-9 -]+/g, ' ').replace(/\s+/g, ' ').trim();
    tag = tag.replace(/^-+|-+$/g, '').slice(0, 30).trim();
    if (tag.length < 2 || seen.has(tag) || unkindly(tag)) continue;   // builder item 1013
    seen.add(tag); out.push(tag);
    if (out.length >= SUGGEST_MAX_TAGS) break;
  }
  return out;
}

/** Turn a raw parsed object into a clean, bounded Suggestion — or null if junk. */
export function sanitizeSuggestion(raw: unknown, about: About = NOBODY): Suggestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const words = checkDraft(r.alt, about, r.words_in_picture);
  if (!words.ok) return null;   // no usable description → not a suggestion
  const alt = words.words;
  const tags = cleanTags(r.tags);
  let caption = cleanLine(r.caption, SUGGEST_MAX_CAPTION);
  if (hintsAtHealth(caption, about.health) || unkindly(caption)) caption = '';
  // Don't echo the alt verbatim as the caption — that's noise, not a caption.
  if (caption && caption.toLowerCase() === alt.toLowerCase()) caption = '';
  return { alt, tags, caption };
}

/** Extract the JSON object from a model reply (may be fenced or wrapped in prose). */
export function parseSuggestion(modelText: string, about: About = NOBODY): Suggestion | null {
  const text = String(modelText ?? '');
  // Prefer a fenced block, else the first {...} span.
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let obj: unknown;
  try { obj = JSON.parse(candidate.slice(start, end + 1)); } catch { return null; }
  return sanitizeSuggestion(obj, about);
}

/** Encode raw image bytes to base64 for the vision API (chunked; large-safe). */
export function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export interface SuggestResult {
  ok: boolean;
  suggestion?: Suggestion;
  error?: string;
  usage?: { model: string | null; input_tokens?: number; output_tokens?: number };
}

/** Orchestrate one suggestion: send the image to the injected model, then parse
 *  + sanitize the reply into a bounded proposal. Never throws; a failure is a
 *  plain result. The model is injected, so this is fully testable with no network. */
export async function suggestFromImage(vision: VisionFn, imageBytes: Uint8Array, mime: string, about: About = NOBODY): Promise<SuggestResult> {
  if (!imageBytes || imageBytes.length === 0) return { ok: false, error: 'no_image' };
  const r = await vision({ b64: bytesToB64(imageBytes), mime }, suggestSystem(about), SUGGEST_USER);
  if (!r.ok) return { ok: false, error: r.error || 'model_error' };
  const suggestion = parseSuggestion(r.text, about);
  if (!suggestion) return { ok: false, error: 'unparseable', usage: { model: r.model, input_tokens: r.input_tokens, output_tokens: r.output_tokens } };
  return { ok: true, suggestion, usage: { model: r.model, input_tokens: r.input_tokens, output_tokens: r.output_tokens } };
}
