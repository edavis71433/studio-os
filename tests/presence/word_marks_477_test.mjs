// ── Builder item 477: colour and size on the words picked ──
// The text bar's Size and Colour changed a whole section. Now they go on the words picked, stored as
// "[the words]{.accent .l}": one colour (the look's accent, a light or a dark of it) and one size
// (smaller, larger, extra large) at most. This drives the real reader (lib/markdown.ts), the look's
// styles (lib/site_blocks.ts), the owner-notes check, site search's snippets, and the editor's own
// serializer (extracted from the editor and run, as design_canvas_test does), so what the bar shows
// is what is stored and what is stored is what a visitor sees. Pure.
//   deno run --allow-read tests/presence/word_marks_477_test.mjs
import { editorSource } from './editor_source.mjs';
const { renderMarkdown, unmarkWords, WORD_MARKS } = await import('../../supabase/functions/presence/lib/markdown.ts');
const { sectionStyles } = await import('../../supabase/functions/presence/lib/site_blocks.ts');
const { noteIn, ownerNotes } = await import('../../supabase/functions/presence/lib/owner_notes_check.ts');
const { plainSnippet } = await import('../../supabase/functions/presence/lib/search_index.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

// ═══ the reader ═══
{
  ok('the six marks', JSON.stringify(WORD_MARKS) === JSON.stringify(['accent', 'light', 'dark', 's', 'l', 'xl']));
  ok('a colour on words is a span with its class', renderMarkdown('We are [open late]{.accent} on Fridays.') === '<p>We are <span class="mk-accent">open late</span> on Fridays.</p>');
  ok('a colour and a size together: one span, both classes', renderMarkdown('[Fresh]{.dark .xl}') === '<p><span class="mk-dark mk-xl">Fresh</span></p>');
  ok('bold inside a mark, and a mark inside bold', renderMarkdown('[**big**]{.l} and **a [b]{.s} c**') === '<p><span class="mk-l"><strong>big</strong></span> and <strong>a <span class="mk-s">b</span> c</strong></p>');
  ok('a link beside a mark keeps its own way', renderMarkdown('[hi]{.accent} [prices](https://x.example/p)') === '<p><span class="mk-accent">hi</span> <a href="https://x.example/p" rel="noopener">prices</a></p>');
  ok('two colours, or a class nobody offers, stay plain words', renderMarkdown('[a]{.accent .dark} [b]{.red} [c]{.l .xl}') === '<p>[a]{.accent .dark} [b]{.red} [c]{.l .xl}</p>');
  ok('words in a mark are escaped like any words', renderMarkdown('[<b>x</b>]{.accent}') === '<p><span class="mk-accent">&lt;b&gt;x&lt;/b&gt;</span></p>');
  ok('a mark in a list item and a heading', renderMarkdown('- [one]{.accent}\n\n## [Two]{.l}') === '<ul><li><span class="mk-accent">one</span></li></ul>\n<h2><span class="mk-l">Two</span></h2>');
  ok('unmarkWords: the words alone', unmarkWords('a [b]{.accent .l} c [d](https://x.example)') === 'a b c [d](https://x.example)');
}

// ═══ the look draws them, only where a page uses one ═══
{
  const css = sectionStyles(new Set(['mk-accent', 'mk-l']));
  ok('a page with an accent mark and a larger one carries those two rules', /\.mk-accent\{color:var\(--accent\)\}/.test(css) && /\.mk-l\{font-size:1\.25em\}/.test(css), css.slice(0, 200));
  ok('…and not the four it doesn’t use', !/\.mk-(light|dark|s|xl)\{/.test(css));
  ok('a page with no marks carries none', !/\.mk-/.test(sectionStyles(new Set(['block', 'block-richtext']))));
}

// ═══ a mark is no note for the owner, and search reads its words ═══
{
  ok('words with a colour are not a note in square brackets', noteIn('We are [open late]{.accent}.') === '' && noteIn('Call [your phone number].') === '[your phone number]');
  const notes = ownerNotes({ identity: { description: 'Lawns cut, [hedges]{.dark} trimmed.' }, locations: [], offerings: [], faqs: [], testimonials: [], posts: [], settings: { blocks: [{ type: 'richtext', title: 'Hi', body: '[Big news]{.xl}' }] } });
  ok('so a site with marks publishes', notes.length === 0, JSON.stringify(notes));
  ok('site search shows the words, not the marks', plainSnippet('We are [open late]{.accent} on **Fridays**.') === 'We are open late on Fridays .');
}

// ═══ the editor's serializer writes what the reader reads ═══
{
  const src = await editorSource();
  const extractFn = (name) => {
    const start = src.indexOf('function ' + name + '(');
    let depth = 0;
    for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1); }
    throw new Error('not found: ' + name);
  };
  const ser = new Function('return (' + extractFn('ipeSerializeMd') + ')')();
  const cut = new Function('return (' + extractFn('ipeCleanCut') + ')')();
  const T = (s) => ({ nodeType: 3, nodeValue: s });
  const E = (tag, attrs, ...kids) => ({ nodeType: 1, tagName: tag.toUpperCase(), childNodes: kids, attrs: attrs || {}, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, hasAttribute(k) { return k in this.attrs; } });
  const p = (...kids) => E('div', {}, E('p', {}, ...kids));
  ok('a marked run serializes to its mark', ser(p(T('We are '), E('span', { class: 'mk-accent' }, T('open late')), T('.'))) === 'We are [open late]{.accent}.');
  ok('a colour and a size: colour first, as the reader takes them', ser(p(E('span', { class: 'mk-xl mk-dark' }, T('Fresh')))) === '[Fresh]{.dark .xl}');
  ok('bold inside a mark', ser(p(E('span', { class: 'mk-l' }, E('strong', {}, T('big'))))) === '[**big**]{.l}');
  ok('a mark inside bold', ser(p(E('strong', {}, T('a '), E('span', { class: 'mk-s' }, T('b')), T(' c')))) === '**a [b]{.s} c**');
  ok('a span that isn’t a mark is only its words', ser(p(E('span', { class: 'other' }, T('plain')))) === 'plain');
  const notes = [];
  ok('a mark holding a link keeps its words without the mark, and says so', ser(p(E('span', { class: 'mk-accent' }, T('see '), E('a', { href: 'https://x.example' }, T('this')))), notes) === 'see [this](https://x.example)' && notes.length === 1);
  for (const md of ['We are [open late]{.accent}.', '[Fresh]{.dark .xl} bread', '**a [b]{.s} c**']) {
    const html = renderMarkdown(md);
    // read the reader's HTML back the way the canvas holds it
    const parse = (h) => { const root = E('div', {}); const stack = [root]; for (const m of h.matchAll(/<(\/?)([a-z0-9]+)((?:\s+[a-z-]+="[^"]*")*)\s*>|([^<]+)/gi)) { if (m[4] !== undefined) { stack[stack.length - 1].childNodes.push(T(m[4])); continue; } if (m[1]) { stack.pop(); continue; } const el = E(m[2], {}); (m[3] || '').replace(/([a-z-]+)="([^"]*)"/gi, (_x, k, v) => { el.attrs[k] = v; return ''; }); stack[stack.length - 1].childNodes.push(el); stack.push(el); } return root; };
    ok(`round trip: ${md}`, ser(parse(html)) === md, ser(parse(html)));
  }
  ok('a cap landing inside a mark keeps its words, plain', cut('We are [open late]{.acc', 22) === 'We are open late');
  ok('a cap landing on a link is still dropped whole', cut('see [prices](https://x.exa', 25) === 'see ');
}

console.log(`\n════ WORD MARKS 477: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
