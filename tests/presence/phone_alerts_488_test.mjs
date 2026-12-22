// ── Builder item 488 (Dec 6 2026): a client's phone alerts are their portal's own, in their studio's name ──
//   deno run --allow-read --allow-env --allow-net tests/presence/phone_alerts_488_test.mjs
// Drives the real code on the in-memory PostgREST:
//   · a notice raised on a studio's client's site (site down, a domain to renew, email to set up) is
//     never pushed to that client's phone; one on a site that isn't a client's still is;
//   · the portal's own taps ("needs you" and "new message") are titled with the studio's name and
//     say what the email's subject says, never "Studio OS", and the hidden preview line never leads.
Deno.env.set('VAPID_PUBLIC_KEY', 'BPtest-public-key');   // pushToSite no-ops without keys; the subscription read is the attempt
Deno.env.set('VAPID_PRIVATE_KEY', 'test-private-key');
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';

const STUDIO = '11111111-1111-4111-8111-111111111111', CLIENT_SITE = '22222222-2222-4222-8222-222222222222', OWN_SITE = '33333333-3333-4333-8333-333333333333';
const CLIENT = '44444444-4444-4444-8444-444444444444', PROJECT = '55555555-5555-4555-8555-555555555555';
const db = installFakePostgrest({});
const reads = [];
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => { reads.push(String(url)); if (new URL(String(url)).hostname === 'api.resend.com') return new Response('{}', { status: 401 }); return inner(url, init); };
const SB = await import('../../supabase/functions/presence/lib/service_bridge.ts');
const N = await import('../../supabase/functions/presence/lib/notice.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const settle = () => new Promise((r) => setTimeout(r, 60));
const pushedTo = (site) => reads.some((u) => u.includes('presence_push_subscriptions') && u.includes(`site_id=eq.${site}`));

db.tables.presence_service_links = [{ id: 'l1', agency_site_id: STUDIO, project_id: PROJECT, customer_client_id: CLIENT, customer_site_id: CLIENT_SITE, status: 'active', created_at: '2026-11-01T00:00:00Z' }];
db.tables.presence_projects = [{ id: PROJECT, site_id: STUDIO, name: 'Bakery website', client_visible: true, deleted_at: null }];   // builder 954: a link is always to a real project, shown to its client
db.tables.clients = [{ id: CLIENT, email: 'pat@bakery.example', name: 'Bakery' }];
db.tables.presence_identity = [{ site_id: STUDIO, business_name: 'Marlow & Co' }];

// ═══ who is a client ═══
const SENDER = await import('../../supabase/functions/presence/lib/sender.ts');   // builder item 770: the one helper
ok('a site an active link names as the customer’s is a client’s', await SENDER.isClientSite(CLIENT_SITE) === true);
ok('a site no link names (the studio’s own, a self-run business) is not', await SENDER.isClientSite(OWN_SITE) === false && await SENDER.isClientSite(STUDIO) === false);
ok('no site id: not a client’s', await SENDER.isClientSite('') === false);

// ═══ notices ═══
reads.length = 0;
await N.raiseNoticeDetailed({ siteId: CLIENT_SITE, clientId: CLIENT, kind: 'site_down', period: '2026-12-06', headline: 'Bakery’s website isn’t answering', body: 'Checked twice in a row.' });
await settle();
ok('a notice on a client’s site is raised for the studio, and never pushed to the client’s phone', (db.tables.presence_plan_notices || []).some((n) => n.site_id === CLIENT_SITE) && !pushedTo(CLIENT_SITE));
reads.length = 0;
await N.raiseNoticeDetailed({ siteId: OWN_SITE, clientId: crypto.randomUUID(), kind: 'site_down', period: '2026-12-06', headline: 'Your website isn’t answering', body: 'Checked twice in a row.' });
await settle();
ok('a notice on a site that isn’t a client’s still goes to its own phones', pushedTo(OWN_SITE));
// builder item 770: a read that fails is never taken for "not a client's"
reads.length = 0; SENDER.forgetClientSites(); db.fail.add('presence_service_links');
await N.raiseNoticeDetailed({ siteId: OWN_SITE, clientId: crypto.randomUUID(), kind: 'site_down', period: '2026-12-07', headline: 'Your website isn’t answering', body: 'Checked twice in a row.' });
await settle(); db.fail.delete('presence_service_links'); SENDER.forgetClientSites();
ok('…and when it can’t be told whose site it is, it goes to no phone at all', !pushedTo(OWN_SITE));

// ═══ the portal's own taps ═══
const taps = [];
SB.portalTaps.send = async (siteId, msg) => { taps.push({ siteId, ...msg }); };
await SB.emailBridgedCustomer(STUDIO, PROJECT, 'Your website draft is ready for your OK', '<!--pre:Have a look when you can-->\n<p>Here is the first draft.</p>', { approval: '66666666-6666-4666-8666-666666666666' });
const t = taps[0] || {};
ok('a "needs you" tap goes to the client’s own site, titled with the studio’s name', taps.length === 1 && t.siteId === CLIENT_SITE && t.title === 'Marlow & Co' && t.tag === 'portal:needs-you', JSON.stringify(t));
ok('…and says what the email’s subject says, once (no hidden preview line in front)', t.body === 'Your website draft is ready for your OK' && t.url === `https://app.test/client.html?project=${PROJECT}`);
taps.length = 0;
await SB.emailBridgedCustomer(STUDIO, PROJECT, 'Marlow & Co sent you a message', '<p>Morning! A quick question about your hours.</p>');
ok('a new message is its own kind of tap, in the studio’s name', taps.length === 1 && taps[0].tag === 'portal:message' && taps[0].title === 'Marlow & Co' && taps[0].body === 'Marlow & Co sent you a message');
taps.length = 0;
await SB.emailCustomerByClient(STUDIO, CLIENT, 'Marlow & Co replied to your request', '<p>We fixed the menu.</p>', { support: '77777777-7777-4777-8777-777777777777' });
ok('a reply to their request taps them too, opening that conversation', taps.length === 1 && taps[0].title === 'Marlow & Co' && taps[0].tag === 'portal:message' && taps[0].url === 'https://app.test/client.html?support=77777777-7777-4777-8777-777777777777');
ok('a studio that never named itself is "Your studio", never the platform', SB.pushTitle('Studio OS') === 'Your studio' && SB.pushTitle('') === 'Your studio' && SB.pushTitle('  Marlow   & Co ') === 'Marlow & Co');

console.log(`\n════ PHONE ALERTS (builder item 488): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
