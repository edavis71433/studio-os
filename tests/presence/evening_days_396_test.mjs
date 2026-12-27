// ── Sales item 396: signing and reminding in the evening go by the studio's own day ──
//   deno run --allow-read --allow-env --allow-net tests/presence/evening_days_396_test.mjs
//
// From 4 PM in Burbank (5 in summer) it is tomorrow in London, and the server's own day is London's. An agreement signed
// at 5:30 PM on Dec 21 dated its later payments from the 22nd while the signed paper says the 21st, and Remind now told a
// client an invoice due tomorrow was "Due today". Walked whole: a client signs on the one-link page, the parts are made,
// the page says when they come and the paper prints the day; and Remind now, pressed at 5:30 PM, from a page that still
// sends London's day too. The database, Stripe and the mail service are stand-ins; every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
let clock = pinClock('2026-12-22T01:30:00Z', { ticking: true });   // 5:30 PM on Monday Dec 21 in Burbank, the 22nd in London
const at = (iso) => { clock(); clock = pinClock(iso, { ticking: true }); };

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_396');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-396');
Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const mail = [];
const fakeDb = globalThis.fetch;
let linkN = 0;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') return method === 'POST' && u.pathname === '/v1/payment_links' ? jres(200, { id: `plink_${++linkN}`, url: `https://pay.example/${linkN}` }) : jres(200, { id: `x_${linkN}` });
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body || '{}')); mail.push({ to: String(b.to), subject: b.subject, html: b.html }); return jres(200, { id: 'm' + mail.length }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const IC = await import(`${P}/routes/invoice_changes.ts`);
const DOC = await import(`${P}/lib/documents.ts`);

const SITE = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222';
const DEAL = '33333333-3333-4333-8333-333333333333', WHO = '44444444-4444-4444-8444-444444444444';
const PROP = '66666666-6666-4666-8666-666666666661', CON = '88888888-8888-4888-8888-888888888881', HASH = 'c0'.repeat(32);
const DEP = '55555555-5555-4555-8555-555555555551', INV = '55555555-5555-4555-8555-555555555552';
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333339', email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const PLAN = [{ pct: 34, when: 'sign' }, { pct: 33, when: 'days', days: 30 }, { pct: 33, when: 'done' }];
const invoice = (id, over) => ({ id, site_id: SITE, deal_id: DEAL, customer_client_id: null, title: 'Website', amount_cents: 100000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/0', due_date: null, processing_since: null, payment_for: null, first_sent_at: '2026-12-10T18:00:00Z', deleted_at: null, created_at: '2026-12-10T18:00:00Z', ...over });
function seed({ zone = 'America/Los_Angeles', invoices = [] } = {}) {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }],
    presence_identity: [{ site_id: SITE, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: SITE, timezone: zone, created_at: '2026-01-01T00:00:00Z', id: 'l1' }],
    presence_contacts: [{ id: WHO, site_id: SITE, name: 'Riley Park', email: 'riley@client.example', company: 'Harbor Bakery', deleted_at: null }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'New site', stage: 'contract', contact_id: WHO, expected_value_cents: 300000, converted_client_id: null, retainer: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }],
    presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'New site', line_items: [{ label: 'New site', qty: 1, unit_cents: 300000 }, { __meta__: { schedule: PLAN } }], subtotal_cents: 300000, currency: 'usd', terms: '', status: 'accepted', version: 1, sent_at: '2026-12-15T18:00:00Z', decided_at: '2026-12-16T18:00:00Z', created_at: '2026-12-15T17:00:00Z', deleted_at: null }],
    presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, proposal_id: PROP, title: 'Service agreement', body: 'The work is paid in three parts.', content_hash: HASH, terms_snapshot: {}, status: 'sent', sent_at: '2026-12-17T18:00:00Z', created_at: '2026-12-17T17:00:00Z', deleted_at: null }],
    presence_invoices: invoices, presence_deal_events: [], presence_plan_notices: [], presence_settings: [], presence_estimates: [], presence_recurring_invoices: [], presence_money_returns: [],
  });
  mail.length = 0;
}
const link = (over = {}) => S.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 30 * 86400, ...over }, S.linkSecret());
const sign = async () => quiet(async () => res(await S.handleSalesContractSign(req('POST', `/sales/contracts/${CON}/sign`, { token: await link(), presented_hash: HASH, signer_name: 'Riley Park', signer_email: 'riley@client.example' }), CON, {})));
const view = async () => quiet(async () => res(await S.handleSalesPublicView(req('GET', '/sales/view/x'), await link(), {})));
// the signed paper, opened with the link their copy's email carries
const paper = async () => quiet(async () => (await S.handleSalesDocument(req('GET', '/sales/doc/x'), await DOC.signDocToken({ t: 'doc', k: 'contract', id: CON, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 86400 }, S.linkSecret()), {})).text());
const dueOf = (n) => db.tables.presence_invoices.find((i) => String(i.title).startsWith(`Part ${n} of 3`))?.due_date;
const plain = (h) => String(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// ═══ signing at 5:30 PM ═══
{
  seed({ invoices: [invoice(DEP, { title: 'Part 1 of 3', amount_cents: 102000, purpose: 'deposit', created_at: '2026-12-17T18:00:00Z' })] });
  const s = await sign();
  ok('an agreement signed at 5:30 PM on Dec 21 is signed, and its later parts are made', s.status === 200 && db.tables.presence_contracts[0].status === 'signed' && db.tables.presence_invoices.length === 3, JSON.stringify({ s, n: db.tables.presence_invoices.length }));
  ok('the part due 30 days after signing is due 30 days after Dec 21 (it was dated from the 22nd)', dueOf(2) === '2027-01-20', dueOf(2));
  ok('…and the part paid when the work is done has no date', dueOf(3) === null, String(dueOf(3)));
  const v = await view(), c = v.body?.data?.contract || {};
  ok('the page they signed on is told the day it was signed at the studio, to say when each part comes', v.status === 200 && c.status === 'signed' && c.signed_on === '2026-12-21', JSON.stringify({ at: c.signed_at, day: c.signed_on }));
  const p = plain(await paper());
  ok('…the same day the signed paper prints', /Riley Park[^]*Dec 21, 2026/.test(p) && !/Dec 22, 2026/.test(p.replace(/Signed at[^]*?UTC/, '')), (p.match(/.{60}Dec 2\d, 2026.{20}/) || [p.slice(0, 200)])[0]);

  // no deposit was asked for: every part is made, the first due the day they sign
  seed();
  await sign();
  ok('with no deposit asked for yet, the first part is due the day they signed, Dec 21', dueOf(1) === '2026-12-21' && dueOf(2) === '2027-01-20', JSON.stringify([dueOf(1), dueOf(2)]));

  // a studio somewhere it is already the 22nd
  seed({ zone: 'Asia/Tokyo' });
  await sign();
  const t = (await view()).body?.data?.contract?.signed_on;
  ok('a studio in Tokyo, where it is the 22nd: the 22nd, everywhere', dueOf(1) === '2026-12-22' && dueOf(2) === '2027-01-21' && t === '2026-12-22', JSON.stringify([dueOf(1), dueOf(2), t]));

  // a studio with no zone on file: the day they signed and the days its parts are due go by one clock
  seed({ zone: '' });
  await sign();
  const z = (await view()).body?.data?.contract || {};
  ok('a studio with no time zone on file: signed on the 21st, and its parts dated from the 21st', dueOf(1) === '2026-12-21' && dueOf(2) === '2027-01-20' && z.signed_on === '2026-12-21' && /Dec 21, 2026, .* Pacific time/.test(z.signed_words), JSON.stringify([dueOf(1), dueOf(2), z.signed_on, z.signed_words]));

  // the studio's clock can't be read just then: the signature stands, and the day is Pacific's
  seed();
  db.fail.add('presence_locations');
  const f = await sign();
  const fv = await view();
  db.fail.delete('presence_locations');
  ok('when the studio’s clock can’t be read, it is signed, the parts are made, and the day is Pacific’s', f.status === 200 && dueOf(2) === '2027-01-20' && fv.body?.data?.contract?.signed_on === '2026-12-21', JSON.stringify([f.status, dueOf(2), fv.body?.data?.contract?.signed_on]));

  // an agreement still out to sign has no day yet
  seed();
  const out = (await view()).body?.data?.contract || {};
  ok('one still out to sign says no day', out.status === 'sent' && !('signed_on' in out), JSON.stringify(Object.keys(out)));
}

// ═══ Remind now at 5:30 PM ═══
{
  const remind = (query = '') => quiet(async () => res(await IC.handleInvoiceRemindNow(req('POST', `/sales/invoices/${INV}/remind${query}`), site, owner, INV, {})));
  const last = () => (mail.at(-1) || {}).subject || 'no mail';
  const LONDON = '?today=2026-12-22';   // what a page opened before this fix still sends
  for (const [how, q] of [['', ''], [', from a page that still sends London’s day', LONDON]]) {
    seed({ invoices: [invoice(INV, { due_date: '2026-12-22' })] });
    const r = await remind(q);
    ok(`an invoice due tomorrow isn’t “Due today” at 5:30 PM${how}`, r.status === 200 && /^Coming up/.test(last()), `${r.status} ${last()}`);
    seed({ invoices: [invoice(INV, { due_date: '2026-12-21' })] });
    await remind(q);
    ok(`one due today is, until midnight${how}`, /^Due today/.test(last()), last());
    seed({ invoices: [invoice(INV, { due_date: '2026-12-20' })] });
    await remind(q);
    ok(`and yesterday’s is late${how}`, /^A gentle reminder/.test(last()), last());
  }
  // one reminder a day, on the studio's day: 3:30 PM and 5:30 PM are the same one
  seed({ invoices: [invoice(INV, { due_date: '2026-12-21' })] });
  at('2026-12-21T23:30:00Z');
  const first = await remind('?today=2026-12-21');
  at('2026-12-22T01:30:00Z');
  const second = await remind(LONDON);
  ok('one at 3:30 PM and another at 5:30 PM are the same day: the second is refused, and they get one email', first.status === 200 && second.status === 409 && second.body?.error === 'already_today' && mail.length === 1, JSON.stringify([first.status, second.status, mail.length]));
  at('2026-12-22T17:00:00Z');
  const next = await remind();
  ok('the next morning another can go', next.status === 200 && mail.length === 2, JSON.stringify([next.status, next.body, mail.length]));
}
clock();
const failed = results.filter((r) => !r.p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
