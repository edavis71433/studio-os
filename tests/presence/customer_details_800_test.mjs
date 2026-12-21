// ── Builder item 800, after PR 723: Customer details in search at the studio's level, and the last "Open record" ──
//   deno run --allow-read --allow-env --allow-net tests/presence/customer_details_800_test.mjs
//
// The live check after PR 723 (Dec 20, 3:38 to 3:48 PM Pacific) found search for "Customer details" said
// "Nothing matches" at the studio's level (it worked only inside a client), and "Open record" still the
// words in Inbox ("Open full record"), on Home's Needs you money rows and on Today's money band. Customers'
// People tab said it too, and Help said "someone's record". Create has no Customer details or Monthly care
// to rename: PR 715 changed its "open their record first" to "open their page first". This drives:
//   1  lib/navigation.ts buildNav: a Customer details place at the studio's level (and an owner's), search
//      only, that opens Customers and says to pick a customer; inside a client it is still their page
//   2  shell.js's search (its search-pure block, run as frame_r10_test runs it) over the real menus:
//      "Customer details", "record", "customer record" and "client details" find it first at both levels,
//      "monthly care" still finds Monthly care, "dns record" and "email record" still find Domain & email
//   3  the words people read: Needs you's money button, Inbox's link, Today's band, Customers' People tab, Help
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note ? '— ' + note : ''); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

const N = await import('../../supabase/functions/presence/lib/navigation.ts');
const CAPS = ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'];
const ctx = (x = {}) => ({ role: 'business_owner', edition: 'presence', capabilities: CAPS, isAgency: true, isOperator: false, scoped: false, siteLive: true, ...x });
const items = (nav) => nav.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label })));
const studio = N.buildNav(ctx()), client = N.buildNav(ctx({ scoped: true })), owner = N.buildNav(ctx({ isAgency: false }));

// ═══ 1. the place ═══
{
  const cd = items(studio).filter((i) => i.label === 'Customer details');
  eq('studio level: one Customer details place', cd.length, 1);
  ok('…that opens Customers, where each row has Customer details', cd[0]?.href === '/customers.html' && cd[0]?.section === 'Customers');
  ok('…search only: the menu never draws it', cd[0]?.hidden === true);
  eq('…and search says to pick a customer', cd[0]?.say, 'Pick a customer to see theirs');
  ok('…keyed record, so the words for the customer’s page are one list', cd[0]?.key === 'record');
  const mine = items(client).filter((i) => i.label === 'Customer details');
  ok('inside a client: Customer details is still that client’s own page, drawn in the menu', mine.length === 1 && mine[0].href === '/crm.html' && !mine[0].hidden && !mine[0].say);
  ok('an owner’s Customers has it too (their rows say Customer details)', items(owner).some((i) => i.label === 'Customer details' && i.href === '/customers.html' && i.hidden));
  eq('the studio’s drawn menu is unchanged', N.buildNav(ctx()).filter((s) => !s.utility && s.items.some((i) => !i.hidden)).map((s) => s.label),
    ['Home', 'Inbox', 'To-dos', 'Customers', 'Sites', 'Projects', 'Pipeline', 'Documents', 'Invoices', 'Files', 'Analytics']);
}

// ═══ 2. search finds it ═══
{
  const shell = read('shell.js');
  const a = shell.indexOf('/* search-pure:start'), b = shell.indexOf('/* search-pure:end */');
  ok('shell.js has its search block', a > 0 && b > a);
  const S = new Function(shell.slice(a, b) + '\nreturn { srMatch, SR_WORDS };')();
  // as shell.js flatten() makes them
  const flat = (nav) => nav.flatMap((s) => s.items.map((i) => ({ key: i.key, label: i.label, href: i.href, section: s.label, desc: i.desc || '', words: i.words || S.SR_WORDS[i.key] || '', say: i.say || '' })));
  ok('flatten carries a place’s say line to the search row', /say: i\.say \|\| ""/.test(shell) && /snippet: d\.say \|\| ''/.test(shell));
  const at = (nav) => (q) => { const d = S.srMatch(flat(nav), q)[0]; return d ? `${d.label} ${d.href}` : 'nothing'; };
  for (const [who, nav, href] of [['the studio’s level', studio, '/customers.html'], ['the studio’s level, its own site not live', N.buildNav(ctx({ siteLive: false })), '/customers.html'], ['inside a client', client, '/crm.html'], ['an owner', owner, '/customers.html']]) {
    const first = at(nav);
    for (const q of ['Customer details', 'customer details', 'record', 'customer record', 'client details'])
      eq(`${who}: "${q}" finds Customer details first`, first(q), `Customer details ${href}`);
    ok(`${who}: "dns record" and "email record" still find Domain & email`, first('dns record') === 'Domain & email /presence.html#domain' && first('email record') === 'Domain & email /presence.html#domain');
  }
  eq('the studio’s level: "Monthly care" still finds Monthly care', at(studio)('Monthly care'), 'Monthly care /care.html');
  eq('…and "customers" still finds Customers first', at(studio)('customers'), 'Customers /customers.html');
}

// ═══ 3. the words people read ═══
{
  const needs = read('supabase/functions/presence/agency/needs_you.ts');
  ok('Needs you: a money row’s button says Customer details, never Open record', /verb: reminded \|\| !v\.deal_id \? 'Customer details' : 'Resend'/.test(needs) && !/'Open record'/.test(needs));
  const inbox = read('inbox.html');
  ok('Inbox: "Open customer details →" for a customer’s conversation and support request', (inbox.match(/Open customer details →/g) || []).length === 2);
  ok('Inbox: no "Open full record" left', !/Open full record/.test(inbox));
  ok('Today: the money band says Customer details, not Open record', />Customer details<\/a>`/.test(read('today.html')) && !/>Open record</.test(read('today.html')));
  ok('Customers: no "Open record" left on any row', !/>Open record</.test(read('customers.html')) && /\$\{cid\?'Customer details':'Details'\}/.test(read('customers.html')));
  ok('a Designer on a customer’s page reads "Customer details isn’t part of your role"', /crm: 'Customer details'/.test(read('shell.js')) && !/'This record'/.test(read('shell.js')));
  ok('Help: a call is logged from someone’s Customer details, not their record', read('help.html').includes('Log a call from someone’s Customer details') && !/someone’s record/.test(read('help.html')));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
