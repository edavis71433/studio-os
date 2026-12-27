// ── Builder item 699 (full review Dec 13: reports 06 #1, L10 #6): the monthly report tells the truth ──
//   deno run --allow-read --allow-env tests/presence/report_truths_699_test.mjs
// Google's review numbers come from a kept copy of the listing that may be weeks old: the
// report leaves them out when the copy is more than three days old. The AI part reads the
// checks of the report's own month and the one before, never a newer month's. A sent
// month's numbers are kept beside the report, so the client's shelf draws what was sent,
// not today's numbers under an old month's name (visits are deleted after six months).
// No Supabase, no email leaves.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example', RESEND_KEY: 're_test_unused', RESEND_INBOUND_DOMAIN: 'reply.example.com' })) Deno.env.set(k, v);

import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-13T18:00:00Z');   // the shelf reads "now": visits older than six months, today's listing copy
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

const CLIENT_SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const STUDIO_SITE = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const CLIENT_ID = 'cccccccc-3333-4333-8333-cccccccccccc';
const REPORT = '__monthly_report__';

// ── the world ──
let rows, sends, visitReads, aiReads, listing, visits;
let clock = 0;
const stamp = () => new Date(Date.UTC(2026, 10, 1, 0, 0, 0, ++clock)).toISOString();
function reset(setting) {
  rows = [{ id: 'row-1', site_id: CLIENT_SITE, name: REPORT, body: JSON.stringify(setting), updated_at: stamp() }];
  sends = []; visitReads = []; aiReads = [];
  listing = null;
  visits = [];
}
const reply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const AI_ROWS = [
  { month: '2026-12', asked: 7, named: 6, engines: ['claude'], results: [] },
  { month: '2026-11', asked: 7, named: 3, engines: ['claude'], results: [] },
  { month: '2026-10', asked: 7, named: 2, engines: ['claude'], results: [] },
];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.resend.com') { sends.push(JSON.parse(init.body)); return reply({ id: 'em_1' }); }
  if (u.hostname !== 'stub.local') return reply({}, 404);
  const table = u.pathname.replace('/rest/v1/', '');
  const q = decodeURIComponent(u.search);
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
  if (table === 'presence_sales_templates') {
    if (method === 'GET') {
      const name = (u.searchParams.get('name') || '').replace(/^eq\./, '');
      return reply(rows.filter((r) => !name || r.name === name));
    }
    if (method === 'PATCH') {
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
      const r = rows.find((x) => x.id === id);
      const want = u.searchParams.get('updated_at');
      if (!r || (want && want !== `eq.${r.updated_at}`)) return reply([]);
      const b = JSON.parse(init.body); r.body = b.body; r.updated_at = stamp();
      return reply([{ id: r.id }]);
    }
    if (method === 'POST') {
      const b = JSON.parse(init.body);
      const r = { id: `row-${rows.length + 1}`, site_id: b.site_id, name: b.name, body: b.body, updated_at: stamp() };
      rows.push(r);
      return reply([{ id: r.id }], 201);
    }
    return reply([]);
  }
  if (table === 'presence_sites') return reply([{ id: CLIENT_SITE, client_id: CLIENT_ID, status: 'live', edition: 'presence', custom_domain: 'client.example', last_published_at: '2026-06-01T00:00:00Z' }]);
  if (table === 'clients') return reply([{ email: 'owner@client.example', name: 'A client' }]);
  if (table === 'suppressed_emails') return reply([]);
  if (table === 'presence_service_links') return reply([{ agency_site_id: STUDIO_SITE }]);
  if (table === 'presence_identity') return reply([{ business_name: 'Cedar Salon' }]);
  if (table === 'presence_locations') return reply([]);
  if (table === 'presence_visits') {
    visitReads.push(q);
    const off = Number(u.searchParams.get('offset') || 0), lim = Number(u.searchParams.get('limit') || 1000);
    const ts = u.searchParams.getAll('ts');
    const from = ts.find((x) => x.startsWith('gte.'))?.slice(4), until = ts.find((x) => x.startsWith('lt.'))?.slice(3);
    return reply(visits.filter((v) => (!from || v.ts >= from) && (!until || v.ts < until)).slice(off, off + lim));
  }
  if (table === 'presence_ai_checks') {
    aiReads.push(q);
    // the database's answer: newest first, the filter it was given
    const lte = /month=lte\.(\d{4}-\d{2})/.exec(q)?.[1];
    return reply(AI_ROWS.filter((r) => !lte || r.month <= lte).slice(0, 2));
  }
  if (table === 'presence_connected_data') return reply(listing ? [listing] : []);
  return reply([]);
};

const P = '../../supabase/functions/presence';
const MR = await import(`${P}/ops/monthly_report.ts`);
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const DEC5 = '2026-12-05T18:00:00.000Z';   // November's report is due (the 4th to 6th; ten in the morning in Los Angeles)
const text = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ');
const GBP = { rating: 4.8, review_count: 47, new_reviews: 5, unreplied_reviews: 2 };

// ── 1. pure: which listing copy speaks for a month, and the kept copies ──
{
  // November's report, on the studio's clock: the month ends at 2026-12-01T08:00Z
  const end = Date.parse('2026-12-01T08:00:00.000Z');
  const fresh = (iso) => typeof MR.listingFresh === 'function' && MR.listingFresh(iso, end);
  ok('the rule is three days', MR.LISTING_FRESH_DAYS === 3);
  ok('a copy read Nov 23, a week before November ended, doesn’t speak for it', !fresh('2026-11-23T07:02:00.000Z') && typeof MR.listingFresh === 'function');
  ok('a copy read on a send day does', fresh('2026-12-04T07:02:00.000Z'));
  ok('three days before the month ended to the minute does, a minute earlier doesn’t', fresh(new Date(end - 3 * 86_400_000).toISOString()) && !fresh(new Date(end - 3 * 86_400_000 - 60_000).toISOString()));
  ok('a copy read after the send days covers other days: it doesn’t', !fresh('2026-12-19T07:02:00.000Z') && typeof MR.listingFresh === 'function');
  ok('a copy with no date, or a broken one, doesn’t', !fresh(null) && !fresh('') && !fresh('soon') && typeof MR.listingFresh === 'function');
  const d = (m) => ({ month: m, monthLabel: m, visitors: 1 });
  if (typeof MR.withReportCopy === 'function') {
    let c = null;
    for (let i = 0; i < 30; i++) c = MR.withReportCopy(c, d(`20${25 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`));
    const ks = Object.keys(c.months).sort();
    ok('copies: the newest 24 months kept', ks.length === 24 && ks[0] === '2025-07' && ks[23] === '2027-06', ks.join(','));
    ok('copies: a stray key or a month under the wrong key is dropped', Object.keys(MR.normalizeReportCopies({ months: { junk: d('junk'), '2026-05': d('2026-04'), '2026-06': d('2026-06') } }).months).join() === '2026-06');
    ok('copies: nothing stored reads as none', Object.keys(MR.normalizeReportCopies(null).months).length === 0);
  } else ok('copies: kept', false, 'no withReportCopy');
}

// ── 2. the send: old listing numbers left out, the month's own AI check, the month kept ──
reset({ enabled: true, note: '', last_month: '2026-10', ai_checks: true, pdf: false });
listing = { data: GBP, fetched_at: '2026-11-23T07:02:00.000Z' };   // 12 days before the send
visits = [{ ts: '2026-11-10T18:00:00.000Z', kind: 'pageview', path: '/', visitor_hash: 'v1' }, { ts: '2026-11-11T18:00:00.000Z', kind: 'pageview', path: '/menu/', visitor_hash: 'v2' }];
{
  const r = await quiet(() => MR.runMonthlyReports(20, DEC5));
  ok('November’s report went out', r.sent === 1 && sends.length === 1, JSON.stringify(r));
  const body = text(sends[0]?.html);
  ok('it doesn’t call 12-day-old numbers “the last 30 days”', !/in the last 30 days/.test(body) && !/47 Google review/.test(body) && !/waiting for your reply/.test(body), body.slice(0, 400));
  ok('the AI part reads the report’s month and before, never December’s', aiReads.length === 1 && /month=lte\.2026-11/.test(aiReads[0]), aiReads.join(' | '));
  ok('…so it says November’s 3 of 7, up from 2', /for 3 of the 7 questions/.test(body) && /up from 2/.test(body) && !/6 of the 7/.test(body), body.slice(0, 600));
  const kept = rows.find((x) => x.name === MR.REPORT_COPIES_NAME);
  const copy = kept ? JSON.parse(kept.body) : null;
  ok('the sent month’s numbers are kept beside the report', !!copy && copy.months && copy.months['2026-11'] && copy.months['2026-11'].visitors === 2, kept ? kept.body.slice(0, 200) : 'no row');
  ok('…without the old listing numbers', copy && copy.months['2026-11'] && (!copy.months['2026-11'].reviews || copy.months['2026-11'].reviews.count === null));
}

// ── 3. a fresh listing copy still reaches the report ──
reset({ enabled: true, note: '', last_month: '2026-10', pdf: false });
listing = { data: GBP, fetched_at: '2026-12-04T07:02:00.000Z' };
{
  await quiet(() => MR.runMonthlyReports(20, DEC5));
  const body = text(sends[0]?.html);
  ok('a copy read the day before is shown', /4\.8 stars from 47 Google reviews/.test(body) && /5 new in the last 30 days/.test(body), body.slice(0, 400));
}

// ── 4. the shelf draws a kept month as it was sent, without today's reads ──
reset({ enabled: true, note: '', last_month: '2026-11', sent_months: ['2026-11'] });
rows.push({ id: 'row-copies', site_id: CLIENT_SITE, name: MR.REPORT_COPIES_NAME ?? '__monthly_report_copies__', updated_at: stamp(), body: JSON.stringify({ months: { '2026-11': {
  month: '2026-11', monthLabel: 'November 2026', visitors: 431, pageviews: 902, truncated: false, enquiries: 4, topPages: [{ path: '/', views: 300 }], publishes: 2, lastPublishedAt: '2026-11-20T18:00:00.000Z', address: 'https://client.example',
  siteName: 'Cedar Salon', priorLabel: 'October', priorVisitors: 400, search: null, followed: [], ai: null, reviews: null, health: null, speed: null, googleSpeed: null, maps: null, contacts: null, drop: null,
} } }) });
listing = { data: GBP, fetched_at: new Date().toISOString() };
{
  const res = await quiet(() => MR.handleClientReportPdf({ id: CLIENT_SITE, client_id: CLIENT_ID }, '2026-11', {}));
  const pdf = new TextDecoder().decode(new Uint8Array(await res.arrayBuffer()));
  ok('the kept month is drawn (200, a PDF)', res.status === 200 && pdf.startsWith('%PDF'));
  ok('…from what was sent: 431 visits', pdf.includes('431'));
  ok('…without reading today’s visits', visitReads.length === 0, visitReads.join(' | '));
}

// ── 5. a month sent before copies were kept: drawn from its own month, never today's numbers ──
reset({ enabled: true, note: '', last_month: '2026-11', sent_months: ['2026-11', '2026-03'] });
listing = { data: GBP, fetched_at: '2026-12-12T07:00:00.000Z' };   // a copy read now: it says nothing about March
visits = [{ ts: '2026-03-10T18:00:00.000Z', kind: 'pageview', path: '/', visitor_hash: 'v1' }];
{
  const res = await quiet(() => MR.handleClientReportPdf({ id: CLIENT_SITE, client_id: CLIENT_ID }, '2026-03', {}));
  const pdf = new TextDecoder().decode(new Uint8Array(await res.arrayBuffer()));
  ok('an old month is still drawn', res.status === 200 && pdf.startsWith('%PDF'));
  ok('…its visits, deleted six months on, aren’t counted, and it says so (report_leftovers_699_test.mjs)', !visitReads.length && pdf.includes('We keep visits for six months'), visitReads.join(' | ').slice(0, 300));
  ok('…not today’s Google review numbers', !pdf.includes('Google review'));
  ok('…and the AI part reads March and before', aiReads.length === 1 && /month=lte\.2026-03/.test(aiReads[0]), aiReads.join(' | '));
}

// ── 5b. the next run gives months sent before copies were kept a copy of their own ──
reset({ enabled: true, note: '', last_month: '2026-10', pdf: false, sent_months: ['2026-10', '2026-09', '2026-08'] });
rows.push({ id: 'row-copies', site_id: CLIENT_SITE, name: MR.REPORT_COPIES_NAME, updated_at: stamp(), body: JSON.stringify({ months: { '2026-08': { month: '2026-08', monthLabel: 'August 2026', visitors: 999, pageviews: 1200, truncated: false, enquiries: 1, topPages: [], publishes: 0, lastPublishedAt: null, address: '', siteName: 'Cedar Salon', priorLabel: 'July', priorVisitors: null, search: null, followed: [], ai: null, reviews: null, health: null, speed: null, googleSpeed: null, maps: null, contacts: null, drop: null } } }) });
visits = [
  { ts: '2026-11-10T18:00:00.000Z', kind: 'pageview', path: '/', visitor_hash: 'v1' },
  { ts: '2026-10-12T18:00:00.000Z', kind: 'pageview', path: '/', visitor_hash: 'v2' },
  { ts: '2026-10-13T18:00:00.000Z', kind: 'pageview', path: '/menu/', visitor_hash: 'v3' },
];   // nothing in September
{
  const r = await quiet(() => MR.runMonthlyReports(20, DEC5));
  const copies = JSON.parse(rows.find((x) => x.name === MR.REPORT_COPIES_NAME).body).months;
  ok('November went out and is kept', r.sent === 1 && copies['2026-11']?.visitors === 1, JSON.stringify(Object.keys(copies)));
  ok('October, sent before copies were kept, now has one from its own month', copies['2026-10']?.visitors === 2, JSON.stringify(copies['2026-10'] || null).slice(0, 120));
  ok('September, whose draw found no visits, is not kept: a draw after visits are deleted would keep a false 0', !copies['2026-09'], JSON.stringify(Object.keys(copies)));
  ok('a copy already kept is never replaced', copies['2026-08']?.visitors === 999);
  ok('at most three months a run', MR.COPY_BACKFILL_PER_RUN === 3);
}

// ── 6. a kept month has a size cap, and a copy that was trimmed says so (review of PR 700) ──
{
  const real = {
    month: '2026-11', monthLabel: 'November 2026', visitors: 431, pageviews: 902, truncated: false, enquiries: 4,
    topPages: [{ path: '/', views: 300 }, { path: '/menu/', views: 120 }, { path: '/about-us/', views: 80 }, { path: '/contact/', views: 40 }, { path: '/updates/spring-menu/', views: 22 }],
    publishes: 2, lastPublishedAt: '2026-11-20T18:00:00.000Z', address: 'https://cedar.example', siteName: 'Cedar Salon', priorLabel: 'October', priorVisitors: 400,
    search: { clicks: 64, impressions: 2140, priorClicks: 59, priorImpressions: 1900 },
    followed: Array.from({ length: 10 }, (_, i) => ({ term: `hair salon near me ${i}`, position: 4 + i, priorPosition: 6 + i, clicks: 10 - i })),
    ai: { month: '2026-11', asked: 10, named: 6, priorNamed: 4, engines: 'Claude', newlyNamed: 'Who does the best curly cuts in Burbank?', questions: Array.from({ length: 10 }, (_, i) => ({ q: `Who is the best hair salon in Burbank for curly hair, question ${i}?`, named: i % 2 === 0 })) },
    reviews: { rating: 4.8, count: 47, newGoogle: 5, unreplied: 2, ownNew: 1 }, health: { n: 2, then: 5, fixed: 2 }, speed: null, googleSpeed: null,
    maps: { phrase: 'hair salon', size: 7, spacing: 1, ranks: Array.from({ length: 49 }, (_, i) => (i % 5 === 0 ? null : (i % 20) + 1)), top3: 12, total: 49, priorTop3: 9, checkedAt: '2026-11-15T00:00:00.000Z', others: [{ phrase: 'barber', top3: 4, total: 49 }] },
    contacts: { calls: 15, emails: 8, prior: 20 },
    drop: { pct: 22, now: 431, was: 552, short: 'Mostly fewer Google searches', sentence: 'Visits fell 22% on October, mostly fewer Google searches for your name.', parts: [{ channel: 'google', name: 'Google', now: 200, was: 320, change: -120 }], search: { term: 'cedar salon', now: 40, was: 90, own_name: true } },
  };
  const size = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
  ok(`a full real-shaped month is kept whole (${size(real)} bytes, under the cap)`, typeof MR.trimReportCopy === 'function' && size(real) < MR.REPORT_COPY_MAX_BYTES && !MR.trimReportCopy(real).trimmed && MR.withReportCopy(null, real).months['2026-11'].ai.questions.length === 10);
  const huge = { ...real, ai: { ...real.ai, questions: Array.from({ length: 10 }, () => ({ q: 'x'.repeat(5000), named: true })) }, topPages: real.topPages.map((p) => ({ ...p, path: '/' + 'y'.repeat(3000) })) };
  const kept = MR.withReportCopy(null, huge).months['2026-11'];
  ok('an oversized month is trimmed under the cap, marked, its numbers whole', kept.trimmed === true && size(kept) <= MR.REPORT_COPY_MAX_BYTES && kept.visitors === 431 && kept.ai.named === 6 && kept.ai.questions.length === 10, String(size(kept)));
  const vast = { ...real, maps: { ...real.maps, ranks: Array.from({ length: 6000 }, () => 17) } };
  const kept2 = MR.withReportCopy(null, vast).months['2026-11'];
  ok('…when the words alone aren’t enough, the lists and the map go and the numbers stay', kept2.trimmed === true && size(kept2) <= MR.REPORT_COPY_MAX_BYTES && kept2.maps === null && kept2.visitors === 431 && kept2.search.clicks === 64, String(size(kept2)));
  const { reportPdf } = await import(`${P}/lib/report_pdf.ts`);
  const text = (d) => new TextDecoder().decode(reportPdf(d, { studioName: 'Brightline Studio', siteName: 'Cedar Salon' }));
  ok('the PDF drawn from a trimmed copy says details were left out', text(kept).includes('Some details of this month'));
  ok('…a whole month says nothing of the kind', !text(real).includes('Some details of this month'));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
