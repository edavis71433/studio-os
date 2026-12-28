// ── Sales item 544: one client's words never reach the next client through a saved template ──
//   deno run --allow-read tests/presence/template_words_544_test.mjs
// The reader itself (lib/template_words.ts): which words in a finished agreement are this client's, what goes back as a
// blank, and what is shown to the studio because nobody can tell. The routes and the page: templates_clean_544_test.mjs
// and tests/e2e/save-template-544.spec.ts. Every name and number is made up.
const mod = (p) => import(new URL(`../../supabase/functions/presence/lib/${p}`, import.meta.url).href);
const T = await mod('template_words.ts'), D = await mod('doc_placeholders.ts'), W = await mod('agreement_words.ts');
const kit = new Function(`${Deno.readTextFileSync(new URL('../../agreement-kit.js', import.meta.url))}\nreturn DDS_AGREEMENT_PACKAGES;`)();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 700) : ''}`); };
const STUDIO = 'Northlight Studio', NOW = new Date('2026-12-22T20:00:00Z');
const who = (o = {}) => {
  const c = { name: 'Rosa Harbor', company: 'Harbor Bakery', work: 'A new website for Harbor Bakery', title: 'Rosa, haggles', cents: 345000, email: 'rosa@harborbakery.example', phone: '(818) 555-0142', others: [], ...o };
  const values = D.buildPlaceholderValues({ deal: { work: c.work, expected_value_cents: c.cents }, contact: { name: c.name, company: c.company }, studioName: STUDIO, now: NOW, tz: 'America/Los_Angeles' });
  return { values, theirs: { names: [{ name: c.company, as: 'client_company' }, { name: c.name, as: 'client_name' }], works: [c.work, c.title], emails: [c.email], phones: [c.phone], prices: [c.cents], studio: STUDIO, others: c.others, passages: [{ parts: c.parts || null, total: c.cents, plan: c.plan || null, values }] } };
};
const clean = (text, o = {}, agreement = true) => T.blanksBack(text, who(o).theirs, agreement);
const said = (l) => l.map((x) => `${x.kind}:${x.what}`).join(' | ');
const diff = (a, b) => { const x = a.split('\n'), y = b.split('\n'), i = x.findIndex((l, k) => l !== y[k]); return i < 0 ? 'same' : `line ${i + 1}: ${x[i]} // ${y[i]}`; };

// ═══ the studio's own agreements, filled in for one client, come back as the blanks they were ═══
const fill = (raw, o = {}) => { const { theirs: { passages: [p] } } = who(o); let t = raw; if (p.parts) t = W.partsIntoAgreement(t, p.parts, p.total).text; if (p.plan) t = W.planIntoAgreement(t, p.plan, p.total).text; return D.applyPlaceholders(t, p.values); };
// the studio's name is its own, so it may stay written out
const own = (t) => t.replace(/\{\{studio_name\}\}/g, STUDIO).replace(/\{\{studio_name_upper\}\}/g, STUDIO.toUpperCase());
for (const [what, o] of [
  ['half and half', {}], ['an odd number of cents', { cents: 100001 }], ['no company', { company: '' }], ['a client with one word for a name', { name: 'Rosa', company: 'Bloom' }],
  ['paid in three parts', { parts: [{ pct: 40, when: 'sign' }, { pct: 30, when: 'date', date: '2027-01-15' }, { pct: 30, when: 'done' }] }],
  ['a fee and a plan by the month', { plan: { label: 'Care plan', cents: 9900, every: 'month' } }],
  ['parts and a plan', { parts: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }], plan: { label: 'Care plan', cents: 9900, every: 'month' } }],
  ['a plan alone', { cents: 0, plan: { label: 'Care plan', cents: 9900, every: 'month' } }],
]) for (const [k, p] of Object.entries(kit)) {
  const raw = p.body, got = clean(fill(raw, o), o);
  ok(`${k}, ${what}: every blank goes back, and not one word besides`, got.text === own(raw), diff(got.text, own(raw)));
  ok(`…and nothing is left to ask about`, got.look.length === 0, said(got.look));
}

// ═══ a studio's own wording ═══
const OURS = `SERVICE AGREEMENT

Prepared for: Harbor Bakery, LLC
Project: Harbor Bakery, spring refresh
Effective date: December 22, 2026

Dear Rosa Harbor,

Northlight Studio will build the website for Harbor Bakery. HARBOR BAKERY gives us its words and pictures.
The total is $3,450.00 (three thousand four hundred and fifty dollars). A deposit of $1,725 is due at signing, and the balance of $1,725 before launch.
We write to rosa@harborbakery.example or call 818-555-0142.`;
{
  const g = clean(OURS);
  ok('their company, their name, the work, the day, the price in figures and in words, and how to reach them', g.text === `SERVICE AGREEMENT

Prepared for: {{client_company}}
Project: {{deal_title}}
Effective date: {{today}}

Dear {{client_name}},

Northlight Studio will build the website for {{client_company}}. {{client_company}} gives us its words and pictures.
The total is {{deal_value}} ({{deal_value}}). A deposit of {{deposit_amount}} is due at signing, and the balance of {{balance_amount}} before launch.
We write to [CLIENT EMAIL] or call [CLIENT PHONE].`, g.text);
  ok('…with nothing left of them, and nothing to ask', !/harbor|rosa|3,450|1,725|0142/i.test(g.text) && !g.look.length, said(g.look));
  ok('…and it says what it changed, and how often', g.put.some((p) => p.was === 'HARBOR BAKERY' && p.now === '{{client_company}}' && p.times === 1) && g.put.some((p) => /rosa@/.test(p.was)), JSON.stringify(g.put));
  const again = D.applyPlaceholders(g.text, who({ name: 'Sam Reed', company: 'Corner Cafe', work: '', cents: 200000 }).values);
  ok('…so the next client’s agreement names the next client alone', again.includes('website for Corner Cafe.') && again.includes('$2,000 ($2,000)') && !/harbor|rosa/i.test(again), again);
}
ok('a proposal’s notes have no fill-in blanks, so how to reach them is said in words', clean('We send the pages to rosa@harborbakery.example.', {}, false).text === 'We send the pages to your email address.');

// ═══ what can't be told is asked, never guessed ═══
const asks = (text, o, want, name) => { const g = clean(text, o); ok(name, said(g.look) === want, `${said(g.look)} // ${g.text}`); return g; };
{
  const MAY = { name: 'May', company: '', work: '', title: 'May, tulips' };
  let g = asks('Client: May\n\nWe start in May. May will send the photos by May 5, 2027. You may cancel at any time.', MAY, 'name:May | name:May | name:May', 'a client called May: the line that says Client is hers, the month and the start of a sentence are asked about');
  ok('…the word "may" is left alone, and nothing asked about was changed', g.text === 'Client: {{client_company}}\n\nWe start in May. May will send the photos by May 5, 2027. You may cancel at any time.', g.text);
  ok('…and each place is told by where it stands in the words now', g.look.every((l) => g.text.slice(l.at, l.at + l.what.length) === l.what) && g.text.slice(g.look[1].at).startsWith('May will send') && g.look[1].blank === '{{client_name}}', JSON.stringify(g.look));
}
{
  const BLOOM = { name: 'Ivy Chen', company: 'Bloom', work: 'Website redesign', title: 'Bloom' };   // a name for the work that says nothing about whose it is
  const g = asks('Bloom sells flowers. We build the shop for Bloom, so orders bloom in spring.\nTHE BLOOM PLAN\nWebsite pages: five.', BLOOM, 'name:Bloom | name:BLOOM', 'a client called Bloom: in the middle of a sentence it is the client; first in one, or in a loud heading, it is asked');
  ok('…and the word "bloom" stays a word', g.text.includes('for {{client_company}}, so orders bloom in spring'), g.text);
}
asks('The Lantern plan covers five pages, and lantern light in the header.', { work: 'Lantern plan' }, 'work:Lantern plan', 'a name for the work that isn’t clearly theirs is asked about');
asks('Harbor signs first. Rosa pays, and Ms. Harbor picks the photos for the Harbor site.', {}, 'name:Harbor | name:Rosa | name:Harbor | name:Harbor', 'a word the company and the person share, or half a name, is asked about at each place');
asks('We host it at harborbakery.example/menu and www.harborbakery.example, or call (213) 555-0199.', {}, 'contact:harborbakery.example/menu | contact:www.harborbakery.example | contact:(213) 555-0199', 'an address or a number that isn’t on their record is asked about');
{
  const at = who(); at.theirs.places = [{ street: '412 Ocean Avenue', city: 'Monterey', state: 'CA', zip: '93940' }];
  const say = (t, agreement = true) => T.blanksBack(t, at.theirs, agreement);
  ok('the address on their record goes, whole or its street alone', say('Harbor Bakery, of 412 Ocean Avenue, Monterey, CA 93940. Photos are taken at 412 Ocean Avenue.').text === '{{client_company}}, of [CLIENT ADDRESS]. Photos are taken at [CLIENT ADDRESS].' && say('We come to 412 Ocean Avenue.', false).text === 'We come to your address.', say('Harbor Bakery, of 412 Ocean Avenue, Monterey, CA 93940. Photos are taken at 412 Ocean Avenue.').text);
}
asks('We meet at 9 Pine Road, Suite 4, Burbank, CA 91502, or write to P.O. Box 12. Within 30 days. Section 5.', {}, 'place:9 Pine Road, Suite 4, Burbank, CA 91502 | place:P.O. Box 12', 'an address that isn’t on their record is asked about');
asks('See @harborbakery.', {}, 'name:@harborbakery', 'a name written as one word, as on Instagram, is asked about');
asks('Extra pages cost $250 each, two hundred fifty dollars. We go live on January 15, 2027 or 1/20/2027, never in 2028.', {}, 'sum:$250 | sum:two hundred fifty dollars | date:January 15, 2027 | date:1/20/2027', 'another sum, in figures or in words, and a day are asked about');
asks('Extra work is $95/hour, or $95 an hour.', {}, '', 'what an hour costs is the studio’s own rate, so it is left alone');
{
  const g = clean('Project fee:    $3,000 (flat)\nHourly rate: $80');
  ok('a price the deal has left behind is still the price on the line that says so', g.text === 'Project fee:    {{deal_value}} (flat)\nHourly rate: $80' && said(g.look) === 'sum:$80', `${g.text} ${said(g.look)}`);
}
asks('Late fees are $3,450 a year, and hosting is $1,725.', {}, 'sum:$3,450 | sum:$1,725', 'the price’s own number in a sentence about something else is asked about, not taken for the price');
asks('As we did for Willow Spa last year.', { others: ['Willow Spa', 'May', 'Al'] }, 'other:Willow Spa', 'another client’s name in the words is pointed out');
ok('the studio’s own name is never the client’s, whatever word they share', clean('Northlight Studio builds it for North. NORTHLIGHT STUDIO', { name: 'Northlight', company: 'North' }).text === 'Northlight Studio builds it for {{client_company}}. NORTHLIGHT STUDIO', clean('Northlight Studio builds it for North. NORTHLIGHT STUDIO', { name: 'Northlight', company: 'North' }).text);
ok('$3,450 is not found in $13,450, $3,450,000 or $3,450.50', !clean('The total is $13,450 or $3,450,000 or $3,450.50.').put.length);
ok('blanks already there stay as they are', clean('{{client_name}} and [LIST THE PAGES], for {{ client_company }}').text === '{{client_name}} and [LIST THE PAGES], for {{ client_company }}');
ok('an empty text, and a client nothing is known about, change nothing', T.blanksBack('', who().theirs).text === '' && T.blanksBack('Nothing here.', { names: [], works: [], emails: [], phones: [], prices: [], studio: '', others: [] }).text === 'Nothing here.');

// ═══ a proposal's title ═══
for (const [title, keep] of [['Website and booking', true], ['Standard website package', true], ['', true], ['A new website for Harbor Bakery', false], ['Website, Rosa', false], ['HARBOR BAKERY', false], ['Rosa, haggles', false], ['Like Willow Spa', false], ['Refresh for harborbakery.example', false]])
  ok(`the title “${title}” ${keep ? 'names nobody, so it stays' : 'names somebody, so it goes'}`, T.titleNamesNobody(title, who({ others: ['Willow Spa'] }).theirs, 'Rosa, haggles') === keep);

// ═══ another client's name in a draft ═══
const named = (text, others, mine = ['Harbor Bakery', 'Rosa Harbor']) => T.clientsNamed(text, others, mine).map((x) => x.name).join(', ');
ok('another client is named, once, whatever the case of a heading', named('For Willow Spa.\nWILLOW SPA and Willow  Spa', ['Willow Spa', 'willow spa']) === 'Willow Spa');
ok('a longer name of another client isn’t taken for ours, nor ours for a shorter one', named('For Harbor Bakery Downtown', ['Harbor Bakery Downtown', 'Bakery']) === 'Harbor Bakery Downtown' && named('For Harbor Bakery', ['Harbor', 'Bakery', 'Harbor Bakery Downtown']) === '');
ok('…with the words around the first place', T.clientsNamed('We build the new website and the shop for Willow Spa, as agreed with you in the first week.', ['Willow Spa'], [])[0].near === '…the new website and the shop for Willow Spa, as agreed with you in the first…', T.clientsNamed('We build the new website and the shop for Willow Spa, as agreed with you in the first week.', ['Willow Spa'], [])[0].near);
ok('clients called May, Will, Al and Grace don’t stop every agreement', named('You may cancel in May. Will this do? Grace period: ten days. Al fresco. Home page.', ['May', 'Will', 'Grace', 'Al', 'Home', 'The Studio']) === '', named('You may cancel in May. Will this do? Grace period: ten days. Al fresco. Home page.', ['May', 'Will', 'Grace', 'Al', 'Home', 'The Studio']));
ok('…until the agreement says the client is May', named('Client: May\nWe build it.', ['May']) === 'May' && named('Service agreement — Bloom', ['Bloom']) === 'Bloom');
ok('none of the studio’s own agreements names a client by chance', Object.values(kit).every((p) => named(fill(p.body), ['May', 'Grace', 'Bill', 'Mark', 'Grant', 'Chase', 'Rose', 'Hope', 'Art', 'Will', 'Summer', 'The Studio', 'The Client', 'Home', 'Bloom', 'Page', 'Care', 'Launch', 'Google', 'Squarespace']).replace(/Google|Squarespace/g, '').replace(/[, ]/g, '') === ''), Object.values(kit).map((p) => named(fill(p.body), ['May', 'Grace', 'Bill', 'Mark', 'Grant', 'Chase', 'Rose', 'Hope', 'Art', 'Will', 'Summer', 'The Studio', 'The Client', 'Home', 'Bloom', 'Page', 'Care', 'Launch'])).join(' / '));
{
  const many = Array.from({ length: 5000 }, (_, i) => `Made Up Client ${i}`), t = performance.now();
  named(fill(kit.growth.body), many); const ms = performance.now() - t;
  // it was a minute and a half when each name was looked for by itself; the room is for a busy machine
  ok('five thousand clients are read against an agreement at once, not one by one', ms < 8000, `${Math.round(ms)} ms`);
}
{
  const O = [{ name: 'Willow Spa', emails: ['sam@willow.example'], phones: ['(831) 555-0142'], street: '412 Ocean Avenue' }, { name: 'Nobody', emails: [''], phones: ['', '12'], street: '' }];
  const by = (t) => T.clientsReached(t, O).map((x) => `${x.name}/${x.by}`).join(', ');
  ok('another client’s email, phone or street gives them away without their name', by('Write to SAM@willow.example.') === 'Willow Spa/email' && by('Call 831-555-0142.') === 'Willow Spa/phone number' && by('At 412 Ocean  Avenue.') === '' && by('At 412 Ocean Avenue.') === 'Willow Spa/address' && by('Call 213-555-0142, or see 1412 Ocean Avenue. 12') === '', [by('Write to SAM@willow.example.'), by('Call 831-555-0142.'), by('At 412 Ocean Avenue.'), by('Call 213-555-0142, or see 1412 Ocean Avenue. 12')].join(' | '));
}
ok('a proposal page’s words are read, not its ids and picture addresses', T.wordsOf({ design: 'photo', cover: { title: 'For Willow Spa', photo_id: 'x' }, sections: [{ kind: 'do', items: [{ title: 'Pages', text: 'Five' }] }], price: { packages: [{ id: 'a', name: 'Basic', points: ['One'] }] } }).join('|') === 'For Willow Spa|Pages|Five|Basic|One');

const good = results.filter(Boolean).length;
console.log(`\n════ TEMPLATE WORDS (544): ${good}/${results.length} ${good === results.length ? 'PASSED' : 'FAILED'} ════`);
if (good !== results.length) Deno.exit(1);
