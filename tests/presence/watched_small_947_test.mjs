// ── Builder item 947: the small ones about websites on their own hosts ────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/watched_small_947_test.mjs
//   1. Health listed a customer who has no website as a website that needs a look, and sent the owner to a Sites card
//      that isn't there.
//   2. The website's own health card was put together as for a site hosted here, out of the empty draft kept in the
//      app: "Your website isn't published yet", "Connect a domain". It now says what is watched.
//   3. The reminder email said 11 days for a domain Home called 12. The email, Home, Domains, its panel, Health and
//      the domain card count on one calendar now, wherever the address was typed.
// The real routes and the real daily round, on the strict pretend database. Fake names only.
import { db, out, world, clock, client, front, req, words, owner, member, site, monthOf, tally, STUDIO } from './elsewhere_world.mjs';

const S = '../../supabase/functions/presence/';
const { handleHealthSites } = await import(S + 'lib/health_sites.ts');
const { handleWebsiteHealth, handleWebsiteHealthPdf } = await import(S + 'routes/health_page.ts');
const { handleAgency, forgetKeptNeeds } = await import(S + 'agency/routes.ts');
const L = await import(S + 'commerce/lifecycle.ts');
const { elsewhereDomain } = await import(S + 'lib/domain_elsewhere.ts');
const { ok, done } = tally();
const J = (x) => JSON.stringify(x);
const T = () => db.tables;
const NOW = '2026-12-22T18:00:00.000Z';

// ═══ 1. Health: only websites ═══
{
  world(NOW);
  const logo = client({ name: 'Pat’s Logo', portalOnly: true });
  const waiting = client({ name: 'Hill Flowers' });                                                       // hosted elsewhere, its address not given yet: it has a Sites card
  const typed = client({ name: 'Harbor Bakery', portalOnly: true, record: 'harborbakery.example' });      // typed on the customer's page before 945
  const card = client({ name: 'Cedar Dental', domain: 'cedardental.example', ok: true });
  const health = async () => (await front(() => handleHealthSites({}, NOW))).body.data;
  let d = await health();
  const row = (c) => d.rows.find((r) => r.site_id === c.ws);
  ok('a customer with no website isn’t on Health’s list of websites', !row(logo), J(row(logo)));
  ok('…so nothing sends the owner to a Sites card that isn’t there', !d.rows.some((r) => r.name === 'Pat’s Logo') && d.rows.filter((r) => r.attention).map((r) => r.name).join() === 'Hill Flowers', J(d.rows.map((r) => [r.name, r.attention])));
  ok('one whose address isn’t given yet is, and its Sites card is where to add it', row(waiting)?.domain.words === 'No address yet: add it on its Sites card' && row(waiting).domain.href === '/sites.html' && row(waiting).attention === 1, J(row(waiting)));
  ok('one with its address on the customer’s record is, at that address', row(typed)?.address === 'https://harborbakery.example/' && row(typed).attention === 0, J(row(typed)));
  ok('and so is one with its address on its card', row(card)?.online.state === 'ok' && row(card).address === 'https://cedardental.example/', J(row(card)));

  // the studio's list can't be read: which of them has a card isn't known, so nobody is sent to one
  db.fail.add('presence_agency_clients');
  d = await health();
  ok('the studio’s list can’t be read: it says so, and sends nobody to a card that may not be there', d.partial === true && !d.rows.some((r) => /Sites card/.test(r.domain.words)) && !(row(logo)?.attention) && !(row(waiting)?.attention), J([d.partial, d.rows.map((r) => [r.name, r.domain.words, r.attention])]));
  db.fail.delete('presence_agency_clients');
  // the addresses can't be read: one that may have a website stays on the list
  db.fail.add('presence_monitor_connections');
  d = await health();
  ok('the addresses can’t be read: a website isn’t taken off the list for it', d.partial === true && row(typed)?.domain.words === 'Its address couldn’t be read just now', J(row(typed)));
  db.fail.delete('presence_monitor_connections');
}

// ═══ 2. The website's own health card ═══
{
  const UNTRUE = /publish|almost ready|connect a domain|custom domain|studio address|built-in|global network|contact form|every version|search engines|not listed|visitor insights|content is complete/i;
  const card = async (c) => { const r = await front(() => handleWebsiteHealth(c.site(), {})); const d = r.body?.data; return { status: r.status, d, say: J(d || r.body), checks: (d?.categories || []).flatMap((k) => k.checks.map((x) => ({ ...x, key: k.key }))) }; };
  const has = (h, re) => h.checks.find((x) => re.test(x.title));
  world(NOW);
  const c = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', ok: true, days: monthOf('2026-12', { to: 21, bad: { 4: 20 } }), row: { uptime_checked_at: '2026-12-22T17:50:00+00:00', domain_registrar: 'GoDaddy.com, LLC', domain_expires_at: '2027-09-14T18:00:00+00:00', domain_checked_at: '2026-12-22T08:00:00+00:00', domain_lookup_status: 'ok' } });
  let h = await card(c);
  ok('nothing on it speaks of a website built or published here', h.status === 200 && h.checks.length > 0 && !UNTRUE.test(h.say), (h.say.match(UNTRUE) || [''])[0] + ' … ' + h.say);
  ok('it is online, as its 15-minute check found it', has(h, /^Your website is online right now$/)?.state === 'ok' && /every 15 minutes/.test(has(h, /^Your website is online right now$/).why), J(h.checks));
  ok('…how much of the last 30 days it answered, never rounded up', has(h, /^Online 96\.2% of the last 30 days$/)?.state === 'attention', J(h.checks.map((x) => x.title)));
  ok('…its padlock, since each check goes over it', has(h, /connection is secure/i)?.state === 'ok', J(h.checks.map((x) => x.title)));
  ok('…who its domain is with and when it runs out', /GoDaddy/.test(has(h, /domain/i)?.why || '') && /September 14, 2027/.test(has(h, /domain/i).why) && has(h, /domain/i).state === 'ok', J(has(h, /domain/i)));
  ok('…and in one line, what this is', /own host/.test(h.d.summary), h.d.summary);
  ok('nobody proved it is theirs, so no daily look at its pages is claimed: its memory is the empty draft’s', h.d.memory === null, J(h.d.memory));

  // its domain is about to end: said, with the way in at the company it is with
  Object.assign(c.site(), { domain_expires_at: '2027-01-03T18:00:00+00:00' });
  h = await card(c);
  ok('…and the line above says nothing more about it', !/GoDaddy/.test(h.d.summary), h.d.summary);
  ok('a domain that ends in 12 days needs a look, with where to renew it', has(h, /domain/i)?.state === 'attention' && /in 12 days/.test(has(h, /domain/i).why) && /godaddy\.com/.test(has(h, /domain/i).action_href || '') && has(h, /domain/i).action_label === 'Sign in to GoDaddy', J(has(h, /domain/i)));

  // the registry's own word, which beats a date: a lapsed domain's can jump a year ahead
  Object.assign(c.site(), { domain_expires_at: '2027-12-01T18:00:00+00:00', domain_statuses: ['redemption period'] });
  h = await card(c);
  ok('a domain its registry is about to let go is never "registered until next year"', has(h, /redemption period/)?.state === 'attention' && !has(h, /is registered/) && !/2027/.test(h.say), J(h.checks.filter((x) => /domain/i.test(x.title))));
  // when it ends couldn't be read
  Object.assign(c.site(), { domain_expires_at: null, domain_registrar: '', domain_lookup_status: 'failed', domain_statuses: null });
  h = await card(c);
  ok('when its domain ends couldn’t be read: it says so, and claims nothing', /couldn’t read who the domain is with, or when it runs out/.test(h.d.summary) && !has(h, /domain/i), J([h.d.summary, h.checks.map((x) => x.title)]));

  // the email on its domain, looked up as for a website hosted here
  const protectedMail = () => { out.dns.set('MX harborbakery.example', ['1 mx.mailhost.example.']); out.dns.set('TXT harborbakery.example', ['"v=spf1 include:mailhost.example ~all"']); out.dns.set('TXT _dmarc.harborbakery.example', ['"v=DMARC1; p=none"']); };
  ok('no email on its domain: nothing is said about email', !has(h, /email/i), J(h.checks.map((x) => x.title)));
  protectedMail();
  h = await card(c);
  ok('email on its domain that is protected is said to be', has(h, /^Your email is protected$/)?.state === 'ok', J(h.checks.map((x) => x.title)));
  out.dns.delete('TXT _dmarc.harborbakery.example');
  h = await card(c);
  ok('…and one that isn’t needs a look', has(h, /^Your email isn’t fully protected$/)?.state === 'attention', J(h.checks.map((x) => x.title)));
  out.dns.clear();

  // it stops answering
  Object.assign(c.site(), { uptime_ok: false, uptime_fail_streak: 1 });
  h = await card(c);
  ok('one missed check: neither online nor down is claimed', !has(h, /online right now|isn’t answering/) && !has(h, /secure/), J(h.checks.map((x) => x.title)));
  Object.assign(c.site(), { uptime_ok: false, uptime_fail_streak: 3 });
  h = await card(c);
  ok('it isn’t answering: said, with who can say why', has(h, /^Your website isn’t answering right now$/)?.state === 'attention' && /The company that hosts it/.test(has(h, /isn’t answering/).why) && !has(h, /secure/), J(h.checks));

  // known where, not looked at yet
  const fresh = client({ name: 'Oak Garage', domain: 'oakgarage.example' });
  h = await card(fresh);
  ok('not looked at yet: it says when it will be, and that nothing is wrong isn’t claimed', h.status === 200 && h.d.overall === 'new' && /every 15 minutes/.test(h.d.summary) && !/looking good|healthy/i.test(h.say) && !UNTRUE.test(h.say), h.say);
  // nobody gave an address
  const none = client({ name: 'Hill Flowers' });
  h = await card(none);
  ok('no address given: there is nothing to check, and it says so', h.status === 200 && h.d.overall === 'new' && /address/.test(h.d.summary) && !UNTRUE.test(h.say), h.say);
  // the address can't be read
  db.fail.add('presence_monitor_connections');
  h = await card(none);
  ok('the address can’t be read: it says so, never that there is none', h.status === 502 && !h.d, h.say);
  db.fail.delete('presence_monitor_connections');
  // what the checks found can't be read
  out.refuse = [{ method: 'GET', has: `presence_sites?id=eq.${c.ws}` }];
  h = await card(c);
  ok('what the checks found can’t be read: it says so, never "All good"', h.status === 502 && !h.d, h.say);
  out.refuse = [];

  // proved to be theirs: the daily look at its real pages, and Google's speed test, are on it as well
  const proven = client({ name: 'Fern Studio', record: 'fernstudio.example', proof: 'verified', ok: true });
  T().presence_speed_scores = [{ id: 1, site_id: proven.ws, phones: 42, computers: 88, measured_at: '2026-12-20T18:00:00+00:00', reason: 'weekly' }];
  T().presence_health_days = [{ site_id: proven.ws, day: '2026-12-22', critical: 0, warning: 1, fingerprints: ['a'], run_id: null }];
  h = await card(proven);
  ok('proved to be theirs: what the daily look at its pages found is kept with it', h.d?.memory?.kept === true && !UNTRUE.test(J(h.d.categories)), J(h.d?.memory));
  ok('…and Google’s speed test of it', /42/.test(has(h, /speed score/)?.title || '') && has(h, /speed score/).state === 'attention', J(h.checks.map((x) => x.title)));
  const pdf = await front(() => handleWebsiteHealthPdf(proven.site(), {}));
  ok('its PDF is at its own address', pdf.status === 200 && /fernstudio\.example/.test(pdf.pdf), pdf.pdf.slice(0, 300) + J(pdf.body));
  const noPdf = await front(() => handleWebsiteHealthPdf(c.site(), {}));
  ok('and one whose pages nobody looks at has none that says "All good" of them', noPdf.status === 409 && !/All good/.test(noPdf.pdf), J([noPdf.status, noPdf.body, noPdf.pdf.slice(0, 200)]));

  // proved today: until tomorrow the kept days are the empty draft's, so nothing is made of them
  T().presence_monitor_connections.find((r) => r.site_id === proven.ws).verified_at = '2026-12-22T09:00:00+00:00';
  T().presence_health_days = [{ site_id: proven.ws, day: '2026-12-22', critical: 2, warning: 7, fingerprints: ['a'], run_id: null }, { site_id: proven.ws, day: '2026-12-14', critical: 2, warning: 9, fingerprints: ['a', 'b'], run_id: null }];
  h = await card(proven);
  ok('proved today: what the daily check found in the empty draft before that isn’t put down to their website', h.status === 200 && h.d.memory === null && /first look hasn’t come round yet/.test(h.d.summary), J([h.d?.memory, h.d?.summary]));
  const early = await front(() => handleWebsiteHealthPdf(proven.site(), {}));
  ok('…and there is no PDF of it', early.status === 409, J([early.status, early.body]));
  db.fail.add('presence_health_days');
  h = await card(proven);
  ok('what the daily look found can’t be read: the card says so, beside what is known', h.status === 200 && /couldn’t read what the daily look/.test(h.d.summary) && !!has(h, /online right now/), h.say);
  const unread = await front(() => handleWebsiteHealthPdf(proven.site(), {}));
  ok('what the daily look found can’t be read: the PDF says so, never "All good"', unread.status === 502 && !/All good/.test(unread.pdf || ''), J([unread.status, unread.body]));
  db.fail.delete('presence_health_days');

  // one hosted here is as it was
  const here = client({ name: 'New Shop', hosted: true, row: { status: 'draft', last_published_at: null } });
  h = await card(here);
  ok('one being built here says what it did', h.status === 200 && !!has(h, /^Your website isn’t published yet$/), h.say);
}

// ═══ 3. One number of days, everywhere ═══
for (const [when, now, q] of [['9 AM in Burbank', '2026-12-21T17:00:00.000Z', 'today=2026-12-21&tzo=480'], ['9:30 PM in Burbank, already the next day in London', '2026-12-22T05:30:00.000Z', 'today=2026-12-21&tzo=480']]) {
  // at noon on Jan 2, and at 8 PM on Jan 2, which is Jan 3 in London: 12 days away either way
  for (const [at, ends] of [['noon', '2027-01-02T20:00:00+00:00'], ['the evening', '2027-01-03T04:00:00+00:00']]) for (const place of ['domain', 'record']) {
    world(now);
    const c = client({ name: 'Harbor Bakery', [place]: 'harborbakery.example' });
    out.registry.set('harborbakery.example', { ends, registrar: 'GoDaddy.com, LLC' });
    await front(async () => { await L.runDomainWatch(10); return new Response('{}', { headers: { 'Content-Type': 'application/json' } }); });
    forgetKeptNeeds();
    const get = async (path) => (await front(() => handleAgency(req('GET', path), path.split('?')[0], 'GET', member, owner, {}))).body.data;
    const home = await get(`/agency/needs-you?fresh=1&${q}`), doms = await get('/agency/domains'), panel = await get(`/agency/domains/${c.ws}`), health = (await front(() => handleHealthSites({}, now))).body.data;
    const said = {
      emails: [...new Set(out.mails.map((m) => (/in (\d+) days/.exec(m.subject) || [])[1]))].join(),
      home: (/in (\d+) days/.exec([...(home.rows || []), ...(home.rest || [])].find((r) => r.key === `broken:domain:${c.ws}`)?.what || '') || [])[1],
      domains: String(doms.domains.find((x) => x.site_id === c.ws)?.days_left), panel: String(panel.days_left ?? panel.domain?.days_left),
      health: (/in (\d+) days/.exec(health.rows.find((r) => r.site_id === c.ws)?.domain.words || '') || [])[1],
      card: (/in (\d+) days/.exec((await elsewhereDomain(c.site(), now)).lines.join(' ')) || [])[1],
    };
    ok(`${when}, a domain that ends at ${at} on January 2, typed on ${place === 'domain' ? 'its Sites card' : 'the customer’s page'}: 12 days, everywhere it is said`, out.mails.length > 0 && Object.values(said).every((x) => x === '12'), J([said, out.mails.map((m) => [m.to, m.subject])]));
  }
}
done();
