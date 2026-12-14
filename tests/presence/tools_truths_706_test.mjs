// ── Builder item 706 (full review Dec 13: reports L01 #5, L01 #6, L01 #16) ──
//   deno run --allow-read --allow-env tests/presence/tools_truths_706_test.mjs
// The free tools and the monthly AI check say only true things about a business:
// with no question asked by name, the report doesn't say "AI knows you"; a visitor who
// adds a website gets a check of that website, not last week's copy without one; a copy
// carries the date its questions were really asked; and Site Review counts only the
// links it really checked. No network: the database is the free tools' in-memory fake.
import { makeFake, setFakeEnv } from './fixtures/free_tools_fake.mjs';

setFakeEnv();
Deno.env.set('ANTHROPIC_KEY', 'sk-test');
const fake = makeFake();
globalThis.fetch = fake.fetch;

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

const T = '../../supabase/functions/_shared/tools';
const { buildIssues } = await import(`${T}/ai_visibility/score.ts`);
const { cacheKeyFor } = await import(`${T}/guard.ts`);
const { publicReport } = await import(`${T}/report_view.ts`);
const { brokenLinks } = await import(`${T}/site_review/crawl.ts`);
const { runChecks } = await import(`${T}/site_review/checks.ts`);
const { parsePage } = await import(`${T}/site_review/html.ts`);
const { handler, scanDeps } = await import('../../supabase/functions/ai-visibility/handler.ts');

// ── L01 #5: nothing asked by name ──
{
  const ex = (names) => ({ businesses: names.map((n) => ({ name: n, city: null })), targetFound: false, targetPosition: null, targetDescription: '', knows: 'no', describedCorrectly: true, flags: [] });
  const rec = (kind, extraction) => ({ engine: 'claude', engineName: 'Claude', promptId: 'x', kind, question: 'Who is a good hair salon in Burbank?', ok: true, sources: [], extraction });
  const recs = [rec('unbranded', ex(['Union Hair'])), rec('unbranded', ex(['Union Hair', 'Shear Joy'])), rec('unbranded', ex(['Shear Joy']))];
  const { issues } = buildIssues({ recs, target: { name: 'Cedar Salon', city: 'Burbank' }, businessType: 'salon', url: null, readiness: { checked: false, reason: 'no_url' }, competitors: [], sources: [], engines: [{ name: 'Claude', asked: 3, recommended: 0 }] });
  const rec0 = issues.find((i) => i.area === 'Recommendations');
  const words = JSON.stringify(rec0 || {});
  ok('no question asked by name: the report never says "AI knows you"', !!rec0 && !/knows you/i.test(words), words.slice(0, 300));
  ok('…nor "in 0 of 0 answers"', !/0 of 0/.test(words), words.slice(0, 300));
  ok('…it says the AI never named them, in how many local answers', /never named/i.test(words) && /3 local answers|3 answers/.test(words), words.slice(0, 300));
}

// ── L01 #6: the website is part of the copy's key, and a copy keeps its first date ──
{
  const base = { business_name: 'Cedar Salon', city: 'Burbank', business_type: 'salon', search_phrases: '' };
  ok('a check without a website keeps its old key', cacheKeyFor('ai_visibility', base) === 'cedar salon|burbank|salon');
  const withSite = cacheKeyFor('ai_visibility', { ...base, website: 'https://www.cedar.example/' });
  ok('a check with a website has its own key', withSite !== cacheKeyFor('ai_visibility', base), withSite);
  ok('…the same website, written another way, shares it', withSite === cacheKeyFor('ai_visibility', { ...base, website: 'cedar.example' }));

  const OLD_NOTE = "Based on live AI queries run today through each company's API. Answers vary by person and day, so treat this as a snapshot.";
  const SIX_DAYS_AGO = new Date(Date.now() - 6 * 86_400_000).toISOString();
  const report = (id, url) => ({ id, tool: 'ai_visibility', unlocked: false, created_at: SIX_DAYS_AGO, input: { business_name: 'Cedar Salon', city: 'Burbank', business_type: 'salon', url },
    scores: { overall: 40, notes: [OLD_NOTE], pillars: [], highlights: [] }, findings: { summary: 'x', items: [] }, raw_results: {} });
  const A = crypto.randomUUID(), B = crypto.randomUUID();
  fake.state.tables.tool_reports.push(report(A, ''), report(B, 'https://cedar.example'));
  const future = new Date(Date.now() + 86_400_000).toISOString();
  fake.state.tables.tool_scan_cache.push({ tool: 'ai_visibility', cache_key: 'cedar salon|burbank|salon', report_id: A, expires_at: future });
  fake.state.tables.tool_scan_cache.push({ tool: 'ai_visibility', cache_key: withSite, report_id: B, expires_at: future });
  Object.assign(scanDeps, { guard: async (raw) => new URL(raw), aiFetch: async () => { throw new Error('no AI call is expected'); } });
  const r = await handler(new Request('https://x/functions/v1/ai-visibility', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.9', origin: 'https://tools.davisdigitalstudio.com' },
    body: JSON.stringify({ business_name: 'Cedar Salon', city: 'Burbank', business_type: 'salon', url: 'cedar.example', turnstile_token: 'good-token' }) }));
  const got = await r.json().catch(() => ({}));
  ok('a visitor who adds their website gets the check that read it', got.cached === true && got.report?.business?.url === 'https://cedar.example', JSON.stringify(got).slice(0, 300));
  ok('…dated the day its questions were asked, not today', got.report?.created_at && new Date(got.report.created_at).toISOString() === SIX_DAYS_AGO, String(got.report?.created_at));
  ok('…and its note doesn’t say "run today"', Array.isArray(got.report?.notes) && got.report.notes.length && !got.report.notes.some((n) => /run today/.test(n)), JSON.stringify(got.report?.notes));
  const copy = fake.state.tables.tool_reports.find((x) => x.id === got.report_id);
  ok('the copy keeps the first run’s date in its own row', copy && copy.scores && copy.scores.ran_at === SIX_DAYS_AGO, JSON.stringify(copy?.scores || {}).slice(0, 200));
  // an old copy made before this change: its note is read in today's words
  const old = publicReport({ id: 'x', tool: 'ai_visibility', created_at: SIX_DAYS_AGO, input: {}, scores: { notes: [OLD_NOTE] }, findings: {} });
  ok('a stored "run today" note reads without "today"', !old.notes.some((n) => /run today/.test(n)) && old.notes.length === 1, JSON.stringify(old.notes));
}

// ── L01 #16: Site Review counts the links it really checked ──
{
  let t = 0;
  const urls = Array.from({ length: 30 }, (_, i) => `https://cedar.example/p${i}/`);
  const deps = { guard: async (u) => new URL(u), now: () => t, fetchImpl: async () => { t += 1000; return new Response(null, { status: 200 }); } };
  const stats = { checked: 0 };
  const broken = await brokenLinks(urls, deps, 8000, 30, stats);
  ok('links left when time ran out are not counted as checked', broken.length === 0 && stats.checked === 12, JSON.stringify(stats));
  const home = parsePage('<html lang="en"><head><title>Cedar Salon</title></head><body><main><h1>Cedar Salon</h1><a href="/p1/">One</a></main></body></html>', 'https://cedar.example/', () => []);
  const disc = { robotsTxt: true, robotsTxtBlocksAll: false, sitemapDeclared: true, sitemapUrl: 'https://cedar.example/sitemap.xml', sitemapXml: true, sitemapUrlCount: 4, sitemapIsIndex: false };
  const checks = runChecks({ homeUrl: 'https://cedar.example/', pages: [home], disc, httpRedirect: true, broken: [], linksChecked: stats.checked, psi: { ok: false, reason: 'timeout' }, businessName: 'Cedar Salon', businessType: 'salon', city: 'Burbank' });
  const linkCheck = checks.find((c) => /internal links checked/.test(String(c.evidence || '')));
  ok('…so the report says 12 were checked, not 30', !!linkCheck && /^12 internal links checked/.test(linkCheck.evidence), linkCheck?.evidence);
  // a whole scan: thirty links on the home page, and time runs out partway through checking them
  const { runSiteReview } = await import(`${T}/site_review/scan.ts`);
  let clock = 1_000_000, answered = 0;
  const links = Array.from({ length: 30 }, (_, i) => `<a href="/p${i}/">Page ${i}</a>`).join(' ');
  const HOME = `<!doctype html><html lang="en"><head><title>Cedar Salon, Burbank</title><meta name="description" content="Cuts and color in Burbank."></head><body><main><h1>Cedar Salon</h1><p>Cuts and color in Burbank. Call (818) 555-0140.</p>${links}</main></body></html>`;
  const siteFetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if ((init.method || 'GET').toUpperCase() === 'HEAD') { clock += 1000; answered++; return new Response(null, { status: 200 }); }
    if (u.pathname === '/') return new Response(HOME, { status: 200, headers: { 'content-type': 'text/html' } });
    if (/^\/p\d+\/$/.test(u.pathname)) return new Response(`<html><head><title>${u.pathname}</title></head><body><h1>Page</h1></body></html>`, { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response('not found', { status: 404 });
  };
  const result = await runSiteReview({ url: 'https://cedar.example/', city: 'Burbank', businessType: 'salon' }, { guard: async () => {}, siteFetch, psiFetch: async () => new Response('{}', { status: 500 }), claudeFetch: async () => new Response('{}', { status: 500 }), now: () => clock });
  const said = Number(/(\d+) internal links checked/.exec(JSON.stringify(result))?.[1]);
  ok('a whole scan says how many links it really checked, not how many it meant to', result.ok && answered > 0 && answered < 30 && said === answered, `said ${said}, answered ${answered}`);
}

const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
