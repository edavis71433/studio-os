// ── Builder item 653: a label that wraps its box is a label; one padding for every form box ─────────
// Website health flagged "Form boxes without a label" for a label wrapping its radio buttons (seen on
// a live site after its Dec 7 publish), and the booking form's boxes had 10px padding against the
// Contact form's 12px. Here the health check runs through its own runner, and the booking boxes are
// read from the stylesheet every site carries.
//
//   deno run --allow-read --allow-env tests/presence/form_labels_653_test.mjs
import { OPTIMIZATION_PROVIDERS } from '../../supabase/functions/presence/optimization/providers.ts';
import { runProviders } from '../../supabase/functions/presence/evidence/providers.ts';
import { BLOCK_CSS } from '../../supabase/functions/presence/lib/site_blocks.ts';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE0 = { id: 's1', custom_domain: 'ex.example', netlify_site_id: 'nf', template_slug: 'harbor', template_version: '1.0.0', edition: 'presence' };
const input = (pages) => ({ site: SITE0, now: '2026-12-12T12:00:00Z', draft: { identity: {}, locations: [], offerings: [], testimonials: [], faqs: [], posts: [], redirects: [] }, live: null, lastLiveAt: null, everPublished: true, fileMap: {}, fileMapFrom: 'live', pages, mediaRows: [], usedMediaIds: [], liveFetch: { attempted: false }, opt: null });
const flagged = (body) => runProviders(input([{ path: '/contact/', html: `<html lang="en"><head><title>t</title></head><body>${body}</body></html>` }]), OPTIMIZATION_PROVIDERS.filter((p) => p.name === 'accessibility_deep')).items
  .filter((x) => x.type === 'accessibility.form_label_missing').map((x) => x.evidence?.count ?? x.payload?.count ?? x.count ?? 1);

ok('A1: a label wrapping its radio buttons labels them: nothing flagged', flagged('<fieldset><legend>When?</legend><label><input type="radio" name="w" value="am"> Morning</label><label><input type="radio" name="w" value="pm"> Afternoon</label></fieldset>').length === 0);
ok('A2: a label wrapping a box to type in, or a list to pick from, labels it too', flagged('<label>Your name <input name="n"></label><label>Size <select name="s"><option>S</option></select></label><label>Note <textarea name="t"></textarea></label>').length === 0);
ok('A3: a label tied by its for= still labels its box', flagged('<label for="e">Email</label><input id="e" name="e" type="email">').length === 0);
ok('A4: a box with no label at all is still flagged', flagged('<input name="q" type="text"><label for="other">Other</label>').length === 1);
ok('A5: a label wrapping a box but saying nothing doesn\'t count', flagged('<label><input type="checkbox" name="c"></label>').length === 1);
ok('A6: a box after a closed label is not inside it', flagged('<label>Name</label><input name="n">').length === 1);

const rule = (sel) => (BLOCK_CSS.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{[^}]*\\}')) || [''])[0];
ok('B1: the booking form\'s boxes and its date box have the Contact form\'s 12px padding', /padding:12px[;}]/.test(rule('.bk-field input,.bk-field textarea')) && /padding:12px[;}]/.test(rule('.bk-date')), rule('.bk-date'));

console.log(`\n════ BUILDER ITEM 653: FORM LABELS AND PADDING: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
