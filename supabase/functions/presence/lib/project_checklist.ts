// ── The studio's standard delivery checklist ─────────────────────────────────
// A converted deal used to become an EMPTY project: "PROGRESS 0% · 0/0 tasks",
// forever, because progress is computed from tasks (lib/service_delivery.ts
// progressOf) and there were none. The studio's real delivery is the same ten
// steps every time, so the project now starts as that checklist — ten steps,
// each worth exactly 10%, so the bar moves the moment work does.
//
// DISTINCT FROM lib/project_templates.ts. That is the OPTIONAL, milestone-shaped
// starter a studio picks in the New Project form ("Website build"). This is the
// UNCONDITIONAL spine of a deal→project handoff: fewer, flatter, and — the part
// a template can never be — partly SELF-TICKING. Two of these steps are facts
// the system already owns, so they must not wait on a human to remember them:
//
//   agreement_signed  ← the contract-sign path (routes/sales.ts)
//   deposit_paid      ← a purpose='deposit' invoice marked paid (stripe-webhook)
//   site_live         ← the customer's site reaching status 'live' (routes/publish.ts
//                       and the reconcile that finalizes an async deploy)
//
// THE KEY IS THE `source` COLUMN. presence_tasks.source is free text (0075,
// default 'manual'; the picker template writes 'template'), so each step carries
// `checklist:<key>`. That makes the auto-tick a single WHERE-matched PATCH
// against ONE addressable row — no title matching, no positional guessing, and
// no second table. It is also what makes the tick IDEMPOTENT: the PATCH filters
// on `status=neq.done`, so a re-fired Stripe webhook or a re-published site
// matches zero rows and changes nothing.
//
// CLIENT VISIBILITY follows the convention applyTemplate already established
// (routes/projects.ts): a task is shared with the customer exactly when it
// NEEDS THE CUSTOMER TO ACT — `client_visible = client_action_required`. Seven
// of these ten are the studio's own work and stay internal; the three that are
// genuinely the client's homework are shared, and are therefore titled in the
// client's voice, because the portal renders the raw title on their to-do card.
//
// …BUT SEEING AN ASK IS NOT THE SAME AS SETTLING IT. Those two booleans answer
// two different questions and the checklist needs different answers:
//
//   client_visible          → may the customer SEE this row?          yes ×3
//   client_action_required  → is the customer the one being ASKED?    yes ×3
//   may the customer TICK IT DONE themselves?                          NO ×10
//
// The third question is NOT a third column. It is already answered by `source`,
// because "who gets to assert this step is finished" is the checklist's whole
// point: three of the ten tick themselves from facts the system owns (above),
// and NONE of the ten was ever meant to move on a claim. Only the studio knows
// whether the questionnaire really came back — and the studio's progress bar is
// computed from these very rows (progressOf), so a customer ticking "Send your
// content and photos" would move THE STUDIO'S number on evidence the studio
// does not have. So: a `checklist:` row is OPERATOR-VERIFIED. See clientMayTick
// below — the one predicate, read by routes/client_delivery.ts (the server-side
// refusal) and mirrored by client.html (which simply omits the Mark done
// button). Ordinary manual/template tasks are untouched: they carry no
// `checklist:` source, so they keep the client Mark-done button they have had
// since P2-D.
//
// Pure data + pure helpers. Every insert/update lives in lib/service_bridge.ts.
import { compareOrder, deriveTaskState } from './service_delivery.ts';   // builder item 810: the one progress list

export interface ChecklistStep {
  /** stable id — persisted as presence_tasks.source = `checklist:<key>`. NEVER rename. */
  key: string;
  title: string;
  /** true → the CUSTOMER has to do this, so it is shared with them and appears
   *  in the portal's "Your to-dos" as their ask. READ-ONLY there: the studio
   *  ticks it when the thing actually arrives (see clientMayTick). */
  clientAction?: boolean;
  /** documents that the system ticks this step itself (see the tick call sites). */
  auto?: 'contract_signed' | 'deposit_paid' | 'site_live';
  /** the Projects board's column while this is the step a project is on
   *  (lib/service_delivery.ts boardFacts, ProjectStage) — the starter template's
   *  four milestones: kickoff & brief, design & first draft, review & revisions, launch. */
  stage: 'kickoff' | 'design' | 'review' | 'launch';
}

export const CHECKLIST_SOURCE_PREFIX = 'checklist:';
/** The presence_tasks.source value that addresses one step of one project. */
export const checklistSource = (key: string): string => `${CHECKLIST_SOURCE_PREFIX}${key}`;

/** Is this presence_tasks row one of the delivery checklist's steps? */
export const isChecklistSource = (source: unknown): boolean =>
  String(source ?? '').startsWith(CHECKLIST_SOURCE_PREFIX);

/** May the CLIENT mark this task done themselves?
 *
 *  NO for every checklist step, including the three that are addressed to them.
 *  They still SEE those three and are still asked for them — client_visible and
 *  client_action_required both stay true — but the tick is the studio's, because
 *  the studio's progress bar is computed from these rows and only the studio can
 *  see that the questionnaire actually arrived. A checklist step is settled by
 *  EVIDENCE (a signed contract, a paid deposit, a live site) or by the operator
 *  looking at the thing; never by a claim.
 *
 *  YES for everything else — a manual task or a starter-template task
 *  (lib/project_templates.ts) flagged client_action_required keeps the Mark done
 *  button it has had since P2-D. Nothing about those rows changes.
 *
 *  Enforced server-side in routes/client_delivery.ts (handleClientTaskDone) and
 *  mirrored in client.html, which omits the button. The UI is the courtesy; the
 *  route is the rule. */
export const clientMayTick = (source: unknown): boolean => !isChecklistSource(source);

/** The ten steps, in delivery order. Ten steps = 10% each, by construction —
 *  nothing stores that number, progressOf just counts done/total. */
export const DELIVERY_CHECKLIST: ChecklistStep[] = [
  { key: 'agreement_signed',       title: 'Agreement signed',                    auto: 'contract_signed', stage: 'kickoff' },
  { key: 'deposit_paid',           title: 'Deposit paid',                        auto: 'deposit_paid', stage: 'kickoff' },
  // The client's homework — titled as the ASK, because this exact string is what
  // client.html prints on their to-do card. "Questionnaire returned" is the
  // studio's word for a thing the client has not done yet.
  { key: 'questionnaire_returned', title: 'Send back your project questionnaire', clientAction: true, stage: 'kickoff' },
  { key: 'content_received',       title: 'Send your content and photos',         clientAction: true, stage: 'kickoff' },
  { key: 'draft_shared',           title: 'Design draft shared',                  stage: 'design' },
  { key: 'client_review',          title: 'Review the design draft',              clientAction: true, stage: 'review' },
  { key: 'revisions',              title: 'Revisions',                            stage: 'review' },
  { key: 'domain_connected',       title: 'Domain connected',                     stage: 'launch' },
  { key: 'site_live',              title: 'Site live',                            auto: 'site_live', stage: 'launch' },
  { key: 'handover',               title: 'Handover',                             stage: 'launch' },
];

/** Lookup by key (null for anything not in the list). */
export const checklistStep = (key: string): ChecklistStep | null =>
  DELIVERY_CHECKLIST.find((s) => s.key === key) || null;

/** The board stage of the step a `checklist:<key>` source addresses — null for
 *  anything else (lib/service_delivery.ts boardFacts reads it through the route). */
export const checklistStageOf = (source: unknown): ChecklistStep['stage'] | null => {
  const key = checklistKeyOf(source);
  return key ? checklistStep(key)?.stage ?? null : null;
};

/** The key a `checklist:<key>` source addresses — null for anything else
 *  (`manual`, `template`, empty). The inverse of checklistSource, and the one
 *  place a source string is turned back into a step. */
export function checklistKeyOf(source: unknown): string | null {
  const s = String(source ?? '');
  if (!s.startsWith(CHECKLIST_SOURCE_PREFIX)) return null;
  const key = s.slice(CHECKLIST_SOURCE_PREFIX.length);
  return checklistStep(key) ? key : null;   // an unknown key is not one of OUR ten
}

/** ONE row builder — every insert of a checklist step, whether it comes from the
 *  handoff seeder (all ten) or from the studio's picker (a subset), goes through
 *  here, so a picked step is byte-for-byte what the seeder would have written.
 *  `i` is the step's CANONICAL index, not its position in the subset: sort_order
 *  is a property of the step, so a step added late still lands in delivery order
 *  among its siblings. */
const checklistRow = (siteId: string, projectId: string, s: ChecklistStep, i: number): Record<string, unknown> => ({
  site_id: siteId,
  project_id: projectId,
  title: s.title,
  detail: '',
  status: 'todo',
  priority: 'normal',
  // Both stay true for the client's three: they SEE it, and it IS their ask.
  // What they cannot do is tick it — that is read off `source` below, not off
  // either of these flags (clientMayTick).
  client_visible: s.clientAction === true,
  client_action_required: s.clientAction === true,
  sort_order: i * 10,
  source: checklistSource(s.key),
});

/** The rows to insert for a project, in order. Pure — the caller supplies ids.
 *  sort_order strides by 10 so a studio can hand-insert between steps later
 *  (the same stride nextSortOrder/applyTemplate use). */
export function checklistRows(siteId: string, projectId: string): Array<Record<string, unknown>> {
  return DELIVERY_CHECKLIST.map((s, i) => checklistRow(siteId, projectId, s, i));
}

/** The rows to insert for SOME of the steps — the studio picking known steps off
 *  the Tasks card. Always in canonical delivery order, whatever order the caller
 *  asked in; unknown keys are dropped (the caller validates and reports them).
 *  Identical row shape to checklistRows, by construction. */
export function checklistRowsFor(siteId: string, projectId: string, keys: Iterable<string>): Array<Record<string, unknown>> {
  const want = new Set<string>();
  for (const k of keys) want.add(String(k ?? ''));
  const out: Array<Record<string, unknown>> = [];
  DELIVERY_CHECKLIST.forEach((s, i) => { if (want.has(s.key)) out.push(checklistRow(siteId, projectId, s, i)); });
  return out;
}

/** One step of the checklist AS IT STANDS ON A PROJECT — the catalog entry plus
 *  whether this project already holds it. This is what the studio's picker
 *  renders, so the ten steps are described in exactly ONE place and the page
 *  never carries its own copy of the list. */
export interface ChecklistSlot {
  key: string;
  title: string;
  /** the client sees this step and it is THEIR ask (still operator-ticked) */
  client_action: boolean;
  /** the fact that ticks this step by itself, or null for a hand-ticked step */
  auto: string | null;
  /** this project already holds a LIVE row for the step → never offer it again */
  present: boolean;
  /** the present row's status ('todo' … 'done'), null when absent */
  status: string | null;
}

/** Merge the canonical ten with a project's task rows (which must carry `source`
 *  and `status`). Pure: no reads, no order surprises — always ten slots, in
 *  delivery order. Soft-deleted rows must be filtered out by the CALLER, because
 *  the uniqueness rule they mirror (presence_tasks_project_checklist_uq) is
 *  itself partial on `deleted_at is null`: a step the studio deleted is genuinely
 *  absent and may be added again. */
export function checklistState(tasks: Array<{ source?: unknown; status?: unknown }>): ChecklistSlot[] {
  const held = new Map<string, string>();
  for (const t of tasks || []) {
    const key = checklistKeyOf(t?.source);
    if (key && !held.has(key)) held.set(key, String(t?.status ?? 'todo'));
  }
  return DELIVERY_CHECKLIST.map((s) => ({
    key: s.key,
    title: s.title,
    client_action: s.clientAction === true,
    auto: s.auto || null,
    present: held.has(s.key),
    status: held.get(s.key) ?? null,
  }));
}

/** The steps a project does NOT yet hold, in delivery order — what "add all the
 *  standard steps" adds, and what makes that button idempotent. */
export const missingChecklistKeys = (tasks: Array<{ source?: unknown; status?: unknown }>): string[] =>
  checklistState(tasks).filter((s) => !s.present).map((s) => s.key);

// ── One progress list (builder item 810, Dec 19 2026) ─────────────────────────
// The Dec 15 whole-app trace found three progress lists on a project: these ten standard
// steps, the free tasks, and milestones, with "Mark milestone complete" and "Mark complete"
// in different places. Now there is one list, and each row is a step: what it is, who does
// it (the studio, or the client) and where it stands. Nothing is lost on the way in:
//   - every task is a step, a standard step or a free one;
//   - a milestone with steps of its own is their PHASE (a heading in the list, done when
//     they are: routes/projects.ts followPhase keeps its status in step);
//   - a milestone with no steps of its own is a step itself, ticked as the milestone it is.
//     Migration 0637 makes each of those a task once (source 'milestone', milestone_id the
//     milestone itself), so it is then the one step of its own phase, never two rows.
// Order: the phases in their order, each with its steps; then the steps in no phase.
// Pure: the routes read the rows, this says what the list is.

export type StepOwner = 'studio' | 'client';
/** Where a step stands, in the page's words: To do, Doing, Blocked, Waiting on them, Done. */
export type StepState = 'todo' | 'doing' | 'blocked' | 'waiting' | 'done';
export interface ProgressStep {
  /** the task's id, or the milestone's for a milestone that is a step of its own */
  id: string;
  kind: 'task' | 'milestone';
  title: string;
  owner: StepOwner;
  state: StepState;
  /** the row's own status (todo … done for a task; open or complete for a milestone) */
  status: string;
  due_date: string | null;
  overdue: boolean;
  client_visible: boolean;
  /** the milestone this step belongs to, when it has one the viewer may see */
  phase: { id: string; title: string } | null;
  /** the standard step's key (agreement_signed …), null for any other step */
  standard: string | null;
  /** one of the three standard steps that tick themselves from evidence */
  ticks_itself: boolean;
  /** the client may tick it themselves in their portal (their own free step) */
  client_may_tick: boolean;
  last_reminded_at?: string | null;
}
type StepTask = { id?: unknown; title?: unknown; status?: unknown; source?: unknown; milestone_id?: unknown; client_visible?: unknown; client_action_required?: unknown; due_date?: unknown; sort_order?: number | null; created_at?: string | null; deleted_at?: unknown; asked_at?: unknown; last_reminded_at?: unknown };
type StepMilestone = { id?: unknown; title?: unknown; status?: unknown; client_visible?: unknown; due_date?: unknown; sort_order?: number | null; created_at?: string | null; deleted_at?: unknown };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOrNull = (v: unknown): string | null => { const s = String(v ?? '').slice(0, 10); return DAY.test(s) ? s : null; };
/** Builder item 437's rule: a reminder counts only since the step was last put to the client (asked_at);
 *  one from an earlier time it was put to them says nothing. Pure. */
export function remindedSince(lastRemindedAt: unknown, askedAt: unknown): string | null {
  const r = Date.parse(String(lastRemindedAt ?? '')), a = Date.parse(String(askedAt ?? ''));
  if (!Number.isFinite(r) || (Number.isFinite(a) && r < a)) return null;
  return String(lastRemindedAt);
}

/** The one progress list, and its count. `nowIso` is the start of the studio's own day (the
 *  routes' overdueLine), so a step due today is late only once that day is over. A removed row
 *  is never in it; the caller decides what the viewer may see (forViewer) before it asks. Pure. */
export function progressSteps(inp: { tasks: StepTask[]; milestones: StepMilestone[] }, nowIso: string): { steps: ProgressStep[]; done: number; total: number; pct: number } {
  const live = <T extends { deleted_at?: unknown }>(xs: T[]) => (xs || []).filter((x) => x && !x.deleted_at);
  const tasks = live(inp.tasks).slice().sort(compareOrder as (a: StepTask, b: StepTask) => number);
  const milestones = live(inp.milestones).slice().sort(compareOrder as (a: StepMilestone, b: StepMilestone) => number);
  const known = new Set(milestones.map((m) => String(m.id)));
  const fromTask = (t: StepTask, phase: StepMilestone | null): ProgressStep => {
    const status = String(t.status ?? 'todo');
    const owner: StepOwner = t.client_action_required === true ? 'client' : 'studio';
    const state: StepState = status === 'done' ? 'done' : status === 'blocked' ? 'blocked' : status === 'in_progress' ? 'doing' : owner === 'client' ? 'waiting' : 'todo';
    const key = checklistKeyOf(t.source);
    const due = dayOrNull(t.due_date);
    return {
      id: String(t.id), kind: 'task', title: String(t.title ?? '').trim(), owner, state, status,
      due_date: due, overdue: deriveTaskState({ status, due_date: due } as never, nowIso).overdue,
      client_visible: t.client_visible === true,
      phase: phase ? { id: String(phase.id), title: String(phase.title ?? '').trim() } : null,
      standard: key, ticks_itself: !!(key && checklistStep(key)?.auto),
      client_may_tick: owner === 'client' && clientMayTick(t.source),
      ...(remindedSince(t.last_reminded_at, t.asked_at) ? { last_reminded_at: String(t.last_reminded_at) } : {}),
    };
  };
  const fromMilestone = (m: StepMilestone): ProgressStep => {
    const complete = m.status === 'complete';
    const due = dayOrNull(m.due_date);
    return {
      id: String(m.id), kind: 'milestone', title: String(m.title ?? '').trim(), owner: 'studio', state: complete ? 'done' : 'todo',
      status: complete ? 'complete' : 'open', due_date: due, overdue: deriveTaskState({ status: complete ? 'done' : 'todo', due_date: due } as never, nowIso).overdue,
      client_visible: m.client_visible === true, phase: null, standard: null, ticks_itself: false, client_may_tick: false,
    };
  };
  const steps: ProgressStep[] = [];
  for (const m of milestones) {
    const mine = tasks.filter((t) => String(t.milestone_id ?? '') === String(m.id));
    if (mine.length) for (const t of mine) steps.push(fromTask(t, m));
    else steps.push(fromMilestone(m));
  }
  for (const t of tasks) if (!known.has(String(t.milestone_id ?? ''))) steps.push(fromTask(t, null));
  const total = steps.length, done = steps.filter((s) => s.state === 'done').length;
  return { steps, done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}
