// ── Builder item 463 again (Dec 7 live check): every section comes to rest where it belongs ──────
// With Slide, every second section (the right-hand ones) stayed 40px to the right after it came
// in: cut off at the right edge on an iPhone, 40px off on a computer. Its starting rule came after
// the rule that brings a section in, at the same weight, so it won. Since builder item 940 where a
// section starts is said only in the run that brings it in (dds-in, its first step alone), so there
// is no resting place to get wrong. Here, for every motion, whatever a rule leaves on a section
// that waits or has come in, on either side, and the side each section comes from. The browser spec
// (tests/e2e/published-sites-nov-29.spec.ts) measures where they rest on a computer and a phone.
//
//   deno run --allow-read tests/presence/motion_slide_463_test.mjs
import { MOTIONS, MOTION_CSS } from '../../supabase/functions/presence/lib/site_motion.ts';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

// A motion's rules and its runs apart: [selector, declarations], and what each run says.
const runsOf = (css) => [...css.matchAll(/@keyframes ([\w-]+)\{((?:[^{}]*\{[^{}]*\})*)\}/g)].map((m) => [m[1], m[2]]);
const rulesOf = (css) => { const flat = css.slice(css.indexOf('{') + 1, css.lastIndexOf('}')).replace(/@keyframes [\w-]+\{(?:[^{}]*\{[^{}]*\})*\}/g, ''); return [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]); };
// Every rule that moves a section of the page itself (not a button or a photo under the pointer, and not the welcome photo).
const moves = (css) => rulesOf(css).filter(([sel, d]) => /(?:^|;)(?:transform|translate|scale|left|right|margin)[^:]*:/.test(d) && sel.split(',').some((one) => /(?:^|[>\s])section\b|\.dds-/.test(one.trim())));

// ═══ A. nothing moves a section at rest, waiting or come in ═══
for (const m of MOTIONS) {
  eq(`A ${m}: no rule moves a section, on either side`, moves(MOTION_CSS[m]), []);
  const run = runsOf(MOTION_CSS[m]).find(([n]) => n === 'dds-in')?.[1] || '';
  ok(`A ${m}: the run says only where a section starts, so it ends where the section is`, /^from\{[^{}]*\}$/.test(run), run);
  ok(`A ${m}: and holds that start only until it begins, never after it ends`, /\.dds-up\{animation:dds-in [\d.]+s ease backwards\}/.test(MOTION_CSS[m]) && !/dds-in[^;}]*(?:both|forwards)/.test(MOTION_CSS[m]));
}

// ═══ B. the side each section comes from ═══
{
  const sides = rulesOf(MOTION_CSS.slide).flatMap(([sel, d]) => { const x = /--dds-x:(-?\d+px)/.exec(d); return x ? [[sel, x[1]]] : []; });
  eq('B1: Slide: from the left, and the third, fifth and every second one after from the right', sides, [['main', '-40px'], ['main>section:nth-of-type(2n+3)', '40px']]);
  ok('B2: that side is what its run starts from', MOTION_CSS.slide.includes('from{opacity:0;translate:var(--dds-x)}'));
  ok('B3: the page is clipped sideways, so nothing off to the side can be dragged into view', /main\{overflow-x:clip;/.test(MOTION_CSS.slide));
  ok('B4: no other motion comes from a side', MOTIONS.every((m) => m === 'slide' || !MOTION_CSS[m].includes('--dds-x')));
}

// ═══ C. the check reads the rules: the fault found live fails it ═══
{
  const live = MOTION_CSS.slide.replace('main{overflow-x:clip;', 'main>section.dds-rise.dds-alt{transform:translateX(40px)}main{overflow-x:clip;');
  ok('C1: with a right-hand start of its own beside the run, as was live, the check fails', live !== MOTION_CSS.slide && moves(live).length === 1);
}

console.log(`\n════ BUILDER ITEM 463: SLIDE COMES TO REST: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
