// ── A picture stored without its size gives it itself (builder item 1405) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/picture_size_1405_test.mjs
// The page keeps an upright photo to most of one screen only where it knows the photo is upright (item 587). Photos from
// the content form, an old website and a project were stored with no size, so they were drawn two screens tall and the
// words under them jumped. The real doors run on the made-up studio, with a stand-in for the file store.
import { db, CD, ok, done, quiet, call, as, req, cors, world, BAD, CUST, SITE_A, T1, mod } from './harbor_world.mjs';
const { orientationOnlyApp1 } = await mod('lib/media_guard.ts'), PD = await mod('routes/project_delivery.ts'), U = await mod('lib/upload_check.ts'), M = await mod('lib/media.ts');
const Z = await mod('lib/picture_size.ts').catch(() => ({ pictureSize: () => undefined }));

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), join = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const seg = (m, body) => join([0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255], body), sof = (w, h, m = 0xc0) => seg(m, Uint8Array.from([8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]));
const jpeg = (w, h, o = {}) => join([0xff, 0xd8], o.turn ? orientationOnlyApp1(o.turn) : [], seg(0xdb, new Uint8Array(65)), ...(o.before || []), sof(w, h, o.kind), seg(0xc4, new Uint8Array(20)), [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
const riff = (chunk) => join(new TextEncoder().encode('RIFF'), [chunk.length + 4, 0, 0, 0], new TextEncoder().encode('WEBP'), chunk);
// five pictures 3 wide and 5 tall, as Chrome saves them (their colour notes left out)
const PNG = b64('iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAYAAACAcVaiAAAAJklEQVR4AXSJwQ0AAAwBG6N0lg7XrVv8CeICRfXOKVCRbT9erAwPAAD//zRLzNYAAAAGSURBVAMAN0oF0rM55N0AAAAASUVORK5CYII=');
const LOSSY = riff(b64('VlA4ICQAAABwAQCdASoDAAUABABoJaACdAFAAAD+4uCi4Tl190PfV5U5kAA=')), LOSSLESS = riff(b64('VlA4TBEAAAAvAgABAAdQxIqUqP+BiOh/AAA='));
const CLEAR = riff(b64('VlA4WAoAAAAwAAAAAgAABAAA'));
const said = (b) => { const s = Z.pictureSize(b); return s ? `${s.width}x${s.height}` : String(s); };

ok('a PNG, and the three kinds of WebP', [PNG, LOSSY, LOSSLESS, CLEAR].every((b) => said(b) === '3x5'), [PNG, LOSSY, LOSSLESS, CLEAR].map(said).join());
ok('a JPEG, and one that loads in steps', said(jpeg(3024, 4032)) === '3024x4032' && said(jpeg(2400, 1600, { kind: 0xc2 })) === '2400x1600');
ok('a phone photo lying on its side with a mark to turn it is as tall as people see it', said(jpeg(4032, 3024, { turn: 6 })) === '3024x4032' && said(jpeg(4032, 3024, { turn: 3 })) === '4032x3024');
ok('the camera’s notes before it are stepped over', said(jpeg(3024, 4032, { before: [seg(0xe2, new Uint8Array(40_000)), seg(0xe1, new Uint8Array(20_000))] })) === '3024x4032');
ok('a file cut off before it, a PDF and nothing at all give no size', [jpeg(30, 40).subarray(0, 50), new TextEncoder().encode('%PDF-1.7 and more words here to be long enough'), new Uint8Array(0)].every((b) => said(b) === 'null'));
{
  const wild = PNG.slice(); wild.fill(0xff, 16, 24);
  ok('a broken file that says it is four billion wide gives no size: the database has no room for it', said(wild) === 'null', said(wild));
}
ok('only the first bytes are needed', said(jpeg(3024, 4032).subarray(0, 120)) === '3024x4032' && said(PNG.subarray(0, 24)) === '3x5');

// the file store, standing in
const store = new Map(), asked = [], pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url?.url || url)), m = (init.method || 'GET').toUpperCase(), at = u.pathname.replace(/^\/storage\/v1\/object\/(upload\/sign|authenticated)\//, '');
  if (!u.pathname.startsWith('/storage/v1/object/')) return pg(url, init);
  if (u.pathname.includes('/upload/sign/')) { if (m === 'PUT') { store.set(at, new Uint8Array(init.body)); return new Response('{}'); } return new Response(JSON.stringify({ url: `/object/upload/sign/${at}?token=t` })); }
  if (m === 'DELETE') return new Response('{}');
  if (m === 'GET') asked.push([at, new Headers(init.headers).get('range')]);
  const b = store.get(at);
  return b ? new Response(m === 'HEAD' ? null : b, { status: m === 'HEAD' ? 200 : 206, headers: { 'content-type': at.endsWith('.png') ? 'image/png' : 'image/jpeg', 'content-length': String(b.length) } }) : new Response(null, { status: 404 });
};
const media = (id) => db.tables.presence_media.find((m) => m.id === id), sizeOf = (id) => `${media(id)?.width}x${media(id)?.height}`;
const row = (n, o = {}) => ({ id: `f7000000-0000-4000-8000-0000000000${n}`, site_id: SITE_A, storage_path: `presence-media/${SITE_A}/${n}.jpg`, mime: 'image/jpeg', bytes: 500, alt_text: `Photo ${n}`, width: null, height: null, created_at: T1, deleted_at: null, checked_at: T1, check_after: null, metadata: {}, ...o });
const fresh = (rows = []) => { db.reset(world()); db.tables.presence_media = rows; store.clear(); asked.length = 0; for (const r of rows) store.set(r.storage_path, jpeg(4032, 3024, { turn: 6 })); };

fresh();
{
  const r = await quiet(() => M.importImage(SITE_A, jpeg(4032, 3024, { turn: 6 }), 'image/jpeg', 'The shop front', { collection: 'content form' }));
  ok('the door the content form and an old website use keeps the size, as people see it', sizeOf(r.media_id) === '3024x4032', JSON.stringify([r, sizeOf(r.media_id)]));
  const given = await quiet(() => M.importImage(SITE_A, jpeg(4032, 3024), 'image/jpeg', 'A drawn map', { width: 800, height: 600 }));
  ok('…and a size that came with the picture stays', sizeOf(given.media_id) === '800x600');
}
{
  fresh([row(11, { checked_at: null }), row(12, { checked_at: null })]);
  const me = as('jwt-cust'), s = as('jwt-a'), id = row(11).id, two = row(12).id;
  db.tables.presence_media[1].metadata = { client_upload: true, upload_customer: CUST, upload_project: BAD };
  const r = await quiet(() => call(PD.handleDeliverablesCreate(req('POST', `/projects/${BAD}/deliverables`, { media_id: id, title: 'Shop front' }), 'jwt-a', s.site, s.principal, BAD, cors)));
  ok('a photo the studio adds on a project gets its size', r.status === 201 && sizeOf(id) === '3024x4032', r.text + sizeOf(id));
  const c = await quiet(() => call(CD.handleClientUploadCreate(req('POST', `/client/projects/${BAD}/uploads`, { media_id: two, title: 'Our team' }), me.site, me.principal, BAD, cors)));
  ok('…and so does one a client adds', c.status === 201 && sizeOf(two) === '3024x4032', c.text + sizeOf(two));
}
{
  // the photos already in Files: checked long ago, and never given a size
  const long = row(21), known = row(22, { width: 640, height: 480 }), pdf = row(23, { mime: 'application/pdf' }), trash = row(24, { deleted_at: T1 }), torn = row(25), brand = row(26, { checked_at: null });
  fresh([long, known, pdf, trash, torn, brand]);
  store.set(torn.storage_path, jpeg(30, 40).subarray(0, 50));
  U.uploadCheckDeps.now = () => Date.parse('2027-01-01T20:00:00Z');
  const out = await quiet(() => U.runUploadChecks());
  ok('the scheduled check of new files fills in the ones already there, and a new one in the same run', sizeOf(long.id) === '3024x4032' && sizeOf(brand.id) === '3024x4032' && out.sized === 2, JSON.stringify([out, sizeOf(long.id), sizeOf(brand.id)]));
  ok('…leaving a size that is there, a PDF and what is in the Trash', sizeOf(known.id) === '640x480' && sizeOf(pdf.id) === 'nullxnull' && sizeOf(trash.id) === 'nullxnull');
  ok('…reading no more than half a megabyte of each', asked.length > 0 && asked.every(([, r]) => /^bytes=0-(65535|524287)$/.test(r || '')), JSON.stringify(asked));
  asked.length = 0;
  await quiet(() => U.runUploadChecks());
  ok('one that can’t be read isn’t read again every hour', sizeOf(torn.id) === 'nullxnull' && asked.length === 0 && media(torn.id).check_after > '2027-01-30', JSON.stringify([asked, media(torn.id)]));
}
{
  // ten newer files whose size won't save must not stand in front of every older photo, run after run
  const old = row(40), stuck = Array.from({ length: 10 }, (_, i) => row(50 + i, { created_at: '2027-01-01T10:00:00Z' }));
  fresh([old, ...stuck]);
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (init.method === 'PATCH' && /width/.test(String(init.body)) && stuck.some((s) => String(url).includes(s.id)) ? new Response('{"code":"22003"}', { status: 400, headers: { 'content-type': 'application/json' } }) : real(url, init));
  const one = await quiet(() => U.runUploadChecks()), two = await quiet(() => U.runUploadChecks());
  globalThis.fetch = real;
  ok('a size that won’t save isn’t counted as filled, and the photo behind it gets its turn', one.sized === 0 && two.sized === 1 && sizeOf(old.id) === '3024x4032', JSON.stringify([one.sized, two.sized, sizeOf(old.id)]));
}
done('PICTURE SIZE (1405)');
