// ── What the stand-in that refuses found in the app (builder item 885) ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/strict_finds_885_test.mjs
// Each of these was turned down by the real database every time, and passed here, because the pretend
// one took whatever it was given. A refusal nobody asked for is said as a line that starts FAIL
// (fake_pgrst.mjs), so a write that is refused again fails this suite even when the route carries on.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// an update's send-once rule is on (broadcast_id, lower(email)) (0098): on_conflict can't name it, so a second row answers 409
const db = installFakePostgrest({ unique: { presence_broadcast_sends: [{ cols: ['broadcast_id', 'email'], name: 'presence_broadcast_sends_uq', key: (r) => `${r.broadcast_id}|${String(r.email).toLowerCase()}` }] } });
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');
const { handleCollection } = await import('../../supabase/functions/presence/routes/content.ts');
const { dispatchBroadcast } = await import('../../supabase/functions/presence/lib/broadcast.ts');

const SITE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', CLIENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', ROW = '11111111-1111-4111-8111-111111111111';
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333333', email: 'owner@example.com', jwt: 'j', requestId: 't' };
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };

// ── Remove, on each list of the site's own words ──
// Remove sent is_visible: false for all four, and an update (presence_posts) has no such column, so the
// database refused it: "That didn't work, nothing was changed", on every update, since July 6 2026.
for (const [kind, table, seed, hidden] of [
  ['posts', 'presence_posts', { title: 'Our summer hours', slug: 'summer-hours', status: 'published' }, false],
  ['offerings', 'presence_offerings', { name: 'Drain cleaning', category: 'Services', is_visible: true }, true],
  ['testimonials', 'presence_testimonials', { quote: 'Quick and tidy.', author: 'Sam', is_visible: true }, true],
  ['faqs', 'presence_faqs', { question: 'Do you come to me?', answer: 'Yes.', is_visible: true }, true],
]) {
  db.reset({ [table]: [{ id: ROW, site_id: SITE, deleted_at: null, ...seed }] });
  const r = await handleCollection(new Request(`https://x.test/${kind}/${ROW}`, { method: 'DELETE' }), svc, site, owner, kind, ROW, {});
  const row = db.tables[table][0];
  ok(`Remove works on ${kind}`, r.status === 200 && !!row.deleted_at && db.refused.length === 0, JSON.stringify({ status: r.status, said: (await r.json()).message, refused: db.refused.map((x) => x.message) }));
  ok(hidden ? '…and it is hidden as well' : '…and it sends nothing about being hidden, which an update has no column for', hidden ? row.is_visible === false : !('is_visible' in db.writes(table)[0].body));
}

// ── An update going out to someone who has it already ──
// The guard says "already mailed" by the row not going in. The database answers that with a 409, which was read as a
// failure: the run stopped at the first such person, and the update went back in the queue with the rest not reached.
{
  const UPDATE = '44444444-4444-4444-8444-444444444444', sent = [];
  db.reset({ presence_broadcast_sends: [{ id: '55555555-5555-4555-8555-555555555555', broadcast_id: UPDATE, site_id: SITE, email: 'ana@example.com', status: 'sent' }] });
  const people = ['Ana@example.com', 'bo@example.com', 'cy@example.com'].map((email) => ({ email, firstName: '' }));
  const res = await dispatchBroadcast({ id: UPDATE, site_id: SITE, subject: 'News', body: 'Hello', audience: 'contacts' }, {
    loadBrand: async () => null, extrasFn: async () => ({ bookingUrl: '', images: {} }), mailingFn: async () => ({ line: '1 Main St, Burbank, CA' }), pixelFn: async () => '',
    resolveFn: async () => ({ recipients: people, suppressed: 0, audience: 3 }), sentInLastDayFn: async () => 0,
    alreadyFn: async () => null,   // who has it already couldn't be read: the guard alone decides
    sendFn: async (to) => { sent.push(to); return true; },
  });
  // builder item 938: with the log unread, that person may be one still waiting for it, so the update stays in the queue
  ok('an update skips someone who may have it already and goes on to the rest, and is looked at again', JSON.stringify([sent, res.already, res.more]) === JSON.stringify([['bo@example.com', 'cy@example.com'], 1, true]), JSON.stringify({ sent, ...res }));
}

const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
if (bad) Deno.exit(1);
