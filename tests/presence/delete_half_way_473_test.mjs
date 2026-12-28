// ── Delete customer that breaks half-way (sales item 473) ───────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/delete_half_way_473_test.mjs
//
// A dropped connection after the record in Recently deleted was written left the customer on Customers and in Recently
// deleted at once, with their website in the Trash. Every question of a delete is refused, dropped, lost and late in turn:
//   A  it is deleted whole, or nothing changed, and what the studio reads is so
//   B  the website is the last to go: nothing takes it offline for a delete that didn't happen
//   C  the rest: two presses at once, and the same press again after one that broke
// Made-up names; the clock is pinned; the database and the email service are stand-ins.
import { calm, deal, everyWay, fault, iso, mail, me, person, press, req, rows, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const { forgetAgencyMembers } = await import('../../supabase/functions/presence/agency/auth.ts');
const { handleCustomerDelete } = await import('../../supabase/functions/presence/routes/customers.ts');
const DAY = 86_400_000, T = Date.parse('2026-12-03T18:00:00Z');
const u = (k) => `11111111-1111-4111-8111-${String(k).padStart(12, '0')}`;
const THEM = u(1), PROJECT = u(2), LINK = u(3), SITE = u(5), AGENCY = u(6);
/** Wanda Works and their website: published 9 days ago (`live`), or never. */
const world = (live = false) => (x) => ({
  clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, contact_id: null, deleted_at: null }, { id: THEM, name: 'Wanda Works', email: 'wanda@client.example', contact_email: null, contact_id: null, deleted_at: null }],
  presence_sites: [{ id: x.SITE, client_id: x.CLIENT, status: 'live', edition: 'presence', custom_domain: null }, { id: SITE, client_id: THEM, status: live ? 'live' : 'onboarding', edition: 'presence', custom_domain: null, last_published_at: live ? iso(T - 9 * DAY) : null, offline_at: null }],
  presence_contacts: [person(x, { client_id: THEM })], presence_deals: [deal(x, { converted_client_id: THEM })],
  presence_projects: [{ id: PROJECT, site_id: x.SITE, name: 'New website', deal_id: x.DEAL, status: 'active', deleted_at: null, created_at: iso(T - 60 * DAY), updated_at: iso(T - 60 * DAY) }],
  presence_service_links: [{ id: LINK, agency_site_id: x.SITE, customer_client_id: THEM, customer_site_id: SITE, project_id: PROJECT, status: 'active', created_at: iso(T - 90 * DAY) }],
  presence_agencies: [{ id: AGENCY, name: 'Pine Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: x.SITE }],
  presence_agency_members: [{ id: u(8), agency_id: AGENCY, email: 'owner@studio.example', user_id: x.WHERE, role: 'owner', status: 'active', created_at: iso(T - 300 * DAY) }],
  presence_agency_clients: [{ agency_id: AGENCY, site_id: SITE, status: 'active', portal_only: false, tags: [], owner_email: '', assigned: [], notes: '', trashed_at: null, trashed_by: null, trashed_was_live: false }],
});
let said = null;
const del = (site) => async (x) => { forgetAgencyMembers(); said = await press(() => handleCustomerDelete(req({ site }), siteOf(x), { ...me(x), jwt: 'jwt-owner' }, THEM, {})); };
const listed = () => rows('presence_agency_clients')[0].status, site = () => rows('presence_sites').find((s) => s.id === SITE);
const on = () => rows('presence_service_links')[0].status === 'active', inBin = () => rows('presence_deleted_customers').some((r) => !r.restored_at);
const all = () => [rows('presence_projects')[0].deleted_at, rows('presence_contacts')[0].deleted_at];
/** '' when they are deleted whole, or nothing at all changed; else what is wrong. */
const either = (keep) => () => {
  const gone = !on() && inBin() && all().every(Boolean) && (keep || listed() === 'trashed'), here = on() && !inBin() && all().every((d) => !d) && listed() === 'active';
  if (!gone && !here) return `${on() ? 'on Customers' : 'off Customers'}, ${inBin() ? 'in Recently deleted' : 'not in Recently deleted'}, project and person ${all().map((d) => (d ? 'gone' : 'there'))}, website ${listed()}`;
  if (gone !== (said.status === 200)) return `the studio read ${said.status} ${said.body?.message}`;
  return here && /Nothing changed/.test(said.body?.message || '') && (site().offline_at || mail.length) ? 'nothing changed, it says, and the website went offline' : '';
};

// ═══ A ═══
for (const [name, keep] of [['their website kept on Sites', 'keep'], ['their website to the Trash', 'trash']]) {
  const r = await everyWay({ seed: () => studio(world()), steps: [[T, del(keep)]], check: either(keep === 'keep') });
  ok(`A ${name}: whichever of ${r.requests} questions gets no answer, they are deleted whole or nothing changed`, r.tried > 30 && !r.bad.length, r.bad);
}
// ═══ B ═══
{
  const x = studio(world(true), T);
  fault({ method: 'PATCH', has: 'presence_contacts', how: 'refused' });
  await del('trash')(x);
  ok('B a person who can’t be set aside: their website never left Sites, is online, and nobody was emailed', said.status === 502 && listed() === 'active' && !site().offline_at && !mail.length && !either(false)(), [said, site()]);
}
{
  // …and one whose website can't be taken offline stays a customer, as before
  const x = studio(world(true), T); await del('trash')(x);
  ok('B a live website that can’t be taken offline: they stay, whole, and it says why', said.status === 502 && said.body.error === 'offline_failed' && !either(false)(), [said, listed()]);
}
// ═══ C ═══
{
  let x = studio(world(), T);
  const both = []; await Promise.all([1, 2].map(async () => { const r = await press(() => handleCustomerDelete(req({ site: 'trash' }), siteOf(x), { ...me(x), jwt: 'jwt-owner' }, THEM, {})); both.push(r); }));
  said = both.find((r) => r.status === 200) || both[0];
  ok('C two presses at once: deleted once', both.filter((r) => r.status === 200).length === 1 && rows('presence_deleted_customers').length === 1 && !either(false)(), both);
  // the database goes away in the middle and stays away: the studio is told, and the same press finishes it later
  x = studio(world(), T); fault({ method: 'PATCH', has: 'rest/v1/', how: 'never', times: 50, skip: 1 }); await del('trash')(x); calm();
  const told = said;
  ok('C the database goes away for good half-way: the studio is told that part of it is done', told.status === 502 && /part of it is done/.test(told.body?.message) && inBin(), told);
}
done();
