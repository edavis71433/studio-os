// ── Builder list item 147: a visitor's photos and PDFs, sent with a form ─────
// Builder item 554: and Word files, so a "send us your résumé" form works (a .docx, or an old .doc).
// A form's "Photo or file" field takes up to three photos (JPEG, PNG, WebP), PDFs or Word files,
// 10 MB each, 20 MB in all. They arrive with the form (multipart), are checked by their
// first bytes, not their name, and go into the same private bucket the media library
// uses, under forms/<site>/, never on the site and never listed with the owner's
// photos. The enquiry keeps what each one is (fields.__files); the Inbox shows them and
// opens one through a link that lasts ten minutes. A send judged spam keeps nothing.
// Item 203: a site keeps at most FILE_LIMITS.site of them in all (the media library's own
// size), so a stranger can't run up its storage; a message's files go when it is deleted
// (the Inbox's Delete, or Spam's 30 days, ops/retention.ts), and before the message does.
import { BUCKET, MIME_ALLOW, MAX_BYTES } from './media.ts';
import { svc } from './db.ts';

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

/** What a "Photo or file" field takes: the media library's own kinds and size. */
export const FILE_LIMITS = { perField: 3, bytes: MAX_BYTES, total: 20 * 1024 * 1024, site: 1024 * 1024 * 1024, types: [...MIME_ALLOW, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'] } as const;   // item 554: Word too
/** Builder item 554: the two Word kinds a form takes. */
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const DOC = 'application/msword';
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', [DOCX]: 'docx', [DOC]: 'doc' };
export const isWordType = (t: string) => t === DOCX || t === DOC;

// the bytes as one Latin-1 string, to look for the names a Word file's parts carry
const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
// the same name as an OLE file writes it: each letter followed by a zero byte
const wide = (s: string) => [...s].map((c) => c + '\u0000').join('');

/** The file's real kind, from its bytes; null for anything but the six kinds. Item 554: a Word
 *  file is a .docx (a zip holding word/document.xml) or an old .doc (an OLE file holding a
 *  WordDocument stream). One that carries macros (a vbaProject part, a Macros or VBA store) is
 *  refused like any other kind: a stranger's file must never run code on the owner's computer. */
export function sniffType(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (b.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (b.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (b.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (b.length >= 5 && at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf';
  if (b.length >= 30 && at(0, 0x50, 0x4b, 0x03, 0x04)) {   // PK..: a zip
    const s = latin1(b);
    return s.includes('word/document.xml') && !/vbaProject\.bin/i.test(s) ? DOCX : null;
  }
  if (b.length >= 512 && at(0, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) {   // an OLE file
    const s = latin1(b);
    return s.includes(wide('WordDocument')) && !s.includes(wide('Macros')) && !s.includes(wide('_VBA_PROJECT')) ? DOC : null;
  }
  return null;
}

/** A name fit to show and to save under: no path, no control characters, at most 120 characters. */
export function cleanFileName(name: unknown): string {
  const base = String(name ?? '').split(/[\\/]/).pop() || '';
  return base.replace(/[\u0000-\u001f\u007f"<>]/g, '').trim().slice(0, 120) || 'file';
}

export interface StoredFile { key: string; name: string; type: string; size: number; path: string }
type Put = (path: string, bytes: Uint8Array, type: string) => Promise<boolean>;
const putObject: Put = async (path, bytes, type) => {
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, 'Content-Type': type, 'x-upsert': 'false' }, body: bytes as unknown as BodyInit,
  }).catch(() => null);
  return !!r?.ok;
};

/** Check and keep the files of one send. All or nothing: a file that isn't what it says,
 *  or a store that refuses one, keeps none (and says which). `used` is what the site's
 *  messages already keep (formFileBytes); null when that couldn't be read, as the media
 *  library does, so a slow read never costs a customer their files.
 *  Round eight, review L05 #2: "keeps none" is now true. Every file is checked (its size and
 *  what it really is) before the first is stored, and when the store refuses one, the ones this
 *  send already stored are removed again. They stayed: a signed-out visitor could fill the
 *  storage with sends refused part-way, which nothing counted and nothing removed. */
export async function storeFormFiles(siteId: string, entries: Array<{ key: string; file: File }>, put: Put = putObject, used: number | null = null, remove: Remove = removeObjects):
  Promise<{ ok: true; files: StoredFile[] } | { ok: false; error: 'not_allowed' | 'too_large' | 'write_failed' | 'site_full'; name: string }> {
  const total = entries.reduce((n, e) => n + (e.file.size || 0), 0);
  if (total > FILE_LIMITS.total) return { ok: false, error: 'too_large', name: '' };
  if (used !== null && used + total > FILE_LIMITS.site) return { ok: false, error: 'site_full', name: '' };
  const checked: Array<{ key: string; name: string; bytes: Uint8Array; type: string }> = [];
  for (const { key, file } of entries) {
    const name = cleanFileName(file.name);
    if (file.size > FILE_LIMITS.bytes) return { ok: false, error: 'too_large', name };
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length > FILE_LIMITS.bytes) return { ok: false, error: 'too_large', name };
    const type = sniffType(bytes);
    if (!type) return { ok: false, error: 'not_allowed', name };
    checked.push({ key, name, bytes, type });
  }
  const files: StoredFile[] = [];
  for (const { key, name, bytes, type } of checked) {
    const path = `forms/${siteId}/${crypto.randomUUID()}.${EXT[type]}`;
    if (!(await put(path, bytes, type))) {
      await removeFormFiles(files.map((f) => f.path), remove);
      return { ok: false, error: 'write_failed', name };
    }
    files.push({ key, name, type, size: bytes.length, path });
  }
  return { ok: true, files };
}

/** What a stored enquiry says about its files (fields.__files), for the Inbox and the
 *  answers table: name, kind and size, and the number to ask for one by. Never the path. */
export function filesOf(fields: unknown): Array<{ n: number; key: string; name: string; type: string; size: number }> {
  const list = fields && typeof fields === 'object' ? (fields as { __files?: unknown }).__files : null;
  return Array.isArray(list) ? list.filter((f) => f && typeof f.path === 'string').map((f: any, n) => ({ n, key: String(f.key || ''), name: cleanFileName(f.name), type: String(f.type || ''), size: Number(f.size) || 0 })) : [];
}
/** The stored path of file `n` on an enquiry, or null. */
export function filePath(fields: unknown, n: number): string | null {
  const list = fields && typeof fields === 'object' ? (fields as { __files?: unknown }).__files : null;
  const f = Array.isArray(list) ? list[n] : null;
  return f && typeof f.path === 'string' && f.path.startsWith('forms/') ? f.path : null;
}

/** Every stored path on an enquiry (fields.__files), for removing them. */
export function filePathsOf(fields: unknown): string[] {
  const list = fields && typeof fields === 'object' ? (fields as { __files?: unknown }).__files : null;
  return Array.isArray(list) ? list.map((_, n) => filePath(fields, n)).filter((p): p is string => !!p) : [];
}

/** What a site's messages keep in files, in bytes; null when it couldn't be read.
 *  Round eight, review L05 #14: read in pages of 1,000 (the most the database gives at once),
 *  in a set order. One read of "5,000" got 1,000 in no order, so past 1,000 messages with files
 *  the total came out too low and the site's 1 GB limit never closed. */
export async function formFileBytes(siteId: string): Promise<number | null> {
  let n = 0;
  for (let offset = 0; offset < 200_000; offset += 1000) {
    const r = await svc(`presence_form_submissions?site_id=eq.${siteId}&fields->>__files=not.is.null&select=id,__files:fields->__files&order=id.asc&limit=1000&offset=${offset}`).catch(() => null);
    if (!r || !r.ok || !Array.isArray(r.json)) return null;
    for (const row of r.json) {
      const list = Array.isArray(row?.__files) ? row.__files : Array.isArray(row?.fields?.__files) ? row.fields.__files : [];
      for (const f of list) n += Number(f?.size) || 0;
    }
    if (r.json.length < 1000) return n;
  }
  return n;
}

type Remove = (paths: string[]) => Promise<boolean>;
const removeObjects: Remove = async (paths) => {
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }),
  }).catch(() => null);
  if (r) await r.body?.cancel().catch(() => {});
  return !!r?.ok;
};
/** Remove stored form files (only paths under forms/). True when the store said yes, or there was nothing to remove. */
export async function removeFormFiles(paths: string[], remove: Remove = removeObjects): Promise<boolean> {
  const mine = paths.filter((p) => typeof p === 'string' && p.startsWith('forms/') && !p.includes('..'));
  if (!mine.length) return true;
  for (let i = 0; i < mine.length; i += 100) if (!(await remove(mine.slice(i, i + 100)))) return false;
  return true;
}

/** Item 203: how long a message stays in Spam (the Inbox's Spam shows that long). */
export const SPAM_KEEP_DAYS = 30;
/** The retention sweep's part: messages in Spam older than `cutoffIso` go, each one's
 *  files first. A message whose files the store refused stays for the next run. The
 *  number gone, or false when the read or the delete failed. */
export async function clearOldSpam(cutoffIso: string, limit = 200, remove: Remove = removeObjects): Promise<number | false> {
  const q = await svc(`presence_form_submissions?spam=eq.true&created_at=lt.${encodeURIComponent(cutoffIso)}&select=id,fields&order=created_at.asc&limit=${limit}`);
  if (!q.ok || !Array.isArray(q.json)) return false;
  const gone: string[] = [];
  for (const row of q.json) if (await removeFormFiles(filePathsOf(row?.fields), remove)) gone.push(String(row.id));
  if (!gone.length) return q.json.length ? false : 0;
  const d = await svc(`presence_form_submissions?id=in.(${gone.join(',')})&spam=eq.true`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  return d.ok && gone.length === q.json.length ? gone.length : false;
}

/** A ten-minute link to one file; a PDF opens as a download, under its own name. */
export const FILE_LINK_TTL = 600;
export async function fileLink(path: string, name: string, type: string): Promise<string | null> {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/sign/${BUCKET}/${path}`, {
      method: 'POST', headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: FILE_LINK_TTL }),
    });
    const j = await r.json().catch(() => null);
    if (!j?.signedURL) return null;
    // a PDF or a Word file (item 554) downloads under its own name; a photo opens in the tab
    return `${SB_URL}/storage/v1${j.signedURL}${type === 'application/pdf' || isWordType(type) ? `&download=${encodeURIComponent(name)}` : ''}`;
  } catch { return null; }
}
