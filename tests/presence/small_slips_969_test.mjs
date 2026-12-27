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

// ── F846: a whole sentence on what makes them different was the big headline of a first draft, five lines of it, in the newer openings ──
{
  const { ownWordsPlace } = await import(`${P}/lib/new_site_answers.ts`);
  const { fullFixture } = await import('./full_fixture.mjs');
  const { renderSnapshot } = await import(`${P}/lib/render.ts`);
  const SHORT = 'Same-day visits, upfront prices, and we clean up after.', LINE = 'We cut and color for every texture, we never rush you out, and the first look at your hair is on us.';
  eq('F846: a short answer is the line under the name', ownWordsPlace(SHORT), { tagline: SHORT });
  eq('F846: a sentence stands whole as the opening’s second line', ownWordsPlace(LINE), { opening_more: LINE });
  eq('F846: sixty letters is still short, and one more is not', [60, 61].map((n) => Object.keys(ownWordsPlace('a'.repeat(n)))), [['tagline'], ['opening_more']]);
  eq('F846: letters are counted as they are read, not as they are stored', Object.keys(ownWordsPlace('🌿'.repeat(60))), ['tagline']);
  for (const opening of ['panel', 'editorial', 'type']) {
    const snap = fullFixture('atelier');
    snap.content.identity = { ...snap.content.identity, business_name: 'Willow Hair Room', tagline: '', opening_more: '', ...ownWordsPlace(LINE) };
    snap.content.settings = { ...snap.content.settings, hero_layout: opening };
    const html = String((await renderSnapshot(snap, { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' }))['index.html']);
    const h1 = (/<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(html) || [''])[0], more = (/<p class="op-line op-more"[^>]*>([\s\S]*?)<\/p>/.exec(html) || [])[1];
    ok(`F846: in the '${opening}' opening the headline is the name, and the sentence is under it`, h1.replace(/<[^>]+>/g, '') === 'Willow Hair Room' && more === LINE, `${h1} / ${more}`);
  }
}

// ── F870: a color of 5 or 7 digits was taken, and drew as no color at all ──
{
  const { validateThemeTokens, ALLOWED_TOKENS } = await import(`${P}/lib/devmode.ts`);
  const takes = (k, v) => k in validateThemeTokens({ [k]: v }).tokens;
  const colors = ALLOWED_TOKENS.filter((k) => takes(k, '#8a2b3c'));
  ok('F870: a look’s ten colors', colors.length === 10, colors.join(', '));
  eq('F870: a color has 3, 4, 6 or 8 digits, in each of them', colors.flatMap((k) => ['#abc', '#AbCd', '#aabbcc', '#aabbccdd'].filter((v) => !takes(k, v)).map((v) => `${k} refuses ${v}`)), []);
  eq('F870: 5 and 7 digits are refused, as 2 and 9 were', colors.flatMap((k) => ['#abcde', '#aabbccd', '#ab', '#aabbccdde', 'aabbcc', '#abcdeg'].filter((v) => takes(k, v)).map((v) => `${k} takes ${v}`)), []);
}

// ── F833: "#1" taken out of what a picture should show left its "#" behind, and "No. 1" its "No." ──
{
  const { scrubClaims } = await import(`${P}/visual/brief.ts`);
  const said = ['the #1 taco stand in Burbank', 'our # 1 plate', 'the No. 1 taco stand', 'the no.1 plate', 'the number 1 plate'];
  eq('F833: the whole claim goes', said.map((x) => scrubClaims(x).safe), ['the taco stand in Burbank', 'our plate', 'the taco stand', 'the plate', 'the plate']);
  eq('F833: and the whole claim is what it says it left out', said.map((x) => scrubClaims(x).removed), [['#1'], ['# 1'], ['No. 1'], ['no.1'], ['number 1']]);
  eq('F833: a number that is no claim stays', ['a #10 envelope on a desk', 'casino chips, 21 of them', 'no 12 inch pan'].map((x) => scrubClaims(x)), [['a #10 envelope on a desk', []], ['casino chips, 21 of them', []], ['no 12 inch pan', []]].map(([safe, removed]) => ({ safe, removed })));
}
console.log(`\n════ SMALL SLIPS (builder item 969): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
