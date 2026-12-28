// ── Start building saves a customer under a name of their own (sales item 495, Dec 27 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/convert_name_495_test.mjs
// A deal's title is the studio's own label ("Pine Street, cheap"). With nobody on the deal it became the
// customer's name, which they read at the top of their portal and in the email that invites them to it. And
// when the deal's person couldn't be read, that counted as nobody: a customer the studio had already was saved a
// second time, under the title. The real routes against the in-memory PostgREST. Made-up names only.
import { fresh, H, A, row, db, net, req, ok, done, quiet, rid, SITE_A, CUST, SOLO, CLIENT_A, DEAL_NEW, PERSON, T0, T1 } from './harbor_world.mjs';

const PRIVATE = 'Pine Street, cheap';
const contract = (extra = {}) => ({ id: rid('3', 1), site_id: SITE_A, deal_id: DEAL_NEW, title: 'Agreement', body: '', status: 'signed', signer_name: 'Nora Pine', signer_email: 'nora@pine.example', signed_at: T1, created_at: T0, deleted_at: null, ...extra });
const accepted = (extra = {}) => ({ id: rid('4', 1), site_id: SITE_A, deal_id: DEAL_NEW, title: 'Proposal', status: 'accepted', page: null, line_items: [], decided_name: 'Nora Pine', decided_at: T1, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
let had = [];
/** The deal under its private title, with nobody on it unless `setUp` says otherwise. */
const begin = (setUp) => { fresh(); db.tables.presence_connect_requests = []; Object.assign(row('presence_deals', DEAL_NEW), { title: PRIVATE, contact_id: null }); if (setUp) setUp(); had = db.tables.clients.map((c) => c.id); };
const press = (b = {}) => H.convert(DEAL_NEW, b).catch((e) => { if (e?.name === 'ReadFailed') return { status: 502, body: { error: 'read_failed' }, text: e.message }; throw e; });
const made = () => db.tables.clients.filter((c) => !had.includes(c.id));
const project = () => db.tables.presence_projects.find((p) => p.deal_id === DEAL_NEW);
const them = (id) => JSON.stringify({ c: db.tables.clients.filter((c) => c.id === id), p: db.tables.presence_projects, e: db.tables.presence_project_events, n: db.tables.presence_connect_requests, m: net.emails });
/** Nothing was saved, and the deal can be started again at once. */
const untouched = () => made().length === 0 && !project() && !row('presence_deals', DEAL_NEW).converted_at && !row('presence_deals', DEAL_NEW).converted_client_id;

// ═══ who they are is on the deal ═══
begin(() => { row('presence_deals', DEAL_NEW).contact_id = PERSON; });
{
  const r = await press();
  ok('the deal’s person: saved under their business, as before', r.status === 200 && made()[0]?.name === 'Pine Street Books' && r.body.data.name === 'Pine Street Books', JSON.stringify([r.body, made()]));
  begin(() => { row('presence_deals', DEAL_NEW).contact_id = PERSON; row('presence_contacts', PERSON).company = ''; });
  await press();
  ok('…with no business: under their own name', made()[0]?.name === 'Nora Pine', JSON.stringify(made()));
}

// ═══ nobody is on it: a name they gave themselves ═══
begin(() => { db.tables.presence_contracts = [contract()]; });
{
  const r = await press();
  ok('nobody on the deal, and an agreement they signed: saved under the name they signed with', r.status === 200 && made()[0]?.name === 'Nora Pine' && r.body.data.name === 'Nora Pine', JSON.stringify([r.body, made()]));
  ok('…and the deal’s title is nowhere they read', !them(made()[0]?.id).includes(PRIVATE) && project()?.name === 'Nora Pine', them(made()[0]?.id).slice(0, 300));
  begin(() => { db.tables.presence_contracts = [contract({ status: 'sent', signer_name: null, signed_at: null })]; db.tables.presence_proposals = [accepted()]; });
  await press();
  ok('…or the name they said yes to the proposal with', made()[0]?.name === 'Nora Pine', JSON.stringify(made()));
  begin(() => { Object.assign(row('presence_contacts', PERSON), { name: '', company: '' }); row('presence_deals', DEAL_NEW).contact_id = PERSON; db.tables.presence_contracts = [contract({ signer_name: 'N. Pine' })]; });
  await press();
  ok('a person on the deal with no name: the name they signed with too', made()[0]?.name === 'N. Pine', JSON.stringify(made()));
  begin(() => { Object.assign(row('presence_contacts', PERSON), { name: '', company: '' }); row('presence_deals', DEAL_NEW).contact_id = PERSON; });
  await press();
  ok('…or their email, when that is all there is', made()[0]?.name === 'nora@pine.example', JSON.stringify(made()));
}

// ═══ no name anywhere: it asks, and saves nothing until it is told ═══
begin();
{
  const r = await press();
  ok('nobody on it and nothing signed: it asks who they are', r.status === 422 && r.body?.error === 'needs_name' && String(r.body?.message || '').length > 20 && r.body.message.length < 160, r.text);
  ok('…and nothing was saved, so the next press goes through', untouched(), JSON.stringify(row('presence_deals', DEAL_NEW)));
  const blank = await press({ name: '   ' });
  ok('…a name of spaces is no name', blank.status === 422 && untouched(), blank.text);
  const told = await press({ name: ' Pine Street Books ' });
  ok('…told their name, it saves them under it', told.status === 200 && made().length === 1 && made()[0].name === 'Pine Street Books' && told.body.data.name === 'Pine Street Books', JSON.stringify([told.body, made()]));
  ok('…with their project, called the same', project()?.name === 'Pine Street Books', project()?.name);
  begin(() => { row('presence_deals', DEAL_NEW).title = 'Pine Street Books'; });
  await press({ name: 'Pine Street Books' });
  ok('…also when the deal is titled with that very name', made()[0]?.name === 'Pine Street Books' && project()?.name === 'Pine Street Books', JSON.stringify([made(), project()?.name]));
}

// ═══ a person who is a customer already ═══
begin(() => { row('presence_deals', DEAL_NEW).contact_id = PERSON; Object.assign(row('presence_contacts', PERSON), { client_id: CUST }); });
{
  const r = await press({ name: 'Somebody Else' });
  ok('somebody who is a customer already stays under the name they have', r.status === 200 && r.body.data.client_id === CUST && made().length === 0 && row('clients', CUST).name === 'Harbor Bakery' && r.body.data.name === undefined, JSON.stringify([r.body, made()]));
}

// ═══ what couldn't be read is never "nobody" ═══
for (const [what, part, setUp] of [
  ['the deal’s person', '/presence_contacts?id=eq.', () => { row('presence_deals', DEAL_NEW).contact_id = PERSON; row('presence_contacts', PERSON).client_id = CUST; }],
  ['the agreement', '/presence_contracts?deal_id=eq.', () => { db.tables.presence_contracts = [contract()]; }],
  ['the proposals', '/presence_proposals?deal_id=eq.', () => { db.tables.presence_proposals = [accepted()]; }],
]) {
  begin(setUp);
  let hit = 0; net.failWhen = (m, u) => m === 'GET' && u.includes(part) && ++hit > 0;
  const r = await press();
  ok(`${what} couldn’t be read: it stops, saves nobody, and the deal isn’t held`, hit > 0 && r.status === 502 && untouched(), JSON.stringify([hit, r.status, made()]));
  net.failWhen = null;
  const again = await press();
  ok('…and pressed again, it goes through', again.status === 200 && (what === 'the deal’s person' ? again.body.data.client_id === CUST && made().length === 0 : made()[0]?.name === 'Nora Pine'), JSON.stringify([again.body, made()]));
}
done('A CUSTOMER’S OWN NAME AT START BUILDING (sales item 495)');
