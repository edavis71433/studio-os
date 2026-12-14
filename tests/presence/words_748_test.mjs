// ── Builder item 748 (full review Dec 13: reports L02 #5, L02 #12a-c, L05 #13, L04 #17f, L15 #13c) ──
//   deno run --allow-read --allow-env tests/presence/words_748_test.mjs
// Words the coach and the reports print in front of a client: ordinals ("21st", never
// "21th"), plain dates ("Dec 20", never "2026-12-20"), "1 year online" said once, a season
// line cut at its first full stop, "About Us" never shouted, no "0 questions", an AI limit
// that frees up as it really does, and a dismissed coach idea that stays dismissed.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-13T18:00:00Z');   // the coach's calendar (holidays, the anniversary) reads today
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

const P = '../../supabase/functions/presence';
const words = await import(`${P}/lib/report_words.ts`).catch(() => ({}));
const { searchInsights } = await import(`${P}/analytics/search_perf.ts`);
const { coachOpportunities } = await import(`${P}/coach/rules.ts`);
const { growthPackFor } = await import(`${P}/coach/packs.ts`);
const { buildContentPerformance } = await import(`${P}/lib/content_performance.ts`);
const { costWords } = await import(`${P}/lib/ai_watch.ts`);
const salesAi = await import(`${P}/routes/sales_ai.ts`);

// ── an ordinal helper ──
{
  const want = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 11: '11th', 12: '12th', 13: '13th', 21: '21st', 22: '22nd', 23: '23rd', 31: '31st', 42: '42nd', 101: '101st', 111: '111th', 112: '112th' };
  ok('ordinals: 1st to 112th', typeof words.ordinal === 'function' && Object.entries(want).every(([n, w]) => words.ordinal(Number(n)) === w), typeof words.ordinal);
  const at = (p) => searchInsights({ impressions: 900, clicks: 12, priorImpressions: null, priorClicks: null, ctr: 0.013, position: p, period: '2026-11', hasData: true, totalImpressions: 900, totalClicks: 12, firstImpressionAt: null, firstSearchClickAt: null })
    .find((i) => i.key === 'search_position')?.sentence || '';
  ok('"You usually appear around 21st", never "21th"', /around 21st in Google/.test(at(21.2)) && !/\d+th/.test(at(21.2).replace(/\b(1[123])th\b/, '')), at(21.2));
  ok('…22nd, 23rd and 42nd too', /22nd/.test(at(22)) && /23rd/.test(at(23)) && /42nd/.test(at(42)), [at(22), at(23), at(42)].join(' | '));
  ok('a plain date: Dec 20', typeof words.plainDay === 'function' && words.plainDay('2026-12-20') === 'Dec 20' && words.plainDay('2027-06-21') === 'Jun 21');
}

// ── the coach's dates, the anniversary and the season line ──
{
  const facts = { business_name: 'Pine & Pour', tagline: '', description: 'A small wine bar.', story: '', service_area: '', phone: '(213) 555-0140', email: 'hi@pine.example', booking_url: '', ordering_url: '', address: '', hours_text: '',
    offerings: [{ id: 'o1', name: 'Rye Gnocchi', category: 'Mains', price_text: '$24', description: 'brown butter, sage', visible: true }],
    faq_questions: [], faqs_full: [], posts_full: [], post_titles: [], testimonial_count: 0, voice: { tone_notes: '', preferred_vocabulary: '', never_claim: '' } };
  const { GROWTH_PACKS } = await import(`${P}/coach/packs.ts`);
  const pack = GROWTH_PACKS.restaurant;
  const events = [
    { key: 'anniversary-2026', kind: 'anniversary', name: '1 year online', date: '2026-12-20', lead_days: 21, days_away: 7 },
    { key: 'season-summer-2027', kind: 'season', name: 'Summer', date: '2027-06-21', lead_days: 21, days_away: 190 },
    { key: 'new-years-eve-2026', kind: 'holiday', name: 'New Year’s Eve', date: '2026-12-31', lead_days: 21, days_away: 18 },
  ];
  const opps = coachOpportunities({ facts, pack, events, evidence: [], nowIso: '2026-12-13T18:00:00Z' });
  const anniv = opps.find((o) => o.area === 'industry_event');
  const text = JSON.stringify(anniv || {});
  ok('the anniversary: "turns 1 year online on Dec 20"', !!anniv && /turns 1 year online on Dec 20\./.test(anniv.opportunity), anniv?.opportunity);
  ok('…"online" once in the writer’s brief, and in its evidence', !/online online/.test(text) && !/1 year online ago/.test(text) && /has been online for 1 year/.test(text), text.slice(0, 500));
  const season = opps.find((o) => o.area === 'seasonal');
  ok('the season line: a plain date, cut at the first full stop, one full stop', !!season && season.opportunity === 'Summer starts Jun 21: patio season.', season?.opportunity);
  const holiday = opps.find((o) => o.area === 'holiday');
  const htext = JSON.stringify(holiday || {});
  ok('a holiday’s dates are plain too', !!holiday && /Dec 31/.test(holiday.opportunity) && !/\d{4}-\d{2}-\d{2}/.test(holiday.opportunity) && !/falls on 2026/.test(htext), holiday?.opportunity);
}

// ── "Your ABOUT US page" ──
{
  const perf = (path) => buildContentPerformance({ visitors: 40, pageviews: 90, topPages: [{ path, views: 30 }, { path: '/', views: 20 }, { path: '/menu/', views: 9 }, { path: '/contact/', views: 5 }, { path: '/faq/', views: 4 }], topSources: [], devices: [], hasData: true, truncated: false }).suggestions.map((s) => s.text).join(' ');
  ok('"Your About Us page", never shouted', /About Us page/.test(perf('/about-us/')) && !/ABOUT US/.test(perf('/about-us/')), perf('/about-us/'));
  ok('FAQ still reads FAQ, and FAQs reads FAQs', /FAQ page/.test(perf('/faq/')) && /FAQs page/.test(perf('/faqs/')), perf('/faqs/'));
}

// ── "About 6 cents a month for 0 questions" ──
ok('no questions: no "0 questions"', !/\b0 questions/.test(costWords(0)) && /no questions/i.test(costWords(0)), costWords(0));
ok('…7 questions still cost what they cost', costWords(7) === 'About 42 cents a month for 7 questions' || /for 7 questions$/.test(costWords(7)), costWords(7));

// ── the AI help limit frees up as it really does ──
{
  const say = typeof salesAi.dayLimitWords === 'function' ? salesAi.dayLimitWords() : '';
  ok('the limit’s words don’t promise "tomorrow"', !!say && !/starts again tomorrow/.test(say) && /24 hours/.test(say), say);
}

// ── a dismissed coach idea stays dismissed: the real coach run, against a stand-in database ──
{
  const { runGrowthCoach } = await import(`${P}/coach/engine.ts`);
  const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  let memory = [], memFail = false;
  const inserted = [], superseded = [];
  const reply = (b, st = 200) => new Response(b === null ? null : JSON.stringify(b), { status: st, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)), m = (init.method || 'GET').toUpperCase(), q = decodeURIComponent(u.pathname + u.search);
    if (q.includes('presence_evidence_runs')) return reply([{ id: 'run1' }]);
    if (q.includes('presence_evidence?')) return reply([{ type: 'trust.contact_missing', human: 'There is no phone number or email on the site.', resource: 'contact' }]);
    if (q.includes('presence_growth_opportunities')) {
      if (m === 'PATCH') { superseded.push(q); return reply(null, 204); }
      // as the database answers a save: asked for the new rows back (return=representation), one row
      // per row saved; otherwise nothing. Since PR 706 the coach saves first and reads the new ids back.
      if (m === 'POST') {
        const rows = JSON.parse(init.body);
        inserted.push(...rows);
        if (!/return=representation/.test(new Headers(init.headers).get('Prefer') || '')) return reply(null, 201);
        return reply(rows.map(() => ({ id: crypto.randomUUID(), created_at: new Date().toISOString() })), 201);
      }
      if (memFail) return reply({ message: 'timeout' }, 503);
      // as the database answers: the filter it was given, newest first, cut at the limit
      const st = u.searchParams.get('status');
      const allowed = st && st.startsWith('in.(') ? st.slice(4, -1).split(',') : null;
      const lim = Number(u.searchParams.get('limit') || 1000);
      return reply(memory.filter((r) => !allowed || allowed.includes(r.status)).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, lim));
    }
    return reply(m === 'GET' ? [] : null, m === 'GET' ? 200 : 201);
  };
  const site = { id: SITE, client_id: null, template_slug: 'business-classic', template_version: '1.0.0', status: 'live', edition: 'presence' };
  const first = await runGrowthCoach(site);
  const trust = inserted.find((o) => o.area === 'trust_building');
  ok('the coach suggests closing the trust gap the evidence shows', first.ok && !!trust, JSON.stringify(first));
  // the owner dismissed it, and the panel has been opened about 30 times since: 200+ newer rows
  memory = [{ opp_key: trust.opp_key, opp_hash: trust.opp_hash, status: 'dismissed', deferred_until: null, created_at: '2026-11-01T00:00:00Z' },
    ...Array.from({ length: 240 }, (_, i) => ({ opp_key: `holiday:x-${i}`, opp_hash: `h${i}`, status: 'superseded', deferred_until: null, created_at: new Date(Date.UTC(2026, 10, 2) + i * 3_600_000).toISOString() }))];
  inserted.length = 0;
  const again = await runGrowthCoach(site);
  ok('a dismissed idea stays dismissed after many newer runs', again.ok && !inserted.some((o) => o.opp_key === trust.opp_key && o.opp_hash === trust.opp_hash), inserted.map((o) => o.opp_key).join(', '));
  memFail = true; superseded.length = 0; inserted.length = 0;
  const failed = await runGrowthCoach(site);
  memFail = false;
  ok('a failed read of what the owner decided stops the run: nothing replaced, nothing added', failed.ok === false && failed.error === 'memory_read_failed' && superseded.length === 0 && inserted.length === 0, JSON.stringify(failed));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
