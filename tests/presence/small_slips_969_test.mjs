// Builder item 969: small slips from the review of Dec 13 that stood on no line. Pure.
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) pass++; else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// ── F849: the publish check named one line left from a layout in each section, so the second was only told once the first was put right ──
{
  const { layoutLineBlockers, layoutLineIn } = await import(`${P}/lib/sample_words_check.ts`);
  const { LAYOUT_SAMPLE_LINES } = await import(`${P}/lib/layout_sample_lines.ts`);
  const [a, b, c, d, e] = [...LAYOUT_SAMPLE_LINES].filter((l) => l.length < 60 && !/[.!?]$/.test(l));
  const say = (block) => layoutLineBlockers({ settings: { blocks: [block], blocks_src: [0], pages: [] } }).map((x) => x.message);
  const items = (...lines) => ({ type: 'features', title: 'Why us', items: lines.map((title) => ({ title, body: '' })) });
  eq('F849: one line left reads as it did', say(items(a)), [`“Why us” on your home page still has a line from its layout: “${a}”. Write your own words there, or delete the line.`]);
  eq('F849: two are both named, in one refusal', say(items(a, b)), [`“Why us” on your home page still has 2 lines from its layout: “${a}” and “${b}”. Write your own words there, or delete the lines.`]);
  eq('F849: the same line twice is named once', say(items(a, a)), [`“Why us” on your home page still has a line from its layout: “${a}”. Write your own words there, or delete the line.`]);
  eq('F849: five are counted, and three of them named', say(items(a, b, c, d, e)), [`“Why us” on your home page still has 5 lines from its layout: “${a}”, “${b}”, “${c}” and 2 more. Write your own words there, or delete the lines.`]);
  eq('F849: a section with none is never refused', say(items('Our own words')), []);
  eq('F849: the first line is still found on its own', layoutLineIn(items(b, a)), b);
}
console.log(`\n════ SMALL SLIPS (builder item 969): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
