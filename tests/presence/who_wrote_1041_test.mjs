// ── Builder item 1041: a studio's own words aren't the client's (Dec 27 2026) ──
// A message holds the kind of sign-in that wrote it, and a studio's owner, a teammate and a customer all have the same
// one. So when an owner or a teammate who isn't platform staff answered, the customer's record said "The client sent a
// message", the Inbox and the project page said Client, and the request stayed under Needs reply. Runs the real doors
// on a made-up studio (harbor_world.mjs). Made-up names.
import { A, C, CUST, H, R, RUN, SITE_A, SITE_C, W, as, call, cors, db, done, fresh, missing, mod, net, ok, quiet, req, rid, row, theirs, uuid } from './harbor_world.mjs';
const SI = await mod('routes/service_intake.ts');
const { replySide, sidesFrom, messageSide } = await mod('lib/message_side.ts').catch(() => ({ replySide: missing, sidesFrom: missing, messageSide: missing }));

const ASK = rid('4', 1041), IVY = uuid('6');
const support = (over = {}) => ({ id: ASK, site_id: SITE_A, project_id: null, client_id: CUST, subject: 'The form', body: 'It doesn’t send.', status: 'open', priority: 'normal', requester: IVY, requester_kind: 'client', assigned_to: null, created_at: '2026-11-01T18:00:00Z', updated_at: '2026-11-01T18:00:00Z', resolved_at: null, deleted_at: null, ...over });
const start = () => { fresh(); db.tables.presence_support_requests.push(support()); };
const reply = (b) => quiet(() => call(SI.handleSupportMessage(req('POST', `/support/${ASK}/messages`, { body: b }), 'jwt-a', A().site, A().principal, ASK, cors)));
const one = () => quiet(() => call(SI.handleSupportOne(req('GET', `/support/${ASK}`), 'jwt-a', A().site, A().principal, ASK, cors)));
const record = async () => (await quiet(() => call(R.handleCrmMessages(req('GET', `/crm/messages?client_id=${CUST}`), 'jwt-a', A().site, A().principal, cors)))).body?.data?.items || [];
const history = async () => (await quiet(() => call(R.handleCrmActivity(req('GET', `/crm/activity?client_id=${CUST}`), 'jwt-a', A().site, A().principal, cors)))).body?.data?.items || [];
const said = (list, words) => list.find((i) => String(i.body || '').includes(words)) || {};

start();
ok('the owner’s sign-in is the same kind as a customer’s', A().principal.kind === 'client');
await quiet(() => H.say(A(), RUN, { body: 'The photos are in.', audience: 'client' }));
await quiet(() => theirs(SITE_C).write(RUN));
ok('their record: the owner’s message is the studio’s, and the customer’s is theirs', said(await record(), 'The photos are in.').from === 'studio' && said(await record(), 'Hello').from === 'client', JSON.stringify((await record()).filter((i) => i.kind === 'message')));
ok('…and its history says so', said(await history(), 'The photos are in.').title === 'You sent a message' && said(await history(), 'Hello').title === 'The client sent a message', JSON.stringify((await history()).filter((i) => i.kind === 'message').map((i) => i.title)));
let r = await quiet(() => call(C.handleMessages(req('GET', `/projects/${RUN}/messages`), 'jwt-a', A().site, A().principal, RUN, cors)));
ok('…and the project page is told', said(r.body.data, 'The photos are in.').from === 'studio' && said(r.body.data, 'Hello').from === 'client', JSON.stringify(r.body.data));
{ const by = uuid('f'), id = rid('2', 1041);   // a teammate, with a sign-in of their own
  db.tables.presence_project_messages.push({ id, site_id: SITE_A, project_id: RUN, audience: 'client', body: 'Dana here, with the menu.', author: by, author_kind: 'client', attachment_media_id: null, created_at: '2026-12-22T19:00:00Z', deleted_at: null });
  db.tables.presence_project_events.push({ id: rid('9', 1041), site_id: SITE_A, project_id: RUN, kind: 'message', actor: by, actor_kind: 'client', client_visible: true, detail: { from: 'studio', message_id: id }, created_at: '2026-12-22T19:00:00Z' }); }
ok('a teammate’s message is the studio’s, and not said to be the reader’s own', said(await record(), 'Dana here').from === 'studio' && said(await history(), 'Dana here').title === 'Your studio sent a message', said(await history(), 'Dana here').title);
net.failWhen = (_m, u) => /presence_project_events/.test(u) && /message/.test(u);
ok('when the events can’t be read, the reader’s own words are still theirs', said(await record(), 'The photos are in.').from === 'studio' && said(await record(), 'Hello').from === 'client');
net.failWhen = null;

// a request and its replies
const feed = async () => ((await quiet(() => W.buildPortalFeed('jwt-a', A().site, A().principal))) || {});
const wants = async () => (((await feed()).client_messages || []).find((x) => x.type === 'support' && String(x.id) === ASK) || {}).needs_reply;
ok('a request nobody answered needs a reply', (await wants()) === true, JSON.stringify((await feed()).client_messages));
r = await reply('Fixed it for you.');
ok('the owner’s answer in a request is the studio’s, on the record', said(await record(), 'Fixed it for you.').from === 'studio', JSON.stringify(said(await record(), 'Fixed it for you.')));
ok('…in its history', said(await history(), 'Fixed it for you.').title === 'You replied', said(await history(), 'Fixed it for you.').title);
ok('…and in the Inbox', said((await one()).body?.data?.messages || [], 'Fixed it for you.').from === 'studio', JSON.stringify((await one()).body?.data?.messages));
ok('…so it no longer needs a reply', (await wants()) === false, JSON.stringify(await wants()));
db.tables.presence_support_messages.push({ id: rid('4', 2), site_id: SITE_A, request_id: ASK, body: 'It broke again.', author: IVY, author_kind: 'client', attachment_media_id: null, created_at: '2026-12-22T20:30:00Z', deleted_at: null });
ok('the customer’s next words are theirs, and it needs a reply again', said(await record(), 'It broke again.').from === 'client' && said((await one()).body.data.messages, 'It broke again.').from === 'client' && (await wants()) === true, JSON.stringify(said(await record(), 'It broke again.')));

// the rule by itself
ok('platform staff are the studio, whoever asked', replySide({ author: 'x', author_kind: 'staff' }, 'x') === 'studio');
ok('a reply with no writer kept, or only a name, reads as it did', replySide({ author_kind: 'client' }, IVY) === 'client' && replySide({ author: IVY, author_kind: 'client' }, '') === 'client' && replySide({ author: 'Ivy Moss', author_kind: 'client' }, IVY) === 'client');
ok('an address in other capitals is the same person', replySide({ author: 'Ivy@Harbor.example', author_kind: 'client' }, 'ivy@harbor.example') === 'client' && replySide({ author: 'dana@studio-a.example', author_kind: 'client' }, 'ivy@harbor.example') === 'studio');
ok('a message whose event says nothing falls back to the kind', messageSide({ id: '1', author_kind: 'client' }, sidesFrom?.([{ detail: { message_id: '1' } }]) || new Map()) === 'client' && messageSide({ id: '1', author_kind: 'operator' }, new Map()) === 'studio');

done('WHO WROTE IT (builder item 1041)');
