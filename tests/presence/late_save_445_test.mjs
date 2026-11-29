// ── After a save stopped at the time limit, whose is the newest change? (builder item 445) ──
// The editor stops a quick save after 20 seconds, but the save may still have landed. Its next
// write then named the version from before it and was refused as "changed by your studio" on
// the owner's own laptop. Now, once after such a timeout, the editor reads GET /changes?who=1:
// the version, and whether the newest change to the draft is the caller's own. Only then does it
// take that version (presence-core.js readAfterTimeout; the browser half is
// tests/e2e/lost-words-nov-29.spec.ts). The answer never carries anyone's name or id.
//   deno run --allow-read --allow-env --allow-net tests/presence/late_save_445_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({});
const { handleChanges, newestDraftChange } = await import('../../supabase/functions/presence/routes/room.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };
const SITE = '11111111-1111-4111-8111-111111111111';
const OWNER = '55555555-5555-4555-8555-555555555555', STUDIO = '66666666-6666-4666-8666-666666666666';
const site = () => ({ id: SITE, status: 'ready', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', netlify_site_id: null, custom_domain: null, last_published_at: null });
const body = async (r) => { try { return await r.json(); } catch { return null; } };
const event = (actor, at, entity_type = 'settings') => ({ id: crypto.randomUUID(), site_id: SITE, entity_type, entity_id: null, action: 'update', summary: 'Edited the page sections', actor_user_id: actor, actor_kind: actor === OWNER ? 'client' : 'staff', created_at: at });
const OWNER_P = { kind: 'client', userId: OWNER, email: 'owner@example.com' };

db.tables.presence_identity = [{ site_id: SITE, business_name: 'Test Bakery' }];
db.tables.presence_change_events = [event(STUDIO, '2026-11-29T09:00:00Z'), event(OWNER, '2026-11-29T10:00:00Z')];

{
  const plain = await body(await handleChanges(site(), {}));
  ok('a plain read is as before: no word on who changed what', !!plain?.data && !('last_change' in plain.data) && typeof plain.data.draft_hash === 'string', JSON.stringify(Object.keys(plain?.data || {})));
  const asked = await body(await handleChanges(site(), {}, { principal: OWNER_P, who: true }));
  ok('asked after a timeout: the newest change is the owner’s own late save', asked?.data?.last_change?.mine === true && asked.data.last_change.actor_kind === 'client', JSON.stringify(asked?.data?.last_change));
  ok('…with the version beside it, and never an id', asked.data.draft_hash === plain.data.draft_hash && !JSON.stringify(asked.data.last_change).includes(OWNER));
}

{
  db.tables.presence_change_events.push(event(STUDIO, '2026-11-29T10:05:00Z'));
  const n = await newestDraftChange(SITE, OWNER);
  ok('someone else changed it since: not the caller’s, so the version isn’t taken', n?.mine === false && n.actor_kind === 'staff', JSON.stringify(n));
  // a line that moves no draft (a checkpoint, the preview's link) doesn't count as the newest change
  db.tables.presence_change_events.push({ ...event(OWNER, '2026-11-29T10:10:00Z'), entity_type: 'launch' });
  const m = await newestDraftChange(SITE, OWNER);
  ok('a line that moves no draft is passed over', m?.mine === false, JSON.stringify(m));
  ok('nobody signed in is never "mine"', (await newestDraftChange(SITE, null))?.mine === false);
  db.tables.presence_change_events = [];
  ok('no change at all: nothing to say', (await newestDraftChange(SITE, OWNER)) === null);
  db.fail.add('presence_change_events');
  ok('a read that fails says nothing (the editor takes nothing)', (await newestDraftChange(SITE, OWNER)) === null);
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
