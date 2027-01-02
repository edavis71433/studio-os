// ── A project template carried one client's words to the next (sales item 611) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/project_template_names_611_test.mjs
// "Save as a template" kept every phase and step word for word and asked nothing, and a project started from it was open to the
// next client from the first minute. Now its steps are looked at first, by the rule proposals and agreements use (item 544),
// and a project from a saved template starts hidden until Show to client. Made-up names; the database is a stand-in.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
Deno.env.set('SUPABASE_URL', 'https://db.test'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'svc');
pinClock('2026-11-30T18:00:00Z');
const id = (n) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
const SITE = id('a'), OWNER = id('b'), NORA = id('c'), NORA_SITE = id('d'), OMAR = id('e'), PROJ = id('f'), DEAL = id('1'), C1 = id('2'), C2 = id('3'), DEAL2 = id('4');
const db = installFakePostgrest({ 'https://db.test': { tables: {}, rpcs: { rate_hit_both: () => ({ allowed: true }) } } });
const P = await import('../../supabase/functions/presence/routes/projects.ts');
const CB = await import('../../supabase/functions/presence/lib/client_book.ts');
let passed = 0, failed = 0;
const ok = (name, cond, more) => { if (cond) { passed++; console.log('PASS  ' + name); } else { failed++; console.log('FAIL  ' + name + (more === undefined ? '' : ' :: ' + JSON.stringify(more))); } };
const site = { id: SITE, client_id: OWNER }, me = { kind: 'client', userId: id('9'), email: 'owner@studio.example', role: 'client', tenantId: OWNER, jwt: 'jwt', requestId: 't' };
const LONG = 'https://fn.test/projects';
const world = (steps, more = {}) => {
  const t = {
    presence_sites: [{ id: SITE, client_id: OWNER, custom_domain: 'studio.example' }, { id: NORA_SITE, client_id: NORA, custom_domain: 'www.pinebakery.example' }],
    clients: [{ id: OWNER, name: 'The studio' }, { id: NORA, name: 'Nora Pine' }, { id: OMAR, name: 'Omar Reed' }],
    presence_identity: [{ site_id: SITE, business_name: 'Brightline Studio' }, { site_id: NORA_SITE, business_name: 'Pine Bakery' }],
    presence_contacts: [{ id: C1, site_id: SITE, name: 'Nora Pine', company: 'Pine Bakery', email: 'nora@norapine.example', phone: '(555) 201-7788', phone2: '', address: null, client_id: NORA, merged_into: null, deleted_at: null },
      { id: C2, site_id: SITE, name: 'Omar Reed', company: '', email: 'owner@gmail.com', phone: '', phone2: '', address: null, client_id: OMAR, merged_into: null, deleted_at: null }],
    presence_deals: [{ id: DEAL, site_id: SITE, contact_id: C1, converted_client_id: NORA, converted_site_id: NORA_SITE, deleted_at: null, title: 'Site' }, { id: DEAL2, site_id: SITE, contact_id: C2, converted_client_id: OMAR, converted_site_id: null, deleted_at: null, title: 'Site' }],
    presence_service_links: [{ id: id('5'), agency_site_id: SITE, customer_client_id: NORA, customer_site_id: NORA_SITE, status: 'active' }, { id: id('6'), agency_site_id: SITE, customer_client_id: OMAR, customer_site_id: null, status: 'active' }],
    presence_projects: [{ id: PROJ, site_id: SITE, client_id: NORA, deal_id: DEAL, name: 'Pine Bakery site', status: 'active', client_visible: true, start_date: null, target_date: null, deleted_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
    presence_milestones: [{ id: id('7'), project_id: PROJ, site_id: SITE, title: 'Design', sort_order: 0, deleted_at: null, created_at: '2026-11-01T00:00:00Z' }],
    presence_tasks: steps.map((title, i) => ({ id: crypto.randomUUID(), project_id: PROJ, site_id: SITE, title, milestone_id: id('7'), client_action_required: i === 0, due_date: null, sort_order: i, source: null, deleted_at: null, created_at: '2026-11-01T00:00:00Z' })),
    presence_sales_templates: [], presence_project_events: [], presence_customer_agency: [], presence_plan_notices: [], presence_deal_events: [], ...more,
  };
  for (const k of Object.keys(db.tables)) delete db.tables[k];
  Object.assign(db.tables, t);
};
const res = async (r) => ({ status: r.status, body: await r.json() });
const save = async (more = {}) => res(await P.handleProjectTemplates(new Request('https://fn.test/projects/templates', { method: 'POST', body: JSON.stringify({ name: 'Website build, our way', from_project_id: PROJ, ...more }) }), 'jwt', site, me, null, {}));
const start = async (b) => res(await P.handleProjects(new Request(LONG, { method: 'POST', body: JSON.stringify({ name: 'Omar’s site', ...b }) }), 'jwt', site, me, {}));
const kept = () => JSON.parse(String((db.tables.presence_sales_templates || [])[0]?.body || '[]'));
for (const [what, step, by] of [['their name', 'Send Nora Pine the draft', null], ['their business', 'Order signs for Pine Bakery', null], ['their email', 'Write to nora@norapine.example when it’s ready', null], ['their phone', 'Call (555) 201-7788 on Friday', 'phone number'],
  ['their website', 'Point pinebakery.example at the new site', 'web address'], ['the address their email is at', 'Move the mail of norapine.example', 'web address'], ['another client’s name', 'Use the gallery from Omar Reed’s site', null]]) {
  world(['Send us your logo', step]);
  const r = await save();
  ok(`A a step with ${what}: nothing is saved, and it says which words`, r.status === 409 && r.body.ask?.yes === 'Save it anyway' && r.body.ask.text.includes(step.split(' ').slice(1, 3).join(' ').slice(0, 6)) && (!by || r.body.ask.text.includes(`(the ${by} of `)) && /Nothing was saved\. Change those words/.test(r.body.message) && !kept().length, r);
}
{
  world(['Send us your logo', 'Send Nora Pine the draft']);
  const r = await save({ names_ok: true });
  ok('A …and a yes saves it as it is', r.status === 201 && kept()[0]?.milestones[0].tasks.length === 2, r);
  world(['Send us your logo', 'Draft the gmail.com forwarding', 'Ask Brightline Studio for the fonts']);
  const plain = await save();
  ok('A steps that name nobody are saved with no question', plain.status === 201, plain);
  world(['Send us your logo']);
  const was = globalThis.fetch, q = console.error; console.error = () => {};
  globalThis.fetch = (u, o) => (String(u?.url || u).includes('/presence_contacts?') ? Promise.resolve(new Response('{"message":"no"}', { status: 500, headers: { 'content-type': 'application/json' } })) : was(u, o));
  const un = await save().catch((e) => String(e)); globalThis.fetch = was; console.error = q;
  ok('A the names can’t be read: nothing is saved unasked', un.status === 503 && !kept().length, un);
}
{
  world(['Send us your logo', 'Draft the pages']); await save(); const tid = kept()[0].id, tpl = db.tables.presence_sales_templates;
  world(['x'], { presence_sales_templates: tpl });
  const r = await start({ customer_client_id: OMAR, template: tid });
  const made = () => db.tables.presence_projects.find((p) => p.id !== PROJ);
  ok('B from a saved template, for a client: it starts hidden from them, with its steps on it, and says so', r.status === 201 && made().client_visible === false && r.body.hidden === true && r.body.data.client_visible === false && db.tables.presence_tasks.filter((t) => t.project_id === made().id).length === 2, [r, made()]);
  ok('B …nor is its first line in the history theirs to read', db.tables.presence_project_events.every((e) => e.client_visible === false), db.tables.presence_project_events);
  for (const [what, b, want] of [['the built-in one', { customer_client_id: OMAR, template: 'website' }, true], ['an empty one', { customer_client_id: OMAR }, true], ['a saved one with no client on it', { template: tid }, true]]) {
    world(['x'], { presence_sales_templates: tpl }); const s = await start(b);
    ok(`B ${what}: as before`, s.status === 201 && made().client_visible === want && s.body.hidden === undefined, [s, made()]);
  }
}
{
  world(['x']);
  const book = await CB.clientBook(SITE, { contact_id: C1, converted_client_id: NORA }, me.email), other = await CB.clientBook(SITE, { contact_id: C2, converted_client_id: OMAR }, me.email);
  ok('C one rule: a paper for Nora may name her own website, and one for Omar that names it asks', !CB.othersNamed(book, ['We build pinebakery.example']).length && CB.othersNamed(other, ['We build pinebakery.example'])[0]?.by === 'web address', CB.othersNamed(other, ['We build pinebakery.example']));
}
console.log(`\n${passed} passed, ${failed} failed`); if (failed) Deno.exit(1);
