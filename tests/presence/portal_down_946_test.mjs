// ── Builder item 946: what a client's portal says while their website isn't answering ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_down_946_test.mjs
// While a website was down, its client still read "Your website is live" with a green tag, hosted here or not. And a
// customer who has a portal and no website, say for a logo, read "Your website is on its way". The answer the portal
// draws from (GET /client/website-stats) now says when the site doesn't answer, whether the studio has been told of it
// (only when its email went out), when it was taken offline, and when there is no website at all. The 15-minute rounds
// and the route are the real ones, on the strict pretend database; a "website" is one that answers or doesn't.
// What the page does with it: tests/e2e/hosted-elsewhere-946.spec.ts. Fake names only.
import { db, out, world, clock, client, front, req, words, owner, stored, tally } from './elsewhere_world.mjs';

const S = '../../supabase/functions/presence/';
const { handleClientWebsiteStats } = await import(S + 'routes/client_delivery.ts');
const H = await import(S + 'monitor/heartbeat.ts');
const { ok, done } = tally();
const J = (x) => JSON.stringify(x);
const T = () => db.tables;
/** What their portal is told about their website. */
const portal = async (c) => { const r = await front(() => handleClientWebsiteStats(req('GET', '/client/website-stats'), c.site(), owner, {})); return { status: r.status, ...(r.body?.data || {}), message: r.body?.message }; };
const live = (p) => p.status === 200 && p.published === true && !p.down && !p.offline;
/** One 15-minute round over every website, at a time of the day of the outage. */
const round = async (time) => { clock(`2026-12-22T${time}:00Z`); await H.runUptimeHeartbeat(); };
const studioMails = () => out.mails.filter((m) => m.to === 'owner@studio.test');

for (const [kind, make, address] of [
  ['hosted elsewhere', () => client({ name: 'Harbor Bakery', domain: 'harborbakery.example' }), 'harborbakery.example'],
  ['hosted here', () => client({ name: 'Marlow Studio', hosted: true, domain: 'marlow.example' }), 'marlow.example'],
]) {
  // ═══ 1. It stops answering: said plainly, and that the studio knows once it has been told ═══
  world('2026-12-22T18:00:00Z');
  const c = make();
  await round('18:00');
  ok(`${kind}: while it answers, it is live as before`, live(await portal(c)), J(await portal(c)));
  out.down.add(address);
  await round('18:15');
  ok(`${kind}: one missed check says nothing yet, as everywhere`, live(await portal(c)) && !studioMails().length, J(await portal(c)));
  await round('18:30');
  const p = await portal(c);
  ok(`${kind}: two missed checks: it isn’t answering, and the studio has been told`, p.published === true && p.down === true && p.told === true && studioMails().length === 1 && /isn’t answering/.test(studioMails()[0].subject), J([p, out.mails.map((m) => m.subject)]));
  ok(`${kind}: …at the same address as before`, p.site?.url === `https://${address}`, J(p.site));
  ok(`${kind}: …which is all that is kept about it: whether, and when`, J(Object.keys(stored(c.ws, '__down_told__') || {}).sort()) === J(['at', 'told']), J(stored(c.ws, '__down_told__')));
  await round('18:45');
  ok(`${kind}: …and so it stays, while it is down`, (await portal(c)).down === true && (await portal(c)).told === true && studioMails().length === 1);

  // back: live again, with nothing kept of it
  out.down.delete(address);
  await round('19:00');
  ok(`${kind}: it answers again: live, as before`, live(await portal(c)) && studioMails().length === 2, J([await portal(c), studioMails().map((m) => m.subject)]));

  // ═══ 2. The next time, the studio's email doesn't go out: it is never said to have been told ═══
  out.down.add(address); out.mailDown = true;
  await round('20:00'); await round('20:15');
  const q = await portal(c);
  ok(`${kind}: the studio couldn’t be told, so the client isn’t told it was`, q.down === true && q.told === false, J(q));

  // whether it was told can't be read, or whether it answers can't be: nothing is claimed
  out.mailDown = false; out.down.delete(address); await round('20:30'); out.down.add(address); await round('21:00'); await round('21:15');
  ok(`${kind}: (told again)`, (await portal(c)).told === true, J(await portal(c)));
  out.refuse = [{ method: 'GET', has: `presence_sales_templates?site_id=eq.${c.ws}` }];
  const r = await portal(c);
  ok(`${kind}: whether the studio was told can’t be read: not claimed`, r.down === true && r.told === false, J(r));
  out.refuse = [{ method: 'GET', has: `presence_sites?id=eq.${c.ws}` }];
  const u = await portal(c);
  ok(`${kind}: whether it answers can’t be read: says so, never "live"`, u.status === 502 && /try again/i.test(u.message || ''), J(u));
}

// ═══ 3. Nobody to tell ═══
{
  world('2026-12-22T18:00:00Z');
  const c = client({ name: 'On Their Own', hosted: true, domain: 'theirs.example' });
  T().presence_agency_clients = []; T().presence_service_links = [];           // no studio looks after it
  out.down.add('theirs.example');
  await round('18:15'); await round('18:30');
  const p = await portal(c);
  ok('a website no studio looks after: it isn’t answering, and nobody is said to know', p.down === true && p.told === false && !studioMails().length, J([p, out.mails.map((m) => m.to)]));
}

// ═══ 4. Most websites down at once: one email about all of them, and none about this one ═══
{
  world('2026-12-22T18:00:00Z');
  T().presence_ops_state = [{ id: 1 }];
  for (const s of T().presence_sites) s.uptime_held_at = null;
  const all = ['one', 'two', 'three', 'four'].map((n) => client({ name: `Shop ${n}`, hosted: true, domain: `${n}.example`, row: { uptime_held_at: null } }));
  await round('18:00');
  for (const n of ['one', 'two', 'three', 'four']) out.down.add(`${n}.example`);
  await round('18:15'); await round('18:30');
  const p = await portal(all[0]);
  ok('most down at once: it isn’t answering, and no word on whether the studio was told of this one', all[0].site().uptime_held_at && p.down === true && p.told === false, J([all[0].site().uptime_held_at, p, out.mails.map((m) => m.subject)]));
}

// ═══ 5. Taken offline on purpose ═══
{
  world('2026-12-22T18:00:00Z');
  const c = client({ name: 'Marlow Studio', hosted: true, domain: 'marlow.example', row: { offline_at: '2026-12-20T18:00:00+00:00' } });
  const p = await portal(c);
  ok('taken offline on purpose: not live, and not called an outage', p.published === true && p.offline === true && !p.down, J(p));
  c.site().uptime_fail_streak = 5;
  ok('…also while nothing answers there, as nothing should', (await portal(c)).offline === true && !(await portal(c)).down);
  const w = client({ name: 'Paused Shop', hosted: true, domain: 'paused.example', row: { status: 'paused' } });
  ok('a paused one is offline too', (await portal(w)).offline === true, J(await portal(w)));
}

// ═══ 6. No website planned: nothing about one ═══
{
  world('2026-12-22T18:00:00Z');
  const logo = client({ name: 'Pat’s Logo', portalOnly: true });
  const p = await portal(logo);
  ok('a customer with a portal and no website: there is none to speak of', p.status === 200 && p.no_website === true && p.published === false, J(p));
  const building = client({ name: 'New Shop', hosted: true, row: { status: 'draft', last_published_at: null, netlify_site_id: null } });
  const b = await portal(building);
  ok('one being built here is on its way, as before', b.published === false && !b.no_website && !b.elsewhere, J(b));
  const waiting = client({ name: 'Hill Flowers' });
  const w = await portal(waiting);
  ok('one on its own host whose address isn’t on file says that, as before', w.no_address === true && !w.no_website, J(w));
  const typed = client({ name: 'Harbor Bakery', portalOnly: true, record: 'harborbakery.example' });
  ok('and one whose address is on their record is their website', live(await portal(typed)) && (await portal(typed)).elsewhere === true, J(await portal(typed)));
}
done();
