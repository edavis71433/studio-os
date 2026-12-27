// ── A cut never ends inside an emoji ─────────────────────────────────────────
// An emoji is two halves to JavaScript, and a cut at a set length can land between them. The page then shows the
// half that is left as a box. lib/db.ts leaves such halves out of every write; this is for words that are drawn.
// The editor's own cut has the same care (presence-edit.js ipeCleanCut). The review of Dec 22, point 16.
/** The first `max` letters of some words, without half an emoji at the end. Pure. */
export const cutAt = (t: string, max: number): string => { const c = t.slice(0, max); return c.length < t.length && /[\ud800-\udbff]$/.test(c) ? c.slice(0, -1) : c; };
