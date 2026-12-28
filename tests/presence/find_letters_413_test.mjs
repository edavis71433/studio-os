// ── The studio's own searches find José when somebody types "jose" (sales item 413) ──────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/find_letters_413_test.mjs
// Every list compared letter for letter, so a caller called Jose looked like a stranger and got a second record.
// Each list's own filter is lifted out of its page and asked for the same three made-up people; then the menu's
// search, the Contacts box past its first hundred, the deals, the held email's "Whose is it?" and Files are asked
// of the real routes on the stand-in database. tests/e2e/find-letters-413.spec.ts types into the pages.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { liftFrom } from './page_fns.mjs';
import * as L from '../../supabase/functions/_shared/letters.ts';

const U = '33333333-3333-4333-8333-333333333333', S = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': S } });
globalThis.window = globalThis;
await import('../../letters.js');
const ddsFinds = globalThis.ddsFinds, ddsBare = globalThis.ddsBare;

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, String(note).slice(0, 700)); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);

// ═══ 1. every list on the screen ═══
const WHO = ['José Núñez', 'Jose Vega', 'Marcus Bell', 'Nguyễn Thị Hạnh', 'Արամ Պետրոսյան'];
const ASKED = [
  ['jose', ['José Núñez', 'Jose Vega']], ['josé', ['José Núñez', 'Jose Vega']], ['JOSÉ', ['José Núñez', 'Jose Vega']], ['jose\u0301', ['José Núñez', 'Jose Vega']],
  ['nunez', ['José Núñez']], ['núñez', ['José Núñez']], ['bell', ['Marcus Bell']], ['nguyen thi', ['Nguyễn Thị Hạnh']], ['nguyễn', ['Nguyễn Thị Hạnh']],
  ['արամ', ['Արամ Պետրոսյան']], ['ԱՐԱՄ', ['Արամ Պետրոսյան']], ['zebra', []], ['', WHO],
];
const esc = (s) => String(s == null ? '' : s), yes = () => true, none = () => '', K = { ddsFinds, ddsBare };
const Q = "let Q='';function setQ(v){Q=v;}";
const shown = (html) => WHO.filter((n) => String(html).includes(n));
const by = (f, rows, name) => { f.setQ(''); return (q) => { f.setQ(q); return rows(f).map(name); }; };
const box = () => ({ innerHTML: '', querySelectorAll: () => [], addEventListener() {}, focus() {}, onclick: null, value: '' });
const LISTS = {
  'Contacts': () => { const f = liftFrom('contacts.html', ['qDigits', 'findsQ'], { scope: K }); return (q) => WHO.filter((name) => f.findsQ({ name, tags: [] }, q.trim().toLowerCase())); },
  'Customers': () => by(liftFrom('customers.html', ['sortedRows'], { extra: Q, scope: { ...K, CUSTOMERS: WHO.map((n) => ({ name: 'A shop', person_name: n })), viewMatch: yes, COLS: [['name', 'Name', () => 0]], SORT: { key: 'name', dir: 1 } } }), (f) => f.sortedRows(), (c) => c.person_name),
  'Customers, People': () => { const f = liftFrom('customers.html', ['peopleHtml'], { extra: Q, scope: { ...K, PEOPLE: WHO.map((name, i) => ({ id: 'p' + i, name })), PEOPLE_FAILED: false, PFILTER: 'all', PLOADED: 'all', PSRCH_ERR: '', PTOTAL: 5, PMORE: false, PMORE_ERR: false, pSrchNow: () => null, pWhole: yes, pHaveAll: yes, pMoreHtml: none, custOf: () => null, esc, ini2: none, IC: {} } }); return (q) => { f.setQ(q); return shown(f.peopleHtml()); }; },
  'Documents': () => by(liftFrom('documents.html', ['matches'], { extra: Q, scope: { ...K, nameOf: (d) => d.title, KIND: { proposal: 'Proposal' } } }), (f) => WHO.map((person) => ({ title: 'Website', person, kind: 'proposal' })).filter(f.matches), (d) => d.person),
  'Invoices': () => by(liftFrom('invoices.html', ['filtered'], { extra: Q, scope: { ...K, DATA: { items: WHO.map((person) => ({ person, title: 'Deposit' })) }, isPart: () => false, kindOf: () => 'unpaid', isDraft: () => false, SHOW: 'all', MONTH: '', AGE: '' } }), (f) => f.filtered('2026-12-22'), (i) => i.person),
  'Invoices, Repeating': () => { const f = liftFrom('invoices.html', ['EVERY', 'repeatingHtml'], { extra: Q, scope: { ...K, DATA: { repeating: WHO.map((person) => ({ person, title: 'Care plan', kind: 'retainer', status: 'active' })) }, esc, money: none, niceDay: none, plural: none, sameName: () => false } }); return (q) => { f.setQ(q); return shown(f.repeatingHtml()); }; },
  'Projects': () => by(liftFrom('projects.html', ['visRows'], { extra: Q, scope: { ...K, sortedRows: () => WHO.map((who) => ({ name: 'New website', who })), inView: yes, VIEW: 'all', customerName: (p) => p.who } }), (f) => f.visRows(), (p) => p.who),
  'Sites': () => by(liftFrom('sites.html', ['matches'], { extra: Q, scope: { ...K, inFolder: yes, TAG: '', FILTERS: { all: { test: yes } }, FILTER: 'all', hostOf: esc } }), (f) => WHO.map((name) => ({ name })).filter(f.matches), (s) => s.name),
  'To-dos, who it is for': () => { const f = liftFrom('todos.html', ['forOptions'], { scope: { ...K, DRAFT: { for: '' }, PICK: { people: WHO.map((name, i) => ({ id: i, name })), customers: [], deals: [] }, esc } }); return (q) => shown(f.forOptions(q)); },
  'Inbox': () => by(liftFrom('inbox.html', ['rowMatch'], { extra: Q, scope: { ...K, rowChip: none } }), (f) => WHO.map((name) => ({ name })).filter(f.rowMatch), (r) => r.name),
  'Clients (the agency page)': () => by(liftFrom('agency.html', ['sortedRows'], { extra: Q, scope: { ...K, VIEWNAME: 'all', ARCHIVED: null, CLIENTS: WHO.map((name) => ({ name })), viewMatch: yes, COLS: [['name', 'Name', () => 0]], SORT: { key: 'name', dir: 1 } } }), (f) => f.sortedRows(), (c) => c.name),
  'Files, the Trash': () => {
    const root = box(), S0 = { trashQ: '', trash: WHO.map((name) => ({ name })), trashState: 'ok', trashDays: 30 };
    const f = liftFrom('files.html', ['renderTrash'], { scope: { ...K, S: S0, bytes: none, svg: none, IC: {}, esc, trashRowHtml: (x) => `<i>${x.name}</i>`, document: { activeElement: null, querySelector: () => null, querySelectorAll: () => [] }, $: (id) => id === 'root' ? root : null, filesHead: none, updatedLabel: none, storageHtml: none, filtersHtml: none, trashHowHtml: none, wireRail: none } });
    return (q) => { S0.trashQ = q; f.renderTrash(); return shown(root.innerHTML); };
  },
  'Domains': () => by(liftFrom('domains.html', ['matches'], { extra: Q, scope: K }), (f) => WHO.map((name) => ({ name })).filter(f.matches), (d) => d.name),
  'Send an update, templates': () => {
    const list = box(), find = { ...box(), addEventListener(_t, fn) { this.type = fn; } }, d = { open: true, querySelector: (s) => s === '#tplList' ? list : s === '#tplFind' ? find : box() };
    const f = liftFrom('broadcasts.html', ['openTemplates'], { scope: { ...K, tplDialog: () => d, $: () => null, TPL: { list: WHO.map((name, i) => ({ id: i, name })) }, IC: {}, esc, BIZ: '', useTemplate: none, renameTemplate: none, removeTemplate: none } });
    f.openTemplates(); return (q) => { find.value = q; find.type(); return shown(list.innerHTML); };
  },
  'Pipeline': () => { const DEALS = WHO.map((n, i) => ({ id: i, title: 'New website', contact_id: 'c' + i, n })); return by(liftFrom('pipeline.html', ['visibleDeals'], { extra: Q, scope: { ...K, VIEW: 'board', anyFilter: () => false, FFILT: {}, fMatch: yes, srchNow: () => null, DEALS, MINE: false, teamOn: () => false, isMineDeal: yes, CONTACT_TEXT: Object.fromEntries(WHO.map((n, i) => ['c' + i, n.toLowerCase()])), CONTACT_LOADING: null, ensureContactNames: () => Promise.resolve(), renderCurrent: none } }), (f) => f.visibleDeals(), (x) => x.n); },
  'Pipeline, a deal by its name': () => { const DEALS = WHO.map((n, i) => ({ id: i, title: n + ', website' })); return by(liftFrom('pipeline.html', ['visibleDeals'], { extra: Q, scope: { ...K, VIEW: 'board', anyFilter: () => false, FFILT: {}, fMatch: yes, srchNow: () => null, DEALS, MINE: false, teamOn: () => false, isMineDeal: yes, CONTACT_TEXT: {}, CONTACT_LOADING: null, ensureContactNames: () => Promise.resolve(), renderCurrent: none } }), (f) => f.visibleDeals(), (x) => x.title.replace(', website', '')); },
  'Pipeline, the count on each chip': () => {
    let counted = null; const DEALS = WHO.map((n, i) => ({ id: i, title: n }));
    const f = liftFrom('pipeline.html', ['paintFchips'], { extra: Q, scope: { ...K, $: () => ({}), KIT: () => ({ filterChips: (_h, o) => { counted = o.counts.owes; } }), document: {}, VIEW: 'table', inClient: () => false, DEALS, CONTACT_TEXT: {}, fMatch: yes, FFILT: {}, FOUND_VIA: [], setFilters: none } });
    return (q) => { f.setQ(q); f.paintFchips(); return ASKED.find(([a]) => a === q)[1].slice(0, counted).concat(counted > ASKED.find(([a]) => a === q)[1].length ? ['too many'] : []); };
  },
  '+ Create, who it is for': () => { const f = liftFrom('create.js', ['crMatch'], { scope: { window: globalThis } }); return (q) => WHO.filter((name) => f.crMatch({ name }, q)); },
  'the menu, your businesses': () => { const b = box(), f = liftFrom('shell.js', ['paintBizRows', 'finds'], { scope: { window: globalThis, CTX: { businesses: WHO.map((name) => ({ name })) }, esc, bizInitials: none, bizRoleLine: none, openBusiness: none } }); return (q) => { f.paintBizRows({ querySelector: () => b }, q); return shown(b.innerHTML); }; },
  'the menu, Find a site': () => { const b = box(), f = liftFrom('shell.js', ['paintSiteRows', 'finds'], { scope: { window: globalThis, SWITCH_ROWS: WHO.map((name) => ({ name })), scopeId: none, esc } }); return (q) => { f.paintSiteRows({ querySelector: () => b }, q); return shown(b.innerHTML); }; },
  'the menu, Find a client': () => { const b = box(), f = liftFrom('shell.js', ['paintWhichRows', 'finds'], { scope: { window: globalThis, SWITCH_ROWS: WHO.map((name) => ({ name })), atClient: none, esc } }); return (q) => { f.paintWhichRows({ querySelector: () => b }, '/x', q); return shown(b.innerHTML); }; },
  'the editor, Find a page': () => {
    const rows = WHO.map((n) => ({ hidden: false, n, querySelector: () => ({ textContent: n }) })), find = { value: '' }, host = { querySelectorAll: () => rows, querySelector: () => null };
    const f = liftFrom('presence-core.js', ['pcFilter'], { scope: { window: globalThis, $: (id) => id === 'pcFind' ? find : id === 'pcMenu' ? host : null } });
    return (q) => { find.value = q; f.pcFilter(); return rows.filter((r) => !r.hidden).map((r) => r.n); };
  },
};
for (const [name, make] of Object.entries(LISTS)) {
  let off;
  try { const find = make(); off = ASKED.map(([q, want]) => [q, find(q), want]).filter(([, got, want]) => JSON.stringify(got) !== JSON.stringify(want)); } catch (e) { off = [['', String(e && e.stack || e).slice(0, 300), '']]; }
  ok(`${name}: ${ASKED.length} searches, with accents and without`, !off.length, off.slice(0, 4).map(([q, got, want]) => `“${q}” gave ${JSON.stringify(got)}, not ${JSON.stringify(want)}`).join(' · '));
}
{ // the words found are bold in the menu's results: José for "jose", and nothing else moves
  const { palMark } = liftFrom('shell.js', ['palMark'], { scope: { window: globalThis, esc } });
  eq('the menu marks the letters it found', [palMark('José Núñez', 'jose'), palMark('José Núñez', 'nunez'), palMark('Jose Vega', 'jose'), palMark('Marcus Bell', 'zebra'), palMark('(555) 010-4410', '5550104410')],
    ['<b>José</b> Núñez', 'José <b>Núñez</b>', '<b>Jose</b> Vega', 'Marcus Bell', '(<b>555) 010-4410</b>']);
}
{ // To-dos' "For who?" box names a person by what is typed in it: José for "jose nunez", never the wrong one of two
  const who = (names) => liftFrom('todos.html', ['whoList', 'whoValue'], { scope: { ...K, PICK: { people: names.map((name, i) => ({ id: i, name })), customers: [], deals: [] } } }).whoValue;
  eq('To-dos, For who?', ['jose nunez', 'JOSÉ NÚÑEZ', 'marcus bell', 'jose', ''].map(who(WHO)), ['contact:0', 'contact:0', 'contact:2', null, '']);
  eq('…and of two alike, the one spelled as typed, or neither', ['jose nunez', 'josé núñez', 'josé nunez'].map(who(['José Núñez', 'Jose Nunez'])), ['contact:1', 'contact:0', null]);
}
{ // letters.js is its own file, so the pages that never search don't carry it: each page that asks it names it, and no other does
  const ROOT = new URL('../../', import.meta.url), read = (f) => Deno.readTextFileSync(new URL(f, ROOT)), ASKS = /\bdds(?:Finds|Bare|Plain|Address)\b/;
  const pages = [...Deno.readDirSync(ROOT)].map((e) => e.name).filter((f) => f.endsWith('.html')).sort();
  const own = (f) => [f, ...[...read(f).matchAll(/<script[^>]* src="\/([a-z-]+\.js)/g)].map((m) => m[1]).filter((j) => !['shell.js', 'letters.js'].includes(j))];   // the shell fetches it for itself
  const asks = pages.filter((f) => own(f).some((x) => ASKS.test(read(x)))), names = pages.filter((f) => read(f).includes('<script src="/letters.js"></script>'));
  ok(`the ${asks.length} pages that ask letters.js name it, and no other page carries it`, asks.length === 14 && asks.join() === names.join(), `ask: ${asks.join(' ')}\n  name: ${names.join(' ')}`);
}
{ // the menu's own searches, where the page didn't bring letters.js: the letters as typed at first, then what was typed is looked for again
  const make = (active) => {
    const tags = [], win = {}, doc = { activeElement: active, createElement: () => ({ remove() {} }), head: { appendChild: (t) => tags.push(t) } };
    return { tags, win, ...liftFrom('shell.js', ['letters', 'finds', 'addScript'], { scope: { window: win, document: doc, Event: class { constructor(type) { this.type = type; } } } }) };
  };
  const again = [], find = { type: 'search', value: 'jose', dispatchEvent: (e) => again.push(e.type) }, m = make(find);
  m.letters();
  eq('…before it is in, José is found by “josé” and Jose by “jose”', [m.finds('José Núñez', 'josé'), m.finds('José Núñez', 'jose'), m.finds('Jose Vega', 'jose')], [true, false, true]);
  m.win.ddsFinds = ddsFinds; m.tags[0].onload(); await 0; await 0; await 0;
  eq('…and once it is, “jose” finds both, and the box that had it typed looks again', [m.tags.map((t) => t.src), m.finds('José Núñez', 'jose'), again], [['/letters.js'], true, ['input']]);
  m.letters(); ok('…it is fetched once', m.tags.length === 1);
  for (const [what, box2] of [['a box with nothing typed', { type: 'search', value: '' }], ['a message being written', { type: 'textarea', value: 'jose' }], ['no box at all', null]]) {
    const said = [], n = make(box2 && { ...box2, dispatchEvent: () => said.push(1) }); n.letters(); n.win.ddsFinds = ddsFinds; n.tags[0].onload(); await 0; await 0; await 0; ok(`…${what} is left alone`, !said.length); }
  const off = make(find); off.letters(); off.tags[0].onerror(); await 0; await 0; await 0; off.letters();
  ok('…a load that failed is tried again the next time a search opens', off.tags.length === 2 && off.finds('Jose Vega', 'jose'));
}
if (ddsFinds) { // a long list still answers at once: 5,000 people on every letter typed, one in ten with an accent, then all of them
  const time = (rows, q) => { const t0 = performance.now(), n = rows.filter((x) => ddsFinds(x, q)).length; return [n, performance.now() - t0]; };
  const rows = (each) => Array.from({ length: 5000 }, (_, i) => `${i % each ? 'Marcus Bell' : 'José Núñez'} ${i} person${i}@example.com Harbor Lane ${i}`), [some, a] = time(rows(10), 'jose nunez'), [all, b] = time(rows(1), 'jose nunez');
  ok('5,000 rows are all looked through', some === 500 && all === 5000 && a < 1500 && b < 1500, `${some} and ${all}`); console.log(`        5,000 rows, one in ten with an accent: ${a.toFixed(1)} ms; every one: ${b.toFixed(1)} ms`);
}

// ═══ 2. the two spreadsheets that lacked Excel's mark ═══
for (const [file, names, scope] of [
  ['domains.html', ['downloadCsv', 'endDay'], { ordered: () => [{ domain: 'penadental.example', name: 'José Núñez' }] }],
  ['invoices.html', ['csvCell', 'downloadCsv'], { DATA: { today: '2026-12-22' }, ymd: none, filtered: () => [{ number_label: '#0001', person: 'José Núñez', title: 'Deposit' }], statusChip: none, partsOf: () => [], kindOf: () => 'unpaid', wholeOf: () => 12000, localDay: none, METHOD: {} }],
]) {
  let blob = null, why = '';
  try {
    const f = liftFrom(file, names, { scope: { ...scope, document: { createElement: () => ({ click() {}, remove() {}, textContent: 'Unpaid' }), body: { appendChild() {} } }, URL: { createObjectURL: (b) => { blob = b; return 'blob:x'; }, revokeObjectURL() {} }, setTimeout: () => 0 } });
    f.downloadCsv();
  } catch (e) { why = String(e); }
  const b = blob ? new Uint8Array(await blob.arrayBuffer()) : [];
  ok(`${file}: the spreadsheet starts with the mark Excel needs, once, and José is whole in it`, b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf && b[3] !== 0xef && new TextDecoder().decode(b).includes('José Núñez'), why || [...b.slice(0, 6)].join(' '));
}

// ═══ 3. the pattern the database is asked with ═══
const P = L.letterPattern;
ok('there is one pattern for a name with or without its accents', typeof P === 'function');
if (typeof P === 'function') {
  const finds = (name, typed) => new RegExp(P(typed).slice(1, -1), 'i').test(name);
  eq('it finds the accents, and only the letters asked for', [['José Núñez', 'jose nunez'], ['Jose\u0301 Nu\u0301n\u0303ez', 'jose nunez'], ['jose nunez', 'JOSÉ NÚÑEZ'], ['Nguyễn Thị Hạnh', 'nguyen thi hanh'], ['Łukasz Wójcik', 'lukasz w'], ['Günther Strauß', 'strauss'], ['Bjørn Æsir', 'aesir'], ['Conan O’Brien', "o'brien"], ['Jason Nunley', 'jose'], ['Joe', 'jose']].map(([n, t]) => finds(n, t)),
    [true, true, true, true, true, true, true, true, false, false]);
  const SIGNS = [['Joan Bell', 'jo@'], ['Joël Martin', 'jo@'], ['Jo\u0308n', 'jo@'], ['Jo Smith', 'jo@'], ['María García', 'maria@'], ['Jo-Ann', 'jo@'], ['Thị Hạnh', 'th.'], ['J R Bell', 'j.r'], ['Smith & Co', 'smith, co'], ['Joan', 'jo]'], ['Joan', 'jo^'],
    ['Jo@Home', 'jo@'], ['José@Home', 'jose@'], ['J.R. Bell', 'j.r'], ['Ana-María', 'ana-maria'], ['Smith & Co', 'smith & co'], ['Conan O’Brien', 'o`brien'], ["Conan O'Brien", 'o’brien'], ['24/7 Plumbing', '24/7 plumb'], ['Who? [Ex]', 'who? [ex']];
  eq('a sign typed is that sign, never a letter, a space or another one; an apostrophe is any kind of it', SIGNS.map(([n, t]) => finds(n, t)), SIGNS.map((_, i) => i > 10));
  const cutHere = 'Zoe Bloom Flower \u{1f338}';   // the 18 letters asked for end in the middle of its emoji
  ok('a name whose emoji stands where the letters asked for end can still be asked', P(cutHere).isWellFormed() && finds(cutHere, cutHere), JSON.stringify(P(cutHere).slice(-12)));
  const missed = []; let letters = 0;
  for (let i = 0xc0; i < 0x1f00; i++) { if (i === 0x250) i = 0x1e00; const c = String.fromCharCode(i), b = L.bareLetters(c); if (/^[a-z]{1,2}$/.test(b)) { letters++; if (!finds(c, b) || !finds(c.normalize('NFD'), b)) missed.push(c + '=' + b); } }
  ok('every accented letter there is a plain one for is found by it, however it was composed', letters > 500 && !missed.length, `${letters} letters, missed ${missed.join(' ')}`);
  const names = [...WHO, 'Lena Ortiz', 'Café Luna', 'Strauß & Söhne', 'O’Brien’s', 'Þóra Æsisdóttir', 'Đặng Lê Nguyên Vũ', 'Ünal Şahin', 'Ana-María', 'J.R. Peña @ Home', 'Jr Pena', 'A+ Café & Co.', 'Café: 24/7!', 'Peña*Luna', 'Peña_Luna (old)', 'Peña/Luna #2', 'Peña Luna'];
  const asked = names.flatMap((n) => [n, L.bareLetters(n), n.slice(0, 4), L.bareLetters(n.slice(2, 7)), n.toUpperCase()]).filter((t) => P(t) && L.bareLetters(t).length <= 18);
  const off = asked.flatMap((t) => names.filter((n) => L.bareLetters(n).includes(L.bareLetters(t)) !== finds(n, t)).map((n) => `${t} / ${n}`));
  ok(`${asked.length} pieces of names: the database would find just what the pages find`, asked.length > 40 && !off.length, off.slice(0, 6).join(' | '));
  eq('another alphabet, a number or a sign alone needs no pattern: the letters as typed are all there is', ['Արամ', '김치', '555 0100', '', '!!', null].map((t) => P(t)), ['', '', '', '', '', '']);
  const all = ['jose (x), "y" \\ z*', 'a.b,c)', 'o"r'].map(P);
  ok('nothing typed can break out of the quotes it stands in', all.every((p) => /^"[^"\\]*"$/.test(p)), all.join('  '));
  const long = Math.max(...['ae'.repeat(20), 'o'.repeat(60), 'u'.repeat(60), 'ss'.repeat(30), 'hovhannes ter-petrosyan and sons'].map((t) => encodeURIComponent(P(t)).length));
  ok('a long name keeps the address short enough to send', long < 4200, `${long} bytes`); console.log(`        the longest is ${long} bytes`);
}

// ═══ 4. the server's own searches, on the stand-in database ═══
const C = await import('../../supabase/functions/presence/routes/crm.ts'), SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const HELD = await import('../../supabase/functions/presence/routes/inbound_held.ts'), { searchAssets } = await import('../../supabase/functions/presence/lib/dam.ts');
const AG = '44444444-4444-4444-8444-444444444444', id = (p, n) => `${p.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`, at = (d) => `2026-12-${String(d).padStart(2, '0')}T10:00:00Z`;
const site = { id: S, client_id: CLIENT, status: 'live', edition: 'presence', custom_domain: 'studio.example' }, owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const person = (n, name, over = {}) => ({ id: id('d', n), site_id: S, name, email: `p${n}@example.com`, phone: '', phone2: '', company: '', notes: '', job_title: '', address: {}, tags: [], deleted_at: null, client_id: null, created_at: at(1), updated_at: at(1), ...over });
const world = (more = []) => ({
  presence_agency_members: [{ id: id('5', 1), agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: U }],
  presence_agencies: [{ id: AG, name: 'Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
  presence_agency_clients: [1, 2].map((n) => ({ site_id: id('6', n), agency_id: AG, status: 'active' })),
  presence_sites: [site, { id: id('6', 1), client_id: id('7', 1), custom_domain: 'dental.example', status: 'live', edition: 'presence' }, { id: id('6', 2), client_id: id('7', 2), custom_domain: 'movers.example', status: 'live', edition: 'presence' }],
  presence_identity: [{ site_id: id('6', 1), business_name: 'Peña Dental' }, { site_id: id('6', 2), business_name: 'Pena Movers' }, { site_id: S, business_name: 'Bright Studio' }],
  clients: [{ id: id('7', 1), name: 'Peña Dental', email: 'office@dental.example' }, { id: id('7', 2), name: 'Pena Movers', email: 'hi@movers.example' }],
  presence_service_links: [1, 2].map((n) => ({ agency_site_id: S, customer_client_id: id('7', n), customer_site_id: id('6', n), status: 'active' })),
  presence_contacts: [
    person(1, 'José Núñez', { updated_at: at(20) }), person(2, 'Jose Vega'), person(3, 'Marcus Bell', { updated_at: at(9) }), person(4, 'Nguyễn Thị Hạnh'), person(5, 'Lena Ortiz', { company: 'Café Luna' }), person(6, 'Արամ Պետրոսյան'),
    person(7, 'José Removed', { deleted_at: at(3) }), person(8, 'José Elsewhere', { site_id: id('6', 1) }), ...more,
  ],
  presence_deals: [
    { id: id('e', 1), site_id: S, title: 'Logo refresh', stage: 'won', contact_id: id('d', 1), notes: '', converted_client_id: null, deleted_at: null, created_at: at(2), updated_at: at(5) },
    { id: id('e', 2), site_id: S, title: 'Café Luna, new website', stage: 'proposal', contact_id: id('d', 5), notes: '', converted_client_id: null, deleted_at: null, created_at: at(2), updated_at: at(6) },
    { id: id('e', 3), site_id: S, title: 'Bell, menus', stage: 'lead', contact_id: id('d', 3), notes: '', converted_client_id: null, deleted_at: null, created_at: at(2), updated_at: at(7) },
  ],
  presence_invoices: [{ id: id('f', 1), site_id: S, title: 'Week of Dec 7 to 11', amount_cents: 120000, status: 'open', deal_id: id('e', 1), payment_for: null, customer_client_id: null, number: 7, stripe_url: 'x', first_sent_at: at(8), deleted_at: null, created_at: at(8) }],
  presence_sales_templates: [],
});
const req = (path) => new Request('https://fn.test/functions/v1/presence' + path), body = async (r) => (await r.json().catch(() => null)) || {};
const menu = async (q) => ((await body(await C.handleCrmSearch(req('/crm/search?q=' + encodeURIComponent(q)), 'jwt-owner', site, { ...owner }, {}))).data || {});
const people = async (q) => ((await menu(q)).results || []).filter((r) => r.group === 'people').map((r) => r.label);
db.reset(world());
for (const [q, want, why] of [
  ['jose', ['Jose Vega', 'José Núñez'], 'both, the letters as typed first though José is the newer record'], ['josé', ['José Núñez', 'Jose Vega'], 'both, the other way round'],
  ['jose nunez', ['José Núñez'], 'the one a caller spells out'], ['nunez', ['José Núñez'], ''], ['nguyen thi hanh', ['Nguyễn Thị Hạnh'], ''], ['cafe luna', ['Lena Ortiz'], 'by the business she works for'],
  ['bell', ['Marcus Bell'], ''], ['արամ', ['Արամ Պետրոսյան'], ''], ['pena', ['Pena Movers', 'Peña Dental'], 'customers too'], ['peña', ['Peña Dental', 'Pena Movers'], ''], ['jose zebra', [], ''],
]) eq(`the menu’s search, “${q}”${why ? ': ' + why : ''}`, await people(q), want);
{ const rs = (await menu('pena')).results || [];
  eq('…the websites too', rs.filter((r) => r.group === 'websites').map((r) => r.label), ['Pena Movers', 'Peña Dental']);
  ok('…with the actions of both customers', rs.filter((r) => r.group === 'actions').some((r) => /Peña Dental/.test(r.label)));
  const inv = ((await menu('nunez')).results || []).find((r) => r.kind === 'invoice');
  ok('…and the invoice waiting for José', !!inv && /José Núñez/.test(inv.sub), JSON.stringify(inv)); }
{ db.reset(world(Array.from({ length: 5000 }, (_, i) => person(100 + i, `${i % 40 ? 'Marcus' : 'Renée'} Person ${i}`, { updated_at: at(10) }))));
  const d = await menu('renee'), read = db.reads('presence_contacts'), near = read.filter((c) => /imatch/.test(c.url));
  ok('5,000 people cost one more question, and ten names at most come back', near.length === 1 && read.length === 3 && /[&?]limit=10(&|$)/.test(near[0].url) && d.partial === false && d.results.some((r) => /Renée/.test(r.label)), `${read.length} reads, ${near.length} without accents`);
  db.log.length = 0; await menu('արամ'); ok('…and none for a name in another alphabet', db.reads('presence_contacts').length === 2, db.reads('presence_contacts').length); }
db.reset(world());
{ const contacts = async (q) => { const b = await body(await SALES.handleSalesContacts(req('/sales/contacts?total=1&sort=name&q=' + encodeURIComponent(q)), site, { ...owner }, {})); return [(b.data || []).map((c) => c.name).sort(), b.total]; };
  eq('the Contacts box past its first hundred: “jose”, and how many in all', await contacts('jose'), [['Jose Vega', 'José Núñez'], 2]);
  eq('…“cafe luna”, by the business', await contacts('cafe luna'), [['Lena Ortiz'], 1]);
  eq('…“josé”', await contacts('josé'), [['Jose Vega', 'José Núñez'], 2]);
  eq('…plain words as before', await contacts('bell'), [['Marcus Bell'], 1]);
  const deals = async (q, more = '') => ((await body(await SALES.handleSalesDeals(req('/sales/deals?q=' + encodeURIComponent(q) + more), site, { ...owner }, {}))).data || []).map((d) => d.title).sort();
  eq('Pipeline’s box: a deal by its person', await deals('jose nunez', '&people=1'), ['Logo refresh']);
  eq('…and by its own name', [await deals('cafe luna'), await deals('cafe luna', '&people=1'), await deals('bell'), await deals('zebra')], [['Café Luna, new website'], ['Café Luna, new website'], ['Bell, menus'], []]);
  const held = async (q) => ((await body(await HELD.handleHeldPeople(req('/inbox/held/people?q=' + encodeURIComponent(q)), site, {}))).data || []).map((p) => p.name);
  eq('an email that didn’t land, whose is it: “jose” and “pena”', [(await held('jose')).sort(), (await held('pena')).sort()], [['Jose Vega', 'José Núñez'], ['Pena Movers', 'Peña Dental']]);
  db.reset(world([...Array.from({ length: 130 }, (_, i) => person(500 + i, `${['Joan', 'Jo', 'María', 'Maria'][i % 4]} Person ${i}`)), person(900, 'Zed Last', { email: 'jo@zed.example' }), person(901, 'Zoe Last', { email: 'maria@zed.example' })]));
  eq('an address typed as far as its @ finds the one person who has it, not every Joan, Jo Smith or María', [await contacts('jo@'), await contacts('maria@'), await held('jo@'), await held('maria@')], [[['Zed Last'], 1], [['Zoe Last'], 1], ['Zed Last'], ['Zoe Last']]); }
{ const files = [{ id: '1', alt_text: 'Café patio at night', tags: ['música'], storage_path: 's/IMG_1.jpg' }, { id: '2', alt_text: 'A plate', tags: [], storage_path: 's/jalapen\u0303o.jpg' }, { id: '3', alt_text: 'Logo', tags: ['musica'], storage_path: 's/logo.png' }];
  eq('Files: a photo by its words, its name or its tag', ['cafe', 'jalapeno', 'jalapeño', 'musica', 'logo', 'zebra'].map((q) => searchAssets(files, { q }).map((a) => a.id).join('')), ['1', '2', '2', '13', '3', '']); }
ok('the database took every question', !db.refused.length, JSON.stringify(db.refused.slice(0, 2)));

console.log(`\n════ FIND LETTERS 413: ${pass} passed, ${fail} failed ════`);
Deno.exit(fail ? 1 : 0);
