// ── Builder item 647: Usage counts a publish on the studio's own day ───────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/usage_day_647_test.mjs
// Usage counted a publish by its UTC day, so Greenway's Dec 6, 4:18 PM Pacific publish showed as
// Dec 7, and the month began at 4 PM on the last day of the one before. The route now counts on
// the studio's own clock (its own site's zone, Pacific when it has none: lib/studio_clock.ts), as
// its money does; a caller that names no clock keeps UTC. Pure, and the route with its clock.
// Fake names only.
import { usageMonth, foldUsage, burstOf, dayIn, BURST_AT } from '../../supabase/functions/presence/agency/usage.ts';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const LA = 'America/Los_Angeles';
const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

ok('a moment’s day is the one on that clock: Dec 6, 4:18 PM Pacific is Dec 6 there, Dec 7 in UTC', dayIn('2026-12-07T00:18:00Z', LA) === '2026-12-06' && dayIn('2026-12-07T00:18:00Z', 'UTC') === '2026-12-07' && dayIn('not a time', LA) === '');

const dec = usageMonth('2026-12', '2026-12-07T18:00:00Z', LA);
ok('December runs from its first midnight in Pacific to January’s', dec.month === '2026-12' && dec.label === 'December' && dec.startIso === '2026-12-01T08:00:00.000Z' && dec.endIso === '2027-01-01T08:00:00.000Z', JSON.stringify(dec));
const eve = usageMonth(null, '2026-12-01T05:00:00Z', LA);   // 9 PM on Nov 30 in Burbank
ok('at 9 PM Pacific on Nov 30 it is still November there, with daylight saving’s end in it', eve.month === '2026-11' && eve.startIso === '2026-11-01T07:00:00.000Z' && eve.endIso === '2026-12-01T08:00:00.000Z', JSON.stringify(eve));
const plain = usageMonth('2026-12', '2026-12-07T18:00:00Z');
ok('a caller that names no clock keeps UTC, as before', plain.startIso === '2026-12-01T00:00:00.000Z' && plain.endIso === '2027-01-01T00:00:00.000Z' && usageMonth(null, '2026-12-01T05:00:00Z').month === '2026-12');

const pub = (at, over = {}) => ({ site_id: SITE, kind: 'publish', status: 'live', netlify_deploy_id: 'd-' + at, unchanged: false, created_at: at, ...over });
const fold = (tz, publishes, month = dec) => foldUsage({ tz, sites: [{ id: SITE, edition: 'presence', status: 'live', last_published_at: '2026-11-01T00:00:00Z' }], publishes, storage: new Map(), visits: [], visitsReady: true, visitsMonth: '2026-11', priorMonth: '2026-10', startIso: month.startIso, endIso: month.endIso });
const out = fold(LA, [pub('2026-12-07T00:18:00Z'), pub('2026-12-01T09:00:00Z'), pub('2026-12-31T23:30:00Z', { unchanged: true })]);
const byDay = Object.fromEntries(out.days.map((d) => [d.day, d.publishes]));
ok('the Dec 6, 4:18 PM Pacific publish counts on Dec 6, not Dec 7', byDay['2026-12-06'] === 1 && byDay['2026-12-07'] === 0 && byDay['2026-12-01'] === 1, JSON.stringify(byDay));
ok('December has its 31 days, the 1st to the 31st, and the month’s totals are as before', out.days.length === 31 && out.days[0].day === '2026-12-01' && out.days[30].day === '2026-12-31' && out.totals.publishes === 2 && out.totals.skipped === 1);
const utcOut = fold(undefined, [pub('2026-12-07T00:18:00Z')], plain);
ok('…and with no clock named, the UTC day, as before', utcOut.days.find((d) => d.day === '2026-12-07')?.publishes === 1 && utcOut.days.length === 31 && utcOut.days[0].day === '2026-12-01');

const hour = Array.from({ length: BURST_AT }, (_, i) => `2026-12-07T00:${String(5 + i * 10).padStart(2, '0')}:00Z`);
ok('a burst of publishes is dated on the same day', burstOf(hour, LA)?.day === '2026-12-06' && burstOf(hour)?.day === '2026-12-07' && fold(LA, hour.map((t) => pub(t))).data[SITE].burst?.day === '2026-12-06');

const failed = results.filter((r) => !r.p);
console.log(`\n════ USAGE ON THE STUDIO'S DAY, ITEM 647: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
