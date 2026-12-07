// ── Builder item 463 again (Dec 7 live check): every section comes to rest where it belongs ──────
// With Slide, every second section (the right-hand ones) stayed 40px to the right after it came
// in: cut off at the right edge on an iPhone, 40px off on a computer. Its starting rule came after
// the rule that brings a section in, at the same weight, so it won. Here, for every motion, the
// `transform` a section has before and after it comes in, worked out the way CSS does (weight,
// then order), for a left-hand section and a right-hand one. The browser spec
// (tests/e2e/published-sites-nov-29.spec.ts) measures the same on a computer and a phone.
//
//   deno run --allow-read tests/presence/motion_slide_463_test.mjs
import { MOTIONS, MOTION_CSS } from '../../supabase/functions/presence/lib/site_motion.ts';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

// The rules inside a motion's one @media block, in order: [selector, declarations].
const rules = (css) => [...css.slice(css.indexOf('{') + 1, css.lastIndexOf('}')).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
// The weight a selector list gives `main>section` with these classes (its classes count, as every
// one here is main>section plus classes), or -1 when no part of it matches.
const weight = (selector, classes) => Math.max(-1, ...selector.split(',').map((one) => {
  const m = /^main>section((?:\.[\w-]+)*)$/.exec(one.trim());
  const need = m ? m[1].split('.').filter(Boolean) : null;
  return need && need.every((c) => classes.includes(c)) ? need.length : -1;
}));
// The transform such a section ends up with: the heaviest matching rule, the later of equals.
const transformOf = (css, classes) => {
  let won = null, w = -1;
  for (const [selector, decls] of rules(css)) {
    const t = /(?:^|;)transform:([^;]+)/.exec(decls), k = weight(selector, classes);
    if (t && k >= 0 && k >= w) { w = k; won = t[1].trim(); }
  }
  return won;
};
const LEFT = ['dds-rise'], RIGHT = ['dds-rise', 'dds-alt'];
const IN = (c) => [...c, 'dds-up'];

// ═══ A. once in, every section rests with no transform ═══
for (const m of MOTIONS) {
  eq(`A ${m}: a section that has come in rests where it belongs, on either side`, [transformOf(MOTION_CSS[m], IN(LEFT)), transformOf(MOTION_CSS[m], IN(RIGHT))], ['none', 'none']);
}

// ═══ B. where each waits before it comes in ═══
eq('B1: Slide: a left-hand section waits 40px to the left, a right-hand one 40px to the right', [transformOf(MOTION_CSS.slide, LEFT), transformOf(MOTION_CSS.slide, RIGHT)], ['translateX(-40px)', 'translateX(40px)']);
eq('B2: Gentle and Zoom wait a little lower, Scale a touch smaller, the same on both sides',
  [transformOf(MOTION_CSS.gentle, RIGHT), transformOf(MOTION_CSS.zoom, RIGHT), transformOf(MOTION_CSS.scale, RIGHT)], ['translateY(18px)', 'translateY(18px)', 'scale(.94)']);

// ═══ C. the check reads the cascade, not the text: the order found live fails it ═══
{
  const live = MOTION_CSS.slide.replace('main>section.dds-rise.dds-alt{transform:translateX(40px)}', '').replace('main{overflow-x:clip}', 'main>section.dds-rise.dds-alt{transform:translateX(40px)}main{overflow-x:clip}');
  ok('C1: with the right-hand start after the rule that brings it in, as was live, a right-hand section stays 40px off', live !== MOTION_CSS.slide && transformOf(live, IN(RIGHT)) === 'translateX(40px)' && transformOf(live, IN(LEFT)) === 'none');
}

console.log(`\n════ BUILDER ITEM 463: SLIDE COMES TO REST: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
