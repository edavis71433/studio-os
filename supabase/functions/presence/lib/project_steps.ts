// ── One progress list (builder item 810, Dec 19 2026) ─────────────────────────
// Its own file so it loads when a project is first opened, not at every wake of the function
// (tests/presence/cold_start_size_505_test.mjs).
import { compareOrder, deriveTaskState } from './service_delivery.ts';
import { checklistKeyOf, checklistStep, clientMayTick } from './project_checklist.ts';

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
