// ── Builder items 705 and 722, the parts left from round eight ──
//   deno run --allow-read --allow-env --allow-net tests/presence/versions_band_705_722_test.mjs
// 705 (review Dec 13, 11 d5): Versions' Look on the version that is live said "this is not the live site".
// 722 (review Dec 13, 25 #11): an Online booking section with a colour theme was painted as a box mid-page,
// because the booking script followed the section inside its html and the band step couldn't find its end.
import { previewBadgeHtml } from '../../supabase/functions/presence/lib/preview_env.ts';
import { validateBlocks, renderSiteBlocks } from '../../supabase/functions/presence/lib/site_blocks.ts';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown.ts';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// ═══ 705: the banner on a kept version ═══
{
  const live = previewBadgeHtml('Corner Cuts', 'live'), earlier = previewBadgeHtml('Corner Cuts', 'earlier'), draft = previewBadgeHtml('Corner Cuts');
  ok('705a: the version that is live says so', /This is Corner Cuts’s live site, as visitors see it now\./.test(live) && !/not the live site/.test(live), live);
  ok('705b: an earlier version says visitors don\'t see it', /An earlier version of Corner Cuts\. Visitors see your live site, not this\./.test(earlier));
  ok('705c: the draft is still "not the live site"', /this is not the live site/.test(draft));
  const route = Deno.readTextFileSync(new URL('../../supabase/functions/presence/routes/preview.ts', import.meta.url));
  ok('705d: the preview compares the version opened with the one live now', /what = liveId === publishId \? 'live' : 'earlier'/.test(route) && /injectPreviewBadge\(html!, bizName, what\)/.test(route));
}

// ═══ 722: a coloured booking section is a full band ═══
{
  const ctx = { esc, attr, safeHref, formEndpoint: 'https://fn.example/forms/s1', bookEndpoint: 'https://fn.example/book/s1' };
  const blocks = validateBlocks([{ type: 'booking', title: 'Book a visit', intro: 'Pick a service, then a time.', look: { background: 'tinted' } }]);
  const [b] = renderSiteBlocks(blocks, ctx);
  const html = b?.html || '';
  const open = /^<section[^>]*class="([^"]*)"[^>]*>/.exec(html);
  ok('722a: the colour is on the full-width section, not a box with the page colour either side', !!open && /block--bg-tint/.test(open[1]) && !/(?:^| )wrap(?: |$)/.test(open[1]) && /^<section[^>]*><div class="wrap">/.test(html), html.slice(0, 200));
  ok('722b: the booking script still follows the section', /<\/section><script[\s>]/.test(html) || /<\/section>\s*<script/.test(html), html.slice(-200));
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ VERSIONS LOOK + BOOKING BAND (builder 705, 722): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
