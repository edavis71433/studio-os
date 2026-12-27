// ── Half an emoji is never written (Dec 26 2026) ─────────────────────────────
// Words are cut to a length in about a thousand places, and a cut can land inside an emoji, which is two halves to
// JavaScript. The database refuses the half that is left, and the whole write with it: a photo from another website, a
// visitor's message, a report, a publish. So every door to the database that words go through sends its writes through
// here: presence/lib/db.ts and that function's crash log, _shared/tools/db.ts (the free tools), clever-api's contact form
// and stripe-webhook. A new door does too.
// JSON.stringify writes a whole emoji as itself and a half as an escape (\ud83d), so a half is easy to find: a typed
// backslash (written as two) and a pair written as two escapes are stepped over. tests/presence/half_an_emoji_test.mjs.
const HALVES = /\\(?:\\|ud[89ab][0-9a-f]{2}\\ud[c-f][0-9a-f]{2}|ud[89a-f][0-9a-f]{2})/g;
/** The same request, its words without any half an emoji. */
export const withoutHalves = (init: RequestInit): RequestInit => typeof init.body === 'string' && init.body.includes('\\ud')
  ? { ...init, body: init.body.replace(HALVES, (m) => (m.length === 6 ? '' : m)) } : init;
/** Words, or a row of them, as the database will keep them: for what is worked out before they are saved, like the
 *  fingerprint of an agreement, which must be of what is stored. */
export const asKept = <T>(v: T): T => JSON.parse(String(withoutHalves({ body: JSON.stringify(v) }).body));
