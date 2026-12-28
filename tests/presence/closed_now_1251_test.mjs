// ── Builder item 1251: "Temporarily closed" and "Open now" on one page ───────────────────────
// With the switch on, every page carried the closed notice while the line under the welcome section of Home went on
// by the week's hours: "Open now" by day, "Closed now · Opens tomorrow at 9am" at night. The line says "Temporarily
// closed" too now, in every opening, and so does the card with today's hours. A site that isn't closed is drawn as before.
//
//   deno run --allow-read --allow-env tests/presence/closed_now_1251_test.mjs
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { fixture } from './full_fixture.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-28T18:00:00Z');   // a Monday, 10 am in Los Angeles

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const home = async (closed, { settings = {}, place = {}, theme = null } = {}) => {
  const fx = fixture('harbor');
  fx.content.locations = fx.content.locations.map((l, k) => (k ? l : { ...l, temporarily_closed: closed, temporarily_closed_note: '', ...place }));
  fx.content.settings = { ...fx.content.settings, ...settings };
  if (theme) fx.dev_customization = { ...(fx.dev_customization || {}), theme_tokens: { ...(fx.dev_customization?.theme_tokens || {}), ...theme } };
  return String((await renderSnapshot({ ...fx, created_at: '2026-12-28T12:00:00Z' }, { baseUrl: 'https://example.com' }))['index.html']);
};
const LINE = '<span class="open-now no">Temporarily closed</span>';
const main = (h) => h.slice(h.indexOf('<main'), h.indexOf('</main>'));

{
  const open = await home(false), shut = await home(true);
  ok('A1: a site that is open has its line, filled by the page\'s script', main(open).includes('<span id="open-now" class="open-now" aria-live="polite"></span>') && !open.includes(LINE));
  ok('A2: closed for now, the banner says so', /<div class="notice" role="status">We are temporarily closed/.test(shut));
  ok('A3: and the line under the welcome section says the same', main(shut).includes(LINE));
  ok('A4: there is no place left for "Open now", nor the script that writes it', !shut.includes('id="open-now"') && !shut.includes('Open now'));
}
// the openings that show the line themselves (lib/template_openings.ts) and the card with today's hours
for (const opening of ['panel', 'editorial', 'type']) {
  const shut = await home(true, { theme: { opening } }), open = await home(false, { theme: { opening } });
  ok(`B1 ${opening}: open, the page has its line once`, open.split('id="open-now"').length === 2, String(open.split('id="open-now"').length - 1));
  ok(`B2 ${opening}: closed for now, it says so once`, shut.split(LINE).length === 2 && !shut.includes('id="open-now"'), String(shut.split(LINE).length - 1));
}
{
  const card = { hero_card: 'today' }, photo = { hero_layout: 'photo' };
  const open = await home(false, { theme: card, settings: photo }), shut = await home(true, { theme: card, settings: photo });
  ok('C1: the card with today\'s hours keeps its days', open.includes('id="hc_today"') && open.includes('data-day="mon"'));
  ok('C2: closed for now, it says so whatever the day', shut.includes('<div class="hc-days"><p class="hc-when">Temporarily closed</p></div>') && !shut.includes('id="hc_today"') && !main(shut).includes('class="hc-when" data-day'));
}
{
  const shut = await home(true, { place: { hours_mode: 'appointment', hours: [] } });
  ok('D1: by appointment there never was a line, and there is none now', !shut.includes('open-now no') && !shut.includes('id="open-now"'));
  const off = await home(true, { theme: { open_now: 'off' } });
  ok('D2: a site that keeps the line off keeps it off', !off.includes(LINE));
}
console.log(`\n${pass} passed, ${fail} failed`); for (const f of failed) console.log('  ✗ ' + f);
if (fail) Deno.exit(1);
