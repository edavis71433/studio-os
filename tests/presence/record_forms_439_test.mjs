// ── The studio's name on a customer's record, and the bare Note box (sales item 439) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/record_forms_439_test.mjs
// A new invoice said "From your studio" where the studio's name goes, on every studio. Two causes, either enough alone: the
// page asked the shell for the name while it was still being read, before the shell was in, so it never asked; and the
// shell's answer (GET /portal/context) has no such name for a studio, so asking later would have said the same. The name is
// Business details' own, the one the invoice prints. And the Note of a cost was a bare browser box. Names are made up.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 500) : ''}`); };
const read = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url)), crm = read('crm.html');

// ── 1. the name ──
const NAME = (crm.match(/^const studioName=.*$/m) || [''])[0], KEPT = (crm.match(/^let IDENT_NAME=''/m) || [''])[0], FILL = (crm.match(/studioName\(\)\.then\(n=>\{const f=\$\('bf-from'\);.*?\}\);/) || [''])[0];
const FROM = (crm.match(/From (<span id="bf-from">)?\$\{esc\((.*?)\)\}(<\/span>)? · /) || [])[0] || '';
ok('the pieces are there: the read, the line and what fills it in', !!NAME && !!KEPT && !!FILL && FROM.includes('id="bf-from"'), { NAME, KEPT, FILL, FROM });
/** The form opened `times` times on a page whose server answers `answer` for Business details. */
const open = async (answer, times = 1) => {
  const asked = []; let span = null; const shown = [];
  const page = new Function('apiAg', 'esc', '$', `${NAME || 'const studioName=()=>Promise.resolve("");'}\n${KEPT || "let IDENT_NAME=''"};\nreturn { line: () => \`${FROM}\`, fill: () => { ${FILL} } };`)(
    async (path) => { asked.push(path); if (answer instanceof Error) throw answer; return answer; }, (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;'), () => span);
  for (let i = 0; i < times; i++) { const html = page.line(); span = { textContent: html.replace(/<[^>]+>/g, '').replace(/^From | · $/g, '') }; const first = span.textContent; page.fill(); await new Promise((r) => setTimeout(r, 0)); shown.push([first, span.textContent]); }
  return { asked, shown };
};
const good = { ok: true, body: { data: { business_name: 'Example Studio' } } };
let r = await open(good, 2);
ok('a new invoice says the studio’s own name, from Business details', r.asked[0] === '/identity' && r.shown[0][1] === 'Example Studio', r);
ok('…and the next form opened has it from the start', r.shown[1][0] === 'Example Studio', r.shown);
for (const [what, answer] of [['no name saved yet', { ok: true, body: { data: { business_name: null } } }], ['somebody who may not read it', { ok: false, status: 403, body: {} }], ['a read that fails', new Error('no connection')]]) { r = await open(answer); ok(`${what}: “your studio”, as a sentence`, r.shown[0][1] === 'your studio', r.shown); }
ok('the agreement written from here takes the same name (it did already)', /const biz=await studioName\(\);/.test(crm));
{ // why it stayed empty: the shell isn't in when this script runs, and its answer has no name to give
  const at = crm.indexOf('<script src="/shell.js" defer>'), ask = crm.search(/^if\(window\.ddsContext\)/m);
  ok('nothing on the page asks the shell while the page is still being read (shell.js comes in after it)', at > 0 && ask < 0, crm.slice(ask, ask + 160));
  const from = (f, a, b) => { const s = read('supabase/functions/presence/' + f), i = s.indexOf(a); return s.slice(i, s.indexOf(b, i)); };
  const answers = [from('routes/workspace.ts', '    site_role: role,\n    capabilities: caps,', '\n  } }, 200, cors);'), from('lib/studio_home.ts', '    site_role: null, capabilities: [], studio_only: true,', '\n  } }, 200,')];
  ok('…and the shell’s answer has no name of the studio’s own under either word it was asked for', answers.every((a) => a.length > 400 && !/^\s+(studio_name|business_name)\b/m.test(a)));
  ok('…so no page asks it for one', ['crm.html', 'pipeline.html', 'invoices.html', 'customers.html', 'contacts.html'].every((f) => !/ddsContext\(\)[^\n]*\.(studio_name|business_name)/.test(read(f))));
}

// ── 2. the box ──
/** Every box somebody types in on a form of the page, and whether something round it gives it its look: a row of the form (.brow2) or a label for one box (.docf-title). */
const boxes = (name) => {
  const a = crm.indexOf('host.innerHTML=`', crm.indexOf('function ' + name + '(')), html = crm.slice(a, crm.indexOf('`;', a)), open = [], out = [];
  for (const [, close, tag, rest] of html.matchAll(/<(\/?)(div|label|fieldset|input)\b([^>]*)>/g)) {
    if (tag !== 'input') { if (close) open.pop(); else open.push(rest); }
    else if (/type="(text|date)"/.test(rest)) out.push([/id="([^"]+)"/.exec(rest)[1], open.some((c) => /class="(brow2|docf-title)"/.test(c))]);
  }
  return out;
};
ok('both give a box the same border', /\.brow2 input,\.brow2 select\{[^}]*border:1px solid var\(--line\)/.test(crm) && /\.docf-title input\{[^}]*border:1px solid var\(--line\)/.test(crm));
for (const [what, name, ids] of [['a cost', 'costForm', 'co-label co-amt co-on co-note'], ['a payment', 'payForm', 'pf-amt pf-on pf-note pf-private']]) {
  const got = boxes(name);
  ok(`${what}: every box has its look, its Note too`, got.map((b) => b[0]).join(' ') === ids && got.every((b) => b[1]), got);
}

const bad = results.filter((x) => !x).length;
console.log(`\n════ A CUSTOMER'S RECORD: WHOSE INVOICE, AND THE NOTE BOX (sales 439): ${results.length - bad}/${results.length} PASSED ════`);
if (bad) Deno.exit(1);
