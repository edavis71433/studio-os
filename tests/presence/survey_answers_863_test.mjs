// ── Builder item 863: a project survey's answers can be found again ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/survey_answers_863_test.mjs
// "How did it go?" kept its answers in an old table (survey_responses) that names the client and
// nothing else, and nothing read it: only the email to the studio showed them. The real routes run
// against the in-memory PostgREST. Fake names only.
//   1  whose an answer is: the project asked about last before it came, one studio, never another's
//   2  the words: question by question, and an answer in any other shape whole
//   3  the project's page lists them where it lists the portal's own surveys; a failed read says so
//   4  Download my data has survey-answers.csv, and the account's own export has them
//   5  Download what we keep has theirs, Erase this person takes them, and Erase again finds them
//   6  closing an account: a client's own answers go, and a studio's; another studio keeps its own
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T20:00:00Z');

const uuid = (c, n = 1) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO_A = uuid('a'), STUDIO_B = uuid('b'), HARBOR_SITE = uuid('c');
const OWNER_A = uuid('1', 1), OWNER_B = uuid('1', 2), HARBOR = uuid('2', 1), WILLOW = uuid('2', 2);
const P1 = uuid('d', 1), P2 = uuid('d', 2), PW = uuid('d', 3), PB = uuid('d', 4), CONTACT = uuid('e', 1);
const users = { 'jwt-a': { id: uuid('7', 1), email: 'owner@studio-a.example' }, 'jwt-b': { id: uuid('7', 2), email: 'owner@studio-b.example' } };
Deno.env.delete('LINK_SECRET'); Deno.env.delete('APPROVAL_SECRET');
const db = installFakePostgrest({ users, ownSite: { 'jwt-a': STUDIO_A, 'jwt-b': STUDIO_B } });
Deno.env.set('AGENCY_SITE_ID', STUDIO_A);
const inner = globalThis.fetch;
let failRead = '';
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = String(init.method || 'GET').toUpperCase();
  if (failRead && u.pathname === `/rest/v1/${failRead}` && method === 'GET') return new Response(JSON.stringify({ message: 'boom' }), { status: 503 });
  if (u.pathname.startsWith('/storage/v1/')) return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/auth/v1/admin/users/') && method === 'DELETE') return new Response(null, { status: 200 });
  return inner(url, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';
const S = await import(`${P}/lib/survey_answers.ts`);
const T = (t) => db.tables[t] || [];

const TEXT = (stars, best, improve = '', quote = '', yes = 'no') => `Rating: ${stars}/5\n\nWhat worked: ${best}\n\nImprove: ${improve}\n\nQuote: ${quote}\n\nTestimonial consent: ${yes}`;
const link = (n, agency_site_id, project_id, customer_client_id, created_at, status = 'active') => ({ id: uuid('5', n), agency_site_id, project_id, customer_client_id, customer_site_id: null, status, created_at });
const asked = (n, site_id, project_id, created_at, to) => ({ id: uuid('6', n), site_id, project_id, kind: 'review_asked', actor: 'x', actor_kind: 'agency', client_visible: false, detail: { to, destination: 'site' }, created_at });
const answer = (id, client_id, message, created_at, over = {}) => ({ id, client_id, client_name: client_id === WILLOW ? 'Willow Spa' : client_id ? 'Harbor Bakery' : 'Someone', client_email: null, message, created_at, ...over });
const project = (id, site_id, name, client_id) => ({ id, site_id, client_id, deal_id: null, name, status: 'complete', client_visible: true, created_at: '2026-06-01T00:00:00Z', updated_at: '2026-06-01T00:00:00Z', deleted_at: null });
const world = (over = {}) => ({
  clients: [
    { id: OWNER_A, name: 'Studio A', email: 'owner@studio-a.example', contact_email: null, contact_id: null, status: 'active', created_at: '2026-01-01T00:00:00Z' },
    { id: OWNER_B, name: 'Studio B', email: 'owner@studio-b.example', contact_email: null, contact_id: null, status: 'active', created_at: '2026-01-01T00:00:00Z' },
    { id: HARBOR, name: 'Harbor Bakery', email: 'ivy@harbor.example', contact_email: null, contact_id: null, status: 'active', created_at: '2026-02-01T00:00:00Z' },
    { id: WILLOW, name: 'Willow Spa', email: 'ana@willow.example', contact_email: null, contact_id: null, status: 'active', created_at: '2026-02-02T00:00:00Z' },
  ],
  presence_sites: [
    { id: STUDIO_A, client_id: OWNER_A, status: 'live', edition: 'presence', netlify_site_id: null, created_at: '2026-01-01T00:00:00Z' },
    { id: STUDIO_B, client_id: OWNER_B, status: 'live', edition: 'presence', netlify_site_id: null, created_at: '2026-01-01T00:00:00Z' },
    { id: HARBOR_SITE, client_id: HARBOR, status: 'live', edition: 'presence', netlify_site_id: null, created_at: '2026-02-01T00:00:00Z' },
  ],
  presence_projects: [project(P1, STUDIO_A, 'Harbor website', HARBOR), project(P2, STUDIO_A, 'Harbor menus', HARBOR), project(PW, STUDIO_A, 'Willow website', WILLOW), project(PB, STUDIO_B, 'Harbor photos', HARBOR)],
  presence_service_links: [
    link(1, STUDIO_A, P1, HARBOR, '2026-06-01T00:00:00Z', 'ended'), link(2, STUDIO_A, P2, HARBOR, '2026-08-01T00:00:00Z'),
    link(3, STUDIO_A, PW, WILLOW, '2026-06-01T00:00:00Z'), link(4, STUDIO_B, PB, HARBOR, '2026-10-01T00:00:00Z'),
  ],
  presence_project_events: [
    asked(1, STUDIO_A, P1, '2026-07-01T00:00:00Z', 'ivy@harbor.example'), asked(2, STUDIO_A, P2, '2026-09-01T00:00:00Z', 'tom@harbor.example'),
    asked(3, STUDIO_B, PB, '2026-11-01T00:00:00Z', 'ivy@harbor.example'),
  ],
  survey_responses: [
    answer(1, HARBOR, TEXT(5, 'The bread photos', 'Nothing', 'A joy to work with', 'YES'), '2026-07-02T00:00:00Z'),
    answer(2, HARBOR, TEXT(3, 'The menus', 'Quicker replies'), '2026-09-02T00:00:00Z'),
    answer(3, HARBOR, TEXT(4, 'Studio B photos'), '2026-11-02T00:00:00Z'),
    answer(4, WILLOW, TEXT(5, 'All of it'), '2026-07-05T00:00:00Z'),
    answer(5, null, 'An old link, just words', '2026-05-01T00:00:00Z', { client_email: 'Pat@Example.com' }),
  ],
  presence_contacts: [{ id: CONTACT, site_id: STUDIO_A, name: 'Ivy Moss', email: 'ivy@harbor.example', phone: '', merged_into: null, deleted_at: null, created_at: '2026-02-01T00:00:00Z' }],
  presence_erasures: [], presence_person_emails: [], presence_approvals: [], presence_surveys: [], presence_survey_responses: [],
  ...over,
});
const ids = (xs) => (xs || []).map((x) => Number(x.id)).join(',');

// ═══ 1. whose an answer is ═══
{
  db.reset(world());
  const a = await S.surveyAnswersFor(STUDIO_A), b = await S.surveyAnswersFor(STUDIO_B);
  ok('a studio has the answers about its own projects, oldest first, and the platform’s studio the ones with no client', ids(a) === '5,1,4,2', ids(a));
  ok('another studio that worked for the same client has only its own', ids(b) === '3', ids(b));
  const by = new Map(a.map((x) => [x.id, x]));
  ok('two projects for one client: each answer is on the one asked about last before it came, an ended link too', by.get('1').project_id === P1 && by.get('2').project_id === P2);
  ok('with no ask on record, it is on their project', by.get('4').project_id === PW && by.get('4').asked_at === null);
  ok('whose it is: the address the ask went to, else the client’s own, else what they typed', by.get('1').email === 'ivy@harbor.example' && by.get('2').email === 'tom@harbor.example' && by.get('4').email === 'ana@willow.example' && by.get('5').email === 'pat@example.com');
  ok('one client’s alone, for a project’s page', ids(await S.surveyAnswersFor(STUDIO_A, HARBOR)) === '1,2');
  ok('a client this studio never worked for: none', ids(await S.surveyAnswersFor(STUDIO_B, WILLOW)) === '');
  const before = S.belongsTo({ client_id: HARBOR, created_at: '2026-01-01T00:00:00Z' }, T('presence_service_links'), T('presence_project_events'));
  ok('one that came before any project still lands on their first', before.link.project_id === P1 && before.ask === null);
  for (const t of ['presence_service_links', 'survey_responses', 'clients', 'presence_project_events']) {
    failRead = t;
    ok(`a read of ${t} that fails is null, never "no answers"`, (await S.surveyAnswersFor(STUDIO_A)) === null);
  }
  failRead = '';
}

// ═══ 2. the words ═══
{
  const said = S.surveySaid(TEXT(5, 'The photos\nand the pace', '', 'Quote: them', 'YES'));
  ok('question by question; an empty answer is left out, and a second line stays with its own', JSON.stringify(said) === JSON.stringify([{ label: 'Rating', text: '5/5' }, { label: 'What worked', text: 'The photos\nand the pace' }, { label: 'In their own words', text: 'Quote: them' }, { label: 'May you quote them', text: 'Yes' }]), JSON.stringify(said));
  ok('no consent says No, plainly', S.surveySaid(TEXT(2, 'x')).at(-1).text === 'No');
  ok('one of the form’s own words inside an answer stays in it', S.surveySaid('Rating: 4/5\nWhat worked: a\nRating: high').at(-1).text === 'a\nRating: high');
  ok('an answer in any other shape comes back whole', JSON.stringify(S.surveySaid('Just lovely')) === '[{"label":"","text":"Just lovely"}]' && S.surveySaid('').length === 0);
  const c = S.surveyCells(TEXT(4, 'Speed', 'More calls'));
  ok('in a spreadsheet: the stars, and the rest', c.rating === '4/5' && c.words === 'What worked: Speed\nWhat could be better: More calls\nMay you quote them: No', JSON.stringify(c));
}

// ═══ 3. the project's page ═══
const A = { kind: 'client', userId: users['jwt-a'].id, email: 'owner@studio-a.example' };
const site = (id) => T('presence_sites').find((s) => s.id === id);
{
  db.reset(world());
  const D = await import(`${P}/routes/project_asks.ts`);
  const asks = async (id, jwt = 'jwt-a', on = STUDIO_A) => { const r = await D.handleProjectAsks(new Request(`https://fn.test/projects/${id}/asks?today=2026-12-21`), jwt, site(on), A, id, {}); return { status: r.status, body: await r.json() }; };
  const one = await asks(P1);
  const it = one.body.data?.[0];
  ok('the answer is on its project’s list, as a survey that came back', one.status === 200 && one.body.data.length === 1 && it.kind === 'survey' && it.state === 'answered' && it.title === 'How did it go?' && it.asked_at === '2026-07-01T00:00:00Z' && it.answered_at === '2026-07-02T00:00:00Z', JSON.stringify(one.body));
  ok('…with every word, question by question', it.said.length === 5 && it.said[3].text === 'A joy to work with', JSON.stringify(it?.said));
  const two = await asks(P2);
  ok('…and the other project has its own', two.body.data.length === 1 && two.body.data[0].said[0].text === '3/5');
  ok('another studio can’t open it', (await asks(P1, 'jwt-b', STUDIO_B)).status === 404);
  failRead = 'survey_responses';
  const bad = await asks(P1);
  failRead = '';
  ok('a read that fails says so, never an empty list', bad.status === 502, JSON.stringify(bad));
}

// ═══ 4. the downloads ═══
const unzip = (bytes) => {   // stored entries only, as zipStore writes them
  const v = new DataView(bytes.buffer, bytes.byteOffset), out = {}, dec = new TextDecoder();
  for (let i = 0; i + 30 < bytes.length && v.getUint32(i, true) === 0x04034b50;) { const size = v.getUint32(i + 18, true), n = v.getUint16(i + 26, true), x = v.getUint16(i + 28, true); out[dec.decode(bytes.subarray(i + 30, i + 30 + n))] = dec.decode(bytes.subarray(i + 30 + n + x, i + 30 + n + x + size)); i += 30 + n + x + size; }
  return out;
};
{
  db.reset(world());
  const X = await import(`${P}/routes/sales_export.ts`);
  const get = async () => unzip(new Uint8Array(await (await X.handleSalesExport(site(STUDIO_A), A, {})).arrayBuffer()));
  const z = await get();
  const csv = z['survey-answers.csv'] || '';
  ok('Download my data has every answer with its project, who, the stars and the words', /Harbor website/.test(csv) && /Harbor menus/.test(csv) && /Willow website/.test(csv) && /5\/5/.test(csv) && /A joy to work with/.test(csv) && /An old link, just words/.test(csv), csv.slice(0, 400));
  ok('…never another studio’s', !/Studio B photos/.test(csv));
  ok('…and READ-ME.txt says what the file is', /survey-answers\.csv holds/.test(z['READ-ME.txt']));
  failRead = 'survey_responses';
  const y = await get();
  failRead = '';
  ok('a read that fails is named in READ-ME.txt, not an empty file', !('survey-answers.csv' in y) && /couldn't be read just now[^\n]*survey-answers\.csv/.test(y['READ-ME.txt']));
  // the account's own export, through its real door
  const V = await import(`${P}/routes/services.ts`);
  const mine = async (id, who) => { const r = await V.handleExport({ ...site(id), template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null }, who, {}); return (await r.json()).data.project_survey_answers; };
  const IVY = { kind: 'client', userId: uuid('7', 3), email: 'ivy@harbor.example' };
  const harbor = await mine(HARBOR_SITE, IVY);
  ok('the account’s own export carries every answer it wrote', harbor.length === 3 && harbor.every((x) => x.from === 'you') && /bread photos/.test(harbor[0].message), JSON.stringify(harbor));
  ok('…but not for a studio working inside it, which would read what another studio was told', (await mine(HARBOR_SITE, { ...A, scope: { site_id: HARBOR_SITE, name: 'Harbor Bakery' } })).length === 0);
  const studio = await mine(STUDIO_A, A);
  ok('…and a studio’s own carries what its clients wrote to it', studio.length === 4 && studio.some((x) => x.from === 'Harbor Bakery' && x.project_id === P1) && !studio.some((x) => /Studio B photos/.test(x.message)));
  failRead = 'survey_responses';
  ok('…a read that fails is null there, never none', (await mine(HARBOR_SITE, IVY)) === null);
  failRead = '';
}

// ═══ 5. one person ═══
{
  db.reset(world());
  const E = await import(`${P}/routes/erase_person.ts`);
  const post = (b) => new Request('https://fn.test/people/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const S1 = site(STUDIO_A);
  const copy = await E.handlePeopleCopy(post({ contact: CONTACT }), 'POST', S1, A, {});
  const z = unzip(new Uint8Array(await copy.arrayBuffer()));
  ok('Download what we keep has their answer, and only theirs', copy.status === 200 && /Harbor website,5\/5/.test(z['survey-answers.csv']) && !/The menus|Studio B photos|All of it/.test(z['survey-answers.csv'] + z['everything.json']), z['survey-answers.csv']);
  ok('…counted in READ-ME.txt, whole in everything.json', /1 answer to your project survey/.test(z['READ-ME.txt']) && JSON.parse(z['everything.json']).project_survey_answers.length === 1);
  const look = await (await E.handlePeopleFind(post({ contact: CONTACT }), S1, A, {})).json();
  ok('Erase this person says it goes', look.data.goes.includes('1 answer to your project survey'), JSON.stringify(look.data?.goes));
  const kept = structuredClone(T('survey_responses').find((r) => r.id === 1));
  const done = await (await E.handlePeopleErase(post({ contact: CONTACT, confirm: 'ivy@harbor.example' }), 'POST', S1, A, {})).json();
  ok('…and it does: a colleague’s, another client’s and another studio’s stay', done.data?.erased === true && ids(T('survey_responses')) === '2,3,4,5', JSON.stringify(done));
  ok('the list of erases counts it', done.data.counts.survey_answers === 1 && /1 project survey answer/.test((await import(`${P}/lib/person_copy.ts`)).erasureWords(done.data.counts)));
  // a restore brings the answer back, and nothing else of theirs
  T('survey_responses').push(kept);
  T('survey_responses').push(answer(9, HARBOR, TEXT(1, 'Written after the erase'), '2026-12-22T00:00:00Z'));
  const line = T('presence_erasures')[0];
  line.erased_at = '2026-12-21T20:00:00Z';   // the database's own default, which the stand-in doesn't fill
  const again = await (await E.handleEraseAgain(new Request('https://fn.test/x'), 'GET', S1, A, line.id, {})).json();
  ok('Erase again finds someone by their answer alone, and only what came before', again.data?.people?.length === 1 && /1 project survey answer/i.test(again.data.people[0].what), JSON.stringify(again));
  const alone = await (await E.handlePeopleErase(post({ email: 'ana@willow.example', confirm: 'ana@willow.example' }), 'POST', S1, A, {})).json();
  ok('someone with no record, who only ever answered the survey, can be erased by their address', alone.data?.erased === true && !T('survey_responses').some((r) => r.id === 4), JSON.stringify(alone));
  failRead = 'survey_responses';
  const bad = await E.handlePeopleErase(post({ email: 'tom@harbor.example', confirm: 'tom@harbor.example' }), 'POST', S1, A, {});
  failRead = '';
  ok('a read that fails erases nothing', bad.status === 502 && T('survey_responses').some((r) => r.id === 2));
}

// ═══ 6. closing an account ═══
{
  const { runDeletionSweep } = await import(`${P}/commerce/deletion.ts`);
  const { eraseDeps } = await import(`${P}/commerce/erase.ts`);
  eraseDeps.list = async () => []; eraseDeps.remove = async () => true;
  const past = '2026-12-20T00:00:00Z';
  const closing = (client_id, site_id) => world({ presence_account_deletions: [{ id: uuid('8', 1), client_id, site_id, status: 'pending', scheduled_for: past, attempts: 0, updated_at: past }], presence_entitlements: [], contacts: [], presence_signups: [], presence_push_subscriptions: [], audit_leads: [], presence_stripe_accounts: [] });
  db.reset(closing(HARBOR, HARBOR_SITE));
  await runDeletionSweep(5);
  ok('a client closes: what it answered goes, to every studio', T('presence_account_deletions')[0].status === 'completed' && ids(T('survey_responses')) === '4,5', JSON.stringify([T('presence_account_deletions')[0], ids(T('survey_responses'))]));
  db.reset(closing(OWNER_A, STUDIO_A));
  await runDeletionSweep(5);
  ok('a studio closes: its clients’ answers go, and another studio keeps its own', T('presence_account_deletions')[0].status === 'completed' && ids(T('survey_responses')) === '3', JSON.stringify([T('presence_account_deletions')[0], ids(T('survey_responses'))]));
  db.reset(closing(HARBOR, HARBOR_SITE));
  db.failMethod.set('survey_responses', 'DELETE');
  await runDeletionSweep(5);
  db.failMethod.delete('survey_responses');
  ok('one that doesn’t save leaves the closing open', T('presence_account_deletions')[0].status === 'pending' && T('clients').find((c) => c.id === HARBOR).name === 'Harbor Bakery');
  await runDeletionSweep(5);
  ok('…and the next run finishes it', T('presence_account_deletions')[0].status === 'completed' && ids(T('survey_responses')) === '4,5');
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
