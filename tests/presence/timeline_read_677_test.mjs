// ── A site's story that couldn't be read is never "nothing happened" ──
//   deno run --allow-read --allow-env --allow-net tests/presence/timeline_read_677_test.mjs
// Builder item 677, finding F487 (review of Dec 13 2026): the timeline makes eleven reads and looked at none of them, so
// a read that failed left its part out, or answered 200 with an empty story. Drives the real route on the pretend database.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const db = installFakePostgrest();
const restore = pinClock('2026-12-22T12:00:00Z');
const { handleWebsiteTimeline } = await import('../../supabase/functions/presence/routes/timeline.ts');
const SITE = '7a000000-0000-4000-8000-000000000001', CLIENT = '7a000000-0000-4000-8000-0000000000c1', AGENCY = '7a000000-0000-4000-8000-0000000000a1', PROJECT = '7a000000-0000-4000-8000-0000000000b1';
const id = (n) => `7a000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const at = '2026-12-20T10:00:00Z', site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const seed = () => db.reset({
  presence_publishes: [{ id: id(1), site_id: SITE, kind: 'publish', status: 'live', change_summary: '2 changes', actor_kind: 'client', created_at: at, completed_at: at }],
  presence_change_events: [{ id: id(2), site_id: SITE, entity_type: 'identity', action: 'update', summary: 'Updated the opening hours', actor_kind: 'client', created_at: at }],
  presence_connection_events: [], presence_scheduled_publishes: [], presence_launches: [], presence_infra_plans: [],
  presence_moments: [{ id: id(3), site_id: SITE, status: 'active', moment_key: 'busy', headline: 'A busy week', summary: 'Three enquiries', created_at: at }],
  presence_form_submissions: [{ id: id(4), site_id: SITE, spam: false, form_kind: 'contact', name: 'Jo', email: 'jo@customer.example', message: 'Hello', created_at: at }],
  presence_service_links: [{ id: id(5), customer_client_id: CLIENT, status: 'active', project_id: PROJECT, agency_site_id: AGENCY }],
  presence_project_events: [{ id: id(6), site_id: AGENCY, project_id: PROJECT, client_visible: true, kind: 'message', actor_kind: 'staff', detail: { title: 'A note from the studio' }, created_at: at }],
});
const story = async (opts) => { const r = await handleWebsiteTimeline(site, {}, opts); return { status: r.status, ...(await r.json()) }; };

seed();
const whole = await story();
ok('everything read: the story holds the publish and the change', whole.status === 200 && /opening hours/.test(JSON.stringify(whole.data)) && whole.data.total >= 4, JSON.stringify(whole).slice(0, 300));
for (const table of ['presence_publishes', 'presence_change_events', 'presence_connection_events', 'presence_moments', 'presence_form_submissions', 'presence_scheduled_publishes', 'presence_launches', 'presence_infra_plans']) {
  seed(); db.fail.add(table);
  const r = await story();
  ok(`${table} couldn’t be read: it says so, never a story with that part left out`, r.status === 502 && r.error === 'read_failed' && !r.data && /Try again/.test(r.message || ''), JSON.stringify(r).slice(0, 200));
}
seed(); db.fail.add('presence_publishes'); db.fail.add('presence_change_events');
const none = await story({ websiteOnly: true });
ok('a Designer’s is asked as strictly', none.status === 502, JSON.stringify(none).slice(0, 200));
seed(); db.fail.add('presence_form_submissions'); db.fail.add('presence_moments');
const theirs = await story({ websiteOnly: true });
ok('…and not over the parts a Designer is never shown', theirs.status === 200 && theirs.data.total >= 2, JSON.stringify(theirs).slice(0, 200));
seed(); db.fail.add('presence_project_events');
const own = await story();
ok('the studio’s project messages are beside the story: without them it still stands', own.status === 200 && /opening hours/.test(JSON.stringify(own.data)), JSON.stringify(own).slice(0, 200));

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ THE SITE'S STORY (builder 677, F487): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
