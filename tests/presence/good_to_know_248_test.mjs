// ── Sales item 248: every "Good to know" note is read, and search finds them (Dec 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/good_to_know_248_test.mjs
// "Good to know about them" (sales item 211) was half used. For a customer with several people a
// draft read only the oldest person's note, and the main search never looked in these notes, so
// "pays by check" found nobody (the Nov 29 review, file 03, finding 9). Now a press reads every
// note on the customer's people, the person it is about first and each one named, and the deep
// search (three letters on) finds a note and says whose it is.
// Every check drives the real code on the pretend database, with the clock pinned. Claude is never
// called: a stand-in answers api.anthropic.com and keeps what it was asked.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const AG = uuid('a'), STUDIO = uuid('1'), STUDIO_CLIENT = uuid('2'), U = uuid('3'), OTHER = uuid('5');
const HARBOR = uuid('6'), HARBOR_SITE = uuid('9');
const MIA = 'c0000000-0000-4000-8000-000000000001', SAM = 'c0000000-0000-4000-8000-000000000002', LEE = 'c0000000-0000-4000-8000-000000000003';
const GONE = 'c0000000-0000-4000-8000-000000000004', ANA = 'c0000000-0000-4000-8000-000000000005', ELSEWHERE = 'c0000000-0000-4000-8000-000000000006';
const DEAL = 'd0000000-0000-4000-8000-000000000001', ANA_DEAL = 'd0000000-0000-4000-8000-000000000002';
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
Deno.env.set('ANTHROPIC_KEY', 'test-key');
Deno.env.set('DAILY_SPEND_CAP_USD', '10');

const pg = globalThis.fetch;
const claude = { calls: [], replies: [] };
const text = (t) => ({ status: 200, body: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 300 } } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.anthropic.com/')) {
    claude.calls.push({ body: JSON.parse(String(init.body)) });
    const next = claude.replies.shift() || text('Hi Sam,\n\nThanks for the call.\n\nBrightline Studio');
    return new Response(JSON.stringify(next.body), { status: next.status, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.includes('/rest/v1/rpc/tool_spend_today')) return new Response('0', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return pg(url, init);
};

const L = await import('../../supabase/functions/presence/lib/sales_ai.ts');
const AI = await import('../../supabase/functions/presence/routes/sales_ai.ts');
const C = await import('../../supabase/functions/presence/routes/crm.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const ago = (days) => daysFrom(PINNED_NOW, -days);
const studio = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const cors = {};
const person = (id, over) => ({ id, site_id: STUDIO, client_id: null, name: '', email: '', phone: '', phone2: '', company: '', job_title: '', address: {}, tags: [], notes: '', good_to_know: '', custom: {}, found_via: '', deleted_at: null, created_at: ago(30), updated_at: ago(2), ...over });
const world = () => ({
  presence_sites: [studio, { id: HARBOR_SITE, client_id: HARBOR, status: 'live', edition: 'presence' }],
  clients: [{ id: STUDIO_CLIENT, name: 'Brightline Studio', email: 'owner@studio.test', deleted_at: null }, { id: HARBOR, name: 'Harbor Cafe', email: 'mia@harbor.example', deleted_at: null }],
  presence_agency_members: [{ id: uuid('c'), agency_id: AG, user_id: U, email: 'owner@studio.test', role: 'owner', status: 'active' }],
  presence_agencies: [{ id: AG, name: 'Brightline Studio', status: 'active', seat_limit: 3, client_limit: 50, plan: 'studio', branding: {} }],
  presence_agency_clients: [{ site_id: HARBOR_SITE, agency_id: AG, status: 'active' }],
  presence_service_links: [{ id: uuid('e'), agency_site_id: STUDIO, customer_client_id: HARBOR, customer_site_id: HARBOR_SITE, project_id: null, status: 'active', created_at: ago(40) }],
  presence_identity: [{ site_id: STUDIO, business_name: 'Brightline Studio' }],
  presence_sales_templates: [{ id: 'g', site_id: STUDIO, kind: 'proposal', name: '__sales_goal_ai__', title: '', body: JSON.stringify({ ai_on: true }), deleted_at: null, updated_at: ago(5) }],
  presence_sales_ai: [],
  presence_contacts: [
    // Harbor Cafe's three people: Mia came first, Sam second, Lee has no note; a removed fourth had one
    person(MIA, { client_id: HARBOR, name: 'Mia Harbor', email: 'mia@harbor.example', company: 'Harbor Cafe', good_to_know: 'Closed on Mondays.', created_at: ago(40) }),
    person(SAM, { client_id: HARBOR, name: 'Sam Rivera', email: 'sam@harbor.example', company: 'Harbor Cafe', good_to_know: 'Pays by check, always on the 1st.', created_at: ago(20) }),
    person(LEE, { client_id: HARBOR, name: 'Lee Park', email: 'lee@harbor.example', company: 'Harbor Cafe', created_at: ago(10) }),
    person(GONE, { client_id: HARBOR, name: 'Old Contact', email: 'old@harbor.example', good_to_know: 'Secret note, removed.', created_at: ago(50), deleted_at: ago(3) }),
    // someone with no customer, and a person on another studio's book
    person(ANA, { name: 'Ana Ruiz', email: 'ana@bakery.example', company: 'Ruiz Bakery', good_to_know: 'Prefers texts.' }),
    { ...person(ELSEWHERE, { client_id: HARBOR, name: 'Not Yours', email: 'x@other.example', good_to_know: 'Pays by check on another book.' }), site_id: OTHER },
  ],
  presence_deals: [
    { id: DEAL, site_id: STUDIO, title: 'Harbor menu page', contact_id: SAM, stage: 'proposal', expected_value_cents: 90000, next_step: '', next_step_at: null, converted_client_id: null, deleted_at: null, created_at: ago(9), updated_at: ago(1) },
    { id: ANA_DEAL, site_id: STUDIO, title: 'Bakery website', contact_id: ANA, stage: 'lead', expected_value_cents: 0, next_step: '', next_step_at: null, converted_client_id: null, deleted_at: null, created_at: ago(9), updated_at: ago(1) },
  ],
  presence_deal_events: [{ id: uuid('f'), deal_id: DEAL, site_id: STUDIO, kind: 'note', from_stage: '', to_stage: '', detail: { activity_kind: 'call', body: 'Talked through the menu page.' }, actor: 'owner@studio.test', created_at: ago(4) }],
});
db.reset(world());

// ═══ 1. the facts name each person's note ═══
{
  const base = { business: 'Brightline Studio', services: [], person: { name: 'Sam Rivera' }, deal: null, upcoming: [], thread: [], timeline: [] };
  const people = [{ name: 'Sam Rivera', note: 'Pays by check.' }, { name: 'Mia Harbor', note: 'Closed on Mondays.' }];
  const ft = L.factsText({ ...base, good_to_know: 'x', good_to_know_people: people });
  ok('248: with several people, the facts give every note, each with whose it is', ft.includes('Sam Rivera: Pays by check.') && ft.includes('Mia Harbor: Closed on Mondays.') && !ft.includes('Good to know about them, in the owner\'s words: x'), ft);
  const one = L.factsText({ ...base, good_to_know: 'Closed on Mondays.', good_to_know_people: [{ name: 'Mia Harbor', note: 'Closed on Mondays.' }] });
  ok('248: one note that is someone else\'s says whose it is, never "them"', one.includes('Good to know about Mia Harbor, in the owner\'s words: Closed on Mondays.'), one);
  const old = L.factsText({ ...base, good_to_know: 'Prefers texts.' });
  ok('248: a press with the one note as before reads as before', old.includes('Good to know about them, in the owner\'s words: Prefers texts.'));
  const many = L.factsText({ ...base, good_to_know_people: Array.from({ length: 12 }, (_, i) => ({ name: `Person ${i}`, note: 'n'.repeat(900) })) });
  ok('248: many long notes stay inside their room in the facts', many.length < L.AI_CONTEXT_CHARS && (many.match(/Person \d+:/g) || []).length <= L.GOOD_TO_KNOW_PEOPLE_MAX, String(many.length));
  eq('248: "Drafted by AI from …" names every person whose note it read', [
    L.draftFrom('record', { ...base, good_to_know_people: people }, PINNED_NOW, 0, null),
    L.draftFrom('record', { ...base, person: { name: 'Lee Park' }, good_to_know_people: [{ name: 'Mia Harbor', note: 'Closed on Mondays.' }] }, PINNED_NOW, 0, null),
    L.draftFrom('record', { ...base, good_to_know_people: [...people, { name: 'Lee Park', note: 'a' }, { name: 'Jo Day', note: 'b' }] }, PINNED_NOW, 0, null),
  ], ['your notes on Sam and Mia', 'your note on Mia', 'your notes on Sam, Mia and 2 others']);
}

// ═══ 2. which notes a press reads ═══
const names = (list) => list.map((p) => `${p.name}: ${p.note}`);
eq('248: a customer\'s record reads every person\'s note, oldest person first, never a removed one or another studio\'s', names(await AI.goodToKnowNotes(STUDIO, { clientId: HARBOR })), ['Mia Harbor: Closed on Mondays.', 'Sam Rivera: Pays by check, always on the 1st.']);
eq('248: a person at a customer: theirs first, then the others there', names(await AI.goodToKnowNotes(STUDIO, { contactId: SAM })), ['Sam Rivera: Pays by check, always on the 1st.', 'Mia Harbor: Closed on Mondays.']);
eq('248: a person with no note at a customer still reads the others\'', names(await AI.goodToKnowNotes(STUDIO, { contactId: LEE, clientId: HARBOR })), ['Mia Harbor: Closed on Mondays.', 'Sam Rivera: Pays by check, always on the 1st.']);
eq('248: an enquiry from someone at a customer, found by their email', names(await AI.goodToKnowNotes(STUDIO, { email: 'SAM@harbor.example' })), ['Sam Rivera: Pays by check, always on the 1st.', 'Mia Harbor: Closed on Mondays.']);
eq('248: someone with no customer: their own note only', names(await AI.goodToKnowNotes(STUDIO, { contactId: ANA })), ['Ana Ruiz: Prefers texts.']);
eq('248: nobody known, or not a site: nothing', [await AI.goodToKnowNotes(STUDIO, { email: 'nobody@x.example' }), await AI.goodToKnowNotes('not-a-site', { contactId: SAM })], [[], []]);
eq('211 still holds: the one-line reader gives one person\'s note as it was', [await AI.goodToKnowFor(STUDIO, { contactId: ANA }), await AI.goodToKnowFor(STUDIO, { email: 'ana@bakery.example' })], ['Prefers texts.', 'Prefers texts.']);

// ═══ 3. a draft and a summary read them all ═══
const call = async (fn, path, body) => {
  const r = await fn(new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), 'jwt-owner', studio, owner, cors);
  return { status: r.status, body: await r.json().catch(() => null) };
};
{
  claude.calls.length = 0;
  const r = await call(AI.handleAiDraft, '/sales/ai/draft', { kind: 'record', deal: DEAL, subject: 'The menu page', tzo: 480 });
  const asked = claude.calls[0]?.body?.messages?.[0]?.content || '';
  ok('248: a draft on Sam\'s deal reads Sam\'s note and Mia\'s, each named', r.status === 200 && asked.includes('Sam Rivera: Pays by check, always on the 1st.') && asked.includes('Mia Harbor: Closed on Mondays.') && !asked.includes('Secret note') && !asked.includes('another book'), JSON.stringify(r.body) + asked.slice(0, 800));
  ok('248: and says it read both', /your notes on Sam and Mia$/.test(r.body?.data?.from || ''), r.body?.data?.from);
  claude.calls.length = 0;
  claude.replies.push(text('- Sam pays by check.\n- Mia closes Mondays.\n- The menu page is at the proposal.\nNext: call Sam.'));
  const s = await call(AI.handleAiSummary, '/sales/ai/summary', { deal: DEAL, today: '2026-11-22' });
  const sumAsked = claude.calls[0]?.body?.messages?.[0]?.content || '';
  ok('248: Where things stand reads every note too', s.status === 200 && sumAsked.includes('Sam Rivera: Pays by check') && sumAsked.includes('Mia Harbor: Closed on Mondays.'), sumAsked.slice(0, 600));
  claude.calls.length = 0;
  const a = await call(AI.handleAiDraft, '/sales/ai/draft', { kind: 'record', deal: ANA_DEAL });
  const anaAsked = claude.calls[0]?.body?.messages?.[0]?.content || '';
  ok('248: a lone person\'s draft reads their own note, as before', a.status === 200 && anaAsked.includes('Prefers texts.') && !anaAsked.includes('Closed on Mondays') && /your note on Ana$/.test(a.body?.data?.from || ''), a.body?.data?.from);
}

// ═══ 3b. the notes are private (the PR 693 review) ═══
// A draft goes to one person and a proposal is a page the client reads, and both now read every
// person's note at the customer, so both prompts say the notes are background only.
{
  claude.calls.length = 0;
  const d = await call(AI.handleAiDraft, '/sales/ai/draft', { kind: 'record', deal: DEAL, subject: 'The menu page' });
  const draftAsked = claude.calls[0]?.body || {};
  claude.calls.length = 0;
  claude.replies.push(text(JSON.stringify({ title: 'A menu page for Harbor Cafe', asked_quote: 'A page for our menu.', asked_who: '', do: [{ title: 'Write the menu', text: 'Every dish in plain words.' }, { title: 'Photos', text: 'Your best plates.' }, { title: 'Hours', text: 'When you are open.' }], when: [{ title: 'Week 1', text: 'Words' }, { title: 'Week 2', text: 'Photos' }, { title: 'Week 3', text: 'Build' }, { title: 'Week 4', text: 'Live' }], letter: '' })));
  const p = await call(AI.handleAiDraft, '/sales/ai/draft', { kind: 'proposal', deal: DEAL, today: '2026-11-22' });
  const propAsked = claude.calls[0]?.body || {};
  const line = String(L.PRIVATE_NOTES || '');
  ok('248: the private line: background only, never quoted, never passed on, never in a proposal', /only as background/.test(line) && /Never quote them/.test(line) && /never repeat one person's note to anyone else/.test(line) && /never put them in a proposal/.test(line), line);
  ok('248: a draft that reads every note tells the AI they are private', d.status === 200 && String(draftAsked.messages?.[0]?.content || '').includes('Mia Harbor: Closed on Mondays.') && !!line && String(draftAsked.system || '').includes(line), String(draftAsked.system || '').slice(-600));
  ok('248: a proposal\'s words that read every note tell the AI too', p.status === 200 && String(propAsked.messages?.[0]?.content || '').includes('Sam Rivera: Pays by check') && !!line && String(propAsked.system || '').includes(line), JSON.stringify(p.body).slice(0, 300) + String(propAsked.system || '').slice(-600));
}

// ═══ 4. the main search looks in the notes ═══
const search = async (q) => { const r = await C.handleCrmSearch(new Request(`https://fn.test/functions/v1/presence/crm/search?q=${encodeURIComponent(q)}`), 'jwt-owner', studio, owner, cors); return (await r.json().catch(() => null))?.data?.results || []; };
{
  const rs = await search('pays by check');
  const hit = rs.find((x) => x.group === 'notes' && x.sub === 'Good to know about Sam Rivera');
  ok('248: "pays by check" finds Sam\'s note, says whose it is, and opens Sam', !!hit && hit.label.includes('Pays by check') && hit.href === `/crm.html?contact=${SAM}&tab=details`, JSON.stringify(rs));
  ok('248: never another studio\'s note, nor a removed person\'s', !JSON.stringify(rs).includes('another book') && !JSON.stringify(await search('secret note')).includes('Secret note'));
  const mon = await search('mondays');
  ok('248: "mondays" finds Mia\'s note', mon.some((x) => x.sub === 'Good to know about Mia Harbor' && x.label.includes('Closed on Mondays')), JSON.stringify(mon));
  ok('248: two letters look at names only, as notes always have', !(await search('pa')).some((x) => x.group === 'notes'));
  const byName = await search('sam rivera');
  ok('248: a person found by name is found once, as a person', byName.filter((x) => x.label === 'Sam Rivera').length === 1 && !byName.some((x) => x.sub === 'Good to know about Sam Rivera'), JSON.stringify(byName));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
