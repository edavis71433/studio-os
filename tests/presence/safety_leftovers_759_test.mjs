// ── Small safety leftovers (builder item 759) ───────────────────────────────────────────────────
//   deno run --allow-read --allow-env tests/presence/safety_leftovers_759_test.mjs
//   · review L08 #14h: a published page whose words mention "Content-Security-Policy" got no rule
//     tag, because the check looked for the words anywhere in the page, not for the tag;
//   · review L04 #17e: the AI crawler list lacked Meta's fetcher and its model-training bot.
// The links for loose ids (0577) are tried on a real database in the walls job
// (tests/isolation/db_rules_test.mjs).
import { injectCsp, PUBLISHED_CSP } from '../../supabase/functions/presence/lib/render.ts';
import { AI_CRAWLERS } from '../../supabase/functions/presence/lib/ai_crawlers.ts';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const TAG = `<meta http-equiv="Content-Security-Policy" content="${PUBLISHED_CSP}">`;

const about = '<!doctype html><html><head><title>Security</title></head><body><p>We send a Content-Security-Policy header on every page.</p></body></html>';
ok('a page whose words mention Content-Security-Policy still gets the rule tag (was: none)', injectCsp({ 'security/index.html': about })['security/index.html'].includes(TAG));
const once = injectCsp({ 'index.html': '<html><head></head><body>Hi</body></html>' });
ok('…a plain page gets it once, and a second pass adds no second tag', once['index.html'].split(TAG).length === 2 && injectCsp(once)['index.html'].split(TAG).length === 2);
ok('the AI crawler list holds Meta\'s crawler, its fetcher and its training bot', ['meta-externalagent', 'meta-externalfetcher', 'facebookbot'].every((b) => AI_CRAWLERS.includes(b)));

const passed = results.filter((r) => r.p).length;
console.log(`\n════ SAFETY LEFTOVERS (ITEM 759): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
