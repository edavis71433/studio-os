// ── Builder item 947, for an A: the padlock of a website on its own host is about to end ────────
//   deno run --allow-read --allow-env --allow-net tests/presence/padlock_ends_947_test.mjs
// The company that hosts the website renews it, and nobody here knew when that hadn't happened until visitors met a
// warning in place of the website. The daily domain round now reads the end off the certificate the website itself
// hands out, and Home, Domains and Health say so two weeks before. Nobody is emailed.
// A real TLS server on this machine hands out certificates made here; nothing outside is reached. Fake names only.
import { db, out, world, clock, client, front, req, quiet, settled, words, owner, member, tally } from './elsewhere_world.mjs';

const S = '../../supabase/functions/presence/';
const { handleHealthSites } = await import(S + 'lib/health_sites.ts');
const { handleWebsiteHealth } = await import(S + 'routes/health_page.ts');
const { handleAgency, forgetKeptNeeds } = await import(S + 'agency/routes.ts');
const L = await import(S + 'commerce/lifecycle.ts');
const P = await import(S + 'lib/padlock_end.ts').catch(() => null);   // the code before had no such file
const { ok, done } = tally();
const J = (x) => JSON.stringify(x);
const NOW = '2026-12-22T20:00:00Z';   // noon in Los Angeles, the studio's own clock

// ── A certificate and a server that hands it out ──
const enc = new TextEncoder();
const der = (kind, ...parts) => { const b = parts.flatMap((p) => [...p]), n = b.length; return Uint8Array.from([kind, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]), ...b]); };
const oid = (...b) => der(6, b);
const at = (iso) => { const s = iso.replace(/[-:T]/g, ''); return Number(s.slice(0, 4)) < 2050 ? der(0x17, enc.encode(s.slice(2))) : der(0x18, enc.encode(s)); };
const called = (name) => der(0x30, der(0x31, der(0x30, oid(0x55, 4, 3), der(0x0c, enc.encode(name)))));
async function certificate(names, from, until) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const how = der(0x30, oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 4, 3, 2)), theirs = der(0x30, oid(0x55, 0x1d, 0x11), der(4, der(0x30, ...names.map((n) => der(0x82, enc.encode(n))))));
  const body = der(0x30, der(0xa0, der(2, [2])), der(2, [1]), how, called('Padlocks for tests'), der(0x30, at(from), at(until)), called(names[0]), new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey)), der(0xa3, der(0x30, theirs)));
  const mark = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, body));
  const number = (b) => { let i = 0; while (i < b.length - 1 && !b[i]) i++; return der(2, b[i] > 127 ? [0, ...b.slice(i)] : b.slice(i)); };
  const whole = der(0x30, body, how, der(3, [0], der(0x30, number(mark.slice(0, 32)), number(mark.slice(32)))));
  const pem = (what, b) => `-----BEGIN ${what}-----\n${btoa(String.fromCharCode(...b)).replace(/(.{64})/g, '$1\n').trim()}\n-----END ${what}-----\n`;
  return { whole, cert: pem('CERTIFICATE', whole), key: pem('PRIVATE KEY', new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey))) };
}
const servers = [];
const serve = (listener, each) => { servers.push(listener); (async () => { for await (const c of listener) await each(c).catch(() => {}).finally(() => { try { c.close(); } catch { /* gone */ } }); })().catch(() => {}); return listener.addr.port; };
const secure = ({ cert, key }) => serve(Deno.listenTls({ hostname: '127.0.0.1', port: 0, cert, key }), (c) => c.handshake());
const plain = (each) => serve(Deno.listen({ hostname: '127.0.0.1', port: 0 }), each);

/** `name`'s website is on a machine of its own on the internet, and that machine is the server on `port` here. */
let ips = 0;
const lives = (name, port, ip = `93.184.216.${++ips}`) => { out.dns.set(`A ${name}`, [ip]); out.machines.set(ip, port); return ip; };
const agency = (method, path, b) => { const [route] = path.split('?'); forgetKeptNeeds(); return front(() => handleAgency(req(method, path, b), route, method, member, owner, {})); };
const round = async () => { const r = await quiet(() => L.runDomainWatch(10)); await settled(); return r; };
const home = async () => { const d = (await agency('GET', '/agency/needs-you?fresh=1&today=2026-12-22&tzo=480')).body?.data; return [...(d?.rows || []), ...(d?.rest || [])]; };
const onDomains = async (c) => ((await agency('GET', '/agency/domains')).body?.data?.domains || []).find((d) => d.site_id === c.ws);
const panel = async (c) => (await agency('GET', `/agency/domains/${c.ws}`)).body?.data;
const health = async (c) => ((await front(() => handleHealthSites({}, NOW))).body?.data?.rows || []).find((r) => r.site_id === c.ws);
const card = async (c) => (await front(() => handleWebsiteHealth(c.site(), {}))).body?.data;
const GODADDY = { registrar: 'GoDaddy.com, LLC', ends: '2027-08-01T20:00:00Z' };

// ═══ 1. Read off the website itself ═══
if (!P) ok('the end of a padlock can be read at all', false, 'no lib/padlock_end.ts');
else {
  world(NOW);
  P.padlockDeps.waitMs = 1500;
  const ninety = await certificate(['cedar.example', 'www.cedar.example'], '2026-10-04T00:00:00Z', '2027-01-02T07:30:00Z');
  lives('cedar.example', secure(ninety));
  ok('a website’s padlock: the day it ends, as its certificate has it', await P.padlockEnd('cedar.example') === '2027-01-02T07:30:00Z', await P.padlockEnd('cedar.example'));
  lives('www.cedar.example', secure(ninety));
  ok('…at its other name too', await P.padlockEnd('www.cedar.example') === '2027-01-02T07:30:00Z');
  lives('shop.birch.example', secure(await certificate(['*.birch.example'], '2026-03-01T00:00:00Z', '2027-03-01T00:00:00Z')));
  ok('one for every name under theirs counts', await P.padlockEnd('shop.birch.example') === '2027-03-01T00:00:00Z');
  lives('far.example', secure(await certificate(['far.example'], '2026-01-01T00:00:00Z', '2051-06-01T00:00:00Z')));
  ok('one written the long way, past 2050', await P.padlockEnd('far.example') === '2051-06-01T00:00:00Z');
  lives('late.example', secure(await certificate(['late.example'], '2026-09-20T00:00:00Z', '2026-12-19T00:00:00Z')));
  ok('one that has ended already is read as well: it is why the website doesn’t answer', await P.padlockEnd('late.example') === '2026-12-19T00:00:00Z');
  // as big as they come, cut over several records and several answers
  const many = await certificate(['wide.example', ...Array.from({ length: 95 }, (_, i) => `a-rather-long-name-for-one-website-number-${i}.wide.example`)], '2026-10-04T00:00:00Z', '2027-01-02T07:30:00Z');
  lives('wide.example', secure(many));
  ok('a certificate of several thousand letters', many.whole.length > 5000 && await P.padlockEnd('wide.example') === '2027-01-02T07:30:00Z', many.whole.length);
  const u24 = (n) => [n >> 16, (n >> 8) & 255, n & 255], said = [2, 0, 0, 2, 3, 3, 11, ...u24(ninety.whole.length + 6), ...u24(ninety.whole.length + 3), ...u24(ninety.whole.length), ...ninety.whole];
  lives('cedar.example', plain(async (c) => {
    await c.read(new Uint8Array(4096));
    const cut = []; for (let i = 0; i < said.length; i += 100) { const p = said.slice(i, i + 100); cut.push(22, 3, 3, 0, p.length, ...p); }
    for (let i = 0; i < cut.length; i += 77) { await c.write(Uint8Array.from(cut.slice(i, i + 77))); await new Promise((r) => setTimeout(r, 1)); }
    await c.read(new Uint8Array(4096));
  }));
  ok('…and one that comes in crumbs is put together again', await P.padlockEnd('cedar.example') === '2027-01-02T07:30:00Z');

  // ═══ 2. What says nothing ═══
  lives('short.example', secure(await certificate(['short.example'], '2026-11-20T00:00:00Z', '2027-01-04T00:00:00Z')));
  ok('one made for six weeks is renewed in its last two as a matter of course: nothing is said', await P.padlockEnd('short.example') === null);
  lives('parked.example', secure(ninety));
  ok('another website’s padlock isn’t taken for theirs', await P.padlockEnd('parked.example') === null);
  lives('edar.example', secure(ninety));
  ok('…nor one whose name only ends the same', await P.padlockEnd('edar.example') === null);
  lives('newonly.example', plain(async (c) => { await c.read(new Uint8Array(4096)); await c.write(Uint8Array.from([21, 3, 3, 0, 2, 2, 70])); }));
  ok('a machine that only speaks the newest way refuses: not known', await P.padlockEnd('newonly.example') === null);
  lives('closed.example', plain(async () => {}));
  ok('one that hangs up: not known', await P.padlockEnd('closed.example') === null);
  lives('rubbish.example', plain(async (c) => { await c.read(new Uint8Array(4096)); await c.write(enc.encode('HTTP/1.1 400 Bad Request\r\n\r\n')); }));
  ok('one that answers with something else: not known', await P.padlockEnd('rubbish.example') === null);
  lives('broken.example', plain(async (c) => { await c.read(new Uint8Array(4096)); const b = [11, 0, 0, 16, 0, 0, 13, 0, 0, 10, 0x30, 0x84, 255, 255, 255, 255, 1, 2, 3, 4]; await c.write(Uint8Array.from([22, 3, 3, 0, b.length, ...b])); }));
  ok('a certificate that isn’t one: not known', await P.padlockEnd('broken.example') === null);
  lives('nobody.example', 0);
  ok('a machine that isn’t there: not known', await P.padlockEnd('nobody.example') === null);
  P.padlockDeps.waitMs = 150;
  let left = null;
  lives('silent.example', plain(async (c) => { left = c.read(new Uint8Array(4096)).then(() => c.read(new Uint8Array(1))); await left; }));
  const from = performance.now();
  ok('one that never answers is given up', await P.padlockEnd('silent.example') === null && performance.now() - from < 1400, performance.now() - from);
  await settled(() => !!left);
  ok('…and hung up on', !!left && await Promise.race([left.then((n) => n === null, () => true), new Promise((r) => setTimeout(() => r(false), 1000))]));
  P.padlockDeps.waitMs = 1500;
  // never a machine inside
  const before = out.dialled.length;
  lives('inside.example', secure(ninety), '10.0.0.5'); lives('meta.example', secure(ninety), '169.254.169.254');
  out.dns.set('A two.example', ['93.184.216.200', '127.0.0.1']); out.dns.set('A nowhere.example', []);
  const inside = [await P.padlockEnd('inside.example'), await P.padlockEnd('meta.example'), await P.padlockEnd('two.example'), await P.padlockEnd('nowhere.example')];
  ok('a name that leads to a machine inside, or to none, isn’t gone to', inside.every((x) => x === null) && out.dialled.length === before, J([inside, out.dialled.slice(before)]));
}

// ═══ 3. The daily round, and what Home, Domains and Health say ═══
const ending = secure(await certificate(['cedar.example', 'fern.example', 'marlow.example'], '2026-10-04T00:00:00Z', '2027-01-01T20:00:00Z'));
const fresh = secure(await certificate(['cedar.example', 'dale.example'], '2026-12-21T00:00:00Z', '2027-03-21T20:00:00Z'));
{
  world(NOW);
  const cedar = client({ name: 'Cedar Salon', domain: 'cedar.example', ok: true }), fern = client({ name: 'Fern Yoga', record: 'fern.example', ok: true }), dale = client({ name: 'Dale Cycles', domain: 'dale.example', ok: true });
  const ours = client({ name: 'Marlow Kitchen', hosted: true, domain: 'marlow.example', ok: true }), none = client({ name: 'Pat Logo', portalOnly: true });
  for (const n of ['cedar.example', 'fern.example', 'dale.example', 'marlow.example']) out.registry.set(n, GODADDY);
  lives('cedar.example', ending); lives('fern.example', ending); lives('dale.example', fresh); const here = lives('marlow.example', ending);
  await round();
  const until = (c) => String(c.site().cert_expires_at || '');
  ok('the daily round keeps the day their padlock ends', until(cedar).startsWith('2027-01-01T20:00:00') && until(dale).startsWith('2027-03-21T20:00:00'), J([until(cedar), until(dale)]));
  ok('…also of one whose address is on the customer’s record alone', until(fern).startsWith('2027-01-01T20:00:00'), until(fern));
  ok('…and leaves one hosted here to the hosting company’s own word', !until(ours) && !out.dialled.some((d) => d.startsWith(here)), J([until(ours), out.dialled]));
  ok('a customer with no website is left alone', !none.site().domain_checked_at && !until(none));
  ok('nobody is emailed or rung about it', !out.mails.length && !db.tables.presence_plan_notices.some((n) => /padlock/i.test(`${n.headline} ${n.body}`)), J(out.mails.map((m) => [m.to, m.subject])));

  const rows = await home(), rowOf = (c) => rows.find((r) => r.key === `broken:padlock:${c.ws}`), a = rowOf(cedar), b = rowOf(fern);
  ok('Home says it is about to end, and who renews it', a?.what === 'the padlock for cedar.example ends in 10 days' && a.when === 'The company that hosts the website renews it, usually weeks before. Ask them about it', J(a));
  ok('…with the way to that domain, never to the card for one hosted here', a?.href === `/domains.html?domain=${cedar.ws}` && a.verb === 'Fix', J(a));
  ok('…and for the one on the customer’s record alone', b?.what === 'the padlock for fern.example ends in 10 days' && b.href === `/domains.html?domain=${fern.ws}`, J(b));
  ok('one with months to go isn’t on Home', !rowOf(dale) && !rowOf(ours), J([rowOf(dale), rowOf(ours)]));

  const d = await onDomains(cedar), e = await onDomains(dale), p = await panel(cedar);
  ok('Domains says it in its list', d?.status === 'padlock' && d.status_words === 'Padlock ends in 10 days' && d.tone === 'warn' && String(d.padlock_until).startsWith('2027-01-01'), J(d));
  ok('…and in its panel', p?.status_words === 'Padlock ends in 10 days' && String(p.padlock_until).startsWith('2027-01-01') && p.hosted === false, J(p));
  ok('one with months to go: hosted elsewhere as before, with the day', e?.status === 'elsewhere' && e.status_words === 'Hosted elsewhere' && String(e.padlock_until).startsWith('2027-03-21'), J(e));

  const h = await health(cedar), i = await health(dale), k = await card(cedar), l = await card(dale);
  ok('Health’s list says it', h?.padlock.state === 'attention' && h.padlock.words === 'It ends in 10 days' && h.padlock.href === '/domains.html', J(h?.padlock));
  ok('…and its domain is as fine as it was', h?.domain.state === 'ok' && h.attention === 1, J(h));
  ok('one with months to go is on', i?.padlock.state === 'ok' && i.padlock.words === 'On: it answers securely', J(i?.padlock));
  const checks = (x) => (x?.categories || []).flatMap((c) => c.checks), pad = checks(k).find((c) => /padlock/i.test(c.title));
  ok('the website’s own health card says it too', pad?.title === 'Your website’s padlock ends in 10 days' && pad.state === 'attention' && /The company that hosts it renews it/.test(pad.why), J(checks(k)));
  ok('…in place of the line that says it is fine, which the other one keeps', !checks(k).some((c) => c.title === 'Your connection is secure') && checks(l).some((c) => c.title === 'Your connection is secure'), J(checks(l)));

  // while it isn't answering, Domains says so, as Sites, Home and Health do
  dale.site().uptime_fail_streak = 2; dale.site().uptime_ok = false;
  const f = await onDomains(dale), g = await health(dale);
  ok('not answering: Domains says it too, and Health counts it once', f?.status === 'down' && f.status_words === 'Not answering' && f.tone === 'bad' && g?.online.state === 'attention' && g.domain.state === 'ok' && g.attention === 1, J([f, g]));
  cedar.site().uptime_fail_streak = 2;
  ok('…also of one whose padlock is about to end, until it has', (await onDomains(cedar))?.status_words === 'Not answering');
  cedar.site().uptime_fail_streak = 0;
  dale.site().uptime_fail_streak = 1;
  ok('…one missed look isn’t an outage', (await onDomains(dale))?.status_words === 'Hosted elsewhere');
  dale.site().uptime_fail_streak = 0; dale.site().uptime_ok = true;

  // the day before, the day itself, the day after
  for (const [now, today, days, words1, words2, words3] of [
    ['2026-12-31T20:00:00Z', '2026-12-31', 'ends in 1 day', 'Padlock ends in 1 day', 'It ends in 1 day', 'Your website’s padlock ends in 1 day'],
    ['2027-01-01T18:00:00Z', '2027-01-01', 'ends today', 'Padlock ends today', 'It ends today', 'Your website’s padlock ends today'],
    ['2027-01-02T20:00:00Z', '2027-01-02', 'has ended', 'Padlock ended', 'It ended', 'Your website’s padlock has ended']]) {
    clock(now);
    const x = (await agency('GET', `/agency/needs-you?fresh=1&today=${today}&tzo=480`)).body?.data, r = [...(x?.rows || []), ...(x?.rest || [])].find((q) => q.key === `broken:padlock:${cedar.ws}`);
    cedar.site().uptime_fail_streak = today === '2027-01-02' ? 2 : 0;   // once it has ended, visitors and our looks are turned away
    const on = await onDomains(cedar), he = ((await front(() => handleHealthSites({}, now))).body?.data?.rows || []).find((q) => q.site_id === cedar.ws), own = checks(await card(cedar)).find((c) => /padlock/i.test(c.title));
    ok(`${today}: the same words at every place`, r?.what === `the padlock for cedar.example ${days}` && on?.status_words === words1 && he?.padlock.words === words2 && own?.title === words3, J([r?.what, on?.status_words, he?.padlock, own?.title]));
  }

  // renewed: the next look takes it all away
  clock('2026-12-23T21:00:00Z');
  lives('cedar.example', fresh);
  await round();
  ok('renewed by their host: the next day’s look has the new day, and Home is quiet', until(cedar).startsWith('2027-03-21') && !(await home()).some((r) => r.key === `broken:padlock:${cedar.ws}`), until(cedar));
  // it can't be read one day: nothing old is said
  clock('2026-12-24T22:00:00Z');
  lives('fern.example', plain(async () => {}));
  await round();
  ok('a day it can’t be read: nothing is claimed, never the old day', !until(fern) && !(await home()).some((r) => r.key === `broken:padlock:${fern.ws}`), until(fern));
}

// ═══ 4. Check now, and another address ═══
{
  world(NOW);
  const c = client({ name: 'Cedar Salon', domain: 'cedar.example', ok: true });
  out.registry.set('cedar.example', GODADDY); out.registry.set('dale.example', GODADDY);
  lives('cedar.example', ending); lives('dale.example', plain(async () => {}));
  const now = await agency('POST', `/agency/domains/${c.ws}/check`);
  ok('Check now reads it at once', now.status === 200 && String((await panel(c))?.padlock_until).startsWith('2027-01-01'), J(now.body));
  const moved = await agency('POST', `/agency/sites/${c.ws}/address`, { address: 'dale.example' });
  ok('another address typed: the old one’s padlock goes with it', moved.status === 200 && c.site().custom_domain === 'dale.example' && !c.site().cert_expires_at && !(await home()).some((r) => r.key === `broken:padlock:${c.ws}`), J([moved.body, c.site().cert_expires_at]));
}
for (const s of servers) try { s.close(); } catch { /* closed */ }
done();
Deno.exit(0);   // a server's open conversation doesn't keep the suite waiting
