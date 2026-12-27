// Sales item 418: on a customer's statement in PDF, no two things are printed on each other.
//   deno run --allow-read --allow-env tests/presence/statement_columns_418_test.mjs
// The invoice's number stood under the amount owed ("#0013" under "$975.00"), on every line of every
// statement. The statements here are made from invoices, payments and refunds by the rule the app uses
// (statementRows), drawn, and read back with the place of each piece of text. Every name is made up. Pure.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
const P = '../../supabase/functions/presence';
const { statementRows } = await import(`${P}/routes/statement.ts`);
const { statementPdf } = await import(`${P}/lib/doc_pdf.ts`);
const { textWidth } = await import(`${P}/lib/pdf.ts`);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${note && !c ? `  (${note})` : ''}`); };

// ── reading the file back: each page's pieces of text, with where they start and end ──
const windows = new TextDecoder('windows-1252');
const plain = (s) => windows.decode(Uint8Array.from([...s.matchAll(/\\([0-7]{3})|\\(.)|([^\\])/g)].map((m) => (m[1] ? parseInt(m[1], 8) : (m[2] || m[3]).charCodeAt(0)))));
const pages = (u8) => [...new TextDecoder().decode(u8).matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((p) => [...p[1].matchAll(/^BT .*?\/(F\d) ([\d.]+) Tf ([\d.-]+) ([\d.-]+) Td \((.*)\) Tj ET$/gm)].map((m) => {
  const text = plain(m[5]), x = Number(m[3]);
  return { text, x, y: Number(m[4]), end: x + textWidth(text, m[1] === 'F2' ? 'B' : 'R', Number(m[2])) };
}));
/** Two pieces on one line that touch, or stand closer than a space: what a reader sees as one on the other. */
const clashes = (u8) => pages(u8).flatMap((list, n) => list.flatMap((a, i) => list.slice(i + 1)
  .filter((b) => Math.abs(a.y - b.y) < 6 && a.x < b.end + 4 && b.x < a.end + 4).map((b) => `page ${n + 1}: "${a.text}" and "${b.text}"`)));
const COLS = ['DAY', 'WHAT', 'NO.', 'OWED', 'PAID', 'BALANCE'];
const heads = (u8) => pages(u8).map((list) => COLS.every((c) => list.some((t) => t.text === c)));

const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const draw = (x) => {
  const p = { from: '2026-01-01', to: '2026-12-31' }, s = statementRows(x, p);
  return { s, u8: statementPdf({ ...p, opening: money(s.opening), closing: money(s.closing), lines: s.lines, who: 'Juniper Floral', studio: { name: 'Brightline Studio', email: 'hello@studio.example' }, billTo: { name: 'Nora Winter', company: 'Juniper Floral' }, issued: 'Dec 22, 2026' }, { name: 'Brightline Studio', accent: '#5b3fa0', accentDark: '#3a2470' }) };
};
const day = (n) => new Date(Date.UTC(2026, 0, 5 + n, 18)).toISOString();
const inv = (id, number, cents, at, over = {}) => ({ id, number, title: 'Website for Juniper Floral', amount_cents: cents, purpose: 'service', status: 'open', payment_for: null, created_at: day(at), first_sent_at: day(at), paid_at: null, paid_method: '', ...over });

// ═══ one invoice, as nearly every statement is ═══
{
  const { u8 } = draw({ invoices: [inv('a', 13, 97500, 1)], charges: [], returned: [] });
  ok('one invoice: its number and what is owed each stand on their own', clashes(u8).length === 0, clashes(u8).join(', '));
  ok('…both are there, on the invoice’s own line', (() => { const l = pages(u8)[0], a = l.find((t) => t.text === '#0013'), b = l.find((t) => t.text === '$975.00' && a && t.y === a.y); return !!a && !!b && a.end < b.x; })());
  ok('…under their own headings', (() => { const l = pages(u8)[0], at = (t) => l.find((x) => x.text === t); return at('#0013').x === at('NO.').x && Math.abs(l.filter((t) => t.text === '$975.00' && t.y === at('#0013').y)[0].end - at('OWED').end) < 0.02; })());
}

// ═══ five figures, a long number, a part payment, a refund ═══
const BIG = {
  invoices: [
    inv('a', 1234567, 1234567, 1, { title: 'Website for Juniper Floral, with the shop, the bookings and a year of care' }),
    inv('b', 1234567, 5000000, 9, { payment_for: 'a', status: 'paid', paid_at: day(9), paid_method: 'bank_transfer' }),
    inv('c', 1234568, 12345678, 20, { status: 'paid', paid_at: day(30), paid_method: 'zelle' }),
  ],
  charges: [{ amount_cents: 1050000, paid_at: day(35) }],
  returned: [{ amount_cents: 1234500, paid_at: day(40), kind: 'refund', invoice_id: 'c' }, { amount_cents: 11111178, paid_at: day(41), kind: 'dispute', invoice_id: 'c' }],
};
{
  const { s, u8 } = draw(BIG);
  const said = s.lines.map((l) => `${l.what}|${l.ref}|${l.owed}|${l.paid}|${l.balance}`);
  ok('the statement tried has a part payment, a refund, a dispute lost and amounts of five and six figures', said.some((l) => l.startsWith('Payment (part), by bank transfer|#1234567||$50,000.00|')) && said.some((l) => l.startsWith('Refund: money given back to them|#1234568|−$12,345.00|−$12,345.00|')) && said.some((l) => l.includes('$123,456.78')) && said.some((l) => l.startsWith('Dispute lost')), said.join(' / '));
  ok('…and nothing on it touches anything else', clashes(u8).length === 0, clashes(u8).join(', '));
  const words = pages(u8).flat().map((t) => t.text).join(' ').replace(/-\$/g, '−$');
  ok('…and every number is there', s.lines.every((l) => [l.day, l.ref, l.owed, l.paid, l.balance].every((v) => words.includes(v))), words);
}

// ═══ long enough for a second page ═══
{
  const invoices = [];
  for (let i = 0; i < 40; i++) invoices.push(inv(`i${i}`, 100 + i, 97500 + i * 100000, i * 8, i % 2 ? {} : { status: 'paid', paid_at: day(i * 8 + 3), paid_method: 'check' }));
  const { s, u8 } = draw({ invoices, charges: [], returned: [{ amount_cents: 97500, paid_at: day(60), kind: 'refund', invoice_id: 'i0' }] });
  const list = pages(u8);
  ok('a long statement takes more than one page', list.length > 1, String(list.length));
  ok('…nothing touches anything on any page', clashes(u8).length === 0, clashes(u8).slice(0, 4).join(', '));
  ok('…every page with lines names its columns, so an amount is never a guess between owed and paid', heads(u8).every((h, i) => h || !list[i].some((t) => /^\d\d\/\d\d\/\d{4}$/.test(t.text))), heads(u8).join(', '));
  ok('…and every line is there, once', s.lines.length === list.flat().filter((t) => /^\d\d\/\d\d\/\d{4}$/.test(t.text)).length, `${s.lines.length}`);
}

// ═══ nothing in these days ═══
{
  const { u8 } = draw({ invoices: [], charges: [], returned: [] });
  ok('a statement with no lines still draws, and says so', pages(u8)[0].some((t) => t.text === 'Nothing in these days.') && clashes(u8).length === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
