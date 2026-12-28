// ── Four small ones about what goes by itself, and what a press says (sales item 480) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/small_four_480_test.mjs
//
//   A  Remind on Documents: when the email service was never reached nothing went, so it isn't used up; when nobody can say, it is
//   B  …and a question that got no answer is never "no email", "it isn't here" or a reminder gone
//   C  something asked of a client whose waiting mark couldn't be saved is written once more, so their first email has it
//   D  nobody taken off the contact list is asked for a review by itself, after a project or after a booking
// (The follow-ups and the studio's own note or test of its form: auto_emails_417_test, B2, B3 and B7.)
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { calm, everyWay, fault, iso, lines, mail, me, press, quiet, req, rows, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const DL = await import('../../supabase/functions/presence/routes/documents_list.ts');
const CR = await import('../../supabase/functions/presence/lib/client_reminders.ts');
const L = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const BR = await import('../../supabase/functions/presence/lib/booking_review_asks.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');
const MIN = 60_000, DAY = 86_400_000, T = Date.parse('2026-12-03T18:00:00Z'), last = {};

// ═══ A and B ═══
{
  const doc = (over = {}, more = {}) => studio((x) => ({ presence_contracts: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Website agreement', body: 'x', status: 'sent', sent_at: iso(T - 5 * DAY), first_viewed_at: null, signed_at: null, signer_name: '', reminded_at: null, remind_count: 0, deleted_at: null, created_at: iso(T - 5 * DAY), updated_at: iso(T - 5 * DAY), ...over }], ...more }), T);
  const remind = async (x) => { last.r = await press(async () => DL.handleDocumentRemind(req({ kind: 'contract', id: x.DOC }), siteOf(x), me(x), {})); };
  const count = () => rows('presence_contracts')[0].remind_count;
  let x = doc(); await remind(x);
  ok('A1 the reminder goes, once, and counts', last.r.status === 200 && mail.length === 1 && count() === 1, last.r);
  x = doc(); fault({ method: 'POST', has: 'resend.test', how: 'unreached' }); await remind(x);
  ok('A2 the email service was never reached: nothing went, it says so, and it isn’t used up', last.r.status === 409 && last.r.body.error === 'not_sent' && /isn’t used up/.test(last.r.body.message) && !mail.length && count() === 0 && rows('presence_contracts')[0].reminded_at === null, [last.r, count()]);
  await remind(x);
  ok('A2 …so the next press sends it', last.r.status === 200 && mail.length === 1 && count() === 1, last.r);
  x = doc(); fault({ method: 'POST', has: 'resend.test', how: 'lost' }); await remind(x);
  ok('A3 an answer that was lost on the way back may be an email that went: it counts, as before', last.r.status === 502 && last.r.body.error === 'may_have_gone' && mail.length === 1 && count() === 1, last.r);
  x = doc({ reminded_at: iso(T - 8 * DAY), remind_count: 1 }); fault({ method: 'POST', has: 'resend.test', how: 'unreached' }); await remind(x);
  ok('A4 the second one, never reached: the first one’s day and count are back', count() === 1 && rows('presence_contracts')[0].reminded_at === iso(T - 8 * DAY), [last.r, count()]);

  x = doc(); fault({ has: 'presence_contacts?id=eq.', times: 9 }); await remind(x);
  ok('B1 who they are can’t be read: it never says there is no email for them', last.r.body.error === 'not_sent' && !/no email/i.test(last.r.body.message) && !mail.length && count() === 0, last.r);
  x = doc({}, { presence_contacts: [] }); await remind(x);
  ok('B1 …and a deal with nobody on it still says so', /no email for them/.test(last.r.body.message) && count() === 0, last.r);
  x = doc(); fault({ has: 'presence_contracts?id=eq.', times: 9 }); await remind(x);
  ok('B2 the document can’t be read: never “isn’t here”', last.r.status === 503 && /couldn’t check/.test(last.r.body.message), last.r);
  x = doc({}); rows('presence_deals')[0].stage = 'lost'; fault({ has: /presence_deals\?.*select=stage/, times: 9 }); await remind(x);
  ok('B2 its deal can’t be read: nothing goes, for it may be closed', last.r.status === 503 && !mail.length, last.r);
  x = doc(); fault({ has: 'presence_identity?', times: 9 }); await remind(x);
  ok('B2 the studio’s name can’t be read: nothing goes in the name Studio OS', last.r.body.error === 'not_sent' && !mail.length && count() === 0, last.r);
  x = doc(); fault({ method: 'POST', has: 'resend.test', how: 'unreached' }); fault({ method: 'PATCH', has: 'remind_count=eq.1', how: 'refused' }); await remind(x);
  ok('B3 taking the note back is tried twice', last.r.body.error === 'not_sent' && count() === 0, [last.r, count()]);
  const r = await everyWay({ seed: () => doc(), steps: [[T, remind], [T + MIN, async (q) => { if (last.r.status !== 200 && last.r.body.error !== 'may_have_gone') await remind(q); }]],
    check: () => mail.length !== 1 && !(last.r.body.error === 'may_have_gone' && !mail.length) ? `${mail.length} emails, and it said ${last.r.status} ${last.r.body?.error}: ${last.r.body?.message}` : count() !== 1 ? `the count is ${count()}` : /Studio OS/.test(mail[0]?.html || '') ? 'in the name Studio OS' : '' });
  ok(`B4 whichever of the ${r.requests} questions gets no answer, pressed again it has gone once and counts once`, r.tried > 20 && !r.bad.length, r.bad);
  const two = doc(); await Promise.all([remind(two), remind(two)]);
  ok('B5 two presses at the same moment send one', mail.length === 1 && count() === 1, mail.length);
}

// ═══ C ═══
{
  const TASK = '10000000-0000-4000-8000-000000000001', PROJECT = '20000000-0000-4000-8000-000000000001', LINK = '30000000-0000-4000-8000-000000000001', CUST = '40000000-0000-4000-8000-000000000001', CSITE = '50000000-0000-4000-8000-000000000001';
  const seed = () => studio((x) => ({
    clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, deleted_at: null }, { id: CUST, name: 'Harbor Yoga', email: 'kim@harbor.example', contact_email: null, deleted_at: null }],
    presence_projects: [{ id: PROJECT, site_id: x.SITE, name: 'New website', status: 'active', client_visible: true, client_id: CUST, deleted_at: null, created_at: iso(T - DAY) }],
    presence_service_links: [{ id: LINK, project_id: PROJECT, agency_site_id: x.SITE, customer_client_id: CUST, customer_site_id: CSITE, status: 'active', created_at: iso(T - DAY) }],
    presence_tasks: [{ id: TASK, site_id: x.SITE, project_id: PROJECT, title: 'Send your photos', status: 'todo', client_visible: true, client_action_required: true, asked_at: iso(T), last_reminded_at: null, due_date: null, deleted_at: null, created_at: iso(T) }],
    presence_surveys: [], presence_survey_responses: [], rate_limit_state: [], presence_sales_templates: [],
  }), T);
  const ask = async (x) => { last.told = await quiet(() => CR.emailClientAsk(x.SITE, PROJECT, 'todo', TASK)); };
  let x = seed(); await ask(x);
  ok('C1 the first email names it', last.told === true && mail.length === 1 && /Send your photos/.test(mail[0].html), [last.told, mail.length]);
  for (const how of ['refused', 'never', 'lost', 'late']) {
    x = seed(); fault({ method: 'PATCH', has: 'presence_tasks?id=eq.', how }); await ask(x);
    ok(`C2 its waiting mark ${how}: written once more, and the email goes, once`, last.told === true && mail.length === 1, [last.told, mail.length]);
  }
  x = seed(); fault({ method: 'PATCH', has: 'presence_tasks?id=eq.', times: 2 }); await ask(x);
  ok('C3 refused twice: no email is claimed', last.told === false && !mail.length, [last.told, mail.length]);
}

// ═══ D ═══
{
  const PROJECT = '20000000-0000-4000-8000-000000000001', CUST = '40000000-0000-4000-8000-000000000001', APPT = 'a0000000-0000-4000-8000-000000000001', KIM = 'kim@harbor.example';
  const contact = (x, k, over = {}) => ({ id: `60000000-0000-4000-8000-00000000000${k}`, site_id: x.SITE, name: 'Kim Vale', email: KIM, phone: '', company: '', client_id: CUST, merged_into: null, deleted_at: null, created_at: iso(T - 90 * DAY), updated_at: iso(T - 90 * DAY), ...over });
  const OFF = { deleted_at: iso(T - DAY) };
  const seed = (people) => studio((x) => ({
    clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, deleted_at: null }, { id: CUST, name: 'Harbor Yoga', email: KIM, contact_email: null, deleted_at: null }],
    presence_settings: [{ ...settings(x), review_requests: true, review_request_after_days: 3 }], presence_contacts: people(x),
    presence_projects: [{ id: PROJECT, site_id: x.SITE, name: 'New website', status: 'complete', client_visible: true, client_id: CUST, deleted_at: null, created_at: iso(T - 60 * DAY) }],
    presence_project_events: [{ id: '70000000-0000-4000-8000-000000000001', site_id: x.SITE, project_id: PROJECT, kind: 'status_change', detail: { from: 'active', to: 'complete' }, created_at: iso(T - 4 * DAY) }],
    presence_sales_templates: [{ id: '80000000-0000-4000-8000-000000000001', site_id: x.SITE, kind: 'proposal', name: RESERVED_NAMES.bookingOptions, deleted_at: null, updated_at: iso(T - 9 * DAY), created_at: iso(T - 9 * DAY), body: JSON.stringify({ self_manage: true, review_asks: true }) }],
    presence_appointments: [{ id: APPT, site_id: x.SITE, slot_start: iso(T - DAY), timezone: 'America/Los_Angeles', status: 'completed', canceled_at: null, customer_name: 'Kim Vale', customer_email: KIM, created_at: iso(T - 9 * DAY) }],
  }), T);
  const after = { project: () => L.runReviewRequests(20), booking: () => BR.runBookingReviewAsks(20, T) }, marks = { project: /^reviewask:/, booking: /^bookreview/ };
  for (const [what, run] of Object.entries(after)) {
    for (const [name, people, goes] of [
      ['on the list', (x) => [contact(x, 1)], true], ['nobody on the list has that address', () => [], true],
      ['taken off the list', (x) => [contact(x, 1, OFF)], false], ['taken off, written with other capitals', (x) => [contact(x, 1, { ...OFF, email: 'Kim@Harbor.example' })], false],
      ['taken off, and on it again since', (x) => [contact(x, 1, OFF), contact(x, 2)], true], ['merged into another record', (x) => [contact(x, 1, { ...OFF, merged_into: '60000000-0000-4000-8000-000000000002' }), contact(x, 2, { email: 'kim@home.example' })], true],
      ['taken off another business’s list', (x) => [contact(x, 1, { ...OFF, site_id: '90000000-0000-4000-8000-000000000001' })], true],
    ]) {
      seed(people); await quiet(run);
      ok(`D1 a review after a ${what}, ${name}: ${goes ? 'asked, once' : 'not asked, and nothing is noted as asked'}`, mail.length === (goes ? 1 : 0) && (lines(marks[what]).length > 0) === goes, [mail.length, lines(marks[what])]);
    }
    const x = seed((q) => [contact(q, 1, OFF)]); await quiet(run); rows('presence_contacts')[0].deleted_at = null; await quiet(run); await quiet(run);
    ok(`D2 a review after a ${what}: brought back in time, they are asked, once`, mail.length === 1 && !!x, mail.length);
    seed((q) => [contact(q, 1)]); fault({ has: 'presence_contacts?', times: 9 }); await quiet(run);
    const held = !mail.length && !lines(marks[what]).length; calm(); await quiet(run);
    ok(`D3 a review after a ${what}: the list can’t be read, so nobody is asked now, and the next round asks`, held && mail.length === 1, [held, mail.length]);
  }
  // a customer with other addresses: the company's own on their record, and the people they had here
  seed((x) => [contact(x, 1, { email: 'old@harbor.example', ...OFF })]); await quiet(after.project);
  ok('D4 no record has the address, and everybody of that customer is off the list: not asked', !mail.length, mail.length);
  seed((x) => [contact(x, 1, { email: 'old@harbor.example', ...OFF }), contact(x, 2, { email: 'new@harbor.example' })]); await quiet(after.project);
  ok('D4 …with somebody of theirs still on it: asked', mail.length === 1, mail.length);
}
done();
