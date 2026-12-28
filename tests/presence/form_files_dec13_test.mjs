// ── Round eight: a form send that is refused part-way keeps none of its files ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/form_files_dec13_test.mjs
// The sixth full review (Dec 13 2026):
//   L05 #2   files were stored one at a time, and a later refusal (a file that isn't what it says,
//            or the store saying no), or a message that then failed to save, left the earlier ones
//            in storage: nothing counted them and nothing removed them
//   L05 #14  the site's 1 GB limit read "5,000" rows and got 1,000, so it never closed past 1,000
// Drives the real lib/form_files.ts and routes/commercial.ts on the in-memory PostgREST and a fake store.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SID = '5e000000-0000-4000-8000-000000000001';
const db = installFakePostgrest();
const fake = globalThis.fetch;
let stored = [], removed = [], failAt = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase();
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u === 'https://db.test/storage/v1/object/presence-media' && method === 'DELETE') { removed.push(...JSON.parse(String(init.body)).prefixes); return new Response('[]', { status: 200 }); }
  if (u.startsWith('https://db.test/storage/v1/object/presence-media/')) {
    if (failAt && stored.length + 1 === failAt) return new Response('{}', { status: 500 });
    stored.push(u.split('/object/presence-media/')[1]);
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  // the database gives 1,000 rows at most, whatever a read asks for (its max-rows), as Supabase does
  if (u.startsWith('https://db.test/rest/v1/') && method === 'GET') { const x = new URL(u); x.searchParams.set('limit', String(Math.min(1000, Number(x.searchParams.get('limit') || 1000)))); return fake(x.toString(), init); }
  return fake(url, init);
};
const { storeFormFiles, formFileBytes } = await import('../../supabase/functions/presence/lib/form_files.ts');
const { handleFormSubmit } = await import('../../supabase/functions/presence/routes/commercial.ts');
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);
const file = (bytes, name, type) => new File([bytes], name, { type });
const reset = () => { stored = []; removed = []; failAt = 0; };
const RAW = { type: 'form', id: 'quote', title: 'Request a quote', kind: 'quote', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'photos', label: 'Photos', type: 'file' }] };

// ═══ 1. every file is checked before the first is stored ═══
{
  reset();
  const r = await storeFormFiles(SID, [{ key: 'p', file: file(JPEG, 'a.jpg', 'image/jpeg') }, { key: 'p', file: file(JPEG, 'b.jpg', 'image/jpeg') }, { key: 'p', file: file(EXE, 'c.jpg', 'image/jpeg') }]);
  ok('two photos and a file that isn\'t one: refused, and nothing was stored', r.ok === false && r.error === 'not_allowed' && r.name === 'c.jpg' && stored.length === 0, JSON.stringify({ r, stored }));
}
// ═══ 2. the store refuses one: what this send stored goes again ═══
{
  reset();
  failAt = 3;
  const r = await storeFormFiles(SID, [{ key: 'p', file: file(JPEG, 'a.jpg', 'image/jpeg') }, { key: 'p', file: file(JPEG, 'b.jpg', 'image/jpeg') }, { key: 'p', file: file(JPEG, 'c.jpg', 'image/jpeg') }]);
  ok('the store refuses the third: the two it took are removed again', r.ok === false && r.error === 'write_failed' && stored.length === 2 && JSON.stringify([...removed].sort()) === JSON.stringify([...stored].sort()), JSON.stringify({ stored, removed }));
}
// ═══ 3. the message doesn't save: its files go again ═══
{
  reset();
  db.reset({
    presence_sites: [{ id: SID, client_id: null, custom_domain: 'shop.example', netlify_site_id: 'nf-1' }],
    presence_settings: [{ site_id: SID, blocks: [RAW], pages: [] }],
    presence_identity: [{ site_id: SID, business_name: 'Example Shop', email: 'owner@shop.example' }],
  });
  db.failMethod.set('presence_form_submissions', 'POST');
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_id: 'quote', form_kind: 'quote', source_page: '/', _hp: '', name: 'Ana', email: 'ana@customer.example' })) fd.append(k, v);
  fd.append('photos', file(JPEG, 'roof.jpg', 'image/jpeg'));
  const res = await handleFormSubmit(new Request(`https://db.test/functions/v1/presence/forms/${SID}/submit`, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), SID, visitorCors());
  db.failMethod.delete('presence_form_submissions');
  ok('the photo was stored, the message refused, and the photo removed again', res.status === 502 && stored.length === 1 && JSON.stringify(removed) === JSON.stringify(stored), JSON.stringify({ status: res.status, stored, removed }));
}
// ═══ 3b. builder item 1239: the message did save, and only its answer was lost: its files stay ═══
// They were taken out, the sender was told to try again, and the second send was taken for one that had arrived
// already: the message was there, and its photos were gone for good. Since builder item 1299 the message is looked for
// again once the sender has their answer, and Health is told only when it is never found.
{
  const after = []; globalThis.EdgeRuntime = { waitUntil: (p) => { after.push(p); } };
  (await import('../../supabase/functions/presence/lib/message_once.ts')).later.waits = [1, 1, 1];
  const send = async ({ landed, status = 0, unread = false }) => {
    reset();
    db.reset({
      presence_sites: [{ id: SID, client_id: null, custom_domain: 'shop.example', netlify_site_id: 'nf-1' }],
      presence_settings: [{ site_id: SID, blocks: [RAW], pages: [] }],
      presence_identity: [{ site_id: SID, business_name: 'Example Shop', email: 'owner@shop.example' }],
    });
    const before = globalThis.fetch; let lost = false;
    globalThis.fetch = async (url, init = {}) => {
      const mine = String(url).includes('/rest/v1/presence_form_submissions'), write = mine && init.method === 'POST';
      if (mine && !write && lost && unread) return new Response('{"message":"busy"}', { status: 503 });
      if (!write || lost) return before(url, init);
      lost = true;
      if (landed) await (await before(url, init)).body?.cancel();
      if (!status) throw new TypeError('connection closed before the answer');
      return new Response('{"message":"no"}', { status });
    };
    const fd = new FormData();
    for (const [k, v] of Object.entries({ form_id: 'quote', form_kind: 'quote', source_page: '/', _hp: '', name: 'Ana', email: 'ana@customer.example' })) fd.append(k, v);
    fd.append('photos', file(JPEG, 'roof.jpg', 'image/jpeg'));
    const res = await handleFormSubmit(new Request(`https://db.test/functions/v1/presence/forms/${SID}/submit`, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), SID, visitorCors()).catch((e) => ({ status: `threw ${e.message}` }));
    while (after.length) await Promise.allSettled(after.splice(0));
    globalThis.fetch = before;
    const rows = db.tables.presence_form_submissions || [], path = rows[0]?.fields?.__files?.[0]?.path;
    return { status: res.status, there: rows.length, stored: stored.length, removed: removed.length, whole: !!path && stored.includes(path) && !removed.includes(path), told: (db.tables.ops_errors || []).map((x) => `${x.kind}: ${x.detail}`) };
  };
  for (const [how, x] of [['an error', { status: 500 }], ['nothing', {}]]) {
    const a = await send({ ...x, landed: true });
    ok(`a message that saved and was answered with ${how}: the sender is thanked, and its photo stays`, a.status === 200 && a.there === 1 && a.whole && !a.told.length, JSON.stringify(a));
  }
  for (const [what, x] of [['no answer, and it isn’t there yet', { landed: false }], ['an error, and then never a look at the messages', { landed: true, status: 500, unread: true }]]) {
    const a = await send(x);
    ok(`${what}: the sender is asked to try again, the photo stays, and the Health page says so`, a.status === 502 && a.stored === 1 && a.removed === 0 && a.told.length === 1 && a.told[0].includes(`forms/${SID}/`) && !/ana|roof/i.test(a.told[0]), JSON.stringify(a));
  }
  delete globalThis.EdgeRuntime;
}
// ═══ 4. L05 #14: every message's files count toward the site's limit ═══
{
  db.reset({ presence_form_submissions: Array.from({ length: 1500 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, site_id: SID, fields: { __files: [{ path: `forms/${SID}/${i}.jpg`, size: 1000 }] } })) });
  const bytes = await formFileBytes(SID);
  ok('1,500 messages with a file each: all 1,500 counted', bytes === 1_500_000, String(bytes));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ FORM FILES (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
