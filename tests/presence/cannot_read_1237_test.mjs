// ── Builder item 1237: a template that can't be read just now isn't "not one of yours" ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/cannot_read_1237_test.mjs
// A read the database refused was taken as an empty one. So Update, Send changes and a template tried
// again on a new site said "Not one of your templates", + New site said that the starter kit wasn't one
// of theirs, and the Templates page listed none. A saved page whose rename or removal was refused was
// "Not one of your saved pages". Each says now that it couldn't be read, and that nothing was changed
// only where that is known. And a template or saved page whose photos can't be looked up isn't removed:
// its copies would stay behind with nobody told.
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ service: 'service-key', parts: true });
const pg = globalThis.fetch;
let down = null, writes = [], removed = 0;   // down(table, method, u): this one is refused
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase(), table = u.pathname.split('/').pop();
  if (u.pathname.startsWith('/storage/')) { if (method === 'DELETE') removed++; return new Response('{}', { status: 200 }); }
  if (method !== 'GET' && method !== 'HEAD' && table !== 'ops_errors') writes.push(`${method} ${table}`);
  if (down && down(table, method, u)) return new Response('{"message":"busy"}', { status: 503 });
  return pg(url, init);
};
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };

const AG = 'aaaaaaaa-0000-4000-8000-000000000001', ME = '11111111-1111-4111-8111-111111111111';
const S = 'b1000000-0000-4000-8000-000000000001', KIT = 'b3000000-0000-4000-8000-000000000003', PAGE = 'b4000000-0000-4000-8000-000000000004';
const member = { agency_id: AG, member_id: ME, email: 'pat@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const COPY = [{ id: S, storage_path: `presence-media/templates/${AG}/bread.jpg` }];
const world = () => {
  writes = []; removed = 0;
  db.reset({
    presence_agency_clients: [{ agency_id: AG, site_id: S, status: 'active' }],
    presence_sites: [{ id: S, client_id: 'c1', template_slug: 'atelier', template_version: '1.0.0', edition: 'presence', status: 'live' }],
    presence_settings: [{ site_id: S, industry_key: 'generic', category_order: [], blocks: [], pages: [], nav: [] }],
    presence_identity: [{ site_id: S, business_name: 'Maple Bakery' }],
    presence_offerings: [], presence_faqs: [], presence_brand_profile: [], presence_dev_customizations: [], presence_sales_templates: [], ops_errors: [],
    presence_starter_kits: [{ id: KIT, agency_id: AG, name: 'Bakery', created_from_site: S, created_at: '2026-12-01T00:00:00Z', payload: { version: 1, offerings: [], faqs: [], layout: { v: 1, media: COPY, settings: {}, library: [] }, layout_summary: { pages: 1, sections: 2, photos: 1 } } }],
    presence_saved_pages: [{ id: PAGE, agency_id: AG, name: 'Our story', purpose: 'introduce', created_at: '2026-12-01T00:00:00Z', payload: { v: 1, title: 'Our story', from_name: 'Maple Bakery', blocks: [{ type: 'richtext', body: 'Hi' }], library: [], media: COPY } }],
  });
  writes = [];
};
const ask = async (method, route, body) => {
  const [e, w] = [console.error, console.warn]; console.error = console.warn = () => {};
  try {
    const r = await handleAgency(new Request('http://stub.local/x', { method, ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}), headers: { 'Content-Type': 'application/json' } }) }), route, method, member, { kind: 'client', userId: 'u1', email: member.email }, {});
    return { status: r.status, ...(await r.json()) };
  } finally { console.error = e; console.warn = w; }
};
const read = (t, more = () => true) => (table, method, u) => table === t && method === 'GET' && more(u);
const said = (r) => JSON.stringify([r.status, r.error, r.message, r.nothing, writes]);

// ═══ a template that can't be read ═══
const SEND = { changes: [{ site_id: S, key: 'todo:opening', seen: '' }] };
for (const [what, method, route, body, words, nothing] of [
  ['Update from its site', 'POST', `/agency/kits/${KIT}/refresh`, {}, 'We couldn’t read that template just now, so nothing was changed. Try again in a moment.', true],
  ['Send changes, looking', 'GET', `/agency/kits/${KIT}/changes`, null, 'We couldn’t read that template just now. Press Look again in a minute.', undefined],
  ['Send changes, sending', 'POST', `/agency/kits/${KIT}/send`, SEND, 'We couldn’t read that template just now, so nothing was sent. Try again in a moment.', true],
  ['a template put on a site', 'POST', `/agency/kits/${KIT}/apply`, { site_id: S }, 'We couldn’t read that template just now. Try again in a moment.', true],
  ['+ New site with one', 'POST', '/agency/sites', { business_name: 'Willow Bakery', kit_id: KIT }, 'We couldn’t read that template or starter kit just now, so no site was made. Try again in a moment.', true],
  ['the photos of one that is removed', 'DELETE', `/agency/kits/${KIT}`, {}, 'We couldn’t read that template just now, so it wasn’t removed. Try again in a moment.', true],
]) {
  world(); down = read('presence_starter_kits');
  const r = await ask(method, route, body); down = null;
  ok(`${what}: it couldn't be read, and nothing was written`, r.status === 502 && r.error === 'read_failed' && r.message === words && r.nothing === nothing && !writes.length && removed === 0 && db.tables.presence_starter_kits.length === 1, said(r));
  if (method !== 'DELETE' && !/New site/.test(what)) {
    world(); db.tables.presence_starter_kits[0].agency_id = ME;
    const no = await ask(method, route, body);
    ok('…and another studio’s is still not one of theirs', no.status === 404 && no.error === 'not_found', said(no));
  }
}
{
  // a press before this one may have left some of it there, so this one can't say that nothing was copied
  world(); await ask('POST', `/agency/kits/${KIT}/apply`, { site_id: S }); down = read('presence_starter_kits');
  const r = await ask('POST', `/agency/kits/${KIT}/apply`, { site_id: S, again: true }); down = null;
  ok('a template tried again on a site: it couldn’t be read, and it doesn’t say that nothing is there', r.status === 502 && r.error === 'read_failed' && r.nothing === undefined, said(r));
}
{
  world(); down = read('presence_starter_kits');
  const r = await ask('GET', '/agency/kits'); down = null;
  ok('the list of templates: it couldn’t be read, never an empty list', r.status === 502 && r.error === 'read_failed' && !('data' in r), said(r));
  world();
  const good = await ask('GET', '/agency/kits');
  ok('…and one that can is listed', good.status === 200 && good.data.length === 1, said(good));
}
{
  world(); down = read('presence_sales_templates', (u) => u.searchParams.get('site_id')?.startsWith('in.'));
  const r = await ask('GET', '/agency/kits'); down = null;
  ok('the list, and the sites made from each can’t be read: it isn’t none', r.status === 200 && r.data[0].sites === null, said(r) + JSON.stringify(r.data?.[0]?.sites));
  world(); down = read('presence_agency_clients');
  const c = await ask('GET', '/agency/kits'), look = await ask('GET', `/agency/kits/${KIT}/changes`); down = null;
  ok('…nor when it is the studio’s own list of clients that can’t be read, and Send changes says so', c.status === 200 && c.data[0].sites === null && look.status === 502 && look.error === 'read_failed', said(c) + said(look));
  world();
  ok('…and with the read working and no site made from it, it is none', (await ask('GET', '/agency/kits')).data[0].sites === 0);
}
// the sites made from it are looked up next: with that lost, none of them is "not made from it"
for (const [what, method, route, body, nothing] of [['looking', 'GET', `/agency/kits/${KIT}/changes`, null, undefined], ['sending', 'POST', `/agency/kits/${KIT}/send`, SEND, true]]) {
  world(); down = read('presence_sales_templates', (u) => u.searchParams.get('site_id')?.startsWith('in.'));
  const r = await ask(method, route, body); down = null;
  ok(`Send changes, ${what}, and the sites made from it can’t be read: it says so`, r.status === 502 && r.error === 'read_failed' && r.nothing === nothing && !writes.length, said(r));
}

// ═══ a saved page that couldn't be changed or removed ═══
{
  world(); down = (t, m) => t === 'presence_saved_pages' && m === 'PATCH';
  let r = await ask('PATCH', `/agency/pages/${PAGE}`, { name: 'About us' }); down = null;
  ok('a saved page whose new name was refused: it can’t tell, and it is still theirs', r.status === 502 && r.error === 'cannot_tell' && r.message === 'We can’t tell whether that saved. Try it again.', said(r));
  world(); down = read('presence_saved_pages');
  r = await ask('DELETE', `/agency/pages/${PAGE}`); down = null;
  ok('one whose photos can’t be looked up isn’t removed', r.status === 502 && r.error === 'read_failed' && r.message === 'We couldn’t read that page just now, so it wasn’t removed. Try again in a moment.' && !writes.length && db.tables.presence_saved_pages.length === 1, said(r));
  world(); down = (t, m) => t === 'presence_saved_pages' && m === 'DELETE';
  r = await ask('DELETE', `/agency/pages/${PAGE}`); down = null;
  ok('one whose removal was refused: it can’t tell, its photos stay, and Health says where they are', r.status === 502 && r.error === 'cannot_tell' && r.message === 'We can’t tell whether that was removed. Reload this page, then look under Add a page.' && removed === 0 && db.tables.ops_errors.length === 1 && db.tables.ops_errors[0].detail.includes(`Of 1 files in templates/${AG}/`), said(r) + JSON.stringify(db.tables.ops_errors));
  world(); db.tables.presence_saved_pages[0].agency_id = ME;
  const no = [await ask('PATCH', `/agency/pages/${PAGE}`, { name: 'About us' }), await ask('DELETE', `/agency/pages/${PAGE}`)];
  ok('…and another studio’s is still not one of theirs', no.every((x) => x.status === 404), JSON.stringify(no));
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
Deno.exit(failed ? 1 : 0);
