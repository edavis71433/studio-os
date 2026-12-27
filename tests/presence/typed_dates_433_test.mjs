// ── A date without its whole year is said, and nothing is saved (sales items 433 and 442) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/typed_dates_433_test.mjs
// A new invoice with Due typed as 01/15 went out with no due date and the form said nothing: a date box answers "no date"
// until its year is whole. Now a form reads its date boxes as it reads its amounts (amount.js, ddsAmount.read with
// { date: true }) before it saves: on Customers, Pipeline, Invoices, Projects, To-dos, Prospects and Domains, in + Create,
// in Start building, and where a logged line is changed. This holds:
//   A  the question itself: which boxes it stops at, what it says, and where the keyboard goes
//   B  the date rule every page has (shell-kit.js): a year left half typed is remembered on its box, a whole one isn't
//   C  every date box of those places has a browser test that types half a date into its form and sees nothing saved
//   D  a card that saves itself (the editor's announcement bar and pop-up, builder item 1033): half a date is said as its box
//      is left, and the day stays as it was
// What a person sees, typed with real keys on every one of these forms: tests/e2e/typed-dates-433.spec.ts.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 700) : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ROOT = new URL('../../', import.meta.url);
const read = (f) => Deno.readTextFile(new URL(f, ROOT));
const PAGES = Object.fromEntries(await Promise.all(['crm.html', 'customer-time.js', 'pipeline.html', 'invoices.html', 'projects.html', 'todos.html', 'create.js', 'shell.js', 'customer-add.js', 'presence-core.js', 'popup-card.js', 'domains.html', 'prospects.html'].map(async (f) => [f, await read(f)])));

// ═══ A. the question ═══
// The real amount.js on a page of stand-in boxes, each on a line of its own.
let said = {}, focused = '';
{
  const byId = {}, node = (o) => ({ attr: {}, setAttribute(k, v) { this.attr[k] = String(v); }, getAttribute(k) { return this.attr[k] ?? null; }, removeAttribute(k) { delete this.attr[k]; }, addEventListener() {}, scrollIntoView() {}, ...o });
  globalThis.window = globalThis;
  globalThis.document = { addEventListener() {}, createElement: () => node({}), getElementById: (id) => byId[id] || null };
  await import('../../shell-kit.js'); await import('../../amount.js');
  globalThis.dateBox = (name, o = {}) => node({ name, value: '', offsetWidth: 120, validity: { badInput: false }, closest: () => null, after(n) { byId[n.id] = n; this.words = n; }, focus() { focused = name; }, ...o });
}
const M = globalThis.ddsAmount, box = globalThis.dateBox, WORDS = 'Type the whole date, with the year.', HALF = { validity: { badInput: true } };
const beside = (b) => (b.words && !b.words.hidden ? b.words.textContent : ''), marked = (b) => b.getAttribute('aria-invalid') === 'true';
{
  const day = (b) => { focused = ''; const v = M.read(b, { date: true }); return { v, says: beside(b), marked: marked(b), focused }; };
  const STOP = { v: undefined, says: WORDS, marked: true, focused: 'due' }, goes = (v) => ({ v, says: '', marked: false, focused: '' });
  const holds = (n, b, ...want) => { const got = want.map(() => day(b)); ok(`A: ${n}`, got.every((g, i) => g.v === want[i].v && same(g, want[i])), JSON.stringify(got)); };
  holds('a whole date is read as its day', box('due', { value: '2027-01-15' }), goes('2027-01-15'));
  holds('an empty box is no date, on purpose', box('due'), goes(null));
  holds('01/15 with no year is said beside its box, and the keyboard goes there, each time it is asked', box('due', HALF), STOP, STOP);
  holds('a year of three digits, which its box took back as it was left, is said once; asked again, the form goes on with what the box shows', box('due', { ddsHalf: '' }), STOP, goes(null));
  holds('…and so with the day the box had before', box('due', { value: '2027-01-15', ddsHalf: '2027-01-15' }), STOP, goes('2027-01-15'));
  holds('a whole date typed since then is read', box('due', { value: '2027-02-01', ddsHalf: '2027-01-15' }), goes('2027-02-01'));
  holds('a box that isn’t shown is not asked', box('due', { offsetWidth: 0, ...HALF }), goes(null));
  const b = box('due', HALF); day(b); b.validity = { badInput: false }; b.value = '2027-01-15';
  ok('A: the date made whole, the words go', same(day(b), goes('2027-01-15')), beside(b));
  ok('A: an amount is still read as an amount', M.read(box('amt', { value: '1,200' }), { need: 'Enter the amount.' }) === 120000 && M.read(box('amt', { value: 'free' }), { quiet: true }) === undefined);
}
{ // the forms with several boxes ask for all of them in one go
  const forms = Object.entries(PAGES).filter(([f]) => ['crm.html', 'pipeline.html', 'invoices.html'].includes(f)).map(([f, s]) => [f, (s.match(/^const wholeDates=.*$/m) || [''])[0]]);
  ok('A: Customers, Pipeline and Invoices ask a whole form in the same words', forms.every(([, line]) => line && line === forms[0][1]), forms.map(([f, line]) => `${f}: ${line.slice(0, 60) || 'not there'}`).join('; '));
  const asks = new Function('ddsAmount', forms[0][1] + '\nreturn wholeDates;')(M);
  const run = (...boxes) => { focused = ''; const yes = asks({ querySelectorAll: (q) => (q === '[type=date]' ? boxes : []) }); return [yes, boxes.filter((b) => beside(b) === WORDS && marked(b)).map((b) => b.name), focused]; };
  ok('A: a form with no date box, or with whole and empty ones, goes on', same(run(), [true, [], '']) && same(run(box('from', { value: '2027-01-15' }), box('to')), [true, [], '']));
  const got = run(box('from', HALF), box('due', { value: '2027-01-15' }), box('to', { ddsHalf: '' }));
  ok('A: every box left half typed is said, and the keyboard goes to the first', same(got, [false, ['from', 'to'], 'from']), JSON.stringify(got));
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
  const asked = [], inForm = { type: 'date', value: '', form: {}, dispatchEvent() {}, setCustomValidity: (words) => asked.push([inForm.value, words]) };
  tell('keydown', { target: inForm, key: '2' }); inForm.value = '0202-01-15'; tell('change', { target: inForm }); tell('focusout', { target: inForm });
  ok('B: Safari is asked to look at a box in a form again once it is emptied, or Save does nothing without a word', same(asked, [['', '']]), JSON.stringify(asked));
}

// ═══ C. every date box ═══
// Each one by its id, name, class or data- mark, with the browser test that types into that very form. A new box fails here: its form
// reads it with ddsAmount.read(box, { date: true }), or asks wholeDates(form), before it saves; a browser test types a date
// without its year into it, and then it is listed. The shell's box for several rows at once has a test of its own, in
// tests/e2e/typed-dates-992.spec.ts.
const BOXES = {
  'crm.html': {
    'bf-due': 'the record: a new invoice’s Due', 'co-on': 'the record: the day of a cost', 'ec-*': 'the record: a date field of the studio’s own', 'ef-due': 'the record: the year taken out of a sent invoice’s Due', endUntil: 'the record: the day a website stays up until',
    endDate: 'a new last day typed with a short year is said beside its box, and nothing is saved', 'gb-on': 'the record: the day money was given back', logDate: 'the record: the day of a call', logFollow: 'the record: the day to follow up',
    'pf-on': 'the record: the day a payment came', 'st-from': 'the record: a statement’s first day', 'st-to': 'the record: a statement’s last day', taskDue: 'the record: a to-do’s Due',
  },
  'customer-time.js': { 'ct-day': 'the record: the day of logged time' },
  'pipeline.html': {
    ced: 'Pipeline: an Expected close changed in the table', 'con-term-*': 'Pipeline: an agreement’s Renewal date', 'dt-due': 'Pipeline: a to-do’s Due', 'ed-close': 'Pipeline: a deal’s Expected close', 'ed-nextat': 'Pipeline: the day of its next step',
    'f-close': 'Pipeline: a new deal’s Expected close', 'mf-due': 'Pipeline: a sent invoice’s Due', on: 'Pipeline: the day a payment came', 'pl-baldue': 'Pipeline: a payment plan’s first payment', 'pl-firstdue': 'Pipeline: a payment plan’s first payment',
    'pp-date': 'Pipeline: a proposal’s dated part', qlDate: 'Pipeline: the day to follow up', qlFollow: 'Pipeline: the day to follow up', 'rec-on-*': 'Pipeline: the next day of a recurring invoice', 'ret-new-day': 'Pipeline: the day a retainer’s new amount starts',
  },
  'projects.html': {
    'ask-due': 'Projects: the day to answer by', 'mf-due-': 'Projects: the day of a step that is changed', 'mf-due_date': 'Projects: the day to answer by, as a file is shared', 'mf-target_date': 'Projects: a project’s Target date', 'np-target': 'Projects: a new project’s Target date', 'sf-due': 'Projects: a step’s Due',
  },
  'todos.html': { addDue: 'To-dos: a new to-do’s Due', 'te-d': 'To-dos: a to-do’s Due' },
  'create.js': { 'cr-target': '+ Create: a new project’s Target date', 'cr-when': '+ Create: the day of a call' },
  'shell.js': { 'le-day-*': 'Pipeline: the day of a logged call' },
  'customer-add.js': { 'st-date': 'Start building: the target date' },
  'invoices.html': {
    backOn: 'Invoices: the day money was given back', editDue: 'Invoices: a sent invoice’s Due', expFrom: 'Invoices: the bookkeeper’s own days', expTo: 'Invoices: the bookkeeper’s own days', payOn: 'Invoices: the day a payment came',
  },
  'presence-core.js': { 'ann-until': 'the announcement bar: its last day' },
  'popup-card.js': { 'pop-from': 'the pop-up: its first day', 'pop-until': 'the pop-up: its last day' },
  'domains.html': { dpConf: 'Domains: the day its renewal was confirmed' },
  'prospects.html': { pcb: 'Prospects: the day to call back' },
};
const typedInto = (await Promise.all(['typed-dates-433', 'customer-ending-262'].map((f) => read(`tests/e2e/${f}.spec.ts`)))).join('\n');
const boxesOf = (s) => {
  const out = [];
  for (const m of s.matchAll(/(?<!\[)\btype(?:=(["']?)date\b\1|:'date'|==='date'\?'date')/g)) {   // [type=date] in a style or a query is no box
    if (!m[0].startsWith('type=') || m[0].startsWith('type===')) { out.push(m[0].startsWith('type:') ? 'mf-' + (/name:'([\w-]+)'[^{]*$/.exec(s.slice(m.index - 200, m.index)) || [])[1] : 'ec-*'); continue; }
    const from = s.lastIndexOf('<input', m.index), tag = s.slice(from, s.indexOf('>', m.index)), named = /\bid="([^"$']+)(\$\{|')?/.exec(tag) || /\bname="([^"$]+)/.exec(tag) || /\bclass="([^"$ ]+)/.exec(tag) || /\bdata-(\w+)="\$/.exec(tag);
    out.push(named ? named[1] + (named[2] ? '*' : '') : 'ced');
  }
  return [...new Set(out)].sort();
};
for (const [f, listed] of Object.entries(BOXES)) {
  const there = boxesOf(PAGES[f]), names = Object.keys(listed), added = there.filter((x) => !names.includes(x)), gone = names.filter((x) => !there.includes(x)), untyped = names.filter((x) => !typedInto.includes(`'${listed[x]}'`));
  ok(`C: ${f}: a browser test types into each of its ${names.length} date boxes`, !added.length && !gone.length && !untyped.length, [added.length && `new here: ${added.join(', ')}`, gone.length && `not on the page any more: ${gone.join(', ')}`, untyped.length && `no browser test by that name: ${untyped.join(', ')}`].filter(Boolean).join('; '));
}

// ═══ D. a card that saves itself ═══
// The editor's own cardDay, on a stand-in box: `kept` is what each save took.
{
  const code = PAGES['presence-core.js'], at = code.indexOf('function cardDay('), cardDay = at < 0 ? null : new Function('ddsAmount', code.slice(at, code.indexOf('\n}\n', at) + 3) + 'return cardDay;')(M);
  const rest = () => new Promise((r) => setTimeout(r, 5));
  const card = (value) => {
    const kept = [], on = {}, b = box('until', { value, addEventListener(type, fn) { (on[type] ||= []).push(fn); } });
    const day = cardDay(b, () => kept.push(day()));
    return { b, kept, day, leave: async () => { (on.blur || []).forEach((fn) => fn()); await rest(); } };
  };
  ok('D: the card’s own reading of a day could be run', !!cardDay);
  if (cardDay) {
    const half = async (value, o) => { const c = card(value); Object.assign(c.b, o); await c.leave(); return [c.day(), beside(c.b), c.kept.length]; };
    ok('D: left with no year, a new day is said and nothing is saved', same(await half('', HALF), ['', WORDS, 0]), JSON.stringify(await half('', HALF)));
    ok('D: …over a day it had: said, and that day stays', same(await half('2026-12-24', { value: '', ...HALF }), ['2026-12-24', WORDS, 0]), JSON.stringify(await half('2026-12-24', { value: '', ...HALF })));
    ok('D: a year of three digits, taken back by its box: said, and the day stays', same(await half('2026-12-24', { ddsHalf: '2026-12-24' }), ['2026-12-24', WORDS, 0]));
    ok('D: a card put out of sight with half a date in it still keeps the day', same(await half('2026-12-24', { value: '', offsetWidth: 0, ...HALF }), ['2026-12-24', '', 0]));
    ok('D: emptied on purpose, with no word of it from the browser: saved as no day as it is left', same(await half('2026-12-24', { value: '' }), ['', '', 1]), JSON.stringify(await half('2026-12-24', { value: '' })));
    const c = card(''); c.b.value = '2026-12-24'; const read = c.day(); await c.leave();   // the card's own change read it first
    ok('D: a whole day the card has read is not saved a second time as its box is left', read === '2026-12-24' && !c.kept.length && !beside(c.b));
  }
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
