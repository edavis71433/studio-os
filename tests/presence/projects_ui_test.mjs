// ── projects.html: Studio App surface structural checks (P2-D-5 → slice 9) ───
//   deno run --allow-read tests/presence/projects_ui_test.mjs
// Not a browser test (that's the Playwright e2e suite). Confirms the page is on
// the ONE shared shell, uses the portal auth realm, wires to the real
// /projects/* endpoints, avoids anti-patterns (prompt/alert, a second config) —
// and, since redesign slice 9, carries the Lightning anatomy: the shared .lhead
// list-view header + sortable roster table, and the record page with breadcrumb,
// highlights panel, milestones-as-Path, and the two-column related-list body.
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const h = read('projects.html');
const nav = read('supabase/functions/presence/lib/navigation.ts');

ok('shell: loads the ONE shared shell (shell.js + shell.css)', /src="\/shell\.js"/.test(h) && /href="\/shell\.css"/.test(h));
ok('auth: uses the portal auth realm (dds-portal-auth) + supabase-js', /storageKey:'dds-portal-auth'/.test(h) && /supabase-js[-@]2\.45\.4/.test(h)); // [-@]: the pinned 2.45.4 build is now vendored (/vendor/supabase-js-2.45.4.js), no longer the CDN @-URL
ok('auth: sends a signed-out visitor to the STUDIO door (owner surface)', /studio\.html/i.test(h) && !/portal\.html/.test(h));
// Oct 2026 review: the scope is CONDITIONAL — once a ?client= scope resolves to a bridged
// customer (AG_MODE), the page reads the agency site, where projects live. That rule is
// checked in the browser, read by read (tests/e2e/projects.spec.ts "a client context lists
// that client’s projects", own-business-pages.spec.ts), since the page's calls go through
// the shell's API helper (builder item 101).
ok('config: single supabase config (prod ref)', /qksstlqzbhesadrrofgn/.test(h));
ok('wires: list + detail + report endpoints', /api\('\/projects'/.test(h) && /\/projects\/'\+id(\+td)?\)/.test(h) && /\/report'/.test(h));
ok('wires: task + milestone + status mutations', /\/tasks\/'\+/.test(h) && /\/milestones\/'\+/.test(h) && /\/status','POST'/.test(h));
ok('wires: deliverable upload (reuses the media store) + download', /\/deliverables\/upload-url','POST'/.test(h) && /\/deliverables\/'\+.*\/download/.test(h));
ok('wires: approvals decide + messages thread', /\/approvals\/'\+.*\/decide','POST'/.test(h) && /\/messages','POST'/.test(h));
ok('a11y/ux: no prompt()/alert()/confirm() — uses dialogs + ddsToast', !/\bprompt\(/.test(h) && !/\balert\(/.test(h) && !/\bconfirm\(/.test(h) && /ddsToast/.test(h));
ok('ux: valid next-stage buttons mirror the bounded ladders (no illegal jumps in UI)', /P_NEXT=\{active:\['on_hold','complete','archived'\]/.test(h) && /T_NEXT=\{todo:\['in_progress','blocked','done'\]/.test(h));
ok('ux: shared/internal tags reflect visibility; each step says who does it (Studio or Client) and a client\'s open step reads "Waiting on them"', /tag client/.test(h) && /s\.owner==='client'\?'Client':'Studio'/.test(h) && /waiting:'Waiting on them'/.test(h));   // builder items 573, 810
ok('ux: write controls are hidden for the client view (STUDIO gate)', /STUDIO\?/.test(h) && /NEW_OK=STUDIO&&!LOADED_IN/.test(h) && /\$\{NEW_OK\?'<button class="btn primary dds-ph-fill" id="newProject"/.test(h));
ok('slice 9: record body is the two-column related-list layout (main + rail)', /class="dgrid/.test(h) && /class="dside"/.test(h) && /class="dmain"/.test(h) && /#detailWrap\{max-width/.test(h));
ok('FIX B: a customer’s general (project-less) messages surface inside their view', /loadClientGeneral/.test(h) && /\/client-messages/.test(h) && /id="genList"/.test(h));
ok('nav: Projects is a primary outcome, gated to the relationship area', /single\('projects', 'Projects', '\/projects\.html'\)/.test(nav) && /if \(f\.hasRelationship\) single\('projects'/.test(nav));

// ── slice 9: the Lightning roster + record anatomy ──────────────────────────
ok('builder item 165: the one page header — the projects icon, #pagehead H1, refresh, the count line and the meta under it', /<header class="dds-ph">/.test(h) && /data-ic="projects"/.test(h) && /id="pagehead" tabindex="-1"/.test(h) && /id="refreshBtn"/.test(h) && /id="phLine"/.test(h) && /updatedLabel\(\)/.test(h));
ok('slice 9: sortable roster table in its own scroll container (aria-sort + th buttons)', /class="tscroll"/.test(h) && /aria-sort=/.test(h) && /data-sort=/.test(h) && /table aria-label="Projects"/.test(h));
ok('bold redesign: Board · List · Calendar, persisted (the old Cards choice opens the board)', /dds-display:projects/.test(h) && /id="dispBoard"/.test(h) && /id="dispTable"/.test(h) && /id="dispCal"/.test(h) && /if\(v==='cards'\)return 'board'/.test(h));
ok('slice 9: roster enrichment uses EXISTING routes only (per-project /report + /studio/customers), no fake numbers', /ensureReports/.test(h) && /ensureCustomers/.test(h) && /\/studio\/customers/.test(h) && /if\(!\(r&&r\.progress\)\)return '<span class="mutcell">—<\/span>'/.test(h));
ok('slice 9: record page breadcrumb (Projects › name)', /class="crumbs" aria-label="Breadcrumb"/.test(h) && /aria-current="page"/.test(h));
ok('slice 9: highlights panel tiles (Customer · Target · Progress · Waiting · Files)', /class="hl-panel"/.test(h) && /Waiting on them/.test(h) && /class="hl-k"/.test(h));
ok('builder item 810: ONE progress list, drawn from the server\'s steps (an older answer made into it), phases as headings', /function stepsOf\(data\)/.test(h) && /Array\.isArray\(data\.steps\)/.test(h) && /id="stepList"/.test(h) && /class="phase-h"/.test(h) && !/function pathHtml/.test(h) && !/id="msList"/.test(h) && !/id="tsList"/.test(h));
ok('builder item 810: one tick a row — a step PATCHes its task, a milestone with no steps of its own its milestone; no "Mark milestone complete" anywhere', /data-mdone=/.test(h) && /'\/projects\/'\+id\+'\/milestones\/'\+cb\.dataset\.mdone,'PATCH',\{status:cb\.checked\?'complete':'open'\}/.test(h) && !/>Mark milestone complete</.test(h) && !/id="msComplete"/.test(h));
ok('slice 9: Status ▾ popup carries the slice-2 contract (aria-haspopup + aria-expanded + Escape + delegated outside-click closer)', /aria-haspopup="menu"/.test(h) && /id="statusMenu"/.test(h) && /aria-expanded/.test(h) && /e\.key==='Escape'/.test(h) && /closest\('\.statusdd'\)/.test(h));
ok('slice 9: tasks are a checkbox list (done ⇄ todo) that keeps the other ladder moves', /data-tdone=/.test(h) && /checked\?'done':'todo'/.test(h) && /data-task=/.test(h));
ok('friendly empty states: no steps, nothing asked, no files', /No steps yet — add the first one\./.test(h) && /Nothing asked of them yet\./.test(h) && /No files yet — share the first one\./.test(h));
ok('builder item 810: one "Ask the client" (five kinds through one door) in place of + Request, Send the website draft, + Survey, + New website questionnaire and each file\'s Ask them to approve', /id="askClient"/.test(h) && /'\/projects\/'\+id\+'\/asks','POST',body\)/.test(h) && /\['question','A question'/.test(h) && /\['questionnaire','The questionnaire'/.test(h) && !/id="addAppr"/.test(h) && !/id="askDraft"/.test(h) && !/id="addSurvey"/.test(h) && !/id="addSiteQ"/.test(h) && !/data-ask="/.test(h) && !/>Ask them to approve</.test(h));
ok('builder item 810: Wrap up when every step is done — the kit, the review ask, monthly care, and End our work together apart at the foot', /function wrapHtml\(/.test(h) && /count\.done===count\.total/.test(h) && /id="wrapKit"/.test(h) && /'\/projects\/'\+id\+'\/wrap\/review','POST'/.test(h) && /id="wrapCare" href="\/crm\.html\?client_id=\$\{cid\}&next=1"/.test(h) && /class="wrap-leave/.test(h) && /&then=end/.test(h));

// ── anti-drift: the shared list-view anatomy has TEETH ──────────────────────
// customers.html / contacts.html carry the SAME core .lbtn block ("kept in sync
// by hand" — this pin makes the hand honest). Builder item 165: their headers
// are the one page header now (shell.css .dds-ph), so .lhead/.lrow1/.obj-ic/.lmeta
// are gone from both — and must stay gone, rather than drift back in one of them.
const CORE_SELECTORS = ['.lbtn', '.lbtn:hover'];
for (const n of ['customers.html', 'contacts.html']) {
  const src = read(n);
  ok(`builder item 165: ${n} draws the one page header, not the old list header`, /<header class="dds-ph">/.test(src) && !/class="(lhead|lrow1|obj-ic|lmeta)"/.test(src) && !/^\s*\.(lhead|lrow1|obj-ic|lmeta)\{/m.test(src));
}
const coreBlock = (src) => CORE_SELECTORS.map((sel) => {
  const m = src.match(new RegExp('^\\s*' + sel.replace(/[.:]/g, '\\$&') + '\\{[^}]*\\}', 'm'));
  return m ? m[0].trim() : 'MISSING ' + sel;
}).join('\n');
// builder item 165: projects.html left the group for the one page header (shell.css .dds-ph)
const blocks = { 'customers.html': coreBlock(read('customers.html')), 'contacts.html': coreBlock(read('contacts.html')) };
const drifted = Object.entries(blocks).filter(([, b]) => b !== blocks['customers.html']).map(([n]) => n);
ok('anti-drift: core .lbtn CSS identical across customers/contacts', drifted.length === 0,
  'drifted: ' + drifted.join(', ') + '\n' + Object.entries(blocks).map(([n, b]) => n + ':\n' + b).join('\n\n'));

const passed = results.filter((r) => r.p).length;
console.log(`\n════ PROJECTS UI (P2-D-5 structural → slice 9): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
