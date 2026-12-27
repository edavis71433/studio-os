// ── The sixth full review (Dec 13 2026), round eight, 02 #5: Call dials the number in the box ─────
//   deno run --allow-read --allow-env tests/presence/call_number_dec_13_test.mjs
//
// Every Call link kept only the digits of the phone box, each in its own way: "(818) 555-0147 ext. 12"
// dialled 818555014712 from the footer and 8185550147 from the header on the same site, "1-800-GO-PLUMB"
// dialled 1800, and "818.555.0147 or 818.555.0199" one 20-digit number. One rule now (lib/phone_bar.ts
// dialNumber): the first number in the box, an extension and a second number left out, a vanity
// number's letters turned into the keypad's digits. Here the rule, then every Call link on whole sites
// drawn by every template with each kind of phone box.
const P = '../../supabase/functions/presence';
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { TEMPLATES, fullFixture } = await import('./full_fixture.mjs');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

// ═══ A · the rule ═══
let dialNumber = null;
try { ({ dialNumber } = await import(`${P}/lib/phone_bar.ts`)); } catch { /* */ }
ok('A0: there is one rule for the number a Call link dials', typeof dialNumber === 'function');
const dial = (x) => (dialNumber ? dialNumber(x) : null);
const CASES = [
  ['(818) 555-0147 ext. 12', '8185550147', 'an extension is left out'],
  ['818-555-0147 x12', '8185550147', '…written "x12" too'],
  ['1-800-GO-PLUMB', '18004675862', 'a vanity number dials its keypad digits'],
  ['1-800-FIX-PIPE', '18003497473', '…an X inside a word is a letter, not an extension'],
  ['818.555.0147 or 818.555.0199', '8185550147', 'of two numbers, the first'],
  ['(818) 555-0147, cell (818) 555-0199', '8185550147', '…after a comma too'],
  ['818 555 0147 818 555 0199', '8185550147', '…or with nothing between them'],
  ['Tel: 818-555-0147', '8185550147', 'a label before the number is skipped'],
  ['818-555-0147 Main office', '8185550147', 'words after it are left out'],
  ['+44 20 7946 0958', '+442079460958', 'a number with a + keeps it, at the start'],
  ['555-0147', '5550147', 'a local number of 7 digits dials'],
  ['818/555-0147', '8185550147', 'a slash inside a number is part of it'],
  ['818-555-0147 / 818-555-0199', '8185550147', '…while a slash with a space beside it starts a second one'],
  ['(818) 555\u20130147', '8185550147', 'an en dash is a hyphen'],
  ['818\u2014555\u20140147', '8185550147', '…and an em dash'],
  ['818\u2011555\u20110147', '8185550147', '…and a non-breaking hyphen'],
  ['818\u2212555\u22120147', '8185550147', '…and a minus sign'],
  // Dec 26: how long a number may be was asked before its first digits were read, so one typed in a single piece was cut at
  // ten: 18185550147 dialled 1818555014, somebody else's number, from every Call link of the site
  ['18185550147', '18185550147', 'eleven digits in one piece, the 1 in front, are all dialled'],
  ['18185550147 ext 4', '18185550147', '…with an extension after them too'],
  ['81855501479', '8185550147', '…while ten without the 1 stop at ten'],
  ['02079460958', '02079460958', 'a number that starts with 0 is dialled whole, in one piece too'],
  ['1800', '', 'fewer than 7 digits is no number'],
  ['call us', '', 'words alone are no number'],
];
for (const [box, want, why] of CASES) ok(`A: ${why}: "${box}" dials ${want || 'nothing'}`, dial(box) === want, `got ${JSON.stringify(dial(box))}`);

// ═══ B · every Call link on a whole site, every template ═══
const SITE = { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111', formEndpoint: 'https://fn.example/functions/v1/presence/forms/x/submit', bookEndpoint: 'https://fn.example/functions/v1/presence/book/11111111-1111-4111-8111-111111111111' };
const telsOf = (files) => [...new Set(Object.entries(files).filter(([k, v]) => k.endsWith('.html') && typeof v === 'string').flatMap(([, v]) => [...v.matchAll(/href="tel:([^"]*)"/g)].map((m) => m[1])))];
for (const [box, want] of [['(818) 555-0147 ext. 12', '8185550147'], ['1-800-GO-PLUMB', '18004675862'], ['818.555.0147 or 818.555.0199', '8185550147']]) {
  const wrong = [];
  for (const slug of TEMPLATES) {
    const drawn = async (phone) => {
      const snap = fullFixture(slug);
      snap.content.identity = { ...snap.content.identity, phone };
      for (const l of snap.content.locations || []) l.phone = phone;
      snap.content.settings = { ...snap.content.settings, style: { ...(snap.content.settings?.style || {}), phone_bar: 'light' } };
      return telsOf(await renderSnapshot(snap, SITE));
    };
    // the sample's own words carry a link to a number of their own; only the links the box makes count
    const own = new Set(await drawn(''));
    const tels = (await drawn(box)).filter((t) => !own.has(t));
    if (!tels.length || tels.some((t) => t !== want)) wrong.push(`${slug}: ${tels.join(' ') || 'no Call link'}`);
  }
  ok(`B: with "${box}" in the box, every Call link on every template dials ${want}`, !wrong.length, wrong.join(' | '));
}

const fails = results.filter((r) => !r.p);
console.log(`\n════ CALL DIALS THE NUMBER IN THE BOX (review Dec 13, 02 #5): ${results.length - fails.length}/${results.length} PASSED ════`);
if (fails.length) { for (const f of fails) console.log(' FAIL:', f.n); Deno.exit(1); }
