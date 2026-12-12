// ── Builder item 325: the dozen how-tos stay true, in every place they show ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/howtos_test.mjs
// The words live in supabase/functions/presence/lib/howtos.ts. Help's Ask box finds them there
// (routes/help.ts); the browser reads a copy in howtos.js, which the editor's "?" and Help load
// with ?v=<the copy's own digest>; each has a picture in thumbs/howtos. When this fails on the
// copy or a ?v=, run `deno run --allow-read --allow-write scripts/howtos/write.ts` and commit.
// When it fails on a picture, retake them:
//   HOWTOS_SHOOT=1 npx playwright test -c scripts/howtos/playwright.config.ts
import { HOWTOS, matchHowto, howtoLink, howtoAnswer } from '../../supabase/functions/presence/lib/howtos.ts';
import { withBlock, version, LOADERS, REF } from '../../scripts/howtos/copy.ts';
import { handleHelpAsk } from '../../supabase/functions/presence/routes/help.ts';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

// ═══ the words ═══
ok('a dozen how-tos, each its own plain id', HOWTOS.length === 12 && new Set(HOWTOS.map((h) => h.id)).size === 12 && HOWTOS.every((h) => /^[a-z0-9-]+$/.test(h.id)));
const long = HOWTOS.flatMap((h) => h.steps.filter((s) => s.length > 140 || s.length < 10).map((s) => `${h.id}: ${s}`));
ok('four steps each, every one of them short', HOWTOS.every((h) => Array.isArray(h.steps) && h.steps.length === 4) && long.length === 0, long.join(' | '));
const loud = HOWTOS.flatMap((h) => [h.title, ...h.steps, h.alt].filter((s) => /[—()]|\s-\s/.test(s)).map((s) => `${h.id}: ${s}`));
ok('plain words: no dashes between words and no brackets', loud.length === 0, loud.join(' | '));
ok('a short title, a group, words to find it by, and its picture described', HOWTOS.every((h) => h.title.length <= 40 && h.group && h.kw.length >= 3 && h.kw.every((k) => k === k.toLowerCase()) && h.alt.length >= 20));
ok('each one goes to a place in the editor', HOWTOS.every((h) => /^\/presence\.html#[a-z]+$/.test(h.go.href) && h.go.label));

// ═══ the pictures ═══
const pics = HOWTOS.map((h) => { try { const b = Deno.readFileSync(new URL(`thumbs/howtos/${h.id}.jpg`, ROOT)); return { id: h.id, size: b.length, jpeg: b[0] === 0xff && b[1] === 0xd8 }; } catch { return { id: h.id, size: 0, jpeg: false }; } });
const badPics = pics.filter((p) => !p.jpeg || p.size < 5_000 || p.size > 120_000);
ok('each has its picture, a JPEG under 120 kB', badPics.length === 0, badPics.map((p) => `${p.id} ${p.size}`).join(', '));

// ═══ the browser's copy ═══
const js = read('howtos.js');
let current = false;
try { current = withBlock(js, HOWTOS) === js; } catch { /* the markers are gone: not current */ }
ok('the copy in howtos.js is current (scripts/howtos/write.ts)', current);
const v = await version(js);
const behind = LOADERS.filter((p) => { const m = read(p).match(REF) || []; return !m.length || m.some((x) => x !== `/howtos.js?v=${v}`); });
ok(`each page that loads howtos.js asks for this copy (?v=${v})`, behind.length === 0, behind.join(', '));
// the editor's "?", the dialog and Help's list are driven in a browser: tests/e2e/howtos-325.spec.ts

// ═══ finding one ═══
const finds = [
  ['How do I add a page?', 'add-page'], ['how do i change a photo', 'change-photo'], ['can I schedule a blog post for later', 'schedule-post'],
  ['fix a typo in the heading', 'edit-words'], ['add a section with reviews', 'add-section'], ['move a section up', 'move-section'],
  ['change the colors and fonts', 'colours-fonts'], ['how do I change my hours for a lunch break', 'hours'], ['we are closed for christmas', 'special-date'],
  ['how do I publish my changes', 'publish'], ['undo a mistake', 'undo'], ['add my logo', 'logo'],
];
const missed = finds.filter(([q, want]) => matchHowto(q)?.id !== want).map(([q, want]) => `${q} → ${matchHowto(q)?.id ?? 'none'} (wanted ${want})`);
ok('a question finds its how-to, each of the twelve', missed.length === 0, missed.join(' | '));
ok('one passing word, or another subject, finds none', matchHowto('photo') === null && matchHowto('how do I invoice a client') === null && matchHowto('connect my domain') === null && matchHowto('') === null);

// ═══ Help's Ask box ═══
const ask = async (q) => (await (await handleHelpAsk(new Request('https://fn.test/help/ask', { method: 'POST', body: JSON.stringify({ question: q }) }), {})).json()).data;
const post = HOWTOS.find((h) => h.id === 'schedule-post');
const a = await ask('how do I schedule a blog post');
ok('a question only a how-to answers gets its four steps, numbered, with its own link first', a.matched && a.id === 'howto:schedule-post' && a.answer === howtoAnswer(post) && a.answer.startsWith('1. Open Blog') && a.links[0].href === '/help.html#how-schedule-post' && a.links.some((l) => l.href === '/presence.html#updates'), JSON.stringify(a));
const b = await ask('how do I change my opening hours');
ok('…a question a topic answers keeps that answer, with the how-to’s link first', b.id === 'hours' && b.links[0].href === howtoLink(HOWTOS.find((h) => h.id === 'hours')).href && b.links.filter((l) => l.href.includes('#how-')).length === 1, JSON.stringify(b.links));
const c = await ask('how do I send a broadcast');
ok('…and one no how-to fits is answered as before', c.id === 'broadcast' && !c.links.some((l) => l.href.includes('#how-')));

const failed = results.filter((r) => !r.p);
console.log(`\n════ HOW-TOS, ITEM 325: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
