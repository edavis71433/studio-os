// ── Notifications — pure derivation (Presence CMS Phase 2, P2-D-3) ───────────
// Notifications are a VIEW over the project activity log (presence_project_events)
// — never a second store. These pure helpers map an event to a human label + a
// deep link to its source, and compute read/unread against a last-seen marker.

export function isAudience(x: unknown): x is 'internal' | 'client' {
  return x === 'internal' || x === 'client';
}

/** Deep link to the source of an activity event. Pure. */
export function notifHref(kind: string, projectId: string | null, detail: Record<string, unknown> = {}): string {
  const base = projectId ? `/projects/${projectId}` : '';
  switch (kind) {
    case 'approval_requested':
    case 'approval_decided':
      return base + (detail && detail.approval_id ? `#approval-${detail.approval_id}` : '#approvals');
    case 'message': return base + '#messages';
    case 'deliverable_added':
    case 'client_upload':            // a file the CLIENT sent — same Files surface
      return base + '#files';
    case 'task_done': return base + '#tasks';   // a client marked their to-do complete
    case 'task_created':
    case 'task_status_change':
      return base + (detail && detail.task_id ? `#task-${detail.task_id}` : '#tasks');
    case 'milestone_created':
    case 'milestone_completed':
      return base + '#milestones';
    case 'survey_requested':
    case 'survey_submitted':
      return base + '#surveys';
    case 'support_opened':
    case 'support_message':
    case 'support_resolved':
      // Support lives inside the project view (client.html / projects.html render
      // it there) — there is no standalone /support page. Keep the same
      // project-anchored convention as messages/approvals so the link resolves.
      return base + (detail && detail.request_id ? `#support-${detail.request_id}` : '#support');
    default: return base;
  }
}

/** What a studio put right on a project, kept in its history under the kind 'note' and never shown to the client
 *  (builder items 1072 and 1062). */
const PUT_RIGHT: Record<string, string> = {
  step_off: 'A step was taken off', step_back: 'A step was put back',
  ask_off: 'What was asked of the client was taken back', ask_back: 'What was taken back was asked of the client again',
};

/** A short human label for an activity event. Pure. */
export function notifLabel(kind: string, detail?: Record<string, unknown> | null): string {
  if (kind === 'note' && PUT_RIGHT[String(detail?.did ?? '')]) return PUT_RIGHT[String(detail!.did)];
  const m: Record<string, string> = {
    project_created: 'Project started',
    status_change: 'Project status changed',
    task_created: 'A task was added',
    task_status_change: 'A task moved',
    milestone_created: 'A milestone was set',
    milestone_completed: 'A milestone was completed',
    deliverable_added: 'A file was shared',
    // These two were missing entirely, so every client upload and completed
    // client to-do rendered as the generic 'Activity'.
    client_upload: 'A client sent a file',
    task_done: 'A client marked a to-do done',
    approval_requested: 'Your approval is requested',
    approval_decided: 'An approval was decided',
    message: 'New message',
    client_action: 'Action needed',
    survey_requested: 'A survey is ready for you',
    survey_submitted: 'A survey was submitted',
    support_opened: 'A support request was opened',
    support_message: 'New reply on a support request',
    support_resolved: 'A support request was resolved',
    note: 'A note was added',
  };
  return m[kind] || 'Activity';
}

/** Builder item 895: what a client's own side did (a file they sent, a to-do they ticked, an answer) is not news to them.
 *  Every event from the client's door says so (routes/client_delivery.ts clientEvent, routes/inbound_email.ts). Pure. */
const THEIR_STEPS = ['agreement_signed', 'deposit_paid', 'questionnaire_returned'];   // they sign, pay and answer; the step that ticks itself then has no `from`
export const newsToClient = (e: unknown): boolean => {
  const d = (e as { detail?: { from?: unknown; auto?: unknown; status?: unknown } } | null)?.detail || {};
  return d.from !== 'client' && !(d.status === 'done' && THEIR_STEPS.includes(String(d.auto || '')));
};
/** The same, for a whole read: what's left is what the studio did. */
export const newsOnly = <T extends { json?: unknown }>(r: T): T => ({ ...r, json: (Array.isArray(r.json) ? r.json : []).filter(newsToClient) });

/** What a line on the client's bell is about: the name of the thing, or what its status is now. Nothing else an event
 *  keeps goes with it ("to" is an address on some). Pure. */
export function notifAbout(kind: string, detail: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['title', 'subject', 'decision', 'care_month', ...(/status_change$/.test(kind) ? ['to'] : [])]) if (typeof detail?.[k] === 'string' && detail[k]) out[k] = String(detail[k]).slice(0, 200);
  return out;
}

/** Read = created strictly at or before the last-seen mark. Pure. */
export function isRead(createdAtIso: string, lastSeenIso: string | null): boolean {
  if (!lastSeenIso) return false;
  const c = Date.parse(createdAtIso), s = Date.parse(lastSeenIso);
  return Number.isFinite(c) && Number.isFinite(s) && c <= s;
}
