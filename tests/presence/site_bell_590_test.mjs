// ── Builder item 590: a site's own bell gets its words right ──────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/site_bell_590_test.mjs
// The Nov 30 2026 hands-on test read, on a live site for a business that goes to its customers:
//   "Someone reached out through your website"  though the booking line beside it named the person
//   "2 need you"                                counting a Search Console tip Home doesn't count
//   "Your website is ready when you are"        hours after it went live
//   "…name, address, phone … differ from place to place"  though it has no address, on purpose
// This drives the code behind each; wave2_bets_test drives the whole feed. Every name is made up.
import { pinClock } from './clock.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
pinClock('2026-12-20T18:00:00Z');
const db = installFakePostgrest();   // builder item 914: "ready when you are" asks how much is still in the way
const P = '../../supabase/functions/presence';
const F = await import(`${P}/lib/inbox_feed.ts`);
const M = await import(`${P}/routes/moments.ts`);
const { overOnceLive } = await import(`${P}/moments/contract.ts`);
const { momentize } = await import(`${P}/moments/rules.ts`);
const { runProviders } = await import(`${P}/evidence/providers.ts`);
const { OPTIMIZATION_PROVIDERS } = await import(`${P}/optimization/providers.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

// ═══ who wrote ═══
{
  const e = (id, name, over = {}) => ({ id, name, email: '', phone: '', ...over });
  const none = new Set();
  eq('one: it names who wrote, and points at that enquiry', F.newEnquiryLine([e('e1', 'Rhea Stone')], none, 1), { headline: 'New enquiry from Rhea Stone', body: 'They wrote through your website and are waiting to hear back.', id: 'e1' });
  eq('…with no name, their email, then their phone', [F.newEnquiryLine([e('e1', '', { email: 'rhea@harbor.example' })], none, 1)?.headline, F.newEnquiryLine([e('e1', ' ', { phone: '(818) 555-0142' })], none, 1)?.headline], ['New enquiry from rhea@harbor.example', 'New enquiry from (818) 555-0142']);
  eq('…with none of them, the words as they were', F.newEnquiryLine([e('e1', '')], none, 1)?.headline, 'A new enquiry came in');
  eq('one a reminder already names is left to it', F.newEnquiryLine([e('e1', 'Rhea Stone'), e('e2', 'Theo Marsh')], new Set(['e1']), 1), { headline: 'New enquiry from Theo Marsh', body: 'They wrote through your website and are waiting to hear back.', id: 'e2' });
  eq('two, then more: the newest two are named and the rest counted', [F.newEnquiryLine([e('e1', 'Rhea Stone'), e('e2', 'Theo Marsh')], none, 2)?.body, F.newEnquiryLine([e('e1', 'Rhea Stone'), e('e2', 'Theo Marsh'), e('e3', 'Ada Park'), e('e4', 'Lee')], none, 4)], ['From Rhea Stone and Theo Marsh. They’re waiting to hear back.', { headline: '4 new enquiries came in', body: 'From Rhea Stone, Theo Marsh and 2 more. They’re waiting to hear back.', id: null }]);
  eq('none: no line', F.newEnquiryLine([], none, 0), null);
}

// ═══ what it counts ═══
{
  const bell = (kinds) => F.studioBellCount({ notices: kinds.map((kind) => ({ kind })), newEnquiries: 1, proposedPlans: 0, proposedWrites: 0, filesPending: 0, openFeedback: 0, openSupport: 0, clientEvents: [], lastSeenAt: null });
  eq('the Search Console tip is an update, so the bell reads 1 for the enquiry, as Home does', [F.noticeTier('search_setup'), bell(['search_setup'])], ['update', 1]);
  eq('…what does need someone still counts', bell(['search_setup', 'site_down', 'publish_failed']), 3);
}

// ═══ "Your website is ready when you are" ═══
{
  const rows = [
    { id: 'm1', moment_key: 'first_publish', moment_type: 'needs_attention', headline: 'Your website is ready when you are.', summary: 's', tone: 'encouraging', dismissable: true, importance: 4, created_at: '2026-12-20T10:00:00Z', expires_at: '2027-01-03T00:00:00Z' },
    { id: 'm2', moment_key: 'add_photos', moment_type: 'opportunity', headline: 'Your site could use some photographs.', summary: 's', tone: 'encouraging', dismissable: true, importance: 2, created_at: '2026-12-20T10:00:00Z', expires_at: '2027-01-03T00:00:00Z' },
  ];
  const list = async (site) => { const r = await M.handleMomentsList(async () => ({ ok: true, json: rows }), { id: 's1', ...site }, {}); return (await r.json()).data; };
  db.reset({ presence_sites: [{ id: 's1', unfinished_sections: 0, last_change_at: null }] });
  eq('before the first publish, with nothing in its way, it is said', (await list({ status: 'ready', last_published_at: null })).map((m) => m.id), ['m1', 'm2']);
  db.tables.presence_sites[0].unfinished_sections = 2;
  eq('…while something is, it isn’t (item 914, owner_words_914_test)', (await list({ status: 'ready', last_published_at: null })).map((m) => m.id), ['m2']);
  const live = await list({ status: 'live', last_published_at: '2026-12-20T17:00:00Z' });
  eq('the moment the site is live it is gone, the rest stay', live.map((m) => m.id), ['m2']);
  ok('…and what the page gets holds nothing of the engine’s own', !('moment_key' in live[0]) && !('importance' in live[0]), JSON.stringify(live[0]));
  eq('…taken offline later, it is not said again: the site has gone live once', (await list({ status: 'paused', last_published_at: '2026-12-20T17:00:00Z' })).map((m) => m.id), ['m2']);
  eq('advice worked out before the publish makes no new one', [overOnceLive({ rule: 'rec_site_not_yet_live' }, true), overOnceLive({ rule: 'rec_site_not_yet_live' }, false), overOnceLive({ rule: 'rec_opt_photos' }, true)], [true, false, false]);
}

// ═══ the details that aren't on the home page ═══
{
  const HTML = '<h1>Copper Line Plumbing</h1><p>We come to you.</p>';
  const draft = (loc) => ({ identity: { business_name: 'Copper Line Plumbing', phone: '(818) 555-0199', description: 'x' }, locations: [{ address_line1: '12 Hidden Street', city: 'Burbank', postal_code: '91502', hours: [{ day: 1, closed: false, intervals: [{ open: '08:00', close: '17:00' }] }], ...loc }], offerings: [], faqs: [], updates: [], pages: [] });
  const evidence = (loc, html) => runProviders({ site: { id: 's1', status: 'live', client_id: 'c1' }, now: '2026-12-20T12:00:00.000Z', draft: draft(loc), live: draft(loc), lastLiveAt: null, everPublished: true, fileMap: {}, fileMapFrom: 'draft', pages: [{ path: '/', html }], mediaRows: [], usedMediaIds: [], lastOfferingChangeAt: null, lastLocationChangeAt: null,
    oldestUnpublishedChangeAt: null, unpublishedChangeEvents: 0, liveFetch: null, opt: null, connected: [], connectedPrior: [], industry: 'plumber', external: false }, OPTIMIZATION_PROVIDERS.filter((p) => ['aeo', 'local_presence_deep'].includes(p.name))).items.filter((x) => ['aeo.citation_facts_incomplete', 'local_presence.nap_inconsistent'].includes(x.type));
  const said = (loc, html = HTML) => { const ev = evidence(loc, html); if (!ev.length) return null; const m = momentize([{ recommendation_hash: 'h', rule: 'rec_opt_details_everywhere', priority: 'high', audience: 'customer', status: 'active', value_dimensions: [], timing: 'soon', expires_at: '2027-02-01T00:00:00Z', evidence: ev }], { siteId: 's1', now: '2026-12-20T12:00:00.000Z', previous: {}, dismissals: {} }).moments[0]; return m && [m.headline, m.summary]; };
  const goes = said({ goes_to_customers: true });
  eq('a business that goes to its customers: only what it really lacks', goes?.[0], 'Your phone number and your opening hours aren’t on your home page.');
  ok('…and its address is never brought up', !/address/i.test(goes?.join(' ') || ''), goes?.join(' '));
  eq('a shopfront is still asked for its street', said({ goes_to_customers: false })?.[0], 'Your street address, your phone number and your opening hours aren’t on your home page.');
  eq('one missing thing reads as one', said({ goes_to_customers: true }, `${HTML}<p>Open 8am to 5pm</p>`)?.[0], 'Your phone number isn’t on your home page.');
  eq('two different phone numbers say that', said({ goes_to_customers: true }, `${HTML}<p>Open 8am. (818) 555-0199 or (818) 555-0142</p>`)?.[0], 'Your site shows two phone numbers.');
  eq('all there: nothing is said', said({ goes_to_customers: true }, `${HTML}<p>Open 8am. (818) 555-0199</p>`), null);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
