// ── Builder items 472, 589 (its first two parts) and 475 (its third): hours ───────────────────
// The reviews: a business with no set hours still had to publish "Closed" seven days a week (and the
// strip said "Closed now"); the emergency line showed on Home only; and a special date gone by stayed
// on the list for a visitor without scripts until someone published again.
//
//   deno run --allow-read --allow-env tests/presence/hours_472_test.mjs
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { hasOpenHours, OPEN_NOW_JS } from '../../supabase/functions/presence/lib/template_kit.ts';
import { validateSnapshot } from '../../supabase/functions/presence/lib/manifest_validate.ts';
import { getTemplate } from '../../supabase/functions/presence/lib/render.ts';
const MANIFEST = getTemplate('harbor', '1.0.0').manifest;
const validateForPublish = (content) => validateSnapshot({ ...fixture('harbor'), content, created_at: '2026-12-06T12:00:00Z' }, MANIFEST);
import { specialDateEnds, dayEndIn, windowedBlocks, blocksNeedRewindow, nextWindowBoundary } from '../../supabase/functions/presence/lib/content_window.ts';
import { fixture } from './full_fixture.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-06T12:00:00Z');   // the dates below are read against this day

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE = { baseUrl: 'https://example.com' };
const withMode = (mode, hours) => {
  const fx = fixture('harbor');
  fx.content.locations = fx.content.locations.map((l, k) => (k ? l : { ...l, hours_mode: mode, ...(hours ? { hours } : {}) }));
  fx.content.identity = { ...fx.content.identity, emergency_line: 'Burst pipe? Call (818) 555-0199, day or night' };
  return fx;
};
const draw = async (fx) => renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z' }, SITE);
const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).flat();

// ═══ A. by appointment ═══
{
  const fx = withMode('appointment', []);
  const files = await draw(fx);
  const home = String(files['index.html']), contact = String(files['contact/index.html']);
  ok('A1: Contact says "By appointment" and the number to call, in place of a week of "Closed"', contact.includes('<p>By appointment. Call <a href="tel:') && contact.includes('to book.</p>') && !/<td>Closed<\/td>/.test(contact));
  ok('A2: the footer says it too, on every page', String(files['about/index.html']).includes('By appointment. Call'));
  ok('A3: no "Open now" or "Closed now" at the top of Home', !home.includes('id="open-now"'));
  const biz = ldOf(home).find((n) => n['@type'] && n.openingHoursSpecification !== undefined);
  ok('A4: Google is told no opening hours', !!biz && biz.openingHoursSpecification.length === 0);
  ok('A5: the phone bar has no Hours button', !/data-pb="hours"|>Hours</.test(home.slice(home.indexOf('dds-phonebar'))) || !home.includes('dds-phonebar'));
  ok('A6: the site has no hours to call open', hasOpenHours(fx.content) === false);
  const v = validateForPublish(fx.content, { pages: [], entities: {} });
  ok('A7: publishing doesn\'t ask for seven days', !(v.blockers || []).some((b) => b.field === 'location.hours'), JSON.stringify((v.blockers || []).map((b) => b.field)));
}

// ═══ B. open 24 hours ═══
{
  const fx = withMode('always', []);
  const files = await draw(fx);
  const home = String(files['index.html']), contact = String(files['contact/index.html']);
  ok('B1: Contact and the footer say "Open 24 hours, every day"', contact.includes('<p>Open 24 hours, every day.</p>') && String(files['about/index.html']).includes('Open 24 hours, every day.'));
  ok('B2: the top of Home has its Open now line', home.includes('id="open-now"'));
  const data = JSON.parse(/<script id="hours-data" type="application\/json">([\s\S]*?)<\/script>/.exec(home)[1]);
  ok('B3: …which reads every day as open all day', ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].every((k) => JSON.stringify(data.days[k]) === '{"closed":false,"iv":[[0,1440]]}'));
  const biz = ldOf(home).find((n) => n['@type'] && n.openingHoursSpecification !== undefined);
  ok('B4: Google is told every day 00:00 to 23:59', !!biz && biz.openingHoursSpecification.length === 7 && biz.openingHoursSpecification.every((h) => h.opens === '00:00' && h.closes === '23:59'));
  const v = validateForPublish(fx.content, { pages: [], entities: {} });
  ok('B5: publishing doesn\'t ask for seven days', !(v.blockers || []).some((b) => b.field === 'location.hours'));
}

// ═══ C. set hours, as always ═══
{
  const fx = fixture('harbor');
  const before = await draw(fx), now = await draw({ ...fx, content: { ...fx.content, locations: fx.content.locations.map((l) => ({ ...l })) } });
  ok('C1: a site with weekly hours draws its week as before', String(before['contact/index.html']).includes('<table class="hours"') && String(now['index.html']).includes('id="open-now"'));
  const none = { ...fx.content, locations: fx.content.locations.map((l, k) => (k ? l : { ...l, hours: [] })) };
  ok('C2: …and publishing still asks for its seven days', (validateForPublish(none, { pages: [], entities: {} }).blockers || []).some((b) => b.field === 'location.hours'));
}

// ═══ D. the emergency line on Contact (item 589) ═══
{
  const contact = String((await draw(withMode(undefined)))['contact/index.html']);
  ok('D1: Contact shows the emergency line, its number a tap to call', /<p class="em-contact"><span class="em-line">Burst pipe\? Call <a href="tel:8185550199">\(818\) 555-0199<\/a>, day or night<\/span><\/p>/.test(contact));
}

// ═══ E. a special date gone by comes off the page by itself (item 475) ═══
{
  ok('E1: a date ends at midnight in the business\'s own zone, also on the days the clocks change', dayEndIn('2026-12-24', 'America/Los_Angeles') === '2026-12-25T08:00:00.000Z' && dayEndIn('2026-03-08', 'America/Los_Angeles') === '2026-03-09T07:00:00.000Z' && dayEndIn('2026-11-01', 'America/Los_Angeles') === '2026-11-02T08:00:00.000Z');
  const locations = [{ timezone: 'America/Los_Angeles', holiday_exceptions: [{ date: '2026-12-24', closed: true }, { date: 'soon', closed: true }] }];
  ok('E2: each special date counts as a section that comes down then', JSON.stringify(specialDateEnds(locations)) === '[{"show_until":"2026-12-25T08:00:00.000Z"}]');
  const blocks = windowedBlocks({ blocks: [] }, locations);
  ok('E3: the 15-minute sweep republishes once Dec 24 is over in Los Angeles, not at midnight in London', !blocksNeedRewindow(blocks, '2026-12-20T00:00:00Z', '2026-12-25T07:59:00Z') && blocksNeedRewindow(blocks, '2026-12-20T00:00:00Z', '2026-12-25T08:01:00Z'));
  ok('E4: and the site is read again only then', nextWindowBoundary(blocks, '2026-12-20T00:00:00Z') === '2026-12-25T08:00:00.000Z');
  ok('E5: sections alone, as before', windowedBlocks({ blocks: [{ type: 'richtext' }] }).length === 1);
}

// ═══ F. a day typed as midnight to 11:59 PM is the whole day in the line at the top too (review of Dec 22, 13) ═══
{
  const week = (close, date) => { const fx = fixture('harbor'), all = [{ open: '00:00', close }]; fx.content.locations = fx.content.locations.map((l, k) => (k ? l : { ...l, timezone: 'America/Los_Angeles', hours: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: all })), holiday_exceptions: date ? [{ date, closed: false, intervals: all }] : [] })); return fx; };
  // the page's own script over the page's own hours, at a minute it is handed: the evening run (PINNED_AT) moves every pinned clock
  const at = async (iso, fx) => {
    const home = String((await draw(fx))['index.html']), data = /<script id="hours-data" type="application\/json">([\s\S]*?)<\/script>/.exec(home)[1], el = { textContent: '', className: '' };
    class Then extends Date { constructor(...given) { if (given.length) super(...given); else super(iso); } }
    new Function('document', 'Date', OPEN_NOW_JS)({ getElementById: (id) => (id === 'open-now' ? el : { textContent: data }), querySelector: () => null }, Then);
    return el.textContent;
  };
  // Mon Dec 7 2026 in Los Angeles, UTC-8: 11:59 PM there is 07:59Z on Tuesday
  ok('F1: open at 11:59 PM, as the week under it says "Open 24 hours"', await at('2026-12-08T07:59:00Z', week('23:59')) === 'Open now', await at('2026-12-08T07:59:00Z', week('23:59')));
  ok('F2: the same on a special date', await at('2026-12-08T07:59:00Z', week('23:59', '2026-12-07')) === 'Open now');
  ok('F3: midnight to midnight, as before', await at('2026-12-08T07:59:00Z', week('00:00')) === 'Open now' && await at('2026-12-08T20:00:00Z', week('00:00')) === 'Open now');
  ok('F4: 9 AM to 11:59 PM still closes at 11:59', await (async () => { const fx = week('23:59'); fx.content.locations[0].hours.forEach((d) => { d.intervals = [{ open: '09:00', close: '23:59' }]; }); return at('2026-12-08T07:59:00Z', fx); })() === 'Closed now · Opens tomorrow at 9am');
}

console.log(`\n════ BUILDER ITEMS 472, 589, 475: HOURS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
