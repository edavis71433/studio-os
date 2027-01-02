// ── Builder item 1377: files that came with an email ──────────────────────────
// The files themselves aren't fetched or kept yet. Until they are, nobody is left thinking there were none: the
// conversation, "Didn't land", the studio's alert and the answer the client gets say which came.
import { clean, parseInbound, splitQuotedReply } from './inbound_email.ts';

/** The names of the files a person sent with an email, in plain words where one has no name. Left out: a mail
 *  program's own parts (a digital signature), and the small numbered pictures Outlook puts in every email for the
 *  logo under a name, unless nothing was written or the picture is too big to be one. Pure. */
export function filesIn(data: unknown): string[] {
  const d = (data && typeof data === 'object') ? data as any : {};
  const wrote = !!splitOff(parseInbound({ data: d })?.text || '').text;
  const out: string[] = [];
  for (const a of Array.isArray(d.attachments) ? d.attachments.slice(0, 100) : []) {
    if (!a || typeof a !== 'object') continue;
    const type = String(a.content_type || '').toLowerCase();
    const name = clean(a.filename ?? a.name, 300).replace(/^.*[\\/]/, '').replace(/\s+/g, ' ').trim();
    if (/pkcs7-signature|pgp-signature/.test(type) || /^smime\.p7s$/i.test(name)) continue;
    const inside = !!a.content_id || /^inline/i.test(String(a.content_disposition || ''));
    if (inside && wrote && /^(image\d{3}|outlook-[\w-]+)\.(png|jpe?g|gif|bmp)$/i.test(name) && !(Number(a.size) >= 40_000)) continue;
    out.push(name.length > 60 ? name.slice(0, 48) + '…' + name.slice(-11) : name || (type.startsWith('image/') ? 'a picture' : 'a file'));
  }
  return out;
}

/** "logo.png", "a.png and b.png", "a.png, b.png, c.pdf and 2 more". Pure. */
export function fileNames(files: string[]): string {
  const shown = files.length > 4 ? [...files.slice(0, 3), `${files.length - 3} more`] : files;
  return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/** What the conversation says about them. The client reads it too, in their portal. '' when there were none. Pure. */
export function filesNote(files: string[]): string {
  if (!files.length) return '';
  return files.length === 1 ? `1 file came with this email: ${fileNames(files)}. It wasn’t kept.` : `${files.length} files came with this email: ${fileNames(files)}. They weren’t kept.`;
}

/** Their new words and the earlier email quoted under them. A reply that is only a quote has no new words
 *  (splitQuotedReply gives that one back whole, since a page has to show something). Pure. */
function splitOff(text: string): { text: string; quoted: string } {
  const p = splitQuotedReply(text);
  return p.quoted || splitQuotedReply('x\n\n' + text).text !== 'x' ? p : { text: '', quoted: text.trim() };
}

/** The message as it is kept: their words, the line about the files, and the earlier email last, so the page still
 *  folds it. With nothing written, the subject stands in when it says something of its own ("Our logo"); "Re: Your
 *  proposal" doesn't. Without files the text comes back as it was. Pure. */
export function withFilesNote(text: string, subject: string, files: string[]): string {
  if (!files.length) return text;
  const p = splitOff(text);
  const said = p.text || (/^\s*(re|aw|sv|antw|fwd?|wg|tr|rv)\s*:/i.test(subject) ? '' : subject);
  return [said, filesNote(files), p.quoted].filter(Boolean).join('\n\n');
}

/** What the studio's alert quotes. The bell keeps the first 160 letters, so the files come first when both don't fit. Pure. */
export function alertWords(text: string, files: string[], onProject: boolean): string {
  if (!files.length) return splitQuotedReply(text).text;
  const said = splitOff(text).text, it = files.length === 1 ? 'it' : 'them';
  const note = `${filesNote(files)} ${onProject ? `Ask for ${it} on their project.` : `Ask them to send ${it} another way.`}`;
  return said.length + note.length < 150 ? [said, note].filter(Boolean).join('\n\n') : [note, said].filter(Boolean).join('\n\n');
}
