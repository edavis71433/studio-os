// POST /media/upload-url · DELETE /media/:id — the media surface (G1 §8).
import { json } from '../../_shared/http.ts';
import { svc, svcCount } from '../lib/db.ts';
import { createUpload, trashMedia } from '../lib/media.ts';
import { trashedBy, FILE_TRASH_DAYS } from '../lib/media_trash.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { getTemplate } from '../lib/render.ts';
import { limitFor } from '../lib/site_limits.ts';   // builder item 527
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

export async function handleMediaUpload(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  let body: any = null;
  try { body = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); }

  // per-site count cap from the manifest
  const t = getTemplate(site.template_slug, site.template_version);
  const cap = limitFor(t?.manifest, 'media');   // builder item 527: 500 a site (it was 100)
  // Item 90: counted, not fetched (the upload's quota check reads the rows once more after)
  const cnt = await svcCount(`presence_media?site_id=eq.${site.id}&deleted_at=is.null`);
  if (cnt !== null && cnt >= cap) {
    // builder item 527: files, not images (a PDF counts too), and a sentence, never a dash
    return json({ error: 'media_cap', message: `Your site holds up to ${cap} files. Delete some you aren’t using, then add this one.` }, 422, cors);
  }

  const res = await createUpload(site.id, { mime: String(body?.mime || ''), bytes: Number(body?.bytes || 0), alt_text: String(body?.alt_text || ''), width: body?.width, height: body?.height, content_hash: String(body?.content_hash || '').toLowerCase() });
  if ('error' in res) return json(res, 422, cors);

  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: res.media_id, action: 'create', summary: 'Added a photo', principal, provenance: 'human', fields: ['storage_path', 'alt_text'] });
  return json({ data: res }, 200, cors);
}

// Phase O: edit a photo's description (alt text) AFTER upload — a11y/SEO-critical
// and previously impossible without deleting + re-uploading. The next snapshot
// picks the new alt up automatically (serializer reads it fresh).
export async function handleMediaUpdate(req: Request, site: SiteRow, principal: Principal, mediaId: string, cors: Record<string, string>) {
  if (!/^[0-9a-f-]{36}$/.test(mediaId)) return json({ error: 'bad_request', message: 'Invalid image reference.' }, 400, cors);
  let body: any = null;
  try { body = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); }
  let alt = '';
  for (const ch of String(body?.alt_text ?? '')) { const c = ch.codePointAt(0)!; if (c >= 32) alt += ch; }
  alt = alt.trim().slice(0, 300);
  if (alt.length < 3 && body?.alt_text !== undefined) return json({ error: 'alt_required', message: 'Describe the photo in a few words — it’s what screen readers and search engines see.' }, 422, cors);
  // Phase CP-2 (DS-5): focal point (0-100 %) — used wherever a template crops
  const patch: Record<string, unknown> = {};
  if (body?.alt_text !== undefined) patch.alt_text = alt;
  if (body?.focal_x !== undefined || body?.focal_y !== undefined) {
    const fx = Math.round(Number(body?.focal_x)), fy = Math.round(Number(body?.focal_y));
    if (!Number.isFinite(fx) || !Number.isFinite(fy) || fx < 0 || fx > 100 || fy < 0 || fy > 100) return json({ error: 'bad_focal', message: 'The focus point must be within the photo.' }, 422, cors);
    patch.focal_x = fx; patch.focal_y = fy;
  }
  if (!Object.keys(patch).length) return json({ error: 'empty_update', message: 'Nothing to change.' }, 400, cors);
  const r = await svc(`presence_media?id=eq.${mediaId}&site_id=eq.${site.id}&deleted_at=is.null`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch),
  });
  if (!r.ok || !Array.isArray(r.json) || !r.json.length) return json({ error: 'not_found', message: 'That photo isn’t in your collection.' }, 404, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: mediaId, action: 'update', summary: patch.alt_text !== undefined ? 'Updated a photo description' : 'Set a photo’s focus point', principal, provenance: 'human', fields: Object.keys(patch) });
  return json({ data: { id: mediaId, ...patch } }, 200, cors);
}

export async function handleMediaDelete(site: SiteRow, principal: Principal, mediaId: string, cors: Record<string, string>) {
  if (!/^[0-9a-f-]{36}$/.test(mediaId)) return json({ error: 'bad_request', message: 'Invalid image reference.' }, 400, cors);
  // item 218: the editor's Remove moves the photo to the Trash, as Files' Delete does
  const res = await trashMedia(site.id, mediaId, trashedBy(principal));
  if ('error' in res) return json(res, res.error === 'in_use' ? 409 : res.error === 'not_found' ? 404 : res.error === 'trash_unavailable' ? 503 : 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'media', entityId: mediaId, action: 'delete', summary: 'Moved a photo to the Trash', principal, provenance: 'human' });
  return json({ data: { ok: true, trashed: true, goes_at: res.goes_at, days: FILE_TRASH_DAYS } }, 200, cors);
}
