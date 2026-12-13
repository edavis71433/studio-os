// ── Round eight (Dec 13 review, report 23 findings 1 and 2): two database rules match the code ──
//   deno run --allow-read --allow-env tests/presence/db_rules_dec13_test.mjs
// Finding 1: the files table's rule (presence_media_mime_check) allowed five kinds, while the server
// takes 25 for the studio (lib/client_files.ts STUDIO_KINDS), so every Word file, spreadsheet, zip,
// video, GIF or iPhone photo a client sent was refused. The pretend database holds no rules, so the
// suites that send one passed. Finding 2: the change log's no-change trigger fired on the cascade
// when a site was deleted, so no site could be. The SQL is the contract here, so this suite reads
// it: the newest migration that sets each rule, and its apply pack, must say what the code needs.
// The rules are proven on a real database by tests/isolation/db_rules_test.mjs before every release.
// (text_checks_ratchet_test.mjs allows reading a migration's SQL where the text is the contract.)
const ROOT = new URL('../../', import.meta.url);
const { STUDIO_FILE_MIME } = await import('../../supabase/functions/presence/lib/client_files.ts');
const { IMAGE_MIME, DOC_MIME } = await import('../../supabase/functions/presence/lib/media.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const sqlOf = (p) => { try { return Deno.readTextFileSync(new URL(p, ROOT)).split('\n').map((l) => l.replace(/--.*$/, '')).join('\n'); } catch { return ''; } };
const migrations = [...Deno.readDirSync(new URL('supabase/migrations/', ROOT))].map((e) => e.name).filter((n) => /^\d{4}_.*\.sql$/.test(n)).sort();
/** The newest migration whose statements (comments left out) match `re`, and that match. */
function newest(re) {
  for (const f of [...migrations].reverse()) { const m = sqlOf(`supabase/migrations/${f}`).match(re); if (m) return { file: f, m }; }
  return null;
}
const packOf = (f) => `docs/presence/APPLY-${f.slice(0, 4)}-prod.sql`;

// ═══ 1. the files table takes every kind the server takes ═══
const RULE = /add constraint presence_media_mime_check\s+check \(mime in \(([^)]*)\)\)/;
const kindsIn = (list) => new Set([...list.matchAll(/'([^']*)'/g)].map((x) => x[1]));
const rule = newest(RULE);
const allowed = rule ? kindsIn(rule.m[1]) : new Set();
const needed = new Set(['', ...STUDIO_FILE_MIME, ...IMAGE_MIME, ...DOC_MIME]);
const missing = [...needed].filter((k) => !allowed.has(k));
ok('the files table allows every kind the server takes, and none (was: 5 of 26, from 0065)', missing.length === 0, `${rule?.file}: missing ${missing.join(', ')}`);
const extra = [...allowed].filter((k) => !needed.has(k));
ok('…and no kind the server doesn\'t take', extra.length === 0, extra.join(', '));
const packRule = rule ? sqlOf(packOf(rule.file)).match(RULE) : null;
ok('…and its apply pack sets the same rule', !!packRule && JSON.stringify([...kindsIn(packRule[1])].sort()) === JSON.stringify([...allowed].sort()));

// ═══ 2. the change log's trigger lets a site's rows go with the site ═══
const TRIGGER = /create trigger presence_change_events_immutable\s+before update or delete on public\.presence_change_events\s+for each row(?:\s+when \((.+?)\))?\s+execute function public\.presence_block_update\(\);/;
const trig = newest(TRIGGER);
ok('the change log refuses only a direct change, so a site\'s log goes with it (was: every cascade refused, from 0015)', !!trig && /^pg_trigger_depth\(\) = 0$/.test(String(trig.m[1] || '')), `${trig?.file}: when (${trig?.m[1] ?? 'nothing'})`);
const packTrig = trig ? sqlOf(packOf(trig.file)).match(TRIGGER) : null;
ok('…and its apply pack makes the same trigger', !!packTrig && packTrig[1] === trig.m[1]);

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
