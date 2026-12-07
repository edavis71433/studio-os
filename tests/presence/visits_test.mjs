// ── Phase AN-2: Analytics Foundation — pure visit parsing + aggregation ───────
//   deno run --allow-read --allow-env tests/presence/visits_test.mjs
import { parseUA, refHost, sourceLabel, cleanPath, cleanUtms, visitorDayHash, aggregateVisits, trackerScript, isVisitKind, aiAssistantOf, AI_SOURCE } from '../../supabase/functions/presence/lib/visits.ts';
import { runTracker } from './tracker_run.mjs';   // builder item 377: the counter run in a stand-in browser

const results = [];
const ok = (n, p) => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}`); };
const NOW = Date.parse('2026-07-08T12:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86_400_000).toISOString();

// ── UA parsing (deterministic, no lib) ──
{
  const iphone = parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17 Mobile/15E Safari/604');
  ok('parseUA: iPhone → mobile / Safari / iOS', iphone.device === 'mobile' && iphone.browser === 'Safari' && iphone.os === 'iOS' && !iphone.bot);
  const win = parseUA('Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit/537 Chrome/120 Safari/537');
  ok('parseUA: Windows Chrome → desktop / Chrome / Windows', win.device === 'desktop' && win.browser === 'Chrome' && win.os === 'Windows');
  ok('parseUA: iPad → tablet', parseUA('Mozilla/5.0 (iPad; CPU OS 16) Safari').device === 'tablet');
  ok('parseUA: Googlebot flagged as bot (dropped, never stored)', parseUA('Mozilla/5.0 (compatible; Googlebot/2.1)').bot === true);
  ok('parseUA: Edge distinguished from Chrome', parseUA('Windows Chrome/120 Edg/120').browser === 'Edge');
}

// ── referrer (host only, privacy) ──
ok('refHost: keeps host only, strips www', refHost('https://www.google.com/search?q=secret+query') === 'google.com');
ok('refHost: same-site referral is not a referral', refHost('https://joes.com/about', 'joes.com') === '');
ok('refHost: empty/direct → empty', refHost('') === '' && refHost('not a url') === '');
ok('sourceLabel: google host → Google; empty → Direct; utm wins', sourceLabel('google.com', '') === 'Google' && sourceLabel('', '') === 'Direct' && sourceLabel('google.com', 'newsletter') === 'newsletter');

// ── path + utm sanitization ──
ok('cleanPath: strips query/hash, keeps path', cleanPath('/services?utm=x#top') === '/services' && cleanPath('') === '/');
ok('cleanUtms: sanitizes + caps', (() => { const u = cleanUtms({ s: 'spring<script>', m: 'email', c: 'a'.repeat(80) }); return u.source === 'springscript' && u.medium === 'email' && u.campaign.length === 60; })());

// ── daily visitor hash — anonymous + rotates daily (no cross-day identity) ──
{
  const a = await visitorDayHash('1.2.3.4', 'UA', 'site1', '2026-07-08', 'salt');
  const b = await visitorDayHash('1.2.3.4', 'UA', 'site1', '2026-07-08', 'salt');
  const nextDay = await visitorDayHash('1.2.3.4', 'UA', 'site1', '2026-07-09', 'salt');
  const other = await visitorDayHash('9.9.9.9', 'UA', 'site1', '2026-07-08', 'salt');
  ok('visitorHash: same input same day → stable (dedupe)', a === b);
  ok('visitorHash: rotates the next day → no cross-day tracking', a !== nextDay);
  ok('visitorHash: different visitor → different hash', a !== other);
  ok('visitorHash: opaque hex, not reversible to an IP', /^[0-9a-f]{20}$/.test(a) && !a.includes('1.2.3.4'));
}

// ── aggregation ──
{
  const rows = [
    { ts: daysAgo(1), kind: 'pageview', path: '/', ref_host: 'google.com', utm_source: '', device: 'mobile', country: 'US', visitor_hash: 'v1' },
    { ts: daysAgo(1), kind: 'pageview', path: '/services', ref_host: 'google.com', utm_source: '', device: 'mobile', country: 'US', visitor_hash: 'v1' },
    { ts: daysAgo(2), kind: 'pageview', path: '/services', ref_host: '', utm_source: '', device: 'desktop', country: 'US', visitor_hash: 'v2' },
    { ts: daysAgo(3), kind: 'phone', path: '/contact', ref_host: '', utm_source: '', device: 'mobile', country: 'US', visitor_hash: 'v1' },
    { ts: daysAgo(10), kind: 'pageview', path: '/', ref_host: '', utm_source: '', device: 'desktop', country: 'US', visitor_hash: 'v9' }, // prior window
  ];
  const a = aggregateVisits(rows, NOW, 7);
  ok('aggregate: unique visitors this week (v1,v2)', a.visitors === 2 && a.priorVisitors === 1);
  ok('aggregate: pageviews counted (3 this week)', a.pageviews === 3);
  ok('aggregate: top page is /services', a.topPages[0].path === '/services' && a.topPages[0].views === 2);
  ok('aggregate: top source is Google', a.topSources[0].source === 'Google');
  ok('aggregate: phone click event counted', a.events.phone === 1);
  ok('aggregate: hasData true when there is traffic; false when empty', a.hasData === true && aggregateVisits([], NOW, 7).hasData === false);
}

// ── the injected tracker: privacy-first + tiny ──
{
  const t = trackerScript('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'https://x.supabase.co/functions/v1/presence');
  ok('tracker: honors Do-Not-Track', t.includes('doNotTrack'));
  ok('tracker: uses sendBeacon (no latency, fire-and-forget)', t.includes('sendBeacon'));
  // builder item 377: no cookie, nothing kept for a visitor; the one thing kept is the owner's own note
  // after they press "Don't count my visits on this device", which opens the site with ?dds-nocount=1
  ok('tracker: sets NO cookie and NO sessionStorage, and names localStorage once, for the one key', !/document\.cookie|sessionStorage/.test(t) && (t.match(/localStorage/g) || []).length === 1 && t.includes("var L=localStorage,K='dds-nocount'") && (t.match(/\.setItem\(/g) || []).length === 1);
  const plain = runTracker(t, { search: '?utm_source=flyer' });
  ok('tracker: a visit keeps NOTHING in the browser, and is counted', plain.writes.length === 0 && Object.keys(plain.store).length === 0 && plain.sent.length === 1 && plain.sent[0].k === 'pageview');
  const press = runTracker(t, { search: '?dds-nocount=1' });
  ok('tracker: only the press writes, and only the one key', JSON.stringify(press.writes) === JSON.stringify([['set', 'dds-nocount', '1']]) && press.sent.length === 0);
  ok('tracker: posts to the site-scoped collector', t.includes('/px/aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'));
  ok('tracker: is lightweight (< 2100 bytes; item 157 added button words and time on page, item 377 the owner’s opt-out)', t.length < 2100, String(t.length));
}

ok('isVisitKind: guards the kind enum', isVisitKind('pageview') && isVisitKind('phone') && !isVisitKind('evil') && !isVisitKind(null));

// ── render injection: ONE tracker into every page, idempotent, html-only ──
{
  Deno.env.set('SUPABASE_URL', 'https://x.supabase.co');
  const { injectAnalytics } = await import('../../supabase/functions/presence/lib/render.ts');
  const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const fm = { 'index.html': '<html><body>Home</body></html>', 'about/index.html': '<html><body>About</body></html>', 'assets/site.css': 'body{}' };
  const out = injectAnalytics(fm, SITE);
  ok('inject: tracker added to every .html page', out['index.html'].includes('id="presence-analytics"') && out['about/index.html'].includes('id="presence-analytics"'));
  ok('inject: non-html files untouched', out['assets/site.css'] === 'body{}');
  ok('inject: baked with the site-scoped collector', out['index.html'].includes(`/px/${SITE}`));
  const twice = injectAnalytics(out, SITE);
  ok('inject: idempotent (never double-injects)', (twice['index.html'].match(/presence-analytics/g) || []).length === 1);
  ok('inject: no site id → unchanged (safe for preview)', injectAnalytics(fm, undefined)['index.html'] === fm['index.html']);
}

// ── item 61: the owner's switch. Publish leaves the counter off every page when it's off,
//    and the change list says so, because the privacy page changes with it. ──
{
  Deno.env.set('SUPABASE_URL', 'https://x.supabase.co');
  const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
  const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');
  const fx = JSON.parse(await Deno.readTextFile(new URL('../../supabase/functions/presence/templates/business-classic/1.0.0/fixture.json', import.meta.url)));
  fx.template_slug = 'business-classic'; fx.template_version = '1.0.0';
  const SITE = { baseUrl: 'https://example.com', siteId: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' };
  const on = await renderSnapshot(fx, SITE);
  const offSnap = structuredClone(fx); offSnap.content.settings = { ...(offSnap.content.settings || {}), visit_counter: false };
  const off = await renderSnapshot(offSnap, SITE);
  ok('switch: on (absent) → the counter is on every page', on['index.html'].includes('id="presence-analytics"') && on['privacy/index.html'].includes('id="presence-analytics"'));
  const offPages = Object.entries(off).filter(([k]) => k.endsWith('.html'));
  ok('switch: off → no page carries the counter', offPages.length > 0 && offPages.every(([, v]) => !String(v).includes('presence-analytics')));
  const offCh = describeChanges(offSnap.content, fx.content).changes.map((c) => c.sentence);
  const onCh = describeChanges(fx.content, offSnap.content).changes.map((c) => c.sentence);
  ok('switch: turning it off is a change to publish, in words', offCh.includes('Your site stops counting visits, and its privacy page says so.'));
  ok('switch: turning it back on is too', onCh.includes('Your site starts counting visits again, and its privacy page says so.'));
  ok('switch: no change when both are on', !describeChanges(fx.content, structuredClone(fx.content)).changes.some((c) => /counting visits/.test(c.sentence)));
  const content = await Deno.readTextFile(new URL('../../supabase/functions/presence/routes/content.ts', import.meta.url));
  ok('switch: /settings accepts visit_counter as a yes/no', /visit_counter: \{ kind: 'bool' \}/.test(content));
  ok('switch: the settings read steps down without the 0139 column (deploy-order tolerant)', /VISIT_SETTINGS_COLS = 'visit_counter'/.test(content) && /OPTIONAL_SETTINGS_COLS = \[(?:[A-Z_]+_SETTINGS_COLS, )*VISIT_SETTINGS_COLS, REVIEW_SETTINGS_COLS, AUTOMATION_SETTINGS_COLS\]/.test(content));
  const mig = await Deno.readTextFile(new URL('../../supabase/migrations/0139_visit_counter_switch.sql', import.meta.url));
  const pack = await Deno.readTextFile(new URL('../../docs/presence/APPLY-0139-prod.sql', import.meta.url));
  ok('switch: migration 0139 and its apply pack add the column, on by default', /add column if not exists visit_counter boolean not null default true/.test(mig) && /add column if not exists visit_counter boolean not null default true/.test(pack));
}

// ── AN-2.10 no-AI guard: the collector + visits lib add no model calls ──
{
  const collectSrc = await Deno.readTextFile(new URL('../../supabase/functions/presence/routes/collect.ts', import.meta.url));
  const visitsSrc = await Deno.readTextFile(new URL('../../supabase/functions/presence/lib/visits.ts', import.meta.url));
  // a model call is an import of the model code or a request to a model's API; naming the
  // assistants a visit comes from (chat.openai.com, item 153) is not one
  const banned = /(writer\/model|api\.anthropic\.com|api\.openai\.com|from ['"][^'"]*(anthropic|openai)|concierge)/;
  ok('AN-2.10: collector uses no AI', !banned.test(collectSrc));
  ok('AN-2.10: visits lib uses no AI (pure/deterministic)', !banned.test(visitsSrc));
}

// ── list item 153: AI assistants are a source of visits, one row, named underneath ──
{
  const cases = [['chatgpt.com', '', 'ChatGPT'], ['chat.openai.com', '', 'ChatGPT'], ['', 'chatgpt.com', 'ChatGPT'], ['perplexity.ai', '', 'Perplexity'], ['www.perplexity.ai', '', 'Perplexity'],
    ['gemini.google.com', '', 'Gemini'], ['copilot.microsoft.com', '', 'Copilot'], ['claude.ai', '', 'Claude'], ['', 'perplexity', 'Perplexity']];
  for (const [host, utm, name] of cases) ok(`153: ${host || 'utm ' + utm} → ${name}, in the AI assistants row`, aiAssistantOf(host, utm) === name && sourceLabel(host, utm) === AI_SOURCE);
  ok('153: Gemini is not counted as Google search; Google itself still is', sourceLabel('gemini.google.com', '') === AI_SOURCE && sourceLabel('google.com', '') === 'Google');
  ok('153: ordinary sources are untouched', sourceLabel('facebook.com', '') === 'Facebook' && sourceLabel('', 'newsletter') === 'newsletter' && sourceLabel('', '') === 'Direct' && aiAssistantOf('openaiish.example', '') === '');
  const now = Date.parse('2026-11-10T12:00:00Z');
  const v = (hash, ref, utm = '') => ({ ts: '2026-11-09T10:00:00Z', kind: 'pageview', path: '/', ref_host: ref, utm_source: utm, device: 'Mobile', country: 'US', visitor_hash: hash });
  const agg = aggregateVisits([v('a', 'chatgpt.com'), v('a', 'chatgpt.com'), v('b', '', 'chatgpt.com'), v('c', 'perplexity.ai'), v('d', 'google.com'), v('e', '')], now, 30);
  ok('153: one AI assistants row, counted in people', agg.topSources.some((s) => s.source === AI_SOURCE && s.visits === 3));
  ok('153: and which assistants, largest first', JSON.stringify(agg.aiAssistants) === JSON.stringify([{ name: 'ChatGPT', visits: 2 }, { name: 'Perplexity', visits: 1 }]), JSON.stringify(agg.aiAssistants));
  ok('153: no AI visits → no breakdown', aggregateVisits([v('d', 'google.com')], now, 30).aiAssistants.length === 0);
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ VISITS (AN-2): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
