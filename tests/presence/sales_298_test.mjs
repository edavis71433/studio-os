// ── Sales item 298 (Nov 30 test): small fixes on records, deals and to-dos ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_298_test.mjs
// The server's halves, driven through the real code. The pages' halves are tests/e2e/sales-298.spec.ts.
//  · within a day the older logged call sat on top: calls logged the same day all sit at its noon,
//    so the one written later now goes first, on the deal's history and on the record's
//  · Home showed a deal's title, with its initials, where a person's name goes: the deal rows in
//    Needs you, and the deals Home reads for Waiting on them, name the person the deal is with
// Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
const SITE = '11111111-1111-4111-8111-111111111111', U = '33333333-3333-4333-8333-333333333333';
const D1 = 'dddddddd-0000-4000-8000-000000000001', D2 = 'dddddddd-0000-4000-8000-000000000002', D3 = 'dddddddd-0000-4000-8000-000000000003';
const C1 = 'aaaaaaaa-0000-4000-8000-000000000001', C2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const db = installFakePostgrest();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const DA = await import('../../supabase/functions/presence/crm/deal_activity.ts');
const ACT = await import('../../supabase/functions/presence/crm/activity.ts');
const NY = await import('../../supabase/functions/presence/agency/needs_you.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: SITE, client_id: null, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const req = (path) => new Request(`https://fn.test/functions/v1/presence${path}`, { method: 'GET' });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });

// ═══ the day's calls, newest written first ═══
{
  const NOON = '2026-11-30T20:00:00.000Z';   // the day picked, at local noon in Los Angeles
  const call = (id, body, logged) => ({ id, kind: 'note', created_at: logged, actor: 'owner@studio.test', detail: { activity_kind: 'call', body, occurred_at: NOON } });
  const tl = DA.mergeDealTimeline([call('e1', 'First call', '2026-11-30T17:05:00Z'), call('e2', 'Second call', '2026-11-30T18:40:00Z')]);
  ok('the deal: two calls logged the same day, the later one on top', tl.map((x) => x.body).join(' | ') === 'Second call | First call', tl.map((x) => x.body).join(' | '));
  const tl2 = DA.mergeDealTimeline([call('e2', 'Second call', '2026-11-30T18:40:00Z'), call('e1', 'First call', '2026-11-30T17:05:00Z')]);
  ok('…whatever order the rows came in', tl2.map((x) => x.body).join(' | ') === 'Second call | First call');
  const backdated = DA.mergeDealTimeline([call('e3', 'Yesterday’s call', '2026-11-30T19:00:00Z'), { id: 'e4', kind: 'note', created_at: '2026-11-30T09:00:00Z', detail: { activity_kind: 'call', body: 'Tomorrow-ish', occurred_at: '2026-12-01T20:00:00.000Z' } }]);
  ok('the day picked still decides first: a later day is above, however it was written', backdated[0].body === 'Tomorrow-ish');
  ok('the shared rule: an earlier moment is below, a tie goes to the later written', DA.newestFirst({ at: 'b' }, { at: 'a' }) < 0 && DA.newestFirst({ at: 'a', logged_at: '2' }, { at: 'a', logged_at: '1' }) < 0 && DA.newestFirst({ at: 'a' }, { at: 'a' }) === 0);

  // the record's history: the same, through the conversation rows the record reads
  const conv = (id, body, logged) => ACT.mapConversationItem({ id, kind: 'activity', activity_kind: 'call', from: 'studio', actor: 'owner@studio.test', body, created_at: NOON, logged_at: logged }, 'owner@studio.test');
  const a = conv('a1', 'Morning call', '2026-11-30T16:00:00Z'), b = conv('a2', 'Afternoon call', '2026-11-30T22:00:00Z');
  ok('the record: a logged call keeps when it was written', a?.logged_at === '2026-11-30T16:00:00Z', JSON.stringify(a));
  const merged = ACT.mergeActivity([[a], [b]]);
  ok('the record: the later written of the day’s calls on top', merged.map((x) => x.body).join(' | ') === 'Afternoon call | Morning call', merged.map((x) => x.body).join(' | '));
  const plain = ACT.mapConversationItem({ id: 'm1', kind: 'message', from: 'client', body: 'Hi', created_at: NOON }, '');
  ok('a message carries nothing new', plain && !('logged_at' in plain));
}

// ═══ Needs you: a deal's row is named by its person ═══
{
  const notices = [
    { id: 'n1', kind: 'deal_signed', period: `accepted:${D1}`, tier: 'needs_you', headline: 'Proposal accepted — Corner Café website' },
    { id: 'n2', kind: 'deal_followup', period: `deal:${D2}:w2955`, tier: 'needs_you', headline: 'Follow up on Birch Cafe refresh' },
    { id: 'n3', kind: 'deal_signed', period: `signed:${D3}`, tier: 'needs_you', headline: 'Agreement signed — ready to convert Proposal Tester' },
  ];
  const deals = { [D1]: { stage: 'proposal', contact_name: 'Riley Park' }, [D2]: { stage: 'proposal', contact_name: 'Sam Lee' }, [D3]: { stage: 'contract', contact_name: null } };
  const rows = NY.buildNeedsYou({ nowIso: '2026-11-30T15:00:00Z', links: [], clientNames: {}, namesByClient: {}, sites: [], own: { notices, deals } });
  const by = (k) => rows.find((r) => r.key === k);
  const acc = by(`deal:accepted:${D1}`), quiet = by(`deal:quiet:${D2}`), signed = by(`deal:signed:${D3}`);
  ok('accepted: named by the person, the deal’s title beside it', acc?.name === 'Riley Park' && acc.when === 'Corner Café website' && acc.what === 'accepted your proposal — send the agreement', JSON.stringify(acc));
  ok('gone quiet: the person, and the words say it’s the deal that’s quiet', quiet?.name === 'Sam Lee' && quiet.when === 'Birch Cafe refresh' && quiet.what === 'no next step on this deal for a while', JSON.stringify(quiet));
  ok('a deal with no person on file keeps its title, as before', signed?.name === 'Proposal Tester' && signed.when === 'Agreement signed', JSON.stringify(signed));
}

// ═══ the deals Home reads name their people (with=names); Pipeline's read is as it was ═══
{
  const deal = (id, extra = {}) => ({ id, site_id: SITE, title: 'Deal', stage: 'proposal', source: 'manual', expected_value_cents: 0, expected_close: null, contact_id: null, converted_client_id: null, next_step: '', next_step_at: null, found_via: '', deleted_at: null, assigned_to: null, updated_at: '2026-11-29T10:00:00Z', created_at: '2026-11-20T10:00:00Z', ...extra });
  db.reset({
    presence_deals: [deal(D1, { title: 'Corner Café website', contact_id: C1 }), deal(D2, { title: 'Shop refresh', contact_id: C2 }), deal(D3, { title: 'Walk-in' })],
    presence_contacts: [{ id: C1, site_id: SITE, name: 'Riley Park', company: 'Corner Café', email: 'riley@example.org', deleted_at: null }, { id: C2, site_id: SITE, name: '', company: 'Blue Finch Shop', email: 'hi@example.org', deleted_at: null }],
    presence_deal_events: [], presence_contracts: [], presence_invoices: [],
  });
  const r = await res(await S.handleSalesDeals(req('/sales/deals?limit=100&with=names'), site, owner, {}));
  const d = Object.fromEntries((r.body?.data || []).map((x) => [x.id, x]));
  ok('Home’s read: each deal says who it’s with', r.status === 200 && d[D1]?.contact_name === 'Riley Park', JSON.stringify(r.body?.data?.map((x) => [x.title, x.contact_name])));
  ok('…the business when there is no name, and nothing when there is no person', d[D2]?.contact_name === 'Blue Finch Shop' && d[D3]?.contact_name === null);
  const p = await res(await S.handleSalesDeals(req('/sales/deals?limit=100'), site, owner, {}));
  ok('Pipeline’s read is unchanged: no names, no extra read', p.status === 200 && (p.body?.data || []).every((x) => !('contact_name' in x)));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
