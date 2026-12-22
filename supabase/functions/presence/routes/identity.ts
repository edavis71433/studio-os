// GET /identity  — the identity singleton, nothing else.
// PUT /identity  — the service's first write: validate, upsert through siteDb
//                  (the owner under their JWT, where RLS proves ownership via
//                  with-check; an authorised scope pinned to its site), write a
//                  provenance change event, return the saved row.
import { json } from '../../_shared/http.ts';
import type { SiteDb } from '../lib/db.ts';
import { validateIdentity } from '../lib/validate.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { guardStaleDraft } from '../lib/optimistic_lock.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

// Builder list items 127 (0182), 469 (0312) and 619 (0400). Before an apply pack a read that names its
// columns 400s; it's asked again without the newest pack's, then the next, so Business details never
// goes dark ahead of a pack. A save that sends a field before its pack fails, and says so.
const SHORT_COL = ',short_description', EMERG_COL = ',emergency_line', OPEN_COL = ',opening_more,booking_label';   // builder item 619 (0400)
const SELECT = 'site_id,business_name,tagline,description,phone,email,story,service_area,booking_url,ordering_url,social,seo_title,seo_description,updated_at' + SHORT_COL + EMERG_COL + OPEN_COL;
const BEFORE_0400 = () => SELECT.replace(OPEN_COL, '');
const BEFORE_0312 = () => BEFORE_0400().replace(EMERG_COL, '');
const OLD_SELECT = () => BEFORE_0312().replace(SHORT_COL, '');
const OPEN_FIELDS = ['opening_more', 'booking_label'];

// Builder list item 559: the editor opens on GET /site (routes/site.ts), whose read of these
// details named every Business details field but the story, the short description and the
// emergency line, so those three boxes were empty after every reload while their words stayed
// saved (and Fix on a note in the story, item 439, opened an empty box). The editor's read is
// now this list, through the same step-down as GET /identity.
export const EDITOR_IDENTITY_COLS = 'business_name,tagline,description,phone,email,story,service_area,booking_url,ordering_url,social,seo_title,seo_description' + SHORT_COL + EMERG_COL + OPEN_COL;

/** These details, widest read first: a database without a pack's column answers 400, so the
 *  read steps down a pack at a time (without the emergency line, then without the short
 *  description too). `fields` names the columns the answer holds, or [] when nothing could be
 *  read, so the editor knows which boxes it may let anyone type over. */
export async function identityRead(db: SiteDb, siteId: string, cols: string): Promise<{ ok: boolean; status: number; json: unknown; fields: string[] }> {
  const before0400 = cols.replace(OPEN_COL, '');
  const tries = [cols, before0400, before0400.replace(EMERG_COL, ''), before0400.replace(EMERG_COL, '').replace(SHORT_COL, '')].filter((c, i, all) => all.indexOf(c) === i);
  let last: { ok: boolean; status: number; json?: unknown } = { ok: false, status: 0 };
  for (const sel of tries) {
    last = await db(`presence_identity?site_id=eq.${siteId}&select=${sel}&limit=1`);
    if (last.ok) return { ok: true, status: last.status, json: last.json, fields: sel.split(',') };
    if (last.status !== 400) break;
  }
  return { ok: false, status: last.status, json: last.json, fields: [] };
}

export async function handleGetIdentity(db: SiteDb, site: SiteRow, cors: Record<string, string>) {
  const r = await identityRead(db, site.id, SELECT);
  if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t load your business details just now.' }, 502, cors);
  const row = Array.isArray(r.json) && r.json.length ? r.json[0] : null;
  return json({ data: row }, 200, cors);
}

export async function handlePutIdentity(req: Request, db: SiteDb, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // M9 optimistic lock: identity is part of the published snapshot (opt-in).
  const stale = await guardStaleDraft(req, site, cors);
  if (stale) return stale;
  let payload: any = null;
  try { payload = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); }

  const v = validateIdentity(payload);
  if (!v.ok) return json({ error: 'validation_failed', message: 'Some fields need a second look.', fields: v.errors }, 422, cors);
  if (v.fields.length === 0) return json({ error: 'empty_update', message: 'No editable fields were provided.' }, 400, cors);

  // Upsert the singleton: for an owner RLS with-check enforces that this site
  // belongs to the caller; for a scope, siteDb's pin does. site_id is the conflict target.
  const body = { site_id: site.id, ...v.clean };
  const upsert = (select: string) => db(`presence_identity?on_conflict=site_id&select=${select}`, {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(body),
  });
  const opening = OPEN_FIELDS.some((f) => f in body);
  let w = await upsert(SELECT);
  if (!w.ok && w.status === 400 && !opening) w = await upsert(BEFORE_0400());   // before 0400
  if (!w.ok && w.status === 400 && !opening && !('emergency_line' in body)) w = await upsert(BEFORE_0312());   // before 0312
  if (!w.ok && w.status === 400 && !opening && !('short_description' in body) && !('emergency_line' in body)) w = await upsert(OLD_SELECT());   // before 0182
  if (!w.ok && w.status === 400 && opening) {
    return json({ error: 'not_ready', message: 'The second line and the button’s words can’t be saved just yet. Everything else saves as usual.' }, 409, cors);
  }
  if (!w.ok && w.status === 400 && 'emergency_line' in body) {
    return json({ error: 'not_ready', message: 'The emergency line can’t be saved just yet. Everything else saves as usual.' }, 409, cors);
  }
  if (!w.ok || !Array.isArray(w.json) || w.json.length === 0) {
    return json({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }, w.status === 403 || w.status === 401 ? 403 : 502, cors);
  }

  // Provenance: exactly one change event per successful mutation (service role).
  await writeChangeEvent({
    siteId: site.id,
    entityType: 'identity',
    entityId: null, // singleton
    action: 'update',
    summary: 'Updated business details',
    principal,
    provenance: 'human',
    fields: v.fields,
  });
  // Builder item 905: the address the emails about to-dos go to was changed, so the line that they couldn't be sent goes
  if (v.fields.includes('email') && site.client_id) {
    const { clearNoticePrefix, todoMailPeriodPrefix } = await import('../lib/notice.ts');
    await clearNoticePrefix(String(site.client_id), 'reminder_email_failed', todoMailPeriodPrefix(site.id));
  }

  return json({ data: w.json[0] }, 200, cors);
}
