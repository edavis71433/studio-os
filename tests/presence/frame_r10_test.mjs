// ── Round ten, frame-r10: the grouped menu, plain names, search that answers everyday words,
//    and one Invite someone (builder items 799, 800, 804, 801; Dec 2026) ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/frame_r10_test.mjs [--update]
//
// The ease-of-use review (reports/ease-of-use-2026-12-15/REVIEW.md) found the studio's menu a
// flat list of 14, "Your menu" able to hide only 6 areas, "Record" and "Overview" naming a
// customer and a first page, "opening hours" finding nothing, "invite" offering no way to
// invite, and an invoice nobody sent reading "awaiting payment" in search. This drives the
// real code for each:
//   1  lib/navigation.ts buildNav: the studio's menu in Figma 1:2's order and groups, Prospects
//      and Client portal as tabs (search only), inside a client Home and Customer details,
//      Monthly care, and Your menu able to hide every area but Home and Settings
//   2  tests/e2e/helpers/nav-fixtures.json, the browser tests' studio and client menus and Your
//      menu's choices, is what buildNav makes (--update writes it again)
//   3  shell.js's search (its search-pure block, run as the page runs it) over the real menu
//      and Create's actions: the everyday words of the review each find their place first
//   4  routes/crm.ts /crm/search: an invoice nobody sent says "Not sent yet"
//   5  …and a database without the columns that say so answers from the older select (review of PR 715, S4)
//   6  …which reads and lists only the areas the caller's menu has, lib/search_areas.ts (review of PR 715, S3)
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note ? '— ' + note : ''); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

const N = await import('../../supabase/functions/presence/lib/navigation.ts');
const CAPS = ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'];
const ctx = (x = {}) => ({ role: 'business_owner', edition: 'presence', capabilities: CAPS, isAgency: true, isOperator: false, scoped: false, siteLive: true, ...x });
const drawn = (nav) => nav.filter((s) => !s.utility && s.items.some((i) => !i.hidden));
const labels = (secs) => secs.map((s) => s.label);
const itemOf = (nav, key) => nav.flatMap((s) => s.items.map((i) => ({ ...i, section: s.key }))).find((i) => i.key === key);

// ═══ 1. the menu ═══
{
  const nav = N.buildNav(ctx());
  eq('studio level: Home · Inbox · To-dos; Customers · Sites · Projects; Pipeline · Documents · Invoices; Files · Analytics (Figma 1:2)',
    labels(drawn(nav)), ['Home', 'Inbox', 'To-dos', 'Customers', 'Sites', 'Projects', 'Pipeline', 'Documents', 'Invoices', 'Files', 'Analytics']);
  eq('…under the headings Clients and Sales, Files and Analytics after them', drawn(nav).map((s) => s.group || ''), ['', '', '', 'clients', 'clients', 'clients', 'sales', 'sales', 'sales', 'more', 'more']);
  ok('eleven places, not fourteen', drawn(nav).length === 11);
  ok('Prospects is no place in the menu: a tab on Pipeline, still found by search', !drawn(nav).some((s) => s.key === 'prospects') && itemOf(nav, 'prospects')?.section === 'pipeline' && itemOf(nav, 'prospects')?.hidden === true && itemOf(nav, 'prospects')?.href === '/prospects.html');
  ok('Client portal is no place in the menu: a tab on Customers, still found by search', !drawn(nav).some((s) => s.key === 'client_portal') && itemOf(nav, 'client_portal')?.section === 'customers' && itemOf(nav, 'client_portal')?.hidden === true && itemOf(nav, 'client_portal')?.href === '/client-portal.html');
  eq('the foot: Your website (once live) and Settings, Settings last', nav.filter((s) => s.utility && s.items.some((i) => !i.hidden)).map((s) => s.label), ['Your website', 'Settings']);
  ok('a studio whose own site isn’t live here: no Your website in the foot', !N.buildNav(ctx({ siteLive: false })).some((s) => s.utility && s.key === 'website' && s.items.some((i) => !i.hidden)));
  // inside a client (builder item 800)
  const client = N.buildNav(ctx({ scoped: true }));
  eq('inside a client: Home · Website · Customer details · Project · Messages · Files', labels(drawn(client)), ['Home', 'Website', 'Customer details', 'Project', 'Messages', 'Files']);
  ok('…no Overview and no Record anywhere in it', !client.some((s) => s.label === 'Overview' || s.label === 'Record' || s.items.some((i) => i.label === 'Overview' || i.label === 'Record')));
  ok('…drawn without headings (the client’s own short list)', drawn(client).every((s) => !s.group));
  eq('Monthly care, not "This month"', itemOf(nav, 'care')?.label, 'Monthly care');
  ok('an owner’s menu keeps its order, ungrouped', labels(drawn(N.buildNav(ctx({ isAgency: false })))).join() === 'Today,Website,To-dos,Customers,Pipeline,Invoices,Documents,Projects,Inbox,Files,Analytics' && drawn(N.buildNav(ctx({ isAgency: false }))).every((s) => !s.group));
  // Your menu (builder item 799): every area but Home and Settings
  const keys = N.HIDEABLE_SECTIONS.map((h) => h.key);
  eq('Your menu offers every area, in the menu’s order', keys, ['inbox', 'todos', 'customers', 'sites', 'projects', 'pipeline', 'documents', 'invoices', 'files', 'analytics', 'website']);
  ok('…never Home or Settings', !keys.includes('home') && !keys.includes('settings'));
  ok('…each with its words and the menu’s group', N.HIDEABLE_SECTIONS.every((h) => h.label && h.what) && N.HIDEABLE_SECTIONS.filter((h) => h.group).length === 9);
  for (const k of keys) {
    const hid = N.buildNav(ctx({ hiddenSections: [k] }));
    const shown = hid.filter((s) => s.items.some((i) => !i.hidden)).map((s) => s.key);
    ok(`hiding ${k} takes it out of the menu and keeps it in search`, !shown.includes(k) && hid.some((s) => s.key === k));
  }
  ok('hiding them all leaves Home and Settings', JSON.stringify(N.buildNav(ctx({ hiddenSections: keys })).filter((s) => s.items.some((i) => !i.hidden)).map((s) => s.key)) === '["home","settings"]');
  eq('a stored list keeps only areas it knows', N.normalizeHidden({ hidden: ['todos', 'home', 'settings', 'prospects', 'analytics', 'todos'] }), ['todos', 'analytics']);
}

// ═══ 2. the browser tests' menus are buildNav's ═══
{
  const want = { studio_level: N.buildNav(ctx()), client: N.buildNav(ctx({ scoped: true })), hideable: N.HIDEABLE_SECTIONS };
  const path = new URL('tests/e2e/helpers/nav-fixtures.json', ROOT);
  const text = JSON.stringify(want, null, 1) + '\n';
  if (Deno.args.includes('--update')) Deno.writeTextFileSync(path, text);
  let have = '';
  try { have = Deno.readTextFileSync(path); } catch { /* missing */ }
  ok('tests/e2e/helpers/nav-fixtures.json is what buildNav makes (run this suite with --update after a menu change)', have === text);
}

// ═══ 3. search answers everyday words ═══
{
  const shell = read('shell.js');
  const a = shell.indexOf('/* search-pure:start'), b = shell.indexOf('/* search-pure:end */');
  ok('shell.js has its search block', a > 0 && b > a);
  const S = new Function(shell.slice(a, b) + '\nreturn { srMatch, srQuery, SR_WORDS };')();
  const cd = shell.slice(shell.indexOf('var CREATE_DESTS = ['), shell.indexOf('].map(function (d) { d.href = \'#create:\''));
  const CREATE = new Function(cd.replace('var CREATE_DESTS = ', 'return ') + '];')();
  ok('Create’s actions include Invite someone', CREATE.some((d) => d.create === 'invite' && d.label === 'Invite someone'));
  // as shell.js flatten() has them: a place's own words, else the shell's for its key
  const flat = (nav) => nav.flatMap((s) => s.items.map((i) => ({ key: i.key, label: i.label, href: i.href, section: s.label, desc: i.desc || '', words: i.words || S.SR_WORDS[i.key] || '' })));
  const keys = new Set([ctx(), ctx({ scoped: true }), ctx({ isAgency: false }), ctx({ role: 'designer', isAgency: false })].flatMap((c) => N.buildNav(c).flatMap((s) => s.items.map((i) => i.key))));
  eq('every word list in the shell names a place the menu has', Object.keys(S.SR_WORDS).filter((k) => !keys.has(k)), []);
  const dests = flat(N.buildNav(ctx({ siteLive: false }))).concat(CREATE);
  const first = (q) => S.srMatch(dests, q)[0];
  const firstOf = (q) => (first(q) || {}).label;
  const top = (q, n = 3) => S.srMatch(dests, q).slice(0, n).map((d) => d.label);
  // the review's words (builder item 804)
  eq('"opening hours" finds where hours are set', firstOf('opening hours'), 'Business details');
  eq('"hours" too', firstOf('hours'), 'Business details');
  eq('"change opening hours" (the filler dropped)', firstOf('change opening hours'), 'Business details');
  eq('"How do I change my hours?"', firstOf('How do I change my hours?'), 'Business details');
  eq('"invite" offers inviting someone first', firstOf('invite'), 'Invite someone');
  ok('…and the places that invite: Team, Client portal, Sharing & access', ['Team', 'Client portal', 'Sharing & access'].every((l) => S.srMatch(dests, 'invite').some((d) => d.label === l)));
  ok('"teammate" finds the team and Invite someone', top('teammate').includes('Team') && top('teammate').includes('Invite someone'));
  ok('"staff" finds the team', top('staff').includes('Team'));
  ok('"add a teammate" finds Invite someone', top('add a teammate').includes('Invite someone'));
  eq('"password" finds Change your password', firstOf('password'), 'Change your password');
  eq('"change my password" too', firstOf('change my password'), 'Change your password');
  eq('"logo" finds where the logo is set', firstOf('logo'), 'Photos and logo');
  ok('"photo" and "picture" find the photos', firstOf('photo') === 'Photos and logo' && top('picture').includes('Files'));
  eq('"Google" finds the website’s Google tab', firstOf('google'), 'Google');
  ok('"domain" finds Domains', top('domain').includes('Domains'));
  eq('"publish" finds Publish', firstOf('publish'), 'Publish');
  eq('"go live" finds Publish', firstOf('go live'), 'Publish');
  eq('"put my website live" finds Publish', firstOf('put my website live'), 'Publish');
  eq('"undo" finds Versions first', firstOf('undo'), 'Versions');
  ok('…and Recently deleted', top('undo').includes('Recently deleted'));
  eq('"bill" finds Invoices', firstOf('bill'), 'Invoices');
  ok('"invoice" finds Invoices and Send an invoice', top('invoice').includes('Invoices') && top('invoice').includes('Send an invoice'));
  ok('"who owes me" finds Invoices and Who owes you', top('who owes me').includes('Invoices') && top('who owes me').includes('Who owes you'));
  ok('"who owes me money" too', top('who owes me money').includes('Invoices'));
  eq('"monthly care" finds the care page', firstOf('monthly care'), 'Monthly care');
  eq('"retainer" too', firstOf('retainer'), 'Monthly care');
  eq('"to-do" finds To-dos', firstOf('to-do'), 'To-dos');
  eq('"prospects" still finds Prospects', firstOf('prospects'), 'Prospects');
  eq('"client portal" still finds Client portal', firstOf('client portal'), 'Client portal');
  // what it always did
  eq('a place by its own name', firstOf('pipeline'), 'Pipeline');
  eq('a part of a name while typing', firstOf('pipe'), 'Pipeline');
  eq('nothing typed lists every place', S.srMatch(dests, '').length, dests.length);
  eq('only filler words: nothing matches, so Ask for help is the answer', S.srMatch(dests, 'how do i').length, 0);
  eq('nonsense: nothing matches', S.srMatch(dests, 'zxqv').length, 0);
  eq('the filler is dropped before a plural loses its s ("this", "does")', S.srQuery('does this have hours'), ['hour']);
}

// ═══ 4. an invoice nobody sent says so in search ═══
{
  const S = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222', U = '33333333-3333-4333-8333-333333333333';
  const AG = '44444444-4444-4444-8444-444444444444', MEMBER = '55555555-5555-4555-8555-555555555555';
  const DEAL = 'aaaaaaaa-0000-4000-8000-000000000001', at = '2026-12-01T10:00:00Z';
  const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@studio.test' } } });
  const C = await import('../../supabase/functions/presence/routes/crm.ts');
  db.reset({
    presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: U }],
    presence_agencies: [{ id: AG, name: 'Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
    presence_agency_clients: [], presence_sites: [{ id: S, client_id: CLIENT, custom_domain: 'studio.example', status: 'live', edition: 'presence' }],
    presence_identity: [], clients: [], presence_service_links: [], presence_contacts: [], presence_deals: [], presence_projects: [],
    presence_invoices: [
      { id: 'ffffffff-0000-4000-8000-000000000001', site_id: S, title: 'Deposit', amount_cents: 260000, status: 'open', deal_id: DEAL, number: 21, deleted_at: null, created_at: at, stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null },
      { id: 'ffffffff-0000-4000-8000-000000000002', site_id: S, title: 'Deposit for the shop', amount_cents: 120000, status: 'open', deal_id: DEAL, number: 22, deleted_at: null, created_at: at, stripe_url: 'https://pay.example/x', first_sent_at: at, link_gen: 1, processing_since: null },
      { id: 'ffffffff-0000-4000-8000-000000000003', site_id: S, title: 'Deposit paid', amount_cents: 50000, status: 'paid', deal_id: DEAL, number: 23, deleted_at: null, created_at: at, stripe_url: 'https://pay.example/y', first_sent_at: at, link_gen: 1, processing_since: null },
    ],
    presence_form_submissions: [], presence_proposals: [], presence_estimates: [], presence_contracts: [], presence_deal_tasks: [], presence_tasks: [],
    presence_support_requests: [], presence_support_messages: [], presence_project_messages: [], presence_deal_events: [], presence_person_events: [], presence_relationship_notes: [],
  });
  const site = { id: S, client_id: CLIENT, status: 'live', edition: 'presence', custom_domain: 'studio.example' };
  const owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
  const r = await C.handleCrmSearch(new Request('https://fn.test/functions/v1/presence/crm/search?q=deposit'), 'jwt-owner', site, owner, {});
  const rows = (await r.json()).data?.results || [];
  const sub = (title) => (rows.find((x) => x.kind === 'invoice' && String(x.label).startsWith(title + ' —')) || {}).sub || '';
  ok('an invoice nobody sent: "Not sent yet"', /Not sent yet/.test(sub('Deposit')) && !/awaiting payment/.test(sub('Deposit')), sub('Deposit'));
  ok('one that went out and isn’t paid: "awaiting payment"', /awaiting payment/.test(sub('Deposit for the shop')), sub('Deposit for the shop'));
  ok('a paid one: "paid"', /paid$/.test(sub('Deposit paid')), sub('Deposit paid'));

  // ═══ 5. review of PR 715, S4: a database without the newer invoice columns answers from the older select ═══
  // (its rows can't say an invoice never went out, so they keep the words they had)
  {
    const inner = globalThis.fetch;
    globalThis.fetch = (url, init) => /\/rest\/v1\/presence_invoices\?.*first_sent_at/.test(String(url))
      ? Promise.resolve(new Response(JSON.stringify({ code: '42703', message: 'column presence_invoices.first_sent_at does not exist' }), { status: 400, headers: { 'content-type': 'application/json' } }))
      : inner(url, init);
    try {
      db.log.length = 0;
      const r2 = await C.handleCrmSearch(new Request('https://fn.test/functions/v1/presence/crm/search?q=deposit'), 'jwt-owner', site, { ...owner }, {});
      const rows2 = (await r2.json()).data?.results || [];
      const sub2 = (title) => (rows2.find((x) => x.kind === 'invoice' && String(x.label).startsWith(title + ' —')) || {}).sub || '';
      ok('S4: the older select is read when the newer columns are refused', db.reads('presence_invoices').some((c) => /select=id,title,amount_cents,status,deal_id,number,payment_for(&|$)/.test(c.url)), db.reads('presence_invoices').map((c) => c.url).join(' | '));
      ok('S4: …and every invoice is still found', ['Deposit', 'Deposit for the shop', 'Deposit paid'].every((t) => !!sub2(t)), JSON.stringify(rows2.map((x) => x.label)));
      ok('S4: …an open one says "awaiting payment", never a "Not sent yet" it can\'t know', /awaiting payment/.test(sub2('Deposit')) && !rows2.some((x) => /Not sent yet/.test(x.sub || '')), sub2('Deposit'));
    } finally { globalThis.fetch = inner; }
  }

  // ═══ 6. review of PR 715, S3: search reads and lists only the areas the caller's menu has ═══
  {
    const SA = await import('../../supabase/functions/presence/lib/search_areas.ts');
    const A = (x) => SA.searchAreas(N.buildNav(ctx(x)));
    const every = { people: true, websites: true, inbox: true, deals: true, money: true, projects: true, todos: true };
    eq('S3: a studio\'s menu has every area search reads', A(), every);
    eq('S3: so has a plain owner\'s', A({ isAgency: false }), every);
    eq('S3: an area the studio took out of its menu still counts (its items stay, search only)', A({ hiddenSections: ['customers', 'pipeline', 'documents', 'invoices', 'todos', 'projects', 'inbox', 'sites'] }), every);
    eq('S3: a plan without the customer areas (CMS): the website and the inbox only', A({ editionKey: 'cms_only' }), { people: false, websites: true, inbox: true, deals: false, money: false, projects: false, todos: false });
    eq('S3: a Designer: the website alone', A({ role: 'designer', capabilities: ['view_site', 'edit', 'comment', 'design'] }), { people: false, websites: true, inbox: false, deals: false, money: false, projects: false, todos: false });
    eq('S3: a reviewer: none', A({ role: 'client_reviewer', capabilities: ['view_shared', 'approve', 'export', 'comment'] }), { people: false, websites: false, inbox: false, deals: false, money: false, projects: false, todos: false });

    // the route: the same studio on a CMS plan reads and lists no person, deal, document or invoice
    const world = (plan) => ({
      ...structuredClone(db.tables),
      presence_entitlements: plan ? [{ client_id: CLIENT, product: 'presence', status: 'active', plan }] : [],
      presence_contacts: [{ id: 'dddddddd-0000-4000-8000-000000000001', site_id: S, name: 'Deposit Dana', email: 'dana@example.com', phone: '', company: '', notes: '', deleted_at: null, updated_at: at }],
      presence_deals: [{ id: DEAL, site_id: S, title: 'Deposit deal', stage: 'lead', notes: '', converted_client_id: null, deleted_at: null, updated_at: at }],
      presence_proposals: [{ id: 'acacacac-0000-4000-8000-000000000001', site_id: S, deal_id: DEAL, title: 'Deposit proposal', status: 'sent', created_at: at, deleted_at: null }],
      presence_form_submissions: [{ id: 'abababab-0000-4000-8000-000000000001', site_id: S, name: 'Deposit question', email: 'q@example.com', phone: '', message: 'Is a deposit needed?', spam: false, created_at: at }],
    });
    const kinds = async (plan) => {
      db.reset(world(plan));
      const r3 = await C.handleCrmSearch(new Request('https://fn.test/functions/v1/presence/crm/search?q=deposit'), 'jwt-owner', site, { ...owner }, {});
      return [...new Set(((await r3.json()).data?.results || []).map((x) => x.kind))].sort();
    };
    eq('S3: a studio\'s plan: the person, the deal, its proposal, the invoices and the enquiry', await kinds(null), ['contact', 'deal', 'enquiry', 'invoice', 'proposal']);
    eq('S3: a CMS plan: the enquiry alone', await kinds('cms_only'), ['enquiry']);
    const sales = ['presence_contacts', 'presence_deals', 'presence_proposals', 'presence_estimates', 'presence_contracts', 'presence_invoices', 'presence_deal_tasks', 'presence_tasks', 'presence_projects', 'presence_service_links'];
    ok('S3: …and none of those areas is even read', sales.every((t) => !db.reads(t).length), sales.filter((t) => db.reads(t).length).join(', '));

    // with PR 711: a teammate works on the studio's home with the seat their team role gives (lib/site_roles.ts
    // homeSeatRole, principal.member via 'studio'); their menu, and so their search, follows that seat
    const { homeSeatRole } = await import('../../supabase/functions/presence/lib/site_roles.ts');
    const seatOf = (role) => ({ ...owner, member: { site_id: S, role, can_publish: false, via: 'studio' } });
    const asSeat = async (who) => {
      db.reset(world(null));
      const r4 = await C.handleCrmSearch(new Request('https://fn.test/functions/v1/presence/crm/search?q=deposit'), 'jwt-owner', site, who, {});
      return [...new Set(((await r4.json()).data?.results || []).map((x) => x.kind))].sort();
    };
    eq('S3, PR 711: an Account manager is Staff on the home', homeSeatRole('account_manager'), 'business_staff');
    db.reset(world(null));   // the studio's own plan again (the check above left a CMS one)
    eq('S3, PR 711: …whose menu, and so whose search, has every area, Sales included', await SA.searchAreasFor(seatOf(homeSeatRole('account_manager')), 'jwt-owner', site, true), every);
    eq('S3, PR 711: …and finds the person, the deal, its proposal, the invoices and the enquiry', await asSeat(seatOf(homeSeatRole('account_manager'))), ['contact', 'deal', 'enquiry', 'invoice', 'proposal']);
    db.reset(world(null));
    eq('S3: a seat whose menu has no Sales (a Designer\'s, the website alone)', await SA.searchAreasFor(seatOf('designer'), 'jwt-owner', site, true), { people: false, websites: true, inbox: false, deals: false, money: false, projects: false, todos: false });
    eq('S3: …finds no person, deal, document, invoice or enquiry', await asSeat(seatOf('designer')), []);
    ok('S3: …and reads none of them', sales.every((t) => !db.reads(t).length) && !db.reads('presence_form_submissions').length, sales.concat('presence_form_submissions').filter((t) => db.reads(t).length).join(', '));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
