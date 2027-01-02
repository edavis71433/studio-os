// ── One hiccup during the invite never locks a customer out of their portal (sales item 587) ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/invite_hiccup_587_test.mjs
//
// The studio pressed Invite, the sign-in was made and the answer to the next small save got lost. Every press after that
// said "That email already has a Studio OS account": the half-made one of the first press. Every question of the press is
// refused, dropped, lost and late in turn, and then it is pressed again:
//   A  invited from the customer's page: whole after the next press, whatever went wrong, with one sign-in, and the portal on
//      the studio's list and tied to their project
//   B  the same from the website's page (+ New site, Invite the owner)
//   C  a sign-in somebody uses is never taken over: a client's, a teammate's, a reviewer's, staff's, one never confirmed
//   D  a new customer with an email (Add a customer): a lost answer leaves no sign-in without a customer behind
// Made-up names; the clock is pinned; the database, the sign-in service and the email service are stand-ins.
import { at, authAnswers, calm, everyWay, fault, iso, mail, me, person, press, req, rows, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const { handleCustomerInvite } = await import('../../supabase/functions/presence/routes/customers.ts');
const { attachOwnerLogin, createAuthUser, createContactAndClient } = await import('../../supabase/functions/presence/commerce/account.ts');
const { forgetAgencyReads } = await import('../../supabase/functions/presence/agency/routes.ts');
const T = Date.parse('2026-12-03T18:00:00Z'), MIN = 60_000;
const u = (k) => `22222222-2222-4222-8222-${String(k).padStart(12, '0')}`;
const THEM = u(1), PROJECT = u(2), LINK = u(3), AG = u(4), MAIL = 'ada@ash.example';

// the sign-in service: one sign-in for each address, and a contact that loses its sign-in as the real table does
let signIns = [], made = 0;
authAnswers((method, url, body) => {
  const id = url.pathname.split('/')[5] || '';
  if (url.pathname.endsWith('/generate_link')) return { code: 200, body: { action_link: 'https://app.example/one-use' } };
  if (method === 'POST') {
    if (signIns.some((s) => s.email === body.email)) return { code: 422, body: { msg: 'A user with this email address has already been registered' } };
    const s = { id: u(900 + ++made), email: body.email, email_confirmed_at: iso(T) }; signIns.push(s); return { code: 200, body: s };
  }
  if (method === 'DELETE') { signIns = signIns.filter((s) => s.id !== id); for (const c of rows('contacts')) if (c.auth_user_id === id) c.auth_user_id = null; return { code: 200, body: {} }; }
  const f = url.searchParams.get('filter') || '';
  return { code: 200, body: { users: signIns.filter((s) => s.email.includes(f)) } };
});

const world = (over = {}) => (x) => ({
  clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, contact_id: null, deleted_at: null }, { id: THEM, name: 'Ash Bakery', email: null, contact_email: null, contact_id: null, deleted_at: null }],
  contacts: [], memberships: [], presence_site_members: [], presence_entitlements: [], presence_brand_profile: [], presence_first_run: [], presence_change_events: [],
  presence_settings: [settings(x)],
  presence_agencies: [{ id: AG, name: 'Pine Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }],
  presence_agency_members: [{ id: u(5), agency_id: AG, email: 'owner@studio.example', user_id: '77777777-0000-4000-8000-000000000001', role: 'owner', status: 'active' }],
  presence_contacts: [person(x, { name: 'Ada Ash', company: 'Ash Bakery', email: MAIL, client_id: THEM })],
  presence_customer_agency: [{ customer_client_id: THEM, agency_site_id: x.SITE, created_at: iso(T) }],
  presence_projects: [{ id: PROJECT, site_id: x.SITE, client_id: THEM, name: 'Website', deal_id: null, status: 'active', client_visible: true, target_date: null, deleted_at: null, created_at: iso(T), updated_at: iso(T) }],
  presence_service_links: [{ id: LINK, agency_site_id: x.SITE, customer_client_id: THEM, customer_site_id: null, project_id: PROJECT, deal_id: null, status: 'active', created_at: iso(T) }],
  ...over,
});
const seed = (over) => () => { signIns = []; made = 0; return studio(world(over)); };
let said = null;
const invite = async (x) => { forgetAgencyReads(AG); said = await press(() => handleCustomerInvite(req({}), siteOf(x), { ...me(x), jwt: 'jwt-owner' }, THEM, {})); };
const them = () => rows('clients').find((c) => c.id === THEM);
/** '' when they can sign in and their portal is whole, else what is wrong. */
const whole = () => {
  const c = them(), contact = rows('contacts').find((k) => k.id === c?.contact_id), ws = rows('presence_sites').filter((s) => s.client_id === THEM), list = rows('presence_agency_clients').find((r) => r.site_id === ws[0]?.id);
  const state = JSON.stringify({ said: said?.status, words: said?.body?.message || said?.body?.data?.invited, email: c?.email, signIns: signIns.length, contact: contact?.auth_user_id === signIns[0]?.id, ws: ws.map((s) => s.status), list: list && [list.portal_only, list.owner_email], tied: rows('presence_service_links')[0].customer_site_id === ws[0]?.id, mails: mail.length });
  const good = c?.email === MAIL && signIns.length === 1 && !!contact && contact.auth_user_id === signIns[0].id && ws.length === 1 && ws[0].status === 'ready' && list?.agency_id === AG && list.portal_only === true
    && rows('presence_service_links')[0].customer_site_id === ws[0].id;
  return good && said.status === 200 && mail.some((m) => m.to === MAIL) ? '' : state;
};

// ═══ A ═══
const a = await everyWay({ seed: seed(), steps: [[T, invite]], check: (x, went) => (went ? (said.status === 200 && !signIns.length ? 'it says invited and nobody can sign in' : rows('clients').some((c) => c.contact_id && !rows('contacts').some((k) => k.id === c.contact_id)) ? 'their record would go with its contact' : '') : whole()) });
ok(`A one press: whole with nothing wrong; with a hiccup it never says invited without a sign-in, and their record stays (${a.tried} tries over ${a.requests} questions)`, a.tried > 40 && !a.bad.length, a.bad);
for (const wait of [5_000, 10 * MIN]) {
  const again = await everyWay({ seed: seed(), steps: [[T, invite], [T + wait, invite]], check: whole });
  ok(`A pressed again after ${wait / 1000} seconds: they can sign in, the email went, and their portal is whole`, !again.bad.length, again.bad);
}
{
  const x = seed()(); at(T);
  fault({ method: 'POST', has: /rest\/v1\/contacts/, how: 'lost' });
  await invite(x); const first = [said.status, signIns.length];
  ok('A the answer to the save beside the sign-in is lost: the sign-in is taken back and it says to try again', first[0] === 502 && first[1] === 0 && /please try again/.test(said.body.message) && !mail.length, [first, said]);
  const y = seed()(); fault({ method: 'POST', has: /rest\/v1\/contacts/, how: 'lost' }); fault({ method: 'DELETE', has: /rest\/v1\/contacts/, how: 'never' });
  await invite(y); const kept = signIns.length; await invite(y);
  ok('A and when it can’t be taken back either, the next press signs them up with the one that is there', kept === 1 && !whole(), [kept, whole()]);
}

// ═══ B ═══ attachOwnerLogin is the one door of both invites
for (const how of ['refused', 'never', 'lost', 'late']) for (const [what, method, has] of [['the sign-in', 'POST', /admin\/users/], ['the contact', 'POST', /rest\/v1\/contacts/], ['the customer', 'PATCH', /rest\/v1\/clients/]]) {
  seed()(); at(T); fault({ method, has, how });
  const first = await attachOwnerLogin(THEM, MAIL, 'Ada Ash'), second = first.ok ? first : await attachOwnerLogin(THEM, MAIL, 'Ada Ash');
  const landed = !second.ok && !!them().contact_id;   // the save had arrived after all, and the next press reads an owner
  const contact = rows('contacts').find((k) => k.id === them().contact_id);
  ok(`B ${what}, ${how}: their sign-in stands after the next press at the latest`, (second.ok || landed) && signIns.length === 1 && contact?.auth_user_id === signIns[0].id, [first, second, signIns.length]);
}

// ═══ C ═══
const theirs = { id: u(50), email: MAIL, email_confirmed_at: iso(T) };
for (const [who, over, signIn] of [
  ['another customer’s', { contacts: [{ id: u(51), name: 'Ada', email: 'old@ash.example', auth_user_id: u(50), created_at: iso(T - 9e8) }], more: [{ id: u(52), name: 'Ada’s shop', email: null, contact_email: null, contact_id: u(51), deleted_at: null }] }],
  ['a deleted customer’s', { more: [{ id: u(52), name: 'Ada’s shop', email: MAIL, contact_email: null, contact_id: null, deleted_at: iso(T - 9e8) }] }],
  ['a teammate’s of a studio', { presence_agency_members: [{ id: u(53), agency_id: u(54), email: MAIL, user_id: null, role: 'admin', status: 'active' }] }],
  ['a reviewer’s on a website', { presence_site_members: [{ id: u(55), site_id: u(56), email: MAIL, user_id: u(50), role: 'client_reviewer', status: 'active' }] }],
  // old records keep the capitals somebody typed, and a sign-in is matched to them without
  ['another customer’s, kept with capitals', { more: [{ id: u(52), name: 'Ada’s shop', email: 'Ada@Ash.example', contact_email: null, contact_id: null, deleted_at: null }] }],
  ['another customer’s second address, kept with capitals', { more: [{ id: u(52), name: 'Ada’s shop', email: null, contact_email: 'Ada@Ash.example', contact_id: null, deleted_at: null }] }],
  ['a teammate’s, kept with capitals', { presence_agency_members: [{ id: u(53), agency_id: u(54), email: 'Ada@Ash.example', user_id: null, role: 'admin', status: 'active' }] }],
  ['a reviewer’s, kept with capitals', { presence_site_members: [{ id: u(55), site_id: u(56), email: 'Ada@Ash.example', user_id: null, role: 'client_reviewer', status: 'invited' }] }],
  ['staff’s', { memberships: [{ id: u(57), user_id: u(50) }] }],
  ['one whose email was never confirmed', {}, { ...theirs, email_confirmed_at: null }],
]) {
  const { more = [], ...tables } = over;
  const x = studio((y) => { const w = world()(y); return { ...w, ...tables, clients: [...w.clients, ...more] }; }, T);
  signIns = [signIn || { ...theirs }]; const before = JSON.stringify(signIns);
  const r = await attachOwnerLogin(THEM, MAIL, 'Ada Ash');
  ok(`C ${who} is never taken over, and nothing changes`, r.error === 'account_exists' && !them().email && !them().contact_id && JSON.stringify(signIns) === before, [r, them()]);
}
{
  for (const table of ['memberships', 'presence_agency_members', 'presence_site_members', 'contacts']) {
    studio(world(), T); signIns = [{ ...theirs }]; fault({ method: 'GET', has: `rest/v1/${table}`, how: 'refused', times: 9 });
    const r = await attachOwnerLogin(THEM, MAIL, 'Ada Ash'); calm();
    ok(`C whose it is couldn’t be read (${table}): it says to try again, never “taken” or “nobody’s”`, r.error === 'auth_failed' && !them().email, r);
  }
}

// ═══ D ═══
for (const how of ['refused', 'never', 'lost', 'late']) for (const table of ['contacts', 'clients']) {
  seed()(); at(T); const s = await createAuthUser('new@oak.example', 'Aa1!Aa1!Aa1!'); fault({ method: 'POST', has: `rest/v1/${table}`, how });
  const r = await createContactAndClient(s.id, 'new@oak.example', 'Oak Shop').catch(() => 'threw'), c = rows('clients').find((k) => k.email === 'new@oak.example'), k = rows('contacts').find((q) => q.email === 'new@oak.example');
  ok(`D ${table}, ${how}: whole, or an answer that it didn’t work with nothing left behind`, r !== 'threw' && ('error' in r ? !k : !!c && !!k && c.contact_id === k.id && r.clientId === c.id), [r, c, k]);
}
done();
