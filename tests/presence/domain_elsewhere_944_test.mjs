// ── Builder item 944: a domain about to end, for a website on its own host ──────────────────
// Home's Fix opened the card for connecting a domain here. For the older Watch plan that card gave two
// records which would point the client's working website at a host with nothing on it; for everyone else
// it said the site is "at its built-in address". Now every door says who the domain is with and links
// there, and no door gives such a website records to add. The real routes, on the strict in-memory
// database (elsewhere_world.mjs). Fake names only.
import { world, client, front, words, out, db, owner, member, req, tally, stored } from './elsewhere_world.mjs';
const S = '../../supabase/functions/presence/';
const { handleAgency } = await import(S + 'agency/routes.ts');
const F = await import(S + 'routes/foundations.ts');
const { handleDomain, handleDomainForward, handleClientDomain } = await import(S + 'routes/admin.ts');
const { svc } = await import(S + 'lib/db.ts');
const { ok, done } = tally();

const NOW = '2026-12-22T20:00:00Z';   // noon in Los Angeles, the studio's own clock
const home = async () => (await front(() => handleAgency(req('GET', '/agency/needs-you?fresh=1&today=2026-12-22&tzo=480'), '/agency/needs-you', 'GET', member, owner, {}))).body?.data;
const rowOf = (h, key) => (h?.rows || []).find((r) => r.key === key);
const sheet = async (c) => (await front(() => F.handleFoundationsGet(c.site(), {}))).body?.data;
const prepare = (c, body) => front(() => F.handleFoundationsPrepare(req('POST', '/foundations/prepare', body), c.site(), owner, {}));
const domain = (c, method, body) => front(() => handleDomain(req(method, '/foundations/domain', body), method, c.site(), owner, {}));
/** What the registry said about their name at the last daily round. */
const facts = (c, f) => Object.assign(c.site(), { domain_lookup_status: 'ok', domain_checked_at: '2026-12-22T12:00:00+00:00', ...f });
// our own host's addresses: what a record "to add here" would carry
const POINTS_HERE = /75\.2\.60\.5|netlify|built-in address|included address|almost there/i;

// ── Home ──
{
  world(NOW);
  const usual = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', ok: true });
  const watch = client({ name: 'Hill Florist', domain: 'hillflorist.example', plan: 'monitor', ok: true });
  const small = client({ name: 'Mill Lane Books', domain: 'milllane.example', ok: true });
  const quietOne = client({ name: 'Orchard Dental', domain: 'orchard.example', ok: true });
  const ours = client({ name: 'Marlow Kitchen', hosted: true, domain: 'marlow.example' });
  watch.site().netlify_site_id = 'nf-old';   // the older Watch plan kept a hosting id
  facts(usual, { domain_registrar: 'GoDaddy.com, LLC', domain_expires_at: '2027-01-03T20:00:00+00:00' });
  facts(watch, { domain_registrar: 'NAMECHEAP INC', domain_expires_at: '2026-12-22T21:00:00+00:00' });
  facts(small, { domain_registrar: 'Corner Domains Ltd', domain_expires_at: '2026-12-20T20:00:00+00:00' });
  facts(quietOne, { domain_registrar: '', domain_expires_at: '2027-01-10T20:00:00+00:00' });
  facts(ours, { domain_registrar: 'GoDaddy.com, LLC', domain_expires_at: '2027-01-03T20:00:00+00:00' });
  const h = await home();
  const a = rowOf(h, `broken:domain:${usual.ws}`), b = rowOf(h, `broken:domain:${watch.ws}`), c = rowOf(h, `broken:domain:${small.ws}`), d = rowOf(h, `broken:domain:${quietOne.ws}`), o = rowOf(h, `broken:domain:${ours.ws}`);
  ok('Home still says the domain is about to end', a?.what === 'harborbakery.example expires in 12 days', a?.what);
  ok('…who it is with, in plain words', a?.when === 'It’s with GoDaddy', a?.when);
  ok('…with a way straight to that company', a?.out?.href === 'https://sso.godaddy.com/' && a.out.words === 'Sign in to GoDaddy', JSON.stringify(a?.out));
  ok('…and Fix opens that domain on Domains, never the card for connecting one here', a?.href === `/domains.html?domain=${usual.ws}`, a?.href);
  ok('the older Watch plan is told the same way', b?.what === 'hillflorist.example expires today' && b.when === 'It’s with Namecheap' && b.out?.words === 'Sign in to Namecheap' && b.href === `/domains.html?domain=${watch.ws}`, JSON.stringify(b));
  ok('a company we have no sign-in page for is named, with no link made up', c?.what === 'milllane.example expired 2 days ago' && c.when === 'It’s with Corner Domains Ltd' && !c.out, JSON.stringify(c));
  ok('nobody known: it says where to look', d?.when === 'Renew it where it was bought' && !d.out && d.href === `/domains.html?domain=${quietOne.ws}`, JSON.stringify(d));
  ok('a website hosted here keeps its own card', o?.when === 'Registrar: GoDaddy.com, LLC' && o.href === `/presence.html?client=${ours.ws}#domain` && !o.out, JSON.stringify(o));
}
{
  world(NOW);
  const w = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', ok: true }), g = client({ name: 'Hill Florist', domain: 'hillflorist.example', ok: true }), ours = client({ name: 'Marlow Kitchen', hosted: true, domain: 'marlow.example' });
  // left on the row from a time as a hosted site: a padlock of ours that never came on, or ended
  Object.assign(w.site(), { cert_pending_since: '2026-12-01T00:00:00+00:00' });
  Object.assign(g.site(), { domain_statuses: ['redemption period'], domain_registrar: 'GoDaddy.com, LLC' });
  Object.assign(ours.site(), { cert_expires_at: '2026-12-25T20:00:00+00:00' });
  const h = await home(), all = JSON.stringify(h.rows);
  ok('a padlock we never switch on isn’t said to be stuck', !rowOf(h, `broken:padlock:${w.ws}`), all);
  ok('a lapsed name at the registry opens that domain too', rowOf(h, `broken:registry:${g.ws}`)?.href === `/domains.html?domain=${g.ws}`, all);
  ok('a padlock of ours that is ending still says so', rowOf(h, `broken:padlock:${ours.ws}`)?.what === 'the padlock for marlow.example ends in 3 days', all);
}

// ── The Domain & email sheet ──
{
  world(NOW);
  const usual = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', ok: true });
  const typed = client({ name: 'Hill Florist', record: 'hillflorist.example', ok: true });
  const watch = client({ name: 'Orchard Dental', domain: 'orchard.example', plan: 'monitor', ok: true });
  const nobody = client({ name: 'Pat Logo' });
  watch.site().netlify_site_id = 'nf-old';
  facts(usual, { domain_registrar: 'GoDaddy.com, LLC', domain_expires_at: '2027-01-03T20:00:00+00:00' });
  facts(watch, { domain_registrar: 'NAMECHEAP INC', domain_expires_at: '2027-09-01T20:00:00+00:00' });
  out.dns.set('A www.hillflorist.example', []);
  const u = await sheet(usual), t = await sheet(typed), w = await sheet(watch), n = await sheet(nobody);
  const lines = (f) => (f?.elsewhere?.lines || []).join(' ');
  ok('the sheet says where the website is, and that nothing here changes it', lines(u).startsWith('The website is at harborbakery.example, on its own host. Nothing here changes where it points.'), lines(u));
  ok('…who the domain is with, and the day it runs out', lines(u).includes('The domain is with GoDaddy and runs out on January 3, 2027, in 12 days.'), lines(u));
  ok('…where it is renewed, with the way in', lines(u).includes('Renew it there, under Renewals & Billing.') && u.elsewhere.sign_in?.href === 'https://sso.godaddy.com/' && u.elsewhere.sign_in.words === 'Sign in to GoDaddy', JSON.stringify(u?.elsewhere));
  ok('the older Watch plan too, far from the day', lines(w).includes('The domain is with Namecheap and runs out on September 1, 2027.') && w.elsewhere.host === 'orchard.example', lines(w));
  ok('an address typed on the customer’s page is their address', t?.elsewhere?.host === 'hillflorist.example' && lines(t).startsWith('The website is at hillflorist.example'), JSON.stringify(t?.elsewhere));
  ok('…and one nobody has looked up yet says so', lines(t).includes('Who the domain is with, and when it runs out, is looked up once a day. It shows here after the first look.'), lines(t));
  ok('no website at all: nothing is made up', n?.elsewhere?.host === '' && lines(n) === 'There’s no website address on record, so there’s no domain to look after here.' && !n.elsewhere.sign_in, JSON.stringify(n?.elsewhere));
  for (const [name, f] of [['the usual plan', u], ['typed on the customer’s page', t], ['the older Watch plan', w], ['no website', n]]) ok(`nothing on the sheet speaks of connecting a domain here: ${name}`, !!f && !POINTS_HERE.test(JSON.stringify(f)) && !/hosted here|point here|once a domain is connected/i.test(JSON.stringify(f)), JSON.stringify(f));
  ok('their records are still read, in plain words', (u?.dns?.sentence || '').startsWith(`${u.dns.records.length === 1 ? '1 record answers' : u.dns.records.length + ' records answer'} for harborbakery.example right now`) && u.dns.records.length > 0, u?.dns?.sentence);
  ok('…and a single one is one record, not “1 records”', t?.dns?.records.length === 1 && t.dns.sentence.startsWith('1 record answers for hillflorist.example right now, '), t?.dns?.sentence);
  ok('no website: no claim that one is watched', n?.hosting?.sentence === 'There’s no website on record to look after.' && /no website address/.test(n?.dns?.sentence || ''), JSON.stringify([n?.hosting, n?.dns]));
  // a registry that didn't answer, and an address that couldn't be read
  facts(usual, { domain_registrar: '', domain_expires_at: null, domain_lookup_status: 'failed' });
  ok('a registry that didn’t answer is said, not guessed', lines(await sheet(usual)).includes('We couldn’t read who the domain is with, or when it runs out. The company it was bought from can say.'));
  out.refuse = [{ method: 'GET', has: 'presence_monitor_connections' }];
  const lost = await sheet(typed);
  ok('an address that couldn’t be read is never “none”', lost?.elsewhere?.host === null && lines(lost) === 'We couldn’t read the website’s address just now. Open this again in a moment.', JSON.stringify(lost?.elsewhere));
}

// ── No door gives such a website records to add ──
{
  world(NOW);
  const usual = client({ name: 'Harbor Bakery', domain: 'harborbakery.example', ok: true });
  const watch = client({ name: 'Orchard Dental', domain: 'orchard.example', plan: 'monitor', ok: true });
  const ours = client({ name: 'Marlow Kitchen', hosted: true, domain: 'marlow.example' });
  watch.site().netlify_site_id = 'nf-old';
  for (const [name, c] of [['the usual plan', usual], ['the older Watch plan', watch]]) {
    const g = await domain(c, 'GET');
    ok(`the domain’s own check gives none: ${name}`, g.status === 200 && g.body.data.hosted_elsewhere === true && !g.body.data.custom_domain && !g.body.data.records && !POINTS_HERE.test(JSON.stringify(g.body)), JSON.stringify(g.body));
    const p = await prepare(c, { goal: 'connect_domain' });
    ok(`the ready-made steps for it are refused, in words: ${name}`, p.status === 409 && p.body.error === 'hosted_elsewhere' && /on its own host/.test(p.body.message), JSON.stringify(p.body));
    const seen = await prepare(c, { goal: 'connect_domain', preview: true });
    ok(`…and in the studio’s look before sending: ${name}`, seen.status === 409 && !POINTS_HERE.test(JSON.stringify(seen.body)), JSON.stringify(seen.body));
    for (const [method, body] of [['POST', { domain: 'other.example' }], ['DELETE', { confirm: c.site().custom_domain }]]) {
      const r = await domain(c, method, body);
      ok(`${method === 'POST' ? 'connecting' : 'taking off'} a domain is refused, and nothing changes: ${name}`, r.status === 409 && r.body.error === 'hosted_elsewhere' && c.site().custom_domain !== null && c.site().custom_domain !== 'other.example', JSON.stringify(r.body));
    }
    const f = await front(() => handleDomainForward(req('POST', '/foundations/domain/forward', { domain: 'old.example' }), 'POST', c.site(), owner, {}));
    ok(`so is a second domain that sends visitors here: ${name}`, f.status === 409 && f.body.error === 'hosted_elsewhere', JSON.stringify(f.body));
    const mine = await front(() => handleClientDomain(c.site(), {}));
    ok(`the client’s portal shows them no records: ${name}`, mine.status === 200 && mine.body.data.domain === null, JSON.stringify(mine.body));
  }
  // the guides that do help keep working, about their own name
  const care = await prepare(watch, { goal: 'registrar_care' });
  ok('“Make sure it renews by itself” still gives its steps', care.status === 200 && /orchard\.example/.test(care.body.data.title), JSON.stringify(care.body));
  // steps to connect it that were made before this wait on nobody’s sheet
  const old = crypto.randomUUID();
  db.tables.presence_infra_plans.push({ id: old, site_id: watch.ws, kind: 'connect_domain', title: 'Point orchard.example at your website', summary: 'x', steps: [{ what: 'Add these records', automated: false, done: false }], risk: 'low', reversible: true, rollback_note: '', requires_approval: true, status: 'approved', extra: {}, decided_at: null, applied_at: null, created_at: '2026-06-01T00:00:00+00:00' });
  const plans = await front(() => F.handleFoundationsPlans((p, i) => svc(p, i), watch.site(), {}));
  ok('…and steps made before, to connect it here, aren’t put to them', plans.status === 200 && plans.body.data.length === 1 && plans.body.data[0].kind === 'registrar_care', JSON.stringify(plans.body));
  ok('…nor said on Home to be waiting for the studio', !((await home())?.rows || []).some((r) => r.kind === 'plan'), JSON.stringify((await home())?.rows));
  const run = await front(() => F.applyPlan(watch.site(), old, owner, {}));
  ok('…and can’t be carried out', run.status === 409 && run.body.error === 'hosted_elsewhere' && db.tables.presence_infra_plans.find((p) => p.id === old).status === 'approved', JSON.stringify(run.body));
  // an address that couldn't be read is never "no domain"
  out.refuse = [{ method: 'GET', has: 'presence_monitor_connections' }];
  const typed = client({ name: 'Hill Florist', record: 'hillflorist.example', ok: true });
  const lost = await prepare(typed, { goal: 'registrar_care' });
  ok('steps for an address that couldn’t be read say so', lost.status === 502 && lost.body.error === 'read_failed', JSON.stringify(lost.body));
  out.refuse = [];
  const here = await prepare(ours, { goal: 'connect_domain' });
  ok('a website hosted here still gets its records', here.status === 200 && here.body.data.kind === 'connect_domain', JSON.stringify(here.body));
}

done();
