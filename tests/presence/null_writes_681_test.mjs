// ── No write sends null into a column the database holds NOT NULL (builder item 681) ───────────
//   deno run --allow-read tests/presence/null_writes_681_test.mjs
// Review Dec 13 (report 23 findings 3 to 5): the pretend database holds no rules, so a route that
// writes `x || null` into a NOT NULL column passes every suite and fails only on the real database:
// Add a booking on Dec 12 (item 654, then 719), "Contact + deal" for a free-tool lead with no email,
// a found Stripe payment with no id. Each answer was the same: send '' (or the column's own value),
// not null. This reads every column's rule from the migrations (schema_from_migrations.mjs) and
// every insert and update the server writes inline (`svc('table', { method: 'POST'|'PATCH', body:
// JSON.stringify({ … }) })`), and fails on a NOT NULL column given `null`, `… || null` or `… ?? null`.
// The walls job then tries real inserts on a scratch copy of the real tables (tests/isolation/).
import { schemaFromMigrations } from './schema_from_migrations.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const S = schemaFromMigrations();
ok('the migrations give the five tables the review named, with their NOT NULL columns',
  ['presence_contacts', 'presence_appointments', 'presence_invoices', 'presence_media', 'presence_form_submissions'].every((t) => S[t]?.site_id?.notNull) && S.presence_contacts.email?.notNull && S.presence_appointments.customer_phone?.notNull && S.presence_invoices.paid_ref?.notNull);

// The object literal that starts at `open` ({), up to its own closing brace.
function objectAt(src, open) {
  let depth = 0, q = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') { depth--; if (depth === 0) return src.slice(open + 1, i); }
  }
  return '';
}
// The top-level `key: value` pairs of an object literal's body.
function pairs(body) {
  const out = []; let depth = 0, q = null, cur = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (q) { cur += c; if (c === '\\') { cur += body[++i] || ''; } else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; cur += c; continue; }
    if ('{([' .includes(c)) depth++; else if ('})]'.includes(c)) depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((p) => /^\s*(\w+)\s*:\s*([\s\S]*?)\s*$/.exec(p)).filter(Boolean).map((m) => [m[1], m[2]]);
}

const files = [];
(function walk(dir) {
  for (const e of Deno.readDirSync(new URL(dir, ROOT))) {
    const p = `${dir}${e.name}`;
    if (e.isDirectory) walk(`${p}/`); else if (p.endsWith('.ts')) files.push(p);
  }
})('supabase/functions/');

const NULLISH = /(^null$|\|\|\s*null$|\?\?\s*null$)/;
const found = [];
let writes = 0;
for (const f of files) {
  const src = read(f);
  for (const m of src.matchAll(/svc\(\s*[`'"]([a-z_]+)[?`'"]/g)) {
    const table = m[1];
    if (!S[table]) continue;
    // the call's own text: from svc( to its closing bracket, so a later call is never read as this one's
    const open = src.indexOf('(', m.index);
    const call = 'svc(' + objectAt(src, open) + ')';
    const method = /method:\s*'(POST|PATCH)'/.exec(call);
    const body = /body:\s*JSON\.stringify\(\{/.exec(call);
    if (!method || !body) continue;
    writes++;
    for (const [col, val] of pairs(objectAt(call, body.index + body[0].length - 1))) {
      if (S[table][col]?.notNull && NULLISH.test(val.trim())) {
        const line = src.slice(0, m.index).split('\n').length;
        found.push(`${f.replace('supabase/functions/', '')}:${line} ${table}.${col} = ${val.trim().slice(0, 50)}`);
      }
    }
  }
}
// Known and owned: each is fixed by the item named, in its own session's pull request this round.
// The list may only shrink; a line here that no longer matches is reported, so it can be taken off.
const KNOWN = {
  'presence/routes/prospects.ts presence_contacts.email': 'sales item 356 (sales-r9): a free-tool lead with no email',
  'presence/commerce/stripe_check.ts presence_invoices.paid_ref': 'the found Stripe payment with no id (review 23 #4, money-r9)',
};
const key = (h) => { const m = /^(\S+?):\d+ (\w+\.\w+) /.exec(h); return m ? `${m[1]} ${m[2]}` : h; };
const unknown = found.filter((h) => !KNOWN[key(h)]);
ok(`no inline write sends null into a NOT NULL column (${writes} inserts and updates read)`, writes > 150 && unknown.length === 0, unknown.slice(0, 8).join(' | '));
const gone = Object.keys(KNOWN).filter((k) => !found.some((h) => key(h) === k));
for (const k of Object.keys(KNOWN)) if (!gone.includes(k)) console.log(`NOTE  still to fix: ${k}, ${KNOWN[k]}`);
if (gone.length) console.log(`NOTE  fixed now, take off the list: ${gone.join(', ')}`);

const passed = results.filter((r) => r.p).length;
console.log(`\n════ NULL INTO NOT NULL (ITEM 681): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
