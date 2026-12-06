// ── Builder item 374: who reads a site, from the host's own counts ───────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/host_reads_374_test.mjs
// Pins lib/host_reads.ts (the five questions, what each answer means, the AI tools and search
// engines by name, the missing addresses without robots' probes, what is kept and when the host
// is asked again) and drives GET /analytics/robots (routes/host_reads.ts) against a pretend
// database and a pretend host:
//   1  the first open asks the host its five questions, as Netlify's own reader asks them, and
//      keeps the answer; the AI companies' crawlers count as AI tools, named
//   2  a second open within the day asks nothing; a day later it asks again
//   3  a refusal says so; with a kept read the last counts stay, marked, and the next try waits an hour
//   4  a forward added for a missing address takes it off the list at once, without asking the host
//   5  sites that aren't live here ask nothing; two opens at once ask once
//   6  the wiring: the route, the Designer boundary, the kept name, the page's card, and nothing
//      on a visit to the site
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-06T16:00:00.000Z';
let restoreClock = pinClock(NOW);
const moveClock = (iso) => { restoreClock(); restoreClock = pinClock(iso); };
Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
const db = installFakePostgrest({});
const pg = globalThis.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const eq = (n, got, want) => { const g = JSON.stringify(got), x = JSON.stringify(want); ok(n, g === x, `got ${g}, want ${x}`); };
const read = (p) => Deno.readTextFileSync(new URL(p, import.meta.url));

const L = await import('../../supabase/functions/presence/lib/host_reads.ts');
const { hostQuestions, answerItems, answerWindow, aiToolOf, searchEngineOf, missingAsks, askedPath, isAutomaticAsk, composeRead, keepAsk, asKept, needsRead, hostReadsView, foldTools, READ_EVERY_MS, RETRY_MS, OTHER_AI } = L;

// ── the host's answers, in its own shape (as read from a real project on Dec 6, 2026) ──
const DAY = 86_400_000;
const T = Date.parse(NOW);
const meta = (type, from = T - 7 * DAY + 3000, to = T) => ({ responses: [{ from, to, type }] });
const counts = (items) => ({ data: [{ type: 'user_agent_categories_response', attributes: { items } }], meta: meta('counts') });
const topk = (items) => ({ data: [{ type: 'x_response', attributes: { items: items.map(([key, count]) => ({ key, count, error_count: 0, bandwidth: 1 })) } }], meta: { responses: [{ from: T - 7 * DAY, to: T, page: 1, per_page: 100, has_next_page: false, type: 'topk' }] } });
const UA = {
  metaIndexer: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))',
  oaiSearch: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; robots.txt; +https://openai.com/searchbot',
  chatgptUser: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  claudeUser: 'Claude-User/1.0 (+Claude-User@anthropic.com)',
  exa: 'Mozilla/5.0 (compatible; ExaSearchBot/1.0; +https://crawler.exa.ai/)',
  gptbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)',
  claudebot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  perplexity: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  metaAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))',
  amazon: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot) Chrome/119.0.6045.214 Safari/537.36',
  ccbot: 'CCBot/2.0 (https://commoncrawl.org/faq/)',
  diffbot: 'Mozilla/5.0 (compatible; Diffbot/0.1; +http://www.diffbot.com)',
  bing: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36',
  google: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  googleImage: 'Googlebot-Image/1.0',
  apple: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
  seznam: 'Mozilla/5.0 (compatible; SeznamBot/4.0; +https://o-seznam.cz/napoveda/vyhledavani/en/seznambot-crawler/)',
  semrush: 'Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)',
  bright: 'Brightbot 1.0',
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
};

// ═══ the pure part ═══════════════════════════════════════════════════════════════════
{
  const qs = hostQuestions();
  eq('questions: five, in order', qs.map((q) => `${q.kind}:${q.query.name}`), ['counts:user_agent_categories', 'topk:user_agents', 'topk:user_agents', 'topk:urls', 'topk:urls']);
  eq('questions: the AI tools are the host\'s ai-agent kind', qs[1].query.filters, [{ field: 'UserAgentCategory', op: '=', value: 'ai-agent' }]);
  eq('questions: people\'s missing addresses are "not found" AND a browser', qs[3].query.filters, [{ field: 'StatusCode', op: '=', value: 404 }, { field: 'UserAgentCategory', op: '=', value: 'browser' }]);
  eq('questions: robots\' missing addresses are "not found" AND a crawler or an AI tool', qs[4].query.filters.map((f) => f.value), [404, 'crawler', 'ai-agent']);
  ok('questions: each list asks for a hundred names or fifty addresses', qs[1].query.per_page === 100 && qs[2].query.per_page === 100 && qs[3].query.per_page === 50);
}
{
  eq('answer: items with their counts', answerItems(counts([{ key: 'browser', count: 12 }, { key: 'tooling', count: 0 }])), [{ key: 'browser', count: 12 }]);
  eq('answer: another shape is no answer, not nobody', [answerItems({}), answerItems(null), answerItems({ data: [{}] }), answerItems({ data: 'x' })], [null, null, null, null]);
  eq('answer: an empty list is a real answer: nobody', answerItems(counts([])), []);
  eq('answer: the window the host answered for', answerWindow(counts([])), { from: T - 7 * DAY + 3000, to: T });
  eq('answer: no window in another shape', answerWindow({ meta: { responses: [{ from: 'x' }] } }), null);
}
{
  eq('names: the AI tools by company', [UA.metaIndexer, UA.oaiSearch, UA.chatgptUser, UA.claudeUser, UA.exa, UA.gptbot, UA.claudebot, UA.perplexity, UA.metaAgent, UA.amazon, UA.ccbot].map(aiToolOf),
    ['Meta AI', 'ChatGPT', 'ChatGPT', 'Claude', 'Exa', 'ChatGPT', 'Claude', 'Perplexity', 'Meta AI', 'Amazon', 'Common Crawl']);
  eq('names: an AI crawler of the robots.txt list with no name of its own is another AI tool', aiToolOf(UA.diffbot), OTHER_AI);
  eq('names: search engines and browsers are not AI tools', [UA.google, UA.bing, UA.apple, UA.chrome, ''].map(aiToolOf), [null, null, null, null, null]);
  eq('names: the search engines', [UA.google, UA.googleImage, UA.bing, UA.apple, UA.seznam].map(searchEngineOf), ['Google', 'Google', 'Bing', 'Apple', 'Seznam']);
  eq('names: SEO tools and unknown robots are no search engine', [UA.semrush, UA.bright, UA.chrome].map(searchEngineOf), [null, null, null]);
}
{
  eq('addresses: the path, decoded, from any name the site answers to', [askedPath('https://www.example.test/old-menu.html'), askedPath('https://presence-abc.netlify.app/caf%C3%A9/'), askedPath('ftp://x.test/a'), askedPath('nonsense')], ['/old-menu.html', '/café/', null, null]);
  ok('addresses: icons, robots files and a script\'s "null" are automatic asks', ['/favicon.ico', '/apple-touch-icon-precomposed.png', '/robots.txt', '/sitemap_index.xml', '/null', '/cdn-cgi/l/email-protection'].every(isAutomaticAsk) && !isAutomaticAsk('/menu') && !isAutomaticAsk('/favicon-gallery/'));
  const people = [['https://a.test/old-menu', 4], ['https://www.a.test/old-menu', 2], ['https://a.test/wp-login.php', 9], ['https://a.test/.env', 7], ['https://a.test/favicon.ico', 30], ['https://a.test/', 3]];
  const robots = [['https://a.test/old-menu', 5], ['https://a.test/blog/spring-specials', 11], ['https://a.test/.git/config', 6]];
  eq('addresses: one line each, people first; probes, automatic asks and the home page left out', missingAsks(people.map(([key, count]) => ({ key, count })), robots.map(([key, count]) => ({ key, count }))),
    [{ path: '/old-menu', people: 6, robots: 5 }, { path: '/blog/spring-specials', people: 0, robots: 11 }]);
  eq('addresses: a list that couldn\'t be read adds nothing', missingAsks(null, null), []);
}
// a week of a site, read: the host's real kinds, the AI tools and crawlers by name, missing addresses
const WEEK = {
  kinds: counts([{ key: 'tooling', count: 984 }, { key: 'browser', count: 640 }, { key: 'ai-agent', count: 30 }, { key: 'crawler', count: 61 }, { key: 'page-preview', count: 3 }, { key: '', count: 1 }]),
  ai: topk([[UA.metaIndexer, 14], [UA.oaiSearch, 6], [UA.chatgptUser, 3], [UA.claudeUser, 2], [UA.exa, 1]]),
  crawlers: topk([[UA.metaAgent, 9], [UA.bing, 12], [UA.google, 10], [UA.googleImage, 2], [UA.gptbot, 4], [UA.ccbot, 3], [UA.semrush, 5], [UA.bright, 2], [UA.apple, 1]]),
  missing_people: topk([['https://a.test/old-menu', 4], ['https://a.test/wp-login.php', 9], ['https://a.test/reservations', 2]]),
  missing_robots: topk([['https://a.test/old-menu', 5], ['https://a.test/blog/spring-specials', 11], ['https://a.test/favicon.ico', 8]]),
};
const answersOf = (w, broken = {}) => Object.fromEntries(Object.entries(w).map(([k, json]) => [k, broken[k] ? { ok: false, json: null, why: broken[k] } : { ok: true, json, why: null }]));
{
  const { read: r, why } = composeRead(answersOf(WEEK), NOW);
  ok('read: made, with no reason against it', !!r && why === null);
  eq('read: the kinds of reader, a blank kind as none', r.kinds, { tooling: 984, browser: 640, 'ai-agent': 30, crawler: 61, 'page-preview': 3, none: 1 });
  // 30 from the AI tools' own visits (4 unnamed go to other AI tools), plus the AI companies' crawlers: Meta 9, GPTBot 4, Common Crawl 3
  eq('read: AI tools are the ai-agent kind plus the AI companies\' crawlers', r.ai_total, 30 + 9 + 4 + 3);
  eq('read: the AI tools by name, the most first', r.ai, [{ name: 'Meta AI', n: 23 }, { name: 'ChatGPT', n: 13 }, { name: 'Common Crawl', n: 3 }, { name: 'Claude', n: 2 }, { name: 'Exa', n: 1 }, { name: OTHER_AI, n: 4 }].sort((a, b) => b.n - a.n || (a.name === OTHER_AI ? 1 : b.name === OTHER_AI ? -1 : a.name.localeCompare(b.name))));
  eq('read: search engines by name', [r.search_total, r.search], [25, [{ name: 'Google', n: 12 }, { name: 'Bing', n: 12 }, { name: 'Apple', n: 1 }].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))]);
  eq('read: the other robots are the crawlers left', r.other_robots, 61 - 16 - 25);
  eq('read: missing addresses, people first, junk left out', r.missing, [{ path: '/old-menu', people: 4, robots: 5 }, { path: '/reservations', people: 2, robots: 0 }, { path: '/blog/spring-specials', people: 0, robots: 11 }]);
  eq('read: the window is what the host answered for', [r.from, r.to], [new Date(T - 7 * DAY + 3000).toISOString(), NOW]);
  ok('read: whole', r.partial === false);
  const part = composeRead(answersOf(WEEK, { crawlers: 'unreadable', missing_people: 'unreadable' }), NOW).read;
  ok('read: a name list that failed leaves the totals, its part unnamed, and says partial', part.partial === true && part.ai_total === 30 && part.other_robots === 61 && part.search_total === 0 && part.missing.length === 2);
  eq('read: without the kinds there is no read, and the reason says why', composeRead(answersOf(WEEK, { kinds: 'refused' }), NOW), { read: null, why: 'refused' });
  eq('read: an answer of another shape is unreadable, never zero', composeRead({ kinds: { ok: true, json: { surprise: 1 }, why: null } }, NOW), { read: null, why: 'unreadable' });
}
{
  const good = composeRead(answersOf(WEEK), NOW).read;
  const kept = keepAsk(null, { read: good, why: null }, NOW);
  eq('keep: a good ask keeps its read', [kept.why, kept.read === good, kept.tried_at], [null, true, NOW]);
  const later = keepAsk(kept, { read: null, why: 'refused' }, '2026-12-07T16:00:00.000Z');
  eq('keep: a failed ask keeps the last good read and why it failed', [later.why, later.read === good, later.tried_at], ['refused', true, '2026-12-07T16:00:00.000Z']);
  eq('keep: a failed first ask keeps nothing but the reason', keepAsk(null, { read: null, why: null }, NOW), { v: 1, tried_at: NOW, why: 'unreadable', read: null });
  ok('keep: read back as kept; anything else is nothing', asKept(JSON.parse(JSON.stringify(kept))) !== null && asKept({ v: 2, tried_at: NOW }) === null && asKept('x') === null && asKept({ v: 1, tried_at: NOW, read: { at: NOW } }) === null);
  const h = 3_600_000;
  eq('when: never asked, ask', needsRead(null, T), true);
  eq('when: a good ask 19 hours ago is fresh, 21 hours ago is due', [needsRead(kept, T + 19 * h), needsRead(kept, T + 21 * h)], [false, true]);
  eq('when: after a failed ask, 30 minutes waits, an hour asks', [needsRead({ ...kept, why: 'unreadable' }, T + 30 * 60_000), needsRead({ ...kept, why: 'unreadable' }, T + h)], [false, true]);
  eq('when: a kept time that can\'t be read asks', needsRead({ ...kept, tried_at: 'soon' }, T), true);
  ok('when: the day and the hour are the promised ones', READ_EVERY_MS === 20 * h && RETRY_MS === h);
}
{
  const good = composeRead(answersOf(WEEK), NOW).read;
  const kept = keepAsk(null, { read: good, why: null }, NOW);
  const own = new Set(['/', '/about/', '/reservations/']);
  // a forward as the editor saves it (lib/redirect_import.ts normalizeOldPath: the last slash added)
  const v = hostReadsView(kept, own, [{ from_path: '/old-menu/', to_path: '/menu/' }], true);
  eq('view: the week', [v.state, v.days, v.ai.total, v.search.total, v.other_robots, v.previews, v.tools], ['ok', 7, 46, 25, 20, 3, 984]);
  eq('view: five AI tools by name, the rest as Others', v.ai.tools.map((t) => t.name), ['Meta AI', 'ChatGPT', 'Common Crawl', 'Claude', 'Exa', 'Others']);
  eq('view: a forwarded address and one that is a page now are left out', v.missing.map((m) => m.path), ['/blog/spring-specials']);
  eq('view: not stale, not partial; the switch as set', [v.stale, v.partial, v.ai_allowed], [false, false, true]);
  eq('view: a failed ask after a good one shows the last counts, marked', hostReadsView({ ...kept, why: 'unreadable' }, own, [], false).stale, true);
  eq('view: the reasons without a read', ['refused', 'no_token', 'unreadable', 'out_of_window'].map((why) => hostReadsView({ v: 1, tried_at: NOW, why, read: null }, own, [], true).state), ['refused', 'off', 'unavailable', 'unavailable']);
  eq('view: a day\'s window on a smaller plan', hostReadsView(keepAsk(null, { read: { ...good, from: new Date(T - DAY).toISOString() }, why: null }, NOW), own, [], true).days, 1);
  eq('fold: no Others line when nothing is left over', foldTools([{ name: 'ChatGPT', n: 2 }]), [{ name: 'ChatGPT', n: 2 }]);
}

// ═══ GET /analytics/robots, against a pretend database and host ═══════════════════════
const { handleHostReads } = await import('../../supabase/functions/presence/routes/host_reads.ts');
const HOST_SITE = 'host-site-1';
const site = (o = {}) => ({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', client_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', status: 'live', last_published_at: '2026-11-30T00:00:00Z', template_slug: 't', template_version: '1', custom_domain: null, netlify_site_id: HOST_SITE, edition: 'presence', ...o });
let hostAnswers = WEEK, hostRefuses = 0, hostDelay = 0;
const asks = [];
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.netlify.com') {
    const m = /^\/api\/v1\/sites\/([^/]+)\/observability\/query\/(counts|topk)$/.exec(u.pathname);
    const body = JSON.parse(String(init.body || 'null'));
    asks.push({ site: m && m[1], kind: m && m[2], method: init.method, auth: new Headers(init.headers).get('Authorization'), from: Number(u.searchParams.get('from_ts')), to: Number(u.searchParams.get('to_ts')), body });
    if (!m || init.method !== 'POST') return reply({}, 404);
    if (hostDelay) await new Promise((r) => setTimeout(r, hostDelay));
    if (hostRefuses) return reply({ code: hostRefuses, msg: hostRefuses === 401 ? 'Access Denied' : 'x' }, hostRefuses);
    const q = body?.data?.[0]?.attributes?.queries?.[0] || {};
    const f = (q.filters || []).map((x) => `${x.field}=${x.value}`).join('&');
    const key = m[2] === 'counts' ? 'kinds' : q.name === 'user_agents' ? (f.includes('ai-agent') ? 'ai' : 'crawlers') : f.includes('browser') ? 'missing_people' : 'missing_robots';
    return reply(hostAnswers[key]);
  }
  return pg(url, init);
};
const cors = {};
const open = async (s = site()) => { const r = await handleHostReads(s, cors); return { status: r.status, cc: r.headers.get('Cache-Control'), body: (await r.json()).data }; };
const keptRows = () => (db.tables.presence_sales_templates || []).filter((r) => r.name === '__host_reads__' && !r.deleted_at);
db.tables.presence_settings = [{ site_id: site().id, pages: [{ slug: 'reservations' }], ai_crawlers: null }];
db.tables.presence_redirects = [];

// 1 ─ the first open asks the host, as Netlify's own reader asks, and keeps the answer
{
  const r = await open();
  eq('1: five questions to the host', asks.length, 5);
  ok('1: each a POST to the project\'s observability query, with the publishing token', asks.every((a) => a.site === HOST_SITE && a.method === 'POST' && a.auth === 'Bearer nf-test'));
  eq('1: one counts and four top lists', asks.map((a) => a.kind).sort(), ['counts', 'topk', 'topk', 'topk', 'topk']);
  ok('1: the questions are sent in the host\'s own shape', asks.every((a) => Array.isArray(a.body?.data?.[0]?.attributes?.queries) && a.body.data[0].attributes.queries.length === 1));
  ok('1: the last seven days, ending now, in milliseconds', asks.every((a) => a.to === T && a.from === T - 7 * DAY));
  eq('1: the answer', [r.status, r.cc, r.body.state, r.body.ai.total, r.body.ai.tools[0], r.body.search.engines.map((e) => e.name)], [200, 'no-store', 'ok', 46, { name: 'Meta AI', n: 23 }, ['Bing', 'Google', 'Apple']]);
  eq('1: the missing addresses the site has no page or forward for', r.body.missing.map((m) => m.path), ['/old-menu', '/blog/spring-specials']);
  eq('1: kept, once, under its own name', keptRows().length, 1);
  ok('1: kept with the time it was asked', JSON.parse(keptRows()[0].body).tried_at === NOW);
}
// 2 ─ within the day nothing is asked; a day later it asks again
{
  moveClock('2026-12-07T10:00:00.000Z');
  const r = await open();
  eq('2: 18 hours later: nothing asked, the same counts', [asks.length, r.body.ai.total, r.body.at], [5, 46, NOW]);
  moveClock('2026-12-07T13:00:00.000Z');
  hostAnswers = { ...WEEK, kinds: counts([{ key: 'ai-agent', count: 2 }, { key: 'crawler', count: 1 }]) };
  const r2 = await open();
  eq('2: 21 hours later: asked again, and the new counts kept', [asks.length, r2.body.ai.total, r2.body.at, keptRows().length], [10, 2 + 16, '2026-12-07T13:00:00.000Z', 1]);
}
// 3 ─ a refusal
{
  moveClock('2026-12-08T12:00:00.000Z');
  hostRefuses = 401;
  const r = await open();
  eq('3: refused with a kept read: the last counts stay, marked as such', [r.body.state, r.body.stale, r.body.at], ['ok', true, '2026-12-07T13:00:00.000Z']);
  const before = asks.length;
  moveClock('2026-12-08T12:30:00.000Z');
  await open();
  eq('3: half an hour after a failed ask, nothing is asked', asks.length, before);
  moveClock('2026-12-08T13:01:00.000Z');
  hostRefuses = 0; hostAnswers = WEEK;
  const r2 = await open();
  eq('3: an hour after, asked again, and fresh', [asks.length, r2.body.stale, r2.body.ai.total], [before + 5, false, 46]);
  db.tables.presence_sales_templates = [];
  hostRefuses = 403;
  moveClock('2026-12-09T13:01:00.000Z');
  eq('3: refused with nothing kept: says so', (await open()).body.state, 'refused');
  db.tables.presence_sales_templates = [];
  hostRefuses = 500;
  eq('3: a host that fails says it couldn\'t be read', (await open()).body.state, 'unavailable');
  hostRefuses = 0;
}
// 4 ─ a forward added for a missing address takes it off at once, without asking the host
{
  moveClock('2026-12-10T13:01:00.000Z');
  db.tables.presence_sales_templates = [];
  const r = await open();
  ok('4: before: on the list', r.body.missing.some((m) => m.path === '/blog/spring-specials'));
  db.tables.presence_redirects = [{ site_id: site().id, from_path: '/blog/*', to_path: '/updates/' }];
  const n = asks.length;
  const r2 = await open();
  eq('4: after a folder forward: off the list, nothing asked', [r2.body.missing.map((m) => m.path), asks.length], [['/old-menu'], n]);
  db.tables.presence_settings[0].ai_crawlers = false;
  eq('4: the "Let AI assistants read this site" switch rides along', (await open()).body.ai_allowed, false);
  db.tables.presence_settings[0].ai_crawlers = null;
  db.tables.presence_redirects = [];
}
// 5 ─ sites that aren't live here ask nothing; two opens at once ask once
{
  const n = asks.length;
  eq('5: a site on someone else\'s host', (await open(site({ edition: 'monitor', netlify_site_id: null }))).body.state, 'elsewhere');
  eq('5: never published', (await open(site({ status: 'draft', last_published_at: null }))).body.state, 'not_live');
  eq('5: archived', (await open(site({ status: 'archived' }))).body.state, 'not_live');
  eq('5: no project at the host', (await open(site({ netlify_site_id: null }))).body.state, 'not_live');
  eq('5: none of them asked the host', asks.length, n);
  db.tables.presence_sales_templates = [];
  moveClock('2026-12-11T13:01:00.000Z');
  hostDelay = 20;
  const [a, b] = await Promise.all([open(), open()]);
  hostDelay = 0;
  eq('5: two opens at once: one ask of five questions, the same answer', [asks.length - n, a.body.at, b.body.at], [5, '2026-12-11T13:01:00.000Z', '2026-12-11T13:01:00.000Z']);
}

// 6 ─ the wiring
{
  const idx = read('../../supabase/functions/presence/index.ts');
  ok('6: GET /analytics/robots is routed, once the site is known', idx.includes("if (route === '/analytics/robots' && method === 'GET') return handleHostReads(site, cors);") && idx.indexOf("route === '/analytics/robots'") > idx.indexOf("if (siteRole === 'designer' && !designerAllowed(route, method))"));
  ok('6: its file loads only when asked (the old-addresses module it borrows from stays lazy)', /const \{ handleHostReads \} = lazyRoutes\(\(\) => import\('\.\/routes\/host_reads\.ts'\)\);/.test(idx));
  const { designerAllowed } = await import('../../supabase/functions/presence/lib/site_roles.ts');
  ok('6: a Designer is refused it: the business\'s numbers', !designerAllowed('/analytics/robots', 'GET'));
  const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');
  ok('6: kept under its own reserved name', RESERVED_NAMES.hostReads === '__host_reads__' && new Set(Object.values(RESERVED_NAMES)).size === Object.values(RESERVED_NAMES).length);
  // nothing on a visit: only the route asks the host's counts, and the site's own pages carry nothing new
  const fnDir = new URL('../../supabase/functions/', import.meta.url);
  const callers = [];
  const walk = (dir) => { for (const e of Deno.readDirSync(dir)) { const p = new URL(e.name + (e.isDirectory ? '/' : ''), dir); if (e.isDirectory) walk(p); else if (e.name.endsWith('.ts') && Deno.readTextFileSync(p).includes('observabilityQuery(')) callers.push(p.pathname.split('/supabase/functions/')[1]); } };
  walk(fnDir);
  eq('6: the host\'s counts are asked from one place, the route Analytics calls', callers.sort(), ['presence/lib/netlify.ts', 'presence/routes/host_reads.ts']);
  const nf = read('../../supabase/functions/presence/lib/netlify.ts');
  ok('6: the question goes to the project\'s observability query', nf.includes('/observability/query/${kind}?from_ts=') && /method: 'POST'/.test(nf.slice(nf.indexOf('export async function observabilityQuery'))));
  const page = read('../../analytics.html');
  ok('6: the Analytics page asks for it and has a place for its card', page.includes("api('/analytics/robots')") && page.includes('id="robotsSlot"') && page.includes('function paintRobots('));
  const card = page.slice(page.indexOf('function paintRobots('), page.indexOf('function paintRobots(') + 4000);
  ok('6: the card\'s words carry no dashes standing in for words', !/[—–]/.test(card));
  ok('6: a site on someone else\'s host gets no card', /if\(!external\)h\+=`<div id="robotsSlot" hidden><\/div>`;/.test(page));
}

restoreClock();
globalThis.fetch = pg;
const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:', failed.map((f) => f.n).join(' | ')); Deno.exit(1); }
