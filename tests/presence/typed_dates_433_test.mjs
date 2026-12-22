// ── A date without its whole year is said, and nothing is saved (sales item 433) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/typed_dates_433_test.mjs
// A new invoice with Due typed as 01/15 went out with no due date and the form said nothing: a date box answers "no date"
// until its year is whole. Now every form on the Customers, Pipeline and Invoices pages asks wholeDates(form) before it
// saves. This holds:
//   A  the question itself: which boxes it stops at, what it says, and where the keyboard goes
//   B  the date rule every page has (shell-kit.js): a year left half typed is remembered on its box, a whole one isn't
//   C  each save on the three pages asks before it sends, and a date box nobody listed fails until its form asks too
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

// ═══ C. every save asks ═══
// where a save begins, and what it does once the date is right
const SAVES = [
  ['crm.html', 'a payment', "go.addEventListener('click',async()=>{\n    const a=ddsAmount.read(amt,", "/payment?today='+today,'POST'"],
  ['crm.html', 'Change', "const go=$('ef-go'); const title=", 'go.disabled=true'],
  ['crm.html', 'money given back', "const a=ddsAmount.read($('gb-amt')", "/money-back?today='+today,'POST'"],
  ['crm.html', 'an invoice or a deposit', "if(!linesRight($('bf-lines'))", 'await sendMoney(body,host)'],
  ['crm.html', 'a statement’s days', 'const range=()=>{', 'return{f,t};'],
  ['crm.html', 'a cost', "$('co-go').addEventListener('click'", "/costs?today='+today,'POST'"],
  ['crm.html', 'a contact’s own fields', "$('ec-save').onclick=async()=>{", "'PATCH',body"],
  ['crm.html', 'a call, an email or a note logged', 'async function logActivity(){', "/activity','POST'"],
  ['crm.html', 'a to-do', 'async function addTask(){', "/tasks','POST'"],
  ['pipeline.html', 'a payment', "const a=ddsAmount.read(amt,{need:'Enter the amount you received.'", "/payment"],
  ['pipeline.html', 'a cell in the table', "const ins=form.querySelectorAll('input');let patch,was;", "'PATCH'"],
  ['pipeline.html', 'New deal', "const cents=ddsAmount.read($('f-value')", "api('/sales/deals','POST'"],
  ['pipeline.html', 'a small form', 'const values=()=>{const out={};', '?out:null;'],
  ['pipeline.html', 'Save details', 'eds.onclick=async()=>{', "'PATCH',{expected_value_cents"],
  ['pipeline.html', 'a to-do', 'dta.onclick=async()=>{', "/tasks','POST'"],
  ['pipeline.html', 'a call, an email or a note logged', 'qlSave.onclick=async()=>{', "/activity','POST'"],
  ['pipeline.html', 'a recurring invoice', 'const recCheck=(v)=>{', 'return true;};'],
  ['pipeline.html', 'a recurring invoice changed', 'const v=recValues(host);if(!recAmt(v)', "api('/sales/recurring/'+s.id,'PATCH'"],
  ['pipeline.html', 'a retainer’s new amount', "$('ret-new-go').onclick=async()=>{", "/retainer/amount','POST'"],
  ['pipeline.html', 'a renewal date', "querySelectorAll('[data-set-term]')", "/term','POST'"],
  ['pipeline.html', 'a payment plan', "$('pl-create').onclick=async()=>{", "/schedule','POST'"],
  ['pipeline.html', 'a proposal’s dated parts', 'const amountsRight=()=>', '\n'],
  ['invoices.html', 'Change', "$('editForm').addEventListener('submit'", "'PATCH'"],
  ['invoices.html', 'money given back', "$('backForm').addEventListener('submit'", "/money-back?today='"],
  ['invoices.html', 'a payment', "$('payForm').addEventListener('submit'", "/payment?today='"],
  ['invoices.html', 'the bookkeeper’s days', "$('expForm').addEventListener('submit'", '/sales/export/accounting?'],
];
for (const [f, name, from, to] of SAVES) {
  const s = PAGES[f], i = s.indexOf(from), j = i < 0 ? -1 : s.indexOf(to, i + from.length), body = j < 0 ? '' : s.slice(i, j + to.length);
  ok(`C: ${f}, ${name}: asks before it saves`, !!body && body.includes('wholeDates('), !body ? 'this save has moved: say here where it begins and what it sends' : body.slice(0, 260));
}
ok('C: both of a statement’s buttons go through its days', (PAGES['crm.html'].match(/const r=range\(\);if\(!r\)return;/g) || []).length === 2);

// each date box by its id, name or class, and the save above that asks for it. A new one fails here: ask
// wholeDates(form) before its form saves, add the save to the list above, and then its box here
const BOXES = {
  'crm.html': ['bf-due', 'co-on', 'ec-*', 'ef-due', 'endDate', 'gb-on', 'logDate', 'logFollow', 'pf-on', 'st-from', 'st-to', 'taskDue'],   // endDate: a customer's last day, in a <form> that asks for one
  'pipeline.html': ['ced', 'con-term-*', 'dt-due', 'ed-close', 'ed-nextat', 'f-close', 'mf-due', 'on', 'pl-baldue', 'pl-firstdue', 'pp-date', 'qlDate', 'qlFollow', 'rec-on-*', 'ret-new-day'],
  'invoices.html': ['backOn', 'editDue', 'expFrom', 'expTo', 'payOn'],
};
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
  const there = boxesOf(PAGES[f]), added = there.filter((x) => !listed.includes(x)), gone = listed.filter((x) => !there.includes(x));
  ok(`C: ${f}: its ${listed.length} date boxes are the ones listed here`, !added.length && !gone.length, `${added.length ? 'new: ' + added.join(', ') + ' (ask wholeDates(form) before the form saves, then list it)' : ''}${gone.length ? ' gone: ' + gone.join(', ') : ''}`);
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
