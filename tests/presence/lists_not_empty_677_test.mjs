// ── A list that couldn't be read is never an empty list ──
//   deno run --allow-read --allow-env --allow-net tests/presence/lists_not_empty_677_test.mjs
// Builder item 677, findings F389 and F392 (review of Dec 13 2026): the saved sections, the enquiries, the search
// check and the forwards answered 200 with nothing in them when their read failed, so the pages said there were none,
// or that a set-up already done wasn't. Drives the real routes on the pretend database.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const db = installFakePostgrest();
const { handleContentLibraryList } = await import('../../supabase/functions/presence/routes/content_library.ts');
const { handleFormInbox } = await import('../../supabase/functions/presence/routes/commercial.ts');
const { handleSearchHealth, handleRedirectsList } = await import('../../supabase/functions/presence/routes/search.ts');
const SITE = '7b000000-0000-4000-8000-000000000001', site = { id: SITE, client_id: '7b000000-0000-4000-8000-0000000000c1', status: 'live', edition: 'presence' };
const id = (n) => `7b000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const seed = () => db.reset({
  presence_content_library: [{ id: id(1), site_id: SITE, name: 'Opening offer', kind: 'block', payload: { type: 'cta', text: 'Ready?', button: 'Book', url: 'https://x.example' }, created_at: '2026-12-01T10:00:00Z' }],
  presence_settings: [{ site_id: SITE, blocks: [{ type: 'linked', ref: id(1) }], pages: [] }],
  presence_form_submissions: [{ id: id(2), site_id: SITE, spam: false, form_kind: 'contact', name: 'Jo', email: 'jo@customer.example', phone: '', message: 'Hello', source_page: '/', status: 'new', fields: {}, created_at: '2026-12-20T10:00:00Z' }],
  presence_deals: [], presence_contacts: [],
  presence_identity: [{ site_id: SITE, seo_title: 'Marlow’s', seo_description: 'Fresh, local', booking_url: '', ordering_url: '', social: {} }],
  presence_redirects: [{ id: id(3), site_id: SITE, from_path: '/old/', to_path: '/new/' }],
});
const said = async (r) => ({ status: r.status, ...(await r.json()) });
const refused = (r) => r.status === 502 && r.error === 'read_failed' && !r.data && /Try again/.test(r.message || '');

// ── the sections saved for reuse, and the pages each is linked on ──
seed();
const lib = await said(await handleContentLibraryList(site, {}));
ok('the saved sections: the one there is, and where it is linked', lib.status === 200 && lib.data.length === 1 && lib.data[0].used_on.length === 1, JSON.stringify(lib).slice(0, 200));
seed(); db.fail.add('presence_content_library');
const noLib = await said(await handleContentLibraryList(site, {}));
ok('saved sections that couldn’t be read say so, never "none"', refused(noLib), JSON.stringify(noLib).slice(0, 200));
seed(); db.fail.add('presence_settings');
const noUse = await said(await handleContentLibraryList(site, {}));
ok('…nor "linked nowhere", which is what is asked before one is deleted', refused(noUse), JSON.stringify(noUse).slice(0, 200));

// ── the enquiries ──
seed();
const enq = await said(await handleFormInbox(site, {}));
ok('the enquiries: the one there is, and it is new', enq.status === 200 && enq.data.submissions.length === 1 && enq.data.unread === 1, JSON.stringify(enq).slice(0, 200));
seed(); db.fail.add('presence_form_submissions');
const noEnq = await said(await handleFormInbox(site, {}));
ok('enquiries that couldn’t be read say so, never an empty queue', refused(noEnq), JSON.stringify(noEnq).slice(0, 200));

// ── the search check, and the forwards from old addresses ──
seed(); db.tables.presence_settings[0].google_site_verification = 'google-tag';
const health = await said(await handleSearchHealth(site, {}));
ok('the search check: what is set is said to be set', health.status === 200 && health.data.verification.google === true && health.data.seo_fields.title === true, JSON.stringify(health).slice(0, 200));
for (const [table, what] of [['presence_identity', 'the headline and description'], ['presence_settings', 'the Google and Bing tags'], ['presence_redirects', 'the forwards whose links it checks']]) {
  seed(); db.fail.add(table);
  const r = await said(await handleSearchHealth(site, {}));
  ok(`the search check when ${what} couldn’t be read says so, never "not set"`, refused(r), JSON.stringify(r).slice(0, 200));
}
seed();
const fwd = await said(await handleRedirectsList(site, {}));
ok('the forwards: the one there is', fwd.status === 200 && fwd.data.length === 1, JSON.stringify(fwd).slice(0, 200));
seed(); db.fail.add('presence_redirects');
const noFwd = await said(await handleRedirectsList(site, {}));
ok('forwards that couldn’t be read say so, never the database’s own words with a 200', refused(noFwd), JSON.stringify(noFwd).slice(0, 200));

const failed = results.filter((x) => !x).length;
console.log(`\n════ LISTS THAT COULDN'T BE READ (builder 677, F389 and F392): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
