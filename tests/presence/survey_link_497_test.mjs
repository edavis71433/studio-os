// ── Builder item 497: the project survey's link is signed, and its studio hears it ──
//   deno run --allow-read --allow-env --allow-net tests/presence/survey_link_497_test.mjs
// POST /survey (routes/project_survey.ts) used to file an answer under whatever client id the
// page sent, and always told one fixed address. Now:
//   1  the link: <client id>.<signature> on the app's own address, in the ?c= the page already sends
//   2  reading a link: signed, an older bare id, or nothing (a wrong signature, another kind's key,
//      a changed id, a missing key)
//   3  a signed link: filed under its client, the record's name, the studio that looks after the
//      client told (its Studio profile email first, else its owner's), never the platform
//   4  an older bare-id link and a forged one: kept, never filed, no client read, the platform told
//      with a line that says so; a client with no studio: kept and filed, nobody else told
//   6  the limits (builder item 735, review F343): strangers share a day's worth, and a signed link has its own
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const CLIENT = uuid('c'), SITE = uuid('a'), AGENCY = uuid('d'), STUDIO_SITE = uuid('b'), LONELY = uuid('f'), LONELY_SITE = uuid('e');
const db = installFakePostgrest({});
Deno.env.set('RESEND_KEY', 're_test_stub');
Deno.env.set('OPS_ALERT_EMAIL', 'ops@platform.example');
Deno.env.set('SITE_URL', 'https://app.example');
for (const k of ['LINK_SECRET', 'APPROVAL_SECRET', 'AGENCY_SITE_ID']) Deno.env.delete(k);

const seed = () => db.reset({
  clients: [{ id: CLIENT, name: 'Harbor Bakery' }, { id: LONELY, name: 'Lone Florist' }],
  presence_sites: [{ id: SITE, client_id: CLIENT, created_at: '2026-01-01T00:00:00Z' }, { id: STUDIO_SITE, client_id: uuid('9'), created_at: '2026-01-01T00:00:00Z' }, { id: LONELY_SITE, client_id: LONELY, created_at: '2026-01-01T00:00:00Z' }],
  presence_agency_clients: [{ site_id: SITE, agency_id: AGENCY, status: 'active' }],
  presence_agency_members: [{ id: uuid('7'), agency_id: AGENCY, role: 'owner', status: 'active', email: 'owner@studio.example', user_id: null, created_at: '2026-01-01T00:00:00Z' }],
  presence_identity: [{ site_id: SITE, business_name: 'Harbor Bakery', email: 'bakery@client.example' }],
});
seed();

const fake = globalThis.fetch;
const mail = [];
let hits = null;   // section 6 counts, as the limiter's table does; the others are always allowed
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: `e${mail.length}` }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.includes('/rest/v1/rpc/rate_hit') && hits) {
    const b = JSON.parse(String(init.body)), key = `${b.p_bucket}|${b.p_window}`;
    hits.set(key, (hits.get(key) || 0) + 1);
    return new Response(String(hits.get(key) <= b.p_max), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return fake(url, init);
};

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const L = await import('../../supabase/functions/presence/lib/survey_link.ts');
const K = await import('../../supabase/functions/_shared/link_keys.ts');
const R = await import('../../supabase/functions/presence/routes/project_survey.ts');

// ═══ 1. the link ═══
{
  const t = await L.surveyLinkToken(CLIENT);
  ok('a link is the client id and a signature', /^[0-9a-f-]{36}\.[0-9a-f]{32}$/.test(t) && t.startsWith(CLIENT + '.'), t);
  ok('it is signed with a key of its own, not the database key or another kind\'s', K.linkKey('survey') !== '' && K.linkKey('survey') !== 'svc-key' && K.linkKey('survey') !== K.linkKey('booking'));
  const url = await L.surveyLinkUrl(CLIENT);
  ok('the whole link opens the survey on the app\'s own address, in the ?c= the page reads', url === `https://app.example/project-survey.html?c=${t}`, url);
  ok('a capital id makes the same link', (await L.surveyLinkToken(CLIENT.toUpperCase())) === t);
  ok('no link for something that isn\'t an id', (await L.surveyLinkToken('not-an-id')) === '' && (await L.surveyLinkUrl('')) === '');
  ok('no link when the server holds no key at all', (await L.surveyLinkToken(CLIENT, '')) === '');
}

// ═══ 2. reading a link ═══
{
  const t = await L.surveyLinkToken(CLIENT);
  const r = await L.readSurveyLink(t);
  ok('a signed link reads as signed, for its client', r.kind === 'signed' && r.clientId === CLIENT, JSON.stringify(r));
  ok('in capitals too (a mail program may change the case)', (await L.readSurveyLink(t.toUpperCase())).kind === 'signed');
  ok('a bare id is an older link, named "old" and carrying no id at all', JSON.stringify(await L.readSurveyLink(CLIENT)) === '{"kind":"old"}');
  const other = t.replace(CLIENT, LONELY);
  ok('another client\'s id with this signature reads as nothing', (await L.readSurveyLink(other)).kind === 'none');
  const flipped = t.slice(0, -1) + (t.endsWith('0') ? '1' : '0');
  ok('a changed signature reads as nothing', (await L.readSurveyLink(flipped)).kind === 'none');
  const bookingSigned = `${CLIENT}.${(await (await import('../../supabase/functions/_shared/hmac.ts')).hmacHex(K.linkKey('booking'), `project-survey|${CLIENT}`)).slice(0, 32)}`;
  ok('a link signed with another kind\'s key reads as nothing', (await L.readSurveyLink(bookingSigned)).kind === 'none');
  ok('empty, junk and over-long values read as nothing', (await L.readSurveyLink('')).kind === 'none' && (await L.readSurveyLink(null)).kind === 'none' && (await L.readSurveyLink('n=Jane')).kind === 'none' && (await L.readSurveyLink(t + 'aa')).kind === 'none');
}

// ═══ 3. a signed link ═══
const post = (over = {}, ip = '203.0.113.7') => R.handleSurveyResponse(new Request('http://stub.local/functions/v1/presence/survey', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
  body: JSON.stringify({ type: 'survey_response', clientName: '', clientEmail: '', subject: 'New project survey: 5★', message: 'Rating: 5/5\n\nWhat worked: everything', meta: { client_id: '' }, ...over }),
}), {}).then(async (res) => ({ status: res.status, json: await res.json() }));
{
  seed(); mail.length = 0;
  const t = await L.surveyLinkToken(CLIENT);
  const r = await post({ clientName: 'Someone Else', meta: { client_id: t } });
  const row = (db.tables.survey_responses || [])[0];
  ok('kept, filed under the link\'s client', r.status === 200 && r.json.saved === true && row?.client_id === CLIENT, JSON.stringify(r.json));
  ok('the name is the record\'s, not what was typed: the link proves who it is for', row?.client_name === 'Harbor Bakery');
  ok('the studio that looks after the client hears it (its owner, with no Studio profile email set)', r.json.emailed === true && mail.length === 1 && mail[0].to === 'owner@studio.example', JSON.stringify(mail.map((m) => m.to)));
  ok('never the platform, and never the business\'s own address', !mail.some((m) => m.to === 'ops@platform.example' || m.to === 'bakery@client.example'));
  ok('no "couldn\'t check" line on a signed link\'s email', !/couldn’t check/.test(String(mail[0]?.html)));

  // the studio's own Studio profile email wins, found through the service link
  seed(); mail.length = 0;
  db.tables.presence_service_links = [{ customer_site_id: SITE, agency_site_id: STUDIO_SITE, status: 'active', created_at: '2026-01-01T00:00:00Z' }];
  db.tables.presence_identity.push({ site_id: STUDIO_SITE, business_name: 'The Studio', email: 'hello@studio.example' });
  const r2 = await post({ meta: { client_id: t } }, '203.0.113.8');
  ok('a studio with a Studio profile email hears it there', r2.json.emailed === true && mail[0]?.to === 'hello@studio.example', JSON.stringify(mail.map((m) => m.to)));

  // a client no studio lists: kept and filed, and nobody else's inbox is used
  seed(); mail.length = 0;
  const r3 = await post({ meta: { client_id: await L.surveyLinkToken(LONELY) } }, '203.0.113.9');
  const row3 = (db.tables.survey_responses || [])[0];
  ok('a client no studio lists: kept and filed, the page hears saved, nobody else is emailed', r3.json.saved === true && r3.json.emailed === false && row3?.client_id === LONELY && mail.length === 0, JSON.stringify(r3.json));
}

// ═══ 4. an older link, and a forged one ═══
{
  seed(); mail.length = 0;
  const r = await post({ clientName: 'Pat', meta: { client_id: CLIENT } });
  const row = (db.tables.survey_responses || [])[0];
  ok('an older bare-id link still works: kept, and the page hears it', r.status === 200 && r.json.saved === true && r.json.emailed === true);
  ok('but it is never filed under the id it names', row?.client_id === null && row?.client_name === 'Pat');
  ok('and nothing is read about that client (no name, no studio)', db.reads('clients?').length === 0 && db.reads('presence_agency_clients').length === 0 && db.reads('presence_sites').length === 0);
  ok('the platform hears it, as before: only its old job ever sent such links', mail.length === 1 && mail[0].to === 'ops@platform.example');
  ok('with a line saying it isn\'t tied to a customer record, and the name is what they typed', /isn’t tied to a customer record/.test(String(mail[0].html)) && /The name is what they typed/.test(String(mail[0].html)));

  seed(); mail.length = 0;
  const t = await L.surveyLinkToken(CLIENT);
  const forged = t.replace(CLIENT, LONELY);
  const f = await post({ meta: { client_id: forged } }, '203.0.113.10');
  const frow = (db.tables.survey_responses || [])[0];
  ok('a forged link files nothing under anyone and tells no studio', f.json.saved === true && frow?.client_id === null && mail.length === 1 && mail[0].to === 'ops@platform.example' && db.reads('presence_agency_clients').length === 0);
}

// ═══ 5. the words ═══
{
  const e = R.surveyEmail({ name: '<b>Pat</b>', email: '', subject: '', message: 'one\n<script>x</script>' }, true);
  ok('every word in the email is escaped, the line about the link included', e.html.includes('&lt;b&gt;Pat&lt;/b&gt;') && e.html.includes('&lt;script&gt;') && !e.html.includes('<script>') && e.html.includes('isn’t tied to a customer record'));
  ok('without the flag there is no such line', !R.surveyEmail({ name: 'Pat', email: '', subject: '', message: 'hi' }).html.includes('tied to a customer'));
}

// ═══ 6. the limits ═══
{
  const mine = await L.surveyLinkToken(CLIENT), other = await L.surveyLinkToken(LONELY);
  let back = pinClock('2026-12-21T19:00:00Z');
  const send = async (link, ip, n = 1) => { const got = []; for (let i = 0; i < n; i++) got.push((await post({ meta: { client_id: link } }, ip)).status); return got; };
  const all = (got, status) => got.every((x) => x === status);
  const later = (iso) => { back(); back = pinClock(iso); };

  // five strangers use up the day between them: ten each, at 11 in the morning in Burbank
  seed(); hits = new Map();
  const strangers = [];
  for (let i = 1; i <= 5; i++) strangers.push(...await send('', `198.51.100.${i}`, 10));
  ok('five strangers may send fifty between them', strangers.length === 50 && all(strangers, 200));
  ok('and the day is full for the sixth, and for an older or a forged link: what protects us stays', all([...await send('', '198.51.100.6'), ...await send(CLIENT, '198.51.100.7'), ...await send(mine.replace(CLIENT, LONELY), '198.51.100.8')], 429));
  ok('a customer with their own link gets through all the same', all(await send(mine, '203.0.113.20'), 200) && db.tables.survey_responses.at(-1).client_id === CLIENT);
  ok('from an address strangers have used up, too', all(await send(mine, '198.51.100.1'), 200));

  // one link has limits of its own, the same two
  seed(); hits = new Map();
  ok('one link: ten an hour, wherever they are sent from', all([...await send(mine, '203.0.113.21', 5), ...await send(mine, '203.0.113.22', 5)], 200) && all(await send(mine, '203.0.113.23'), 429));
  ok('another customer’s link is not held up by it, and nor is a stranger', all([...await send(other, '203.0.113.21'), ...await send('', '203.0.113.21')], 200));
  for (let h = 20; h <= 23; h++) { later(`2026-12-21T${h}:00:00Z`); await send(mine, '203.0.113.21', 10); }
  ok('fifty a day at the most', db.tables.survey_responses.filter((r) => r.client_id === CLIENT).length === 50);
  later('2026-12-21T23:59:00Z'); hits = new Map([...hits].filter(([k]) => k.includes('day')));   // a fresh hour, the same day
  ok('…and no more that day', all(await send(mine, '203.0.113.21'), 429));
  back(); hits = null;
}

const passed = results.filter(Boolean).length;
console.log(`\n════ SURVEY LINK, ITEM 497: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
