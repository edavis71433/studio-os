// ── The stored bytes, checked before a file is recorded (builder item 337) ───
// The upload-url step validates only what the page DECLARED (mime and size); the
// bytes then travel browser → storage directly, so nothing yet proves the stored
// object is what was declared. Before a client's file or a studio's deliverable is
// recorded, read the object back through the storage API (service role): its
// metadata (type, size) and its first bytes (all of them for a text kind), and
// decide the kind from the bytes (lib/client_files.ts), never from the name. A
// mismatch is a clean refusal in plain words plus a best-effort clean-up (object
// and media row: nothing orphaned, nothing recorded). Anything short of a positive
// read (storage unreachable, a non-2xx, missing headers) FAILS OPEN, as the HEAD
// check always did: this must never break an honest upload.
import { svc } from './db.ts';
import { BUCKET, SITE_DOOR, IMAGE_MIME } from './media.ts';
import { isStudioFileMime, studioCap, studioSizeWords, STUDIO_TYPE_WORDS, STUDIO_KINDS, STUDIO_MISMATCH_WORDS, checkStudioBytes, bytesNeeded, byteFamilies } from './client_files.ts';
import { fewAtATime } from './few_at_a_time.ts';

const storageEnv = () => ({
  url: (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, ''),
  key: Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
});
type Fetch = typeof fetch;

/** The stored object against what was declared: type, size, then the bytes themselves. */
export async function verifyStoredUpload(storagePath: string, declaredMime: string, fetchImpl: Fetch = fetch): Promise<{ ok: true; size?: { width: number; height: number } | null } | { ok: false; message: string }> {
  const { url, key } = storageEnv();
  if (!url || !key || !storagePath) return { ok: true };   // nothing to check against — fail open
  const objectPath = storagePath.replace(`${BUCKET}/`, '');
  const headers = { Authorization: `Bearer ${key}`, apikey: key };
  let res: Response;
  try {
    res = await fetchImpl(`${url}/storage/v1/object/authenticated/${BUCKET}/${objectPath}`, { method: 'HEAD', headers });
  } catch { return { ok: true }; }                          // storage unreachable — fail open
  if (!res.ok) return { ok: true };                         // no metadata (404 / older storage builds / HEAD quirks) — fail open
  try { await res.body?.cancel(); } catch { /* HEAD carries no body */ }
  // the declared kind must be one the studio door takes at all
  if (!isStudioFileMime(declaredMime)) return { ok: false, message: `That kind of file can’t be sent here. ${STUDIO_TYPE_WORDS}` };
  // the stored content-type must be the declared one: it is what storage will serve the
  // file back as. An absent or generic octet-stream type carries no information — skipped.
  const ctype = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (ctype && ctype !== 'application/octet-stream' && ctype !== declaredMime) {
    return { ok: false, message: 'That file isn’t what its name says it is, so it wasn’t kept. Open it on your computer to check it, then try again.' };
  }
  // the size storage counted, against the declared kind's cap
  const size = Number(res.headers.get('content-length'));
  if (Number.isFinite(size) && size > 0 && size > studioCap(declaredMime)) {
    return { ok: false, message: `That file is too big. ${studioSizeWords(declaredMime)}` };
  }
  // the bytes: the first 64KB say what a binary kind is; a text kind is read whole
  const need = bytesNeeded(declaredMime);
  let got: Response;
  try {
    got = await fetchImpl(`${url}/storage/v1/object/authenticated/${BUCKET}/${objectPath}`, { method: 'GET', headers: need === 'all' ? headers : { ...headers, Range: `bytes=0-${need - 1}` } });
  } catch { return { ok: true }; }                          // storage unreachable — fail open
  if (got.status !== 200 && got.status !== 206) { try { await got.body?.cancel(); } catch { /* nothing */ } return { ok: true }; }
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await got.arrayBuffer()); } catch { return { ok: true }; }
  if (need !== 'all' && bytes.byteLength > need) bytes = bytes.subarray(0, need);   // a store that ignores Range answers it all
  // nothing came back: an empty object is refused; a store whose HEAD counted bytes it then
  // didn't send is no positive read, so that fails open like the rest
  if (!bytes.byteLength) return Number.isFinite(size) && size > 0 ? { ok: true } : { ok: false, message: 'That file is empty, so it wasn’t kept.' };
  const v = checkStudioBytes(bytes, declaredMime);
  return v.ok && IMAGE_MIME.has(declaredMime) ? { ok: true, size: (await import('./picture_size.ts')).pictureSize(bytes) } : v;   // builder item 1405
}

/** Best-effort: the object first (frees the real bytes), then the row. */
export async function discardRejectedUpload(siteId: string, mediaId: string, storagePath: string, fetchImpl: Fetch = fetch): Promise<void> {
  try {
    const { url, key } = storageEnv();
    if (url && key && storagePath) {
      const objectPath = storagePath.replace(`${BUCKET}/`, '');
      await fetchImpl(`${url}/storage/v1/object/${BUCKET}/${objectPath}`, { method: 'DELETE', headers: { Authorization: `Bearer ${key}`, apikey: key } });
    }
  } catch { /* best-effort */ }
  await svc(`presence_media?id=eq.${mediaId}&site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ deleted_at: new Date().toISOString() }) }).catch(() => {});
}


// ── Builder item 395: every upload, checked after it arrives ─────────────────
// The portal and a project's deliverables read the stored file back before recording it
// (above). The media library (the editor, Files, the photo editor's saves, the studio's
// logo) didn't: its upload goes from the browser straight to storage on a signed link, and
// the row keeps what the page claimed. Now the 15-minute scheduled run (runUploadChecks,
// routes/system.ts) reads each new upload back within the 48 hours a never-finished upload
// is kept (lib/media_gc.ts; item 496 below: oldest first, and older files too):
//   - the size storage counted replaces the claimed one, so the site's storage total
//     counts what is really kept;
//   - a file larger than it said, of a kind other than its claim (judged by its first
//     bytes, never its name, and by the type storage will serve it as), or over the most
//     any door takes for its kind is refused: taken out of Files, its bytes deleted, and
//     the site told (an `upload_refused` notice);
//   - a photo whose bytes are another of the three website photo kinds (a PNG named .jpg,
//     common and harmless: the pictures are re-made at publish) is kept;
//   - a file not uploaded yet, or a storage that doesn't answer, is looked at again next
//     time: as above, nothing short of a positive read refuses a file.
// Form files and the content form's files never take this road: the server holds their
// bytes and checks them before they are stored (lib/form_files.ts, routes/intake_public.ts).
//
// Builder item 496 (the Nov 29 review, file 07 finding 14): the run read the newest 40 unchecked
// files of the last 48 hours, and a file not uploaded yet was read again every time, so forty
// upload links asked for and never used could hide an older file until its two days were up.
// Now it reads the oldest first, with no two-day cut-off, and a file not there yet (or one storage
// didn't answer for) is looked at again later each time: 15 minutes, an hour, 4 hours, then twice
// a day (presence_media.check_tries and check_after, migration 0425). A never-used link's row is
// reaped after 48 hours anyway (lib/media_gc.ts). With no cut-off, the 12 files uploaded before
// the check shipped are read once too. A file older than the 48 hours that doesn't pass is never
// taken out: it may have been on a website for months. It is marked checked and the site is told
// (an `upload_warning` notice), for a person to look at. And a file whose name says password,
// login or credentials is kept, and the site is warned the same way: Files is no place for them.
// A file's metadata no longer excuses it from the check: the Files details route writes whatever
// metadata a member sends, so "copied_from" could be set on a fresh upload. The server's own
// copies (a studio kit, a saved page) are read back like any upload.
export const UPLOAD_CHECK_WINDOW_MS = 48 * 3600_000;
export const UPLOAD_CHECKS_PER_RUN = 40;
/** Builder item 496: how long a file not there yet waits before the next look, by its tries so far. */
export const CHECK_AGAIN_MS = [15 * 60_000, 3_600_000, 4 * 3_600_000, 12 * 3_600_000];
/** When a file that has now missed `tries` times may be looked at again. Pure. */
export function checkAgainAt(tries: number, nowMs: number): string {
  const i = Math.min(Math.max(1, Math.trunc(tries) || 1), CHECK_AGAIN_MS.length) - 1;
  return new Date(nowMs + CHECK_AGAIN_MS[i]).toISOString();
}
/** Builder item 496: does a file's name say it holds a password, a login or credentials? Pure. */
const RISKY_NAME = /(?:^|[^a-z])(pass\s*-?\s*words?|log\s*-?\s*ins?|credentials?)(?:[^a-z]|$)/i;
export function riskyName(...names: unknown[]): boolean {
  return names.some((n) => RISKY_NAME.test(String(n ?? '').replace(/[_.]+/g, ' ')));
}

export type StoredVerdict =
  | { kind: 'ok'; size: number | null }
  | { kind: 'refuse'; message: string }
  | { kind: 'missing' }
  | { kind: 'unknown' };

/** The most any upload door takes for this kind: the website's door or the studio's. Pure. */
export function largestCap(mime: string): number {
  return Math.max(SITE_DOOR.takes(mime) ? SITE_DOOR.cap(mime) : 0, studioCap(mime));
}

/** The verdict from what storage said about a stored file. Pure. */
export function judgeStored(i: { declaredMime: string; declaredBytes: number; storedType: string | null; storedSize: number | null; bytes: Uint8Array | null }): StoredVerdict {
  const mime = String(i.declaredMime || '').toLowerCase();
  if (!SITE_DOOR.takes(mime) && !STUDIO_KINDS[mime]) return { kind: 'refuse', message: 'It was a kind of file Studio OS doesn’t keep.' };
  const ctype = String(i.storedType || '').split(';')[0].trim().toLowerCase();
  if (ctype && ctype !== 'application/octet-stream' && ctype !== mime) return { kind: 'refuse', message: MISMATCH };
  const size = i.storedSize;
  if (size !== null && Number.isFinite(size)) {
    if (size > largestCap(mime)) return { kind: 'refuse', message: 'It was larger than any file of its kind can be.' };
    if (i.declaredBytes > 0 && size > i.declaredBytes) return { kind: 'refuse', message: 'It was larger than it said it was.' };
  }
  const b = i.bytes;
  if (!b || !b.byteLength) return size !== null && size > 0 ? { kind: 'unknown' } : { kind: 'refuse', message: 'It was empty.' };
  if (IMAGE_MIME.has(mime)) {
    // any of the three website photo kinds will do for a website photo
    return byteFamilies(b).some((f) => f === 'jpeg' || f === 'png' || f === 'webp') ? { kind: 'ok', size } : { kind: 'refuse', message: MISMATCH };
  }
  const v = checkStudioBytes(b, mime);
  return v.ok ? { kind: 'ok', size } : { kind: 'refuse', message: v.message === STUDIO_MISMATCH_WORDS ? MISMATCH : 'It was a drawing with a script or a link in it.' };
}
const MISMATCH = 'It wasn’t the kind of file its name says.';

/** Read a stored file back: its type and size, then its first bytes (all of them for a text kind). */
export async function inspectStoredFile(storagePath: string, declaredMime: string, declaredBytes: number, fetchImpl: Fetch = fetch): Promise<StoredVerdict> {
  const { url, key } = storageEnv();
  if (!url || !key || !storagePath) return { kind: 'unknown' };
  const objectPath = storagePath.replace(`${BUCKET}/`, '');
  const headers = { Authorization: `Bearer ${key}`, apikey: key };
  let head: Response;
  try { head = await fetchImpl(`${url}/storage/v1/object/authenticated/${BUCKET}/${objectPath}`, { method: 'HEAD', headers }); } catch { return { kind: 'unknown' }; }
  try { await head.body?.cancel(); } catch { /* HEAD carries no body */ }
  if (head.status === 404 || head.status === 400) return { kind: 'missing' };   // not uploaded (yet): storage answers 400 "not found" on some builds
  if (!head.ok) return { kind: 'unknown' };
  const len = Number(head.headers.get('content-length'));
  const storedSize = Number.isFinite(len) && head.headers.has('content-length') ? len : null;
  const need = bytesNeeded(declaredMime);
  let got: Response;
  try { got = await fetchImpl(`${url}/storage/v1/object/authenticated/${BUCKET}/${objectPath}`, { method: 'GET', headers: need === 'all' ? headers : { ...headers, Range: `bytes=0-${need - 1}` } }); } catch { return { kind: 'unknown' }; }
  if (got.status !== 200 && got.status !== 206) { try { await got.body?.cancel(); } catch { /* nothing */ } return { kind: 'unknown' }; }
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await got.arrayBuffer()); } catch { return { kind: 'unknown' }; }
  if (need !== 'all' && bytes.byteLength > need) bytes = bytes.subarray(0, need);
  return judgeStored({ declaredMime, declaredBytes, storedType: head.headers.get('content-type'), storedSize, bytes });
}

/** The notice a site gets when one of its files was refused. Pure. */
export function refusedWords(name: string, why: string): { headline: string; body: string } {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'a file';
  return { headline: `A file was taken out of Files: ${n}`.slice(0, 200), body: `${why} So it wasn’t kept, and it no longer takes up the site’s storage. Open it on your computer to check it, then upload it again.` };
}

/** Builder item 496: the warning a site gets about a file whose name says it holds passwords. Pure. */
export function riskyNameWords(name: string): { headline: string; body: string } {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'a file';
  return { headline: `A file’s name says it holds passwords: ${n}`.slice(0, 200), body: 'Files is shared with the people who work on this site, so it is no place for passwords, logins or credentials. If this file holds any, delete it from Files and share them another way, such as a password manager. If it doesn’t, there is nothing to do.' };
}

/** Builder item 496: the warning about a file uploaded before the check shipped that didn't pass it.
 *  It is kept: it may have been on the website for months. Pure. */
export function olderFileWords(name: string, why: string): { headline: string; body: string } {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'a file';
  return { headline: `An older file didn’t pass the upload check: ${n}`.slice(0, 200), body: `${why} It is still in Files, because it may be on the website. Open it to check it, and if it isn’t what it should be, upload the right one and delete this one.` };
}

/** The outside calls; tests swap them. */
export const uploadCheckDeps = { fetch: (input: string, init?: RequestInit) => fetch(input, init), now: () => Date.now() };

type Raise = typeof import('./notice.ts').raiseNotice;
/** A notice to the site whose file it is: `send` raises it for the site's owner. Never throws:
 *  the file's own state is already saved. */
async function tellSite(siteId: string, send: (clientId: string, raiseNotice: Raise) => Promise<unknown>): Promise<boolean> {
  try {
    const s = await svc(`presence_sites?id=eq.${siteId}&select=id,client_id&limit=1`);
    const clientId = s.ok && Array.isArray(s.json) ? s.json[0]?.client_id : null;
    if (!clientId) return false;
    const { raiseNotice } = await import('./notice.ts');
    await send(String(clientId), raiseNotice);
    return true;
  } catch { return false; }   // the file's state stands; only the notice is lost
}

/** The 15-minute run's chore. Counts only: a refused file is the check working, not the run failing. */
export async function runUploadChecks(limit = UPLOAD_CHECKS_PER_RUN): Promise<Record<string, unknown>> {
  const now = uploadCheckDeps.now();
  const nowIso = new Date(now).toISOString();
  // item 496: oldest first, no two-day cut-off, and a file waiting for its next look left out
  const r = await svc(`presence_media?checked_at=is.null&deleted_at=is.null&or=(check_after.is.null,check_after.lte.${encodeURIComponent(nowIso)})&order=created_at.asc&limit=${Math.max(1, Math.min(100, limit))}&select=id,site_id,storage_path,mime,bytes,alt_text,metadata,created_at,check_tries`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return r && r.status === 400 ? { skipped_not_ready: true } : { ok: false };   // 400: before migration 0425 (no check_after)
  const list = r.json as Array<{ id: string; site_id: string; storage_path: string; mime: string; bytes: number; alt_text: string; metadata?: Record<string, unknown> | null; created_at?: string; check_tries?: number | null }>;
  let checked = 0, refused = 0, waiting = 0, kept_older = 0, warned = 0;
  const f = uploadCheckDeps.fetch as unknown as Fetch;
  const mark = (m: { id: string; site_id: string }, patch: Record<string, unknown>) =>
    svc(`presence_media?id=eq.${m.id}&site_id=eq.${m.site_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) }).catch(() => {});
  await fewAtATime(list, 4, async (m) => {
    const at = new Date(uploadCheckDeps.now()).toISOString();
    const name = String(m.alt_text || '') || String((m.metadata && typeof m.metadata === 'object' && m.metadata.title) || '');
    // a row that claims no kind at all: nothing came through a browser's upload door to check
    if (!String(m.mime || '').trim()) { await mark(m, { checked_at: at }); checked++; return; }
    const v = await inspectStoredFile(String(m.storage_path || ''), String(m.mime || ''), Number(m.bytes) || 0, f).catch(() => ({ kind: 'unknown' }) as StoredVerdict);
    if (v.kind === 'missing' || v.kind === 'unknown') {
      // item 496: looked at again later each time, so an unused link can't fill every run
      const tries = (Number(m.check_tries) || 0) + 1;
      await mark(m, { check_tries: Math.min(tries, 32000), check_after: checkAgainAt(tries, uploadCheckDeps.now()) });
      waiting++; return;
    }
    const older = !!m.created_at && Date.parse(String(m.created_at)) < now - UPLOAD_CHECK_WINDOW_MS;
    if (v.kind === 'ok') {
      await mark(m, { checked_at: at, ...(v.size !== null && v.size > 0 ? { bytes: v.size } : {}) });
      checked++;
      if (riskyName(m.alt_text, m.metadata && typeof m.metadata === 'object' ? m.metadata.title : '')) {
        const w = riskyNameWords(name);
        if (await tellSite(m.site_id, (clientId, raiseNotice) => raiseNotice({ siteId: m.site_id, clientId, kind: 'upload_warning', period: `name:${m.id}`, headline: w.headline, body: w.body }))) warned++;
      }
      return;
    }
    if (older) {
      // item 496: a file from before the check shipped may be on a website: kept, and the site told
      await mark(m, { checked_at: at });
      kept_older++;
      const w = olderFileWords(name, v.message);
      await tellSite(m.site_id, (clientId, raiseNotice) => raiseNotice({ siteId: m.site_id, clientId, kind: 'upload_warning', period: `older:${m.id}`, headline: w.headline, body: w.body }));
      return;
    }
    await discardRejectedUpload(m.site_id, m.id, String(m.storage_path || ''), f);
    await mark(m, { checked_at: at });
    refused++;
    const w = refusedWords(name, v.message);
    await tellSite(m.site_id, (clientId, raiseNotice) => raiseNotice({ siteId: m.site_id, clientId, kind: 'upload_refused', period: `media:${m.id}`, headline: w.headline, body: w.body }));
  });
  // builder item 1405: ten photos in Files that came without a size. Their reader loads only when there is one
  const bare = await svc(`presence_media?width=is.null&deleted_at=is.null&checked_at=not.is.null&mime=in.(image/jpeg,image/png,image/webp)&or=(check_after.is.null,check_after.lte.${new Date(now).toISOString()})&order=created_at.desc&limit=10&select=id,site_id,storage_path`).catch(() => null);
  const sized = (bare?.json as unknown[])?.[0] ? await (await import('./picture_size.ts')).fillPictureSizes(f, now, bare!.json) : 0;
  return { read: list.length, checked, refused, waiting, kept_older, warned, sized };
}
