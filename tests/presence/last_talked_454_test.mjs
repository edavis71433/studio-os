// ── Sales item 454: a private note isn't talking to them (Dec 27 2026) ──
// On a new made-up deal nobody had contacted, one entry of the kind Note turned "Last talked" to today and "Last
// contacted today" on the deal, and the first job on a new enquiry, to write back, went away. The record page's own
// rule says a note isn't talking; the server's days count calls, emails and meetings only now, everywhere they are read.
// Runs the real doors on a made-up studio (harbor_world.mjs). Made-up names.
import { A, DEAL_NEW, PERSON, S, call, cors, db, done, fresh, mod, ok, quiet, req, rid, row } from './harbor_world.mjs';
const D = await mod('crm/deal_activity.ts'), LF = await mod('lib/list_filters.ts'), T = await mod('routes/todos.ts');

fresh();
const at = (n) => `2026-12-${String(n).padStart(2, '0')}T20:00:00.000Z`;
const log = (kind, day, extra = {}) => ({ id: rid('9', 100 + day), site_id: A().site.id, deal_id: DEAL_NEW, kind: 'note', actor: 'owner@studio-a.example', actor_kind: 'client', detail: { activity_kind: kind, body: 'Words', occurred_at: at(day) }, created_at: at(day), ...extra });
ok('a note alone is no day you talked', D.lastContactedAt([log('note', 20)]) === null);
ok('a newer note doesn’t move the day of the last call', D.lastContactedAt([log('note', 20), log('call', 12)]) === at(12));
ok('a call, an email and a meeting each count', ['call', 'email', 'meeting'].every((k) => D.lastContactedAt([log(k, 9)]) === at(9)));

const SUB = rid('1', 454);
const lead = () => { fresh(); Object.assign(row('presence_deals', DEAL_NEW), { stage: 'lead', source: 'form', source_submission_id: SUB }); db.tables.presence_form_submissions.push({ id: SUB, site_id: A().site.id, status: 'new', fields: {}, created_at: at(19) }); };
const write = (kind, body = 'Words for me') => quiet(() => call(S.handleSalesDealActivity(req('POST', `/sales/deals/${DEAL_NEW}/activity`, { kind, body }), A().site, A().principal, DEAL_NEW, cors)));
const open = async () => (await quiet(() => call(S.handleSalesDeal(req('GET', `/sales/deals/${DEAL_NEW}`), A().site, A().principal, DEAL_NEW, cors)))).body?.data || {};
const card = async () => ((await quiet(() => call(S.handleSalesDeals(req('GET', '/sales/deals'), A().site, A().principal, cors)))).body?.data || []).find((d) => d.id === DEAL_NEW) || {};

lead();
const first = await open();
ok('a new enquiry nobody answered asks to write back', first.last_contacted_at === null && /reply|write back/i.test(first.next_job?.title || ''), JSON.stringify(first.next_job));
let r = await write('note');
ok('a note saved on it answers with no day they were talked to', r.status === 201 && !!r.body.data.item && !r.body.data.last_contacted_at, r.text);
const noted = await open();
ok('…the deal still says nobody has been in touch, and still asks to write back', noted.last_contacted_at === null && noted.next_job?.title === first.next_job?.title, JSON.stringify([noted.last_contacted_at, noted.next_job?.title]));
ok('…and the note is in its history all the same', (noted.timeline || []).some((t) => t.text === 'Words for me'));
ok('…and its card in the list says the same', (await card()).last_contacted_at === null, JSON.stringify((await card()).last_contacted_at));
r = await write('call');
ok('a call logged after it answers with its day', r.status === 201 && !!r.body.data.last_contacted_at, r.text);
ok('…on the deal and on its card', !!(await open()).last_contacted_at && !!(await card()).last_contacted_at);

// someone with no deal: the same answer from their own record
fresh();
const theirs = (kind) => quiet(() => call(T.handlePeopleActivity(req('POST', '/sales/people/activity', { kind, body: 'Words', contact_id: PERSON }), A().site, A().principal, cors)));
r = await theirs('note');
ok('a note on a person with no deal answers with no day either', r.status === 201 && !r.body.data.last_contacted_at, r.text);
r = await theirs('meeting');
ok('…a meeting does', r.status === 201 && !!r.body.data.last_contacted_at, r.text);

// "Not contacted in 30 days", on Contacts
ok('a note doesn’t take somebody off Not contacted in 30 days', LF.contactedContactIds([log('note', 20)], new Map([[DEAL_NEW, PERSON]]), at(1)).size === 0 && LF.contactedContactIds([log('email', 20)], new Map([[DEAL_NEW, PERSON]]), at(1)).size === 1);
const quietPeople = async () => ((await quiet(() => call(S.handleSalesContacts(req('GET', '/sales/contacts?quiet=30'), A().site, A().principal, cors)))).body?.data || []).map((c) => c.id);
const personLog = (kind) => ({ id: rid('9', 300), site_id: A().site.id, contact_id: PERSON, client_id: null, kind, body: 'Words', occurred_at: at(20), via: '', actor: 'x', actor_kind: 'client', deleted_at: null, created_at: at(20) });
fresh(); db.tables.presence_person_events.push(personLog('note'));
ok('…nor does one kept on the person', (await quietPeople()).includes(PERSON), JSON.stringify(await quietPeople()));
fresh(); db.tables.presence_person_events.push(personLog('call'));
ok('…a call does', (await quietPeople()).length > 0 && !(await quietPeople()).includes(PERSON), JSON.stringify(await quietPeople()));

done('A NOTE ISN’T TALKING TO THEM (sales item 454)');
