// ── Undo names its steps, and versions are named in words (builder items 443 and 456) ──
//   443 a step for each change: what changed between two lists, in words (dcDiffWord), and what a
//       step that isn't a section's is (undoRecWord): Undo's message says it.
//   456 a kept version's name, by its biggest change in words (lib/change_log.ts versionName), with
//       the old count names shown the same way in the editor (verName); the dock calls only the
//       version live now "Live now", the others "Was live" (dcTwVersions); the Changes page reads
//       a version's name (describePublish).
// The editor's pieces are pulled out of its source and run (as editor_small_nov_22_test does).
//   deno run --allow-read --allow-env tests/presence/undo_versions_443_456_test.mjs
import { editorSource } from './editor_source.mjs';
import { versionName, describePublish } from '../../supabase/functions/presence/lib/change_log.ts';

const src = editorSource();
let pass = 0, fail = 0;
const ok = (name, cond, note = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${note && !cond ? ' — ' + note : ''}`); };
function balanced(text, from) {
  let depth = 0;
  for (let j = from; j < text.length; j++) {
    const c = text[j];
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { depth--; if (depth === 0) return text.slice(from, j + 1); }
  }
  throw new Error('unbalanced from ' + from);
}
const fnSrc = (name) => { const at = src.indexOf('function ' + name + '('); if (at < 0) throw new Error('no function ' + name); const open = src.indexOf('{', at); return src.slice(at, open) + balanced(src, open); };
const constSrc = (name) => { const at = src.indexOf('const ' + name + ' = '); if (at < 0) throw new Error('no const ' + name); const open = at + ('const ' + name + ' = ').length; return balanced(src, open); };
const value = (name, scope = {}) => new Function(...Object.keys(scope), 'return (' + constSrc(name) + ');')(...Object.values(scope));
const fn = (name, scope = {}) => new Function(...Object.keys(scope), 'return (' + fnSrc(name) + ');')(...Object.values(scope));
// `const NAME = (…) => …;`: a block body by its braces, else up to the end of the line
const arrow = (name, scope = {}) => {
  const at = src.indexOf('const ' + name + ' = ('); if (at < 0) throw new Error('no const ' + name);
  const start = at + ('const ' + name + ' = ').length, to = src.indexOf('=>', start);
  const body = src.slice(to + 2).trimStart();
  const text = body.startsWith('{') ? src.slice(start, to + 2) + ' ' + balanced(body, 0) : src.slice(start, src.indexOf(';\n', to));
  return new Function(...Object.keys(scope), 'return (' + text + ');')(...Object.values(scope));
};

// ═══ 456: a version's name, from the saves since the last one went live ═══
{
  const ev = (entity_type, fields, action = 'update', summary = 'Updated site settings') => ({ entity_type, action, summary, detail: { fields } });
  ok('456: the first version is "First publish"', versionName([ev('settings', ['blocks'])], true) === 'First publish');
  const many = [...Array(31)].map(() => ev('settings', ['blocks'])).concat([ev('identity', ['tagline'], 'update', 'Changed the tagline'), ev('location', ['hours'], 'update', 'Changed hours')]);
  const name = versionName(many, false);
  ok('456: named by its biggest change, in words, with no counts', name === 'Changed the page sections, and more', name);
  ok('456: one kind of change alone is just that', versionName([ev('location', ['hours']), ev('location', ['hours'])], false) === 'Changed the opening hours', versionName([ev('location', ['hours'])], false));
  ok('456: nothing in the log since the last version reads as before', versionName([], false) === 'Publishing your site');
  ok('456: never a number in a name', !/\d/.test(name));
  const said = (summary) => describePublish({ id: 'p', at: 't', site_id: 's', source: 'publish', actor: null, actor_kind: 'client', kind: 'publish', status: 'live', summary })?.text;
  ok('456: the Changes page reads the name', said('Changed the opening hours, and more') === 'published the site: changed the opening hours, and more', said('Changed the opening hours, and more'));
  ok('456: …and the first one', said('First publish') === 'published the site for the first time');
  ok('456: …and an old counted one still counts', said('2 settings changes, 1 photos change') === 'published the site. 3 changes went live');
  ok('456: …and a name that isn’t one (a note, a probe) says the changes went live', said('probe publish') === 'published the site. The changes went live' && said('Holiday hours') === 'published the site. The changes went live');
}

// ═══ 456: the editor shows old count names in words, and one version live now ═══
{
  const verName = fn('verName', { VER_COUNT_WORDS: value('VER_COUNT_WORDS'), VOCAB: { label: 'Menu' } });
  ok('456: an old count name is shown by its biggest change', verName('1 site change, 31 settings changes, 1 restore change, 5 business details changes') === 'Changed your pages and sections, and more', verName('1 site change, 31 settings changes, 1 restore change, 5 business details changes'));
  ok('456: one kind alone, with deletions, in words', verName('3 FAQs changes (including 1 deletion)') === 'Changed your questions' && verName('4 offerings changes') === 'Changed your menu');
  ok('456: a name in words, a note or a "Published again" stays as it is', verName('Changed the opening hours') === 'Changed the opening hours' && verName('Holiday hours') === 'Holiday hours' && verName('Published again: the version from Nov 3') === 'Published again: the version from Nov 3');
  const dcTwVersions = fn('dcTwVersions', { VERSIONS_SHOWN: 10, verName });
  const got = dcTwVersions([
    { id: 'a', at: '2026-11-20T18:00:00Z', status: 'live', summary: 'Changed the opening hours' },
    { id: 'b', at: '2026-11-16T17:00:00Z', status: 'live', summary: '2 FAQs changes' },
    { id: 'c', at: '2026-11-12T17:00:00Z', status: 'live', summary: '' },
  ], []);
  ok('456: only the newest live publish is live now', got.map((v) => v.live).join() === 'true,false,false');
  ok('456: the others were live once', got.map((v) => v.was).join() === 'true,true,true');
  ok('456: each carries its name in words', got[1].says === 'Changed your questions' && got[0].says === 'Changed the opening hours');
  ok('456: nothing live at all, nothing live now', dcTwVersions([{ id: 'x', at: '2026-11-20T18:00:00Z', status: 'publishing' }], []).every((v) => !v.live));
}

// ═══ 443: a step's name ═══
{
  const BLOCK_DEFS = [{ type: 'richtext', name: 'Text' }, { type: 'cta', name: 'Call to action' }, { type: 'stack', name: 'Blocks' }];
  const undoBlockName = arrow('undoBlockName', { BLOCK_DEFS, blockHeading: arrow('blockHeading') });   // builder item 854: a section's heading, as Layers and the publish check read it
  const dcDiffWord = fn('dcDiffWord', { undoBlockName });
  const L = (...b) => JSON.stringify(b);
  const story = { type: 'richtext', title: 'Our story', body: 'Hello' }, cta = { type: 'cta', text: 'Book' }, stack = { type: 'stack', items: [{ kind: 'heading', text: 'Fresh bread' }] };
  ok('443: a section added', dcDiffWord(L(story), L(story, cta)) === 'adding the call to action section', dcDiffWord(L(story), L(story, cta)));
  ok('443: a section deleted', dcDiffWord(L(story, cta), L(cta)) === 'deleting “Our story”');
  ok('443: a section moved down', dcDiffWord(L(story, cta, stack), L(cta, stack, story)) === 'moving “Our story”', dcDiffWord(L(story, cta, stack), L(cta, stack, story)));
  ok('443: a section moved up', dcDiffWord(L(story, cta, stack), L(stack, story, cta)) === 'moving “Fresh bread”', dcDiffWord(L(story, cta, stack), L(stack, story, cta)));
  ok('443: its words', dcDiffWord(L(story), L({ ...story, body: 'Hi' })) === 'the change to “Our story”');
  ok('443: Centre', dcDiffWord(L(story), L({ ...story, style: { align: 'center' } })) === 'the line-up of “Our story”');
  ok('443: a colour', dcDiffWord(L(story), L({ ...story, style: { text_color: '#123456' } })) === 'the colour of the words in “Our story”');
  ok('443: the size', dcDiffWord(L(story), L({ ...story, style: { size: 'l' } })) === 'the size of the words in “Our story”');
  ok('443: a Blocks section is named by its heading', undoBlockName(stack) === '“Fresh bread”' && undoBlockName({ type: 'stack', items: [] }) === 'the blocks section');
  ok('443: nothing changed, nothing to say', dcDiffWord(L(story), L(story)) === '');

  const S = { offerings: [{ id: 'o1', name: 'Drain cleaning' }], faqs: [], testimonials: [], posts: [] };
  const undoRecWord = fn('undoRecWord', { UNDO_FIELD_WORDS: value('UNDO_FIELD_WORDS'), UNDO_ROW: value('UNDO_ROW'), S });
  ok('443: a detail', undoRecWord({ kind: 'put', route: '/identity', after: { tagline: 'x' } }) === 'your tagline');
  ok('443: the hours', undoRecWord({ kind: 'put', route: '/location', after: { hours: [] } }) === 'your opening hours');
  ok('443: a service changed, by its name', undoRecWord({ kind: 'patch', col: 'offerings', id: 'o1', after: { price_text: '$9' } }) === 'the change to “Drain cleaning”');
  ok('443: a question added', undoRecWord({ kind: 'create', col: 'faqs', row: { question: 'Do you deliver?' } }) === 'adding “Do you deliver?”');
  ok('443: several details at once', undoRecWord({ kind: 'put', route: '/identity', after: { tagline: 'x', phone: '1' } }) === 'your business details');
  const undoSays = arrow('undoSays');
  ok('443: the message says what it took back', undoSays('Undone', { word: 'the list in “Our story”' }) === 'Undone: the list in “Our story”.' && undoSays('Redone', {}) === 'Redone');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
