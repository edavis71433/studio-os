// ── The studio's name on a customer's record, and the bare Note box (sales item 439) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/record_forms_439_test.mjs
// A new invoice said "From your studio" where the studio's name goes, on every studio. Two causes, either enough alone: the
// page asked the shell for the name while it was still being read, before the shell was in, so it never asked; and the
// shell's answer (GET /portal/context) has no such name for a studio, so asking later would have said the same. The name is
// the one the invoice prints: Business details' own, or the account's for a studio that has none there (builder item 860), so
// the form asks for the name its papers go by (GET /brand/studio). And the Note of a cost was a bare browser box. The page's own forms are
// opened here, on a stand-in for the page; tests/e2e/invoice-forms-438.spec.ts opens them in a browser, with the real shell
// coming in after the page. Every name is made up.
import { liftFrom } from './page_fns.mjs';
import { parseHtml, elementsIn, sheetsOf, cascade } from './style_cascade.mjs';
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 500) : ''}`); };
const wait = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

/** A customer's record with no form open. `answer` is what its server says to the studio's name. Each id in the HTML a form
 *  writes is an element of the page, as in a browser. */
const record = (answer) => {
  const p = { asked: [], els: {}, html: '', agreement: null }, nothing = () => {};
  const el = (text = '') => ({ textContent: text, value: '', children: [1], classList: { add: nothing }, addEventListener: nothing, focus: nothing, select: nothing, scrollIntoView: nothing, querySelector: () => null });
  const host = Object.defineProperty(el(), 'innerHTML', { set(html) { p.html = html; for (const [, id, text] of html.matchAll(/id="([\w-]+)"[^>]*>([^<]*)/g)) p.els[id] = el(text); host.firstElementChild = el(); } });
  p.els.bform = p.els.payhost = host;
  const plain = (text) => ({ text });
  Object.assign(p, liftFrom('crm.html', ['IDENT_NAME', 'nameAt', 'studioName', 'paperName', 'esc', 'fmtC', 'invNo', 'billingForm', 'payForm', 'costForm', 'checkAgreement'], { extra: 'let BILL_TOTAL;', scope: {
    $: (id) => p.els[id] || null, REC: {}, DEAL: { deal: { id: 'd1' }, contact: { name: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com' }, proposals: [{ line_items: [] }] },
    apiAg: async (path) => { p.asked.push(path); if (answer instanceof Error) throw answer; return answer; },
    ddsMoney: (cents) => '$' + cents / 100, ddsAmount: { soFar: () => 0 }, ddsTax: { on: () => 0 }, recTodayYmd: () => '2026-12-22', callName: (n) => n, paintTax: nothing, docLine: () => '', docLines: () => [], leftOfProposal: () => null, leftToBill: () => null, moneyBackWords: () => [], costsWaiting: () => 0, finishing: () => null, costsWords: () => '',
    // the agreement's own words are sales-docs' work: here, only whose name goes into them
    agreementKit: async () => true, coveredProposals: (list) => list, dealParts: () => null, propTotals: () => ({ total: 100, meta: {} }), agreementFromProposal: () => '{{studio}} and {{client}}', agreementTitle: () => 'Service agreement', planIntoAgreement: plain, dealForDocs: nothing, docTz: nothing, docPlaceholderValues: (deal, c, studio) => ({ studio, client: c.name }),
    fillDocPlaceholders: (text, v) => text.replace(/\{\{(\w+)\}\}/g, (m, k) => v[k]), openConDlg: (o) => { p.agreement = o.text; },
  } }));
  /** What the form says after "From": the moment it opens, and once the server has answered. */
  p.from = async (kind) => { p.billingForm(kind); const first = p.els['bf-from']?.textContent; await wait(); return [first, p.els['bf-from']?.textContent]; };
  return p;
};
const named = (name) => ({ ok: true, body: { data: { name: name || 'Studio OS', is_default: !name, business_name: name } } });   // both doors

// ── 1. the name ──
for (const [kind, what] of [['invoice', 'a new invoice'], ['deposit', 'a deposit request'], ['proposal', 'a proposal'], ['estimate', 'an estimate']]) {
  const p = record(named('Example Studio')), shown = await p.from(kind);
  ok(`${what} says the studio’s own name, the one its papers print`, shown[1] === 'Example Studio' && p.asked.join() === '/brand/studio', [shown, p.asked]);
}
{ const p = record(named('Salt & <b>Co</b>')); await p.from('invoice');
  ok('…the next form opened has it from the start, as plain words', (await p.from('estimate'))[1] === 'Salt & <b>Co</b>' && p.html.includes('From <span id="bf-from">Salt &amp; &lt;b&gt;Co&lt;/b&gt;</span> · '), p.html.slice(0, 400)); }
for (const [what, answer] of [['no name saved yet', named(null)], ['a logo and no name anywhere, whose papers name nobody', { ok: true, body: { data: { name: 'Studio OS', logo_url: 'https://db.test/logo', is_default: false } } }], ['somebody who may not read it', { ok: false, status: 403, body: {} }], ['a read that fails', new Error('no connection')]]) {
  const shown = await record(answer).from('invoice');
  ok(`${what}: “your studio”, as a sentence`, shown.join() === 'your studio,your studio', shown);
}
{ const p = record(named('Example Studio')); await p.checkAgreement('write_agreement', '', null);
  ok('an agreement written from here is by the same name, as it was', p.agreement === 'Example Studio and Sam Lee' && p.asked.join() === '/identity', [p.agreement, p.asked]); }

// ── 2. the box ──
const file = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url));
const sheets = sheetsOf(parseHtml(file('crm.html')), { 'fonts/brand.css': file('fonts/brand.css'), 'shell.css': file('shell.css') });
/** Every box somebody types in on a form, with the look the page's own styles give it and its caption. */
const looks = (html) => {
  const doc = parseHtml(`<html><body>${html}</body></html>`), c = cascade(doc, sheets), of = (e, props) => props.map((k) => `${k}: ${c.computedRaw(e, k)}`).join('; ');
  return [...elementsIn(doc)].filter((e) => e.tag === 'input' && /^(text|date)$/.test(e.attrs.type)).map((e) => ({ id: e.attrs.id, box: of(e, ['border', 'border-radius', 'background-color', 'color', 'padding', 'font-family', 'font-size', 'width']), caption: of(e.parent, ['font-size', 'font-weight', 'color']) }));
};
for (const [what, open, ids] of [['a cost', (p) => p.costForm(p.els.bform, { id: 'd1' }), 'co-label co-amt co-on co-note'], ['a payment', (p) => p.payForm({ classList: { add() {} } }, { id: 'i1', number: 13, title: 'Balance', amount_cents: 50000 }), 'pf-amt pf-on pf-note pf-private']]) {
  const p = record(named('Example Studio')); open(p);
  const got = looks(p.html), first = got[0] || {};
  ok(`${what}: its Note has the border, the fill and the size of the boxes beside it`, got.map((b) => b.id).join(' ') === ids && /border: 1px solid /.test(first.box) && got.every((b) => b.box === first.box), got.map((b) => [b.id, b.box]));
  ok(`…and its caption is theirs`, got.length === 4 && got.every((b) => b.caption === first.caption), got.map((b) => [b.id, b.caption]));
}

const bad = results.filter((x) => !x).length;
console.log(`\n════ A CUSTOMER'S RECORD: WHOSE INVOICE, AND THE NOTE BOX (sales 439): ${results.length - bad}/${results.length} PASSED ════`);
if (bad) Deno.exit(1);
