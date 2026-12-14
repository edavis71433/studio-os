// ── Builder item 758: small writes that lost or left things ──
//   deno run --allow-read --allow-env --allow-net tests/presence/small_writes_758_test.mjs
// Review of Dec 13 (25 #7 with L16 old-d, L09 #11, L02 #19d, 22 #21d; L01 #14, a layout's copied sections left
// behind, was built in round eight and is held by kit_io's own suite).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const restore = pinClock('2026-12-13T20:00:00Z');
const run = async (p) => { const res = await p; return { status: res.status, body: await res.json() }; };

// ═══ 1. An AI update with a title used before; a drafted question the site already asks (25 #7) ═══
{
  const W = await import('../../supabase/functions/presence/writer/engine.ts');
  const current = {
    identity: { business_name: 'Corner Cuts' }, offerings: [], testimonials: [], locations: [],
    faqs: [{ id: 'f1', question: 'Do you take walk-ins?', answer: 'Yes, every day.', sort_order: 1 }],
    posts: [{ id: 'p1', title: 'Holiday hours', slug: 'holiday-hours', body_md: 'Last year.', published_at: '2025-12-01T10:00:00Z' }],
  };
  const merged = W.composeMerged(current, {
    post: { title: 'Holiday Hours', body_md: 'This year we close on the 25th.', excerpt: '' },
    faqs: [{ question: 'Do you take walk ins', answer: 'Yes.' }, { question: 'Do you sell gift cards?', answer: 'Yes, at the desk.' }],
  }, null, { takenSlugs: new Set(['holiday-hours-2']) });
  const added = merged.posts.find((p) => p.id !== 'p1');
  ok('1a: an update titled like last year\'s gets the next free address, past one a deleted post still holds', added?.slug === 'holiday-hours-3', added?.slug);
  ok('1b: a drafted question the site already asks isn\'t added again; a new one is', merged.faqs.length === 2 && merged.faqs[1].question === 'Do you sell gift cards?', JSON.stringify(merged.faqs.map((f) => f.question)));
  ok('1c: a title with nothing to make an address from is still "update", numbered when taken', W.freePostSlug('!!!', new Set(['update'])) === 'update-2');
  ok('1d: the accept reads every address the site has used before it merges, and stops if it can\'t', /presence_posts\?site_id=eq\.\$\{site\.id\}&select=slug&limit=1000/.test(Deno.readTextFileSync(new URL('../../supabase/functions/presence/writer/engine.ts', import.meta.url))));
}

// ═══ 2. A copied site keeps a word that reads "Constructor" (L09 #11) ═══
{
  const L = await import('../../supabase/functions/presence/lib/site_layout.ts');
  const out = L.swapIds({ title: 'Constructor', body: 'toString', other: 'valueOf', id: 'OLD-1' }, { 'old-1': 'new-1' });
  ok('2a: words that are the names of built-in functions stay words; real ids are still swapped', out.title === 'Constructor' && out.body === 'toString' && out.other === 'valueOf' && out.id === 'new-1', JSON.stringify(out));
}

// ═══ 3. Saving one branding field keeps the rest (L02 #19d) ═══
{
  const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
  const AG = 'a7580000-0000-4000-8000-0000000000a9';
  db.tables.presence_agencies = [{ id: AG, name: 'Bright Studio', branding: { display_name: 'Bright Studio', color_accent: '#5b3fa0', report_footer: 'Made with care' } }];
  const member = { agency_id: AG, member_id: 'b7580000-0000-4000-8000-0000000000a9', email: 'owner@example.com', role: 'owner', agency_name: 'Bright Studio', plan: 'agency', branding: {} };
  const req = new Request('https://fn.example/functions/v1/presence/agency/branding', { method: 'PUT', body: JSON.stringify({ portal_note: 'Ask us anything.' }), headers: { 'Content-Type': 'application/json' } });
  const r = await run(handleAgency(req, '/agency/branding', 'PUT', member, { kind: 'member' }, {}));
  const now = db.tables.presence_agencies[0].branding;
  ok('3a: saving one branding field keeps the rest', r.status === 200 && now.portal_note === 'Ask us anything.' && now.display_name === 'Bright Studio' && now.color_accent === '#5b3fa0' && now.report_footer === 'Made with care', JSON.stringify(now));
}

// ═══ 4. A project for another studio's customer is refused before anything is saved (22 #21d) ═══
{
  const P = await import('../../supabase/functions/presence/routes/projects.ts');
  const SITE = 'a7580000-0000-4000-8000-000000000758', OTHER = 'a7580000-0000-4000-8000-000000000999', CUST = 'c7580000-0000-4000-8000-000000000758';
  const site = { id: SITE, client_id: 'd7580000-0000-4000-8000-000000000758', status: 'live', edition: 'presence' };
  const staff = { kind: 'staff', userId: 'b7580000-0000-4000-8000-000000000758', email: 'studio@example.com' };
  db.tables.presence_deals = [{ id: 'e7580000-0000-4000-8000-000000000758', site_id: SITE, converted_client_id: CUST, converted_site_id: null, deleted_at: null }];
  db.tables.presence_customer_agency = [{ customer_client_id: CUST, agency_site_id: OTHER }];
  db.tables.presence_projects = [];
  const req = new Request('https://fn.example/functions/v1/presence/projects', { method: 'POST', body: JSON.stringify({ name: 'Spring refresh', customer_client_id: CUST }), headers: { 'Content-Type': 'application/json' } });
  const r = await run(P.handleProjects(req, 'jwt', site, staff, {}));
  ok('4a: the answer says another studio manages that customer', r.status === 409 && r.body.error === 'bridge_denied', JSON.stringify(r.body));
  ok('4b: and no project was saved, not even an empty one', db.tables.presence_projects.filter((p) => !p.deleted_at).length === 0, JSON.stringify(db.tables.presence_projects));
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ SMALL WRITES (builder 758): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
