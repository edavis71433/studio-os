// ── What was asked of a client, as one list (builder item 810, Dec 19 2026) ───────────────────
// The Dec 15 whole-app trace found five ways to ask a client for something on a project page
// (+ Request, Send the website draft, + Survey, + New website questionnaire, and each file's Ask them
// to approve), each answered in its own card. Underneath they are two kinds of request, and the client
// already sees both on their Home under Needs you:
//   an approval   an OK on a file, on the website draft, or on anything else; Approve or ask for a change
//   a survey      a question, the New website questionnaire, an older survey, or "How did we do?"
// The studio now asks through one door, POST /projects/:id/asks (routes/project_delivery.ts), which
// makes the same request each old button made, and reads one list back here, the answers in it.
// Pure: the route reads the rows, this says what the list is.
import { isQuestionnaireTitle } from './starter_questionnaire.ts';
import type { SurveyAnswer } from './survey_answers.ts';
import { surveySaid } from './survey_answers.ts';   // builder item 863: the project survey's answers
import { remindedSince } from './project_steps.ts';   // builder item 437's rule: a reminder counts since it was last asked

/** What the one door takes. */
export const ASK_KINDS = ['question', 'file', 'ok', 'website', 'questionnaire'] as const;
export type AskDoorKind = typeof ASK_KINDS[number];
export const isAskKind = (k: unknown): k is AskDoorKind => (ASK_KINDS as readonly string[]).includes(String(k));
/** What the list says an ask is: the five, plus the surveys made before them ("survey") and the
 *  one-question rating ("rating", lib/csat.ts). */
export type AskKind = AskDoorKind | 'rating' | 'survey';
/** Where an ask stands: waiting on them, what came back, or taken back by the studio before they answered. */
export type AskState = 'waiting' | 'answered' | 'approved' | 'changes' | 'declined' | 'closed' | 'taken_back';

/** A question asked through the door is a survey of one question under this key, in their words. */
export const QUESTION_KEY = 'question';
export const QUESTION_MAX = 300;
/** The survey a question makes. Pure. */
export function questionSurvey(text: string): { title: string; questions: Array<{ key: string; label: string; type: 'text' }> } {
  const q = String(text ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, QUESTION_MAX);
  return { title: q.slice(0, 200), questions: [{ key: QUESTION_KEY, label: q, type: 'text' }] };
}

type Q = { key?: unknown; type?: unknown };
const questionsOf = (s: { questions?: unknown }): Q[] => (Array.isArray(s?.questions) ? s.questions as Q[] : []);
/** A survey that is one question asked through the door. Pure. */
export const isQuestionSurvey = (s: { questions?: unknown }): boolean => {
  const qs = questionsOf(s);
  return qs.length === 1 && qs[0]?.key === QUESTION_KEY;
};
/** What a survey is, as an ask. Pure. */
export function surveyKind(s: { title?: unknown; questions?: unknown }): AskKind {
  if (isQuestionSurvey(s)) return 'question';
  if (questionsOf(s).some((q) => q?.key === 'csat')) return 'rating';   // lib/csat.ts CSAT_QUESTION_KEY
  if (isQuestionnaireTitle(s?.title)) return 'questionnaire';
  return 'survey';
}
/** What an approval is, as an ask. Pure. */
export const approvalKind = (subjectType: unknown): AskKind =>
  subjectType === 'deliverable' ? 'file' : subjectType === 'website' ? 'website' : 'ok';

export interface ClientAsk {
  /** the approval's or the survey's own id */
  id: string;
  kind: AskKind;
  title: string;
  state: AskState;
  /** still waiting past the day they were asked to answer by, on the studio's own day */
  overdue: boolean;
  due_date: string | null;
  asked_at: string | null;
  answered_at: string | null;
  /** what came back in their words: the answer to a question, the note with an OK, a rating */
  answer: string;
  /** a file ask's file */
  file_id?: string | null;
  /** when the last reminder went (lib/client_reminders.ts, lib/approvals.ts) */
  reminded_at?: string | null;
  /** how many answered a survey with more than one question (Show answers reads them) */
  answers?: number;
  /** builder item 863: the project survey's answer, question by question (lib/survey_answers.ts) */
  said?: Array<{ label: string; text: string }>;
}

type ApprovalRow = { id?: unknown; subject_type?: unknown; subject_id?: unknown; title?: unknown; status?: unknown; due_date?: unknown; requested_at?: unknown; created_at?: unknown; decided_at?: unknown; decision_note?: unknown; last_reminded_at?: unknown; deleted_at?: unknown };
type SurveyRow = { id?: unknown; title?: unknown; questions?: unknown; status?: unknown; created_at?: unknown; updated_at?: unknown; asked_at?: unknown; last_reminded_at?: unknown; deleted_at?: unknown };
type ResponseRow = { survey_id?: unknown; answers?: unknown; status?: unknown; submitted_at?: unknown; deleted_at?: unknown };

/** Builder item 1062: an OK the studio took back, told from one a newer ask replaced by the time it was done. A question, a
 *  survey or the questionnaire is closed instead, which nothing else does to one. Pure. */
export const takenBack = (a: { status?: unknown; decided_at?: unknown } | null | undefined): boolean => a?.status === 'superseded' && !!a.decided_at;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (v: unknown): string | null => { const s = String(v ?? '').slice(0, 10); return DAY.test(s) ? s : null; };
const iso = (v: unknown): string | null => (v && !Number.isNaN(Date.parse(String(v))) ? String(v) : null);
const DECIDED: Record<string, AskState> = { approved: 'approved', changes_requested: 'changes', rejected: 'declined' };

/** The one list. `today` is the studio's own day (YYYY-MM-DD): an ask is overdue once a day past its
 *  date. A replaced approval (superseded: a newer ask for the same thing took its place) is left out,
 *  so is anything removed; one the studio took back stays on it and says so. What still waits on them comes first, newest first; then what came back,
 *  newest answer first. Pure. */
export function asksOf(inp: { approvals: ApprovalRow[]; surveys: SurveyRow[]; responses: ResponseRow[]; after?: SurveyAnswer[] }, today: string): ClientAsk[] {
  const out: ClientAsk[] = [];
  for (const a of inp.approvals || []) {
    if (!a || a.deleted_at) continue;
    const status = String(a.status ?? '');
    const state: AskState | null = status === 'pending' ? 'waiting' : takenBack(a) ? 'taken_back' : DECIDED[status] || null;
    if (!state) continue;   // replaced by a newer one, or anything else: not an ask any more
    const due = day(a.due_date);
    out.push({
      id: String(a.id), kind: approvalKind(a.subject_type), title: String(a.title ?? '').trim(), state,
      overdue: state === 'waiting' && !!due && due < today, due_date: due,
      asked_at: iso(a.requested_at) || iso(a.created_at), answered_at: state === 'waiting' ? null : iso(a.decided_at),
      answer: state === 'waiting' || state === 'taken_back' ? '' : String(a.decision_note ?? '').trim(),
      ...(a.subject_type === 'deliverable' ? { file_id: a.subject_id ? String(a.subject_id) : null } : {}),
      ...(state === 'waiting' && remindedSince(a.last_reminded_at, a.requested_at || a.created_at) ? { reminded_at: iso(a.last_reminded_at) } : {}),
    });
  }
  const bySurvey = new Map<string, ResponseRow[]>();
  for (const r of inp.responses || []) {
    if (!r || r.deleted_at || r.status !== 'submitted') continue;
    const k = String(r.survey_id ?? '');
    bySurvey.set(k, [...(bySurvey.get(k) || []), r]);
  }
  for (const s of inp.surveys || []) {
    if (!s || s.deleted_at) continue;
    const kind = surveyKind(s);
    const got = (bySurvey.get(String(s.id)) || []).slice().sort((x, y) => String(x.submitted_at ?? '').localeCompare(String(y.submitted_at ?? '')));
    const first = got[0];
    const state: AskState = got.length ? 'answered' : s.status === 'active' ? 'waiting' : s.status === 'closed' ? 'taken_back' : 'closed';
    const answers = (first?.answers && typeof first.answers === 'object' ? first.answers : {}) as Record<string, unknown>;
    const answer = kind === 'question' ? String(answers[QUESTION_KEY] ?? '').trim() : kind === 'rating' ? String(answers.csat ?? '').trim() : '';
    out.push({
      id: String(s.id), kind, title: String(s.title ?? '').trim(), state, overdue: false, due_date: null,
      asked_at: iso(s.asked_at) || iso(s.created_at), answered_at: first ? iso(first.submitted_at) : state === 'taken_back' ? iso(s.updated_at) : null, answer,
      ...(kind === 'questionnaire' || kind === 'survey' ? { answers: got.length } : {}),
      ...(state === 'waiting' && remindedSince(s.last_reminded_at, s.asked_at) ? { reminded_at: iso(s.last_reminded_at) } : {}),
    });
  }
  // builder item 863: the survey that goes with Wrap up's "Ask for a review". Only what came back is
  // listed: the card above already says when it was asked, and nobody is reminded to answer it
  for (const a of inp.after || []) {
    out.push({ id: `after-${a.id}`, kind: 'survey', title: 'How did it go?', state: 'answered', overdue: false, due_date: null,
      asked_at: iso(a.asked_at), answered_at: iso(a.at), answer: '', said: surveySaid(a.message) });
  }
  const at = (x: ClientAsk) => String((x.state === 'waiting' ? x.asked_at : x.answered_at || x.asked_at) || '');
  return out.sort((x, y) => {
    const wx = x.state === 'waiting' ? 0 : 1, wy = y.state === 'waiting' ? 0 : 1;
    if (wx !== wy) return wx - wy;
    return at(y).localeCompare(at(x));
  });
}
