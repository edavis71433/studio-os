// ── Builder item 467: the limiter never keeps a visitor's internet address ───────
//   deno run --allow-read --allow-env --allow-net tests/presence/limiter_no_address_467_test.mjs
// Item 279 scrambled the address only in limiter buckets marked `:ip:`. Nineteen others kept
// it as typed for a day, five of them on client websites (the booking service list and the
// four change-or-cancel links), whose privacy page says the address is never kept. The
// limiter now stores every bucket scrambled, whatever a caller put in it.
// Part A drives those five routes the way a visitor's browser calls them and reads what
// reached the database. Part B sends buckets of every shape through both of the limiter's
// doors. Part C: one visitor still counts in one row for the window, and the signing
// evidence the app's privacy page describes still gets the address.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

installFakePostgrest();
const pg = globalThis.fetch;
const stored = [];   // every bucket the limiter sent to the database, in order
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) {   // rate_hit and rate_hit_both
    const b = JSON.parse(String(init.body || '{}'));
    for (const k of ['p_bucket', 'p_first', 'p_second']) if (b[k] !== undefined) stored.push({ door: u.endsWith('rate_hit_both') ? 'both' : 'one', key: b[k], window: b.p_window });
    return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return pg(url, init);
};

const { rateAllow, rateAllowBoth, storedBucket, clientIp } = await import('../../supabase/functions/presence/lib/ratelimit.ts');
const booking = await import('../../supabase/functions/presence/routes/booking.ts');

const SITE = 'b4b4b4b4-0000-4000-8000-000000000467';
const V4 = '203.0.113.77', V6 = '2001:db8:85a3::8a2e:370:7334';
const TOKEN = 'f3a9c2e14b7d6a08c1e5';   // a shared draft's link token is hex (routes/preview_env.ts)
const visitor = (path, ip, init = {}) => new Request(`https://fn.test/functions/v1/presence${path}`, { ...init, headers: { 'x-forwarded-for': `${ip}, 10.0.0.1`, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// a stored bucket: plain words and ids, then one 16-character code for the rest (none when
// there is nothing else in it)
const shapeOk = (k) => { const parts = k.split(':'); if (/^[0-9a-f]{16}$/.test(parts[parts.length - 1])) parts.pop(); return parts.length > 0 && parts.every((p) => /^[a-z][a-z_-]*$/.test(p) || UUID.test(p)); };
const keeps = (key, ip) => key.includes(ip) || key.includes(ip.split(/[.:]/).filter(Boolean).slice(0, 2).join(ip.includes('.') ? '.' : ':'));

const restoreClock = pinClock('2026-11-29T12:00:30Z');

// ═══ A. the five on client websites ═══
const fiveFor = async (ip) => {
  stored.length = 0;
  await booking.handleBookingTypes(visitor(`/book/${SITE}/types`, ip), SITE, {});
  await booking.handleManageGet(visitor('/book/manage?t=not-a-link', ip), {});
  await booking.handleManageSlots(visitor('/book/manage/slots?t=not-a-link&date=2026-12-02', ip), {});
  await booking.handleManagePost(visitor('/book/manage', ip, { method: 'POST', body: JSON.stringify({ t: 'not-a-link', action: 'cancel' }) }), {});
  await booking.handleManageIcs(visitor('/book/manage/calendar.ics?t=not-a-link', ip));
  return stored.map((s) => s.key);
};
{
  const v4 = await fiveFor(V4), v6 = await fiveFor(V6), again = await fiveFor(V4);
  ok('A1: the booking service list and the four change-or-cancel links each ask the limiter once', v4.length === 5 && v6.length === 5, JSON.stringify(v4));
  ok('A2: none of them keeps the address, an IPv4 or an IPv6 one, or the start of it', [...v4, ...v6].every((k) => !keeps(k, V4) && !keeps(k, V6)), JSON.stringify([...v4, ...v6]));
  const WORDS = ['book:types', 'book:manage', 'book:manage:slots', 'book:manage:act', 'book:manage:ics'];
  ok('A3: each is stored as what it limits and a 16-character code, nothing else', [v4, v6].every((keys) => keys.every((k, i) => k.startsWith(WORDS[i] + ':') && /^[0-9a-f]{16}$/.test(k.slice(WORDS[i].length + 1)))), JSON.stringify(v4));
  ok('A4: the five keep five counts of their own', new Set(v4).size === 5 && new Set(v6).size === 5);
  ok('A5: the same visitor lands in the same five rows in the window; another visitor in others', JSON.stringify(again) === JSON.stringify(v4) && v4.every((k) => !v6.includes(k)));
}

// ═══ B. every shape of bucket, through both doors ═══
{
  const shapes = (ip) => [
    `sales_decide:${ip}`,                 // the address last, unmarked (most of the 19)
    `intake_get:${SITE}:${ip}`,           // after an id
    `pvpw:${TOKEN}:${ip}`,                 // after a shared draft's link token
    `forms:ip:${ip}`,                     // marked, as item 279 had it
    `${ip}:anything`,                     // first
    ip,                                   // on its own
    `backup:email:someone@example.com`,   // an email is not kept either
  ];
  for (const ip of [V4, V6]) {
    stored.length = 0;
    for (const b of shapes(ip)) await rateAllow(b, 10, 60);
    await rateAllowBoth({ bucket: `px:ip:${ip}`, max: 120 }, { bucket: `px:site:${SITE}`, max: 1200 }, 60);
    const keys = stored.map((s) => s.key);
    ok(`B1 (${ip.includes(':') ? 'IPv6' : 'IPv4'}): wherever the address sits in a bucket, it is not stored`, keys.length === 9 && keys.every((k) => !keeps(k, ip)), JSON.stringify(keys));
    ok(`B2 (${ip.includes(':') ? 'IPv6' : 'IPv4'}): every stored bucket is plain words and ids, then a 16-character code`, keys.every(shapeOk), JSON.stringify(keys));
    ok(`B3 (${ip.includes(':') ? 'IPv6' : 'IPv4'}): a bucket that starts with the address is stored as "limit", not as part of it`, keys[4].startsWith('limit:') && keys[5].startsWith('limit:'), JSON.stringify(keys.slice(4, 6)));
    ok(`B4 (${ip.includes(':') ? 'IPv6' : 'IPv4'}): no email and no link token is kept as typed either; a site's id may show`, keys.every((k) => !k.includes('someone') && !k.includes('example') && !k.includes(TOKEN)) && keys[1].startsWith(`intake_get:${SITE}:`) && /^pvpw:[0-9a-f]{16}$/.test(keys[2]) && /^backup:email:[0-9a-f]{16}$/.test(keys[6]), JSON.stringify(keys));
  }
  stored.length = 0;
  await rateAllow(`sales_sign:${V4}`, 20, 60);
  ok('B5: what the limiter stores is storedBucket() of the bucket in its window', stored.length === 1 && stored[0].window === '2026-11-29T12:00:00.000Z' && stored[0].key === storedBucket(`sales_sign:${V4}`, stored[0].window), JSON.stringify(stored));
  const W = '2026-11-29T12:00:00.000Z';
  ok('B6: a bucket of plain words and ids only is kept as written; nothing in it could be an address', storedBucket('survey:day', W) === 'survey:day' && storedBucket(`fresh:send:${SITE}`, W) === `fresh:send:${SITE}` && storedBucket('book:types:unknown', W) === 'book:types:unknown');
  ok('B7: nothing made of hex passes for a word: an IPv6 group, a code or a token (cafe:babe::1, deadbeef, Abc)', storedBucket('cafe:babe::1', W).startsWith('limit:') && /^book:types:[0-9a-f]{16}$/.test(storedBucket('book:types:cafe:babe::1', W)) && /^x:[0-9a-f]{16}$/.test(storedBucket('x:fe80::1', W)) && /^x:[0-9a-f]{16}$/.test(storedBucket('x:deadbeef', W)) && /^x:[0-9a-f]{16}$/.test(storedBucket('x:Abc', W)));
}

// ═══ C. counting still works; the signing evidence is unchanged ═══
{
  const W = '2026-11-29T12:00:00.000Z', NEXT = '2026-11-29T12:01:00.000Z';
  ok('C1: one visitor’s bucket is one row for the whole window, and a new one the next window', storedBucket(`book:types:${V4}`, W) === storedBucket(`book:types:${V4}`, W) && storedBucket(`book:types:${V4}`, W) !== storedBucket(`book:types:${V4}`, NEXT));
  stored.length = 0;
  await rateAllow(`px:ip:${V4}`, 120, 60);
  await rateAllowBoth({ bucket: `px:ip:${V4}`, max: 120 }, { bucket: `px:site:${SITE}`, max: 1200 }, 60);
  ok('C2: both doors store the same bucket the same way, so they count together', stored.length === 3 && stored[0].key === stored[1].key && stored[1].door === 'both', JSON.stringify(stored));
  // a window longer than a day (the review ask's 30 days): the code follows the window, not the
  // date, so the first hour and the last day of one window land in the same row
  const MONTH = 30 * 86400;
  const start = Math.floor(Date.parse('2026-11-29T12:00:30Z') / (MONTH * 1000)) * MONTH * 1000;
  const keyAt = async (ms) => { const undo = pinClock(ms); try { stored.length = 0; await rateAllow(`reviewask:${SITE}:0123abcd`, 1, MONTH); return stored[0]?.key; } finally { undo(); } };
  const early = await keyAt(start + 3600_000), late = await keyAt(start + 29 * 86400_000), after = await keyAt(start + MONTH * 1000 + 60_000);
  ok('C3: a 30-day window is one row from its first hour to its last day, and a new row after it', !!early && early === late && after !== early, JSON.stringify({ early, late, after }));
  ok('C4: the address itself is still read as given, for the signing evidence privacy.html describes', clientIp(visitor('/sales/sign', V4)) === V4 && clientIp(visitor('/sales/sign', V6)) === V6);
}

restoreClock();
globalThis.fetch = pg;
const failed = results.filter((x) => !x).length;
console.log(`\n════ LIMITER KEEPS NO ADDRESS (item 467): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
