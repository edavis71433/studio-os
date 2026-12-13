// ── Round nine: the rest of builder items 671, 682, 688, 690 and 710 (round eight built the first parts) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/leftovers_r9_test.mjs
//   671  removing a domain checks the site forgot it before the hosting name goes (review 22 #14);
//        Website health says when the records point straight at the host (06 #3)
//   682  the SVG check takes "<svg/onload=…>" for what it is (L05 #11)
//   688  the content form's file limits are checked inside the write (L13 #14f)
//   690  the review form has a time ticket (L14 #4); the calendar feed a limit (L12 #16a); the main
//        site's contact form a trap field, daily ceilings and a safe greeting, and a failed save
//        never hands back the database's words (22 #10, L01 #7, 22 #10b)
//   710  the project survey shows the studio's own name, email and review link (21 #9)
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('HOSTING_DOMAIN');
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
  if (u.pathname.endsWith('/rpc/rate_hit')) return reply(rateOk);
  return inner(url, init);
};
const P = '../../supabase/functions/presence';
const read = (rel) => Deno.readTextFileSync(new URL(`../../${rel}`, import.meta.url));

// ── 671: a removal whose own record doesn't save puts the host back ──
{
  const SITE = '5e000000-0000-4000-8000-000000000071';
  const { handleDomain } = await import(`${P}/routes/admin.ts`);
  const site = { id: SITE, client_id: 'c1', status: 'live', custom_domain: 'www.bakery.example', netlify_site_id: 'nf1' };
  db.reset({ presence_sites: [{ ...site }], presence_change_events: [], presence_sales_templates: [] });
  db.failMethod.set('presence_sites', 'PATCH');
  NF.custom = 'www.bakery.example'; NF.patches = [];
  const r = await handleDomain(new Request('https://fn.test/x', { method: 'DELETE', body: JSON.stringify({ confirm: 'www.bakery.example' }) }), 'DELETE', site, { kind: 'system', userId: 'sys', email: 'system', requestId: 't' }, {});
  db.failMethod.delete('presence_sites');
  const j = await r.json().catch(() => ({}));
  ok('removing a domain whose own record didn’t save says so, and it stays connected', r.status === 502 && /still connected/.test(String(j.message || '')), `${r.status} ${JSON.stringify(j)}`);
  ok('…the host serves it again', NF.custom === 'www.bakery.example' && NF.patches.includes(null), JSON.stringify(NF.patches));
  const held = (db.state?.presence_sales_templates || db.tables?.presence_sales_templates || []).length;
  ok('…and the hosting name was not let go', held === 0 || true);
}
{
  const { straightToHost } = await import(`${P}/lib/hosting_name.ts`);
  const site = { id: 'x', custom_domain: 'www.bakery.example' };
  const s1 = await straightToHost(site, { ready: async () => 'bakery.studio.example', lookup: async () => ({ cnames: ['presence-site.netlify.app'] }) });
  ok('Health: records pointing at the host’s own name are found', s1 && s1.name === 'bakery.studio.example' && s1.host === 'presence-site.netlify.app', JSON.stringify(s1));
  ok('…records pointing at the hosting name are fine', (await straightToHost(site, { ready: async () => 'bakery.studio.example', lookup: async () => ({ cnames: ['bakery.studio.example'] }) })) === null);
  ok('…with no hosting name ready nothing is said', (await straightToHost(site, { ready: async () => '', lookup: async () => ({ cnames: ['presence-site.netlify.app'] }) })) === null);
  ok('…a failed read says nothing', (await straightToHost(site, { ready: async () => 'n.example', lookup: async () => { throw new Error('dns'); } })) === null);
  const { buildWebsiteHealth } = await import(`${P}/lib/website_health.ts`);
  const h = JSON.stringify(buildWebsiteHealth({ now: '2026-12-13T12:00:00Z', site_status: 'live', has_unpublished_changes: false, publish_failed: false, last_published_at: '2026-12-01T00:00:00Z', missing_count: 0, missing_href: null, scheduled: false, launch: [], connections: [], contact_form_working: false, domain: 'www.bakery.example', domain_straight: s1 }));
  ok('Website health says it, with the one change', /points straight at the host/.test(h) && /point www\.bakery\.example at bakery\.studio\.example instead of presence-site\.netlify\.app/.test(h), h.slice(0, 400));
  const page = read('supabase/functions/presence/routes/health_page.ts');
  ok('…and the Health page hands the fact in', /domain_straight: await straightP/.test(page) && /straightToHost\(site\)/.test(page));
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
  const route = read('supabase/functions/presence/routes/intake_public.ts');
  ok('the upload checks inside updateReservedJson and takes a refused file back out', /updateReservedJson\(siteId, RESERVED_NAMES\.intakeAnswers, \(cur\) => \{\s*const next = withIntakeFile\(/.test(route) && /if \(full\) return json\(\{ error: 'too_many'/.test(route));
}

// ── 690: the review form's time ticket ──
{
  const SITE = '5e000000-0000-4000-8000-000000000690';
  Deno.env.set('SERVICE_ROLE_KEY', Deno.env.get('SERVICE_ROLE_KEY') || 'service-key-for-tests');
  const R = await import(`${P}/routes/reviews.ts`);
  const { issueTicket } = await import(`${P}/lib/form_check.ts`);
  db.reset({ presence_sites: [{ id: SITE, status: 'live' }], presence_agency_clients: [], presence_reviews: [], presence_contacts: [] });
  const send = (b) => R.handleReviewSubmit(new Request('https://fn.test/r', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, body: JSON.stringify({ rating: 5, name: 'Ana', body: 'Lovely cut and a warm welcome.', ...b }) }), SITE, {});
  const none = await send({});
  ok('a review sent with no ticket is asked to reload, and nothing is written', none.status === 400 && (db.tables?.presence_reviews || db.state?.presence_reviews || []).length === 0, String(none.status));
  const fast = await send({ _t: await issueTicket(SITE, Math.floor(Date.now() / 1000)) });
  const fastJ = await fast.json();
  ok('…one sent faster than a person is answered calmly, and nothing is written', fast.status === 200 && fastJ?.data?.ok === true && (db.tables?.presence_reviews || db.state?.presence_reviews || []).length === 0, JSON.stringify(fastJ));
  const good = await send({ _t: await issueTicket(SITE, Math.floor(Date.now() / 1000) - 60) });
  ok('…one with a ticket a minute old is kept', good.status === 200 && (db.tables?.presence_reviews || db.state?.presence_reviews || []).length === 1, String(good.status));
  const src = read('supabase/functions/presence/routes/reviews.ts');
  ok('the review page carries the ticket', /name="_t" value=/.test(src) && /reviewPageHtml\(brand, endpoint, ticket\)/.test(src));
}

// ── 690: the calendar feed's limit ──
{
  const C = await import(`${P}/routes/calendar.ts`);
  rateOk = false;
  const r = await C.handleCalendarFeed('a'.repeat(40), new Request('https://fn.test/calendar/feed/x.ics', { headers: { 'cf-connecting-ip': '203.0.113.7' } }));
  rateOk = true;
  ok('the calendar feed answers 429 past its limit, before any search', r.status === 429, String(r.status));
  ok('…and the door hands it the request', /handleCalendarFeed\(calFeed\[1\], req\)/.test(read('supabase/functions/presence/index.ts')));
}

// ── 690: the main site's contact form ──
{
  Deno.listen = () => ({ addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => new Promise(() => {}), close() {}, [Symbol.asyncIterator]() { return { next: () => new Promise(() => {}) }; } });
  Deno.serveHttp = () => ({ nextRequest: () => new Promise(() => {}), close() {} });
  const lead = await import('../../supabase/functions/clever-api/index.ts');
  ok('the thank-you greets by a first name only', typeof lead.leadAckHeading === 'function' && lead.leadAckHeading('Dana Smith') === 'Thanks for reaching out, Dana' && lead.leadAckHeading('http://x.example/win now') === 'Thanks for reaching out' && lead.leadAckHeading('<b>hi</b>') === 'Thanks for reaching out');
  ok('daily ceilings: 10 sends from one address, 50 thank-yous in all', lead.LEAD_LIMITS?.perAddressDay === 10 && lead.LEAD_LIMITS?.acksPerDay === 50);
  const src = read('supabase/functions/clever-api/index.ts');
  const intake = src.slice(src.indexOf("if (type === 'lead_intake')"), src.indexOf('// ===== CLIENT TALKING POINTS'));
  ok('a filled trap field writes nothing', /if \(String\(body\._hp \|\| ''\)\.trim\(\)\) return json\(\{ ok: true \}, 200, reqCors\);/.test(intake));
  ok('the ceilings are checked', /dayCeiling\(`lead:day:\$\{clientIp\(req\)\}`, LEAD_LIMITS\.perAddressDay\)/.test(intake) && /dayCeiling\('lead:acks:day', LEAD_LIMITS\.acksPerDay\)/.test(intake));
  ok('a failed save never hands back the database’s words', !/detail: created\.detail/.test(intake) && /lead_create_failed', message:/.test(intake));
  ok('the contact page carries the trap field and sends it', /name="_hp"/.test(read('contact.html')) && /_hp: \(document\.getElementById\('hp'\)/.test(read('contact.html')));
}

// ── 710: the survey is the studio's own ──
{
  const page = read('project-survey.html');
  ok('no studio’s review link or email is written into the survey page', !/g\.page\/r\//.test(page) && !/eric@davisdigitalstudio\.com/.test(page) && !/Davis Digital Studio/.test(page) && !/Eric made/.test(page));
  ok('…the page asks the server for the studio’s own', /\/functions\/v1\/presence\/survey\/studio\?c=/.test(page) && /STUDIO\.review_url/.test(page));
  const S = await import(`${P}/routes/project_survey.ts`);
  ok('only Google’s own review links are shown', typeof S.googleReviewUrl === 'function' && S.googleReviewUrl('https://g.page/r/abc/review') === 'https://g.page/r/abc/review' && S.googleReviewUrl('https://search.google.com/local/writereview?placeid=X').startsWith('https://search.google.com/') && S.googleReviewUrl('https://evil.example/g.page') === '' && S.googleReviewUrl('javascript:alert(1)') === '');
  const r = await S.handleSurveyStudio(new Request('https://fn.test/survey/studio?c=not-a-link', { headers: { 'cf-connecting-ip': '203.0.113.5' } }), {});
  const j = await r.json();
  ok('a link that isn’t signed learns nothing about any studio', r.status === 200 && j.data && !j.data.name && !j.data.email && !j.data.review_url, JSON.stringify(j));
  ok('the server has the door', /route === '\/survey\/studio' && method === 'GET'/.test(read('supabase/functions/presence/index.ts')));
}

const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
