// ── Builder item 548: the notice at the top of every client's portal, set from Health ──────
// GET    /admin/portal-notice   the notice as written, and whether clients see it now
// PUT    /admin/portal-notice   {text, tone: info|warn, until?}: the platform's owner puts it up
// DELETE /admin/portal-notice   …and takes it down
// Platform staff only (index.ts sends /admin/* here only for staff); only the owner writes, as
// with the account ticks (mayTick). The rules and the portal's read are lib/portal_notice.ts.
// Before migration 0357 a save says it couldn't save, and the portal shows nothing.
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import { svc } from '../lib/db.ts';
import { checkNotice, liveNotice, forgetPortalNotice, readPortalNoticeRaw, NOTICE_MAX } from '../lib/portal_notice.ts';
import { mayTick } from './accounts_check.ts';

async function answer(principal: Principal, cors: Record<string, string>, nowIso: string): Promise<Response> {
  forgetPortalNotice();
  const raw = await readPortalNoticeRaw(Date.parse(nowIso));
  const stored = raw && typeof raw === 'object' && typeof (raw as { text?: unknown }).text === 'string' ? raw : null;
  return json({ data: { notice: stored, showing: !!liveNotice(stored, nowIso), can_edit: mayTick(principal), max: NOTICE_MAX } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

async function store(value: unknown): Promise<boolean> {
  const w = await svc('presence_ops_state?on_conflict=id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ id: 1, portal_notice: value }),
  }).catch(() => null);
  forgetPortalNotice();   // this worker shows the change at once; others within a minute
  return !!(w && w.ok);
}

export async function handlePortalNotice(req: Request, method: string, principal: Principal, cors: Record<string, string>, nowIso = new Date().toISOString()): Promise<Response | null> {
  if (method === 'GET') return answer(principal, cors, nowIso);
  if (method !== 'PUT' && method !== 'DELETE') return null;
  if (!mayTick(principal)) return json({ error: 'forbidden', message: 'Only the platform’s owner puts up a notice for every client.' }, 403, cors);
  if (method === 'DELETE') {
    if (!(await store(null))) return json({ error: 'write_failed', message: 'That didn’t save just now. Try again in a moment.' }, 502, cors);
    return answer(principal, cors, nowIso);
  }
  let b: unknown = null;
  try { b = await req.json(); } catch { /* answered below */ }
  const c = checkNotice(b, nowIso);
  if (!c.ok) return json({ error: 'bad_request', message: c.message }, 400, cors);
  if (!(await store({ ...c.notice, set_by: principal.email || principal.userId || 'owner', set_at: nowIso }))) return json({ error: 'write_failed', message: 'That didn’t save just now. Try again in a moment.' }, 502, cors);
  return answer(principal, cors, nowIso);
}
