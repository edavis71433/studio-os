// ── A date without its whole year is said, and nothing is saved (sales item 433) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/typed_dates_433_test.mjs
// A new invoice with Due typed as 01/15 went out with no due date and the form said nothing: a date box answers "no date"
// until its year is whole. Now every form on the Customers, Pipeline and Invoices pages asks wholeDates(form) before it
// saves. This holds:
//   A  the question itself: which boxes it stops at, what it says, and where the keyboard goes
//   B  the date rule every page has (shell-kit.js): a year left half typed is remembered on its box, a whole one isn't
//   C  every date box of the three pages has a browser test that types half a date into its form and sees nothing saved
// What a person sees, typed with real keys on every one of these forms: tests/e2e/typed-dates-433.spec.ts.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 700) : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ROOT = new URL('../../', import.meta.url);
const read = (f) => Deno.readTextFile(new URL(f, ROOT));
const PAGES = { 'crm.html': await read('crm.html'), 'pipeline.html': await read('pipeline.html'), 'invoices.html': await read('invoices.html') };

// ═══ A. the question ═══
const askLine = (s) => (s.match(/^const wholeDates=.*$/m) || [''])[0];
const ask = askLine(PAGES['crm.html']);
ok('A: the three pages ask it in the same words', !!ask && Object.values(PAGES).every((s) => askLine(s) === ask), Object.entries(PAGES).map(([f, s]) => `${f}: ${askLine(s).slice(0, 60) || 'not there'}`).join('; '));
{
  const said = []; let focused = '';
  const asks = ask ? new Function('ddsAmount', ask + '\nreturn wholeDates;')({ beside: (box, why) => said.push([box.name, why]) }) : () => null;
  const box = (name, o = {}) => ({ name, value: '', offsetWidth: 120, validity: { badInput: false }, focus() { focused = name; }, ...o });
  const run = (...boxes) => { said.length = 0; focused = ''; const yes = asks({ querySelectorAll: (q) => (q === '[type=date]' ? boxes : []) }); return { yes, wrong: said.filter((x) => x[1]).map((x) => x[0]), words: [...new Set(said.map((x) => x[1]).filter(Boolean))], focused }; };
  const none = { yes: true, wrong: [], words: [], focused: '' }, WORDS = ['Type the whole date, with the year.'];
  ok('A: a whole date passes', same(run(box('due', { value: '2027-01-15' })), none));
  ok('A: an empty box passes: no date, on purpose', same(run(box('due')), none));
  ok('A: a form with no date box passes', same(run(), none));
  ok('A: 01/15 with no year stops it, is said beside its box, and the keyboard goes there', same(run(box('due', { validity: { badInput: true } })), { yes: false, wrong: ['due'], words: WORDS, focused: 'due' }), JSON.stringify(run(box('due', { validity: { badInput: true } }))));
  const half = box('due', { ddsHalf: '' });
  ok('A: a year of three digits, which its box took back as it was left, stops it once', same(run(half), { yes: false, wrong: ['due'], words: WORDS, focused: 'due' }), JSON.stringify(half));
  ok('A: …said, a second press goes on with what the box shows', same(run(half), none));
  ok('A: …and so with the day the box had before', same(run(box('due', { value: '2027-01-15', ddsHalf: '2027-01-15' })), { yes: false, wrong: ['due'], words: WORDS, focused: 'due' }));
  ok('A: a whole date typed since then passes', same(run(box('due', { value: '2027-02-01', ddsHalf: '2027-01-15' })), none));
  ok('A: every box is said, and the keyboard goes to the first', same(run(box('from', { validity: { badInput: true } }), box('due', { value: '2027-01-15' }), box('to', { ddsHalf: '' })), { yes: false, wrong: ['from', 'to'], words: WORDS, focused: 'from' }));
  ok('A: a box that isn’t shown is not asked', same(run(box('from', { offsetWidth: 0, validity: { badInput: true } })), none));
}

// ═══ B. the date rule ═══
{
  const kit = await read('shell-kit.js'), at = kit.indexOf('var typedIn = null'), end = kit.indexOf('\n  }\n', kit.indexOf('function watchDays(page)')) + 5;
  const on = {}, page = { addEventListener: (type, fn) => { (on[type] ||= []).push(fn); } };
  const tell = (type, e) => (on[type] || []).forEach((fn) => fn({ type, stopImmediatePropagation() {}, ...e }));
  if (at > 0 && end > at) new Function('page', kit.slice(at, end) + '\nwatchDays(page);')(page);
  ok('B: the rule could be run', at > 0 && !!on.focusout && !!on.keydown);
  const typing = (was, ...steps) => {   // each step is the day the box holds after the next key
    const box = { type: 'date', value: was, form: null, dispatchEvent() {} };
    for (const day of steps) { tell('keydown', { target: box, key: '2' }); box.value = day; if (day) tell('change', { target: box }); }
    tell('focusout', { target: box });
    return { value: box.value, half: box.ddsHalf };
  };
  ok('B: a year of three digits over an empty box: the box is emptied and remembers it', same(typing('', '0002-01-15', '0020-01-15', '0202-01-15'), { value: '', half: '' }), JSON.stringify(typing('', '0002-01-15', '0020-01-15', '0202-01-15')));
  ok('B: …and over a day it had: that day is back, and it remembers', same(typing('2027-01-15', '0002-01-15', '0202-01-15'), { value: '2027-01-15', half: '2027-01-15' }), JSON.stringify(typing('2027-01-15', '0002-01-15', '0202-01-15')));
  ok('B: two digits are this century: nothing to remember', same(typing('', '0002-01-15', '0027-01-15'), { value: '2027-01-15' }), JSON.stringify(typing('', '0002-01-15', '0027-01-15')));
  ok('B: a whole year: nothing to remember', same(typing('', '0002-01-15', '0020-01-15', '0202-01-15', '2027-01-15'), { value: '2027-01-15' }));
}

// ═══ C. every date box ═══
// Each one by its id, name or class, with the browser test that types into that very form. A new box fails here: its form
// asks wholeDates(form) before it saves, a browser test types a date without its year into it, and then it is listed.
const BOXES = {
  'crm.html': {
    'bf-due': 'the record: a new invoice’s Due', 'co-on': 'the record: the day of a cost', 'ec-*': 'the record: a date field of the studio’s own', 'ef-due': 'the record: the year taken out of a sent invoice’s Due',
    endDate: 'a new last day typed with a short year is said beside its box, and nothing is saved', 'gb-on': 'the record: the day money was given back', logDate: 'the record: the day of a call', logFollow: 'the record: the day to follow up',
    'pf-on': 'the record: the day a payment came', 'st-from': 'the record: a statement’s first day', 'st-to': 'the record: a statement’s last day', taskDue: 'the record: a to-do’s Due',
  },
  'pipeline.html': {
    ced: 'Pipeline: an Expected close changed in the table', 'con-term-*': 'Pipeline: an agreement’s Renewal date', 'dt-due': 'Pipeline: a to-do’s Due', 'ed-close': 'Pipeline: a deal’s Expected close', 'ed-nextat': 'Pipeline: the day of its next step',
    'f-close': 'Pipeline: a new deal’s Expected close', 'mf-due': 'Pipeline: a sent invoice’s Due', on: 'Pipeline: the day a payment came', 'pl-baldue': 'Pipeline: a payment plan’s first payment', 'pl-firstdue': 'Pipeline: a payment plan’s first payment',
    'pp-date': 'Pipeline: a proposal’s dated part', qlDate: 'Pipeline: the day to follow up', qlFollow: 'Pipeline: the day to follow up', 'rec-on-*': 'Pipeline: the next day of a recurring invoice', 'ret-new-day': 'Pipeline: the day a retainer’s new amount starts',
  },
  'invoices.html': {
    backOn: 'Invoices: the day money was given back', editDue: 'Invoices: a sent invoice’s Due', expFrom: 'Invoices: the bookkeeper’s own days', expTo: 'Invoices: the bookkeeper’s own days', payOn: 'Invoices: the day a payment came',
  },
};
const typedInto = (await Promise.all(['typed-dates-433', 'customer-ending-262'].map((f) => read(`tests/e2e/${f}.spec.ts`)))).join('\n');
const boxesOf = (s) => {
  const out = [];
  for (const m of s.matchAll(/(?<!\[)\btype(?:=(["']?)date\b\1|:'date'|==='date'\?'date')/g)) {   // [type=date] in a style or a query is no box
    if (!m[0].startsWith('type=') || m[0].startsWith('type===')) { out.push(m[0].startsWith('type:') ? 'mf-' + (/name:'([\w-]+)'[^{]*$/.exec(s.slice(m.index - 200, m.index)) || [])[1] : 'ec-*'); continue; }
    const from = s.lastIndexOf('<input', m.index), tag = s.slice(from, s.indexOf('>', m.index)), named = /\bid="([^"$]+)(\$\{)?/.exec(tag) || /\bname="([^"$]+)/.exec(tag) || /\bclass="([^"$ ]+)/.exec(tag);
    out.push(named ? named[1] + (named[2] ? '*' : '') : 'ced');
  }
  return [...new Set(out)].sort();
};
for (const [f, listed] of Object.entries(BOXES)) {
  const there = boxesOf(PAGES[f]), names = Object.keys(listed), added = there.filter((x) => !names.includes(x)), gone = names.filter((x) => !there.includes(x)), untyped = names.filter((x) => !typedInto.includes(`'${listed[x]}'`));
  ok(`C: ${f}: a browser test types into each of its ${names.length} date boxes`, !added.length && !gone.length && !untyped.length, [added.length && `new here: ${added.join(', ')}`, gone.length && `not on the page any more: ${gone.join(', ')}`, untyped.length && `no browser test by that name: ${untyped.join(', ')}`].filter(Boolean).join('; '));
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
