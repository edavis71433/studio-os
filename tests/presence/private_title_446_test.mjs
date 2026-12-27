// ── Sales item 446: what a client gets names the work in their own words, never the deal's title (Dec 26 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/private_title_446_test.mjs
//
// A deal's title is the studio's private label for it ("likes to haggle"). What a client gets says the headline of their
// proposal (sales item 273), and reads well with no name when they were given none, or when it can't be read just then:
//   1  the email a week before a yearly retainer charges
//   2  a retainer charge's receipt: the email, the PDF on it, the PDF's name and its page
//   3  the retainer in their portal
//   4  the email about a retainer charge given back
//   5  the subject of a question asked from their proposal's or agreement's page
//   6  a statement for a deal with nobody's name on it
// Each goes out once, name or no name. Stripe, the mail service and the database are fakes; every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-11-18T20:00:00Z');   // noon in Burbank, on the fixtures' day

for (const [k, v] of Object.entries({ STRIPE_SECRET: 'sk_test_fake_446', RESEND_KEY: 'test-resend-key', SITE_URL: 'https://app.example', SUPABASE_URL: 'https://db.test', APPROVAL_SECRET: 'approval-secret-446' })) Deno.env.set(k, v);
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']], presence_money_returns: [['stripe_id']], presence_support_requests: [['site_id', 'external_id']] } });

let pass = 0, fail = 0;
const ok = (n, p, note = '') => { if (p) pass++; else fail++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const mail = [], fakeDb = globalThis.fetch;
const CHARGE = { id: 'ch_446aaaa', object: 'charge', amount: 40000, amount_captured: 40000, amount_refunded: 40000, refunded: true, disputed: false, currency: 'usd', payment_intent: 'pi_446aaaa', payment_method_details: { type: 'card' }, metadata: {}, livemode: false, created: 1795000000 };
const REFUND = { id: 're_446aaaa', object: 'refund', amount: 40000, charge: CHARGE.id, payment_intent: CHARGE.payment_intent, currency: 'usd', created: 1795100000, status: 'succeeded', reason: 'requested_by_customer' };
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    if (path === `charges/${CHARGE.id}`) return jres(200, CHARGE);
    if (path === 'refunds') return jres(200, { object: 'list', data: [REFUND] });
    if (path === `payment_intents/${CHARGE.payment_intent}`) return jres(200, { id: CHARGE.payment_intent, object: 'payment_intent', metadata: {} });
    if (path === 'invoice_payments') return jres(200, { object: 'list', data: [{ object: 'invoice_payment', invoice: 'in_446aaaa', status: 'paid' }] });
    return jres(200, { object: 'list', data: [] });
  }
  if (u.hostname === 'api.resend.com') { const b = JSON.parse(String(init.body)); mail.push({ to: String(b.to), subject: String(b.subject), html: String(b.html), files: (b.attachments || []).map((a) => ({ name: a.filename, text: pdfText(Uint8Array.from(atob(a.content), (c) => c.charCodeAt(0))) })) }); return jres(200, { id: 'm' }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  return fakeDb(input, init);
};
/** What a PDF says, its lines joined: each is a string of its own in the file. */
const pdfText = (bytes) => [...new TextDecoder('latin1').decode(bytes).matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1].replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, '$1')).join(' ');
const has = (text, words) => text.replace(/\s+/g, ' ').toLowerCase().includes(words.toLowerCase());   // a heading over the title prints in capitals
const pageText = (html) => html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const A = await import(`${P}/routes/proposal_answers.ts`);
const LC = await import(`${P}/commerce/lifecycle.ts`);
const RT = await import(`${P}/commerce/retainers.ts`);
const RET = await import(`${P}/commerce/charge_returns.ts`);
const CR = await import(`${P}/routes/client_retainers.ts`);
const ST = await import(`${P}/routes/statement.ts`);

const PRIVATE = 'Blue Finch, likes to haggle', WORK = 'A new website for Blue Finch';
const id = (d, n = 1) => `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${String(n).padStart(12, '0')}`;
const SITE = id('1'), OWNER = id('2'), DEAL = id('3'), CONTACT = id('4'), CLIENT = id('5'), CLIENT_SITE = id('6');
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }, cors = {};
const owner = { kind: 'client', userId: id('7'), email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const NOW = Date.now();
const retainer = (over = {}) => ({ status: 'active', amount_cents: 40000, interval: 'month', stripe_subscription_id: 'sub_446', stripe_customer_id: 'cus_446', stripe_payment_link_id: null, checkout_url: null, current_period_end: '2026-12-18T00:00:00Z', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', canceled_at: null, ...over });
const deal = (over = {}) => ({ id: DEAL, site_id: SITE, title: PRIVATE, stage: 'won', contact_id: CONTACT, expected_value_cents: 300000, converted_client_id: CLIENT, converted_site_id: CLIENT_SITE, retainer: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z', ...over });
const accepted = { id: id('8'), site_id: SITE, deal_id: DEAL, title: 'Proposal', status: 'accepted', page: { cover: { title: WORK } }, line_items: [], created_at: '2026-10-02T00:00:00Z', deleted_at: null };
const person = { id: CONTACT, site_id: SITE, name: 'Riley Park', email: 'riley@client.example', phone: '', company: '', client_id: CLIENT, deleted_at: null };

/** The three ways a name can be there or not: [what, the proposals, whether reading them fails, the client's name for the work]. */
const WAYS = [
  ['their proposal has a headline', [accepted], false, WORK],
  ['they were given no name', [], false, ''],
  ['their proposals can’t be read just then', [accepted], true, ''],
];
function seed(proposals, unread, over = {}) {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }, { id: CLIENT_SITE, client_id: CLIENT }],
    presence_deals: [deal()], presence_contacts: [person], presence_proposals: proposals.map((p) => ({ ...p })),
    presence_identity: [{ site_id: SITE, business_name: 'Example Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    clients: [{ id: CLIENT, name: 'Blue Finch', email: 'riley@client.example' }, { id: OWNER, name: 'Owner', email: 'owner@studio.example' }],
    presence_settings: [], presence_invoices: [], presence_deal_events: [], presence_money_returns: [], presence_plan_notices: [], presence_contracts: [], presence_estimates: [],
    presence_support_requests: [], presence_support_messages: [], presence_media: [], ...over,
  });
  db.fail.delete('presence_proposals'); if (unread) db.fail.add('presence_proposals');
  mail.length = 0;
}
const toClient = () => mail.filter((m) => m.to === person.email), rowsOf = (t) => db.tables[t] || [];
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const get = (path) => new Request(`https://fn.test/functions/v1/presence${path}`);

for (const [what, proposals, unread, work] of WAYS) {
  // ═══ 1. a yearly retainer charges in a week ═══
  seed(proposals, unread, { presence_deals: [deal({ retainer: retainer({ interval: 'year', current_period_end: '2026-11-24T00:00:00Z' }) })] });
  await quiet(async () => { await LC.runRetainerRenewalNotes(20, NOW); await LC.runRetainerRenewalNotes(20, NOW + 86400_000); });
  let m = toClient()[0], says = m ? pageText(m.html) : '';
  ok(`1: ${what}: the yearly note goes, once, and reads "${work ? `for ${work} renews` : 'with Example Studio renews'}"`, toClient().length === 1 && says.includes(`your yearly retainer with Example Studio${work ? ` for ${work}` : ''} renews on November 23, 2026`), says.slice(0, 300));
  ok(`1: ${what}: …and never the deal’s own title`, !!m && !/haggle/i.test(m.subject + m.html));

  // ═══ 2. a charge's receipt ═══
  seed(proposals, unread, { presence_deals: [deal({ retainer: retainer() })] });
  const pay = () => quiet(() => RT.recordRetainerCharge({ id: 'in_446aaaa', amount_paid: 40000, status_transitions: { paid_at: Math.floor(NOW / 1000) } }, { dealId: DEAL, siteId: SITE, interval: 'month', fallbackCents: 40000 }));
  await pay(); await pay();
  m = toClient()[0];
  const title = `Retainer, monthly${work ? `: ${work}` : ''}`, pdf = m?.files[0], token = decodeURIComponent(/doc\.html\?t=([^"&]+)/.exec(m?.html || '')?.[1] || '');
  ok(`2: ${what}: the receipt goes, once, with its PDF`, toClient().length === 1 && m.files.length === 1, JSON.stringify(mail.map((x) => x.subject)));
  ok(`2: ${what}: the PDF is headed "${title}" and named after it`, !!pdf && has(pdf.text, title) && pdf.name === (work ? 'Receipt-Retainer-monthly-A-new-website-for-Blue.pdf' : 'Receipt-Retainer-monthly.pdf'), `${pdf?.name}: ${pdf?.text.slice(0, 300)}`);
  const page = await S.handleSalesDocument(get(`/sales/doc/${token}`), token, cors).then((r) => r.text());
  ok(`2: ${what}: its page says the same`, pageText(page).includes(title), pageText(page).slice(0, 300));
  ok(`2: ${what}: the deal’s own title is on none of the three`, !!m && !/haggle/i.test(m.subject + m.html + pdf?.text + pdf?.name + page), [/haggle/i.test(m?.html) && 'email', /haggle/i.test(pdf?.text + pdf?.name) && 'PDF', /haggle/i.test(page) && 'page'].filter(Boolean).join(', '));

  // ═══ 3. the portal, with that charge in it ═══
  const shown = await quiet(() => CR.clientRetainers(CLIENT));
  ok(`3: ${what}: the portal calls it "${work || 'Retainer'}"`, shown?.length === 1 && shown[0].name === (work || 'Retainer') && shown[0].charges.length === 1 && !/haggle/i.test(JSON.stringify(shown)), JSON.stringify(shown));

  // ═══ 4. that charge is given back ═══
  mail.length = 0;
  await quiet(async () => { await RET.syncChargeRefunds(CHARGE.id); await RET.syncChargeRefunds(CHARGE.id); });
  m = toClient()[0]; says = m ? pageText(m.html) : '';
  ok(`4: ${what}: the refund’s email goes, once, for "${work || 'Retainer'}"`, toClient().length === 1 && /Your refund of \$400\.00/.test(m.subject) && says.includes(`Retainer ${work || 'Retainer'} You paid $400.00`), `${toClient().length} sent: ${says.slice(0, 400)}`);
  ok(`4: ${what}: …and never the deal’s own title`, !!m && !/haggle/i.test(m.html));
  ok(`4: ${what}: the studio’s own line about it still says which deal`, rowsOf('presence_plan_notices').some((n) => String(n.headline).includes(PRIVATE)), JSON.stringify(rowsOf('presence_plan_notices').map((n) => n.headline)));
}

// ═══ 5. a question from their page ═══
const link = (t, docId) => S.signSalesToken({ t, id: docId, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 86400 }, S.linkSecret());
let n = 0;
const ask = async (token, over = {}) => quiet(async () => res(await A.handleSalesAsk(new Request('https://fn.test/sales/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, body: 'Is the hosting in this?', key: `k${++n}`, ...over }) }), cors)));
const requests = () => rowsOf('presence_support_requests'), messages = () => rowsOf('presence_support_messages');
for (const [what, proposals, unread, work] of WAYS) {
  for (const [kind, words] of [['proposal', 'A question about the proposal'], ['contract', 'A question about the agreement']]) {
    const subject = words + (work ? `: ${work}` : '');
    seed(proposals, unread);
    const token = await link('flow', DEAL), r = await ask(token, { kind });
    ok(`5: ${what}: a question about the ${kind === 'contract' ? 'agreement' : 'proposal'} arrives as "${subject}"`, r.body?.data?.sent === true && requests().length === 1 && requests()[0].subject === subject && requests()[0].body === 'Is the hosting in this?', JSON.stringify([r, requests()]));
    await ask(token, { kind, body: 'And the domain?' });
    ok(`5: ${what}: …and the next one joins it`, requests().length === 1 && messages().length === 1 && messages()[0].request_id === requests()[0].id, JSON.stringify([requests().length, messages().length]));
  }
}
{
  // begun under the deal's own title, before this: it goes on where it is, and the studio's email calls it what the Inbox does
  const old = { id: id('9'), site_id: SITE, subject: `A question about the proposal: ${PRIVATE}`, body: 'When could you start?', status: 'open', priority: 'normal', requester: person.email, requester_kind: 'client', external_id: `ask:${DEAL}:before`, project_id: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', deleted_at: null };
  seed([accepted], false, { presence_support_requests: [{ ...old }] });
  await ask(await link('flow', DEAL));
  ok('5: a conversation begun under the old name goes on there', requests().length === 1 && messages().length === 1 && messages()[0].request_id === old.id, JSON.stringify([requests(), messages()]));
  ok('5: …and the studio is told by the name its Inbox has', mail.length === 1 && mail[0].to === 'owner@studio.example' && pageText(mail[0].html).includes(old.subject), JSON.stringify(mail.map((x) => pageText(x.html).slice(0, 200))));
  // one person, two deals, neither with a name: two questions read the same, and stay two conversations
  const OTHER = id('3', 2);
  seed([], false, { presence_deals: [deal(), deal({ id: OTHER, title: 'Second one, slow to pay' })] });
  await ask(await link('flow', DEAL)); await ask(await link('flow', OTHER)); await ask(await link('flow', OTHER), { body: 'And when?' });
  ok('5: two deals of one person with no name stay two conversations', requests().length === 2 && requests().every((q) => q.subject === 'A question about the proposal') && messages().length === 1 && String(requests().find((q) => q.id === messages()[0].request_id)?.external_id).startsWith(`ask:${OTHER}:`), JSON.stringify([requests(), messages()]));
  // one the client opened by email under the same words is theirs to go on with, as before
  seed([accepted], false, { presence_support_requests: [{ ...old, subject: `Re: A question about the proposal: ${WORK}`, external_id: '<abc@mail.example>' }] });
  await ask(await link('flow', DEAL));
  ok('5: one they began by email under those words takes it too', requests().length === 1 && messages().length === 1, JSON.stringify([requests().length, messages().length]));
  // a link to one document says that document's own title, which the client reads on it; with none, their name for the work
  const PROP = id('8', 2), one = { ...accepted, id: PROP, status: 'sent', title: 'Website refresh', page: null, created_at: '2026-10-03T00:00:00Z' };
  seed([one], false); await ask(await link('proposal', PROP));
  ok('5: a link to one proposal says its own title', requests()[0]?.subject === 'A question about the proposal: Website refresh', JSON.stringify(requests()));
  seed([accepted, { ...one, title: '' }], false); await ask(await link('proposal', PROP));
  ok('5: …and one with no title their name for the work, never the deal’s', requests()[0]?.subject === `A question about the proposal: ${WORK}`, JSON.stringify(requests()));
}

// ═══ 6. a statement for a deal with nobody's name on it ═══
const paid = { id: id('a'), site_id: SITE, deal_id: DEAL, customer_client_id: null, number: 12, title: 'Balance at launch', amount_cents: 100000, purpose: 'service', status: 'paid', paid_at: '2026-11-10T12:00:00Z', paid_method: 'check', payment_for: null, refunded_cents: 0, stripe_url: 'https://pay.example/1', first_sent_at: '2026-11-02T18:00:00Z', link_gen: 0, processing_since: null, created_at: '2026-11-02T18:00:00Z', deleted_at: null };
const DAYS = 'from=2026-11-01&to=2026-11-30';
const statement = async () => ({ who: (await res(await ST.handleStatement(get(`/sales/statement?deal=${DEAL}&${DAYS}&format=json`), site, owner, cors))).body?.data?.who, pdf: pdfText(new Uint8Array(await ST.handleStatement(get(`/sales/statement?deal=${DEAL}&${DAYS}`), site, owner, cors).then((r) => r.arrayBuffer()))) });
const nobody = deal({ contact_id: null, converted_client_id: null, converted_site_id: null });
for (const [what, proposals, unread, work] of WAYS) {
  seed(proposals, unread, { presence_deals: [nobody], presence_invoices: [paid] });
  const s = await statement(), who = work || 'Customer';
  ok(`6: ${what}, and nobody is on the deal: a statement for "${who}"`, s.who === who && has(s.pdf, `Statement for ${who} 11/01/2026`) && !/haggle/i.test(s.pdf), `${s.who}: ${s.pdf.slice(0, 200)}`);
  // someone with an address and no name: the statement is for them, by that
  seed(proposals, unread, { presence_contacts: [{ ...person, name: '' }], presence_deals: [deal({ converted_client_id: null })], presence_invoices: [paid] });
  const r = await quiet(async () => res(await ST.handleStatementEmail(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ deal: DEAL, from: '2026-11-01', to: '2026-11-30' }) }), site, owner, cors)));
  ok(`6: ${what}, and only an address is known: a statement for that address`, r.body?.data?.sent === true && r.body.data.to_first === person.email && toClient().length === 1 && has(toClient()[0].files[0].text, `Statement for ${person.email} 11/01/2026`) && !/haggle/i.test(toClient()[0].html + toClient()[0].files[0].text), JSON.stringify([r, toClient()[0]?.files[0].text.slice(0, 160)]));
}
seed([accepted], false, { presence_invoices: [paid] });
ok('6: with a person on the deal it is their name, as before', (await statement()).who === 'Riley Park');

console.log(`\n════ THE CLIENT'S OWN NAME FOR THE WORK (sales 446): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
