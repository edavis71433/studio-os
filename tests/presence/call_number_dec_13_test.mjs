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
  ['02079460958', '02079460958', 'a number that starts with 0 is dialled whole, in one piece too'],
  // Dec 27: a number we can't be sure of has no Call link. It was cut to ten digits, which can ring a stranger: a number from
  // abroad with no plus in front, or one with a digit too many
  ['442079460958', '', 'a number from abroad in one piece, with no plus, is not cut to ten digits'],
  ['44 20 7946 0958', '', '…nor in pieces'],
  ['33 1 42 68 53 00', '', '…nor any other country’s'],
  ['81855501479', '', 'one digit too many is no number'],
  ['181855501479', '', '…nor with its 1'],
  ['+44 20 7946 0958 020 7946 0959', '', '…nor two numbers from abroad run together'],
  ['Tel 2 818 555 0142', '', 'a number of its own in front of it is not dialled with it'],
  ['555-0142 555-0199', '', 'two local numbers with nothing between them are not made into one'],
  // the ones we can be sure of
  ['24/7 818-555-0142', '8185550142', '"24/7" in front is not part of the number'],
  ['555-0142 24/7', '5550142', '…nor behind it'],
  ['Open 24-7: 818-555-0142', '8185550142', '…nor written 24-7'],
  ['(818) 24-7-HELP', '8182474357', '…but in the middle of a number it is the number'],
  ['+44 800 24-7 1234', '+448002471234', '…abroad too'],
  ['Line 2: 555-0142', '', 'a 2 before a colon is not the number’s first digit'],
  ['818-555-0142: ask for Jo', '8185550142', 'a colon after the number ends it'],
  ['\u202a(818) 555-0142\u202c', '8185550142', 'copied from Contacts, with marks nobody sees around it'],
  ['818\u2022555\u20220142', '8185550142', 'dots between its parts'],
  ['(818) \u00b7 555 \u00b7 0142', '8185550142', '…with a space on each side of them too'],
  ['555-0142 \u2022 2 locations', '5550142', '…but a dot between the number and other words is not one of its own'],
  ['+52 55 1234 5678 \u2022 24 horas', '+525512345678', '…nor abroad'],
  ['Since 1998 \u2022 555-0142', '', '…nor behind a year'],
  ['+61 412 345 678 \u2022 123 Main St', '+61412345678', '…nor in front of a street'],
  ['818-555-0142 \u2022 818-555-0199', '8185550142', '…and the first of two numbers is dialed'],
  ['Suite 500 \u2022 555-0142', '', '…never a room number for an area code'],
  ['(818) 555\u00b70142', '8185550142', 'one dot, when the area code stands in brackets'],
  ['+61\u00b7412\u00b7345\u00b7678', '+61412345678', 'dots in a number from abroad'],
  ['+61\u00b7412\u00b7345\u00b7678\u00b724 horas', '', '…but not when it can\'t be told where it ends'],
  ['555-0142 8:30-5', '5550142', 'a time behind the number is not part of it'],
  ['+44 20 7946 0958 9:00-17:00', '+442079460958', '…nor abroad'],
  ['24 hr line 818-555-0142', '8185550142', '…nor "24 hr"'],
  ['24-hour (818) 555-0142', '8185550142', '…nor "24-hour"'],
  ['+44 (0)20 7946 0958', '+442079460958', 'the (0) that is only for calls inside the country is left out'],
  ['0044 (0)20 7946 0958', '00442079460958', '…with 00 for the plus too'],
  ['+39 (0)6 555 0142', '+39065550142', '…but Italy’s is always dialled'],
  ['+1 818 555 0142 818 555 0199', '+18185550142', 'of two numbers with nothing between them, the first, with its +1 too'],
  ['818-555-0142ext5', '8185550142', 'an extension with no space before it is left out'],
  ['1800GOPLUMB', '18004675862', 'a vanity number in one piece'],
  ['1-800-GO-PLUMBING', '18004675862', '…and one with letters to spare'],
  ['1 800 GOT JUNK?', '18004685865', '…or a question mark after it (it dialled 1800468)'],
  ['1-800-GOT junk', '', '…but not one whose end isn’t spelled for the keypad'],
  ['818 555 O142', '', 'a letter O typed for a 0 is not the keypad’s 6'],
  ['818-555-0142: ask for Jo', '8185550142', 'a colon after the number is not part of it'],
  ['555-0142 OFFICE', '5550142', 'a word in capitals after a whole number is not dialled'],
  ['+44 20 7946 0958 OFFICE', '+442079460958', '…from abroad too'],
  ['+1 818 555 0142 OFFICE', '+18185550142', '…or after a +1'],
  ['1-800-GO-PLUMB 818-555-0142', '18004675862', 'a vanity number, then another with nothing between them: the first'],
  ['1-818-555-0142*', '', 'a mark typed onto its last digits hides them: 1818555 is not the number'],
  ['1-818-555-0142cell', '', '…nor when a word is'],
  ['+1 818 555 HAir', '', '…nor with a +1'],
  ['1300 975 707', '1300975707', '…but ten digits that start with 1 are a number, in Australia'],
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

// ═══ C · a number we can't be sure of is still there to read, in words, everywhere one is shown (Dec 27) ═══
const UNSURE = '442079460958';
{
  const wrong = [];
  for (const slug of TEMPLATES) for (const mode of ['', 'appointment']) {
    const drawn = async (phone) => {
      const snap = fullFixture(slug);
      snap.content.identity = { ...snap.content.identity, phone };
      for (const l of snap.content.locations || []) { l.phone = phone; l.hours_mode = mode; }
      snap.content.settings = { ...snap.content.settings, style: { ...(snap.content.settings?.style || {}), phone_bar: 'light', call_button: 'on' } };
      return renderSnapshot(snap, SITE);
    };
    const files = await drawn(UNSURE), own = new Set(telsOf(await drawn('')));
    const tels = telsOf(files).filter((t) => !own.has(t)), contact = String(files['contact/index.html']).replace(/<[^>]*>/g, ' ');
    if (tels.length || !contact.includes(UNSURE) || (mode && !/By appointment\. +Call +442079460958 +to book\./.test(contact))) wrong.push(`${slug} ${mode}: ${tels.join(' ') || 'the number isn’t there to read'}`);
  }
  ok('C1: on every template the number is there to read, with no Call link; "By appointment" still says to call it', !wrong.length, wrong.join(' | '));
}
{
  const { renderComingSoonPage } = await import(`${P}/lib/coming_soon.ts`), { renderOfflinePage } = await import(`${P}/lib/offline_page.ts`);
  const soon = renderComingSoonPage({ businessName: 'Example Yard', phone: UNSURE }), off = renderOfflinePage({ businessName: 'Example Yard', phone: UNSURE });
  ok('C2: Coming soon says it too', soon.includes(`Call ${UNSURE}`) && !/href="tel:/.test(soon));
  ok('C3: so does the page of a site taken offline', off.includes(UNSURE) && !/href="tel:/.test(off));
  const sure = [renderComingSoonPage({ phone: '(818) 555-0142' }), renderOfflinePage({ phone: '(818) 555-0142' })];
  ok('…and a number to dial is a link on both', sure.every((h) => h.includes('href="tel:8185550142"')));
}
{
  const { emergencyLine } = await import(`${P}/lib/template_kit.ts`), line = (t) => emergencyLine({ identity: { business_name: 'Example Yard', emergency_line: t } });
  ok('C4: the emergency line: "24/7 818-555-0142" dials the number, not the 7 with it', line('Emergency? 24/7 818-555-0142') === '<span class="em-line">Emergency? 24/7 <a href="tel:8185550142">818-555-0142</a></span>', line('Emergency? 24/7 818-555-0142'));
  ok('…and one we can’t be sure of stays words', line('Emergency? Call 442079460958') === '<span class="em-line">Emergency? Call 442079460958</span>', line('Emergency? Call 442079460958'));
}

const fails = results.filter((r) => !r.p);
console.log(`\n════ CALL DIALS THE NUMBER IN THE BOX (review Dec 13, 02 #5): ${results.length - fails.length}/${results.length} PASSED ════`);
if (fails.length) { for (const f of fails) console.log(' FAIL:', f.n); Deno.exit(1); }
