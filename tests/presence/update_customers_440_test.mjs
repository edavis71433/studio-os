// ── Who an update to “Your customers” goes to, and at which address (sales items 440 and 451) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/update_customers_440_test.mjs
//
// A client whose every website is in the Trash gets no email from anyone (lib/site_trash.ts, Dec 13), and stays on
// Customers with their deals and invoices. An update keeps to that. And it goes to everybody the studio works for: a
// customer saved and not invited to their portal yet has their address on their person, and their account has none.
// Held here, on the real routes and the real run:
//   1 · who gets it: nobody in the Trash, with the box for past customers or without it; one archived on Sites, only with it;
//   2 · it is asked again as the update goes, now or at its own time;
//   3 · when it can't be read who is in the Trash, archived or gone, nothing goes, an update set for later waits, and the
//       picker and the review say they couldn't count, never 0;
//   4 · whoever the studio picks by name still gets it;
//   5 · the picker and the review say how many are left out, and why;
//   6 · it is the jobs' own rule (lib/trash_quiet.ts), asked about this studio's customers only;
//   7 · each customer once, at their account's address, else at their own person's, and never at a helper's, greeted as every
//       other email to a customer greets (lib/customer_names.ts, builder item 972): by a person's name, never a business's;
//   8 · whoever asked for no more, or whose address bounced, stays out under any address of theirs;
//   9 · the picker and the review say how many have no address at all, and a person who can't be read is never one of them.
// The database and the email service are stand-ins (elsewhere_world.mjs). Every name is made up.
import { client, clock, db, front, out, owner, quiet, req, settled, site, STUDIO, tally, world } from './elsewhere_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const B = await import(`${P}/lib/broadcast.ts`), R = await import(`${P}/routes/broadcasts.ts`), M = await import(`${P}/lib/mailing_address.ts`);

const NOW = '2026-12-28T18:00:00Z', LATER = '2026-12-28T20:00:00.000Z', JUST_AFTER = '2026-12-28T20:03:00Z';   // a Monday, 10 in the morning in Burbank
const UP = 'c0000000-0000-4000-8000-000000000001', LIST = 'list-0001';
const T = () => db.tables, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const EMPTY = 'presence_broadcasts presence_broadcast_sends presence_customer_endings presence_form_submissions presence_deals presence_deal_events presence_appointments presence_email_log presence_change_events presence_moments presence_push_subscriptions presence_activity presence_audit presence_media presence_booking_types presence_site_members presence_site_transfers presence_invoices contacts'.split(' ');

/** A customer with a website in each state named ('active', 'archived', 'trashed'); none named: no website at all. */
let more = 0;
const customer = (name, ...states) => {
  const c = client({ name }), first = c.site();
  T().presence_agency_clients = T().presence_agency_clients.filter((x) => x.site_id !== c.ws);
  if (!states.length) { T().presence_sites = T().presence_sites.filter((s) => s.id !== c.ws); T().presence_service_links.at(-1).customer_site_id = null; }
  c.sites = states.map((status, i) => {
    const id = i ? `e0000000-0000-4000-8000-${String(++more).padStart(12, '0')}` : c.ws;
    if (i) T().presence_sites.push({ ...first, id });
    T().presence_agency_clients.push({ agency_id: T().presence_agencies[0].id, site_id: id, status, portal_only: false, tags: [], owner_email: '', assigned: [], notes: '', ...(status === 'trashed' ? { trashed_at: '2026-12-01T00:00:00+00:00' } : {}) });
    return id;
  });
  return c;
};
const move = (c, status) => { for (const x of T().presence_agency_clients) if (c.sites.includes(x.site_id)) Object.assign(x, { status, trashed_at: status === 'trashed' ? '2026-12-28T00:00:00+00:00' : null }); };
const ended = (c) => T().presence_customer_endings.push({ id: crypto.randomUUID(), studio_site_id: STUDIO, client_id: c.cid, last_day: '2026-12-10', portal_until: null, steps: {}, started_at: '2026-12-01T00:00:00+00:00', started_by: 'owner@studio.test', done_at: null, stopped_at: null });

let open, bare, two, gone, both, put, mixed, past, pastGone;
const start = () => {
  world(NOW); M.forgetMailing();
  for (const t of EMPTY) T()[t] ||= [];
  T().presence_settings.push({ site_id: STUDIO, mailing_address: 'PO Box 100, Testville, CA 90000' });
  open = customer('Open Bakery', 'active');
  bare = customer('No Website Yet');
  two = customer('Two Shops', 'trashed', 'active');
  gone = customer('Trashed Cafe', 'trashed');
  both = customer('Both Trashed', 'trashed', 'trashed');
  put = customer('Archived Florist', 'archived');
  mixed = customer('One Of Each', 'archived', 'trashed');
  past = customer('Ended Tutor', 'active'); ended(past);
  pastGone = customer('Ended And Trashed', 'trashed'); ended(pastGone);
};
const only = (...keep) => { T().presence_service_links = T().presence_service_links.filter((l) => keep.some((c) => c.cid === l.customer_client_id)); };
const update = (audience, x = {}) => { T().presence_broadcasts = [{ id: UP, site_id: STUDIO, subject: 'Holiday hours', body: 'We open at nine.', audience, status: 'draft', scheduled_at: null, updated_at: NOW, created_at: NOW, created_by: 'owner@studio.test', ...x }]; };
const row = () => T().presence_broadcasts[0];
const who = (...cs) => cs.map((c) => c.email).sort();
const got = () => out.mails.map((m) => m.to).sort();
const press = (when) => front(() => R.handleBroadcastSend(req('POST', `/broadcasts/${UP}/send`, when ? { scheduled_at: when } : {}), site, owner, UP, {}));
const look = async () => (await front(() => R.handleBroadcastGet(site, UP, {}))).body?.data || {};
const lists = async () => (await front(() => R.handleBroadcastSegments(site, {}))).body?.data || {};
const card = async () => (await lists()).segments?.find((s) => s.key === 'customers');
const run = async () => { const r = await quiet(() => B.runScheduledBroadcasts(5)); await settled(); return r; };
const PLAIN = 'Everyone you work for now, from your Customers page.';
// the two reads that say who is away: refused, they can't be read
const AWAY = { has: 'status=in.(archived,trashed)' }, SITES = { has: 'presence_sites?client_id=in.(' };

// ═══ 1 · who gets it ═══
{
  start(); update('customers');
  await press(); await settled();
  ok('1: Your customers: the ones in use, one with no website, and one with another website in use', same(got(), who(open, bare, two)), JSON.stringify(got()));
  start(); update('customers_all');
  await press(); await settled();
  ok('1: …with the box for past customers: the ended and the archived too, and still nobody in the Trash', same(got(), who(open, bare, two, put, mixed, past)), JSON.stringify(got()));
  // its people are this studio's customers of today: not another studio's, nor one whose link to it has ended
  start(); const other = customer('Another Studio’s'), was = customer('No Longer Linked'); update('customers_all');
  T().presence_service_links.find((l) => l.customer_client_id === other.cid).agency_site_id = 'e1000000-0000-4000-8000-000000000001';
  T().presence_service_links.find((l) => l.customer_client_id === was.cid).status = 'ended';
  await press(); await settled();
  ok('1: nobody else’s customers, and nobody whose link has ended', same(got(), who(open, bare, two, put, mixed, past)), JSON.stringify(got()));
  // the same address on two customers, one of them in the Trash: they are a customer still, and hear once
  start(); T().clients.find((x) => x.id === gone.cid).email = open.email; only(open, gone); update('customers');
  const seen = await look(); await press(); await settled();
  ok('1: one address on two customers, one of them in the Trash: it goes once, and nobody is counted as left out', same(got(), who(open)) && !seen.trash_left_out, JSON.stringify([got(), seen.trash_left_out]));
}

// ═══ 2 · asked again as it goes ═══
{
  start(); update('customers');
  const set = await press(LATER);
  ok('2: set for later, the answer counts who gets it', set.body?.data?.status === 'scheduled' && set.body.data.recipient_count === 3, JSON.stringify(set.body));
  move(open, 'trashed'); move(gone, 'active');
  clock(JUST_AFTER); await run();
  ok('2: at its own time: not to one put in the Trash since, and to one restored since', row().status === 'sent' && same(got(), who(bare, two, gone)), JSON.stringify([row().status, got()]));
  start(); update('customers'); move(open, 'archived');
  await press(); await settled();
  ok('2: archived a moment ago: not without the box', same(got(), who(bare, two)), JSON.stringify(got()));
}

// ═══ 3 · nothing goes on a guess ═══
{
  const UNREAD = [['who is in the Trash', AWAY, 'customers'], ['who is in the Trash', AWAY, 'customers_all'], ['which websites are theirs', SITES, 'customers'], ['who has left', { has: 'presence_customer_endings?' }, 'customers']];
  for (const [what, no, audience] of UNREAD) {
    const how = audience === 'customers' ? '' : ', with the box';
    start(); update(audience); out.refuse.push({ ...no });
    const now = await press(); await settled();
    ok(`3: ${what} can’t be read${how}: Send now says so, and nothing goes`, now.status === 502 && now.body?.error === 'read_failed' && !out.mails.length && row().status === 'draft', JSON.stringify([now, out.mails.length, row().status]));
    start(); update(audience, { status: 'scheduled', scheduled_at: '2026-12-28T17:55:00.000Z' }); out.refuse.push({ ...no });
    const r = await run(), waits = [row().status, row().scheduled_at, out.mails.length].join();
    out.refuse.length = 0; await run();
    ok(`3: ${what} can’t be read${how}: one set for now waits, and the next run sends it`, r.failures === 1 && waits === 'scheduled,2026-12-28T17:55:00.000Z,0' && row().status === 'sent' && same(got(), audience === 'customers' ? who(open, bare, two) : who(open, bare, two, put, mixed, past)), JSON.stringify([r, waits, row().status, got()]));
  }
  for (const [what, no, audience] of [...UNREAD, ['who asked for no more', { has: 'suppressed_emails?' }, 'customers'], ['a contact', { has: 'presence_contacts?' }, 'contacts']]) {
    start(); update(audience); out.refuse.push({ ...no });
    const d = await look();
    ok(`3: ${what} can’t be read (${audience}): the review says it couldn’t count, never that nobody gets it`, d.recipient_count === null && !d.suppressed_count && !d.trash_left_out && !d.no_email && d.preview_subject === 'Holiday hours', JSON.stringify([d.recipient_count, d.suppressed_count, d.trash_left_out, d.no_email, d.preview_subject]));
  }
  start(); out.refuse.push({ ...AWAY });
  const c = await card();
  ok('3: the picker says it couldn’t count, never a number with somebody in the Trash in it', !!c && c.count === null && !c.past && !c.left_out && c.description === PLAIN, JSON.stringify(c));
}

// ═══ 4 · picked by name ═══
{
  const picked = () => { T().presence_sales_templates.push({ id: crypto.randomUUID(), site_id: STUDIO, kind: 'proposal', name: '__broadcast_lists__', title: '', body: JSON.stringify([{ id: LIST, name: 'Spring offer', people: [gone, put, open].map((c) => ({ email: c.email, name: c.name })) }]), deleted_at: null, updated_at: NOW }); };
  start(); picked(); update(`list:${LIST}`);
  const all = await lists();
  await press(); await settled();
  ok('4: whoever the studio picks by name gets it, in the Trash or archived', same(got(), who(gone, put, open)) && all.segments?.find((s) => s.key === `list:${LIST}`)?.count === 3, JSON.stringify([got(), all.segments?.map((s) => [s.key, s.count])]));
  start(); picked(); update(`list:${LIST}`); out.refuse.push({ ...AWAY }, { ...SITES });
  await press(); await settled();
  ok('4: …and a Trash that can’t be read never holds up a list of names', same(got(), who(gone, put, open)), JSON.stringify(got()));
}

// ═══ 5 · said, with the reason ═══
{
  start();
  const c = await card();
  ok('5: the picker: 3 people, and 3 past ones to tick', c?.count === 3 && c?.past === 3 && c?.past_count === 6 && c?.past_key === 'customers_all', JSON.stringify(c));
  ok('5: …and how many are left out, and why', c?.left_out === 3 && c?.description === `${PLAIN} 3 customers are left out: their websites are in the Trash.`, JSON.stringify(c));
  update('customers'); const plain = await look();
  update('customers_all'); const box = await look();
  ok('5: the review before sending counts them too, with the box or without it', plain.recipient_count === 3 && plain.trash_left_out === 3 && box.recipient_count === 6 && box.trash_left_out === 3, JSON.stringify([plain.recipient_count, plain.trash_left_out, box.recipient_count, box.trash_left_out]));
  start(); only(gone, open);
  ok('5: one left out is said as one', (await card())?.description === `${PLAIN} 1 customer is left out: their website is in the Trash.`, (await card())?.description);
  start(); only(open, bare);
  const none = await card();
  ok('5: nobody in the Trash: nothing more is said', none?.count === 2 && none?.description === PLAIN && none?.left_out === undefined && none?.past === undefined, JSON.stringify(none));
  // everybody the studio had is in the Trash: the list stays, at 0, so the reason can be read
  start(); only(gone, both); update('customers');
  const all = await card(), said = await press(); await settled();
  ok('5: all of them in the Trash: the list is still there, with nobody on it and the reason', all?.count === 0 && all?.left_out === 2 && /2 customers are left out: their websites are in the Trash\./.test(all.description), JSON.stringify(all));
  ok('5: …and Send now gives that reason too', said.status === 400 && said.body?.error === 'no_recipients' && /in the Trash/.test(said.body.message) && !out.mails.length, JSON.stringify(said));
  // a studio with no customers has no such list, as before
  start(); only();
  ok('5: no customers at all: no such list', (await card()) === undefined, JSON.stringify(await card()));
}

// ═══ 6 · one rule with the jobs ═══
{
  const Q = await import(`${P}/lib/trash_quiet.ts`), G = await import(`${P}/lib/reminders_go.ts`), U = await import(`${P}/lib/update_customers.ts`).catch(() => ({ customersAway: async () => ({ trashed: new Set(), archived: new Set() }) }));
  start();
  const all = [open, bare, two, gone, both, put, mixed, past, pastGone], jobs = (await Q.theTrash()).clients, away = await U.customersAway(all.map((c) => c.cid));
  const apart = [];
  for (const c of all) if (away.trashed.has(c.cid) !== jobs.has(c.cid) || jobs.has(c.cid) !== (await G.customerInTrash(c.cid))) apart.push(c.name);
  ok('6: who is in the Trash is the same for an update, for the jobs and for a reminder', !apart.length && same([...away.trashed].sort(), [gone, both, pastGone].map((c) => c.cid).sort()), apart.join());
  ok('6: archived: every website put away, and not all of them in the Trash', same([...away.archived].sort(), [put, mixed].map((c) => c.cid).sort()), JSON.stringify([...away.archived]));
  // 250 customers: three addresses' worth of ids, and every one is looked at
  start(); const many = Array.from({ length: 250 }, (_, i) => customer(`Many ${i}`, i % 5 ? 'active' : 'trashed'));
  only(...many); update('customers');
  const d = await look();
  ok('6: 250 customers, 50 of them in the Trash: 200 get it, and 50 are left out', d.recipient_count === 200 && d.trash_left_out === 50, JSON.stringify([d.recipient_count, d.trash_left_out]));
}

// ═══ 7 to 9 · at which address (sales item 451) ═══
/** A customer as Add a customer leaves them: an account with a name and no address, and the person it was typed for, linked to it. */
let people = 0;
const person = (o) => { const p = { id: `d0000000-0000-4000-8000-${String(++people).padStart(12, '0')}`, site_id: STUDIO, email: '', phone: '', company: '', notes: '', client_id: null, deleted_at: null, created_at: '2026-11-02T18:00:03+00:00', updated_at: '2026-11-02T18:00:03+00:00', ...o }; T().presence_contacts.push(p); return p; };
const account = (c) => T().clients.find((x) => x.id === c.cid);
const saved = (name, p, ...states) => {
  const c = customer(name, ...states);
  Object.assign(account(c), { email: null, created_at: '2026-11-02T18:00:00+00:00' });
  c.person = p ? person({ client_id: c.cid, ...p }) : null; c.email = p?.email || '';
  return c;
};
/** The studio's word for who a customer's main contact is (lib/own_person.ts). */
const mainIs = (c, p) => T().presence_sales_templates.push({ id: crypto.randomUUID(), site_id: STUDIO, kind: 'proposal', name: '__main_contact__', title: '', body: JSON.stringify({ [c.cid]: { main: p.id, said: true } }), deleted_at: null, created_at: NOW, updated_at: NOW });
const no = (email, reason = 'opt_out', scope = STUDIO) => T().suppressed_emails.push({ email, reason, scope });
let ana, sam, wed, blank, call, away;
const people7 = () => {
  start(); only();
  ana = saved('Marsh Bakery', { name: 'Ana Marsh', email: 'ana@marsh.example' });
  sam = customer('Lee Florist', 'active'); sam.person = person({ client_id: sam.cid, name: 'Sam Lee', email: 'sam.at.home@lee.example' });   // invited: the account has an address of its own
  wed = saved('Fern Weddings', null); wed.person = person({ name: 'Rosa Fern', email: 'rosa@fern.example' }); wed.email = 'rosa@fern.example';   // made from a deal they won, its person linked to nobody
  T().presence_deals.push({ id: 'f0000000-0000-4000-8000-000000000001', site_id: STUDIO, title: 'Site', stage: 'won', contact_id: wed.person.id, converted_client_id: wed.cid, deleted_at: null, updated_at: '2026-11-03T00:00:00+00:00' });
  blank = saved('No Address Yet', null);
  call = saved('Only A Phone', { name: 'Theo Hart', phone: '555-0100' });
  away = saved('Trashed Tailor', { name: 'Mia Reed', email: 'mia@reed.example' }, 'trashed');
};
{
  people7(); T().presence_broadcasts = []; update('customers', { body: 'Hi {{first_name}}, we open at nine.' });
  const c = await card(), d = await look();
  await press(); await settled();
  ok('7: a customer not invited yet gets it at their person’s address, one won from a deal at that person’s, and an invited one at their account’s, once', same(got(), who(ana, sam, wed)), JSON.stringify(got()));
  ok('7: the picker, the review and what goes count the same people', c?.count === 3 && d.recipient_count === 3 && out.mails.length === 3, JSON.stringify([c?.count, d.recipient_count, out.mails.length]));
  ok('7: each greeted by their own name, never by their business’s', ['Hi Ana,', 'Hi Sam,', 'Hi Rosa,'].every((hi, i) => out.mails.find((m) => m.to === [ana, sam, wed][i].email)?.html.includes(hi)), out.mails.map((m) => m.html.match(/Hi [^,<]*/)?.[0]).join());
  ok('9: …and says how many have no address at all; one in the Trash is said as in the Trash', c?.description === `${PLAIN} 1 customer is left out: their website is in the Trash. 2 customers with no email address are left out.` && d.no_email === 2 && d.trash_left_out === 1, JSON.stringify([c?.description, d.no_email, d.trash_left_out]));

  // nobody on file for them: the account's own name is a person's only when their site has a business's name
  people7(); const shop = customer('Corner Bakery', 'active'), own = customer('Jordan Ellis', 'active');
  T().presence_identity.find((x) => x.site_id === own.ws).business_name = 'Larkspur Kitchen'; update('customers', { body: 'Hi {{first_name}}, we open at nine.' });
  await press(); await settled();
  ok('7: with nobody on file: “Hi there,” to a business, and by name to somebody whose account is in their own name', out.mails.find((m) => m.to === shop.email)?.html.includes('Hi there,') && out.mails.find((m) => m.to === own.email)?.html.includes('Hi Jordan,'), out.mails.map((m) => m.html.match(/Hi [^,<]*/)?.[0]).join());

  // somebody put beside them later (More, Add a person) is not them
  people7(); person({ client_id: ana.cid, name: 'Robin Helper', email: 'robin@helper.example', company: 'Marsh Bakery', created_at: '2026-12-20T18:00:00+00:00', updated_at: '2026-12-20T18:00:00+00:00' }); update('customers');
  await press(); await settled();
  ok('7: a helper added to their record gets nothing, and they still do', same(got(), who(ana, sam, wed)), JSON.stringify(got()));

  // …unless the studio said they are the main contact (sales item 453): then it goes to them, and to nobody else of theirs
  people7(); const robin = person({ client_id: ana.cid, name: 'Robin Helper', email: 'robin@helper.example', company: 'Marsh Bakery', created_at: '2026-12-20T18:00:00+00:00', updated_at: '2026-12-20T18:00:00+00:00' });
  mainIs(ana, robin); update('customers', { body: 'Hi {{first_name}}, we open at nine.' });
  await press(); await settled();
  ok('7: …unless the studio said that one is their main contact: then it goes to them, by their name', same(got(), [robin.email, ...who(sam, wed)].sort()) && !!out.mails.find((m) => m.to === robin.email)?.html.includes('Hi Robin,'), JSON.stringify(got()));

  // two customers, one person: one email
  people7(); const twin = saved('Marsh Catering', { name: 'Ana Marsh', email: 'ana@marsh.example' }); update('customers');
  await press(); await settled();
  ok('7: two customers with one address: it goes there once', same(got(), who(ana, sam, wed)) && twin.email === ana.email, JSON.stringify(got()));

  // past ones, with the box
  people7(); ended(ana); update('customers');
  const plain = await look(), c2 = await card();
  update('customers_all'); await press(); await settled();
  ok('7: one whose last day has passed: only with the box, at their person’s address', plain.recipient_count === 2 && c2?.past === 1 && c2?.past_count === 3 && same(got(), who(ana, sam, wed)), JSON.stringify([plain.recipient_count, c2?.past, got()]));

  // a sign-in person kept beside the account, as the reports and the domain emails read it (lib/client_reach.ts)
  people7(); const signs = 'c1000000-0000-4000-8000-000000000001';
  account(ana).contact_id = signs; T().contacts = [{ id: signs, name: 'Ana Marsh', email: 'ana.signs.in@marsh.example' }]; update('customers');
  await press(); await settled();
  ok('7: …and with a sign-in person on file, at the address they sign in with', same(got(), ['ana.signs.in@marsh.example', ...who(sam, wed)].sort()), JSON.stringify(got()));

  // a list of picked names never waits for the customers' people
  people7(); T().presence_sales_templates.push({ id: crypto.randomUUID(), site_id: STUDIO, kind: 'proposal', name: '__broadcast_lists__', title: '', body: JSON.stringify([{ id: LIST, name: 'Two of them', people: [ana, sam].map((x) => ({ email: x.email, name: x.name })) }]), deleted_at: null, updated_at: NOW });
  update(`list:${LIST}`); out.refuse.push({ has: '&client_id=in.(' }, { has: 'select=id,email' });
  await press(); await settled();
  ok('7: a list of picked names goes as before, who is whose person read or not', same(got(), who(ana, sam)), JSON.stringify(got()));
}
{
  for (const [what, stop, left] of [
    ['their person’s address asked for no more, and their account has another', () => no('sam.at.home@lee.example'), [() => ana, () => wed]],
    ['their person’s address bounced, and their account has another', () => no('sam.at.home@lee.example', 'hard_bounce', 'all'), [() => ana, () => wed]],
    ['their account’s address bounced, and their person has another', () => no(sam.email, 'hard_bounce', 'all'), [() => ana, () => wed]],
    ['they asked for no more at the only address they have, their person’s', () => no('ana@marsh.example'), [() => sam, () => wed]],
  ]) {
    people7(); stop(); update('customers');
    const d = await look(); await press(); await settled();
    ok(`8: ${what}: nothing goes to them, at either`, same(got(), who(...left.map((f) => f()))) && d.recipient_count === 2 && d.suppressed_count === 1, JSON.stringify([got(), d.recipient_count, d.suppressed_count]));
  }
  // one person with two businesses here: they asked for no more at one address, and the other business is kept at the other
  people7(); const two = saved('Lee Catering', { name: 'Sam Lee', email: sam.email }); no('sam.at.home@lee.example'); update('customers');
  await press(); await settled();
  ok('8: …and nothing goes to them for another business of theirs either', same(got(), who(ana, wed)) && two.email === sam.email, JSON.stringify(got()));
  people7(); no('sam.at.home@lee.example', 'opt_out', 'e1000000-0000-4000-8000-000000000001'); update('customers');
  await press(); await settled();
  ok('8: who asked another business for no more still hears from this one', same(got(), who(ana, sam, wed)), JSON.stringify(got()));
}
{
  // sales item 453: whose address it goes to, and whose name it says
  people7(); const joe = person({ client_id: sam.cid, name: 'Joe Lee', email: sam.email, created_at: '2026-11-05T18:00:00+00:00' }); mainIs(sam, sam.person); update('customers', { body: 'Hi {{first_name}}, we open at nine.' });
  await press(); await settled();
  ok('7: the account’s address is Joe’s and Sam is the main contact: it goes to Joe, and says “Hi Joe,”', same(got(), who(ana, sam, wed)) && joe.email === sam.email && !!out.mails.find((m) => m.to === sam.email)?.html.includes('Hi Joe,'), out.mails.map((m) => [m.to, m.html.match(/Hi [^,<]*/)?.[0]].join()).join(' '));
  // sold: the old owner is on the job that made them a customer, and off the customer
  people7(); Object.assign(account(wed), { email: 'nora@fern.example' }); wed.email = 'nora@fern.example'; no('rosa@fern.example'); update('customers', { body: 'Hi {{first_name}}, we open at nine.' });
  await press(); await settled();
  ok('8: the old owner asked for no more, and the new one didn’t: it goes to the new one, and not by the old one’s name', same(got(), who(ana, sam, wed)) && !!out.mails.find((m) => m.to === wed.email)?.html.includes('Hi there,'), JSON.stringify([got(), out.mails.map((m) => m.html.match(/Hi [^,<]*/)?.[0])]));
  people7(); Object.assign(account(wed), { email: 'rosa@fern.example' }); update('customers', { body: 'Hi {{first_name}}, we open at nine.' });
  await press(); await settled();
  ok('7: one won from a deal and invited at the address of the person on it: still by name', same(got(), who(ana, sam, wed)) && !!out.mails.find((m) => m.to === wed.email)?.html.includes('Hi Rosa,'), JSON.stringify(got()));
  // …and a customer saved under the old owner's own name, with nobody on file: the name went with the business
  for (const [how, moved, hi] of [['sold', true, 'Hi there,'], ['not sold', false, 'Hi Rosa,']]) {
    people7(); const shop = customer('Rosa Bell', 'active'); T().presence_identity = [...(T().presence_identity || []).filter((x) => x.site_id !== shop.ws), { site_id: shop.ws, business_name: 'Bell Flowers' }];
    if (moved) T().presence_site_transfers.push({ id: 'a7000000-0000-4000-8000-000000000009', site_id: shop.ws, client_id: shop.cid, from_email: 'rosa.bell@fern.example', to_email: shop.email, status: 'done', created_at: '2026-12-01T00:00:00+00:00', decided_at: '2026-12-01T00:00:00+00:00' });
    only(shop); update('customers', { body: 'Hi {{first_name}}, we open at nine.' }); await press(); await settled();
    ok(`8: a customer saved under a person’s name, ${how}: “${hi}”`, same(got(), who(shop)) && !!out.mails[0]?.html.includes(hi), JSON.stringify([got(), out.mails[0]?.html.match(/Hi [^,<]*/)?.[0]]));
  }
  // an address they also write from
  people7(); T().presence_person_emails = [{ id: 'a7000000-0000-4000-8000-000000000001', site_id: STUDIO, contact_id: ana.person.id, email: 'ana.shop@marsh.example', added_by: 'merge', created_at: NOW }]; no('ana.shop@marsh.example'); update('customers');
  const d = await look(); await press(); await settled();
  ok('8: they asked for no more at another address of theirs on file: nothing goes to the first either, and they are counted with everybody who did', same(got(), who(sam, wed)) && d.suppressed_count === 1, JSON.stringify([got(), d.suppressed_count]));
  people7(); T().presence_person_emails = [{ id: 'a7000000-0000-4000-8000-000000000001', site_id: STUDIO, contact_id: ana.person.id, email: 'ana.shop@marsh.example', added_by: 'merge', created_at: NOW }]; no('ana.shop@marsh.example', 'hard_bounce', 'all'); update('customers'); await press(); await settled();
  ok('8: …and one of those that only bounced stops nothing', same(got(), who(ana, sam, wed)), JSON.stringify(got()));
  // setting one for later when who gets it can't be read
  people7(); update('customers'); out.refuse.push({ has: '&client_id=in.(' });
  const set = await press(LATER);
  ok('9: set for later while who gets it can’t be read: it is set, and no number is given', set.status === 200 && set.body?.data?.status === 'scheduled' && set.body.data.recipient_count === null, JSON.stringify(set.body));
  start(); only(gone); update('customers'); const none = await press();
  ok('5: nobody to send to is said without a dash', none.status === 400 && !/—/.test(none.body?.message || ''), none.body?.message);
}
{
  const UNREAD = [['who is whose person', { has: '&client_id=in.(' }], ['who the deals they won were with', { has: 'converted_client_id=in.(' }], ['who the studio said is their main contact', { has: 'name=eq.__main_contact__' }], ['their people’s addresses', { has: 'select=id,email' }], ['who asked for no more', { has: 'suppressed_emails?' }]];
  for (const [what, stop] of UNREAD) {
    people7(); update('customers', { status: 'scheduled', scheduled_at: '2026-12-28T17:55:00.000Z' }); out.refuse.push({ ...stop });
    await run(); const waits = [row().status, out.mails.length].join();
    T().presence_broadcasts[0].status = 'draft'; const now = await press(); await settled();
    ok(`9: ${what} can’t be read: nothing goes, now or at its time, and nobody is called one with no address`, waits === 'scheduled,0' && now.status === 502 && !out.mails.length, JSON.stringify([waits, now.status, got()]));
  }
  people7(); out.refuse.push({ has: '&client_id=in.(' });
  const c = await card();
  ok('9: …and the picker says it couldn’t count', !!c && c.count === null && c.description === PLAIN, JSON.stringify(c));
  people7(); db.log.length = 0; await card();
  ok('9: the picker reads whose person is whose once, for its count and for the one with past customers', db.log.filter((x) => x.url.includes('&client_id=in.(')).length === 1, db.log.filter((x) => x.url.includes('client_id=in.(')).map((x) => x.url).join(' '));
  people7(); only(blank); update('customers');
  const one = await card(), said = await press();
  ok('9: nobody on it has an address: the list is there, at 0, with the reason', one?.count === 0 && !!one?.left_out && one.description === `${PLAIN} 1 customer with no email address is left out.` && said.status === 400, JSON.stringify([one, said.status]));
  people7(); only(ana, sam);
  ok('9: everybody has one: nothing more is said', (await card())?.description === PLAIN, (await card())?.description);
  // 250 customers saved and not invited: three addresses' worth of ids, everybody reached, everybody without one counted
  start(); only(); for (let i = 0; i < 250; i++) saved(`Many ${i}`, i % 5 ? { name: `Person ${i}`, email: `p${i}@many.example` } : null);
  update('customers'); const d = await look();
  ok('9: 250 customers not invited yet, 50 of them with no address: 200 get it, and 50 are counted', d.recipient_count === 200 && d.no_email === 50, JSON.stringify([d.recipient_count, d.no_email]));
}

done();
