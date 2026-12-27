// ── Small slips on a client's website, from the Dec 21 night checks (builder item 867) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/small_slips_867_test.mjs
// A. A day set from 12 AM to 12 AM read "12am–12am". It is the whole day, so every place that says a day's hours
//    says "Open 24 hours": the hours table, the phone bar's tray, the Today card, a second place's week, the change
//    list and what the writer reads. Google hears 00:00 to 23:59 for the second place too, as it does for the first.
// B. Special hours: in a centred footer the words were centred and each bullet stayed at the far left. No template
//    draws a bullet there now, a second date keeps a little room above it, and Restaurant Classic's special hours
//    read in its dark footer (they were its soft grey on near black, 2.7 to 1).
// C. The Contact page's own call back form keeps its times in the rounded box an added form's times sit in, and so
//    does the message button's.
// Made-up businesses only; the clock is pinned where the code reads it.
import { pinClock } from './clock.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';

const restoreClock = pinClock('2026-11-23T18:00:00Z');
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const db = installFakePostgrest();   // before the code under test: the sample site loads the serializer

const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const PB = await import('../../supabase/functions/presence/lib/phone_bar.ts');
const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');
const { TEMPLATES, fullFixture, fixture } = await import('./full_fixture.mjs');
const SITE = { baseUrl: 'https://marlows.example', brand: { credit: 'Site by Davis Digital Studio' } };
const LA = 'America/Los_Angeles';
const NINE = { open: '09:00', close: '17:00' }, MIDNIGHT = { open: '00:00', close: '00:00' };
const week = (over = {}) => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => over[day] || { day, closed: false, intervals: [NINE] });
const ALL_DAY = week({ mon: { day: 'mon', closed: false, intervals: [MIDNIGHT] }, tue: { day: 'tue', closed: false, intervals: [{ open: '00:00', close: '23:59' }] }, sun: { day: 'sun', closed: true, intervals: [] } });
const DATES = [{ date: '2026-11-26', label: 'Closed for Thanksgiving', closed: true, intervals: [] }, { date: '2026-12-24', label: '', closed: false, intervals: [{ open: '09:00', close: '14:00' }] }];
/** The sample site with this week, these dates and any settings. */
const draw = (slug, { hours = week(), dates = [], tokens = {}, settings = {}, second = null, site = SITE } = {}) => {
  const fx = fullFixture(slug);
  fx.created_at = '2026-11-23T18:00:00Z';
  fx.dev_customization = { ...(fx.dev_customization || {}), theme_tokens: { ...((fx.dev_customization || {}).theme_tokens || {}), ...tokens } };
  fx.content.settings = { ...fx.content.settings, ...settings };
  fx.content.locations = [{ ...fx.content.locations[0], timezone: LA, hours, holiday_exceptions: dates }, ...(second ? [second] : [])];
  return renderSnapshot(fx, site);
};
const lds = (html) => [...String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => { const j = JSON.parse(m[1]); return Array.isArray(j) ? j : j['@graph'] || [j]; });

// ═══ A. the whole day ═══
{
  const w = PB.hoursWords;
  ok('A0: one place turns openings into words', typeof w === 'function');
  if (typeof w === 'function') {
    eq('A1: midnight to midnight, and midnight to a minute before, are the whole day', [w([MIDNIGHT]), w([{ open: '00:00', close: '23:59' }])], ['Open 24 hours', 'Open 24 hours']);
    eq('A2: any other day reads as it did', [w([NINE]), w([{ open: '09:00', close: '12:00' }, { open: '13:00', close: '17:30' }]), w([{ open: '18:00', close: '00:00' }]), w([{ open: '09:00', close: '09:00' }])], ['9am–5pm', '9am–12pm, 1pm–5:30pm', '6pm–12am', '9am–9am']);
    eq('A3: no openings is closed; one that is the whole day covers the rest', [w([]), w(undefined), w([NINE, MIDNIGHT])], ['Closed', 'Closed', 'Open 24 hours']);
  }
  const SECOND = { ...fixture('slate').content.locations[0], label: 'The second shop', address_line1: '4 Elm Street', city: 'Glendale', region: 'CA', postal_code: '91201', country: 'US', timezone: LA, hours: ALL_DAY, holiday_exceptions: [] };
  for (const slug of TEMPLATES) {
    const files = await draw(slug, { hours: ALL_DAY, tokens: { phone_bar: 'light' }, second: SECOND });
    const contact = String(files['contact/index.html']), home = String(files['index.html']);
    const cells = (html, day) => [...html.matchAll(new RegExp(`<tr data-day="${day}"><th scope="row">[A-Za-z]+</th><td>([^<]*)</td></tr>`, 'g'))].map((m) => m[1]);
    ok(`A4 [${slug}]: the week’s table, the second place’s and the phone bar’s tray all say Open 24 hours`,
      cells(contact, 'mon').length >= 3 && [...cells(contact, 'mon'), ...cells(contact, 'tue')].every((x) => x === 'Open 24 hours') && cells(contact, 'wed').every((x) => x === '9am–5pm') && cells(contact, 'sun').every((x) => x === 'Closed'), JSON.stringify(cells(contact, 'mon')));
    ok(`A5 [${slug}]: “12am–12am” is nowhere on the site`, Object.entries(files).filter(([k]) => k.endsWith('.html')).every(([, v]) => !String(v).includes('12am–12am') && !String(v).includes('12am–11:59pm')));
    const spec = lds(contact).filter((x) => Array.isArray(x.openingHoursSpecification)).map((x) => x.openingHoursSpecification.filter((s) => s.dayOfWeek === 'Monday').map((s) => `${s.opens}-${s.closes}`).join());
    eq(`A6 [${slug}]: Google hears 00:00 to 23:59, for the second place as for the first`, spec, ['00:00-23:59', '00:00-23:59']);
    ok(`A7 [${slug}]: the page still knows it is open that day`, /"mon":\{"closed":false,"iv":\[\[0,0\]\]\}/.test(home) || /"mon":\{"closed":false,"iv":\[\[0,1440\]\]\}/.test(home));
  }
  const today = String((await draw('slate', { hours: ALL_DAY, tokens: { hero_card: 'today' }, settings: { hero_layout: 'photo' } }))['index.html']);
  ok('A8: the Today card says Open 24 hours, and a usual day’s times as before', today.includes('<p class="hc-when" data-day="mon" hidden>Open 24 hours</p>') && today.includes('<p class="hc-when" data-day="wed" hidden>Open 9am to 5pm</p>') && today.includes('<p class="hc-when" data-day="sun" hidden>Closed today</p>'), (today.match(/<p class="hc-when"[^>]*>[^<]*<\/p>/g) || []).join(' '));

  const live = fullFixture('slate').content, draft = structuredClone(live);
  live.locations[0] = { ...live.locations[0], hours: week() };
  draft.locations[0] = { ...draft.locations[0], hours: ALL_DAY };
  const said = describeChanges(draft, live).changes.map((c) => c.sentence);
  const site = { id: '86700000-0000-4000-8000-000000000001', client_id: '86700000-0000-4000-8000-000000000002' };
  db.tables.presence_locations = [{ site_id: site.id, hours: ALL_DAY }];
  const { buildFactSheet } = await import('../../supabase/functions/presence/writer/facts.ts');
  const facts = await buildFactSheet(site);
  ok('A10: the writer reads it as the whole day, not as a time that opens and closes at once', facts.hours_text.startsWith('Mon open 24 hours; Tue open 24 hours; Wed 09:00-17:00'), facts.hours_text);
  ok('A9: the change list says it too', said.includes('Monday hours change from “9am–5pm” to “Open 24 hours”.'), said.filter((x) => / hours change/.test(x)).join(' '));
}

// ═══ B. special hours: no stray bullet, readable in every footer ═══
{
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const slug of TEMPLATES) {
    const files = await draw(slug, { dates: DATES });
    const sheets = Object.entries(files).filter(([k]) => k.endsWith('.css')).map(([, v]) => String(v)).join('\n');
    const css = sheets + String(files['index.html']);
    const rule = (css.match(/(?:^|[}\n])\.holiday ul\{([^}]*)\}/) || [])[1] || '';
    ok(`B1 [${slug}]: the list of special hours has no bullets, and no space kept for them`, /list-style:none/.test(rule) && !/18px/.test(rule), rule || 'no rule');
    ok(`B1 [${slug}]: …and it is still a list to a screen reader: Safari says so of one without bullets only when asked`, /<strong>Special hours<\/strong><ul role="list">/.test(String(files['contact/index.html'])));
    ok(`B2 [${slug}]: a second date has a little room above it`, /\.holiday li\+li\{margin-top:\d+px\}/.test(css));
  }
  const css = String(Object.entries(await draw('restaurant-classic', { dates: DATES })).filter(([k]) => k.endsWith('.css') || k === 'index.html').map(([, v]) => v).join('\n'));
  const ink = (css.match(/--ink:(#[0-9a-f]{6})/) || [])[1], foot = (css.match(/footer\.site\{background:var\(--ink\);color:(#[0-9a-f]{6})/) || [])[1];
  ok('B3: Restaurant Classic’s special hours take its footer’s own light words, not the soft grey', /footer\.site \.holiday\{color:inherit\}/.test(css) && !!ink && !!foot && ratio(ink, foot) >= 4.5, `${ink} ${foot}`);
}

// ═══ C. the call back form's times ═══
{
  const BOX = /border:1px solid var\(--line,#ddd\);border-radius:9px;padding:12px 14px/;
  const { FORM_CSS } = await import('../../supabase/functions/presence/lib/forms.ts');
  ok('C1: an added form’s choices sit in a rounded box', new RegExp(`fieldset\\.ff-group\\{${BOX.source}`).test(FORM_CSS));
  for (const slug of ['slate', 'restaurant-classic']) {
    const contact = String((await draw(slug, { settings: { industry: 'chiropractor' }, site: { ...SITE, formEndpoint: 'https://db.example.supabase.co/functions/v1/presence/form/s1' } }))['contact/index.html']);
    const box = (contact.match(/<fieldset([^>]*)><legend[^>]*>Best time to call/) || [])[1] || '';
    ok(`C2 [${slug}]: the Contact page’s own call back form does the same`, BOX.test(box), box || 'no fieldset');
  }
  const { bubbleFileJs } = await import('../../supabase/functions/presence/lib/message_bubble.ts');
  ok('C3: and the message button’s', new RegExp(`\\.mu-f fieldset\\{${BOX.source}`).test(bubbleFileJs('https://db.example.supabase.co/f', { on: true }, true)));
}

// ═══ D. booking off: the ready-made words the page's script knows are the ones the layout and the section write ═══
// (tests/e2e/booking-off-830.spec.ts drives the script itself)
{
  const { BOOKING_READY_WORDS: W } = await import('../../supabase/functions/presence/lib/site_send.ts');
  const { listReadyPages } = await import('../../supabase/functions/presence/lib/page_layouts.ts');
  const blocks = listReadyPages().find((l) => l.key === 'book_a_visit').blocks;
  const { renderSiteBlocks } = await import('../../supabase/functions/presence/lib/site_blocks.ts');
  const usual = (renderSiteBlocks([{ type: 'booking' }], { esc: String, attr: String, safeHref: String, bookEndpoint: 'https://db.example.supabase.co/b' }).map((b) => b.html).join('').match(/<h2[^>]*>([^<]*)<\/h2>/) || [])[1];
  eq('D1: the ready-made page’s line, its booking section’s heading, and the usual heading with none typed', [blocks.find((b) => b.type === 'title').subtitle, blocks.find((b) => b.type === 'booking').title, usual], [W.under, ...W.heads]);
}

// ═══ E. the mark a look draws by a heading goes where its words go ═══
// Four looks draw one, and each must take its sides from the section's alignment (lib/site_blocks.ts --mark-l and
// --mark-r). tests/e2e/section-designs-329.spec.ts measures Editorial's in a browser.
{
  const marked = [];
  for (const slug of TEMPLATES) {
    const files = await draw(slug, {}), css = Object.entries(files).filter(([k]) => /^assets\/.*\.css$/.test(k)).map(([, v]) => String(v)).join('');
    const marks = [...css.matchAll(/([^{}]*\.block[^{}]*h2::(?:before|after)[^{}]*)\{([^}]*)\}/g)].filter((m) => /display:block/.test(m[2]));
    if (!marks.length) continue;
    marked.push(slug);
    ok(`E1 [${slug}]: its mark takes both sides from the section`, marks.every((m) => /margin:\S+ var\(--mark-r,0\) \S+ var\(--mark-l,0\)/.test(m[2])), marks.map((m) => m[2]).join(' | ').slice(0, 160));
  }
  eq('E2: the looks that draw one', marked.sort(), ['atelier', 'editorial', 'harbor', 'meadow']);
}

restoreClock();
console.log(results.every(Boolean) ? `\nSMALL-SLIPS-867: ALL PASS (${results.length})` : `\n${results.filter((r) => !r).length} FAILED`);
Deno.exit(results.every(Boolean) ? 0 : 1);
