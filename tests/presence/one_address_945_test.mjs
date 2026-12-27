// ── Builder item 945: one address, two places to type it ────────────────────────────────────
// The address of a website on its own host is typed on its card on Sites, or on the customer's page
// ("Their site lives somewhere else?"). Typed on the customer's page it went to the watched-site
// record alone, which the daily domain round never read: the renewal date was never looked up,
// nobody was reminded, and Domains, Home and Health didn't have it. Now one rule says where a
// website is (lib/portal_address.ts elsewhereHost) and every reader uses it. An address typed on the
// customer's page from now on is kept as one typed on the card. One kept there before is watched and
// listed as it is, and the studio alone is reminded, saying so, until the owner asks for the client
// to be reminded too: nobody told them a client would be emailed. The real routes and the real round
// on the strict in-memory database (elsewhere_world.mjs). Fake names only.
import { world, clock, client, front, words, out, db, quiet, site as studio, owner, member, req, tally, settled } from './elsewhere_world.mjs';
const S = '../../supabase/functions/presence/';
const { handleAgency, forgetKeptNeeds } = await import(S + 'agency/routes.ts');
const C = await import(S + 'routes/customers.ts');
const L = await import(S + 'commerce/lifecycle.ts');
const { runWatchedUptime } = await import(S + 'monitor/watched_uptime.ts');
const { handleHealthSites } = await import(S + 'lib/health_sites.ts');
const M = await import(S + 'routes/monitor.ts');
const { provisionForSignup } = await import(S + 'commerce/provision.ts');
const { ok, done } = tally();
const J = JSON.stringify, T = () => db.tables;

const NOW = '2026-12-22T20:00:00Z';   // noon in Los Angeles, the studio's own clock
const GODADDY = (ends) => ({ ends, registrar: 'GoDaddy.com, LLC' });
// a write forgets what the lists kept for two seconds, as the front door (index.ts) does after any write it answers
const agency = (method, path, b) => { const [route] = path.split('?'); forgetKeptNeeds(); return front(() => handleAgency(req(method, path, b), route, method, member, owner, {})); };
const typedOnTheirPage = (c, address) => front(() => C.handleCustomerRoute(req('POST', `/sales/customers/${c.cid}/website`, { address }), `/sales/customers/${c.cid}/website`, 'POST', studio, owner, {}));
const typedOnTheirCard = (c, address) => agency('POST', `/agency/sites/${c.ws}/address`, { address });
const round = async () => { const r = await quiet(() => L.runDomainWatch(10)); await settled(); return r; };
/** The names looked up at the registry, but for the app's own (ops/own_domain.ts looks at that in the same round). */
const asked = () => out.asked.filter((n) => n !== 'app.test');
const kept = (c) => T().presence_monitor_connections.find((m) => m.site_id === c.ws);
const domains = async () => (await agency('GET', '/agency/domains')).body;
const onDomains = async (c) => ((await domains())?.data?.domains || []).find((d) => d.site_id === c.ws);
const panel = async (c) => (await agency('GET', `/agency/domains/${c.ws}`));
const home = async () => (await agency('GET', '/agency/needs-you?fresh=1&today=2026-12-22&tzo=480')).body?.data?.rows || [];
const card = async (c) => ((await agency('GET', '/agency/sites')).body?.data || []).find((s) => s.site_id === c.ws);
const health = async (c) => ((await front(() => handleHealthSites({}, NOW))).body?.data?.rows || []).find((r) => r.site_id === c.ws);
const to = (who) => out.mails.filter((m) => m.to === who);
const studioMails = () => to('owner@studio.test');
/** The next day, or the next quarter of an hour. */
const later = (iso) => { clock(iso); };
const notices = (c) => T().presence_plan_notices.filter((n) => n.client_id === c.cid && n.kind === 'domain_expiry');

// ═══ 1. Typed on the customer's page, it is watched, listed and reminded as from the card ═══
{
  world(NOW);
  const page = client({ name: 'Harbor Bakery' }), cardOne = client({ name: 'Hill Florist' });
  out.registry.set('harborbakery.example', GODADDY('2027-01-03T20:00:00Z'));
  out.registry.set('hillflorist.example', GODADDY('2027-01-03T20:00:00Z'));
  const a = await typedOnTheirPage(page, 'https://HarborBakery.example/menu'), b = await typedOnTheirCard(cardOne, 'hillflorist.example');
  ok('typed on the customer’s page, it saves', a.status === 200 && a.body?.data?.address === 'harborbakery.example' && b.status === 200, J([a.body, b.body]));
  ok('…in both places, so nothing has to guess', page.site().custom_domain === 'harborbakery.example' && kept(page)?.domain === 'harborbakery.example' && kept(page)?.status === 'pending', J([page.site().custom_domain, kept(page)]));
  ok('…and nobody is emailed by the saving of it', !out.mails.length, J(out.mails));
  const r = await round();
  ok('the daily round asks who it is with and when it runs out', asked().includes('harborbakery.example') && page.site().domain_registrar === 'GoDaddy.com, LLC' && String(page.site().domain_expires_at).startsWith('2027-01-03'), J([asked(), page.site().domain_registrar, page.site().domain_expires_at]));
  ok('both are due, and both are done', r.checked === 2 && r.warned === 2 && r.failed === 0, J(r));
  const theirs = to(page.email), same = to(cardOne.email);
  ok('the client is reminded, as one typed on the card is', theirs.length === 1 && /^Your domain harborbakery\.example expires in 12 days$/.test(theirs[0].subject) && same.length === 1, J(out.mails.map((m) => [m.to, m.subject])));
  ok('…and the studio gets its copy, which says so', studioMails().filter((m) => /harborbakery/.test(m.subject) && /Your client has been sent the same reminder/.test(words(m.html))).length === 1, J(studioMails().map((m) => words(m.html))));
  const p = await onDomains(page), c = await onDomains(cardOne), plain = (d) => d && { status: d.status, words: d.status_words, provider: d.provider, days: d.days_left, hosted: d.hosted };
  ok('Domains lists it, word for word as the other', !!p && p.domain === 'harborbakery.example' && J(plain(p)) === J(plain(c)), J([plain(p), plain(c)]));
  const pd = (await panel(page)).body?.data, cd = (await panel(cardOne)).body?.data;
  ok('its panel opens, with where to renew it', pd?.domain === 'harborbakery.example' && pd?.where?.renew_at?.company === 'GoDaddy' && J(pd?.where) === J(cd?.where), J(pd?.where));
  ok('…and nothing says only the studio is reminded, since the client is', !!pd && !pd.studio_only && /to the client and you/.test(pd.history?.[0]?.words || ''), J([pd?.studio_only, pd?.history]));
  const rows = await home();
  ok('Home says it is about to end', rows.find((x) => x.key === `broken:domain:${page.ws}`)?.what === 'harborbakery.example expires in 12 days', J(rows.map((x) => [x.key, x.what])));
  const s = await card(page);
  ok('its card on Sites has the name and its last day', s?.domain === 'harborbakery.example' && s?.domain_days === 12 && s?.address === 'https://harborbakery.example', J([s?.domain, s?.domain_days, s?.address]));
  ok('Health says when it runs out', /expires in 12 days/i.test((await health(page))?.domain?.words || ''), J((await health(page))?.domain));
  const mails = out.mails.length;
  later('2026-12-22T20:15:00Z'); await round();
  ok('a quarter of an hour later nothing is asked or sent again', out.mails.length === mails && asked().filter((n) => n === 'harborbakery.example').length === 1, J(asked()));
}

// ═══ 2. The same checks, and nothing is made when one says no ═══
{
  world(NOW);
  const c = client({ name: 'Harbor Bakery' }), other = client({ name: 'Marlow Kitchen', hosted: true, domain: 'marlow.example' });
  // somebody saved as a customer with no workspace yet
  const cid = '77777777-7777-4777-8777-777777777777';
  T().clients.push({ id: cid, name: 'Pat Logo', email: 'pat@logo.example', status: 'active' });
  T().presence_service_links.push({ id: '77777777-0000-4777-8777-777777777777', agency_site_id: studio.id, customer_client_id: cid, customer_site_id: null, project_id: null, status: 'active', created_at: '2026-06-01T00:00:00+00:00' });
  const newOne = { cid };
  const made = () => J([T().presence_sites.length, T().presence_monitor_connections.length, T().presence_agency_clients.length, c.site().custom_domain]), before = made();
  const inside = await typedOnTheirPage(newOne, 'http://127.0.0.1/admin'), local = await typedOnTheirPage(c, 'printer.local'), junk = await typedOnTheirPage(c, 'not a website');
  ok('an address only this machine can reach is refused, as on the card', local.status === 400 && /isn’t a public website/.test(local.body?.message || ''), J([local.status, local.body]));
  ok('…and words that aren’t an address, as before', junk.status === 422 && inside.status >= 400 && inside.status < 500, J([junk.status, junk.body, inside.status]));
  const taken = await typedOnTheirPage(newOne, 'marlow.example');
  ok('one that is on another website here is refused, as on the card', taken.status === 409 && taken.body?.error === 'taken_here' && /already on another website here/.test(taken.body?.message || ''), J([taken.status, taken.body]));
  out.refuse = [{ method: 'GET', has: 'presence_sites?custom_domain=eq.' }];
  const unread = await typedOnTheirPage(newOne, 'patlogo.example'), unreadCard = await typedOnTheirCard(c, 'patlogo.example');
  ok('when that can’t be looked up, it says so and saves nothing, at either place', unread.status === 502 && unreadCard.status === 502 && /try again/i.test(unread.body?.message || ''), J([unread.status, unread.body, unreadCard.status, unreadCard.body]));
  ok('nothing was made or changed by any of them', made() === before, `${made()} was ${before}`);
  out.refuse = [];
  ok('and then it saves', (await typedOnTheirPage(newOne, 'patlogo.example')).status === 200 && T().presence_sites.some((s) => s.client_id === cid && s.custom_domain === 'patlogo.example'), J(T().presence_sites.map((s) => s.custom_domain)));
  // the second half doesn't land: nothing is left half on file
  out.refuse = [{ method: 'PATCH', has: `presence_sites?id=eq.${c.ws}`, body: 'custom_domain' }];
  const half = await typedOnTheirPage(c, 'harborbakery.example');
  ok('a step that doesn’t save leaves no half of it, and says to try again', half.status === 502 && !kept(c) && !c.site().custom_domain && /try again/i.test(half.body?.message || ''), J([half.status, half.body, kept(c), c.site().custom_domain]));
  out.refuse = [];
  ok('…and trying again works', (await typedOnTheirPage(c, 'harborbakery.example')).status === 200 && c.site().custom_domain === 'harborbakery.example' && other.site().custom_domain === 'marlow.example');
}

// ═══ 3. One that was typed there before: watched and listed, and the studio alone is reminded ═══
{
  world(NOW);
  const old = client({ name: 'Harbor Bakery', record: 'harborbakery.example' });
  out.registry.set('harborbakery.example', GODADDY('2027-01-03T20:00:00Z'));
  const r = await round();
  ok('an address already on their record is looked up, with no change to the row', r.checked === 1 && asked().includes('harborbakery.example') && old.site().domain_registrar === 'GoDaddy.com, LLC' && !old.site().custom_domain, J([r, asked(), old.site().custom_domain]));
  ok('the client is emailed nothing they weren’t before', !to(old.email).length, J(out.mails.map((m) => [m.to, m.subject])));
  const m = studioMails()[0];
  ok('the studio is reminded, once, and told their client wasn’t', studioMails().length === 1 && /harborbakery\.example expires in 12 days/.test(m?.subject || '') && /hasn’t been emailed/.test(words(m?.html)) && !/same reminder/.test(words(m?.html)), J([studioMails().length, words(m?.html)]));
  ok('…with where to switch it on', /Remind them too/.test(words(m?.html)) && new RegExp(`domains\\.html\\?domain=${old.ws}`).test(m?.html || ''), m?.html);
  const d = await onDomains(old), p = (await panel(old)).body?.data;
  ok('Domains lists it', d?.domain === 'harborbakery.example' && d?.days_left === 12, J(d && [d.domain, d.days_left]));
  ok('its panel says only the studio is reminded, and so does its history', p?.studio_only === true && /12 days|15-day/.test(J(p?.history)) && /to you$/.test(p?.history?.[0]?.words || '') && !/client/.test(p?.history?.[0]?.words || ''), J([p?.studio_only, p?.history]));
  ok('Home has it, as from the card', (await home()).find((x) => x.key === `broken:domain:${old.ws}`)?.when === 'It’s with GoDaddy', J((await home()).map((x) => x.key)));
  ok('Health has its date, and doesn’t send the owner to save it again', /harborbakery\.example: expires in 12 days/i.test((await health(old))?.domain?.words || ''), J((await health(old))?.domain));
  const ask = await agency('POST', `/agency/domains/${old.ws}/access`, { preview: true, company: 'GoDaddy', invite: 'owner@studio.test' });
  ok('Ask for access knows which domain it is about', ask.status === 200 && /harborbakery\.example/.test(ask.body?.data?.text || ''), J([ask.status, ask.body?.error]));
  later('2026-12-22T20:05:00Z');
  const again = await agency('POST', `/agency/domains/${old.ws}/check`);
  ok('Check now looks at it (was: no domain to check)', again.status === 200 && again.body?.data?.domain === 'harborbakery.example' && again.body?.data?.studio_only === true && asked().filter((n) => n === 'harborbakery.example').length === 2, J([again.status, again.body?.error, asked()]));
  ok('…and nobody hears twice', out.mails.length === 1, J(out.mails.map((x) => [x.to, x.subject])));

  // their email stops arriving: the studio alone, too
  out.mails = [];
  T().presence_sales_templates.push({ id: crypto.randomUUID(), site_id: old.ws, kind: 'proposal', name: '__domain_mail__', title: '', body: J({ domain: 'harborbakery.example', mx: ['10 mail.harborbakery.example'], seen_at: '2026-12-01T00:00:00Z', words: 'x' }), deleted_at: null, updated_at: '2026-12-01T00:00:00+00:00', created_by: 'system' });
  for (const day of ['23', '24', '25']) { later(`2026-12-${day}T21:00:00Z`); await round(); }
  const gone = out.mails.filter((x) => /may have stopped arriving/.test(x.subject));
  ok('their email records gone: the studio is told, and that their client wasn’t', gone.length === 1 && gone[0].to === 'owner@studio.test' && /hasn’t been emailed/.test(words(gone[0].html)), J(out.mails.map((x) => [x.to, x.subject])));

  // the owner asks for them to be reminded too
  out.mails = [];
  const facts = () => J([old.site().domain_registrar, old.site().domain_expires_at, old.site().domain_lookup_status]), had = facts();
  const press = await typedOnTheirCard(old, 'harborbakery.example');
  ok('Remind them too keeps the address, its proof and what is known about it', press.status === 200 && old.site().custom_domain === 'harborbakery.example' && facts() === had && kept(old)?.domain === 'harborbakery.example', J([press.body, facts(), had]));
  ok('…and by itself emails nobody', !out.mails.length);
  later('2026-12-25T21:15:00Z'); await round();
  ok('the next round reminds the client, with the studio’s copy, once each', to(old.email).length === 1 && studioMails().length === 1 && /same reminder/.test(words(studioMails()[0].html)), J(out.mails.map((x) => [x.to, x.subject, words(x.html).slice(0, 90)])));
  const after = (await panel(old)).body?.data;
  ok('the panel stops saying only the studio is, and its history says who had which', !after?.studio_only && after?.history?.filter((h) => /to the client and you$/.test(h.words)).length === 1 && after?.history?.filter((h) => /reminder sent to you$/.test(h.words)).length === 1, J([after?.studio_only, after?.history]));
  ok('one reminder about it is on the bell, not two', notices(old).filter((n) => n.status === 'active').length === 1, J(notices(old)));

  // whose client this is can't be read: nobody can be told, so it isn't kept as said, and the next look says it
  world(NOW);
  const lost = client({ name: 'Hill Flowers', record: 'hillflowers.example' });
  out.registry.set('hillflowers.example', GODADDY('2027-01-03T20:00:00Z'));
  out.refuse = ['presence_service_links?customer_site_id=eq.', 'presence_agency_clients?site_id=eq.'].map((x) => ({ method: 'GET', has: x + lost.ws }));
  await round();
  ok('nobody could be told, so nothing is kept as told', !out.mails.length && !notices(lost).length && !!lost.site().domain_checked_at, J([out.mails.map((x) => x.to), notices(lost)]));
  out.refuse = []; later('2026-12-23T21:00:00Z'); await round();
  ok('…and the next look tells the studio', studioMails().length === 1 && out.mails.length === 1 && notices(lost).length === 1, J(out.mails.map((x) => [x.to, x.subject])));
}

// ═══ 4. Two different addresses on file: every reader gives the same one ═══
{
  world(NOW);
  const c = client({ name: 'Harbor Bakery', domain: 'oldname.example', record: 'newname.example' });
  out.registry.set('oldname.example', { ends: '2027-01-01T20:00:00Z', registrar: 'Corner Domains Ltd' });
  out.registry.set('newname.example', GODADDY('2027-01-03T20:00:00Z'));
  await round();
  ok('the round looks up the one on record, which their portal and Search Console use', asked().includes('newname.example') && !asked().includes('oldname.example') && c.site().domain_registrar === 'GoDaddy.com, LLC', J(asked()));
  ok('nobody told the client about that one, so the studio alone hears', !to(c.email).length && studioMails().length === 1, J(out.mails.map((m) => [m.to, m.subject])));
  const s = await card(c);
  ok('Domains, its panel, Sites and Health all say that one', (await onDomains(c))?.domain === 'newname.example' && (await panel(c)).body?.data?.domain === 'newname.example' && s?.domain === 'newname.example' && s?.address === 'https://newname.example' && /^newname\.example/.test((await health(c))?.domain?.words || ''), J([(await onDomains(c))?.domain, (await panel(c)).body?.data?.domain, s?.domain, s?.address, (await health(c))?.domain]));
  await quiet(() => runWatchedUptime());
  ok('the 15-minute check visits that one too', out.visited.includes('newname.example') && !out.visited.includes('oldname.example'), J(out.visited));
}

// ═══ 5. Changed or taken off at one place, it is changed or gone at both ═══
{
  world(NOW);
  const c = client({ name: 'Harbor Bakery' }), old = client({ name: 'Hill Florist', record: 'hillflorist.example' }), cardOnly = client({ name: 'Orchard Dental', domain: 'orchard.example' }), rebuild = client({ name: 'Marlow Kitchen', hosted: true, domain: 'marlow.example' });
  for (const n of ['harborbakery', 'hillflorist', 'orchard']) out.registry.set(`${n}.example`, GODADDY('2027-09-03T20:00:00Z'));
  await typedOnTheirPage(c, 'harborbakery.example');
  await round();
  const connect = (x, url) => front(() => M.handleMonitorConnect(req('POST', '/monitor/connect', { url }), x.site(), owner, {}));
  const known = (x) => [x.site().domain_registrar, x.site().domain_expires_at, x.site().domain_checked_at].filter(Boolean).length;
  ok('(all three are known by now)', known(c) === 3 && known(old) === 3 && known(cardOnly) === 3, J([known(c), known(old), known(cardOnly)]));
  const same = await connect(cardOnly, 'https://orchard.example');
  ok('connecting the same address for its proof changes nothing else', same.status === 200 && cardOnly.site().custom_domain === 'orchard.example' && known(cardOnly) === 3 && kept(cardOnly)?.domain === 'orchard.example', J([same.status, cardOnly.site().custom_domain, known(cardOnly)]));
  const moved = await connect(c, 'https://harborbread.example'), movedOld = await connect(old, 'https://hillflowers.example');
  ok('connected to another address on their website page, both places follow', moved.status === 200 && c.site().custom_domain === 'harborbread.example' && kept(c)?.domain === 'harborbread.example', J([c.site().custom_domain, kept(c)?.domain]));
  ok('…one that was only on record stays so', movedOld.status === 200 && !old.site().custom_domain && kept(old)?.domain === 'hillflowers.example', J([old.site().custom_domain, kept(old)?.domain]));
  ok('…and nothing known about the old name is said of the new one', known(c) === 0 && known(old) === 0 && !(await onDomains(c))?.expires_at, J([known(c), known(old), await onDomains(c)]));
  out.refuse = [{ method: 'PATCH', has: `presence_sites?id=eq.${c.ws}` }];
  const stuck = await connect(c, 'https://harborcakes.example');
  ok('a change that doesn’t save changes nothing', stuck.status === 502 && kept(c)?.domain === 'harborbread.example' && c.site().custom_domain === 'harborbread.example', J([stuck.status, kept(c)?.domain]));
  out.refuse = [];
  await quiet(() => connect(rebuild, 'https://elsewhere.example'));
  ok('a website hosted here keeps its own domain whatever is typed there', rebuild.site().custom_domain === 'marlow.example');
  await round();
  const off = await front(() => M.handleMonitorDisconnect(c.site(), owner, {})), offOld = await front(() => M.handleMonitorDisconnect(old.site(), owner, {}));
  ok('disconnected there, it is gone from both, with all that was known about it', off.status === 200 && offOld.status === 200 && !kept(c) && !c.site().custom_domain && known(c) === 0 && !kept(old) && known(old) === 0, J([off.status, kept(c), c.site().custom_domain, known(c), known(old)]));
  ok('…so Domains and Sites stop listing it', !(await onDomains(c)) && !(await card(c))?.address, J([await onDomains(c), (await card(c))?.address]));
  ok('nothing connected: it still says so, and takes nothing off', (await front(() => M.handleMonitorDisconnect(rebuild.site(), owner, {}))).status === 404 && rebuild.site().custom_domain === 'marlow.example');
}
{
  // a website that moves here: nothing known about the old host's name comes along
  world(NOW);
  const old = client({ name: 'Hill Florist', record: 'hillflorist.example' });
  out.registry.set('hillflorist.example', GODADDY('2027-09-03T20:00:00Z'));
  await round();
  const r = await quiet(() => provisionForSignup({ clientId: old.cid, businessName: 'Hill Florist', plan: 'presence', patch: { status: 'active' }, skipHosting: true }));
  ok('moved here, the site starts with no domain and nothing said about one', r.ok && old.site().edition === 'presence' && !old.site().custom_domain && !old.site().domain_registrar && !old.site().domain_expires_at && !old.site().domain_checked_at && kept(old)?.domain === 'hillflorist.example', J([r.ok, old.site().edition, old.site().domain_registrar, old.site().domain_expires_at]));
}

// ═══ 6. What can't be read is never "none" ═══
{
  world(NOW);
  const old = client({ name: 'Harbor Bakery', record: 'harborbakery.example' }), cardOne = client({ name: 'Hill Florist', domain: 'hillflorist.example' }), ours = client({ name: 'Marlow Kitchen', hosted: true, domain: 'marlow.example' });
  for (const n of ['harborbakery', 'hillflorist', 'marlow']) out.registry.set(`${n}.example`, GODADDY('2027-01-03T20:00:00Z'));
  out.refuse = [{ method: 'GET', has: 'presence_monitor_connections?' }];
  await round();
  ok('the records can’t be read: a website hosted here is looked at all the same', asked().includes('marlow.example') && !!ours.site().domain_checked_at, J(asked()));
  ok('…and the ones on their own hosts wait for the next round, unmarked', !asked().includes('hillflorist.example') && !asked().includes('harborbakery.example') && !cardOne.site().domain_checked_at && !old.site().domain_checked_at, J(asked()));
  const list = await domains();
  ok('Domains says some of it wouldn’t load, never that there is no such domain', list?.partial === true, J([list?.partial, list?.data?.domains?.map((d) => d.domain)]));
  const p = await panel(old), chk = await agency('POST', `/agency/domains/${old.ws}/check`), acc = await agency('POST', `/agency/domains/${old.ws}/access`, { preview: true });
  ok('its panel, Check now and Ask for access say to try again (was: not one of your clients)', p.status === 502 && chk.status === 502 && acc.status === 502, J([p.status, chk.status, acc.status]));
  const h = await health(old);
  ok('Health doesn’t say there is no address', h?.domain?.state === 'unknown' && !/no address/i.test(J(h)), J(h));
  out.refuse = [];
  later('2026-12-22T20:15:00Z'); await round();
  ok('the next round looks at both', asked().includes('hillflorist.example') && asked().includes('harborbakery.example'), J(asked()));
}

// ═══ 7. The round stays in order: ten at a time, the longest wait first, never the Trash ═══
{
  world(NOW);
  const at = (h) => `2026-12-${String(20 - Math.floor(h / 24)).padStart(2, '0')}T${String(23 - (h % 24)).padStart(2, '0')}:00:00+00:00`;
  // eight whose address is on their card and eight on their record, checked at different times; the higher the number, the longer ago
  const list = Array.from({ length: 16 }, (_, i) => client({ name: `Shop ${i}`, [i % 2 ? 'record' : 'domain']: `shop${i}.example`, row: { domain_checked_at: at(i) } }));
  for (let i = 0; i < 30; i++) client({ name: `Portal ${i}`, portalOnly: true });   // no website at all: never looked at, and never in the way
  const binned = client({ name: 'Gone Shop', record: 'gone.example', trashed: true });
  const fresh = client({ name: 'Fresh Shop', record: 'fresh.example', row: { domain_checked_at: '2026-12-22T12:00:00+00:00' } });
  const never = client({ name: 'New Shop', record: 'new.example' });
  const closed = client({ name: 'Closed Shop', record: 'closed.example', row: { status: 'archived' } });   // its plan ended long ago: the card's address went, the record stayed
  const r = await round();
  const want = ['new.example', ...Array.from({ length: 9 }, (_, k) => `shop${15 - k}.example`)];
  ok('ten are looked at, the never-checked one first, then the longest since', r.checked === 10 && J(asked()) === J(want), J([r.checked, asked()]));
  ok('one whose workspace was closed isn’t, and Domains doesn’t list it', !asked().includes('closed.example') && !closed.site().domain_checked_at && !(await onDomains(closed)), J(asked()));
  ok('one in the Trash isn’t, nor one checked today', !asked().includes('gone.example') && !asked().includes('fresh.example') && !binned.site().domain_checked_at && !!never.site().domain_checked_at && !!fresh.site(), J(asked()));
  later('2026-12-22T20:15:00Z'); await round();
  ok('the rest are next', J(asked().slice(10)) === J(Array.from({ length: 7 }, (_, k) => `shop${6 - k}.example`)), J(asked().slice(10)));
  // more records than one read brings back
  world(NOW);
  for (let i = 0; i < 1040; i++) T().presence_monitor_connections.push({ site_id: `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`, url: `https://n${i}.example/`, domain: `n${i}.example`, platform: 'custom', method: 'meta', token: 'dds-0', status: 'pending', verified_at: null, last_check_note: '' });
  const last = client({ name: 'Last Shop', record: 'last.example' });
  await round();
  ok('a record past the first thousand is found too', asked().includes('last.example') && !!last.site().domain_checked_at, J(asked()));
}

// ═══ 8. Disconnect pressed by the client: the studio gets a line in the app, and nobody an email ═══
{
  world(NOW);
  const theirs = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', record: 'harborbakery.example' }), byUs = client({ name: 'Hill Florist', domain: 'hillflorist.example', record: 'hillflorist.example' });
  const alone = client({ name: 'Marlow Kitchen', domain: 'marlow.example', record: 'marlow.example' });
  T().presence_agency_clients = T().presence_agency_clients.filter((l) => l.site_id !== alone.ws); T().presence_service_links = T().presence_service_links.filter((l) => l.customer_site_id !== alone.ws);   // no studio looks after it: whoever presses it owns it
  const person = (c) => ({ kind: 'client', userId: '44444444-4444-4444-8444-444444444444', email: c.email, jwt: 'jwt-client', requestId: 't' });
  const said = [];
  for (const [c, who] of [[theirs, person(theirs)], [byUs, owner], [byUs, null], [alone, person(alone)]]) if (who) said.push((await front(() => M.handleMonitorDisconnect(c.site(), who, {}))).status);
  await settled();
  for (const n of T().presence_plan_notices) n.created_at = new Date(NOW).toISOString();   // the stand-in stamps its own day, and the bell goes back two weeks
  const bell = (await agency('GET', '/agency/needs-you?fresh=1&today=2026-12-22&tzo=480')).body?.data?.news || [];
  const line = bell.filter((n) => n.site_id === theirs.ws);
  ok('all three come off', J(said) === J([200, 200, 200]), J(said));
  ok('the studio’s bell says whose, which address and who pressed it', line.length === 1 && line[0].title === `Harbor Bakery: harborbakery.example was disconnected by ${theirs.email}`, J(bell));
  ok('…and what ended with it', line[0]?.sub === 'The check every 15 minutes and any reminders before its domain runs out ended with it.', J(line));
  ok('nothing when the studio pressed it itself, or when no studio looks after the website', bell.length === 1 && T().presence_plan_notices.length === 1, J(T().presence_plan_notices));
  ok('nobody is emailed', !out.mails.length, J(out.mails.map((m) => [m.to, m.subject])));
}

// ═══ 9. One that is passed over never holds a place in the round ═══
{
  // our own free address, left on a card from before: nobody's domain, so nothing is looked up
  world(NOW);
  const ours = Array.from({ length: 10 }, (_, i) => client({ name: `Old ${i}`, domain: `presence-${String(i).repeat(12)}.netlify.app` }));
  const live = client({ name: 'Still Here', domain: 'still-here.example', row: { domain_checked_at: '2026-12-19T12:00:00+00:00' } });
  out.registry.set('still-here.example', GODADDY('2027-01-03T20:00:00Z'));
  await round(); later('2026-12-22T20:15:00Z'); await round();
  ok('ten at our own free address, never looked at: the others are looked up all the same, and reminded', asked().includes('still-here.example') && to(live.email).length === 1, J([asked(), out.mails.map((m) => [m.to, m.subject])]));
  ok('…those ten are marked as looked at, and nobody is told anything about them', ours.every((c) => !!c.site().domain_checked_at) && !asked().some((n) => /netlify/.test(n)) && out.mails.every((m) => /still-here/.test(m.subject)), J(asked()));
  // more in the Trash than one read can leave out
  world(NOW);
  for (let i = 0; i < 112; i++) client({ name: `Gone ${i}`, domain: `gone-${i}.example`, trashed: true });
  const here = client({ name: 'Still Here', domain: 'still-here.example', row: { domain_checked_at: '2026-12-19T12:00:00+00:00' } });
  out.registry.set('still-here.example', GODADDY('2027-01-03T20:00:00Z'));
  for (const t of ['20:00', '20:15', '20:30']) { later(`2026-12-22T${t}:00Z`); await round(); }
  ok('more than a hundred in the Trash: the others are looked up all the same, and nobody in the Trash is', J(asked()) === J(['still-here.example']) && to(here.email).length === 1, J(asked()));
}

// ═══ 10. A website builder's free address: watched, with no domain of theirs to renew ═══
{
  world(NOW);
  const wix = client({ name: 'Harbor Bakery', domain: 'harborbakery.wixsite.com' }), net = client({ name: 'Hill Florist', domain: 'hillflorist.netlify.app' }), own = client({ name: 'Mill Lane', domain: 'milllane.example' });
  // one whose row still holds what an older round read about the builder's own domain
  const before = client({ name: 'Orchard Dental', domain: 'orchard.weebly.com', row: { domain_checked_at: '2026-12-22T12:00:00+00:00', domain_lookup_status: 'ok', domain_registrar: 'MarkMonitor Inc.', domain_expires_at: '2027-01-03T20:00:00+00:00' } });
  for (const n of ['wixsite.com', 'harborbakery.wixsite.com', 'netlify.app', 'hillflorist.netlify.app']) out.registry.set(n, { ends: '2027-01-03T20:00:00Z', registrar: 'MarkMonitor Inc.' });
  out.registry.set('milllane.example', GODADDY('2027-01-03T20:00:00Z'));
  await round();
  ok('its domain is the builder’s, so nobody is told that it runs out', !to(wix.email).length && !to(net.email).length && to(own.email).length === 1 && studioMails().every((m) => /milllane/.test(m.subject)), J(out.mails.map((m) => [m.to, m.subject])));
  ok('…its date isn’t asked for or kept, and it has had its look', !asked().some((n) => /wixsite|netlify/.test(n)) && [wix, net].every((c) => !c.site().domain_expires_at && !c.site().domain_registrar && !!c.site().domain_checked_at), J([asked(), wix.site(), net.site()]));
  ok('…it isn’t on Domains, which lists the domains to renew', !(await onDomains(wix)) && !(await onDomains(net)) && !(await onDomains(before)) && !!(await onDomains(own)), J((await domains())?.data?.domains?.map((d) => d.domain)));
  const { handleFoundationsGet } = await import(S + 'routes/foundations.ts'), { handleWebsiteHealth } = await import(S + 'routes/health_page.ts'), R = await import(S + 'ops/report_watched.ts');
  for (const [c, whose] of [[wix, 'Wix'], [net, 'Netlify'], [before, 'Weebly']]) {
    const sheet = (await front(() => handleFoundationsGet(c.site(), {}))).body?.data?.elsewhere, card1 = (await front(() => handleWebsiteHealth(c.site(), {}))).body?.data, said = J(card1);
    ok(`its sheet says whose address it is, and never to renew it: ${whose}`, J(sheet?.lines) === J([`The website is at ${c.site().custom_domain}, on its own host. Nothing here changes where it points.`, `The address is a free one from ${whose}, so there’s no domain to renew.`]) && !sheet.sign_in, J(sheet));
    ok(`…and so does the health card: ${whose}`, said.includes(`The address is a free one from ${whose}, so there’s no domain to renew.`) && !/MarkMonitor|runs out|Renew it|Your domain/.test(said), said);
    ok(`…and the monthly report has no line about its renewal: ${whose}`, (await quiet(async () => R.watchedMonth(c.site(), await R.whereWatched(c.site()), '2026-11'))).renews === undefined);
  }
  ok('Health lists it with no date and nothing to look at', (await health(wix))?.domain?.state === 'ok' && (await health(wix)).domain.words === 'harborbakery.wixsite.com', J((await health(wix))?.domain));
  // …and it is watched like any other
  for (const c of [wix, net]) out.down.add(c.site().custom_domain);
  out.mails.length = 0;
  for (const t of ['20:15', '20:30', '20:45']) { later(`2026-12-22T${t}:00Z`); await quiet(() => runWatchedUptime()); }
  await settled(() => studioMails().length > 1);
  for (const c of [wix, net]) ok(`the studio hears when it doesn’t answer: ${c.site().custom_domain}`, studioMails().filter((m) => m.subject.includes(c.site().custom_domain) || words(m.html).includes(c.site().custom_domain)).length === 1, J(studioMails().map((m) => m.subject)));
  // the free addresses of five more: each one's own date runs out soon, and it is the builder's to renew
  world(NOW);
  const more = [['canva.site', 'Canva', 'harborbakery.my.canva.site'], ['carrd.co', 'Carrd', 'hillflorist.carrd.co'], ['blogspot.com', 'Blogger', 'milllane.blogspot.com'], ['web.app', 'Google', 'orcharddental.web.app'], ['firebaseapp.com', 'Google', 'orcharddental.firebaseapp.com']].map(([theirs, whose, domain]) => {
    for (const n of [theirs, domain]) out.registry.set(n, { ends: '2027-01-03T20:00:00Z', registrar: 'MarkMonitor Inc.' });
    return [whose, client({ name: `At ${whose}`, domain })];
  });
  await round();
  for (const [whose, c] of more) {
    const sheet = (await front(() => handleFoundationsGet(c.site(), {}))).body?.data?.elsewhere;
    ok(`${whose}’s free address is known as one: nobody is told that it runs out, and its sheet says there’s nothing to renew`, !to(c.email).length && !studioMails().some((m) => m.subject.includes(c.site().custom_domain)) && !c.site().domain_expires_at && J(sheet?.lines).includes(`The address is a free one from ${whose}, so there’s no domain to renew.`), J([out.mails.map((m) => [m.to, m.subject]), sheet?.lines]));
  }
}
// ═══ 11. Every look at a watched website goes through the same guard ═══
{
  const KINDS = [['on its Sites card', { domain: 'moved.example' }], ['on their own page', { record: 'moved.example' }], ['on their own page, and proven', { record: 'moved.example', proof: 'verified' }]];
  /** One website with its address in one of the three places, answering until now; `set` says what has changed since. Three rounds. */
  const watch = async (o, set) => {
    world(NOW);
    const c = client({ name: 'Moved Bakery', ok: true, ...o });
    set();
    for (const t of ['20:15', '20:30', '20:45']) { later(`2026-12-22T${t}:00Z`); await quiet(() => runWatchedUptime()); }
    await settled();
    return c;
  };
  const told = () => studioMails().map((m) => m.subject), DOWN = J(['Moved Bakery: moved.example isn’t answering']);
  for (const [where, o] of KINDS) {
    let c = await watch(o, () => out.sendsTo.set('moved.example', 'http://10.0.0.5/'));
    ok(`its address ${where}: sent on to one that isn’t public, the round doesn’t go there`, out.visited.includes('moved.example') && !out.visited.includes('10.0.0.5'), J(out.visited));
    ok('…it isn’t called answering, and the studio hears so, once', c.site().uptime_ok === false && J(told()) === DOWN, J([c.site().uptime_ok, told()]));
    c = await watch(o, () => ['moved.example', ...Array.from({ length: 14 }, (_, i) => `step-${i}.moved.example`)].forEach((n, i, all) => out.sendsTo.set(n, `https://${all[i + 1] || 'home.moved.example'}/`)));
    ok('…sent on fifteen times to public ones, it answers as it did', c.site().uptime_ok === true && !!c.site().uptime_checked_at && out.visited.filter((n) => n === 'home.moved.example').length === 3 && !told().length, J([c.site().uptime_ok, out.visited, told()]));
    c = await watch(o, () => { out.at.set('moved.example', []); out.down.add('moved.example'); });
    ok('…its name has no address any more: the studio hears so, once', c.site().uptime_ok === false && J(told()) === DOWN, J([c.site().uptime_ok, told()]));
    // a website anybody can open is never called down for how its host answers a look
    c = await watch(o, () => out.sendsTo.set('moved.example', 'https://www.moved.example/, https://www.moved.example/'));
    ok('…a host that sends its redirect twice: it goes there, and it answers', c.site().uptime_ok === true && out.visited.filter((n) => n === 'www.moved.example').length === 3 && !told().length, J([c.site().uptime_ok, out.visited, told()]));
    c = await watch(o, () => out.noHead.set('moved.example', 403));
    ok('…a host that refuses the quick look and shows the page: it answers', c.site().uptime_ok === true && !!c.site().uptime_checked_at && !told().length, J([c.site().uptime_ok, told()]));
    c = await watch(o, () => out.at.set('moved.example', ['93.184.216.34', '10.0.0.5']));
    ok('…a name with a public address and one that isn’t: never visited, and not called down, as a browser can open it', !out.visited.length && c.site().uptime_ok === true && c.site().uptime_fail_streak === 0 && !told().length, J([out.visited, c.site().uptime_ok, c.site().uptime_fail_streak, told()]));
  }
  // its name now leads somewhere that isn't public, as a host does with a website it has closed
  for (const [where, o] of [KINDS[0], KINDS[2]]) {
    const c = await watch(o, () => out.at.set('moved.example', ['127.0.0.1']));
    ok(`its address ${where}: its name now leads to one that isn’t public, so nobody can open it: never visited, and the studio hears so, once`, !out.visited.length && c.site().uptime_ok === false && J(told()) === DOWN, J([out.visited, c.site().uptime_ok, told()]));
  }
}
done();
