// ── Round nine, two public doors driven through their real servers (builder items 690 and 710) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/doors_r9_test.mjs
// 690: the main site's contact form (the old server's lead_intake). A filled trap field writes
//      nothing; ten sends a day from one address; a failed save answers 502 without the
//      database's own words; the thank-you greets by a first name only.
// 710: GET /survey/studio on the main server. A signed link answers its client's studio's name,
//      public email and Google review link; a link that finds no studio (the older links already in
//      clients' inboxes) answers the platform's own studio (AGENCY_SITE_ID), never a link written
//      into the page; with that unset, nothing.
// Both servers load for real; std's serve() gets a fake listener each, so no socket opens.
import { HALF_REFUSED, halfEmojiIn } from './fake_pgrst.mjs';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'service-key-for-tests', SUPABASE_ANON_KEY: 'anon-key', APP_URL: 'https://app.example', RESEND_KEY: 're_test', RESEND_API_KEY: 're_test' })) Deno.env.set(k, v);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };

const CLIENT = 'c1000000-0000-4000-8000-000000000710', CLIENT_SITE = 'c2000000-0000-4000-8000-000000000710';
const STUDIO = 'b1000000-0000-4000-8000-000000000710', PLATFORM = 'a1000000-0000-4000-8000-000000000710';

// ── the outside world ──
let dayOk = true, leadsFail = false, connected = false;
const kept = {};   // what the database took, by table
const leads = [], mails = [];
const reply = (b, status = 200) => new Response(b === null ? null : JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const method = (init.method || 'GET').toUpperCase();
  const q = decodeURIComponent(u.search);
  if (u.hostname === 'api.resend.com') { mails.push(JSON.parse(init.body)); return reply({ id: 'em_1' }); }
  if (u.hostname !== 'stub.local') return reply({}, 404);
  const table = u.pathname.replace(/^.*\/rest\/v1\//, '');
  if (method === 'POST' && halfEmojiIn(JSON.parse(init.body || '{}'))) return reply(HALF_REFUSED, 400);   // as the real database does
  if (method === 'POST') (kept[table] ||= []).push(JSON.parse(init.body || '{}'));
  if (table === 'clients' && connected) return reply([{ id: CLIENT }]);
  if (table === 'rpc/rate_hit') { const b = JSON.parse(init.body || '{}'); return reply(String(b.p_bucket || '').startsWith('lead:day:') ? dayOk : true); }
  if (table === 'leads' && method === 'POST') {
    if (leadsFail) return reply({ code: '23502', message: 'null value in column "owner_secret" of relation "leads" violates not-null constraint', details: 'Failing row contains (secret stuff)' }, 400);
    const row = { id: crypto.randomUUID(), ...JSON.parse(init.body) }; leads.push(row); return reply([row], 201);
  }
  if (table === 'presence_sites') return reply(q.includes(`client_id=eq.${CLIENT}`) ? [{ id: CLIENT_SITE }] : []);
  if (table === 'presence_agency_clients') return reply(q.includes(CLIENT_SITE) ? [{ site_id: CLIENT_SITE, agency_site_id: STUDIO, status: 'active' }] : []);
  if (table === 'presence_service_links') return reply(q.includes(CLIENT_SITE) ? [{ agency_site_id: STUDIO, customer_site_id: CLIENT_SITE, status: 'active' }] : []);
  if (table === 'presence_identity') {
    if (q.includes(STUDIO)) return reply([{ site_id: STUDIO, business_name: 'Brightline Studio', email: 'hello@brightline.example' }]);
    if (q.includes(PLATFORM)) return reply([{ site_id: PLATFORM, business_name: 'Harbor Platform Studio', email: 'hi@platform.example' }]);
    return reply([]);
  }
  if (table === 'presence_connected_data') {
    if (q.includes(STUDIO)) return reply([{ data: { listing_review_uri: 'https://g.page/r/brightline/review' } }]);
    if (q.includes(PLATFORM)) return reply([{ data: { listing_review_uri: 'https://g.page/r/platform/review' } }]);
    return reply([]);
  }
  return reply(method === 'GET' ? [] : null, method === 'GET' ? 200 : 201);
};

// ── two servers, each with its own fake listener ──
const servers = [];
Deno.listen = () => {
  const s = { queue: [], wake: null };
  servers.push(s);
  let first = true;
  return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ server: s, localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} };
};
Deno.serveHttp = (conn) => ({ nextRequest: () => new Promise((res) => { const s = conn.server; if (s.queue.length) res(s.queue.shift()); else s.wake = res; }), close() {} });
const send = (i, request) => new Promise((resolve) => {
  const s = servers[i];
  const ev = { request, respondWith: async (r) => { resolve(await r); } };
  if (s.wake) { const w = s.wake; s.wake = null; w(ev); } else s.queue.push(ev);
});
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
await quiet(() => import('../../supabase/functions/clever-api/index.ts'));
await quiet(() => import('../../supabase/functions/presence/index.ts'));
await new Promise((r) => setTimeout(r, 0));
const OLD = 0, MAIN = 1;
ok('both servers are listening on their fake doors', servers.length === 2);

// ── 690: the main site's contact form ──
let ip = 10;
const lead = async (b) => {
  const res = await quiet(() => send(OLD, new Request('http://stub.local/functions/v1/clever-api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': `198.51.100.${++ip}`, origin: 'https://davisdigitalstudio.com' }, body: JSON.stringify({ type: 'lead_intake', source: 'website_form', name: 'Dana Smith', email: 'dana@customer.example', subject: 'New Website Enquiry', message: 'We need a new site for the bakery.', ...b }) })));
  return { status: res.status, body: await res.json().catch(() => null) };
};
{
  const trap = await lead({ _hp: 'http://spam.example' });
  ok('a filled trap field answers ok and writes nothing, sends nothing', trap.status === 200 && trap.body?.ok === true && leads.length === 0 && mails.length === 0, JSON.stringify(trap));
  const good = await lead({});
  ok('a real enquiry is kept', good.status === 200 && good.body?.ok === true && leads.length === 1, JSON.stringify(good));
  const ack = mails.find((m) => [].concat(m.to)[0] === 'dana@customer.example');
  ok('the thank-you greets by first name only', !!ack && /Thanks for reaching out, Dana/.test(ack.html) && !/Dana Smith/.test(ack.html), ack ? ack.html.slice(0, 200) : 'no thank-you');
  mails.length = 0;
  await lead({ name: 'http://win.example/now please call' });
  const odd = mails.find((m) => [].concat(m.to)[0] === 'dana@customer.example');
  ok('a "name" that isn’t one is never put in the greeting', !!odd && /Thanks for reaching out/.test(odd.html) && !/Thanks for reaching out,/.test(odd.html) && !/win\.example/.test(odd.html), odd ? odd.html.slice(0, 300) : 'no thank-you');
  mails.length = 0;
  const map = 'https://www.google.com/maps/place/Made+Up+Bakery/@34.1808392,-118.3089661,17z/data=!3m1!4b1!4m6!3m5';
  await lead({ message: `Here is where we are: ${map}` });
  const told = mails.find((m) => [].concat(m.to)[0] !== 'dana@customer.example');
  ok('a map link in the message may break, so the alert is no wider than a phone (builder item 972)', !!told && /<html lang="en">/.test(told.html) && new RegExp(`<div style="[^"]*overflow-wrap:anywhere;word-break:break-word;[^"]*">[\\s\\S]*${map.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(told.html), told ? told.html.slice(0, 700) : 'no alert');
  leads.pop();   // the counts below are of the enquiries above
  // The list shows a message's first 160 letters, and a message is kept up to 4,000. This one has an emoji at both places. The
  // database refuses half an emoji, and the form said "That didn't send just now", however often it was sent.
  const SMILE = '\u{1F600}', long = `${'a'.repeat(159)}${SMILE}${'b'.repeat(3838)}${SMILE} and on`;
  connected = true; delete kept.presence_form_submissions;
  const cut = await lead({ subject: '', message: long });
  connected = false;
  const got = kept.leads[kept.leads.length - 1], thread = (kept.lead_messages || []).pop(), inbox = kept.presence_form_submissions || [];
  ok('a message cut in the middle of an emoji is kept, in the list, in its thread and in the Inbox, without the half', cut.status === 200 && got.last_message === 'a'.repeat(159) && got.message === long.slice(0, 3999) && thread?.body === got.message && inbox.length === 1 && inbox[0].message === got.message, JSON.stringify([cut, got?.last_message?.length, got?.message?.length, inbox.length]));
  leads.pop();
  dayOk = false;
  const many = await lead({});
  dayOk = true;
  ok('past ten sends a day from one address: 429, nothing kept', many.status === 429 && leads.length === 2, JSON.stringify(many));
  leadsFail = true;
  const failed = await lead({});
  leadsFail = false;
  ok('a failed save answers 502 (the page falls back to Formspree)', failed.status === 502, JSON.stringify(failed));
  ok('…with none of the database’s words', !/owner_secret|violates|Failing row|23502/.test(JSON.stringify(failed.body)), JSON.stringify(failed.body));
}

// ── 710: the survey's studio ──
{
  const { surveyLinkToken } = await import('../../supabase/functions/presence/lib/survey_link.ts');
  const signed = await surveyLinkToken(CLIENT);
  const studioOf = async (c) => {
    const res = await quiet(() => send(MAIN, new Request(`http://stub.local/functions/v1/presence/survey/studio?c=${encodeURIComponent(c)}`, { headers: { 'cf-connecting-ip': '203.0.113.71', origin: 'https://app.example' } })));
    return { status: res.status, data: (await res.json().catch(() => null))?.data };
  };
  ok('a signed link is a real link', /^[0-9a-f-]{36}\.[0-9a-f]{32}$/.test(signed));
  const s = await studioOf(signed);
  ok('a signed link answers its client’s studio: name, public email, Google review link', s.status === 200 && s.data?.name === 'Brightline Studio' && s.data?.email === 'hello@brightline.example' && s.data?.review_url === 'https://g.page/r/brightline/review', JSON.stringify(s));
  Deno.env.delete('AGENCY_SITE_ID');
  const none = await studioOf(CLIENT);   // an older link: the bare client id
  ok('an older link, with no platform studio set: nothing', none.status === 200 && !none.data?.name && !none.data?.email && !none.data?.review_url, JSON.stringify(none));
  Deno.env.set('AGENCY_SITE_ID', PLATFORM);
  const old = await studioOf(CLIENT);
  ok('an older link answers the platform’s own studio and its own review link', old.status === 200 && old.data?.name === 'Harbor Platform Studio' && old.data?.review_url === 'https://g.page/r/platform/review', JSON.stringify(old));
  const junk = await studioOf('not-a-link');
  ok('…as does any link that finds no studio', junk.data?.review_url === 'https://g.page/r/platform/review', JSON.stringify(junk));
  const mine = await studioOf(signed);
  ok('a signed link still answers its own studio, never the platform', mine.data?.name === 'Brightline Studio', JSON.stringify(mine));

  // A crash is noted with its first 800 letters, for Health to count. This one's end in the middle of an emoji.
  const env = Deno.env.get;
  Deno.env.get = (k) => { if (k === 'AGENCY_SITE_ID') throw new Error(`${'x'.repeat(792)}\u{1F600} and so on`); return env.call(Deno.env, k); };
  const crashed = await studioOf(CLIENT);
  Deno.env.get = env;
  const noted = kept.ops_errors || [];
  ok('a crash whose words are cut in the middle of an emoji is still noted', crashed.status === 500 && noted.length === 1 && noted[0].kind === 'presence:GET /survey/studio' && noted[0].detail.length === 799, JSON.stringify([crashed, noted]).slice(0, 200));
}

const passed = results.filter((r) => r.p).length;
console.log(`${passed}/${results.length} passed`);
Deno.exit(passed === results.length ? 0 : 1);
