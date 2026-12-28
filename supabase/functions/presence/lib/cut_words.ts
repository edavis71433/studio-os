// Sales item 482: words that must be cut to fit end at a word, with "…", so nobody takes the piece for the whole.
// Small on purpose: Home's list, the taps on a phone and the notices all use it.
/** `text` on one line, at most `max` long, cut at the end of a word and marked "…". One long word is cut where it must be. Pure. */
export function cutAtWord(text: unknown, max: number): string {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const room = t.slice(0, max - 1), at = t[max - 1] === ' ' ? room.length : room.lastIndexOf(' ');
  return (at > max / 2 ? room.slice(0, at) : room.replace(/[\uD800-\uDBFF]$/, '')).replace(/[\s,;:–—-]+$/, '') + '…';
}
