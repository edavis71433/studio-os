// ── "Your own late save" means this tab's (sixth full review, Dec 13 2026, report 01 finding 7) ──
// After the editor stopped a save at its time limit, it read the newest change to the draft and took
// it for its own when the same PERSON made it. With the editor open on a laptop and a phone, the
// laptop took the phone's change for its late save, and its next save wrote its whole page list
// over it. Each editor tab now names itself (x-dds-tab, a short plain name); presence/index.ts
// stamps it on the request, lib/provenance.ts keeps it with each draft change, and GET
// /changes?who=1 answers "mine" only for that tab's own change. The page sends the name only once
// /changes says the server reads it (tabs: true): a page newer than its server must never send a
// header the server's door refuses. The page's half is tests/e2e/editor-fixes-dec-13.spec.ts.
//   deno run --allow-read --allow-env --allow-net tests/presence/save_tabs_dec_13_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), ME = uuid('3'), OTHER = uuid('4');
const db = installFakePostgrest();
const { writeChangeEvent } = await import('../../supabase/functions/presence/lib/provenance.ts');
const R = await import('../../supabase/functions/presence/routes/room.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const read = (p) => Deno.readTextFileSync(new URL('../../' + p, import.meta.url));
const owner = (tab) => ({ kind: 'client', userId: ME, email: 'owner@example.com', jwt: 'j', requestId: 't', ...(tab ? { tab } : {}) });

// ═══ 1. each draft change keeps the tab that made it ═══
{
  db.reset({ presence_change_events: [] });
  await writeChangeEvent({ siteId: SITE, entityType: 'settings', action: 'update', summary: 'Changed the page sections', principal: owner('laptop1'), fields: ['blocks'] });
  await writeChangeEvent({ siteId: SITE, entityType: 'identity', action: 'update', summary: 'Changed the tagline', principal: owner(null) });
  const [a, b] = db.tables.presence_change_events;
  ok('a change made by a named tab keeps its name beside the fields', JSON.stringify(a?.detail) === JSON.stringify({ fields: ['blocks'], tab: 'laptop1' }), JSON.stringify(a?.detail));
  ok('a change from a page that names no tab is kept as before', JSON.stringify(b?.detail) === '{}', JSON.stringify(b?.detail));
}

// ═══ 2. "mine" is this tab's, when the caller names its tab ═══
{
  const ev = (actor, tab, at) => ({ id: crypto.randomUUID(), site_id: SITE, entity_type: 'settings', entity_id: null, action: 'update', summary: 'Changed the page sections', actor_user_id: actor, actor_kind: 'client', provenance: 'human', detail: tab ? { fields: ['blocks'], tab } : { fields: ['blocks'] }, created_at: at });
  const newest = async (events, tab) => { db.reset({ presence_change_events: events }); return R.newestDraftChange(SITE, ME, tab); };
  ok('the laptop’s own late save is its own', (await newest([ev(ME, 'laptop1', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === true);
  ok('the same person’s change on the phone is not the laptop’s', (await newest([ev(ME, 'phone22', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('a change with no tab’s name (an older page, the scheduler) is not this tab’s', (await newest([ev(ME, null, '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('the newest change counts, not an older one of this tab’s', (await newest([ev(ME, 'laptop1', '2026-12-13T09:00:00Z'), ev(ME, 'phone22', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('someone else’s change is never mine, whatever its tab', (await newest([ev(OTHER, 'laptop1', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('a page that names no tab is answered as before: the same person', (await newest([ev(ME, 'phone22', '2026-12-13T10:00:00Z')], null))?.mine === true);
}

// ═══ 3. the server stamps the name, lets it through its door, and says it reads it ═══
{
  const index = read('supabase/functions/presence/index.ts');
  ok('the request is stamped with the tab only when it is a short plain name', /const tab = req\.headers\.get\('x-dds-tab'\) \|\| ''; if \(\/\^\[a-z0-9\]\{6,16\}\$\/\.test\(tab\)\) principal\.tab = tab;/.test(index));
  ok('…after the seat is worked out, beside the scope and the member', index.indexOf("principal.tab = tab") > index.indexOf('if (seat.scope) principal.scope'));
  const cors = read('supabase/functions/_shared/cors.ts');
  ok('the browser may send the tab’s name', /if-match, x-dds-tab, x-region/.test(cors));
  const room = read('supabase/functions/presence/routes/room.ts');
  ok('the changes read says the server reads tab names, and asks by the caller’s tab', /tabs: true,/.test(room) && /newestDraftChange\(site\.id, opts\.principal\.userId, opts\.principal\.tab \|\| null\)/.test(room));
  const core = read('presence-core.js');
  ok('the page sends the name only once the server has said it reads it', /\.\.\.\(TAB_OK \? \{ "x-dds-tab": TAB_ID \} : \{\}\)/.test(core) && /if \(d && d\.tabs === true\) TAB_OK = true;/.test(core));
}

console.log(`\nsave_tabs_dec_13_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
