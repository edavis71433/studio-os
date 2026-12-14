// ── Round nine: the rest of builder items 671, 682, 688, 690 and 710 (round eight built the first parts) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/leftovers_r9_test.mjs
//   671  removing a domain checks the site forgot it before the hosting name goes (review 22 #14);
//        Website health says when the records point straight at the host (06 #3)
//   682  the SVG check takes "<svg/onload=…>" for what it is (L05 #11)
//   688  the content form's file limits are checked inside the write (L13 #14f; the route itself is
//        driven in intake_form_test.mjs)
//   690  the review form has a time ticket (L14 #4); the calendar feed a limit per link (L12 #16a);
//        the main site's contact form is driven through its server in doors_r9_test.mjs
//   710  the survey's studio: only Google's own review links (the door is driven in doors_r9_test.mjs)
// Every check calls the code; the clock is pinned, as the tickets and the dates here need.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const restoreClock = pinClock('2026-12-13T18:00:00Z');
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('HOSTING_DOMAIN'); Deno.env.delete('AGENCY_SITE_ID');
const db = installFakePostgrest();
const NF = { custom: 'www.bakery.example', patches: [] };
const inner = globalThis.fetch;
let rateOk = true;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.netlify.com') {
    const body = init.body ? JSON.parse(init.body) : null;
    if (method === 'PATCH' && body && 'custom_domain' in body) { NF.custom = body.custom_domain; NF.patches.push(body.custom_domain); }
    return reply({ id: 'nf1', name: 'presence-site', default_domain: 'presence-site.netlify.app', custom_domain: NF.custom, domain_aliases: [], state: 'current' });
  }
  if (u.hostname === 'dns.google') {   // the domain's records: www points at the host's own name
    const name = u.searchParams.get('name'), type = u.searchParams.get('type');
    return reply({ Status: 0, Answer: name === 'www.bakery.example' && type === 'CNAME' ? [{ name, type: 5, data: 'presence-bakery.netlify.app.' }] : [] });
  }
  if (u.pathname.endsWith('/rpc/rate_hit')) return reply(rateOk);
  if (u.hostname === 'cloudflare-dns.com' || u.hostname.endsWith('.example')) return reply({ Status: 3, Answer: [] }, 200);
  return inner(url, init);
};
const P = '../../supabase/functions/presence';
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

// ── 671: a removal whose own record doesn't save puts the host back, and lets nothing else go ──
{
  const SITE = '5e000000-0000-4000-8000-000000000071';
  const { handleDomain } = await import(`${P}/routes/admin.ts`);
  const site = { id: SITE, client_id: 'c1', status: 'live', custom_domain: 'www.bakery.example', netlify_site_id: 'nf1' };
  db.reset({ presence_sites: [{ ...site }], presence_change_events: [], presence_sales_templates: [] });
  db.failMethod.set('presence_sites', 'PATCH');
  NF.custom = 'www.bakery.example'; NF.patches = [];
  const r = await quiet(() => handleDomain(new Request('https://fn.test/x', { method: 'DELETE', body: JSON.stringify({ confirm: 'www.bakery.example' }) }), 'DELETE', site, { kind: 'system', userId: 'sys', email: 'system', requestId: 't' }, {}));
  db.failMethod.delete('presence_sites');
  const j = await r.json().catch(() => ({}));
  ok('removing a domain whose own record didn’t save says so, and it stays connected', r.status === 502 && /still connected/.test(String(j.message || '')), `${r.status} ${JSON.stringify(j)}`);
  ok('…the host serves it again', NF.custom === 'www.bakery.example' && NF.patches.includes(null), JSON.stringify(NF.patches));
  ok('…and the hosting name was never let go: nothing read or wrote it', !db.log.some((l) => /__hosting_name__/.test(l.url)), db.log.filter((l) => /__hosting_name__/.test(l.url)).map((l) => `${l.method} ${l.url}`).join(' | '));
}

// ── 671: Website health says when the records point straight at the host ──
{
  const SITE = '5e000000-0000-4000-8000-000000000672';
  Deno.env.set('HOSTING_DOMAIN', 'sites.studio.example');
  const { hostingNameFor } = await import(`${P}/lib/hosting_name.ts`);
  const name = hostingNameFor(SITE);
  const site = { id: SITE, client_id: 'c1', status: 'live', edition: 'presence', custom_domain: 'www.bakery.example', netlify_site_id: null, template_slug: 'business-classic', template_version: '1.0.0', last_published_at: '2026-12-01T00:00:00Z' };
  db.reset({ presence_sites: [{ ...site }], presence_sales_templates: [{ id: 'hn1', site_id: SITE, kind: 'proposal', name: '__hosting_name__', title: '', body: JSON.stringify({ name, target: 'presence-bakery.netlify.app' }), deleted_at: null, updated_at: '2026-12-01T00:00:00Z' }] });
  const { handleWebsiteHealth } = await import(`${P}/routes/health_page.ts`);
  const res = await quiet(() => handleWebsiteHealth(site, {}));
  const body = await res.json().catch(() => null);
  const checks = (body?.data?.categories || []).flatMap((c) => c.checks || []);
  const line = checks.find((c) => /points straight at the host/.test(c.title));
  ok('Website health says the records point straight at the host', res.status === 200 && !!line, `${res.status} ${checks.map((c) => c.title).join(' | ').slice(0, 300)}`);
  ok('…with the one change: point the domain at the site’s name on the studio’s domain', !!line && line.why.includes(`point www.bakery.example at ${name} instead of presence-bakery.netlify.app`), line?.why);
  // once the client points www at the hosting name, the line goes
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (new URL(String(url)).hostname === 'dns.google' ? new Response(JSON.stringify({ Status: 0, Answer: new URL(String(url)).searchParams.get('type') === 'CNAME' ? [{ data: `${name}.` }] : [] }), { status: 200 }) : realFetch(url, init));
  const fixed = await (await quiet(() => handleWebsiteHealth(site, {}))).json().catch(() => null);
  globalThis.fetch = realFetch;
  ok('…and not once the records point at that name', !(fixed?.data?.categories || []).flatMap((c) => c.checks || []).some((c) => /straight at the host/.test(c.title)));
  Deno.env.delete('HOSTING_DOMAIN');
  const { straightToHost } = await import(`${P}/lib/hosting_name.ts`);
  ok('a failed read says nothing', (await straightToHost({ id: 'x', custom_domain: 'www.bakery.example' }, { ready: async () => 'n.example', lookup: async () => { throw new Error('dns'); } })) === null);
}

// ── 682: <svg/onload> ──
{
  const { svgSafe } = await import(`${P}/lib/client_files.ts`);
  ok('"<svg/onload=…>" is refused', svgSafe('<svg xmlns="http://www.w3.org/2000/svg"/onload=alert(1)></svg>') === false && svgSafe('<svg/onload=alert(1) xmlns="http://www.w3.org/2000/svg"></svg>') === false);
  ok('…and a quote straight before the handler', svgSafe('<svg xmlns="http://www.w3.org/2000/svg" x="1"onload="alert(1)"></svg>') === false);
  ok('a plain drawing still passes', svgSafe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z" fill="#123"/></svg>') === true);
}

// ── 688: the limits inside the write ──
{
  const F = await import(`${P}/lib/intake_form.ts`);
  const qs = [{ id: 'q1', kind: 'files', label: 'Photos' }];
  const file = (i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `p${i}.jpg`, mime: 'image/jpeg', at: '2026-12-13T00:00:00Z' });
  const full = { v: 1, answers: { q1: { files: Array.from({ length: F.FILES_PER_QUESTION }, (_, i) => file(i)) } } };
  ok('a full question takes no more, even when the check before the upload saw room', typeof F.withIntakeFile === 'function' && F.withIntakeFile(full, qs, 'q1', file(99), '2026-12-13T00:00:00Z') === null);
  const one = typeof F.withIntakeFile === 'function' ? F.withIntakeFile({ v: 1, answers: {} }, qs, 'q1', file(1), '2026-12-13T00:00:00Z') : null;
  ok('…a question with room takes it', one && one.answers.q1.files.length === 1);
  const manyQs = Array.from({ length: 4 }, (_, i) => ({ id: `q${i + 1}`, kind: 'files', label: `Photos ${i}` }));
  const formFull = { v: 1, answers: Object.fromEntries(manyQs.slice(0, 3).map((q, k) => [q.id, { files: Array.from({ length: F.FILES_PER_FORM / 3 }, (_, i) => file(k * 100 + i)) }])) };
  ok('…and a full form takes no more on any question', typeof F.withIntakeFile === 'function' && F.withIntakeFile(formFull, manyQs, 'q4', file(999), '2026-12-13T00:00:00Z') === null);
}

// ── 690: the review form's time ticket ──
{
  const SITE = '5e000000-0000-4000-8000-000000000690';
  const R = await import(`${P}/routes/reviews.ts`);
  const { readTicket } = await import(`${P}/lib/form_check.ts`);
  db.reset({ presence_sites: [{ id: SITE, status: 'live' }], presence_agency_clients: [], presence_reviews: [], presence_contacts: [], presence_identity: [{ site_id: SITE, business_name: 'Harbor Bakery' }] });
  const page = await quiet(() => R.handleReviewPage(new Request(`https://fn.test/functions/v1/presence/reviews/${SITE}?embed=1`, { headers: { 'cf-connecting-ip': '203.0.113.8' } }), SITE, {}));
  const html = await page.text();
  const ticket = /name="_t" value="([0-9a-f.]+)"/.exec(html)?.[1] || '';
  ok('the review page carries a time ticket for this site', page.status === 200 && !!ticket, html.slice(0, 120));
  const restore = pinClock(Date.now() + 60_000);   // a person a minute later
  ok('…a good one a minute later', (await readTicket(ticket, SITE, Math.floor(Date.now() / 1000))) === 'ok');
  const send = (b) => quiet(() => R.handleReviewSubmit(new Request('https://fn.test/r', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, body: JSON.stringify({ rating: 5, name: 'Ana', body: 'Lovely cut and a warm welcome.', ...b }) }), SITE, {}));
  const reviews = () => (db.tables.presence_reviews || []).length;
  const none = await send({});
  ok('a review sent with no ticket is asked to reload, and nothing is written', none.status === 400 && reviews() === 0, String(none.status));
  const forged = await send({ _t: `${Math.floor(Date.now() / 1000) - 60}.${'0'.repeat(32)}` });
  ok('…one with a forged ticket is answered calmly, and nothing is written', forged.status === 200 && reviews() === 0, String(forged.status));
  const good = await send({ _t: ticket });
  ok('…one sent from the page a minute after it opened is kept', good.status === 200 && reviews() === 1, String(good.status));
  restore();
  const fast = await send({ _t: ticket });
  ok('…and the same page sent in the same second is a script: calm, nothing written', fast.status === 200 && reviews() === 1, String(fast.status));
}

// ── 690: the calendar feed's limit, per feed link ──
{
  const C = await import(`${P}/routes/calendar.ts`);
  ok('a feed link may be read 120 times an hour', C.FEED_READS_PER_HOUR === 120);
  rateOk = false;
  const r = await quiet(() => C.handleCalendarFeed('a'.repeat(40)));
  rateOk = true;
  ok('past it the feed answers 429, before any search', r.status === 429 && !db.log.some((l) => /presence_sales_templates/.test(l.url) && /__calendar_feed__/.test(l.url) && /like/.test(l.url)), String(r.status));
}

// ── 710: only Google's own review links are shown ──
{
  const S = await import(`${P}/routes/project_survey.ts`);
  ok('Google’s review links pass; anything else is dropped', S.googleReviewUrl('https://g.page/r/abc/review') === 'https://g.page/r/abc/review' && S.googleReviewUrl('https://search.google.com/local/writereview?placeid=X').startsWith('https://search.google.com/') && S.googleReviewUrl('https://evil.example/g.page') === '' && S.googleReviewUrl('javascript:alert(1)') === '' && S.googleReviewUrl('http://g.page/r/abc/review') === '');
  const r = await quiet(() => S.handleSurveyStudio(new Request('https://fn.test/survey/studio?c=not-a-link', { headers: { 'cf-connecting-ip': '203.0.113.5' } }), {}));
  const j = await r.json();
  ok('a link that finds no studio, with no platform studio set, learns nothing', r.status === 200 && j.data && !j.data.name && !j.data.email && !j.data.review_url, JSON.stringify(j));
}

restoreClock();
const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
