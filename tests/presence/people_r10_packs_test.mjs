// ── Round ten, people-r10: APPLY-0610 and APPLY-0611 say what their migrations say (review of PR 711) ──
//   deno run --allow-read tests/presence/people_r10_packs_test.mjs
// The SQL text is the contract here (tests/presence/text_checks_ratchet_test.mjs allows it): each pack runs its
// migration's statements in the same order, adds only read-only checks, drops no column (M1: a re-run of
// APPLY-0611 used to erase every "last used" stamp), ends with its ledger note (S10), and 0610's rules refuse a
// site on any studio's client list, its own studio's included (M2). The rules themselves are tried on a real
// database by tests/isolation/db_rules_test.mjs.
const root = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, root));
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
// statements outside comments, whitespace folded, split at the semicolons that end them (dollar-quoted bodies kept whole)
function statements(sql) {
  const text = sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  const out = []; let cur = '', inBody = false;
  for (const part of text.split(/(\$\$)/)) {
    if (part === '$$') { inBody = !inBody; cur += part; continue; }
    if (inBody) { cur += part; continue; }
    const bits = part.split(';');
    for (let i = 0; i < bits.length; i++) { cur += bits[i]; if (i < bits.length - 1) { out.push(cur.replace(/\s+/g, ' ').trim()); cur = ''; } }
  }
  if (cur.trim()) out.push(cur.replace(/\s+/g, ' ').trim());
  return out.filter(Boolean);
}
for (const [n, mig] of [[610, 'supabase/migrations/0610_studio_home_site.sql'], [611, 'supabase/migrations/0611_studio_last_used.sql']]) {
  const m = statements(read(mig)), p = statements(read(`docs/presence/APPLY-0${n}-prod.sql`));
  const extra = p.filter((s) => !m.includes(s));
  ok(`APPLY-0${n}: every statement of its migration, in the same order`, m.every((s, i) => p.indexOf(s) >= 0 && (i === 0 || p.indexOf(s) > p.indexOf(m[i - 1]))), JSON.stringify(m.filter((s) => !p.includes(s))).slice(0, 300));
  ok(`APPLY-0${n}: nothing more than read-only checks`, extra.every((s) => /^(with|select) /i.test(s) && !/\b(insert|update|delete|alter|drop|create|truncate)\b/i.test(s.replace(/'[^']*'/g, ''))), JSON.stringify(extra).slice(0, 300));
  ok(`APPLY-0${n} and 0${n}: no statement drops a column (M1)`, [...m, ...p].every((s) => !/\bdrop column\b/i.test(s)), JSON.stringify([...m, ...p].filter((s) => /\bdrop column\b/i.test(s))));
  ok(`APPLY-0${n}: ends with its ledger note, after the checks (S10)`, new RegExp(`^select public\\.presence_ledger_note\\(${n}, '[a-z_]+'\\)$`).test(p[p.length - 1]), p[p.length - 1]);
}
{
  const m = read('supabase/migrations/0610_studio_home_site.sql');
  ok('0610: wall 2 and the fill-in refuse a site on any client list, its own studio’s included (M2)', !/agency_id\s*<>/.test(m) && /select 1 from public\.presence_agency_clients c where c\.site_id = new\.home_site_id\s*\)/.test(m) && /not exists \(select 1 from public\.presence_agency_clients c where c\.site_id = one_site\.site_id\)/.test(m));
}
const passed = results.filter(Boolean).length;
console.log(`\n════ PEOPLE-R10 PACKS: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
