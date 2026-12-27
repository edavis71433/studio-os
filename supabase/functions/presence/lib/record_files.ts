// ── Files an email from a record carries, as links (sales item 203, Dec 2026) ──
// The Email box on a person's record or a deal can attach a file from Files, or one uploaded from the
// computer (it goes into Files first, as every upload does). The email carries a link per file, never
// the file itself: a link that names the sent email, which file of it, and a signature
// (_shared/email_infra.ts fileToken). Opening it answers with a ten-minute link to that file, while the
// file is still in Files; a file deleted since shows a short page saying so, and one replaced since still opens
// as it was sent (builder item 1010). The library stays private.
import { svc } from './db.ts';
import { displayName } from './dam.ts';
import { signOriginal, STILL_OPENS } from './media.ts';
import { fileToken, fileTokenOk } from '../../_shared/email_infra.ts';
import { UUID_RE } from './uuid.ts';
import type { FileRow } from './file_owners.ts';
import { publicBase } from '../../_shared/public_base.ts';

/** The most files one email may carry. */
export const RECORD_FILES_MAX = 5;
export interface RecordFile { media_id: string; name: string; mime: string; bytes: number | null }

const rows = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : []);
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** A size in words: "240 KB", "1.2 MB". Pure. */
export function sizeWords(bytes: number | null | undefined): string {
  const b = Number(bytes);
  if (!isFinite(b) || b <= 0) return '';
  return b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

/** The files a send names, checked: each this site's own, in Files (not deleted, not a client's private
 *  file). In the order asked, each once, with its row (`rows`: whose it is, lib/file_owners.ts). An error
 *  message when one isn't. */
export async function pickRecordFiles(siteId: string, raw: unknown): Promise<{ files: RecordFile[]; rows: FileRow[] } | { error: string }> {
  if (raw === undefined || raw === null) return { files: [], rows: [] };
  if (!Array.isArray(raw)) return { error: 'Pick the files again.' };
  const ids = [...new Set(raw.map((x) => String(x || '').toLowerCase()))];
  if (!ids.length) return { files: [], rows: [] };
  if (ids.length > RECORD_FILES_MAX) return { error: `An email can carry ${RECORD_FILES_MAX} files at most.` };
  if (!ids.every((x) => UUID_RE.test(x))) return { error: 'Pick the files again.' };
  const found = rows(await svc(`presence_media?id=in.(${ids.join(',')})&site_id=eq.${siteId}&deleted_at=is.null&select=id,storage_path,alt_text,mime,bytes,metadata,client_private`));
  const byId = new Map(found.filter((m) => m.client_private !== true).map((m) => [String(m.id).toLowerCase(), m]));
  if (ids.some((x) => !byId.has(x))) return { error: 'One of those files isn’t in your Files any more. Pick it again.' };
  return { files: ids.map((x) => { const m = byId.get(x); return { media_id: x, name: displayName(m), mime: String(m.mime || ''), bytes: typeof m.bytes === 'number' ? m.bytes : null }; }), rows: ids.map((x) => byId.get(x) as FileRow) };
}

/** The link file `n` of a sent email carries, on the server's public address (builder item 549), so a
 *  link already sent keeps working if the server's address ever moves. */
export async function recordFileUrl(sentId: string, n: number): Promise<string> {
  const base = publicBase();
  if (!base || !UUID_RE.test(sentId)) return '';
  return `${base}/functions/v1/presence/email/file/${sentId.toLowerCase()}.${n}.${await fileToken(sentId, n)}`;
}

/** The "Attached" part at the end of the email: each file's name as its link, with its size. Pure. */
export function filesBlock(files: Array<RecordFile & { url: string }>): string {
  const live = files.filter((f) => /^https:\/\/[^"'<>\s]+$/.test(f.url));
  if (!live.length) return '';
  return `<p style="margin:18px 0 6px;font-weight:600">${live.length === 1 ? 'A file for you' : 'Files for you'}</p>`
    + live.map((f) => `<p style="margin:4px 0"><a href="${esc(f.url)}" rel="noopener">${esc(f.name)}</a>${sizeWords(f.bytes) ? ` <span style="color:#6b6478">(${sizeWords(f.bytes)})</span>` : ''}</p>`).join('');
}

const page = (status: number, words: string) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>File</title><p style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem">${esc(words)}</p>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

/** GET /email/file/<sent id>.<n>.<signature>: a ten-minute link to that file, while it is still in Files. */
export async function handleEmailFile(sentId: string, n: number, sig: string): Promise<Response> {
  if (!UUID_RE.test(sentId) || !Number.isInteger(n) || n < 0 || n >= RECORD_FILES_MAX || !(await fileTokenOk(sentId, n, sig))) return page(404, 'This link isn’t complete. Ask the person who sent it for the file again.');
  const sent = rows(await svc(`presence_sent_emails?id=eq.${sentId.toLowerCase()}&select=site_id,files&limit=1`).catch(() => null))[0];
  const f = sent && Array.isArray(sent.files) ? sent.files[n] : null;
  if (!f || !UUID_RE.test(String(f.media_id || ''))) return page(404, 'This file isn’t there any more. Ask the person who sent it for it again.');
  const m = rows(await svc(`presence_media?id=eq.${String(f.media_id)}&site_id=eq.${sent.site_id}&${STILL_OPENS}&select=storage_path,client_private&limit=1`).catch(() => null))[0];
  if (!m || m.client_private === true) return page(404, 'This file isn’t there any more. Ask the person who sent it for it again.');
  const url = await signOriginal(String(m.storage_path), 600);
  if (!url) return page(502, 'That file couldn’t be opened just now. Try the link again in a moment.');
  return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/** Sales item 203: each sent email on a timeline gets its row's opened time and file names (one read). */
export async function withSentEmails(siteId: string, items: Array<{ sent_id?: string; opened_at?: string; files?: string[] }>): Promise<void> {
  const ids = [...new Set(items.map((x) => String(x?.sent_id || '')).filter((x) => UUID_RE.test(x)))];
  if (!ids.length) return;
  const sent = rows(await svc(`presence_sent_emails?id=in.(${ids.join(',')})&site_id=eq.${siteId}&select=id,opened_at,files&limit=${ids.length}`).catch(() => null));
  const byId = new Map(sent.map((x) => [String(x.id), x]));
  for (const it of items) {
    const row = it && it.sent_id ? byId.get(String(it.sent_id)) : null;
    if (!row) continue;
    if (row.opened_at) it.opened_at = String(row.opened_at);
    if (Array.isArray(row.files) && row.files.length) it.files = row.files.map((f: any) => String(f?.name || 'A file'));
  }
}
