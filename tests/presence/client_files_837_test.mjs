// ── Builder 837 (first part): a file a client sends shows in the studio's Inbox conversation and in Needs you ──
//   deno run --allow-read --allow-env --allow-net tests/presence/client_files_837_test.mjs
// The conversation the Inbox and a customer's record open never read the client's files, and Home said only
// "sent you a file". Now each file is a line in the conversation, "The client sent a file: menu.pdf", that opens
// it in Files; Home's row names it and, when only files wait, opens it; and it clears the way a client's message
// does, when the studio writes back. Runs the real handlers over the in-memory PostgREST. Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const AG = uuid('a'), STUDIO = uuid('1'), STUDIO_CLIENT = uuid('2'), U = uuid('3'), C1_SITE = uuid('4'), C1 = uuid('5'), P1 = uuid('6');
const M1 = uuid('7'), M2 = uuid('8'), M3 = uuid('9');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
const AGR = await import('../../supabase/functions/presence/agency/routes.ts');
const CRM = await import('../../supabase/functions/presence/routes/crm.ts');
const { askWords } = await import('../../supabase/functions/presence/agency/needs_you.ts');
const { mapConversationItem } = await import('../../supabase/functions/presence/crm/activity.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const studio = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const member = { agency_id: AG, member_id: uuid('b'), email: 'owner@studio.test', role: 'owner', agency_name: 'Test Studio', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} };
const req = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { headers: { 'x-dds-user-jwt': 'jwt-owner' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const NOW = '2026-12-21T20:00:00.000Z';
const ago = (min) => new Date(Date.parse(NOW) - min * 60_000).toISOString();
let n = 0;
const file = (title, min, media) => ({ id: `0fffffff-0000-4000-8000-${String(++n).padStart(12, '0')}`, project_id: P1, site_id: STUDIO, kind: 'client_upload', detail: { from: 'client', title, ...(media ? { media_id: media } : {}) }, actor: 'u', actor_kind: 'client', client_visible: true, created_at: ago(min) });
const message = (from, min) => ({ id: `0eeeeeee-0000-4000-8000-${String(++n).padStart(12, '0')}`, project_id: P1, site_id: STUDIO, kind: 'message', detail: from === 'client' ? { from: 'client' } : {}, actor: 'u', actor_kind: from === 'client' ? 'client' : 'staff', client_visible: true, created_at: ago(min) });
const world = (events) => ({
  presence_sites: [studio, { id: C1_SITE, client_id: C1, status: 'live', edition: 'presence' }],
  clients: [{ id: STUDIO_CLIENT, name: 'Test Studio', email: 'owner@studio.test', contact_email: null, contact_id: null, deleted_at: null }, { id: C1, name: 'Jordan Ellis', email: 'jordan@example.com', contact_email: null, contact_id: null, deleted_at: null }],
  presence_agency_members: [{ id: member.member_id, agency_id: AG, user_id: U, email: 'owner@studio.test', role: 'owner', status: 'active' }],
  presence_agencies: [{ id: AG, name: 'Test Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
  presence_agency_clients: [{ site_id: C1_SITE, agency_id: AG, status: 'active', tags: [], owner_email: 'jordan@example.com' }],
  presence_service_links: [{ project_id: P1, agency_site_id: STUDIO, customer_client_id: C1, customer_site_id: C1_SITE, status: 'active', created_at: ago(99999) }],
  presence_projects: [{ id: P1, site_id: STUDIO, name: 'New website', client_id: C1, status: 'active', client_visible: true, deleted_at: null }],
  presence_project_events: events,
});
const conversation = async () => (await res(await CRM.handleCrmActivity(req(`/crm/activity?client_id=${C1}`), 'jwt-owner', studio, owner, cors))).body?.data?.items || [];
const homeRow = async () => {
  AGR.forgetKeptNeeds();
  const p = await AGR.computeStudioNeeds(member, owner, 'jwt-owner', NOW, { fresh: true });
  const rows = p.rows || p.needs_you || p.items || [];
  return rows.find((r) => r.kind === 'message') || null;
};

// ═══ 1. the words: what the client sent, with each file named ═══
{
  const w = (a) => askWords(a, [], {});
  ok('one file is named', w({ files: 1, sent_files: [{ title: 'menu.pdf' }] }) === 'sent you “menu.pdf”', w({ files: 1, sent_files: [{ title: 'menu.pdf' }] }));
  ok('a message and a file: both, the file named', w({ messages: 1, files: 1, sent_files: [{ title: 'menu.pdf' }] }) === 'sent you a message and “menu.pdf”');
  ok('three files: the newest two by name, then how many more', w({ files: 3, sent_files: [{ title: 'c.png' }, { title: 'b.png' }, { title: 'a.png' }] }) === 'sent you “c.png”, “b.png” and 1 more file', w({ files: 3, sent_files: [{ title: 'c.png' }, { title: 'b.png' }, { title: 'a.png' }] }));
  ok('a file whose name isn\'t known still reads as a file', w({ messages: 2, files: 1 }) === 'sent you 2 messages and a file');
}

// ═══ 2. the conversation: the file is a line that opens it ═══
{
  db.reset(world([message('client', 200), file('menu.pdf', 120, M1), file('old-logo.png', 5000)]));
  const items = await conversation();
  const lines = items.filter((i) => i.kind === 'client_file');
  const menu = lines.find((i) => /menu\.pdf/.test(i.title)), old = lines.find((i) => /old-logo\.png/.test(i.title));
  ok('each file the client sent is a line in the conversation, naming it', lines.length === 2 && menu?.title === 'The client sent a file: menu.pdf', JSON.stringify(items.map((i) => [i.kind, i.title])));
  ok('the line opens that file in Files', menu?.href === `/files.html?focus=${M1}`, String(menu?.href));
  ok('a file sent before its id was kept opens its project, where the file is', old?.href === `/projects.html?project=${P1}`, String(old?.href));
  ok('it sits with the messages, not with the website updates the record folds away', menu?.type === 'message' && menu?.at === ago(120));
  ok('the thin fallback says the same', mapConversationItem({ id: 'x', kind: 'client_file', from: 'client', subject: 'menu.pdf', media_id: M1, project_id: P1, created_at: ago(1) })?.title === 'The client sent a file: menu.pdf');
}

// ═══ 3. Home: Needs you names the client and the file, and the line opens it ═══
{
  db.reset(world([file('menu.pdf', 120, M1)]));
  let row = await homeRow();
  ok('Home says who sent which file', row?.name === 'Jordan Ellis' && row?.what === 'sent you “menu.pdf”', JSON.stringify(row));
  ok('…and the row opens the file', row?.href === `/files.html?focus=${M1}` && row?.verb === 'Open', JSON.stringify([row?.href, row?.verb]));
  ok('…counted as one thing waiting', row?.waiting === 1, String(row?.waiting));
  db.reset(world([message('client', 200), file('menu.pdf', 120, M1)]));
  row = await homeRow();
  ok('with a message waiting too, the row opens the conversation, which has both', row?.what === 'sent you a message and “menu.pdf”' && row?.verb === 'Reply' && /tab=messages/.test(String(row?.href)), JSON.stringify(row));
  // Home keeps one row a client: a file on one project never hides the message waiting on another behind the file
  const P2 = uuid('c');
  const two = world([file('menu.pdf', 60, M1), { ...message('client', 200), project_id: P2 }]);
  two.presence_projects.push({ ...two.presence_projects[0], id: P2, name: 'Menu refresh' });
  two.presence_service_links.push({ ...two.presence_service_links[0], project_id: P2 });
  two.presence_project_messages = [{ id: uuid('d'), project_id: P2, site_id: STUDIO, audience: 'client', body: 'Can we add a lunch menu?', author_kind: 'client', deleted_at: null, created_at: ago(200) }];
  db.reset(two);
  row = await homeRow();
  const both = (await conversation()).map((i) => i.kind);
  ok('a file on one project and a message on another: the row opens the conversation, which has both', row?.verb === 'Reply' && /tab=messages/.test(String(row?.href)) && both.includes('message') && both.includes('client_file'), JSON.stringify([row?.verb, row?.href, both]));
  // the live check's own shape: six files on a project already archived, and no word from the studio since
  const six = world(['a.jpg', 'b.jpg', 'c.jpg', 'd.docx', 'e.heic', 'f.txt'].map((t, i) => file(t, 60 - i * 5, i === 5 ? M2 : null)));
  six.presence_projects[0].status = 'archived';
  db.reset(six);
  row = await homeRow();
  ok('six files on an archived project still show, the newest two by name', row?.name === 'Jordan Ellis' && row?.what === 'sent you “f.txt”, “e.heic” and 4 more files' && row?.waiting === 6 && row?.verb === 'Reply', JSON.stringify(row));
}

// ═══ 4. it clears as a client's message does ═══
{
  db.reset(world([file('menu.pdf', 120, M1), message('studio', 60)]));
  ok('once the studio writes back, the file no longer waits on Home', (await homeRow()) === null);
  ok('…and stays in the conversation as what happened', (await conversation()).some((i) => i.kind === 'client_file'));
  db.reset(world([file('menu.pdf', 120, M1), message('studio', 180)]));
  ok('a studio message from before the file doesn\'t clear it', (await homeRow())?.what === 'sent you “menu.pdf”');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
