// ── A search finds a word with or without its accents (builder item 973) ─────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/search_letters_973_test.mjs
// On a published site "cafe", "jalapeno" and "ninos" said "No results" beside "Café hours", "Jalapeño poppers"
// and "para niños": the words were compared letter for letter. The rule stands in three places, and each is run
// here on the same pages: matchDocs (lib/search_index.ts), its twin in the published page's own script, and the
// editor's Find anything (presence-core.js). tests/e2e/visitor-words-971.spec.ts types into the real page.
import { liftFrom } from './page_fns.mjs';
import { matchDocs, searchClientScript, searchIndexJson } from '../../supabase/functions/presence/lib/search_index.ts';
import * as L from '../../supabase/functions/_shared/letters.ts';

globalThis.window = globalThis;
await import('../../shell-kit.js');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`);

const page = (t, s = '', g) => ({ t, s, u: '/' + t.length + '/', k: 'page', ...(g ? { g } : {}) });
const DOCS = [
  page('Café hours', 'Open at seven'), page('Jalapeño poppers', 'Six to a plate'), page('Nuestra cocina', 'Platos para niños y mayores'),
  page('Barbería Nino', 'Haircuts'), page('Rincón del Niño', 'Toys and books'), page('A cafe in Glendale', 'Coffee, twice as long'),
  page('Մեր խոհանոցը', 'Ինչո՞ւ մենք'), page('김치 볶음밥', '매일 아침'), page('Phở bò Hà Nội', 'Nấu mỗi sáng'), page('Ресторан Ёлка', 'Меню'),
  page('Chef O’Brien’s table', 'Straße 5'), page('Łukasz Wójcik', 'Violin lessons'), page('Fridays', 'On the patio', ['música en vivo', 'events']), page('Contact', 'Call us'),
];
// the page's own script, as it is drawn into a published page: its `match`, taken out of the function that holds it
const script = searchClientScript().slice('<script>'.length, -'</script>'.length);
const inPage = new Function('document', 'location', 'return ' + script.replace(/\nfunction el\(/, '\nreturn match;\nfunction el('))({ getElementById: () => ({}) }, { search: '' });
// the editor's own search, over the same words
const inEditor = (() => { const f = liftFrom('presence-core.js', ['findMatch'], { scope: { findDataset: () => DOCS.map((d) => ({ view: d.u, title: d.t, text: d.s + ' ' + (d.g || []).join(' ') })) } }); return (docs, q) => f.findMatch(q).map((r) => ({ t: r.title })); })();

const ASKED = [
  ['cafe', ['A cafe in Glendale', 'Café hours']], ['café', ['Café hours', 'A cafe in Glendale']], ['cafe\u0301', ['Café hours', 'A cafe in Glendale']], ['CAFÉ', ['Café hours', 'A cafe in Glendale']],
  ['jalapeno', ['Jalapeño poppers']], ['ninos', ['Nuestra cocina']], ['niños', ['Nuestra cocina']],
  ['nino', ['Barbería Nino', 'Rincón del Niño', 'Nuestra cocina']], ['niño', ['Rincón del Niño', 'Nuestra cocina', 'Barbería Nino']],
  ['cafe hours', ['Café hours']], ['hours cafe', ['Café hours']], ['cafe zebra', []],
  ['խոհանոց', ['Մեր խոհանոցը']], ['ինչու', ['Մեր խոհանոցը']], ['ինչո՞ւ', ['Մեր խոհանոցը']], ['ՄԵՐ', ['Մեր խոհանոցը']],
  ['김치', ['김치 볶음밥']], ['볶음밥', ['김치 볶음밥']], ['김밥', []],
  ['phở', ['Phở bò Hà Nội']], ['pho bo', ['Phở bò Hà Nội']], ['ha noi', ['Phở bò Hà Nội']], ['nau moi sang', ['Phở bò Hà Nội']],
  ['елка', ['Ресторан Ёлка']], ['ёлка', ['Ресторан Ёлка']],
  ["o'brien", ['Chef O’Brien’s table']], ['o’brien', ['Chef O’Brien’s table']], ['strasse', ['Chef O’Brien’s table']], ['lukasz wojcik', ['Łukasz Wójcik']],
  ['musica', ['Fridays']], ['música en vivo', ['Fridays']], ['', []], ['   ', []], ['՞', ['Մեր խոհանոցը']], ['\u0301', []],
];
const each = (n, find) => { const off = ASKED.map(([q, want]) => [q, find(DOCS, q).map((d) => d.t), want]).filter(([, got, want]) => JSON.stringify(got) !== JSON.stringify(want)); ok(n, !off.length, off.slice(0, 8).map(([q, got, want]) => `\n        “${q}” gave ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`).join('')); };
each(`${ASKED.length} searches on a site: found with and without accents, the letters as typed first`, (docs, q) => matchDocs(docs, q));
each('…the same from the published page’s own script', (docs, q) => inPage(docs, q));
each('…and from Find anything in the editor', inEditor);

{ // the twins on every pair of words of these pages, and on halves of words: never a different answer
  const words = [...new Set(DOCS.flatMap((d) => [d.t, d.s, ...(d.g || [])]).join(' ').split(/\s+/))], asked = [...words, ...words.map((w) => w.slice(0, 3)), ...words.map((w, i) => w + ' ' + words[(i + 7) % words.length])];
  const off = asked.filter((q) => JSON.stringify(matchDocs(DOCS, q)) !== JSON.stringify(inPage(DOCS, q)));
  ok(`${asked.length} more searches: the page and the server never differ`, asked.length > 90 && !off.length, off.slice(0, 5).join(' | '));
}
{ // plain English is found in the order it always was: the title first, then the snippet, then the order they came in
  const docs = [page('Hours', 'See the menu'), page('Menu', 'Lunch and dinner'), page('Winter menu', 'New plates'), page('Lunch', 'From the menu')];
  eq('plain words keep their order', matchDocs(docs, 'menu').map((d) => d.t), ['Menu', 'Winter menu', 'Hours', 'Lunch']);
  eq('…and a list is still cut where it was', matchDocs(docs, 'menu', 2).map((d) => d.t), ['Menu', 'Winter menu']);
}
{ // what a visitor reads is what was written: the words found are the page's own, and the file of them has every accent
  const kept = matchDocs(DOCS, 'cafe');
  ok('the words shown stay as they were written', kept[1] === DOCS[0] && kept[1].t === 'Café hours');
  const json = searchIndexJson({ business: { name: 'Peña Café', description: 'Tamales y café de olla' }, offerings: [], posts: [{ title: 'Los niños', slug: 'los-ninos', published_at: '2026-06-01', body_md: 'Fiesta', tags: ['música'] }], faqs: [] }, { offeringPath: '/menu/', offeringLabel: 'Menu' });
  ok('the site’s own list of words is stored as written', ['Los niños', 'música'].every((w) => json.includes(w)), json.slice(0, 400));
}
{ // the pages' copy of the rule and the server's
  const words = [...DOCS.flatMap((d) => [d.t, d.s]), 'ÀÉÎÕÜ Çá', 'Đặng Ðorđe', 'İstanbul ırmak', 'ЙОД ёлка', 'Καφές', 'كافيه', 'קפה', 'カフェ が', 'Œuvre Æsir', 'a´b `c` ʼd', 'E\u0301t\u0301', '\u055bա\u055cբ\u055e', '', null, 5];
  const off = words.filter((w) => typeof window.ddsBare !== 'function' || typeof L.bareLetters !== 'function' || window.ddsBare(w) !== L.bareLetters(w));
  ok('shell-kit.js and _shared/letters.ts compare the same letters', !off.length, off.slice(0, 5).join(' | '));
}

console.log(`\n════ SEARCH LETTERS 973: ${pass} passed, ${fail} failed ════`);
if (fail) Deno.exit(1);
