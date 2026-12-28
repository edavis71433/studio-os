// ── A website's news, and an email of theirs, go to the project they are about (sales item 532) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/right_project_532_test.mjs
//
// A customer whose website is being built asks for a logo too, and that is the newer project. Four places took the newest:
// the step ticked when the website goes live or gets its domain, the "Your website is live" email, the to-do about the old
// host, and an email from the customer. So a website went live and its own project never knew, and the client heard nothing.
// The database and the email service are stand-ins. Every name is made up.
import { client, db, front, out, quiet, STUDIO, tally, world, words } from './elsewhere_world.mjs';
const { ok, done } = tally();
const mod = (p) => import(new URL(`../../supabase/functions/presence/${p}`, import.meta.url).href);
const B = await mod('lib/service_bridge.ts'), D = await mod('lib/domain_notify.ts'), IN = await mod('routes/inbound_email.ts'), { checklistSource } = await mod('lib/project_checklist.ts');
const T = () => db.tables, J = (x) => JSON.stringify(x), uid = () => crypto.randomUUID();
const NOW = '2026-12-20T18:00:00Z', DOMAIN = 'harborbakery.example';
const task = (pid, key, more) => T().presence_tasks.push({ id: uid(), site_id: STUDIO, project_id: pid, title: key, client_visible: true, status: 'todo', priority: 'normal', source: checklistSource(key), completed_at: null, updated_at: NOW, created_at: NOW, deleted_at: null, due_date: null, sort_order: 0, ...more });
/** Harbor Bakery, a website of theirs here, and projects oldest first: { state, steps, gone, hidden }. The first is the one that comes with the customer. */
function start(...projects) {
  world(NOW);
  for (const t of ['presence_tasks', 'presence_project_events', 'presence_push_subscriptions', 'presence_site_members', 'presence_old_sites', 'presence_person_emails', 'presence_milestones', 'presence_deals']) T()[t] = [];
  const c = client({ name: 'Harbor Bakery', hosted: true, domain: DOMAIN }), first = T().presence_service_links.at(-1), had = T().presence_projects.find((p) => p.id === first.project_id);
  T().presence_old_sites.push({ site_id: c.ws, host: 'old.harborbakery.example', facts: {} });
  T().presence_projects = T().presence_projects.filter((p) => p !== had); T().presence_service_links = T().presence_service_links.filter((l) => l !== first);
  const ids = projects.map((p, i) => {
    const pid = uid(), made = `2026-0${i + 1}-10T00:00:00+00:00`;
    T().presence_projects.push({ id: pid, site_id: STUDIO, client_id: c.cid, deal_id: null, name: p.steps ? 'Their website' : 'Logo', status: p.state, description: '', client_visible: !p.hidden, deleted_at: p.gone ? NOW : null, created_at: made, updated_at: made });
    T().presence_service_links.push({ ...first, id: uid(), project_id: pid, status: 'active', created_at: made });
    if (p.steps) for (const k of ['site_live', 'domain_connected']) task(pid, k, p.steps === 'done' ? { status: 'done', completed_at: made } : {});
    return pid;
  });
  return { c, ids };
}
const steps = (key) => T().presence_tasks.filter((t) => t.source === checklistSource(key) && t.status === 'done').map((t) => t.project_id);
const live = async (c) => { const fresh = await quiet(() => B.tickChecklistForCustomerSite(c.ws, 'site_live', 'publish', 'system')); if (fresh) await quiet(() => B.emailCustomerSiteLive(c.ws)); return fresh; };
const opens = () => out.mails.map((m) => /project=([0-9a-f-]{36})/.exec(m.html)?.[1] || 'their portal');
const oldHost = () => T().presence_tasks.filter((t) => t.source === 'move_old_host').map((t) => t.project_id);

// ═══ 1. their website is being built, and a logo was asked for after it ═══
{
  const { c, ids: [web, logo] } = start({ state: 'active', steps: 'open' }, { state: 'active' });
  const fresh = await live(c);
  ok('the website goes live: the step is ticked on the website’s own project', fresh === true && J(steps('site_live')) === J([web]), J([fresh, steps('site_live'), [web, logo]]));
  ok('…the client hears that it is live, once, and the button opens that project', out.mails.length === 1 && out.mails[0].to === c.email && /your website is live/i.test(words(out.mails[0].html)) && J(opens()) === J([web]), J([out.mails.map((m) => [m.to, m.subject]), opens()]));
  const again = await live(c);
  ok('…and published again nothing is sent again', again === false && out.mails.length === 1, J([again, out.mails.length]));
  await quiet(() => B.tickChecklistForCustomerSite(c.ws, 'domain_connected', 'domain-live', 'system')); const todo = await quiet(() => D.oldHostTodo(c.ws, DOMAIN, NOW));
  ok('its domain is connected: that step, and the to-do about the old host, are on it too', J(steps('domain_connected')) === J([web]) && todo === true && J(oldHost()) === J([web]), J([steps('domain_connected'), todo, oldHost()]));
  const twice = await quiet(() => D.oldHostTodo(c.ws, DOMAIN, NOW));
  ok('…once', twice === false && oldHost().length === 1, J([twice, oldHost()]));
}
// ═══ 2. every other shape ═══
{
  const { c, ids: [, two] } = start({ state: 'active', steps: 'done' }, { state: 'active', steps: 'open' });
  ok('a second website project, the first one’s steps done: the newer one', await live(c) === true && steps('site_live').includes(two) && J(opens()) === J([two]), J([steps('site_live'), opens()]));
}
{
  const { c, ids: [web] } = start({ state: 'on_hold', steps: 'open' }, { state: 'active' });
  ok('the website’s project is on hold and the logo under way: still the website’s', await live(c) === true && J(steps('site_live')) === J([web]), J(steps('site_live')));
}
{
  const { c, ids: [web] } = start({ state: 'active', steps: 'open' }, { state: 'archived' });
  ok('a newer one put away never takes it', await live(c) === true && J(steps('site_live')) === J([web]) && J(opens()) === J([web]), J([steps('site_live'), opens()]));
}
{
  // finished long ago with a step nobody ticked: a publish while a logo is made is not that website going live
  const { c } = start({ state: 'complete', steps: 'open' }, { state: 'active' });
  ok('a finished project with a step left open isn’t ticked for work of today, and nobody is emailed', await live(c) === false && !steps('site_live').length && !out.mails.length, J([steps('site_live'), out.mails.length]));
}
{
  const { c, ids: [web] } = start({ state: 'complete', steps: 'open' });
  ok('…while the only project they have is ticked, finished or not, as before', await live(c) === true && J(steps('site_live')) === J([web]) && out.mails.length === 1, J([steps('site_live'), out.mails.length]));
}
{
  const { c, ids: [web] } = start({ state: 'active', steps: 'open', hidden: true }, { state: 'active' });
  ok('the website’s project is hidden from them: the news still goes, and opens their portal', await live(c) === true && J(steps('site_live')) === J([web]) && J(opens()) === J(['their portal']), J([steps('site_live'), opens()]));
}
{
  const { c } = start({ state: 'active', steps: 'open', gone: true }, { state: 'active' });
  const todo = await quiet(() => D.oldHostTodo(c.ws, DOMAIN, NOW));
  ok('the website’s project was deleted: nothing is ticked on it, and the to-do goes on the one that is there', await live(c) === false && !steps('site_live').length && todo === true && J(oldHost()) === J([T().presence_projects[1].id]), J([steps('site_live'), oldHost()]));
}
{
  const { c } = start({ state: 'active', steps: 'open' }, { state: 'active' });
  T().presence_service_links.push({ ...T().presence_service_links[0], id: uid(), agency_site_id: uid(), project_id: uid(), created_at: '2026-01-01T00:00:00+00:00' });
  ok('another studio’s old link to them changes nothing', await live(c) === true && J(steps('site_live')) === J([T().presence_projects[0].id]), J(steps('site_live')));
  const { c: k } = start({ state: 'active', steps: 'open' }, { state: 'active' });
  out.refuse.push({ method: 'GET', has: 'presence_projects' }); const blind = await live(k); out.refuse.length = 0;
  ok('the projects can’t be read: nothing is ticked and nobody is emailed on a guess', blind === false && !steps('site_live').length && !out.mails.length, J([blind, steps('site_live'), out.mails.length]));
}

// ═══ 3. an email from the customer ═══
for (const [how, from] of [['from the address on file', null], ['from another address of theirs the studio let in', 'harbor.home@example.org']]) {
  const { c, ids: [web] } = start({ state: 'active', steps: 'open' }, { state: 'archived' });
  if (from) T().presence_person_emails.push({ id: uid(), site_id: STUDIO, email: from, client_id: c.cid, contact_id: null, created_at: NOW, deleted_at: null });
  const who = await quiet(() => IN.matchSiteIdentity(STUDIO, from || c.email));
  ok(`${how}: it lands on the project under way, not on a newer one put away`, who?.kind === 'client' && who.id === c.cid && who.projectId === web, J(who));
  out.refuse.push({ method: 'GET', has: 'presence_projects' });
  const blind = await quiet(() => IN.matchSiteIdentity(STUDIO, from || c.email).then((x) => ({ x }), (e) => e?.constructor?.name || String(e))); out.refuse.length = 0;
  ok('…and when that can’t be read the email is asked for again, never filed on a guess', blind === 'InfraRead', J(blind));
}
void front;
done();
