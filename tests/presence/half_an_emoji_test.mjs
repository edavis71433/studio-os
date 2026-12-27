// ── Half an emoji is never written ─────────────────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/half_an_emoji_test.mjs
// An emoji is two halves to JavaScript. The server cuts words to a length in about a thousand places (a photo's
// description from another website, the start of an email, a customer's review), and a cut can land between the
// halves. The database refuses the half that is left, and the whole write with it: "invalid input syntax for type
// json: Unicode low surrogate must follow a high surrogate" (put to a Postgres of our own, Dec 26 2026). So the one
// door every write leaves by (lib/db.ts) leaves the half out. The review of Dec 22, point 16. Made-up words only.
Deno.env.set('SUPABASE_URL', 'https://db.test'); Deno.env.set('SERVICE_ROLE_KEY', 'made-up'); Deno.env.set('SUPABASE_ANON_KEY', 'made-up');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const sent = [];
globalThis.fetch = (url, init) => { sent.push({ url: String(url), init }); return Promise.resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })); };
const { svc, asUser, siteDb } = await import('../../supabase/functions/presence/lib/db.ts');
const last = () => sent[sent.length - 1].init;
const SMILE = '\u{1F600}', HALF = SMILE.slice(0, 1), REST = SMILE.slice(1);
/** What the database reads out of a body: refused, as it refuses it, when a half stands alone. */
const read = (body) => { const v = JSON.parse(body); const all = (x) => (typeof x === 'string' ? x.isWellFormed() : x && typeof x === 'object' ? Object.entries(x).every(([k, y]) => k.isWellFormed() && all(y)) : true); return all(v) ? v : 'refused'; };
const post = (row) => ({ method: 'POST', body: JSON.stringify(row) });
/** A photo's row as the real table takes one, with these words for its description. */
const photo = (alt_text, more = {}) => ({ site_id: 'site-1', storage_path: 'site-1/photo.jpg', alt_text, ...more });

const cut = `Lovely work ${SMILE}`.slice(0, 13);
ok('the words of this test do end in half an emoji', !cut.isWellFormed() && read(JSON.stringify({ cut })) === 'refused');

await svc('presence_media', post(photo(cut, { metadata: { from: [cut, 'as it was'] } })));
let got = read(last().body);
ok('a write by the server leaves the half out and keeps the rest', got !== 'refused' && got.alt_text === 'Lovely work ' && got.metadata.from[0] === 'Lovely work ' && got.metadata.from[1] === 'as it was', last().body);

await asUser('jwt', 'presence_media?id=eq.1', { method: 'PATCH', body: JSON.stringify({ alt_text: cut }) });
got = read(last().body);
ok('so does one made as the person signed in', got !== 'refused' && got.alt_text === 'Lovely work ', last().body);

await svc('presence_media', post([photo(`${REST}starts with the other half`), photo(`${HALF}${HALF}two of them`), photo(`${SMILE}${HALF}`)]));
got = read(last().body);
ok('the other half, two in a row, and one after a whole emoji', got !== 'refused' && got[0].alt_text === 'starts with the other half' && got[1].alt_text === 'two of them' && got[2].alt_text === SMILE, last().body);

// what a person can type and must get back as typed
const TYPED = [`A whole one ${SMILE}`, '\u{1F469}\u200D\u{1F469}\u200D\u{1F467} a family', 'A backslash \\ and the letters \\ud83d typed by hand', 'Two \\\\ud83d and three \\\\\\ud83d', 'A quote " \\" and a line\nend\ttab', '\u0001 a control letter', 'é, ñ, 日本'];
await svc('presence_media', post(TYPED.map((words) => photo(words))));
got = read(last().body);
ok('everything else arrives letter for letter', got !== 'refused' && JSON.stringify(got.map((r) => r.alt_text)) === JSON.stringify(TYPED), JSON.stringify(got));
const plain = JSON.stringify(photo('Lovely work'));
await svc('presence_media', { method: 'POST', body: plain });
ok('and a body with no half in it is sent as it was', last().body === plain);

await svc('presence_media?select=id');
ok('a read is sent as before', last().body === undefined && sent[sent.length - 1].url === 'https://db.test/rest/v1/presence_media?select=id');
ok('the door for one site is one of these two', typeof siteDb === 'function');

// The free tools write by a door of their own, and so do three of this server's files (a client's visibility check among
// them). What they keep is cut from other people's websites and from the answers of AI services, both full of emoji.
const tools = await import('../../supabase/functions/_shared/tools/db.ts');
const report = { tool: 'site_review', input: { url: 'https://example.com' }, raw_results: { title: cut }, findings: { items: [cut, 'as it was'] }, scores: {} };
await tools.insert('tool_reports', report);
got = read(last().body);
ok('the free tools: a report leaves the half out too', got !== 'refused' && got.raw_results.title === 'Lovely work ' && got.findings.items.join() === 'Lovely work ,as it was' && got.tool === 'site_review', last().body);
await tools.patch('tool_reports?id=eq.1', { findings: { items: [cut] } });
ok('…and a change to one', read(last().body) !== 'refused', last().body);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
