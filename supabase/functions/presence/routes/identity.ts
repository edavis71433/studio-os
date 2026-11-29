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

// Builder list items 127 (0182) and 469 (0312). Before an apply pack a read that names its column
// 400s; it's asked again without the newest one, then without both, so Business details never goes
// dark ahead of a pack. A save that sends the emergency line before 0312 fails, and says so.
const SHORT_COL = ',short_description', EMERG_COL = ',emergency_line';
const SELECT = 'site_id,business_name,tagline,description,phone,email,story,service_area,booking_url,ordering_url,social,seo_title,seo_description,updated_at' + SHORT_COL + EMERG_COL;
const BEFORE_0312 = () => SELECT.replace(EMERG_COL, '');
const OLD_SELECT = () => BEFORE_0312().replace(SHORT_COL, '');

export async function handleGetIdentity(db: SiteDb, site: SiteRow, cors: Record<string, string>) {
  let r = await db(`presence_identity?site_id=eq.${site.id}&select=${SELECT}&limit=1`);
  if (!r.ok && r.status === 400) r = await db(`presence_identity?site_id=eq.${site.id}&select=${BEFORE_0312()}&limit=1`);
  if (!r.ok && r.status === 400) r = await db(`presence_identity?site_id=eq.${site.id}&select=${OLD_SELECT()}&limit=1`);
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
  let w = await upsert(SELECT);
  if (!w.ok && w.status === 400 && !('emergency_line' in body)) w = await upsert(BEFORE_0312());   // before 0312
  if (!w.ok && w.status === 400 && !('short_description' in body) && !('emergency_line' in body)) w = await upsert(OLD_SELECT());   // before 0182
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

  return json({ data: w.json[0] }, 200, cors);
}
