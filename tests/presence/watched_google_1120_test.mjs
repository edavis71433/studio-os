// ── Builder item 1120: one rule for where a website on its own host is, on the Google tab and behind it ──
//   deno run --allow-read --allow-env --allow-net tests/presence/watched_google_1120_test.mjs
//   With its address typed on its Sites card, a website's Google tab asked for that address again and called it critical,
//   Analytics counted it among the websites with no address on file, and the monthly AI check was paid for without looking
//   at the website. All of those read the address by lib/portal_address.ts elsewhereHost now, as the other pages have since 945.
//   And the tab's to-do list asked for what nothing here can put on a website we don't host.
// The real routes and jobs, on the strict pretend database. Fake names only.
import { db, world, client, front, tally, quiet, setting } from './elsewhere_world.mjs';

const S = '../../supabase/functions/presence/';
const { handleVisibility, handleVisibilityCheck } = await import(S + 'routes/visibility.ts');
const { handleAnalyticsDashboard, handleAnalyticsPortfolio } = await import(S + 'routes/analytics.ts');
const { aiInputsFor, runAiChecks } = await import(S + 'ops/ai_checks.ts');
const { speedSites } = await import(S + 'ops/speed_scores.ts');
const { searchTasks } = await import(S + 'lib/search_tools.ts');
const { ok, done } = tally();
const J = (x) => JSON.stringify(x);
const NOW = '2026-12-22T18:00:00.000Z';
const T = () => db.tables;
const reads = (ws) => { for (const t of ['presence_connections', 'presence_connected_data', 'presence_redirects', 'presence_health_days', 'presence_offerings', 'presence_visits', 'presence_search_terms', 'signals', 'tool_reports', 'presence_form_submissions', 'presence_support_requests', 'presence_invoices', 'presence_deals', 'presence_publishes', 'presence_ai_checks', 'tool_usage']) T()[t] ||= [];
  T().presence_locations.push({ site_id: ws, city: 'Burbank', region: 'CA', created_at: '2026-06-01T00:00:00+00:00' }); };
const tab = async (c) => (await front(() => handleVisibility(c.site(), {}))).body?.data;
const board = async (c) => (await front(() => handleAnalyticsDashboard(new Request('https://fn.test/x?period=30'), c.site(), {}))).body?.data;

// ═══ 1. The Google tab ═══
{
  world(NOW);
  const card = client({ name: 'Harbor Bakery', domain: 'harborbakery.example' }), typed = client({ name: 'Cedar Dental', record: 'cedardental.example' }), none = client({ name: 'Hill Flowers' });
  for (const c of [card, typed, none]) reads(c.ws);
  const a = await tab(card), b = await tab(typed), n = await tab(none);
  ok('typed on its Sites card: the Google tab knows it', a?.state === 'ready' && a.address?.url === 'https://harborbakery.example/', J([a?.state, a?.address]));
  ok('…and doesn’t ask for it again', a && !a.tasks.some((t) => t.key === 'address'), J(a?.tasks?.map((t) => t.title)));
  ok('…nor does the card about Google Search', a?.console?.readiness === 'connect', J(a?.console?.readiness));
  ok('typed on the customer’s page: as before', b?.state === 'ready' && b.address?.domain === 'cedardental.example' && !b.tasks.some((t) => t.key === 'address'), J([b?.state, b?.address]));
  ok('nobody gave one: it is asked for, first', n?.state === 'no_domain' && n.tasks[0]?.key === 'address' && n.console.readiness === 'no_domain', J(n?.tasks?.map((t) => t.title)));
  const both = client({ name: 'Two Places', domain: 'www.twoplaces.example', record: 'twoplaces.example' }); reads(both.ws);
  ok('the same website in both places: as its card spells it, as Domains and Health say it', (await tab(both))?.address?.domain === 'www.twoplaces.example', J((await tab(both))?.address));

  // the address can't be read: never "nobody told us"
  db.fail.add('presence_monitor_connections');
  const lost = await tab(typed);
  ok('its address can’t be read just now: the tab says so, and doesn’t ask for it', lost?.state === 'unread' && !lost.tasks.some((t) => t.key === 'address') && lost.console.readiness !== 'no_domain', J([lost?.state, lost?.console?.readiness, lost?.tasks?.map((t) => t.key)]));
  ok('…and the one on its card still shows', (await tab(card))?.state === 'ready');
  const no = await front(() => handleVisibilityCheck(typed.site(), {}));
  ok('…and Check my site says that too', no.status === 502 && /couldn’t read/.test(no.body?.message || ''), J(no));
  db.fail.delete('presence_monitor_connections');

  // what nothing here can put on a website we don't host
  ok('no search headline, description, phrase or llms.txt is asked for', a && a.tasks.every((t) => ['console', 'listing', 'follow'].includes(t.key)), J(a?.tasks?.map((t) => t.key)));
  ok('…and the tools and the phrases that work on a page’s own words aren’t there', a?.tools === null && a?.phrases === null, J([a?.tools, a?.phrases]));
}

// ═══ 2. The to-do list, by itself ═══
{
  const base = { edition: 'monitor', live: true, customDomain: false, hidden: true, console: true, listing: true, title: false, description: false, llms: false, followed: 0, review: [{ title: 'No phone number', priority: 'Fix now', fix: 'Add it.' }], phrases: [{ phrase: 'florist burbank', found: false }],
    issues: [{ type: 'seo.description_missing', severity: 'warning', n: 3 }, { type: 'accessibility.img_alt_missing', severity: 'warning', n: 4 }, { type: 'links.internal_broken', severity: 'critical', n: 1 }] };
  const t = searchTasks(base), at = Object.fromEntries(t.map((x) => [x.key, x]));
  ok('what our look at its pages found stays, and nothing about the draft kept here', J(t.map((x) => x.key).sort()) === J(['console', 'follow', 'health:accessibility.img_alt_missing', 'health:links.internal_broken', 'health:seo.description_missing', 'listing', 'review:no-phone-number']), J(t.map((x) => x.key)));
  ok('…its missing descriptions are for the website itself, not our Pages tab or Files', at['health:seo.description_missing']?.go === 'health' && at['health:accessibility.img_alt_missing']?.go === 'health' && !/Pages tab/.test(at['health:seo.description_missing'].sub), J([at['health:seo.description_missing'], at['health:accessibility.img_alt_missing']]));
  const here = searchTasks({ ...base, edition: 'presence', customDomain: true });
  ok('a site we host is asked as before', ['hidden', 'title', 'phrase:florist burbank', 'description', 'llms'].every((k) => here.some((x) => x.key === k && !x.done)) && here.find((x) => x.key === 'health:seo.description_missing').go === 'pages', J(here.map((x) => x.key)));
}

// ═══ 3. Analytics: one website, and the studio's list ═══
{
  world(NOW);
  const card = client({ name: 'Harbor Bakery', domain: 'harborbakery.example' }), typed = client({ name: 'Cedar Dental', record: 'cedardental.example', proof: 'verified' }), none = client({ name: 'Hill Flowers' });
  for (const c of [card, typed, none]) reads(c.ws);
  const a = await board(card), b = await board(typed), n = await board(none);
  ok('its Analytics knows the address typed on its Sites card', a && !a.website.search?.no_domain && a.website.hosting.domain === 'harborbakery.example' && a.website.hosting.domain_verified === false, J([a?.website?.search, a?.website?.hosting?.domain]));
  ok('…and the one on the customer’s page, proved', b?.website.hosting.domain === 'cedardental.example' && b.website.hosting.domain_verified === true, J(b?.website?.hosting));
  ok('…and says when nobody gave one', n?.website.search?.no_domain === true, J(n?.website?.search));
  const list = async () => { const d = (await front(() => handleAnalyticsPortfolio('jwt-owner', {}))).body?.data; return d && (d.insights.find((x) => x.key === 'search_no_domain') || {}); };
  const l = await list();
  ok('the studio’s Analytics asks for one address, the one nobody gave', l?.number === 1 && J(l.sites.map((s) => s.name)) === '["Hill Flowers"]', J(l));
  db.fail.add('presence_monitor_connections');
  ok('…and for none while they can’t be read', J(await list()) === '{}', J(await list()));
  const lost = await board(typed);
  ok('its address can’t be read: the numbers can’t be read just now, not “no address”', lost?.website.search?.unavailable === true, J(lost?.website?.search));
  db.fail.delete('presence_monitor_connections');
}

// ═══ 4. The AI check ═══
{
  world(NOW);
  const card = client({ name: 'Harbor Bakery', domain: 'harborbakery.example' }), typed = client({ name: 'Cedar Dental', record: 'cedardental.example' });
  reads(card.ws); reads(typed.ws);
  ok('the AI check looks at the website whose address is on its Sites card', (await aiInputsFor(card.site()))?.url === 'https://harborbakery.example/', J(await aiInputsFor(card.site())));
  ok('…and at one typed on the customer’s page', (await aiInputsFor(typed.site()))?.url === 'https://cedardental.example/');
  // paid for once a month: not without the website, or the name, that only couldn't be read just now
  setting(typed.ws, { enabled: true, ai_checks: true });
  Deno.env.set('ANTHROPIC_KEY', 'test');
  const pg = globalThis.fetch;   // nothing was spent today
  globalThis.fetch = (u, i) => (String(u).includes('/rpc/tool_spend_today') ? Promise.resolve(new Response('0', { status: 200, headers: { 'Content-Type': 'application/json' } })) : pg(u, i));
  for (const t of ['presence_monitor_connections', 'presence_identity']) {
    db.fail.add(t);
    const r = await quiet(() => runAiChecks(1, NOW)).catch((e) => ({ threw: String(e) }));
    const kept = JSON.parse(T().presence_sales_templates.find((x) => x.site_id === typed.ws).body);
    ok(`${t === 'presence_identity' ? 'its name' : 'its address'} can’t be read: the month waits for a later run`, r.skipped === 1 && !r.checked && !r.failed && !kept.ai_month && !kept.ai_result, J([r, kept]));
    db.fail.delete(t);
  }
}

// ═══ 5. Google's weekly speed test ═══
{
  world(NOW);
  const shown = client({ name: 'Harbor Bakery', domain: 'www.harborbakery.example', record: 'harborbakery.example', proof: 'verified' }), claimed = client({ name: 'Cedar Dental', domain: 'cedardental.example' });
  const at = new Map((await speedSites()).map((s) => [s.id, s.url]));
  ok('the speed test runs on a website shown to be theirs, and on no other, as its own card says', at.get(shown.ws) === 'https://harborbakery.example/' && !at.has(claimed.ws), J([...at]));
  // another address typed on its Sites card takes the proof away, so the test never goes on at the old one
  const { moveRecordedAddress } = await import(S + 'lib/portal_address.ts');
  await moveRecordedAddress(shown.ws, 'newbakery.example');
  ok('…and stops when its address is changed', !(await speedSites()).some((s) => s.id === shown.ws));
}
done();
