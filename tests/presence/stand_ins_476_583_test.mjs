// ── Builder items 476 and 583: a kind of business with a stand-in photo of its own ───────────────
// Every kind shared its family's stand-in: in + New site the Editorial design (a law firm) and
// Business Classic (a bookkeeper) showed the same laptop photo, and a landscaper's first draft
// opened with a plumber when the stock library didn't answer. A law firm and a landscaper now have
// photos of their own (approved Dec 6 2026); every other kind keeps its family's.
//
//   deno run --allow-read --allow-env --allow-net tests/presence/stand_ins_476_583_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const SI = await import('../../supabase/functions/presence/lib/stand_in.ts');
const { FAMILIES } = await import('../../supabase/functions/presence/lib/design_gallery.ts');
const { ensureCoverPhoto } = await import('../../supabase/functions/presence/lib/cover_photo.ts');
const { fixture } = await import('./full_fixture.mjs');

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const bytesOf = (path) => Deno.readFileSync(new URL(`../../${path}`, import.meta.url));
// a JPEG's blocks before the picture, and its size from its frame header
const blocks = (b) => { const out = []; let i = 2; while (i < b.length && b[i] === 0xff && b[i + 1] !== 0xda) { const len = (b[i + 2] << 8) | b[i + 3]; out.push(b[i + 1]); i += 2 + len; } return out; };
const size = (b) => { let i = 2; while (i < b.length) { const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3]; if (m >= 0xc0 && m <= 0xc2) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]]; i += 2 + len; } return null; };

// ═══ A. which photo a kind of business gets ═══
{
  eq('A1: a law firm and a landscaper have their own; an accountant, a plumber and anything unknown keep their family\'s',
    ['law', 'landscaping', 'accounting', 'plumber', 'cleaning', 'florist', '', 'spaceships', null].map((k) => SI.standInFor(k)),
    ['law', 'lawn', 'professional', 'home', 'home', 'retail', 'other', 'other', 'other']);
  eq('A2: the stand-ins are the ten families\' and the two kinds\'', SI.STAND_IN_NAMES, [...FAMILIES, 'law', 'lawn']);
  const inFolder = [...Deno.readDirSync(new URL('../../thumbs/stand-ins/', import.meta.url))].map((e) => e.name).sort();
  eq('A3: the folder holds exactly those, nothing else', inFolder, SI.STAND_IN_NAMES.map((n) => `${n}.jpg`).sort());
  const wrong = SI.STAND_IN_NAMES.filter((n) => {
    const b = bytesOf(SI.standInPath(n)), bl = blocks(b);
    return !(b[0] === 0xff && b[1] === 0xd8 && b.length < 300_000 && JSON.stringify(size(b)) === '[1600,1000]' && !bl.includes(0xe1) && !bl.includes(0xed));
  });
  ok('A4: every one is a 1600 by 1000 JPEG under 300 kB, with no camera data', wrong.length === 0, wrong.join(', '));
}

// ═══ B. the photo a new site opens with when the stock library doesn't answer ═══
{
  const APP = 'https://app.test';
  Deno.env.set('APP_URL', APP);
  Deno.env.delete('PEXELS_API_KEY');   // the stock library off: the stand-in is the photo
  let asked = [];
  const pg = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith(APP + '/thumbs/stand-ins/')) { asked.push(new URL(u).pathname); return new Response(bytesOf(new URL(u).pathname.slice(1)), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }); }
    if (u.includes('/storage/v1/object/upload/sign/')) return new Response(JSON.stringify({ url: '/object/upload/sign/presence-media/x?token=t' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/storage/v1/object/upload/')) return new Response(JSON.stringify({ Key: 'ok' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return pg(url, init);
  };
  const principal = { kind: 'staff', userId: 'u-1', email: 'ops@example.com' };
  const opened = async (industry) => {
    const site = crypto.randomUUID();
    db.reset({ presence_settings: [{ site_id: site, industry_key: industry }], presence_media: [], presence_change_events: [] });
    asked = [];
    const r = await ensureCoverPhoto(site, industry, principal);
    const m = (db.tables.presence_media || []).find((x) => x.site_id === site) || {};
    return { photo: r.photo, asked, collection: m.collection, meta: m.metadata };
  };
  const law = await opened('law'), lawn = await opened('landscaping'), books = await opened('accounting');
  ok('B1: a new law firm opens with the law library, marked as a stand-in', law.photo === 'stand_in' && JSON.stringify(law.asked) === '["/thumbs/stand-ins/law.jpg"]' && law.collection === 'stand-in' && law.meta?.family === 'professional' && law.meta?.photo === 'law', JSON.stringify(law));
  ok('B2: a new landscaper opens with the lawn, not the plumber', lawn.photo === 'stand_in' && JSON.stringify(lawn.asked) === '["/thumbs/stand-ins/lawn.jpg"]' && lawn.meta?.family === 'home' && lawn.meta?.photo === 'lawn', JSON.stringify(lawn));
  ok('B3: an accountant keeps the professional photo, as before', books.photo === 'stand_in' && JSON.stringify(books.asked) === '["/thumbs/stand-ins/professional.jpg"]' && books.meta?.family === 'professional' && !('photo' in (books.meta || {})), JSON.stringify(books));
  globalThis.fetch = pg;
}

// ═══ C. the design pictures in + New site ═══
{
  ok('C1: Editorial\'s sample is a law firm and Business Classic\'s a bookkeeper, so their pictures no longer share a photo',
    fixture('editorial').content.settings?.industry === 'law' && fixture('business-classic').content.settings?.industry === 'accounting' && SI.standInFor('law') !== SI.standInFor('accounting'));
}

console.log(`\n════ BUILDER ITEMS 476 + 583: STAND-IN PHOTOS OF THEIR OWN: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
