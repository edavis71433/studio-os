// ── A second yes on a deal is told to the studio, once, and stays until it is dealt with (sales item 371) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/second_yes_told_371_test.mjs
// The bell row for "Proposal accepted" and "Agreement signed" is one per deal, told once for good, so a second
// proposal accepted or agreement signed rang no bell, sent nothing to the phone and emailed nobody, while the
// client's page said "Your studio has been told". The same row now comes back with new words and the time now.
// Three places settle such rows (the bell's count, the Inbox list and Home), and each cleared it at once; a row is
// settled now only by what happened after it. The real handlers are driven; the phone, the mail and the database
// are stand-ins. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW } from './clock.mjs';
pinClock(PINNED_NOW, { ticking: true });
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('VAPID_PUBLIC_KEY', 'BPtest-public-key');   // so a phone is tried: a test phone's keys never encrypt, which counts on its row
Deno.env.set('VAPID_PRIVATE_KEY', 'test-private-key');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']], presence_deal_events: [['id']] } });
db.honourSelect = true;   // a read gets only the columns it names, as the real one answers: a time left out of a select is the fault here
const mails = []; const inner = globalThis.fetch;
let refuse = null;   // a read the database gives no answer to
const js = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (u, i = {}) => { const url = String(typeof u === 'string' ? u : u.url);
  if (url.includes('api.resend.com')) { const b = i.body ? JSON.parse(String(i.body)) : {}; mails.push({ to: [].concat(b.to || []).join(','), subject: String(b.subject || ''), html: String(b.html || '') }); return js({ id: 'em' }); }
  if (url.includes('/rest/v1/rpc/rate_hit')) return js(true);
  if (refuse && (i.method || 'GET') === 'GET' && refuse.test(url)) return js({ message: 'no answer' }, 500);
  if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) return js({});
  return inner(u, i); };
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const W = await import('../../supabase/functions/presence/routes/workspace.ts');
const F = await import('../../supabase/functions/presence/lib/inbox_feed.ts');
const N = await import('../../supabase/functions/presence/agency/needs_you.ts');
const A = await import('../../supabase/functions/presence/agency/routes.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const LOUD = { error: console.error, warn: console.warn, log: console.log };   // kept once: two quiet calls at the same time put back each other's silence
const quiet = async (fn) => { for (const k in LOUD) console[k] = () => {}; try { return await fn(); } finally { Object.assign(console, LOUD); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('a', 1), CLIENT = id('d', 1), CUSTOMER = id('d', 9), DEAL = id('b', 1), P1 = id('c', 1), P2 = id('c', 2), P3 = id('c', 3), C1 = id('e', 1), C2 = id('e', 2), OWNER = id('9', 1), PHONE = id('f', 1);
const secret = S.linkSecret(), now = () => Math.floor(Date.now() / 1000), ago = (h) => new Date(Date.now() - h * 3600_000).toISOString();
const prop = (pid, status, cents, h, meta) => ({ id: pid, site_id: SITE, deal_id: DEAL, title: 'Proposal', status, version: 1, line_items: [{ label: 'Work', qty: 1, unit_cents: cents }, ...(meta ? [{ __meta__: meta }] : [])], subtotal_cents: cents, currency: 'usd', sent_at: ago(h), decided_at: status === 'accepted' ? ago(h - 1) : null, created_at: ago(h + 1), deleted_at: null });
const con = (cid, status, h) => ({ id: cid, site_id: SITE, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: 'Terms.', content_hash: 'h1', terms_snapshot: {}, status, signed_at: status === 'signed' ? ago(h - 1) : null, signer_name: '', signer_email: '', sent_at: ago(h), created_at: ago(h), deleted_at: null });
const seed = ({ props = [], cons = [], deal = {}, notices = [], invoices = [] } = {}) => { mails.length = 0; db.reset({
  presence_sites: [{ id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }],
  clients: [{ id: CLIENT, name: 'Bright Studio', email: 'owner@studio.test', contact_email: null }],
  presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }],
  presence_agencies: [{ id: id('8', 1), name: 'Bright Studio', status: 'active', plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: id('8', 2), agency_id: id('8', 1), email: 'owner@studio.test', user_id: OWNER, role: 'owner', status: 'active', display_name: null, created_at: '2026-01-01T00:00:00Z' }],
  presence_push_subscriptions: [{ id: PHONE, site_id: SITE, user_id: OWNER, email: 'owner@studio.test', endpoint: 'https://push.example.com/a', p256dh: 'x', auth: 'y', failures: 0 }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'contract', expected_value_cents: 60000, contact_id: null, assigned_to: null, converted_client_id: null, converted_at: null, deleted_at: null, created_at: ago(200), updated_at: ago(2), ...deal }],
  presence_proposals: props, presence_contracts: cons, presence_plan_notices: notices, presence_invoices: invoices, presence_deal_events: [], presence_sign_evidence: [], suppressed_emails: [], presence_email_months: [], presence_settings: [] }); };
const row = (event) => db.tables.presence_plan_notices.filter((n) => n.period === `${event}:${DEAL}`);
const tapped = () => Number(db.tables.presence_push_subscriptions[0].failures || 0), wait = (ms) => new Promise((r) => setTimeout(r, ms));
// the tap goes out behind the answer: wait for the count to get there (up to 3 s), then a moment more for one too many
const taps = async (want = 0) => { for (let k = 0; k < 150 && tapped() < want; k++) await wait(20); await wait(80); return tapped(); };
const decide = async (pid, body = {}) => { const token = await S.signSalesToken({ t: 'proposal', id: pid, site_id: SITE, exp: now() + 3600 }, secret);
  const r = await quiet(() => S.handleSalesProposalDecide(new Request(`https://fn.test/x`, { method: 'POST', body: JSON.stringify({ token, decision: 'accepted', name: 'Sam Lee', ...body }) }), pid, {})); return { status: r.status, body: await r.json().catch(() => null) }; };
const sign = async (cid) => { const token = await S.signSalesToken({ t: 'contract', id: cid, site_id: SITE, exp: now() + 3600 }, secret);
  const r = await quiet(() => S.handleSalesContractSign(new Request(`https://fn.test/x`, { method: 'POST', body: JSON.stringify({ token, signer_name: 'Sam Lee', signer_email: 'sam@example.org', presented_hash: 'h1' }) }), cid, {})); return { status: r.status, body: await r.json().catch(() => null) }; };
const told = () => mails.filter((m) => /^Signed — /.test(m.subject));

// ═══ a second proposal accepted ═══
{ seed({ props: [prop(P1, 'sent', 60000, 90)] });
  const a = await decide(P1);
  ok('the first yes is told as ever: one row, one tap on the phone', a.status === 200 && row('accepted').length === 1 && row('accepted')[0].headline === 'Proposal accepted — Bakery site' && (await taps(1)) === 1, JSON.stringify([a, row('accepted'), tapped()]));
  Object.assign(row('accepted')[0], { status: 'dismissed', created_at: ago(80) });   // the studio dealt with it, days ago
  db.tables.presence_proposals.push(prop(P2, 'sent', 5000, 5));
  const b = await decide(P2), n = row('accepted');
  ok('a second yes brings that row back, in its own words, as of now', b.status === 200 && n.length === 1 && n[0].status === 'active' && n[0].headline === 'They accepted another proposal — Bakery site' && /adds to what they already agreed/.test(n[0].body) && Date.parse(n[0].created_at) > Date.now() - 60_000, JSON.stringify(n));
  ok('…and taps the phone again', (await taps(2)) === 2, String(tapped()));
  n[0].status = 'dismissed';
  const again = await decide(P2);
  ok('the same accept sent again tells nobody: answered as already done, the row left dismissed, no tap', again.status === 200 && again.body?.already === true && row('accepted')[0].status === 'dismissed' && (await taps(2)) === 2, JSON.stringify(again));
  db.tables.presence_proposals.push(prop(P3, 'sent', 7000, 3));
  const two = await Promise.all([decide(P3), decide(P3)]);
  ok('two presses at the same moment: one yes, one tap', two.filter((r) => r.status === 200 && !r.body?.already).length === 1 && (await taps(3)) === 3, JSON.stringify([two.map((r) => [r.status, r.body?.already]), tapped()])); }
{ seed({ props: [prop(P1, 'accepted', 60000, 90, { superseded_by: P2 }), prop(P2, 'sent', 70000, 5, { revised_from: P1 })], notices: [{ id: id('7', 1), site_id: SITE, client_id: CLIENT, kind: 'deal_signed', period: `accepted:${DEAL}`, headline: 'Proposal accepted — Bakery site', body: 'x', status: 'dismissed', created_at: ago(89) }] });
  await decide(P2);
  ok('an updated version of the same proposal, accepted: told again, in the usual words', row('accepted')[0].status === 'active' && row('accepted')[0].headline === 'Proposal accepted — Bakery site' && (await taps(1)) === 1, JSON.stringify(row('accepted'))); }

// ═══ a second agreement signed ═══
{ seed({ props: [prop(P1, 'accepted', 60000, 90)], cons: [con(C1, 'sent', 80)] });
  const a = await sign(C1);
  ok('the first signature: one row, one email to the studio', a.status === 200 && row('signed')[0]?.headline === 'Agreement signed — ready to start building Bakery site' && told().length === 1 && /Press Start building/.test(told()[0].html), JSON.stringify([a, told().length]));
  Object.assign(row('signed')[0], { status: 'dismissed', created_at: ago(70) });
  Object.assign(db.tables.presence_deals[0], { converted_client_id: CUSTOMER, converted_at: ago(60) });   // the project started
  db.tables.presence_proposals.push(prop(P2, 'accepted', 5000, 20)); db.tables.presence_contracts.push(con(C2, 'sent', 10));
  const b = await sign(C2), n = row('signed');
  ok('a second signature brings the row back and emails again', b.status === 200 && n.length === 1 && n[0].status === 'active' && n[0].headline === 'They signed another agreement — Bakery site' && told().length === 2, JSON.stringify([b, n, told().length]));
  ok('…and neither says to press Start building on a project already started', !/Start building/.test(n[0].body + told()[1].html) && /already started their project, and this adds to it/.test(told()[1].html), told()[1]?.html.slice(-400));
  n[0].status = 'dismissed'; const again = await sign(C2);
  ok('the same signature sent again tells nobody', again.body?.already === true && row('signed')[0].status === 'dismissed' && told().length === 2, JSON.stringify(again.body)); }

// ═══ signed while the deposit waits (sales item 541) ═══
const deposit = (o = {}) => ({ id: id('6', 1), site_id: SITE, deal_id: DEAL, number: 7, title: 'Deposit', purpose: 'deposit', status: 'open', amount_cents: 30000, processing_since: null, due_date: null, payment_for: null, recurring_id: null, stripe_url: 'https://pay.example/x', first_sent_at: ago(80), link_gen: 1, created_by: 'x', send_on_due: null, created_at: ago(80), deleted_at: null, ...o });
{ seed({ props: [prop(P1, 'accepted', 60000, 90)], cons: [con(C1, 'sent', 80)], invoices: [deposit()] });
  await sign(C1); const [n, m] = [row('signed')[0], told()[0]];
  ok('the studio’s email says Start building comes once the deposit is paid, as its notice does', !!m && m.html.includes('Once their deposit is paid, press Start building on the deal: their project starts') && !/whenever you’re ready/.test(m.html + n.body) && n.headline === 'Agreement signed — Bakery site' && n.body.includes('Once their deposit is paid, press Start building on their deal:'), JSON.stringify([n, m?.html.slice(-500)])); }
{ seed({ props: [prop(P1, 'accepted', 60000, 90)], cons: [con(C1, 'sent', 80)], invoices: [deposit()] });
  refuse = /presence_invoices\?.*purpose=eq\.deposit/; const r = await sign(C1); refuse = null; const [n, m] = [row('signed')[0], told()[0]], says = 'We couldn’t check whether a deposit is still to pay, so look at their invoices first. Then press Start building on ';
  ok('a deposit that can’t be read isn’t “none”: the notice and the email say it couldn’t be checked, and the deal stays where it is', r.status === 200 && n.headline === 'Agreement signed — Bakery site' && n.body.includes(says + 'their deal:') && m?.html.includes(says + 'the deal:') && db.tables.presence_deals[0].stage === 'contract', JSON.stringify([r.status, n, m?.html.slice(-500), db.tables.presence_deals[0].stage])); }
{ const member = { id: id('8', 2), agency_id: id('8', 1), email: 'owner@studio.test', user_id: OWNER, role: 'owner', status: 'active', home_site_id: SITE }, who = { kind: 'client', userId: OWNER, email: 'owner@studio.test', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
  const home = () => quiet(async () => (await A.handleAgency(new Request('https://fn.test/functions/v1/presence/agency/needs-you?fresh=1', { method: 'GET', headers: { 'x-dds-user-jwt': 'jwt-owner' } }), '/agency/needs-you', 'GET', member, who, {})).json());
  const at = (event, h, headline) => ({ id: event, site_id: SITE, client_id: CLIENT, kind: 'deal_signed', period: `${event}:${DEAL}`, headline, body: 'x', status: 'active', created_at: ago(h) });
  const signed = { ...con(C1, 'signed', 80), body: 'A 50% deposit is due when you sign.' };
  seed({ props: [prop(P1, 'accepted', 60000, 90)], cons: [signed], invoices: [deposit()], notices: [at('accepted', 89, 'Proposal accepted — Bakery site')] });
  let b = await home(); await taps();
  ok('Home: the deposit’s own row doesn’t keep “Proposal accepted, send the agreement” alive once that agreement is out', row('accepted')[0].status !== 'active' && b.data?.partial === false, JSON.stringify([row('accepted')[0].status, JSON.stringify(b).slice(0, 700)]));
  seed({ props: [prop(P1, 'accepted', 60000, 90)], cons: [signed], invoices: [deposit()], notices: [at('signed', 79, 'Agreement signed — ready to start building Bakery site')] });
  refuse = /presence_contracts\?/; b = await home(); refuse = null; await taps(); const said = JSON.stringify(b);
  ok('Home: with the deals’ next steps unread, a signature opens the deal and never says to start building', said.includes('signed the agreement') && said.includes('Open deal') && !/start building/i.test(said), said.slice(0, 900)); }

// ═══ the row stays: only what happened after it settles it ═══
{ const at = (event, h, x = {}) => ({ id: `${event}${h}`, site_id: SITE, client_id: CLIENT, kind: 'deal_signed', period: `${event}:${DEAL}`, headline: event === 'signed' ? 'Agreement signed — ready to start building Bakery site' : 'They accepted another proposal — Bakery site', body: 'x', status: 'active', tier: 'needs_you', created_at: h === null ? null : ago(h), ...x });
  const kept = (rows) => F.renderableNotices(rows, null).keep.map((n) => n.id).join();
  ok('the Inbox: accepted, then signed: the accept is done, as before', kept([at('accepted', 5), at('signed', 2)]) === 'signed2');
  ok('…signed, then another accepted: both stay', kept([at('accepted', 2), at('signed', 5)]) === 'accepted2,signed5');
  ok('…with no times to go by, the accept is done, as before', kept([at('accepted', null), at('signed', null)]) === 'signednull');
  const stale = (rows, deal) => N.staleDealNotices(rows, { [DEAL]: { stage: 'won', converted_client_id: CUSTOMER, ...deal } }).map((n) => n.id).join();
  ok('Home: accepted before they became a customer is settled; accepted since is not', stale([at('accepted', 9)], { converted_at: ago(5) }) === 'accepted9' && stale([at('accepted', 2)], { converted_at: ago(5) }) === '');
  ok('…a customer with no date on file: settled, as before', stale([at('accepted', 2)], { converted_at: null }) === 'accepted2');
  // the bell's own route counts the row, and clears nothing it shouldn't
  seed({ props: [prop(P1, 'accepted', 60000, 90)], cons: [con(C1, 'signed', 80)], notices: [at('signed', 50), at('accepted', 1)] });
  const principal = { kind: 'client', userId: OWNER, email: 'owner@studio.test', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
  await quiet(() => W.handlePortalContext('jwt', { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, principal, {})); await taps();
  ok('loading any page leaves a proposal accepted since the signature on the bell', row('accepted')[0].status === 'active' && row('signed')[0].status === 'active', JSON.stringify(db.tables.presence_plan_notices.map((n) => [n.period.slice(0, 8), n.status])));
  // Home's own route, which clears the settled rows for good: an extra accepted by a customer stays and is listed
  seed({ props: [prop(P1, 'accepted', 60000, 90)], notices: [at('accepted', 1)], deal: { stage: 'won', converted_client_id: CUSTOMER, converted_at: ago(50) } });
  const member = { id: id('8', 2), agency_id: id('8', 1), email: 'owner@studio.test', user_id: OWNER, role: 'owner', status: 'active', home_site_id: SITE };
  const home = await quiet(async () => { const r = await A.handleAgency(new Request('https://fn.test/functions/v1/presence/agency/needs-you?fresh=1', { method: 'GET', headers: { 'x-dds-user-jwt': 'jwt-owner' } }), '/agency/needs-you', 'GET', member, principal, {}); return { status: r.status, body: await r.json().catch(() => null) }; }); await taps();
  ok('opening Home keeps an extra accepted by someone already a customer, and lists it', home.status === 200 && row('accepted')[0].status === 'active' && JSON.stringify(home.body).includes('accepted another proposal'), JSON.stringify([home.status, row('accepted')[0].status, JSON.stringify(home.body).slice(0, 300)]));
  const list = (rows, deal) => N.buildNeedsYou({ sites: [], own: { site_id: SITE, notices: rows, deals: { [DEAL]: { stage: 'won', contact_name: '', ...deal } } } }).filter((r) => /^deal:/.test(r.key));
  const x = list([at('accepted', 1)], { converted_client_id: CUSTOMER, converted_at: ago(50) })[0];
  ok('Home’s row: the deal by name, “accepted another proposal”, Open deal', !!x && x.name === 'Bakery site' && x.what === 'accepted another proposal — bill it or send its agreement' && x.verb === 'Open deal', JSON.stringify(x));
  const y = list([at('signed', 1, { headline: 'They signed another agreement — Bakery site' })], { converted_client_id: CUSTOMER, converted_at: ago(50) })[0];
  ok('…a second signature on a started project: nothing to start, so it opens the deal', !!y && y.name === 'Bakery site' && y.what === 'signed another agreement' && y.verb === 'Open deal' && !/#convert/.test(y.href), JSON.stringify(y));
  const z = list([at('signed', 1)], { converted_client_id: null })[0];
  ok('…the first signature still says Start building, and goes to it', !!z && z.what === 'signed the agreement — start building' && z.verb === 'Start building' && /#convert$/.test(z.href), JSON.stringify(z)); }

// ═══ the client's thank-you knows about a deposit asked for since ═══
{ const dep = (x) => ({ id: id('6', 1), site_id: SITE, deal_id: DEAL, title: 'Deposit', purpose: 'deposit', status: 'open', amount_cents: 2500, stripe_url: 'https://pay.example/d', paid_at: null, processing_since: null, first_sent_at: null, created_at: ago(1), deleted_at: null, ...x });
  const view = async (inv) => { seed({ props: [prop(P1, 'accepted', 60000, 90), prop(P2, 'accepted', 5000, 20)], invoices: [inv] }); const token = await S.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600, p: P2 }, secret); return (await (await S.handleSalesPublicView(new Request('https://fn.test/x'), token, {})).json()).data.deposit; };
  ok('a deposit emailed since the extra is known to be in their email', (await view(dep({ first_sent_at: ago(1) })))?.emailed === true);
  ok('…one saved without sending is not', (await view(dep()))?.emailed === false); }

// ═══ the first job's agreement is still an unsent draft (live check, Dec 21) ═══
{ const X = await import('../../supabase/functions/presence/lib/next_step.ts');
  const draft = (cid, h, covers) => ({ ...con(cid, 'draft', h), sent_at: null, terms_snapshot: covers ? { covers } : {} });
  const view = async (cons, p = P2) => { seed({ props: [prop(P2, 'accepted', 5000, 20), prop(P1, 'accepted', 60000, 90)], cons }); const token = await S.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600, p }, secret); const d = (await (await S.handleSalesPublicView(new Request('https://fn.test/x'), token, {})).json()).data; return `${d.extra === true}/${d.contract_pending}`; };
  ok('the extra job’s page: a draft for the first job is not its agreement, so it says thank you', await view([draft(C1, 80, [P1])]) === 'true/false', await view([draft(C1, 80, [P1])]));
  ok('…nor is one from before drafts said what they cover', await view([draft(C1, 80)]) === 'true/false');
  ok('…nor one written since, for the first job only', await view([draft(C1, 2, [P1])]) === 'true/false');
  ok('a draft for the extra is: its agreement is on its way', await view([draft(C2, 2, [P1, P2])]) === 'true/true' && await view([draft(C2, 2)]) === 'true/true');
  ok('the first job’s own page still counts its draft', await view([draft(C1, 80, [P1])], P1) === 'false/true', await view([draft(C1, 80, [P1])], P1));

  // Needs you and the bell list the deal's next step in place of the notice, so the step says it is another
  const one = [{ ...prop(P1, 'accepted', 60000, 90) }], two = [prop(P2, 'accepted', 5000, 20), ...one], step = (proposals, contracts = []) => X.nextStep({ deal: { id: DEAL, stage: 'proposal' }, proposals, contracts, invoices: [], today: '2026-12-13' });
  ok('one yes reads as it did', step(one).title === 'They said yes. Write the agreement.' && step(one, [draft(C1, 80)]).title === 'They said yes. Write the agreement.');
  ok('a second yes says it is another, with the first agreement a draft or not written', [step(two), step(two, [draft(C1, 80, [P1])])].every((n) => n.title === 'They accepted another proposal. Write the agreement.' && n.key.startsWith('agreement:')), JSON.stringify([step(two).title, step(two, [draft(C1, 80, [P1])]).title]));
  const notice = { id: 'n1', site_id: SITE, client_id: CLIENT, kind: 'deal_signed', period: `accepted:${DEAL}`, headline: 'They accepted another proposal — Bakery site', body: 'x', status: 'active', tier: 'needs_you', created_at: ago(1) };
  const list = (job, head) => N.buildNeedsYou({ sites: [], nextJobs: [{ deal_id: DEAL, deal_title: 'Bakery site', key: job.key, title: job.title, verb: 'Open', href: '/x' }], own: { site_id: SITE, notices: [{ ...notice, ...(head ? { headline: head } : {}) }], deals: { [DEAL]: { stage: 'contract', contact_name: '' } } } }).filter((r) => /^(deal|next):/.test(r.key)).map((r) => r.what);
  ok('Needs you: one row, and it says another proposal', JSON.stringify(list(step(two))) === '["they accepted another proposal. Write the agreement."]', JSON.stringify(list(step(two))));
  const build = { key: 'build:start', title: 'They signed. Start building.' };
  ok('…a next step about something else doesn’t hide it', list(build).length === 2 && list(build).some((w) => /^accepted another proposal/.test(w)), JSON.stringify(list(build)));
  ok('…and a first yes is still the next step’s one row', list(step(one), 'Proposal accepted — Bakery site').length === 1); }
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
