// ── Builder item 929: four small ones a reader found on December 22 2026 ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/owner_words_929_test.mjs
//   1  two to-dos, or two milestones, that share a place on a project come out in the order they
//      were added, on the studio's page, on the client's page and in a saved template (the reads
//      never asked when a row was made, so the tie went to its random id)
//   2  a prospect found by a search ("diners in Burbank, CA") with no address on file has its town
//      on the pitch page
//   3  the words for a missing mailing address name the box itself: a plain owner has no
//      "Studio profile", and Settings' own search finds the box by those words
//   4  the yearly plan's note counts the updates of the past year, not every update ever published
// The pretend database gives back only the columns a read asked for, as the real one does. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-20T18:00:00Z');

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const rid = (k, n) => `${k.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STUDIO = uuid('a'), OWN = uuid('1'), CLIENT_SITE = uuid('b'), CLIENT = uuid('2'), U = uuid('7'), PROJ = uuid('5');
const db = installFakePostgrest({ users: { jwt: { id: U, email: 'owner@studio.example' } }, ownSite: { jwt: STUDIO }, unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.delete('RESEND_KEY');
// nothing but the pretend database answers
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => (new URL(String(url)).hostname === 'db.test' ? pg(url, init) : new Response('{}', { status: 404 }));
const seed = (tables) => { db.reset(tables); db.honourSelect = true; };

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note ? '— ' + String(note).slice(0, 400) : ''); } };
const read = (p) => Deno.readTextFileSync(new URL('../../' + p, import.meta.url));
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const cors = {};

const P = await import('../../supabase/functions/presence/routes/projects.ts');
const CD = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const PP = await import('../../supabase/functions/presence/routes/pitch_pack.ts');
const { NO_MAILING_WORDS } = await import('../../supabase/functions/presence/lib/mailing_address.ts');
const { runRenewalReminders } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');

// ═══ 1 · a shared place goes to the one added first ═══
{
  // ids run against the times on purpose, and the rows lie in the table as an update leaves them
  const task = (n, title, made, place, over = {}) => ({ id: rid('c', n), site_id: STUDIO, project_id: PROJ, title, detail: '', status: 'todo', priority: 'normal', client_visible: true, client_action_required: false, assigned_to: null, milestone_id: null, due_date: null, sort_order: place, completed_at: null, source: 'manual', asked_at: null, last_reminded_at: null, deleted_at: null, created_at: made, ...over });
  const phase = (n, title, made, place) => ({ id: rid('d', n), site_id: STUDIO, project_id: PROJ, title, status: 'open', due_date: null, sort_order: place, client_visible: true, completed_at: null, deleted_at: null, created_at: made });
  const world = () => seed({
    presence_projects: [{ id: PROJ, site_id: STUDIO, client_id: null, name: 'New website', status: 'active', client_visible: true, start_date: null, target_date: null, deleted_at: null }],
    presence_service_links: [{ project_id: PROJ, agency_site_id: STUDIO, customer_client_id: CLIENT, status: 'active' }],
    presence_sites: [{ id: STUDIO, client_id: OWN, status: 'live' }, { id: CLIENT_SITE, client_id: CLIENT, status: 'live' }],
    presence_tasks: [
      task(1, 'Third added', '2026-12-03T10:00:00Z', 2), task(2, 'Second added', '2026-12-02T10:00:00Z', 2), task(3, 'First added', '2026-12-01T10:00:00Z', 2),
      task(9, 'At the top', '2026-12-05T10:00:00Z', 1),
    ],
    presence_milestones: [phase(1, 'Phase added later', '2026-12-02T10:00:00Z', 1), phase(2, 'Phase added first', '2026-12-01T10:00:00Z', 1)],
  });
  const WANT = 'At the top, First added, Second added, Third added', PHASES = 'Phase added first, Phase added later';
  const titles = (list) => (list || []).map((x) => x.title).join(', ');
  const studio = { kind: 'operator', userId: U, email: 'owner@studio.example' }, site = { id: STUDIO, client_id: OWN };

  world();
  const mine = await res(await P.handleProject(new Request(`https://fn.test/projects/${PROJ}`), 'jwt', site, studio, PROJ, cors));
  ok('the studio opens the project', mine.status === 200, JSON.stringify(mine.body));
  ok('its to-dos that share a place are in the order they were added', titles(mine.body?.data?.tasks) === WANT, titles(mine.body?.data?.tasks));
  ok('…and so are its milestones', titles(mine.body?.data?.milestones) === PHASES, titles(mine.body?.data?.milestones));
  const steps = titles(mine.body?.data?.steps).split(', ').filter((t) => /added|top/.test(t));
  ok('…and the one progress list says the same', steps.filter((t) => WANT.includes(t)).join(', ') === WANT, steps.join(', '));

  world();
  const theirs = await res(await CD.handleClientProject(new Request(`https://fn.test/client/projects/${PROJ}`), { id: CLIENT_SITE, client_id: CLIENT }, { kind: 'client', userId: uuid('8'), email: 'pat@customer.example' }, PROJ, cors));
  ok('the client opens the project', theirs.status === 200, JSON.stringify(theirs.body));
  ok('the client sees the to-dos in the order they were added', titles(theirs.body?.data?.tasks) === WANT, titles(theirs.body?.data?.tasks));
  ok('…and the milestones', titles(theirs.body?.data?.milestones) === PHASES, titles(theirs.body?.data?.milestones));

  world();
  const saved = await res(await P.handleProjectTemplates(new Request('https://fn.test/projects/templates', { method: 'POST', body: JSON.stringify({ name: 'My usual', from_project_id: PROJ }) }), 'jwt', site, studio, null, cors));
  ok('the project is saved as a template', saved.status === 201, JSON.stringify(saved.body));
  const kept = JSON.parse(String((db.tables.presence_sales_templates || [])[0]?.body || '[]'))[0];
  const phases = titles((kept?.milestones || []).filter((m) => /added/.test(m.title)));
  ok('…with its milestones in the order they were added', phases === PHASES, phases);
  const loose = titles((kept?.milestones || []).flatMap((m) => m.tasks || []));
  ok('…and its steps', loose === WANT, loose);
}

// ═══ 2 · the town of a prospect with no address ═══
{
  const TOKEN = 'a1'.repeat(16), PROSPECT = uuid('4');
  const world = (over) => seed({
    presence_sites: [{ id: STUDIO, client_id: OWN, status: 'live' }],
    presence_pitch_packs: [{ id: uuid('6'), site_id: STUDIO, prospect_id: PROSPECT, token: TOKEN, status: 'ready', pieces: { you: { name: 'Old Diner' }, rivals: [] }, built_at: '2026-12-19T10:00:00Z' }],
    presence_prospects: [{ id: PROSPECT, site_id: STUDIO, business_name: 'Old Diner', address: null, website: null, industry: 'Diner', site_health: 'no_website', search_query: 'diners in Burbank, CA', deleted_at: null, ...over }],
  });
  const town = async (over) => { world(over); const r = await res(await PP.handlePackPublic(TOKEN, cors)); return r.status === 200 ? r.body.data.town : `answer ${r.status}`; };
  const none = await town({});
  ok('with no address, the pitch page has the town of the search that found them', none === 'Burbank', JSON.stringify(none));
  const has = await town({ address: '2 Main St, Glendale, CA 91203, USA' });
  ok('an address still comes first', has === 'Glendale', JSON.stringify(has));
  const neither = await town({ search_query: 'diners near me' });
  ok('a search that names no town says none', neither === '', JSON.stringify(neither));
  world({});
  const whole = JSON.stringify((await res(await PP.handlePackPublic(TOKEN, cors))).body);
  ok('the search itself never reaches the page', !/diners in Burbank/.test(whole), whole);
}

// ═══ 3 · where the mailing address goes ═══
{
  const html = read('settings.html');
  const label = (/<label for="f-mail">([^<]+)<\/label>/.exec(html) || [])[1] || '';
  ok('Settings has the box', label === 'Mailing address for emails', label);
  ok('the words name that box, by its own label', NO_MAILING_WORDS.includes(`“${label}”`) && /in Settings/.test(NO_MAILING_WORDS), NO_MAILING_WORDS);
  ok('…and never a part of Settings that a plain owner doesn’t have', !/Studio profile/i.test(NO_MAILING_WORDS), NO_MAILING_WORDS);
  ok('…and still say why it is asked for', /The law asks every update to carry one at its foot: a street address or a P\.O\. box\./.test(NO_MAILING_WORDS));
  // Settings' own search (cardMatches): every word typed must be somewhere in the card's words
  const card = (/\{ key: 'studio', href: '#studio',[^\n]*/.exec(html) || [])[0] || '';
  const hay = card.toLowerCase();
  ok('typing “mailing address” in Settings’ search finds the card that holds it', 'mailing address'.split(' ').every((w) => hay.includes(w)), card.slice(0, 300));
}

// ═══ 4 · the yearly plan's note counts the past year ═══
{
  const publish = (n, at) => ({ id: rid('e', n), site_id: STUDIO, status: 'live', created_at: at, completed_at: at });
  const world = (publishes) => seed({
    presence_sites: [{ id: STUDIO, client_id: OWN, status: 'live', created_at: '2024-01-10T10:00:00Z', name: 'Bella’s Salon' }],
    // a plan that will renew by itself, 25 days from now
    presence_entitlements: [{ client_id: OWN, product: 'presence', plan: 'growth', status: 'active', term: 'annual', cancel_at_period_end: false, canceled_at: null, grace_until: null, trial_ends_at: null, deletion_requested_at: null, current_period_end: '2027-01-14T18:00:00Z' }],
    presence_publishes: publishes,
    presence_plan_notices: [],
  });
  // the read's own columns are item 905's cure, on its way in; here only the count is held
  const told = async (publishes) => { world(publishes); db.honourSelect = false; await runRenewalReminders(); return String((db.tables.presence_plan_notices || []).find((n) => n.kind === 'renewal_reminder')?.body || ''); };
  const old = Array.from({ length: 40 }, (_, i) => publish(100 + i, `2025-0${1 + (i % 9)}-05T10:00:00Z`));
  const three = [publish(1, '2026-02-01T10:00:00Z'), publish(2, '2026-07-01T10:00:00Z'), publish(3, '2026-12-01T10:00:00Z')];
  const a = await told([...old, ...three]);
  ok('three updates this past year, forty before it: the note says three', /published 3 updates and stayed correct/.test(a), a);
  const b = await told(old);
  ok('none this past year: no number at all', /Your website has stayed correct and cared-for all year\./.test(b) && !/published/.test(b), b);
  const c = await told([...old, three[2]]);
  ok('one is said as one', /published 1 update and stayed/.test(c), c);
  const many = await told(Array.from({ length: 260 }, (_, i) => publish(300 + i, '2026-06-01T10:00:00Z')));
  ok('more than two hundred are counted, not stopped at two hundred', /published 260 updates/.test(many), many);
  world([...three, { ...publish(9, '2026-08-01T10:00:00Z'), status: 'failed' }]); db.honourSelect = false; await runRenewalReminders();
  ok('one that never went live isn’t counted', /published 3 updates/.test(String(db.tables.presence_plan_notices[0]?.body || '')), db.tables.presence_plan_notices[0]?.body);
  world(three); db.honourSelect = false; db.fail.add('presence_publishes'); await runRenewalReminders();
  ok('when they can’t be counted, no number is said', /has stayed correct and cared-for all year\./.test(String(db.tables.presence_plan_notices[0]?.body || '')), db.tables.presence_plan_notices[0]?.body);
}

console.log(`\nBUILDER 929: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
