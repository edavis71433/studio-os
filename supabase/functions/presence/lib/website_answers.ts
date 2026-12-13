// ── A customer's questionnaire answers, read for + New site (builder list item 483) ───────────
// The client's questionnaire never fed the first draft, so the studio typed their three services, their
// town and the tone again. The ready "New website questionnaire" (lib/starter_questionnaire.ts) asks for
// exactly those; this reads a submitted one back into + New site's boxes. Only the questions it knows by
// their keys count, so a studio's own questionnaire with other questions is never guessed at.
// Pure: no I/O.
import { isQuestionnaireTitle } from './starter_questionnaire.ts';
import { DRAFT_TONES } from './design_gallery.ts';

export interface WebsiteAnswers { services: string[]; town: string; different: string; tone: string; what_you_do: string }
/** The questions + New site can use, by key. */
export const DRAFT_KEYS: readonly string[] = ['services', 'area', 'different', 'sound'];

const oneLine = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The three things they offer, from however they wrote them: one on each line, or a list with commas. Bullets,
 *  numbers and "and" at the start go; no repeats; three at most, 80 characters each. Pure. */
export function servicesOf(text: unknown): string[] {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return [];
  const lines = raw.includes('\n') ? raw.split('\n') : raw.split(/[;,]|\s+and\s+(?=[^,;]*$)/i);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of lines) {
    const s = oneLine(l.replace(/^\s*(?:[-*•·]|\d+[.)]|and\s)\s*/i, ''), 80).replace(/[.;,]+$/, '').trim();
    const k = s.toLowerCase();
    if (!s || seen.has(k)) continue;
    seen.add(k); out.push(s.charAt(0).toUpperCase() + s.slice(1));
    if (out.length === 3) break;
  }
  return out;
}

/** One of the five voices' keys from the client's pick ("Upbeat and fun" → "upbeat"), or ''. Pure. */
export function toneOf(text: unknown): string {
  const t = oneLine(text, 60).toLowerCase();
  return DRAFT_TONES.find((x) => x.label.toLowerCase() === t)?.key || '';
}

/** The answers + New site fills its boxes with. Pure. */
export function answersOf(answers: Record<string, unknown> | null | undefined): WebsiteAnswers {
  const a = (answers && typeof answers === 'object' ? answers : {}) as Record<string, unknown>;
  return {
    services: servicesOf(a.services),
    town: oneLine(String(a.area ?? '').split(/\r?\n/)[0], 80),
    different: oneLine(a.different, 300),
    tone: toneOf(a.sound),
    what_you_do: oneLine(a.what_you_do, 300),
  };
}

/** Does this give + New site anything to fill in? Pure. */
export const answersUseful = (w: WebsiteAnswers): boolean => !!(w.services.length || w.town || w.different || w.tone);

export interface SurveyRow { id: string; title?: string | null; questions?: Array<{ key?: string }> | null }
export interface ResponseRow { survey_id: string; answers?: Record<string, unknown> | null; submitted_at?: string | null }

/** The newest submitted questionnaire that asks at least one of the draft's questions and answered it, with what
 *  it says, or null. Only surveys whose title says questionnaire count (the portal's own test). Pure. */
export function pickAnswers(surveys: readonly SurveyRow[], responses: readonly ResponseRow[]): { survey: SurveyRow; answered_at: string; answers: WebsiteAnswers } | null {
  const asks = new Map(surveys.filter((s) => isQuestionnaireTitle(s.title) && (s.questions || []).some((q) => DRAFT_KEYS.includes(String(q?.key || '')))).map((s) => [s.id, s]));
  const newest = [...responses].filter((r) => asks.has(r.survey_id)).sort((x, y) => String(y.submitted_at || '').localeCompare(String(x.submitted_at || '')));
  for (const r of newest) {
    const answers = answersOf(r.answers);
    if (answersUseful(answers)) return { survey: asks.get(r.survey_id)!, answered_at: String(r.submitted_at || ''), answers };
  }
  return null;
}
