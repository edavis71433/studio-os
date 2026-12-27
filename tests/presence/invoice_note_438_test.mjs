// ── Sales 438: a note on the invoice reaches the client as a note ───────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/invoice_note_438_test.mjs
// "Note on the invoice" (“Thank you for choosing us”) was on no paper and no PDF. It was kept where the server keeps its own
// name for the work, so Stripe's page asked $500 for "Thank you for choosing us". Now it is printed under the lines, and that
// page says the invoice's title. The hard half is Stripe's rule: the same key is refused with other words, and a new key makes
// a second link. So a link made under the note's words is handed back, never made again. Every name here is made up.
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_438'); Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-22T20:00:00Z', { ticking: true });
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const jres = (b, s = 200, headers = {}) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json', ...headers } });
let byKey = {}, off = [], n = 0, saveFails = false; const names = {}, inner = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(typeof input === 'string' ? input : input.url), u = new URL(url);
  if (u.hostname === 'api.resend.com') return jres({ id: 'm' });
  if (u.pathname.endsWith('/rpc/rate_hit')) return jres(true);
  if (saveFails && init.method === 'PATCH' && url.includes('/presence_invoices?') && String(init.body).includes('stripe_payment_link_id":"plink')) return jres({ message: 'timeout' }, 500);
  if (u.hostname !== 'api.stripe.com') return inner(input, init);
  const body = String(init.body || ''), p = new URLSearchParams(body), path = u.pathname.replace('/v1/', ''), key = new Headers(init.headers).get('idempotency-key') || '';
  if (path.startsWith('payment_links/')) { const id = path.split('/')[1], on = p.get('active') === 'true'; off = off.filter((x) => x !== id); if (!on) off.push(id); return jres({ id, active: on }); }
  // Stripe's own rule: the same key answers the same thing, and is refused with other details
  if (byKey[key]) return byKey[key].body === body ? jres(byKey[key].answer, 200, { 'Idempotent-Replayed': 'true' }) : jres({ error: { type: 'idempotency_error', message: 'Keys for idempotent requests can only be used with the same parameters they were first used with.' } }, 400);
  const id = (path === 'prices' ? 'price_' : 'plink_') + (++n), answer = path === 'prices' ? { id } : { id, url: 'https://pay.example/' + n };
  if (path === 'prices') names[id] = { name: p.get('product_data[name]'), cents: Number(p.get('unit_amount')) }; else answer.price = p.get('line_items[0][price]');
  byKey[key] = { body, answer };
  return jres(answer);
};
let pass = 0, fail = 0;
const ok = (t, c, note = '') => { if (c) { pass++; console.log('PASS ', t); } else { fail++; console.log('FAIL ', t, typeof note === 'string' ? note : JSON.stringify(note)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const P = '../../supabase/functions/presence';
const [S, CH, LIST, D, PDF, ST, LC, SAMPLE] = await Promise.all(['routes/sales', 'routes/invoice_changes', 'routes/invoices_list', 'lib/documents', 'lib/doc_pdf', 'commerce/stripe', 'commerce/lifecycle', 'lib/sample_invoice'].map((x) => import(`${P}/${x}.ts`)));
const SITE = '11111111-1111-4111-8111-111111111111', DEAL = 'dddddddd-0000-4000-8000-000000000001', PERSON = 'eeeeeeee-0000-4000-8000-000000000001', INV = 'ffffffff-0000-4000-8000-000000000001';
const WORK = 'A new website for Corner Café', THANKS = 'Thank you for choosing us';
const site = { id: SITE, client_id: 'c0000000-0000-4000-8000-000000000001' }, me = { kind: 'staff', userId: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@studio.test', jwt: 'j', requestId: 't' };
const PROP = { id: 'abababab-0000-4000-8000-000000000001', site_id: SITE, deal_id: DEAL, title: WORK, status: 'sent', page: null, line_items: [{ label: 'Website', qty: 1, unit_cents: 500000 }], created_at: '2026-12-01T00:00:00Z', deleted_at: null };
const stored = (over = {}) => ({ id: INV, site_id: SITE, deal_id: DEAL, title: 'Balance at launch', description: 'Balance at launch', number: 12, amount_cents: 50000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: null, stripe_payment_link_id: null, link_gen: 0, first_sent_at: null, processing_since: null, payment_for: null, lines: null, late_fee_cents: 0, late_fee_waived_at: null, refunded_cents: 0, due_date: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over });
const seed = (invoices = [], over = {}) => { off = []; byKey = {}; saveFails = false; db.reset({
  presence_sites: [{ ...site }], presence_settings: [{ site_id: SITE }], presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Corner Café, likes to haggle', stage: 'won', contact_id: PERSON, converted_client_id: null, deleted_at: null }],
  presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Sam Lee', email: 'sam@client.test', deleted_at: null }],
  presence_invoices: invoices, presence_proposals: [{ ...PROP }], presence_contracts: [], presence_customer_costs: [], presence_money_returns: [], presence_recurring_invoices: [], presence_estimates: [], presence_deal_events: [], presence_plan_notices: [], presence_locations: [], clients: [], ...over }); };
const call = async (fn, id, b, method = 'POST') => { const r = await fn(new Request('https://fn.test/x?today=2026-12-22', { method, ...(b ? { body: JSON.stringify(b) } : {}) }), site, me, id, {}); return { status: r.status, body: await r.json() }; };
const bill = (b) => call(S.handleSalesInvoice, DEAL, b), send = () => call(S.handleSalesInvoiceSend, INV, {}), change = (b) => call(CH.handleInvoiceEdit, INV, { resend: false, ...b }, 'PATCH');
const row = (id = INV) => db.tables.presence_invoices.find((i) => i.id === id), only = () => db.tables.presence_invoices[0];
/** The links Stripe holds that still take money: what each is for and how much. */
const links = () => Object.values(byKey).filter((x) => x.answer.url && !off.includes(x.answer.id)).map((x) => ({ id: x.answer.id, ...names[x.answer.price] }));

// ── 1. the paper and its PDF ──
const paper = (v, ctx = {}) => D.renderInvoiceDocument(v, { name: 'Bright Studio', accent: '#5b3fa0' }, { forWhat: WORK, ...ctx });
const text = (html) => html.replace(/<(style|script)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '|').replace(/\s*\|[\s|]*/g, '|');
const pdf = (v, ctx = {}) => new TextDecoder().decode(PDF.invoicePdf(v, { name: 'Bright Studio', accent: '#5b3fa0' }, { forWhat: WORK, ...ctx }));
const LINES = [{ label: 'Design', qty: 1, amount_cents: 30000 }, { label: 'Photos', qty: 2, amount_cents: 20000 }];
const NOTED = stored({ description: THANKS, lines: LINES });
ok('the paper prints a typed note under the lines, before what happens next', /\|Photos\|2\|\$200\.00\|Amount due\|\$500\.00\|Note\|Thank you for choosing us\|Payment is processed securely/.test(text(paper(NOTED))), text(paper(NOTED)).slice(0, 900));
ok('…once, and never as one of the lines', paper(NOTED).split(THANKS).length === 2);
ok('its PDF prints it under the lines too', (() => { const t = pdf(NOTED), a = t.indexOf('Photos'), b = t.indexOf(THANKS); return a > 0 && b > a && /\(Note\)/.test(t); })());
ok('…on a paid one (its receipt) and a voided one as well', [{ status: 'paid', paid_at: '2026-12-10T10:00:00Z' }, { status: 'void' }].every((o) => text(paper({ ...NOTED, ...o })).includes('|Note|' + THANKS) && pdf({ ...NOTED, ...o }).includes(THANKS)));
{ const bad = paper(stored({ description: '<img src=x onerror=alert(1)> & "you"', lines: LINES }));
  ok('a note is escaped, never drawn as part of the page', !bad.includes('<img src=x') && bad.includes('&lt;img src=x onerror=alert(1)&gt; &amp;'), bad.slice(bad.indexOf('Note</div>'), bad.indexOf('Note</div>') + 160)); }
const quiet = (v, ctx) => !/\|Note\|/.test(text(paper(v, ctx))) && !/\(Note\)/.test(pdf(v, ctx));
for (const [what, over, ctx] of [
  ['nothing typed: the title', { description: 'Balance at launch' }],
  ['…with the work’s name after it', { description: `Balance at launch — ${WORK}` }],
  ['…with the deal’s own title after it, as invoices were named until Nov 30', { description: 'Balance at launch — Corner Café, likes to haggle' }],
  ['…a title nobody typed', { title: 'December', description: 'Balance' }], ['…and that with the work’s name', { title: 'December', description: `Deposit — ${WORK}` }],
  ['…the title it had before it was changed, with the work’s name', { title: 'December', description: `Launch balance — ${WORK}` }],
  ['a note that only repeats a line', { description: 'Design' }],
  ['no words at all', { description: '' }], ['…or none stored', { description: null }],
]) ok(`no note is printed for ${what}`, quiet(stored({ lines: LINES, ...over }), ctx), text(paper(stored({ lines: LINES, ...over }), ctx)).slice(0, 700));
for (const [what, v, line] of [
  ['the server’s own words are its line', stored({ description: `Balance at launch — ${WORK}` }), `Balance at launch — ${WORK}`],
  ['a note typed before today is its line', stored({ description: 'Homepage, first half' }), 'Homepage, first half'],
  ['with neither, its title is', stored({ description: '' }), 'Balance at launch'],
  ['one with a late fee added since keeps both lines', stored({ description: 'Homepage, first half', amount_cents: 52500, late_fee_cents: 2500, lines: [{ label: 'Homepage, first half', qty: 1, amount_cents: 50000 }, { label: 'Late fee (added 2026-12-20)', qty: 1, amount_cents: 2500 }] }), 'Homepage, first half'],
]) ok(`an older invoice with no lines reads as it did: ${what}`, text(paper(v)).includes(`|Description|Qty|Amount|${line}|$500.00|`) && quiet(v), text(paper(v)).slice(0, 700));
ok('the studio’s test invoice to itself prints no stray note', quiet(SAMPLE.sampleInvoice('2026-12-22T20:00:00Z')));
{ // As a client's link reads it, with what the server reads around it. The words kept with an older invoice can end in the
  // deal's own title (lib/older_words.ts)
  const { docContextFor } = await import(`${P}/lib/doc_context.ts`), PRIVATE = 'Corner Café, likes to haggle';
  const opened = async (over, around) => { seed([stored(over)], around); const v = await S.docRow('invoice', INV, SITE), ctx = await docContextFor(SITE, 'invoice', v); return [text(paper(v, ctx)), pdf(v, ctx)]; };
  const none = (docs) => docs.every((x) => !x.includes('haggle')) && !/\|Note\|/.test(docs[0]) && !/\(Note\)/.test(docs[1]);
  let docs = await opened({ title: 'Final balance', description: `Balance at launch — ${PRIVATE}`, lines: LINES });
  ok('an older invoice with lines, its title changed since: the deal’s own title is not printed as a note', none(docs), docs[0].slice(0, 700));
  docs = await opened({ title: 'December care', description: `December care — ${PRIVATE}` });
  ok('an older one for one plain amount: its line says the work as the client knows it', none(docs) && docs[0].includes(`|December care — ${WORK}|$500.00|`), docs[0].slice(0, 700));
  docs = await opened({ title: 'December care', description: `December care — ${PRIVATE}` }, { presence_proposals: [] });
  ok('…or its title alone when the work has no name for them', none(docs) && docs[0].includes('|December care|$500.00|'), docs[0].slice(0, 700));
  // until this item a title changed with Change left the one before it in those words: over lines it would print as a note
  const renamed = { presence_deal_events: [{ id: 'abababab-0000-4000-8000-000000000009', site_id: SITE, deal_id: DEAL, kind: 'invoice_changed', actor: 'owner', detail: { invoice_id: INV, changes: [{ field: 'title', from: 'Balance at launch', to: 'Final balance' }] }, created_at: '2026-12-10T00:00:00Z' }], presence_proposals: [] };
  for (const [what, description] of [['with no name for the work', 'Balance at launch'], ['with the title its deal had until it was renamed', 'Balance at launch — Corner Café, asks for a discount']]) {
    docs = await opened({ title: 'Final balance', description, lines: LINES }, renamed);
    ok(`an older invoice with lines, its title changed before today, ${what}: the title before is no note`, none(docs) && docs.every((x) => !x.includes('Balance at launch') && !x.includes('discount')), docs[0].slice(0, 700));
  }
  docs = await opened({ title: 'Final balance', description: THANKS, lines: LINES }, renamed);
  ok('…and a note somebody typed on one like it still prints', docs[0].includes(`|Note|${THANKS}|`) && docs[1].includes(THANKS), docs[0].slice(0, 700));
  const other = structuredClone(renamed); other.presence_deal_events[0].detail.invoice_id = 'ffffffff-0000-4000-8000-000000000099';
  docs = await opened({ title: 'Final balance', description: 'Balance at launch', lines: LINES }, other);
  ok('…so do words that were only another invoice’s title', docs[0].includes('|Note|Balance at launch|'), docs[0].slice(0, 700));
  const later = structuredClone(renamed); later.presence_deal_events[0].created_at = '2027-03-10T00:00:00Z';
  docs = await opened({ title: 'Final balance', description: 'Balance at launch — see you on Monday', lines: LINES }, later);
  ok('…and a note that begins like a title changed since then: that change took its words along, so these were typed', docs[0].includes('|Note|Balance at launch — see you on Monday|'), docs[0].slice(0, 700));
  docs = await opened({ title: 'Final balance', description: 'Thank you — it was a joy', lines: LINES });
  ok('…and a note somebody typed is on both, a dash in it or not', docs.every((x) => x.includes('it was a joy')) && docs[0].includes('|Note|Thank you — it was a joy|'), docs[0].slice(0, 700));
  const FEE = { label: 'Late fee (added 2026-12-20)', qty: 1, amount_cents: 2500 }, late = { title: 'December care', amount_cents: 52500, late_fee_cents: 2500, lines: [{ label: `December care — ${PRIVATE}`, qty: 1, amount_cents: 50000 }, FEE] };
  for (const [what, description] of [['', `December care — ${PRIVATE}`], [', a note typed on it since', THANKS]]) {
    docs = await opened({ ...late, description });
    ok(`an older one with a late fee${what}: the line the fee wrote says it too`, docs.every((x) => !x.includes('haggle')) && docs[0].includes(`|December care — ${WORK}|$500.00|Late fee (added 2026-12-20)|$25.00|`) && docs[0].includes('|Note|') === !!what, docs[0].slice(0, 700));
  }
  seed([stored({ ...late, description: `December care — ${PRIVATE}` })]); await call(CH.handleInvoiceEdit, INV, { resend: false, title: 'Care, last month of the year' }, 'PATCH');
  { const v = await S.docRow('invoice', INV, SITE), ctx = await docContextFor(SITE, 'invoice', v); docs = [text(paper(v, ctx)), pdf(v, ctx)]; }
  ok('…and its title changed after the fee: that line still never says the deal’s own title', docs.every((x) => !x.includes('haggle')) && docs[0].includes(`— ${WORK}|$500.00|Late fee (added 2026-12-20)|$25.00|`), docs[0].slice(0, 700));
  // made with the tax tick on the deal's page before this item: its one line is the deal's own title
  const ticked = { title: 'Invoice', amount_cents: 54750, lines: [{ label: PRIVATE, qty: 1, amount_cents: 50000, taxed: true }, { label: 'Tax (9.5%)', qty: 1, amount_cents: 4750, tax_pct: 9.5 }] };
  docs = await opened({ ...ticked, description: `Invoice — ${WORK}` });
  ok('an older invoice with tax, made on the deal’s page: its line says the client’s name for the work, never the deal’s own title', docs.every((x) => !x.includes('haggle')) && docs[0].includes(`|Invoice — ${WORK}|$500.00|Tax (9.5%)|$47.50|`), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, description: 'Invoice' }, { presence_proposals: [] });
  ok('…or “Invoice” alone, with no proposal, as a new one does', docs.every((x) => !x.includes('haggle')) && docs[0].includes('|Invoice|$500.00|Tax (9.5%)|$47.50|'), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, title: 'December', description: 'Invoice', amount_cents: 57250, late_fee_cents: 2500, lines: [...ticked.lines, { label: 'Late fee (added 2026-12-20)', qty: 1, amount_cents: 2500 }] });
  ok('…also with its title changed since, and a late fee under it', docs.every((x) => !x.includes('haggle')) && docs[0].includes(`|December — ${WORK}|$500.00|Tax (9.5%)|$47.50|Late fee (added 2026-12-20)|$25.00|`), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, description: 'Invoice', lines: [{ ...ticked.lines[0], label: 'Two days of photos', unit_cents: 50000 }, ticked.lines[1]] });
  ok('…and a line somebody typed there stays as they typed it', docs[0].includes('|Two days of photos|$500.00|'), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, description: `Invoice — ${WORK}`, created_at: '2027-03-10T00:00:00Z' });
  ok('…and on one made since then the line is as it was typed: the server writes no such line any more', docs[0].includes(`|${PRIVATE}|$500.00|Tax (9.5%)|$47.50|`), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, title: PRIVATE, description: PRIVATE }, { presence_proposals: [] });
  ok('…and so does one that is the title they gave the invoice too', docs[0].includes(`|${PRIVATE}|$500.00|Tax (9.5%)|`), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, title: 'Final balance', description: 'Final balance', lines: [{ ...ticked.lines[0], unit_cents: 50000 }, ticked.lines[1]] }, { presence_proposals: [] });
  ok('…and one with tax that somebody typed in a form, in the same words as the deal’s title: a form keeps its price each', docs[0].includes(`|${PRIVATE}|$500.00|Tax (9.5%)|`), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, description: `Invoice — ${WORK}`, amount_cents: 56750, lines: [ticked.lines[0], { label: 'Cost: Fonts', qty: 1, amount_cents: 2000 }, ticked.lines[1]] });
  ok('…with a cost that rode along: the tick’s line says it too, the cost its own words', docs.every((x) => !x.includes('haggle')) && docs[0].includes(`|Invoice — ${WORK}|$500.00|Cost: Fonts|$20.00|Tax (9.5%)|$47.50|`), docs[0].slice(0, 700));
  docs = await opened({ ...ticked, description: 'Invoice', lines: [{ ...ticked.lines[0], label: 'Corner Café, asks for a discount' }, ticked.lines[1]] });
  ok('…its deal renamed since: nor the title it had then', docs.every((x) => !x.includes('discount')) && docs[0].includes(`|Invoice — ${WORK}|$500.00|`), docs[0].slice(0, 700));
  for (const [what, b, line] of [['its amount', { amount_cents: 65700, tax_pct: 9.5, lines: [{ label: PRIVATE, qty: 1, unit_cents: 60000, amount_cents: 60000, taxed: true }] }, '|Invoice|$600.00|Tax (9.5%)|$57.00|'], ['its tax taken off', { amount_cents: 50000, lines: [{ label: PRIVATE, qty: 1, unit_cents: 50000, amount_cents: 50000, taxed: false }] }, '|Invoice|$500.00|Amount due|']]) {
    seed([stored({ ...ticked, description: 'Invoice' })], { presence_proposals: [] }); await change(b);
    const v = await S.docRow('invoice', INV, SITE), t = text(paper(v, await docContextFor(SITE, 'invoice', v)));
    ok(`…${what} changed in the form since, which showed that line: the same`, !t.includes('haggle') && t.includes(line), t.slice(0, 700));
  }
  // the deal renamed after that change: the history still has the line as the tick wrote it
  for (const [what, all] of [
    ['its amount changed', [{ amount_cents: 65700, tax_pct: 9.5, lines: [{ label: PRIVATE, qty: 1, unit_cents: 60000, amount_cents: 60000, taxed: true }] }]],
    ['its tax taken off, then its title changed', [{ amount_cents: 50000, lines: [{ label: PRIVATE, qty: 1, unit_cents: 50000, amount_cents: 50000, taxed: false }] }, { title: 'December' }]],
    ['a line added', [{ amount_cents: 76650, tax_pct: 9.5, lines: [{ label: PRIVATE, qty: 1, unit_cents: 50000, amount_cents: 50000, taxed: true }, { label: 'Prints', qty: 1, unit_cents: 20000, amount_cents: 20000, taxed: true }] }]],
  ]) {
    seed([stored({ ...ticked, description: `Invoice — ${WORK}` })]); for (const b of all) await change(b);
    db.tables.presence_deals.forEach((d) => { d.title = 'Another title'; });
    const v = await S.docRow('invoice', INV, SITE), t = text(paper(v, await docContextFor(SITE, 'invoice', v)));
    ok(`…${what}, and the deal renamed since: nor the title it had then`, !t.includes('haggle') && t.includes(`|Amount|${all[1] ? 'December' : 'Invoice'} — ${WORK}|`) && (all.length > 1 || !all[0].lines[1] || t.includes('|Prints|$200.00|')), t.slice(0, 700));
  }
  // + Create sends its lines without a price each, as that tick did: what is typed there is the client's to read, now and
  // after the title is changed
  const TAX = { presence_settings: [{ site_id: SITE, invoice_tax_rate: 9.5 }] }, prints = { label: 'Prints', qty: 1, amount_cents: 20000, taxed: true };
  for (const [what, title, first, more, line] of [
    ['two lines', 'Photo day', { label: 'Photo day', taxed: true }, [prints], 'Photo day|$300.00|Prints|$200.00|Tax (9.5%)|$47.50|'],
    ['What for left empty and a line under it', undefined, { label: 'Invoice' }, [prints], 'Invoice|$300.00|Prints|$200.00|Tax (9.5%)|$19.00|'],
    ['one line', 'Photo day', { label: 'Photo day', taxed: true }, [], 'Photo day|$300.00|Tax (9.5%)|$28.50|'],
  ]) {
    seed([], TAX); await bill({ title, tax_pct: 9.5, amount_cents: 30000 + more.length * 20000, lines: [{ qty: 1, amount_cents: 30000, ...first }, ...more] });
    const read = async () => { const v = await S.docRow('invoice', only().id, SITE); return text(paper(v, await docContextFor(SITE, 'invoice', v))); };
    const t = await read(); await call(CH.handleInvoiceEdit, only().id, { resend: false, title: 'December' }, 'PATCH');
    const t2 = await read(), then = more.length ? line : line.replace('Photo day', 'December');   // one line that is the title follows it (sales item 405)
    ok(`an invoice with tax made in + Create, ${what}: every line as it was typed`, t.includes('|Amount|' + line), t.slice(0, 700));
    ok('…and with its title changed since', t2.includes('|December|') && t2.includes('|Amount|' + then), t2.slice(0, 700));
  }
  seed([], TAX); await bill({ title: 'Photo day', tax_pct: 9.5, amount_cents: 50000, lines: [{ label: 'Photo day', qty: 1, amount_cents: 30000, taxed: true }, { label: 'Cost: travel', qty: 1, amount_cents: 20000, taxed: true }] });
  await call(CH.handleInvoiceEdit, only().id, { resend: false, title: 'Invoice' }, 'PATCH');
  { const v = await S.docRow('invoice', only().id, SITE), t = text(paper(v, await docContextFor(SITE, 'invoice', v)));
    ok('…also when it is called Invoice only since: the tick’s was made as that', t.includes('|Amount|Photo day|$300.00|Cost: travel|$200.00|'), t.slice(0, 700)); }
  docs = await opened({ title: 'December', description: 'December', amount_cents: 34850, lines: [{ label: 'Photo day', qty: 1, amount_cents: 30000, taxed: true }, { label: 'Cost: Fonts', qty: 1, amount_cents: 2000 }, { label: 'Tax (9.5%)', qty: 1, amount_cents: 2850, tax_pct: 9.5 }] },
    { presence_deal_events: [{ ...renamed.presence_deal_events[0], detail: { invoice_id: INV, changes: [{ field: 'title', from: 'Photo day', to: 'December' }] } }] });
  ok('…a cost that rode along, too', docs[0].includes('|Photo day|$300.00|Cost: Fonts|$20.00|'), docs[0].slice(0, 700));
  // words typed in Title, then moved to the note: the history has them as both
  seed([stored({ title: THANKS, description: `${THANKS} — ${WORK}` })]); await change({ title: 'Balance at launch', description: THANKS });
  { const v = await S.docRow('invoice', INV, SITE), t = text(paper(v, await docContextFor(SITE, 'invoice', v)));
    ok('a note that says what the title said until then, typed as one: it prints', t.includes(`|Balance at launch|$500.00|`) && t.includes(`|Note|${THANKS}|`), t.slice(0, 700)); }
  docs = await opened({ title: 'Balance at launch', description: 'Balance at launch', lines: [{ label: 'Photos — Corner Café, likes to haggle', qty: 1, amount_cents: 50000 }] });
  ok('a line somebody typed stays as they typed it', docs[0].includes('|Photos — Corner Café, likes to haggle|$500.00|'), docs[0].slice(0, 700));
  const up = globalThis.fetch; globalThis.fetch = (u, i) => (/\/presence_deals\?.*select=title&/.test(String(u)) ? Promise.reject(new DOMException('timed out', 'TimeoutError')) : up(u, i));
  docs = await opened({ title: 'December care', description: 'December care — ' + WORK }).catch((e) => [String(e), '']); globalThis.fetch = up;
  ok('the deal can’t be read just then: the paper is still made', docs[0].includes(`|December care — ${WORK}|$500.00|`), docs[0].slice(0, 300));
  globalThis.fetch = (u, i) => (/\/presence_deals\?.*select=title&/.test(String(u)) ? Promise.reject(new DOMException('timed out', 'TimeoutError')) : up(u, i));
  docs = await opened({ title: 'December care', description: `December care — ${PRIVATE}` }).catch((e) => [String(e), '']); globalThis.fetch = up;
  ok('…and doesn’t say a title nobody could check', none(docs) && docs[0].includes(`|December care — ${WORK}|$500.00|`), docs[0].slice(0, 300));
  globalThis.fetch = (u, i) => (/\/presence_deals\?.*select=title&/.test(String(u)) ? Promise.reject(new DOMException('timed out', 'TimeoutError')) : up(u, i));
  docs = await opened({ ...ticked, description: `Invoice — ${WORK}` }).catch((e) => [String(e), '']); globalThis.fetch = up;
  ok('…nor on the line the tax tick wrote', docs.every((x) => !x.includes('haggle')) && docs[0].includes(`|Invoice — ${WORK}|$500.00|Tax (9.5%)|`), docs[0].slice(0, 700)); }

// ── 2. a new invoice ──
seed(); let r = await bill({ amount_cents: 50000, title: 'Balance at launch', description: THANKS });
ok('a note typed on a new invoice: Stripe’s page asks $500 for its title and the work, never for the note', r.status === 201 && same(links().map((l) => [l.name, l.cents]), [[`Balance at launch — ${WORK}`, 50000]]), [r.status, links()]);
ok('…the invoice keeps the note, and its line is its title', only().description === THANKS && same(only().lines, [{ label: 'Balance at launch', qty: 1, amount_cents: 50000 }]), only());
ok('…so its paper has both', /\|Balance at launch\|\$500\.00\|Amount due\|\$500\.00\|Note\|Thank you for choosing us\|/.test(text(paper(only()))), text(paper(only())).slice(0, 700));
seed([], { presence_proposals: [] }); r = await bill({ amount_cents: 50000, purpose: 'deposit', title: 'Deposit', description: THANKS });
ok('…a deposit, for work with no name of its own yet: "Deposit"', same(links().map((l) => l.name), ['Deposit']) && only().lines?.[0]?.label === 'Deposit', [links(), only().lines]);
seed(); r = await bill({ amount_cents: 50000, title: 'Balance at launch', description: THANKS, lines: LINES });
ok('…with lines typed too, they stay as they are', same(only().lines?.map((l) => l.label), ['Design', 'Photos']) && same(links().map((l) => l.name), [`Balance at launch — ${WORK}`]), [only().lines, links()]);
seed(); r = await bill({ amount_cents: 50000, title: 'Balance at launch' });
ok('with no note nothing changes: no line of its own, and the same words at Stripe', only().lines == null && only().description === `Balance at launch — ${WORK}` && same(links().map((l) => l.name), [`Balance at launch — ${WORK}`]), [only(), links()]);

// ── 3. the pages' note box, and Change ──
seed([stored({ description: `Balance at launch — ${WORK}` }), stored({ id: INV.replace(/1$/, '2'), number: 13, description: THANKS, lines: LINES })]);
r = await call(S.handleSalesDeal, DEAL, null, 'GET'); const notes = (list) => list.slice().sort((a, b) => a.number - b.number).map((i) => i.note);
ok('a deal says which of its invoices have a note somebody typed', same(notes(r.body.data.invoices), ['', THANKS]), r.body.data.invoices.map((i) => [i.number, i.note, i.description]));
r = await LIST.handleSalesInvoicesList(new Request('https://fn.test/x?today=2026-12-22'), site, {}).then((x) => x.json());
ok('…and so does the Invoices page', same(notes(r.data.items), ['', THANKS]), r.data.items.map((i) => [i.number, i.note]));

const plain = { description: `Balance at launch — ${WORK}`, stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old', first_sent_at: '2026-12-02T10:00:00Z' };
seed([stored(plain)]); r = await change({ title: 'Balance at launch', description: '', due_date: null });
ok('Change with the note box left empty changes nothing (the server’s own words are no note to take off)', r.body.changed === false && row().description === plain.description, [r.body, row().description]);
r = await change({ title: 'Balance at launch', description: plain.description });
ok('…nor does a page from before this, which sends those words back', r.body.changed === false && row().description === plain.description, r.body);
r = await change({ title: 'Balance at launch', description: THANKS });
ok('a note typed in Change is kept as a note, and the plain amount gets its line', r.status === 200 && same(r.body.words, ['note changed']) && row().description === THANKS && same(row().lines, [{ label: 'Balance at launch', qty: 1, amount_cents: 50000 }]), [r.body, row()]);
ok('…on the paper it reads under it, and the link the client has stays the one they have', /\|Balance at launch\|\$500\.00\|Amount due\|\$500\.00\|Note\|Thank you for choosing us\|/.test(text(paper(row()))) && row().stripe_payment_link_id === 'plink_old' && !Object.keys(byKey).length && !off.length, [row(), Object.keys(byKey), off]);
r = await change({ title: 'Final balance', description: THANKS });
ok('…the title changed later: its line follows, the note stays', same(row().lines?.map((l) => l.label), ['Final balance']) && row().description === THANKS, row());
r = await change({ title: 'Final balance', description: '' });
ok('…the note taken out: gone from the paper, which keeps its line', same(r.body.words, ['note removed']) && quiet(row()) && text(paper(row())).includes('|Final balance|$500.00|'), [r.body.words, row()]);
seed([stored({ ...plain, lines: LINES })]); r = await change({ title: 'December', description: '' });
ok('a title changed on an invoice with no note: the server’s words follow it, so the old title never prints as a note', row().title === 'December' && row().description === `December — ${WORK}` && quiet(row(), { forWhat: '' }) && same(r.body.words, ['title: “Balance at launch” to “December”']), [r.body.words, row()]);
seed([stored({ ...plain, title: 'Deposit', description: 'Deposit' }), stored({ id: INV.replace(/1$/, '3'), payment_for: INV, status: 'paid', paid_method: 'check', paid_at: '2026-12-10T10:00:00Z', amount_cents: 20000, number: null })]);
r = await change({ title: 'Deposit', description: THANKS });
ok('part of it already paid: its line is the whole amount, as every line list is', same(row().lines, [{ label: 'Deposit', qty: 1, amount_cents: 70000 }]) && /\|Deposit\|\$700\.00\|/.test(text(paper(row(), { payments: [{ amount_cents: 20000, paid_method: 'check', paid_at: '2026-12-10T10:00:00Z' }] }))), row().lines);
{ const COST = { id: 'cccccccc-0000-4000-8000-000000000009', site_id: SITE, deal_id: DEAL, label: 'Stock photos', amount_cents: 50000, invoice_id: INV, spent_on: '2026-12-01', note: '', created_at: '2026-12-01T00:00:00Z', deleted_at: null };
  seed([stored(plain)], { presence_customer_costs: [COST] }); await change({ title: 'Balance at launch', description: THANKS });
  ok('…a cost billed on it stays billed on it: only a line taken off lets one go', db.tables.presence_customer_costs[0].invoice_id === INV && row().lines?.length === 1, [db.tables.presence_customer_costs[0], row().lines]); }

// The note was there first, and it is the lines that go: a fee waived, a tax unticked, a page that sends no lines. Back to one
// plain amount, the note took its line's place on the paper, the PDF and the bookkeeper's file
const UNDER = /\|Balance at launch\|\$500\.00\|Amount due\|\$500\.00\|Note\|Thank you for choosing us\|/, reads = () => row().amount_cents === 50000 && UNDER.test(text(paper(row())));
const OWN = { label: 'Balance at launch', qty: 1, amount_cents: 50000 }, FEE = { label: 'Late fee (added 2026-12-20)', qty: 1, amount_cents: 2500 };
const waived = async (description) => { seed([stored({ ...plain, description, amount_cents: 52500, late_fee_cents: 2500, lines: [OWN, FEE] })]); r = await call(CH.handleInvoiceWaiveLateFee, INV, { resend: false }); };
await waived(THANKS); ok('the late fee waived: the note is still a note, under the line it was under', r.status === 200 && reads(), [r.body, row()]);
await waived(plain.description); ok('…and with no note it is a plain amount again, as it was', r.status === 200 && row().lines === null && quiet(row()), [r.body, row()]);
const untick = async (description) => { seed([stored({ ...plain, description, amount_cents: 54750, lines: [{ ...OWN, taxed: true }, { label: 'Tax (9.5%)', qty: 1, amount_cents: 4750, tax_pct: 9.5 }] })], { presence_settings: [{ site_id: SITE, invoice_tax_rate: 9.5 }] }); r = await change({ title: 'Balance at launch', description, amount_cents: 50000, lines: [{ ...OWN, taxed: false }] }); };
await untick(THANKS); ok('the tax unticked, the note untouched: the same', r.status === 200 && reads(), [r.body, row()]);
await untick(plain.description); ok('…and with no note it is a plain amount again', r.status === 200 && row().lines === null && quiet(row()), [r.body, row()]);
seed([stored({ ...plain, description: THANKS, amount_cents: 60000, lines: [{ ...OWN, amount_cents: 60000 }] })]); r = await change({ title: 'Balance at launch', amount_cents: 50000, lines: null });
ok('a page that sends no lines: the same', r.status === 200 && reads(), [r.body, row()]);

// ── 4. Stripe's rule: the same key with other words is refused, and a new key would be a second link ──
seed([stored({ ...plain, description: THANKS })]); r = await send();
ok('an invoice that holds its link is never asked for again', r.status === 200 && !Object.keys(byKey).length && row().stripe_payment_link_id === 'plink_old', [r.status, Object.keys(byKey)]);
const before = (gen = 0, cents = 50000) => ST.createServicePaymentLink({ amountCents: cents, currency: 'usd', description: THANKS, invoiceId: INV, gen });   // how every version until today asked
for (const [what, over, gen] of [['a first Send', {}, 0], ['one made after a part payment', { link_gen: 2, first_sent_at: '2026-12-02T10:00:00Z' }, 2]]) {
  seed([stored({ description: THANKS, lines: LINES, ...over })]); const made = await before(gen); r = await send();
  ok(`${what}: Stripe made its link yesterday under the note, and our save of it was lost: Send hands out that very link`, r.status === 200 && row().stripe_payment_link_id === made.id && links().length === 1, [r.body, made, links()]);
}
seed([stored({ description: THANKS, lines: null, amount_cents: 50000 })]); await before(0, 40000); r = await send();
ok('…made for another amount (sales 389): that one can’t be used, so the new amount gets its own, under the title', r.status === 200 && links().find((l) => l.id === row().stripe_payment_link_id)?.cents === 50000 && links().find((l) => l.id === row().stripe_payment_link_id)?.name === `Balance at launch — ${WORK}`, links());
seed([stored({ description: THANKS, lines: LINES })]); saveFails = true; r = await send(); saveFails = false;
ok('Send’s save fails and it is pressed again: one link, asked for twice in the same words', r.body.warning === 'link_failed' && (r = await send()).status === 200 && r.body.warning === undefined && links().length === 1 && row().stripe_payment_link_id === links()[0].id, [r.body, links()]);
seed([stored({ description: THANKS, lines: LINES })]); await Promise.all([send(), send()]);
ok('two Sends at once share it', links().length === 1 && !off.length, [links(), off]);
seed([stored({ ...plain, description: THANKS, lines: null })]); r = await change({ amount_cents: 60000, lines: null });
ok('a new amount still makes one new link (its own number) and switches the old one off, now under the title', row().link_gen === 1 && off.includes('plink_old') && same(links().map((l) => [l.name, l.cents]), [[`Balance at launch — ${WORK}`, 60000]]), [row().link_gen, off, links()]);
{ seed([stored({ description: THANKS, lines: LINES })]); const real = ST.createServicePaymentLink; let why = '';
  byKey[`price-${INV}`] = { body: 'other', answer: {} }; byKey[`price-${INV}-a50000`] = { body: 'other', answer: {} };
  try { await real({ amountCents: 50000, description: 'A', was: 'B', invoiceId: INV }); } catch (e) { why = e.message; }
  ok('every way refused: it says so, and makes nothing', /idempotent/i.test(why) && !links().length, why); }

// ── 5. nobody asks Stripe for an invoice's link in the note's words, or in the deal's own title ──
const OLDER = { title: 'December care', description: 'December care — Corner Café, likes to haggle' };
seed([stored(OLDER)]); r = await send();
ok('an older invoice that needs a link: Stripe’s page names the work as the client knows it', r.status === 200 && same(links().map((l) => l.name), [`December care — ${WORK}`]), [r.body, links()]);
seed([stored(OLDER)], { presence_proposals: [] }); r = await send();
ok('…or says its title alone', same(links().map((l) => l.name), ['December care']), links());
{ seed([stored(OLDER)]); const made = await ST.createServicePaymentLink({ amountCents: 50000, currency: 'usd', description: OLDER.description, invoiceId: INV, gen: 0 }); r = await send();
  ok('…and one Stripe made before, whose save was lost, is handed out again: never a second link', r.status === 200 && row().stripe_payment_link_id === made.id && links().length === 1, [r.body, made, links()]); }
seed([stored({ description: THANKS, title: 'Part 2', due_date: '2026-12-23', send_on_due: true })]); await LC.runPlanPartsByThemselves(Date.now());
ok('a plan’s part that goes by itself: its title', same(links().map((l) => l.name), [`Part 2 — ${WORK}`]), links());
const asks = [];
for (const dir of ['routes', 'lib', 'commerce']) for await (const f of Deno.readDir(new URL(`${P}/${dir}`, import.meta.url))) {
  const src = f.name.endsWith('.ts') ? await Deno.readTextFile(new URL(`${P}/${dir}/${f.name}`, import.meta.url)) : '';
  for (const m of src.matchAll(/await createServicePaymentLink\(\{([^\n]*)/g)) asks.push([f.name, m[1]]);
}
const itself = asks.filter(([, a]) => !a.includes('payWords(')).map(([f]) => f);
ok('every other place asks through the one rule, but the two that name the work themselves (a plan’s first part, an agreement’s deposit)', asks.length === 7 && same(itself, ['sales.ts', 'sales.ts']), asks);
console.log(`\n════ THE NOTE ON AN INVOICE (sales 438): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
