// ── Builder 691 (review Dec 13, L10 #4): a sharing switch is one row, and the newest counts ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sharing_one_row_691_test.mjs
// A whole-surface switch was saved with item_id null under a unique rule two nulls never meet, so
// each press added a row and the read kept whichever came last. Drives lib/workspace.ts on the
// in-memory PostgREST, with the table's unique rule as Postgres keeps it (nulls never equal).
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
// Postgres: a unique rule never matches a null, so the key is the row's own id when item_id is null
const db = installFakePostgrest({ unique: { presence_item_shares: [{ cols: ['site_id', 'surface', 'item_id'], key: (r) => (r.item_id == null ? `null:${r.id}` : `${r.site_id}|${r.surface}|${r.item_id}`) }] } });
const W = await import('../../supabase/functions/presence/lib/workspace.ts');

{
  db.reset({ presence_item_shares: [] });
  await W.setShare(SITE, 'internal_notes', null, true, 'owner');
  await W.setShare(SITE, 'internal_notes', null, false, 'owner');
  await W.setShare(SITE, 'internal_notes', null, true, 'owner');
  await W.setShare(SITE, 'internal_notes', null, false, 'owner');
  const rows = (db.tables.presence_item_shares || []).filter((r) => r.surface === 'internal_notes');
  ok('1: four presses of one switch leave one row', rows.length === 1, JSON.stringify(rows.map((r) => [r.item_id, r.shared])));
  const m = await W.loadShares(SITE);
  ok('2: …and it reads back what was pressed last: Hidden', m.get('internal_notes:*') === false, JSON.stringify([...m]));
}
{
  // rows left from before the fix: two null rows and the newest is Hidden
  db.reset({ presence_item_shares: [
    { id: 'r2', site_id: SITE, surface: 'internal_notes', item_id: null, shared: false, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' },
    { id: 'r1', site_id: SITE, surface: 'internal_notes', item_id: null, shared: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  ] });
  const m = await W.loadShares(SITE);
  ok('3: old spare rows: the newest is the one that counts, whatever the storage order', m.get('internal_notes:*') === false, JSON.stringify([...m]));
  await W.setShare(SITE, 'internal_notes', null, false, 'owner');
  ok('4: the next press clears the spares, leaving one row', (db.tables.presence_item_shares || []).filter((r) => r.surface === 'internal_notes').length === 1);
}
{
  const sql = Deno.readTextFileSync(new URL('../../supabase/migrations/0580_item_shares_one_row.sql', import.meta.url));
  const pack = Deno.readTextFileSync(new URL('../../docs/presence/APPLY-0580-prod.sql', import.meta.url));
  ok('5: migration 0580 keeps the newest whole-surface row as item_id \'*\', and its pack notes the ledger', /row_number\(\) over \(partition by site_id, surface order by updated_at desc/.test(sql) && /set item_id = '\*' where item_id is null/.test(sql) && /select public\.presence_ledger_note\(580, 'item_shares_one_row'\);\s*$/.test(pack));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ SHARING SWITCHES (builder 691): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
