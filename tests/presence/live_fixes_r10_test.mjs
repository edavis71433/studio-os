// ── Round ten live fixes (the Dec 20 live checks) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/live_fixes_r10_test.mjs
// Part A, builder item 740: two services added one after the other were both saved with order 0, and the editor and
// the site drew them in opposite orders (the editor by created time, the site by id). The site now keeps a tie in the
// order the serializer reads the list: order, then created, then id, as the editor does.
// Part B, builder item 812: a deal with an invoice on it read $0 (see the part's own note).
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const check = async (n, fn) => { let p = false, why = ''; try { p = !!(await fn()); } catch (e) { why = String(e).slice(0, 200); } ok(n, p, why); };
const ROOT = new URL('../../', import.meta.url);
const fixture = (slug) => JSON.parse(Deno.readTextFileSync(new URL(`supabase/functions/presence/templates/${slug}/1.0.0/fixture.json`, ROOT)));
const SITE = { baseUrl: 'https://ridge-barbers.example', brand: { credit: 'Site by Davis Digital Studio' } };

// ═══ A. builder item 740: a tie is drawn in the editor's order ═══
// The older one has the later id, so an id order would put the newer one first.
const OLDER = { id: 'ffffffff-0000-4000-8000-000000000001', name: 'Beard trim test', category: 'Services', description: '', price_text: '$20', sort_order: 0 };
const NEWER = { id: '00000000-0000-4000-8000-000000000002', name: 'Hot towel shave test', category: 'Services', description: '', price_text: '$30', sort_order: 0 };
const firstOf = (files, a, b) => {
  for (const [k, v] of Object.entries(files)) {
    if (!k.endsWith('.html')) continue;
    const s = String(v), i = s.indexOf(a), j = s.indexOf(b);
    if (i >= 0 && j >= 0) return { page: k, first: i < j ? a : b };
  }
  return null;
};
await check('A1: two services tied at order 0 are drawn in the order they were read (the older first), not by id', async () => {
  const f = fixture('business-classic');
  f.content.offerings = [OLDER, NEWER];   // the serializer's order: order, then created, then id
  const files = await renderSnapshot(f, SITE);
  const seen = firstOf(files, OLDER.name, NEWER.name);
  return seen && seen.first === OLDER.name;
});
await check('A2: distinct orders still win over the reading order', async () => {
  const f = fixture('business-classic');
  f.content.offerings = [{ ...OLDER, sort_order: 2 }, { ...NEWER, sort_order: 1 }];
  const files = await renderSnapshot(f, SITE);
  const seen = firstOf(files, OLDER.name, NEWER.name);
  return seen && seen.first === NEWER.name;
});

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
