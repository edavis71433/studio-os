// ── Start building happens whole or not at all (sales item 471) ─────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/start_building_471_test.mjs
//
// One question with no answer, and the studio read "is your customer, with their project" while they were on no list and
// the deal had no Start building left to press. Or the deal's person couldn't be read, and a second customer was made, named
// after the deal. Every question of the press is refused, dropped, lost and late in turn:
//   A  after one press: a customer with a project and on Customers, or nothing changed and the button is there; what the
//      studio reads is so
//   B  pressed again when it said to: whole, with one customer, one project and one link, whatever went wrong before
//   C  somebody who is a customer already: never a second record of them, and never one taken away
//   E  the project can’t be made and taking it back fails too: the next press does all that follows from it
//   D  the same questions in Add a customer, a studio's set-up and an invite: "couldn't be read" is never "nobody has it"
// Made-up names; the clock is pinned; the database and the email service are stand-ins.
import { at, calm, deal, everyWay, fault, invoice, iso, me, person, press, req, rows, sentOn, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const { handleSalesConvert, provisionCustomerAccount } = await import('../../supabase/functions/presence/routes/sales.ts');
const { attachOwnerLogin, findClientByEmail } = await import('../../supabase/functions/presence/commerce/account.ts');
const DAY = 86_400_000, T = Date.parse('2026-12-03T18:00:00Z');
const u = (k) => `11111111-1111-4111-8111-${String(k).padStart(12, '0')}`;
const THEM = u(1), OLD_PROJECT = u(2);
const client = (id, name, email) => ({ id, name, email, contact_email: null, contact_id: null, deleted_at: null });

/** Wanda's deal is signed. `known`: she is a customer already, by an older deal, and is in the contacts without her record (`loose`) or with it. */
const world = (known = '') => (x) => ({
  clients: [client(x.CLIENT, 'Pine Studio', 'owner@studio.example'), ...(known ? [client(THEM, 'Wanda Works', 'wanda@client.example')] : [])],
  presence_settings: [settings(x)],
  presence_contacts: [person(x, { name: 'Wanda Lee', company: 'Wanda Works', email: 'wanda@client.example', client_id: known === 'linked' ? THEM : null })],
  presence_deals: [deal(x, { stage: 'won', converted_at: null, created_project_id: null })],
  presence_customer_agency: known ? [{ customer_client_id: THEM, agency_site_id: x.SITE, created_at: iso(T - 90 * DAY) }] : [],
  presence_projects: known ? [{ id: OLD_PROJECT, site_id: x.SITE, client_id: THEM, name: 'Logo', deal_id: null, status: 'active', client_visible: true, target_date: null, deleted_at: null, created_at: iso(T - 90 * DAY), updated_at: iso(T - 90 * DAY) }] : [],
  presence_service_links: known ? [{ id: u(3), agency_site_id: x.SITE, customer_client_id: THEM, customer_site_id: null, project_id: OLD_PROJECT, deal_id: null, status: 'active', created_at: iso(T - 90 * DAY) }] : [],
});
let said = null;
const start = async (x) => { said = await press(() => handleSalesConvert(req({}), siteOf(x), { ...me(x), kind: 'client' }, x.DEAL, {})); };
const again = async (x) => { if (said?.status !== 200) await start(x); };
const theDeal = () => rows('presence_deals')[0], people = () => rows('clients').filter((c) => c.name !== 'Pine Studio');
const projects = () => rows('presence_projects').filter((p) => !p.deleted_at && p.id !== OLD_PROJECT), links = () => rows('presence_service_links').filter((l) => l.project_id !== OLD_PROJECT);
/** '' when the deal is theirs with one project and one link, or when nothing changed; else what is wrong. */
const either = (known, must = false) => (x) => {
  const d = theDeal(), who = d.converted_client_id, them = people(), state = `customer ${who ? 'yes' : 'no'}, records ${them.length}, projects ${projects().length}, links ${links().length}, in the contacts ${rows('presence_contacts')[0].client_id ? 'linked' : 'loose'}; it said ${said.status} ${said.body?.message || ''}`;
  if (known && !them.some((c) => c.id === THEM)) return `their record is gone. ${state}`;
  if (them.length > 1) return `a second customer. ${state}`;
  const whole = !!who && them[0]?.id === who && projects().length === 1 && projects()[0].id === d.created_project_id && projects()[0].client_id === who && links().length === 1 && links()[0].project_id === d.created_project_id
    && links()[0].customer_client_id === who && rows('presence_customer_agency').some((a) => a.customer_client_id === who && a.agency_site_id === x.SITE);
  const none = !who && !d.converted_at && !d.created_project_id && d.stage === 'won' && !projects().length && !links().length && them.length === (known ? 1 : 0) && (known || !rows('presence_contacts')[0].client_id);
  if (!whole && (must || !none)) return state;
  if (whole !== (said.status === 200)) return `the studio read something else. ${state}`;
  return none && !/Nothing changed|nothing changed|again/.test(said.body?.message || '') ? `no word of what to do. ${state}` : '';
};

// ═══ A, B, C ═══
for (const [name, known] of [['a new customer', ''], ['a second job for a customer in the contacts', 'linked'], ['a customer whose contact isn’t linked to them', 'loose']]) {
  const a = await everyWay({ seed: () => studio(world(known)), steps: [[T, start]], check: either(known) });
  ok(`${known ? 'C' : 'A'} ${name}: whole or nothing, and the studio reads which (${a.tried} tries over ${a.requests} questions)`, a.tried > 40 && !a.bad.length, a.bad);
  const b = await everyWay({ seed: () => studio(world(known)), steps: [[T, start], [T + 60_000, again]], check: either(known, true) });
  ok(`B ${name}, pressed again a minute later: whole, one of each`, !b.bad.length, b.bad);
}
{
  // two presses at once: one customer, one project, and nobody is told "done" by a press that didn't see it done
  const x = studio(world(), T), both = await Promise.all([1, 2].map(() => press(() => handleSalesConvert(req({}), siteOf(x), { ...me(x), kind: 'client' }, x.DEAL, {}))));
  said = both.find((r) => r.status === 200) || both[0];
  ok('B two presses at once: one customer, one project, one link', either('', true)(x) === '' && both.every((r) => r.status === 200 || r.status === 409), [either('', true)(x), both.map((r) => r.status)]);
}
for (const [what, table] of [['the project', 'presence_projects'], ['the link', 'presence_service_links']]) {
  // refused again and again: it is all taken back, the button is there, and the next press makes it whole
  const x = studio(world(), T);
  for (const method of ['POST', 'GET']) if (method === 'POST' || table === 'presence_service_links') fault({ method, has: new RegExp(`/rest/v1/${table}`), times: 99 });
  await start(x); calm(); const first = said, state = either('')(x);
  await start(x);
  ok(`A ${what} can’t be saved at all: nothing is left behind, it says so, and the next press makes it whole`, first.status === 502 && /nothing changed/.test(first.body.message) && state === '' && either('', true)(x) === '', [first, state, either('', true)(x)]);
}

// ═══ E ═══ the project can't be made and taking it back fails too: the next press does all that follows, not only the project
{
  const NOTE = (x, period, kind) => ({ id: crypto.randomUUID(), site_id: x.SITE, client_id: x.CLIENT, kind, status: 'active', period, headline: 'x', body: 'x', created_at: iso(T - DAY) });
  const seed = () => studio((x) => ({ ...world()(x), presence_deals: [deal(x, { stage: 'won', converted_at: null, created_project_id: null, next_step: 'Send the agreement', next_step_at: '2026-12-02' })],
    presence_invoices: [invoice(x, { purpose: 'deposit', customer_client_id: null, ...sentOn(iso(T - 9 * DAY)) })], presence_plan_notices: [NOTE(x, `nextstep:${x.DEAL}:2026-12-02`, 'deal_task_due')] }), T);
  const half = async (x) => { fault({ method: 'POST', has: '/rest/v1/presence_projects', times: 99 }); fault({ method: 'PATCH', has: '/rest/v1/presence_deals', body: /"converted_client_id":null/, times: 99 }); await start(x); calm(); };
  const became = () => rows('presence_deal_events').filter((e) => e.kind === 'converted'), chased = () => rows('presence_plan_notices').filter((n) => n.period.startsWith('nextstep:') && n.status === 'active').length;
  const all = () => became().length === 1 && became()[0].detail.client_id === theDeal().converted_client_id && !theDeal().next_step && !chased() && rows('presence_invoices')[0].customer_client_id === theDeal().converted_client_id;
  const state = () => [said, became(), theDeal().next_step, chased(), rows('presence_invoices')[0].customer_client_id];
  let x = seed(); await start(x);
  ok('E a press that goes well: the line in the history, no next step to chase, and the earlier bill is theirs', said.status === 200 && all(), state());
  x = seed(); await half(x); const first = said, before = [!!theDeal().converted_client_id, became().length];
  at(T + 60_000); await start(x);
  ok('E cut off twice, then pressed again: the same, all of it', first.status === 502 && /saved as your customer/.test(first.body.message) && before.join() === 'true,0' && said.status === 200 && all() && either('', true)(x) === '', [first, before, state(), either('', true)(x)]);
  Object.assign(theDeal(), { next_step: 'Call about phase two' }); await start(x); await start(x);
  ok('E …and once it is done, another press changes nothing', said.status === 200 && became().length === 1 && theDeal().next_step === 'Call about phase two', state());
  x = seed(); await half(x); fault({ has: 'kind=eq.converted', times: 9 }); await start(x); calm(); const mid = said; await start(x);
  ok('E …when nobody can say whether it was done, it says to press again, and that press does it', mid.status === 502 && /couldn’t finish just now\. Press Start building again/.test(mid.body?.message || '') && said.status === 200 && all(), [mid, state()]);
  // a deal made a customer by an older version has its line without a number: never a second one
  x = seed(); await start(x); Object.assign(became()[0], { id: u(77) }); await start(x);
  ok('E …a line from before this version counts', became().length === 1, state());
  // two presses that both find nothing done write the same line: its number goes by the moment, however the database spells it
  x = seed(); await start(x); const number = became()[0].id; rows('presence_deal_events').length = 0; theDeal().converted_at = theDeal().converted_at.replace('Z', '+00:00');
  await Promise.all([start(x), start(x)]);
  ok('E …two presses at once write that line one time', became().length === 1 && became()[0].id === number, [number, became()]);
}

// ═══ D ═══
{
  const x = studio(world('linked'), T), lost = () => fault({ has: 'clients?or=(email.eq.', times: 9 });
  lost(); const found = await findClientByEmail('wanda@client.example').then(() => 'answered', (e) => e.name); calm();
  lost(); const setUp = await press(async () => { const r = await provisionCustomerAccount({ email: 'wanda@client.example', businessName: 'Wanda Works', plan: 'presence', studioSiteId: x.SITE, studioClientId: x.CLIENT }); return new Response(JSON.stringify(r), { status: r.ok ? 200 : r.httpStatus }); }); calm();
  lost(); const login = await attachOwnerLogin(u(9), 'wanda@client.example', 'Wanda'); calm();
  ok('D an account that couldn’t be read stops the set-up and the invite, and nothing is made', found === 'ReadFailed' && setUp.status === 502 && /try again/i.test(setUp.body.message) && login.error === 'auth_failed' && people().length === 1, [found, setUp, login, people().length]);
}
done();
