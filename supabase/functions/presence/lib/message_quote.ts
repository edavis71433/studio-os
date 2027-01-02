// Loaded when an email that quotes somebody's message is being sent, and not before.
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A message somebody typed, quoted in an email. Its lines stay lines, and a long one stops at the end of a word with
 *  "…" and says where the rest is (builder items 344 and 1446: a project message stopped in the middle of a word, as one
 *  block, with nothing to say that there was more). */
export const QUOTE_MAX = 500;
export function messageQuote(body: unknown): string {
  const all = String(body ?? '').replace(/\r\n?/g, '\n').trim(), cut = all.length > QUOTE_MAX;
  const end = cut ? all.slice(0, QUOTE_MAX + 1).search(/\s\S*$/) : -1;   // one long word has no end to stop at
  const shown = cut ? all.slice(0, end > QUOTE_MAX / 2 ? end : QUOTE_MAX).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…' : all;
  return `<blockquote style="margin:8px 0;padding:8px 14px;border-left:3px solid #ccc">${esc(shown).replace(/\n/g, '<br>')}</blockquote>${cut ? '<p style="font-size:13px;color:#6b6478">That is the first part. Read the rest in your client portal.</p>' : ''}`;
}
