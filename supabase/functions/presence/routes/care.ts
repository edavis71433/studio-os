// ── Sales item 261: the "This month" board's routes (lib/care_month.ts holds the rest) ──
//   GET /sales/care?month=YYYY-MM   one row per running retainer: the client, their site's health,
//                                   what they asked this month, and what the studio did
//   PUT /sales/care/:dealId { month, what_i_did }   save it; the client's portal gets a line the
//                                   first time, and their next monthly report says it
import { json } from '../../_shared/http.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { loadCareBoard, saveCare, monthToSave } from '../lib/care_month.ts';

export async function handleCareBoard(req: Request, site: SiteRow, cors: Record<string, string>, nowIso = new Date().toISOString()): Promise<Response> {
  const board = await loadCareBoard(site.id, new URL(req.url).searchParams.get('month'), nowIso);
  if (!board) return json({ error: 'read_failed', message: 'Your retainers couldn’t load just now. Try again in a moment.' }, 502, cors);
  if (!board.ready) return json({ error: 'unavailable', message: 'This month’s board needs one database step first.' }, 503, cors);
  return json({ data: board }, 200, cors);
}

export async function handleCareSave(req: Request, site: SiteRow, principal: Principal, dealId: string, cors: Record<string, string>, nowIso = new Date().toISOString()): Promise<Response> {
  let b: { month?: unknown; what_i_did?: unknown } = {};
  try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const month = await monthToSave(site.id, b.month, nowIso);
  if (!month) return json({ error: 'read_failed', message: 'That didn’t save. Try again.' }, 502, cors);
  const r = await saveCare(site.id, dealId, month, String(b.what_i_did ?? ''), principal.email || null, nowIso);
  if (!r.ok) return json({ error: r.error, message: r.message }, r.status, cors);
  return json({ data: { row: r.row, portal: r.portal } }, 200, cors);
}
