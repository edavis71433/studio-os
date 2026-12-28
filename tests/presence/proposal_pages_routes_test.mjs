// ── Sales item 178 (Nov 29 2026 review): a proposal as a page, through the routes ──
//   deno run --allow-read --allow-env --allow-net tests/presence/proposal_pages_routes_test.mjs
// The money path stays as it was: accept, then the agreement, then the deposit. What is pinned:
//   · Accept writes what the client chose into line_items in the same guarded write as the status,
//     and keeps the choice on the page; the deal's value follows; a bad choice changes nothing.
//   · When the client can choose, the agreement waits for their choice: sending it before they
//     accept is refused, an agreement drafted before they chose is refused, and one drafted after
//     makes its deposit from the chosen total. The one-link send sends the proposal alone.
//   · Revise keeps the page; the old editor steps aside for a page; the editor's three routes.
// Every name is made up; the clock is pinned.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.set('STRIPE_SECRET', 'sk_test_stub');
Deno.env.delete('OPS_ALERT_EMAIL');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
const restoreClock = pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5'), PROP = uuid('6'), CON = uuid('8'), OLD = uuid('9');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const mail = [], stripe = [];
const answer = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { mail.push(JSON.parse(String(init.body || '{}'))); return answer({ id: 'em_' + mail.length }); }
  if (u.hostname === 'api.stripe.com') {
    const form = Object.fromEntries(new URLSearchParams(String(init.body || '')));
    stripe.push({ path: u.pathname, form });
    if (u.pathname === '/v1/prices') return answer({ id: `price_${stripe.length}`, unit_amount: Number(form.unit_amount) });
    if (u.pathname === '/v1/payment_links') return answer({ id: `plink_${stripe.length}`, url: `https://pay.example.test/${stripe.length}` });
    return answer({});
  }
  return pg(url, init);
};
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const PAGES = await import('../../supabase/functions/presence/routes/proposal_pages.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d), ahead = (d) => daysFrom(PINNED_NOW, d);
const T = (name) => db.tables[name] || [];
const row = (name, id) => T(name).find((x) => x.id === id);
const token = (t, id) => SALES.signSalesToken({ t, id, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 30 * 86400 }, SALES.linkSecret());
const HALF = [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }];
const PAGE = {
  v: 1, design: 'photo', cover: { eyebrow: 'A proposal for Corner Café', title: 'A new website for Corner Café', sub: '', photo_id: '' },
  sections: [{ id: 's1', kind: 'asked', title: '', body: 'Our site is hard to use on a phone.', who: 'Sam Lee', live_by: '', items: [] }, { id: 's2', kind: 'price', title: '', body: '', who: '', live_by: '', items: [] }],
  price: { lines: [], packages: [
    { id: 'p1', name: 'Essentials', blurb: '', cents: 240000, points: [], badge: '', starts: false },
    { id: 'p2', name: 'Growth', blurb: '', cents: 390000, points: [], badge: 'Most chosen', starts: true },
    { id: 'p3', name: 'Signature', blurb: '', cents: 590000, points: [], badge: '', starts: false }],
  addons: [{ id: 'a1', name: 'Online ordering for pickup', detail: '', cents: 90000, starts: false, in: ['p3'] }, { id: 'a2', name: 'Logo tidy-up', detail: '', cents: 45000, starts: false, in: [] }] },
};
const START = [{ label: 'Growth', qty: 1, unit_cents: 390000 }, { __meta__: { schedule: HALF } }];
const world = (over = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }],
    presence_identity: [{ site_id: SITE, business_name: 'Blue Finch Studio' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Corner Café website', stage: 'proposal', contact_id: CT, expected_value_cents: 0, retainer: null, converted_client_id: null, converted_site_id: null, deleted_at: null, created_at: ago(10), updated_at: ago(1) }],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', company: 'Corner Café', deleted_at: null }],
    presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'A new website for Corner Café', line_items: START, subtotal_cents: 390000, currency: 'usd', terms: '', status: 'sent', version: 1, sent_at: ago(3), expires_at: ahead(27), created_at: ago(4), deleted_at: null, page: PAGE, decided_at: null }],
    presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: 'A deposit of 50% of the total project fee is due when you sign.', content_hash: 'c0'.repeat(32), terms_snapshot: {}, status: 'draft', sent_at: null, created_at: ago(2), deleted_at: null }],
    presence_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_sign_evidence: [], presence_form_submissions: [],
    presence_sales_templates: [{ id: uuid('c'), site_id: SITE, kind: 'proposal', name: '__services_catalog__', title: '', body: '', line_items: [{ label: 'Template build', qty: 1, unit_cents: 180000 }, { label: 'Custom build', qty: 1, unit_cents: 390000 }, { label: 'Custom + Photography', qty: 1, unit_cents: 520000 }, { label: 'SEO strategy', qty: 1, unit_cents: 60000 }], deleted_at: null }],
    ...over,
  });
};
const decide = async (body) => res(await SALES.handleSalesProposalDecide(req('POST', `/sales/proposals/${PROP}/decide`, { token: await token('flow', DEAL), ...body }), PROP, cors));

// ═══ 1. Accept writes what they chose ═══
{
  world();
  const r = await decide({ decision: 'accepted', name: 'Sam Lee', choice: { package: 'p2', addons: ['a1'] } });
  eq('accept with a choice answers 200', r.status, 200);
  const p = row('presence_proposals', PROP);
  eq('the chosen lines are written, the parts kept', p.line_items, [{ label: 'Growth', qty: 1, unit_cents: 390000 }, { label: 'Online ordering for pickup', qty: 1, unit_cents: 90000 }, { __meta__: { schedule: HALF } }]);
  eq('…with their subtotal', p.subtotal_cents, 480000);
  ok('the page keeps what they chose and when', p.page?.chosen?.package === 'p2' && JSON.stringify(p.page.chosen.addons) === '["a1"]' && !!p.page.chosen.at && p.status === 'accepted');
  eq('the deal’s value is the chosen total', row('presence_deals', DEAL).expected_value_cents, 480000);
  const ev = T('presence_deal_events').find((e) => e.kind === 'proposal_decided');
  eq('the deal’s history says what they chose', ev?.detail?.chose, 'Growth and Online ordering for pickup');
}
{
  world();
  const r = await decide({ decision: 'accepted', name: 'Sam Lee', choice: { package: 'p9', addons: [] } });
  eq('a package that wasn’t offered is refused', [r.status, r.body?.error], [422, 'pick_package']);
  const p = row('presence_proposals', PROP);
  ok('…and nothing changed', p.status === 'sent' && JSON.stringify(p.line_items) === JSON.stringify(START) && !p.page.chosen);
  const r2 = await decide({ decision: 'accepted', name: 'Sam Lee', choice: { package: 'p1', addons: ['zz'] } });
  eq('an add-on that wasn’t offered is refused', [r2.status, r2.body?.error], [422, 'bad_choice']);
}
{
  world();
  await decide({ decision: 'accepted', name: 'Sam Lee', choice: { package: 'p3', addons: ['a1', 'a2'] } });
  eq('an add-on the package already includes is not charged', row('presence_proposals', PROP).line_items.filter((l) => l.label).map((l) => l.label), ['Signature', 'Logo tidy-up']);
}
{
  world();
  await decide({ decision: 'accepted', name: 'Sam Lee' });
  eq('no choice sent: the one the page started on', row('presence_proposals', PROP).line_items.filter((l) => l.label).map((l) => l.label), ['Growth']);
}
{
  world({ presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Website', line_items: [{ label: 'Website', qty: 1, unit_cents: 300000 }], subtotal_cents: 300000, currency: 'usd', terms: '', status: 'sent', version: 1, sent_at: ago(3), expires_at: ahead(27), created_at: ago(4), deleted_at: null, decided_at: null }] });
  const r = await decide({ decision: 'accepted', name: 'Sam Lee', choice: { package: 'p2' } });
  ok('a proposal with no page is accepted as before, its lines untouched', r.status === 200 && JSON.stringify(row('presence_proposals', PROP).line_items) === '[{"label":"Website","qty":1,"unit_cents":300000}]' && row('presence_deals', DEAL).expected_value_cents === 300000);
}
{
  world();
  const r = await decide({ decision: 'declined', reason: 'price' });
  ok('a decline leaves the lines alone', r.status === 200 && JSON.stringify(row('presence_proposals', PROP).line_items) === JSON.stringify(START));
}

// ═══ 2. The agreement waits for their choice; its deposit follows the choice ═══
{
  world();
  const r = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, {}), site, owner, CON, cors));
  eq('the agreement can’t go out before they choose', [r.status, r.body?.error], [409, 'choose_first']);
  ok('…it stays a draft, and no deposit is made', row('presence_contracts', CON).status === 'draft' && T('presence_invoices').length === 0);
  await decide({ decision: 'accepted', name: 'Sam Lee', choice: { package: 'p2', addons: ['a1'] } });
  const r2 = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, {}), site, owner, CON, cors));
  eq('an agreement drafted before they chose is made again first', [r2.status, r2.body?.error], [409, 'agreement_before_choice']);
  row('presence_contracts', CON).created_at = daysFrom(PINNED_NOW, 0.01);
  const r3 = await res(await SALES.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, {}), site, owner, CON, cors));
  eq('one drafted after they chose goes out', r3.status, 200);
  const dep = T('presence_invoices').find((i) => i.purpose === 'deposit');
  eq('…and its deposit is part 1 of the chosen total', dep?.amount_cents, 240000);
}
{
  world({ presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Website', line_items: START, subtotal_cents: 390000, currency: 'usd', terms: '', status: 'draft', version: 1, created_at: ago(4), deleted_at: null, page: PAGE, decided_at: null }] });
  const r = await res(await SALES.handleSalesDealSend(req('POST', `/sales/deals/${DEAL}/send`, {}), site, owner, DEAL, cors));
  ok('the one-link send sends the proposal alone and says the agreement waits', r.status === 200 && r.body?.sent?.proposal === true && r.body?.sent?.contract === false && /They choose first/.test(r.body?.agreement_waits || ''));
  ok('…the agreement stays a draft, with no deposit', row('presence_contracts', CON).status === 'draft' && T('presence_invoices').length === 0);
}
{
  const one = { ...PAGE, price: { lines: [], packages: [PAGE.price.packages[1]], addons: [] } };
  world({ presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Website', line_items: START, subtotal_cents: 390000, currency: 'usd', terms: '', status: 'draft', version: 1, created_at: ago(4), deleted_at: null, page: one, decided_at: null }] });
  const r = await res(await SALES.handleSalesDealSend(req('POST', `/sales/deals/${DEAL}/send`, {}), site, owner, DEAL, cors));
  ok('a page with nothing to choose still goes out with its agreement, as before', r.status === 200 && r.body?.sent?.proposal && r.body?.sent?.contract && !r.body?.agreement_waits);
}

// ═══ 3. Revise, the old editor, and the editor's routes ═══
{
  world();
  await decide({ decision: 'declined', reason: 'price' });
  const r = await res(await SALES.handleSalesProposalRevise(req('POST', `/sales/proposals/${PROP}/revise`, {}), site, owner, PROP, cors));
  const next = row('presence_proposals', r.body?.data?.id);
  ok('Revise makes the next version as a page, its lines the starting choice', r.status === 201 && next?.page?.price?.packages?.length === 3 && !next.page.chosen && JSON.stringify(next.line_items.filter((l) => l.label)) === '[{"label":"Growth","qty":1,"unit_cents":390000}]');
  ok('…keeping the parts and the trail', next?.line_items?.find((l) => l.__meta__)?.__meta__?.revised_from === PROP && JSON.stringify(next.line_items.find((l) => l.__meta__).__meta__.schedule) === JSON.stringify(HALF));
  const e = await res(await SALES.handleSalesProposalEdit(req('PATCH', `/sales/proposals/${next.id}`, { line_items: [{ label: 'X', qty: 1, unit_cents: 1 }] }), site, owner, next.id, cors));
  eq('the old editor steps aside for a page', [e.status, e.body?.error], [409, 'use_page']);
}
{
  world();
  const c = await res(await PAGES.handleProposalPageCreate(req('POST', `/sales/deals/${DEAL}/proposals/page`, { design: 'colour' }), site, DEAL, cors));
  const made = row('presence_proposals', c.body?.data?.id);
  ok('a new draft from a saved design: its packages from the services, the middle one starting', c.status === 201 && made?.status === 'draft' && made.page.design === 'colour' && made.page.price.packages.map((p) => p.name).join() === 'Template build,Custom build,Custom + Photography' && made.page.price.addons[0]?.name === 'SEO strategy');
  ok('…its lines the starting choice, its headline the client’s', JSON.stringify(made.line_items) === '[{"label":"Custom build","qty":1,"unit_cents":390000}]' && made.title === 'A new website for Corner Café');
  const page = { ...made.page, price: { ...made.page.price, packages: made.page.price.packages.map((p, i) => ({ ...p, starts: i === 2 })) } };
  const put = await res(await PAGES.handleProposalPagePut(req('PUT', `/sales/proposals/${made.id}/page`, { page, schedule: HALF, terms: 'Hosting is billed on its own.' }), site, made.id, cors));
  const after = row('presence_proposals', made.id);
  ok('saving the page re-prices the draft from its starting choice, with the parts', put.status === 200 && JSON.stringify(after.line_items) === JSON.stringify([{ label: 'Custom + Photography', qty: 1, unit_cents: 520000 }, { __meta__: { schedule: HALF } }]) && after.subtotal_cents === 520000 && after.terms === 'Hosting is billed on its own.');
  const bad = await res(await PAGES.handleProposalPagePut(req('PUT', `/sales/proposals/${made.id}/page`, { page: { price: { packages: [{ name: 'X', cents: -1 }] } } }), site, made.id, cors));
  eq('a page that doesn’t check out is refused', bad.status, 422);
  const sent = await res(await PAGES.handleProposalPagePut(req('PUT', `/sales/proposals/${PROP}/page`, { page: PAGE }), site, PROP, cors));
  eq('a sent proposal’s page stays as it went out', [sent.status, sent.body?.error], [409, 'already_sent']);
  const get = await res(await PAGES.handleProposalPageGet(site, made.id, cors));
  ok('the editor reads the page, the person and the services', get.status === 200 && get.body?.data?.page?.design === 'colour' && get.body.data.contact?.name === 'Sam Lee' && get.body.data.services.length === 4 && get.body.data.from_lines === false);
}
// sales item 537: the deal's title is the studio's own label. A new page put it on the cover, and once it was sent that was the work's
// name on the agreement, the project, the invoices and in the portal. Whichever way a page starts, the client never reads it
{
  const OWN = 'Sam, haggles, start low', bad = [];
  for (const nobody of [false, true]) for (const body of [{}, { design: 'letter' }, { start: 'deal' }, { packages: ['Template build'] }, { packages: [] }, { services: false }, { design: 'letter', services: false }]) {
    world({ presence_proposals: [], presence_contracts: [] }); Object.assign(row('presence_deals', DEAL), { title: OWN, expected_value_cents: 480000, ...(nobody ? { contact_id: null } : {}) });
    const c = await res(await PAGES.handleProposalPageCreate(req('POST', `/sales/deals/${DEAL}/proposals/page`, body), site, DEAL, cors)), made = row('presence_proposals', c.body?.data?.id);
    const head = nobody ? 'Your proposal' : 'A new website for Corner Café';
    if (c.status !== 201 || JSON.stringify(made).includes(OWN) || made.title !== head || made.page.cover.title !== head || made.subtotal_cents === 0) bad.push([nobody, body, made?.title, made?.line_items]);
    if (made) { made.status = 'sent'; const name = await (await import('../../supabase/functions/presence/lib/client_words.ts')).clientWorkName(SITE, DEAL); if (name !== head) bad.push(['the work is called', name]); }
  }
  ok('537: a new page never holds the deal’s title, nor does the work’s name after it is sent', !bad.length, JSON.stringify(bad));
  world({ presence_proposals: [{ id: OLD, site_id: SITE, deal_id: DEAL, title: 'Proposal', line_items: [{ label: 'Website design', qty: 1, unit_cents: 240000 }], subtotal_cents: 240000, currency: 'usd', terms: '', status: 'draft', version: 1, created_at: ago(4), deleted_at: null }] }); row('presence_deals', DEAL).title = OWN;
  const got = (await res(await PAGES.handleProposalPageGet(site, OLD, cors))).body.data;
  ok('537: …nor does an older draft opened as a page', got.page.cover.title === 'A new website for Corner Café' && !JSON.stringify(got.page).includes(OWN) && got.deal.title === OWN);
  Object.assign(row('presence_proposals', OLD), { title: OWN, page: { ...PAGE, cover: { ...PAGE.cover, title: OWN } } });
  const kept = (await res(await PAGES.handleProposalPageGet(site, OLD, cors))).body.data;
  ok('537: …and one that is saved stays as it is, for the studio to change', kept.page.cover.title === OWN && kept.from_lines === false);
}
// sales item 378: an extra proposal opened at the deal's whole value, which counts the work already agreed and its plan
{
  const start = async (over, body = { design: 'colour', start: 'deal' }) => { world(over); row('presence_deals', DEAL).expected_value_cents = 480000;
    const c = await res(await PAGES.handleProposalPageCreate(req('POST', `/sales/deals/${DEAL}/proposals/page`, body), site, DEAL, cors)); const made = row('presence_proposals', c.body?.data?.id);
    return made ? [made.page.price.packages.map((p) => p.cents).join(), made.subtotal_cents] : c.status; };
  const first = (status, over = {}) => ({ id: OLD, site_id: SITE, deal_id: DEAL, title: 'First job', line_items: [{ label: 'Website', qty: 1, unit_cents: 480000 }], subtotal_cents: 480000, currency: 'usd', terms: '', status, version: 1, created_at: ago(9), deleted_at: null, ...over });
  const con = (status) => ({ id: CON, site_id: SITE, deal_id: DEAL, title: 'Agreement', body: 'x', content_hash: 'h', status, created_at: ago(5), deleted_at: null });
  eq('378: the first proposal starts at the deal’s value', await start({ presence_proposals: [], presence_contracts: [con('draft')] }), ['480000', 480000]);
  eq('378: …also after one they declined, withdrew or have not answered, or one put in the Trash', [await start({ presence_proposals: [first('declined'), { ...first('sent'), id: PROP }], presence_contracts: [] }), await start({ presence_proposals: [first('accepted', { deleted_at: ago(1) })], presence_contracts: [] })], [['480000', 480000], ['480000', 480000]]);
  eq('378: an extra one, with work already agreed, starts at nothing', await start({ presence_proposals: [first('accepted')], presence_contracts: [] }), ['0', 0]);
  eq('378: …and so does one after a signed agreement with no proposal', await start({ presence_proposals: [], presence_contracts: [con('signed')] }), ['0', 0]);
  eq('378: …the services ticked on Start keep their own prices', await start({ presence_proposals: [first('accepted')], presence_contracts: [] }, { design: 'colour', packages: ['Template build'] }), ['180000', 180000]);
}
{
  world({ presence_proposals: [{ id: OLD, site_id: SITE, deal_id: DEAL, title: 'Proposal', line_items: [{ label: 'Website design', qty: 1, unit_cents: 240000 }], subtotal_cents: 240000, currency: 'usd', terms: '', status: 'draft', version: 1, created_at: ago(4), deleted_at: null }] });
  const get = await res(await PAGES.handleProposalPageGet(site, OLD, cors));
  ok('an older draft opens as a page of its own lines', get.status === 200 && get.body?.data?.from_lines === true && get.body.data.page.price.lines[0]?.label === 'Website design' && get.body.data.page.cover.title === 'A new website for Corner Café');
  // the editor says Expired from the proposal's own expiry (Nov 30 live check follow-up)
  Object.assign(db.tables.presence_proposals.find((x) => x.id === OLD), { status: 'sent', expires_at: ago(2) });
  const gone = await res(await PAGES.handleProposalPageGet(site, OLD, cors));
  eq('the editor reads when it expires, and where it stands', [gone.body?.data?.proposal?.status, gone.body?.data?.proposal?.expires_at], ['sent', ago(2)]);
}

// ═══ 4. The client's link carries the page ═══
{
  world();
  const v = await res(await SALES.handleSalesPublicView(req('GET', `/sales/p/x`), await token('flow', DEAL), cors));
  ok('the one link hands the client the page', v.status === 200 && v.body?.data?.proposal?.page?.price?.packages?.length === 3 && v.body.data.proposal.page.cover.title === 'A new website for Corner Café');
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:', failed.join(' | ')); Deno.exit(1); }
