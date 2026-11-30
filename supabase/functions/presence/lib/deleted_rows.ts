// ── Builder item 546: an enquiry deleted by mistake comes back for 30 days ─────────────────
// Whole-product check of Nov 29 2026 (operations and trust): an enquiry was deleted at once with
// no way back, while deals, contacts and to-dos had a 30-day Recently deleted. Enquiries are read
// in more than fifty places, so rather than mark them deleted where each read would have to skip
// them, a deleted enquiry moves whole into presence_deleted_rows (migration 0358) and its files
// stay where they are. Recently deleted lists it, Restore puts the same row back with the same id,
// and after 30 days the daily sweep removes its files and the kept row for good
// (lib/deleted_sweep.ts). Nothing points at an enquiry, so it comes back exactly as it was.
import { svc } from './db.ts';
import { filePathsOf } from './form_files.ts';
import { UUID_RE } from './uuid.ts';

export const DELETED_KEEP_DAYS = 30;
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);
/** A database before 0358: the table isn't there (PostgREST answers 404, or 42P01). */
const missingTable = (r: { status?: number; text?: string } | null | undefined) => !!r && (r.status === 404 || /42P01|PGRST205/.test(String(r.text || '')));

/** Keep a deleted enquiry for 30 days. 'kept' (also when it was kept already, by a delete that
 *  didn't finish), 'unavailable' before migration 0358, 'failed' otherwise. */
export async function trashEnquiry(siteId: string, row: Record<string, unknown>, by: string): Promise<'kept' | 'unavailable' | 'failed'> {
  const id = String(row?.id || '');
  if (!UUID_RE.test(id)) return 'failed';
  const r = await svc('presence_deleted_rows?on_conflict=kind,row_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: siteId, kind: 'enquiry', row_id: id, row, files: filePathsOf(row.fields), deleted_by: String(by || '').slice(0, 200) }),
  }).catch(() => null);
  if (r && r.ok) return 'kept';
  return missingTable(r as { status?: number; text?: string } | null) ? 'unavailable' : 'failed';
}

/** The enquiries deleted since a moment, for Recently deleted. Null when the read failed (or
 *  before 0358): the page then says that part couldn't be read, never "nothing deleted". */
export async function deletedEnquiries(siteId: string, sinceIso: string): Promise<Array<{ id: string; name: string; email: string; form_kind: string; created_at: string; deleted_at: string }> | null> {
  const r = await svc(`presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&deleted_at=gte.${encodeURIComponent(sinceIso)}&select=row_id,row,deleted_at&order=deleted_at.desc&limit=200`).catch(() => null);
  if (!r || !r.ok) return null;
  return rows(r).map((x) => {
    const e = (x.row && typeof x.row === 'object' ? x.row : {}) as Record<string, unknown>;
    return { id: String(x.row_id), name: String(e.name || ''), email: String(e.email || ''), form_kind: String(e.form_kind || 'contact'), created_at: String(e.created_at || ''), deleted_at: String(x.deleted_at || '') };
  });
}

/** Put a deleted enquiry back, the same row with the same id, files and all. */
export async function restoreEnquiry(siteId: string, id: string): Promise<{ ok: true; name: string } | { ok: false; status: number; message: string }> {
  if (!UUID_RE.test(id)) return { ok: false, status: 400, message: 'That isn’t an enquiry.' };
  const q = await svc(`presence_deleted_rows?site_id=eq.${siteId}&kind=eq.enquiry&row_id=eq.${id}&select=id,row&limit=1`).catch(() => null);
  if (!q || !q.ok) return { ok: false, status: 502, message: 'We couldn’t bring that enquiry back just now. Try again in a moment.' };
  const kept = rows(q)[0];
  if (!kept) return { ok: false, status: 404, message: 'That enquiry isn’t in Recently deleted any more. Refresh to see what is.' };
  const row = { ...(kept.row || {}), id, site_id: siteId };   // always this site's, whatever was kept
  const w = await svc('presence_form_submissions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }).catch(() => null);
  // already back (a Restore pressed twice): the live row is there, so only the kept copy goes
  if (!(w && (w.ok || w.status === 409))) return { ok: false, status: 502, message: 'We couldn’t bring that enquiry back just now. Try again in a moment.' };
  await svc(`presence_deleted_rows?id=eq.${kept.id}`, { method: 'DELETE' }).catch(() => null);
  return { ok: true, name: String(row.name || row.email || 'Enquiry') };
}
