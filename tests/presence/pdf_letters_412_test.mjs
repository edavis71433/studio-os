// Sales item 412: no PDF prints "?" for a letter somebody typed.
//   deno run --allow-read --allow-env --allow-net tests/presence/pdf_letters_412_test.mjs
// The PDFs are set in the fonts every reader has, and those hold only Western Europe's letters:
// Nguyễn Thị Hạnh read "Nguy?n Th? H?nh" on a signed agreement, and an invoice for an Armenian
// name was a row of question marks. Every PDF this product makes is drawn here with such names in
// each place a person's words land, then read back the way a reader shows it. At the end the real
// routes make theirs, over the stand-in database and a pretend mail service. Every name is made up.
for (const [k, v] of Object.entries({ SITE_URL: 'https://app.example', APPROVAL_SECRET: 'doc-link-secret-for-tests-0123456789', RESEND_KEY: 'test-resend-key', EMAIL_FROM: 'Example Studio <hello@example.com>' })) Deno.env.set(k, v);
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-22T18:00:00Z');   // the documents here hold dates, and the last part makes links that run out
const db = installFakePostgrest({ url: 'https://example.supabase.co' });
const mail = [], pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (new URL(String(url)).hostname !== 'api.resend.com') return pg(url, init);
  mail.push(JSON.parse(String(init.body)));
  return new Response(JSON.stringify({ id: `em_${mail.length}` }), { status: 200 });
};

const P = '../../supabase/functions/presence';
const { winAnsi, textWidth, wrapText, PdfDoc } = await import(`${P}/lib/pdf.ts`);
const { printed } = await import('../../supabase/functions/_shared/pdf_letters.ts');
const { documentPdf, statementPdf, pdfFileName } = await import(`${P}/lib/doc_pdf.ts`);
const { reportPdf: monthlyPdf, reportFileName } = await import(`${P}/lib/report_pdf.ts`);
const { healthPdf } = await import(`${P}/lib/health_memory.ts`);
const { contractHash } = await import(`${P}/lib/sales_lifecycle.ts`);
const { publicReport } = await import('../../supabase/functions/_shared/tools/report_view.ts');
const { reportPdf: toolsPdf, textWidth: toolsWidth, wrap: toolsWrap } = await import('../../supabase/functions/_shared/tools/pdf.ts');
const { pdfName: toolsFileName } = await import('../../supabase/functions/unlock-report/handler.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${note && !c ? `  (${note})` : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

// ── reading a PDF back ──
const raw = (u8) => new TextDecoder().decode(u8);
const windows = new TextDecoder('windows-1252');
const unescape = (s) => windows.decode(Uint8Array.from([...s.matchAll(/\\([0-7]{3})|\\(.)|([^\\])/g)].map((m) => (m[1] ? parseInt(m[1], 8) : (m[2] || m[3]).charCodeAt(0)))));
/** Every line of text the file prints, in the order it is drawn: { text, font, size, x }. */
const lines = (u8) => [...raw(u8).matchAll(/^BT (.*) Td \((.*)\) Tj ET$/gm)].map((m) => {
  const xy = m[1].split(' ').slice(-2).map(Number), f = /\/(F\d) ([\d.]+) Tf/.exec(m[1]);
  return { text: unescape(m[2]), font: f[1], size: Number(f[2]), x: xy[0] };
});
/** The words of the whole file, its wrapped lines joined again. */
const words = (u8) => lines(u8).map((l) => l.text).join(' ').replace(/ +/g, ' ');
const count = (s, bit) => s.split(bit).length - 1;
const links = (u8) => [...raw(u8).matchAll(/\/S \/URI \/URI \((.*?)\) >>/g)].map((m) => unescape(m[1]));
/** The file's own title, which a reader shows on its tab. */
const titleOf = (u8) => {
  const s = raw(u8), hex = /\/Title <([0-9A-F]+)>/.exec(s);
  if (!hex) return unescape((/\/Title \((.*?[^\\])\)/.exec(s) || [])[1] || '');
  return new TextDecoder('utf-16be').decode(Uint8Array.from(hex[1].match(/../g).map((h) => parseInt(h, 16))));   // the byte order mark is dropped
};

// ── every PDF, with a set of names in every place a person's words land ──
const PAGE = 'https://app.example/doc.html?t=abc.def';
const brand = (n) => ({ name: n.studio, accent: '#5b3fa0', accentDark: '#3a2470' });
const ctx = (n, page = PAGE) => ({ studio: { address: '12 Harbor Street\nBurbank, CA 91505', email: 'hello@studio.example' }, billTo: { name: n.person, company: n.company, address: '410 Brand Blvd\nGlendale, CA 91203' }, tz: 'America/Los_Angeles', forWhat: n.work, payOther: `Check to ${n.studio}`, pageUrl: page });
const invoice = (n) => ({ number: 13, title: n.work, amount_cents: 97500, currency: 'usd', status: 'open', created_at: '2026-12-20T18:00:00Z', due_date: '2027-01-04', stripe_url: 'https://pay.example/inv13', lines: [{ label: n.work, qty: 1, amount_cents: 97500 }] });
const paid = (n) => ({ ...invoice(n), status: 'paid', stripe_url: null, paid_at: '2026-12-21T17:20:00Z', paid_method: 'check', paid_note: n.person });
const priced = (n) => ({ title: n.work, status: 'sent', currency: 'usd', terms: `Written for ${n.person}.`, line_items: [{ label: n.work, qty: 1, unit_cents: 97500 }, { __meta__: { recurring: { label: n.work, cents: 5000 } } }] });
const agreement = (n) => ({ title: n.work, body: `PROJECT AGREEMENT\n\nThis agreement is between ${n.studio} and ${n.person}, owner of ${n.company}.\n\n1. SCOPE OF WORK\n\nThe studio builds the pages.\n\n- ${n.work}`, status: 'signed', signer_name: n.person, signer_email: 'signer@client.example', signed_at: '2026-12-20T21:14:09Z', countersigned_name: n.person, countersigned_title: 'Owner', countersigned_at: '2026-12-20T21:14:09Z', content_hash: 'ab'.repeat(32), signed_evidence: { ip_hash: 'x' } });
const month = (n) => ({ month: '2026-11', monthLabel: 'November 2026', visitors: 812, pageviews: 1900, truncated: false, enquiries: 3, topPages: [{ path: '/listings/', views: 402 }], publishes: 2, lastPublishedAt: null, address: 'https://maple.example', siteName: n.company, priorLabel: 'October', priorVisitors: 688, search: { clicks: 64, impressions: 2140, priorClicks: 59, priorImpressions: null }, followed: [{ term: n.work, position: 4.2, priorPosition: 6.1, clicks: 18 }], ai: { month: '2026-11', asked: 10, named: 6, priorNamed: 4, engines: 'Claude', questions: [{ q: `Tell me about ${n.company}.`, named: true }], newlyNamed: null }, reviews: null, health: null, speed: null, maps: { phrase: n.work, size: 1, spacing: 1, ranks: [1], top3: 1, total: 1, priorTop3: null, checkedAt: '2026-11-20T00:00:00Z', others: [{ phrase: n.work, top3: 1, total: 1 }] } });
const health = (n) => ({ kept: true, since_day: '2026-11-01', points: [], now: { day: '2026-12-20', n: 1, critical: 0, warning: 1 }, then: null, since: { day: '2026-12-13', fixed: [], added: [{ title: 'Photos without a description', n: 1, resources: [n.work] }] }, issues: [{ heading: 'google', title: 'Pages without a search description', n: 1, severity: 'warning', resources: [n.work], next_action: 'Write one sentence.' }], headings: [{ key: 'google', title: 'Google can read it', n: 1 }] });
const toolsRow = (n) => ({ id: 'r1', tool: 'site_review', unlocked: true, created_at: '2026-12-20T00:00:00Z', input: { business_name: n.company, url: 'maple.example', city: 'Glendale' }, scores: { overall: 71, pillars: [{ key: 'a', name: 'Speed', score: 71 }] }, findings: { summary: `${n.company} has a good start.`, top_three: [n.work], items: [{ title: n.work, what_we_found: n.work, why_it_matters: 'People leave.', fix: 'Write it.', priority: 'Important' }], tables: [{ title: 'Searches', columns: ['Search', 'Place'], rows: [[n.work, 3]] }] } });
const every = (n) => ({
  invoice: documentPdf('invoice', invoice(n), brand(n), ctx(n)),
  receipt: documentPdf('invoice', paid(n), brand(n), ctx(n)),
  'retainer receipt': documentPdf('charge', { title: n.work, description: 'Retainer charge', amount_cents: 5000, currency: 'usd', status: 'paid', paid_at: '2026-12-21T17:20:00Z', created_at: '2026-12-21T17:20:00Z', charge: true }, brand(n), ctx(n)),
  proposal: documentPdf('proposal', priced(n), brand(n), ctx(n)),
  estimate: documentPdf('estimate', { ...priced(n), number: 7 }, brand(n), ctx(n)),
  agreement: documentPdf('contract', agreement(n), brand(n), ctx(n)),
  'agreement to sign': documentPdf('contract', { ...agreement(n), status: 'sent' }, brand(n), ctx(n)),
  statement: statementPdf({ from: '2026-11-01', to: '2026-12-20', opening: '$0.00', closing: '$975.00', lines: [{ day: '12/20/2026', what: `Invoice: ${n.work}`, ref: '#0013', owed: '$975.00', paid: '', balance: '$975.00' }], who: n.company, studio: { name: n.studio, email: 'hello@studio.example' }, billTo: { name: n.person, company: n.company }, issued: 'Dec 20, 2026' }, brand(n)),
  'monthly report': monthlyPdf(month(n), { studioName: n.studio, siteName: n.company, clientName: n.person, proposal: n.work }),
  'health report': healthPdf(health(n), { studio: { name: n.studio }, site: n.company, address: 'https://maple.example', facts: [], todayIso: '2026-12-20T00:00:00Z' }),
  'free tools report': toolsPdf(publicReport(toolsRow(n)), 'https://tools.example/report/r1'),
});
const PLAIN = { person: 'Nora Winter', company: 'Juniper Floral', studio: 'Brightline Studio', work: 'Website for Juniper Floral' };
const plainDocs = every(PLAIN);

// ═══ 1. a letter with an accent the fonts lack prints as its plain letter, in every PDF ═══
const ACCENTS = {
  Vietnamese: [{ person: 'Nguyễn Thị Hạnh', company: 'Phở Đặng', studio: 'Trần Studio', work: 'Trang web cho Phở Đặng' }, { person: 'Nguyen Thi Hanh', company: 'Pho Dang', studio: 'Tran Studio', work: 'Trang web cho Pho Dang' }],
  Polish: [{ person: 'Łukasz Wójcik', company: 'Żabka Ślusarz', studio: 'Studio Łódź', work: 'Strona dla Żabka' }, { person: 'Lukasz Wójcik', company: 'Zabka Slusarz', studio: 'Studio Lódz', work: 'Strona dla Zabka' }],
  Turkish: [{ person: 'İpek Işık', company: 'Güneş Fırın', studio: 'Çağrı Stüdyo', work: 'Güneş için site' }, { person: 'Ipek Isik', company: 'Günes Firin', studio: 'Çagri Stüdyo', work: 'Günes için site' }],
  'Romanian and Croatian': [{ person: 'Ștefan Țepeș', company: 'Đurđa Šarić', studio: 'Pâine Studio', work: 'Site pentru Đurđa' }, { person: 'Stefan Tepes', company: 'Durda Šaric', studio: 'Pâine Studio', work: 'Site pentru Durda' }],
  'Spanish and Filipino': [{ person: 'José Núñez Dela Peña', company: 'Panadería Niño', studio: 'Estudio Ibáñez', work: '¿Listo! Página para Niño' }, { person: 'José Núñez Dela Peña', company: 'Panadería Niño', studio: 'Estudio Ibáñez', work: '¿Listo! Página para Niño' }],
};
const marks = (u8) => (words(u8).match(/\S*\?\S*/g) || []).slice(0, 4).join(' ');
for (const [name, [typed, printed]] of Object.entries(ACCENTS)) {
  const docs = every(typed);
  const bad = Object.entries(docs).filter(([k, u8]) => count(words(u8), '?') !== count(words(plainDocs[k]), '?'));
  ok(`${name}: no question mark in any of the ${Object.keys(docs).length} PDFs`, bad.length === 0, bad.map(([k, u8]) => `${k}: ${marks(u8)}`).join(' | '));
  const lost = Object.entries(docs).filter(([k, u8]) => [k === 'free tools report' ? printed.company : printed.studio, printed.work].some((s) => !words(u8).toLowerCase().includes(s.toLowerCase())));
  ok(`${name}: the names print whole, in every one`, lost.length === 0, lost.map(([k, u8]) => `${k}: ${words(u8).slice(0, 160)}`).join(' | '));
  ok(`${name}: nothing is said to be left out`, Object.values(docs).every((u8) => !words(u8).includes('(see note)')));
}
{
  const [n, p] = ACCENTS.Vietnamese, docs = every(n);
  ok('an invoice: who it is for, billed to, and what for', ['INVOICE FOR PHO DANG #0013', p.person, p.company, `For ${p.work}`].every((s) => words(docs.invoice).includes(s)), words(docs.invoice));
  ok('a signed agreement: the parties, both signatures and the certificate', [`between ${p.studio} and ${p.person}, owner of ${p.company}.`, 'FOR PHO DANG', `Signed by: ${p.person}`].every((s) => words(docs.agreement).includes(s)) && lines(docs.agreement).some((l) => l.text === p.person && l.size === 15), words(docs.agreement));
  const mark = (name) => lines(documentPdf('invoice', invoice(PLAIN), { name }, ctx(PLAIN)))[0].text;
  eq('a studio’s mark is the first letter of its name, with its accent when the font has it, and none when it can’t be written', [mark('Élan Studio'), mark('Đặng Studio'), mark('šárka'), mark('Արեւ Studio')], ['É', 'D', 'Š', '(see note) Studio']);
}

// ═══ 2. one sign, or a letter and its accents: the same file ═══
{
  const typed = ACCENTS.Vietnamese[0], apart = Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v.normalize('NFD')]));
  ok('the two ways really differ as typed', apart.person !== typed.person && apart.person.length > typed.person.length);
  const a = every(typed), b = every(apart);
  const differ = Object.keys(a).filter((k) => JSON.stringify(lines(a[k])) !== JSON.stringify(lines(b[k])));
  eq('letters typed as one sign or as a letter and its accents print the same, in the same places', differ, []);
  ok('…Spanish too, where the accent stays', words(documentPdf('invoice', invoice(PLAIN), brand({ studio: 'Estudio Iba\u0301n\u0303ez' }), ctx(PLAIN))).includes('Estudio Ibáñez'));
}

// ═══ 3. widths and line breaks count the letters that are printed ═══
{
  for (const [t, p] of [['Nguyễn Thị Hạnh', 'Nguyen Thi Hanh'], ['Łukasz', 'Lukasz'], ['Hồ Chí Minh', 'Ho Chí Minh'], ['No\u200b\u00adbreak', 'Nobreak']]) {
    ok(`width: ${p} is as wide as it prints`, textWidth(t, 'R', 10) === textWidth(p, 'R', 10) && textWidth(t, 'B', 10) === textWidth(p, 'B', 10) && toolsWidth(t, 'F1', 10) === toolsWidth(p, 'F1', 10));
  }
  // Helvetica's own widths for the letters above 127 that aren't a plain letter with an accent (Adobe's metrics, and the Mac's)
  const odd = [['æ', 889, 889], ['Æ', 1000, 1000], ['ø', 611, 611], ['Ø', 778, 778], ['ß', 611, 611], ['œ', 944, 944], ['Œ', 1000, 1000], ['š', 500, 556], ['Š', 667, 667], ['ž', 500, 500], ['Ž', 611, 611], ['Ÿ', 667, 667], ['Ð', 722, 722], ['ð', 556, 611], ['Þ', 667, 667], ['þ', 556, 611]];
  eq('width: the letters with no plain letter of their own have Helvetica’s', odd.map(([ch]) => [ch, Math.round(textWidth(ch, 'R', 1000)), Math.round(textWidth(ch, 'B', 1000))]), odd);
  const long = 'Nguyễn Thị Hạnh và Đặng Văn Bình mở tiệm phở ở Glendale. '.repeat(12);
  const wrapped = wrapText(long, 'R', 10, 200);
  ok('wrap: no line is wider than asked, and every word is there', wrapped.every((l) => textWidth(l, 'R', 10) <= 200) && wrapped.join(' ').includes('Nguyen Thi Hanh và Dang Van Bình mo tiem pho o Glendale.'), wrapped[0]);
  ok('wrap: the same lines as the plain letters give', JSON.stringify(wrapped) === JSON.stringify(wrapText(wrapped.join(' '), 'R', 10, 200)));
  const t = toolsWrap(long, 'F1', 10, 200);
  ok('wrap, free tools report: the same', t.every((l) => toolsWidth(l, 'F1', 10) <= 200) && t.join(' ').includes('Nguyen Thi Hanh'));
  const right = lines(documentPdf('invoice', invoice(PLAIN), { name: 'Trần Studio' }, ctx({ ...PLAIN, company: 'Nguyễn Thị Hạnh' }))).find((l) => l.text.startsWith('INVOICE FOR'));
  ok('a line set to the right edge ends at it', Math.abs(right.x + textWidth('INVOICE FOR NGUYEN THI HANH  #0013', 'B', 9) - 558) < 0.02, JSON.stringify(right));
}

// ═══ 4. signs, spaces, marks and emoji ═══
{
  const say = (s) => { const d = new PdfDoc('x'); d.text(0, 0, s); return lines(d.bytes()).map((l) => l.text).join(''); };
  const both = (s) => { const v = publicReport(toolsRow({ ...PLAIN, work: s })); return lines(toolsPdf(v, 'x')).map((l) => l.text); };
  const cases = [
    ['€5 ™ ® © • … – — “a” ‘b’ «c» ½ ² 5°', '€5 ™ ® © • … – — “a” ‘b’ «c» ½ ² 5°', 'signs the fonts have stay as typed'],
    ['5\u00a0000\u202f€ 9:00\u202fAM\u2009x', '5 000 € 9:00 AM x', 'every kind of space is a space'],
    ['a\u2011b \u2212 5 \u2015 6′ 2″', 'a-b - 5 — 6\' 2"', 'dashes, minus and prime marks'],
    ['Hawaiʻi oʼzbek', 'Hawai‘i o’zbek', 'letters that look like an apostrophe'],
    ['🎉 Launch 🎂 party 🇵🇭 👩‍🍳 now! 🚀', 'Launch party now!', 'emoji go, and leave no gap'],
    ['Thanks 🙏🏽!', 'Thanks!', 'an emoji before an exclamation mark leaves no gap'],
    ['Pages👍Photos', 'Pages Photos', 'an emoji between two words leaves a space'],
    ['✅ Five pages ❌ No shop ✔️ Photos', 'v Five pages × No shop v Photos', 'a tick and a cross keep their meaning'],
    ['\uf0b7 Design ► Build ➢ Photos ♪', '• Design • Build • Photos', 'bullets, Word’s own too, are bullets, and a music note leaves nothing'],
    ['★★★★★ a → b ☑ c', '***** a -> b [x] c', 'stars, arrows and boxes'],
    ['₱500 and 1,000₫, −₩9', 'PHP 500 and 1,000 VND, -KRW 9', 'money signs the fonts lack are written as the currency'],
    ['2⅓ hours, 10⁶ and H₂O, m²', '2 1/3 hours, 10^6 and H2O, m²', 'a fraction or a power never turns into another number'],
    ['a ≠ b, a ≥ 2, ≤ 3', 'a =/= b, a >= 2, <= 3', 'a sign that says “not” keeps its “not”'],
    ['№ 5 ﬁne Ⅳ １２', 'No 5 fine IV 12', 'signs made of plain letters'],
    ['\u200fAlex\u200e \u202bRivera\u202c\ufeff', 'Alex Rivera', 'right-to-left marks print nothing'],
    ['a\tb', 'a b', 'a tab is a space'],
    ['don\u0007t \ud800x', 'dont x', 'control signs and broken halves print nothing'],
  ];
  for (const [typed, want, name] of cases) {
    eq(`signs: ${name}`, say(typed), want);
    ok(`signs: ${name} (free tools report)`, both(typed).includes(want), JSON.stringify(both(typed).slice(-9)));
  }
  eq('the bytes: an emoji is no question mark', winAnsi('a😀b'), [97, 32, 98]);
  // a long run of blanks, or of powers, once took seconds: each of them was tried as the first. Weighed against words of the
  // same length, best of four turns each, so a busy machine slows both
  const size = 20000, plain = 'Łódź jest '.repeat(size / 10);
  for (const [name, long] of [['spaces and tabs', 'a' + ' \t'.repeat(size / 2) + 'ł'], ['brackets, then spaces', '('.repeat(size / 2) + ' '.repeat(size / 2) + 'ł'], ['spaces, then an emoji', 'a' + ' '.repeat(size) + '🌸ł'], ['raised twos', '²'.repeat(size) + 'ł']]) {
    const took = (t) => { const from = performance.now(); printed(t); return performance.now() - from; };
    let a = 1e9, b = 1e9;
    for (let i = 0; i < 4; i++) { a = Math.min(a, took(long)); b = Math.min(b, took(plain)); }
    ok(`${size} of them in a row take about as long as ${size} letters: ${name}`, a < b * 12, `${a.toFixed(1)} ms, and ${b.toFixed(1)} ms for the words`);
  }
  eq('what is printed prints as itself', cases.map(([t]) => say(t)).filter((t) => say(t) !== t), []);
}

// ═══ 5. a name in another alphabet: said once, in plain words, with the page's link ═══
const OTHER = {
  Armenian: { person: 'Արամ Պետրոսյան', company: 'Արարատ', studio: 'Brightline Studio', work: 'Website for Արարատ Bakery' },
  Korean: { person: '김민지', company: '한강 치과', studio: 'Brightline Studio', work: 'Website for 한강' },
  Russian: { person: 'Анна Иванова', company: 'Берёзка', studio: 'Берёзка Studio', work: 'Сайт' },
  Chinese: { person: '王小明', company: '金龍 Dental', studio: 'Brightline Studio', work: 'Website for 金龍' },
  Arabic: { person: 'ليلى حداد', company: 'مخبز الشام', studio: 'Brightline Studio', work: 'Website for \u200fمخبز الشام\u200f' },
  Hebrew: { person: 'דוד לוי', company: 'מאפייה', studio: 'Brightline Studio', work: 'Website for מאפייה' },
  Hindi: { person: 'प्रिया शर्मा', company: 'ताज', studio: 'Brightline Studio', work: 'Website for ताज' },
};
const HAS_PAGE = ['invoice', 'receipt', 'retainer receipt', 'proposal', 'estimate', 'agreement', 'agreement to sign'];
const NOTE = 'Note: this PDF can’t show every alphabet.';
const twice = /\(\s*\(|\)\s*\)|\(see note\)\s*\(see note\)/;   // in one line; and never two lines that are only that
for (const [name, n] of Object.entries(OTHER)) {
  const docs = every(n);
  const bad = Object.entries(docs).filter(([k, u8]) => count(words(u8), '?') !== count(words(plainDocs[k]), '?'));
  ok(`${name}: no question mark in any PDF`, bad.length === 0, bad.map(([k, u8]) => `${k}: ${marks(u8)}`).join(' | '));
  const said = Object.entries(docs).filter(([, u8]) => count(words(u8), NOTE) !== 1 || !words(u8).includes('Where it says (see note), the name or words are in full'));
  ok(`${name}: every PDF says it, once`, said.length === 0, said.map(([k, u8]) => `${k}: ${count(words(u8), NOTE)}`).join(', '));
  const linked = HAS_PAGE.filter((k) => count(words(docs[k]), 'Open the page online') !== 1 || links(docs[k]).filter((u) => u === PAGE).length !== 1);
  ok(`${name}: with the link, on every document that has a page`, linked.length === 0, linked.join(', '));
  const odd = Object.entries(docs).filter(([, u8]) => lines(u8).some((l, i, all) => twice.test(l.text) || (l.text === '(see note)' && (all[i - 1] || {}).text === l.text)));
  ok(`${name}: never a bracket in a bracket, nor the same stand-in twice in a row`, odd.length === 0, odd.map(([k, u8]) => `${k}: ${words(u8).slice(0, 300)}`).join(' | '));
}
{
  const n = OTHER.Armenian, docs = every(n);
  const inv = lines(docs.invoice).map((l) => l.text);
  ok('an invoice: billed to says so, once for the name and the business together, the address as it is', inv[inv.indexOf('BILLED TO') + 1] === '(see note)' && inv[inv.indexOf('BILLED TO') + 2] === '410 Brand Blvd', JSON.stringify(inv));
  ok('…its heading doesn’t say “for” when it can’t say who', inv.includes('INVOICE  #0013') && !words(docs.invoice).includes('INVOICE FOR'), JSON.stringify(inv.slice(0, 5)));
  ok('…and the words round the name stay', inv.includes('Website for (see note) Bakery'));
  ok('no spelling is made up', !/Aram|Petros|Ararat/i.test(Object.values(docs).map(words).join(' ')));
  ok('a signed agreement: signed by, with the note where the page has it as it was signed', words(docs.agreement).includes('Signed by: (see note)') && words(docs.agreement).includes('FOR THE CLIENT') && words(docs.agreement).includes('are in full on the page online, exactly as it was signed.'), words(docs.agreement));
  ok('the note comes after the certificate, not in the middle of the agreement', words(docs.agreement).indexOf(NOTE) > words(docs.agreement).indexOf('Certificate of record'));
  ok('a document with no page of its own says where the name is, and gets no link', links(docs.statement).length === 0 && words(docs.statement).includes('on each invoice’s page online') && words(docs['monthly report']).includes('in the report’s email') && words(docs['health report']).includes('on the Website health page') && words(docs['free tools report']).includes('in the online version below'));
  const none = documentPdf('invoice', invoice(n), brand(n), { ...ctx(n), pageUrl: null });
  ok('an invoice with no page online says only that it can’t be shown', count(words(none), NOTE) === 1 && !words(none).includes('page online') && links(none).join() === 'https://pay.example/inv13', words(none));
  ok('a plain name needs no note', !Object.values(plainDocs).some((u8) => words(u8).includes('Note:') || words(u8).includes('(see note)')));
  const mixed = documentPdf('invoice', { ...invoice(PLAIN), title: 'Aram Petrosyan (Արամ Պետրոսյան)', lines: [{ label: 'улица 12, кв. 5 · 30հատ', qty: 1, amount_cents: 97500 }] }, brand(PLAIN), ctx(PLAIN));
  ok('a name written both ways, and numbers among the words, keep what can be read', words(mixed).includes('Aram Petrosyan (see note)') && words(mixed).includes('(see note) 12, (see note). 5 · 30 (see note)'), words(mixed));
  const only = documentPdf('invoice', { ...invoice(PLAIN), lines: [{ label: '🎂', qty: 1, amount_cents: 97500 }] }, brand(PLAIN), ctx(PLAIN));
  ok('a line that is only an emoji is never an empty line', lines(only).some((l) => l.text === '(see note)') && count(words(only), NOTE) === 1);
}

// ═══ 6. an agreement: what was signed is never touched ═══
{
  const n = ACCENTS.Vietnamese[0];
  const row = Object.freeze({ ...agreement(n), content_hash: 'c0ffee'.padEnd(64, '0'), signed_evidence: Object.freeze({ ip_hash: 'x' }) });
  const before = JSON.stringify(row);
  const file = documentPdf('contract', row, Object.freeze(brand(n)), Object.freeze(ctx(n)));
  ok('drawing the PDF changes nothing in the agreement it is given', JSON.stringify(row) === before);
  ok('the fingerprint printed is the stored one, letter for letter', words(file).includes(`Document fingerprint (SHA-256): ${row.content_hash}`));
  // The fingerprint of these words was worked out outside this code (shasum -a 256 over the raw letters), before it changed
  const body = 'Between Trần Studio and Nguyễn Thị Hạnh, Արամ Պետրոսյան and Łukasz.', terms = { covers: ['p1'] };
  eq('the fingerprint is made from the words as they were typed, every letter, and is the number it was before', await contractHash(body, terms), 'd72e44f00c852c8e3ae7db6c4450b37f7852bd88f8c6a2a7078f51c2e99f4df6');
  ok('…another spelling, or the letters typed another way, is another fingerprint', new Set(await Promise.all([body, body.normalize('NFD'), 'Between Tran Studio and Nguyen Thi Hanh, Արամ Պետրոսյան and Lukasz.'].map((b) => contractHash(b, terms)))).size === 3);
  ok('a signed agreement whose letters lost an accent says the page has every one, with the link', words(file).includes('This PDF can’t show every accent, so some letters are plain here. The page online has it exactly as it was signed.') && links(file).includes(PAGE), words(file));
  ok('…only then, and only on a signed agreement', !words(documentPdf('contract', agreement(ACCENTS['Spanish and Filipino'][0]), brand(PLAIN), ctx(PLAIN))).includes('every accent') && !words(documentPdf('invoice', invoice(n), brand(n), ctx(n))).includes('every accent') && !words(documentPdf('contract', { ...row, status: 'sent' }, brand(n), ctx(n))).includes('every accent'));
  const says = (over, who = {}) => words(documentPdf('contract', { ...agreement(PLAIN), ...over }, brand(PLAIN), { ...ctx(PLAIN), billTo: { ...ctx(PLAIN).billTo, ...who } })).includes('every accent');
  eq('…each thing a signed copy prints counts: the business it was signed for, the title the studio signed with, the email', [says({}), says({}, { company: 'Żabka Ślusarz' }), says({}, { company: '', name: 'Nguyễn Thị Hạnh' }), says({ countersigned_title: 'Właścicielka' }), says({ signer_email: 'łukasz@example.com' })], [false, true, true, true, true]);
}

// ═══ 7. the file's own title, its links and its name ═══
{
  const n = OTHER.Armenian, v = ACCENTS.Vietnamese[0];
  eq('the title a reader shows on its tab has every letter, in any alphabet', [titleOf(documentPdf('invoice', invoice(n), brand(n), ctx(n))), titleOf(documentPdf('contract', agreement(v), brand(v), ctx(v)))], ['Invoice #0013 — Website for Արարատ Bakery', 'Signed agreement — Trang web cho Phở Đặng']);
  const d = new PdfDoc('Invoice #0013'); d.link(0, 0, 10, 10, 'https://maple.example/đặng?n=é%20');
  ok('a plain title is still written plainly, and a link with such letters still opens', raw(d.bytes()).includes('/Title (Invoice #0013)') && links(d.bytes()).join() === 'https://maple.example/%C4%91%E1%BA%B7ng?n=%C3%A9%20', links(d.bytes()).join());
  eq('the file’s name keeps its letters, plain', [pdfFileName('proposal', { title: 'Site for Đặng & Łukasz' }), reportFileName('Phở Đặng', 'November 2026'), toolsFileName('Nguyễn Bakery', 'Site Review')], ['Proposal-Site-for-Dang-Lukasz.pdf', 'Pho-Dang-November-2026.pdf', 'Nguyen-Bakery-Site-Review.pdf']);
  eq('…and names as before for the rest', [pdfFileName('invoice', { number: 13 }), pdfFileName('proposal', { title: 'Website refresh' }), reportFileName('Maple & Main Realty', 'October 2026'), reportFileName('Արարատ', 'October 2026'), toolsFileName('Cedar & Core', 'Site Review'), toolsFileName(null, 'Site Review')], ['Invoice-0013.pdf', 'Proposal-Website-refresh.pdf', 'Maple-and-Main-Realty-October-2026.pdf', 'Website-October-2026.pdf', 'Cedar-Core-Site-Review.pdf', 'Your-Site-Review.pdf']);
}

// ═══ 8. the real routes hand each PDF its own page, so the link opens the right one ═══
{
  const S = await import(`${P}/routes/sales.ts`);
  const { readDocToken } = await import(`${P}/lib/documents.ts`);
  const { docContextFor } = await import(`${P}/lib/doc_context.ts`);
  const { handleDisputeProof } = await import(`${P}/routes/dispute_proof.ts`);
  const id = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000412`;
  const [SITE, CLIENT, DEAL, WHO, INV, CON, BACK] = [1, 2, 3, 4, 5, 6, 7].map(id);
  const body = 'This agreement is between Brightline Studio and Արամ Պետրոսյան, for Nguyễn Thị Hạnh.', hash = await contractHash(body, null);
  const sent = { id: CON, site_id: SITE, deal_id: DEAL, title: 'Service agreement', body, content_hash: hash, status: 'sent', sent_at: '2026-12-19T18:00:00Z', created_at: '2026-12-19T18:00:00Z', signed_at: null, signer_name: null, signer_email: null, signed_evidence: null, deleted_at: null };
  const world = () => {
    db.reset({
      presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', template_slug: 'studio', template_version: '1.0.0' }],
      clients: [{ id: CLIENT, email: 'owner@studio.example', tenant_id: 'tenant-1', name: 'Brightline' }],
      presence_entitlements: [{ client_id: CLIENT, product: 'presence', plan: 'presence', status: 'active' }],
      presence_identity: [{ site_id: SITE, business_name: 'Brightline Studio', email: 'hello@studio.example', phone: '' }],
      presence_contacts: [{ id: WHO, site_id: SITE, name: 'Արամ Պետրոսյան', company: 'Արարատ', email: 'aram@client.example', phone: '', notes: '', address: {}, deleted_at: null }],
      presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website', stage: 'contract', contact_id: WHO, converted_client_id: null, converted_site_id: null, created_project_id: null, next_step: null, next_step_at: null, deleted_at: null }],
      presence_invoices: [{ ...invoice(OTHER.Armenian), id: INV, site_id: SITE, deal_id: DEAL, description: 'Website', purpose: 'service', stripe_payment_link_id: 'plink_13', processing_since: null, paid_at: null, paid_method: '', paid_note: '', payment_for: null, first_viewed_at: null, deleted_at: null }],
      presence_contracts: [{ ...sent }], presence_deal_events: [], presence_projects: [], presence_proposals: [],
      presence_money_returns: [{ id: BACK, site_id: SITE, invoice_id: INV, deal_id: null, kind: 'dispute', applies_to: 'invoice', stripe_id: 'du_1', amount_cents: 97500, due_by: null, status: 'open' }],
    });
    db.fail.add('rpc/rate_hit');   // the limiter fails open
    mail.length = 0;
  };
  /** The page a PDF's note links to: its token, read with the server's own key. */
  const pageOf = async (u8) => { const u = links(u8).find((x) => x.startsWith('https://app.example/doc.html?t=')); return u ? await readDocToken(new URL(u).searchParams.get('t'), S.linkSecret()) : null; };
  const sameDoc = (t, k, docId) => !!t && t.k === k && t.id === docId && t.site_id === SITE;
  const attached = (m) => Uint8Array.from(atob(m.attachments[0].content), (c) => c.charCodeAt(0));

  world();
  const tok = await S.signSalesToken({ t: 'doc', k: 'invoice', id: INV, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
  const r = await S.handleSalesDocument(new Request(`https://example.supabase.co/functions/v1/presence/sales/doc/${tok}?format=pdf`), tok, {});
  const got = new Uint8Array(await r.arrayBuffer());
  ok('Download PDF on an invoice’s page: the note links back to that very page', r.status === 200 && count(words(got), NOTE) === 1 && links(got).includes(`https://app.example/doc.html?t=${encodeURIComponent(tok)}`), `${r.status} ${links(got)}`);
  const html = await (await S.handleSalesDocument(new Request(`https://example.supabase.co/functions/v1/presence/sales/doc/${tok}`), tok, {})).text();
  ok('…and that page has every name in full', html.includes('Արամ Պետրոսյան') && html.includes('Արարատ') && !html.includes('(see note)'));

  await S.emailInvoice(SITE, DEAL, 'Website', 'https://pay.example/inv13', 97500, INV);
  const inv = attached(mail[0]), t1 = await pageOf(inv);
  ok('an emailed invoice’s PDF: its note opens that invoice, and counts as the client opening it', count(words(inv), NOTE) === 1 && sameDoc(t1, 'invoice', INV) && t1.e === 1, JSON.stringify(t1));

  world();
  const sign = await S.signSalesToken({ t: 'contract', id: CON, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
  const signed = await S.handleSalesContractSign(new Request('https://x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: sign, signer_name: 'Արամ Պետրոսյան', signer_email: 'aram@client.example', presented_hash: hash }) }), CON, {});
  const copy = mail.find((m) => /Your signed copy/.test(m.subject)), row = db.tables.presence_contracts[0];
  ok('signing with a name in another alphabet: stored as typed, and the fingerprint is the one it was sent with', signed.status === 200 && row.status === 'signed' && row.signer_name === 'Արամ Պետրոսյան' && row.body === body && row.content_hash === hash && await contractHash(row.body, null) === hash, `${signed.status} ${JSON.stringify(row)}`);
  const cpdf = copy ? attached(copy) : new Uint8Array();
  ok('…the signed copy’s PDF says where the name is, with a link to that agreement, and prints that fingerprint', count(words(cpdf), NOTE) === 1 && sameDoc(await pageOf(cpdf), 'contract', CON) && words(cpdf).includes(hash), words(cpdf));

  for (const [k, row0] of [['charge', { id: CON, deal_id: DEAL }], ['proposal', { id: CON, deal_id: DEAL }], ['estimate', { id: CON, deal_id: DEAL }]]) {
    ok(`every other document’s PDF gets its page too: ${k}`, sameDoc(await readDocToken(new URL((await docContextFor(SITE, k, row0)).pageUrl).searchParams.get('t'), S.linkSecret()), k, CON));
  }
  const owner = { kind: 'client', userId: 'u1', email: 'owner@studio.example', tenantId: 'tenant-1', role: 'client', jwt: 'jwt', requestId: 't' };
  const zip = await handleDisputeProof(new Request('https://x'), db.tables.presence_sites[0], owner, BACK, {});
  const all = raw(new Uint8Array(await zip.arrayBuffer())), pack = new TextEncoder().encode(all.slice(all.indexOf('%PDF-1.4')));
  const t2 = await pageOf(pack);
  ok('the pack for a bank: its link opens the invoice, and opening it there isn’t the client opening it', zip.status === 200 && sameDoc(t2, 'invoice', INV) && t2.e === undefined, `${zip.status} ${JSON.stringify(t2)}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
