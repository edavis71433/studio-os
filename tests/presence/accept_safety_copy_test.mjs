// ── Review Dec 13 (01 #4), the part left from round eight: Accept's safety copy is in Versions ──
//   deno run --allow-read --allow-env --allow-net tests/presence/accept_safety_copy_test.mjs
// Accepting an AI draft sets today's draft aside as a safety copy, as Bring back to draft does. Round eight put
// Bring back's copy in Versions (Saved automatically) with Put my draft back; Accept's copy was a bare snapshot
// with no way back to it. Here the real accept route runs against the pretend database.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const restore = pinClock('2026-12-13T20:00:00Z');
const SITE = 'a0140000-0000-4000-8000-000000000004', DRAFT = 'd0140000-0000-4000-8000-000000000004';
const site = { id: SITE, client_id: 'c0140000-0000-4000-8000-000000000004', status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' };
const owner = { kind: 'client', userId: 'b0140000-0000-4000-8000-000000000004', email: 'owner@example.com' };
db.tables.presence_identity = [{ site_id: SITE, business_name: 'Corner Cuts', tagline: 'Cuts and shaves', description: 'A barber shop.' }];
db.tables.presence_faqs = [{ id: 'f0140000-0000-4000-8000-000000000004', site_id: SITE, question: 'Do you take walk-ins?', answer: 'Yes.', is_visible: true, sort_order: 1, deleted_at: null }];
db.tables.presence_ai_drafts = [{ id: DRAFT, site_id: SITE, kind: 'edit_faq', status: 'proposed', resolved_at: null, prompt_summary: 'Improve an answer',
  options: [{ payload: { faqs_edit: [{ id: 'f0140000-0000-4000-8000-000000000004', question: 'Do you take walk-ins?', answer: 'Yes, every day we are open.' }] } }] }];
db.tables.presence_launches = [];
const W = await import('../../supabase/functions/presence/routes/writer.ts');
const req = new Request('https://fn.example/functions/v1/presence/writer/drafts/x/accept', { method: 'POST', body: JSON.stringify({ option: 0 }), headers: { 'Content-Type': 'application/json' } });
const res = await W.handleWriterAccept(req, site, DRAFT, owner, {});
const body = await res.json();
const kept = db.tables.presence_launches.find((l) => l.snapshot_id === body.data?.safety_snapshot_id);
ok('1: the accept lands', res.status === 200 && body.data?.ok === true, JSON.stringify(body).slice(0, 300));
ok('2: the draft set aside is kept in Versions as a saved moment, named for what happened', !!kept && kept.name === 'Your draft before the AI’s words went in', JSON.stringify(db.tables.presence_launches));
ok('3: the answer says where it is and offers Put my draft back', /kept as a safety copy in Versions, under Saved automatically/.test(body.data?.set_aside || '') && body.data?.put_back === 'Put my draft back' && body.data?.safety_checkpoint_id === kept?.id);
// builder item 677 (F237): an accept that stops part-way isn't "your draft is unchanged"
Object.assign(db.tables.presence_ai_drafts[0], { status: 'proposed', resolved_at: null });
db.failMethod.set('presence_faqs', 'POST');
const half = await W.handleWriterAccept(new Request(req.url, { method: 'POST', body: JSON.stringify({ option: 0 }), headers: { 'Content-Type': 'application/json' } }), site, DRAFT, owner, {});
const said = (await half.json()).message;
db.failMethod.clear();
ok('4: an accept that stops part-way says so, and to look the draft over', half.status === 502 && /stopped part-way/.test(said) && !/unchanged/.test(said), said);
Object.assign(db.tables.presence_ai_drafts[0], { status: 'proposed', resolved_at: null });
db.failMethod.set('presence_snapshots', 'POST');
const none = await W.handleWriterAccept(new Request(req.url, { method: 'POST', body: JSON.stringify({ option: 0 }), headers: { 'Content-Type': 'application/json' } }), site, DRAFT, owner, {});
db.failMethod.clear();
ok('5: one that stopped before anything was written still says the draft is unchanged', none.status === 502 && /your draft is unchanged/.test((await none.json()).message));
restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ ACCEPT'S SAFETY COPY IN VERSIONS (01 #4): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
