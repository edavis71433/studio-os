// ── Builder item 760: small things sent wrong to clients and visitors (review Dec 13) ───────────
//   deno run --allow-read --allow-env --allow-net tests/presence/sent_wrong_760_test.mjs
//
// 25 #16 a photo in a Download section downloaded its 1,600 px WebP; L05 #15c "Your website is live"
// was marked told before the email, so a failed send never went; L06 #12 the only listing on a Google
// account was taken without checking it is this business; L01 #15 the kit email and the leaving
// email read two different addresses; 21 #17e the pay thank-you page sent "Sign in" to the old site.
// (L04 #14, the review email's link, is in booking_review_asks_730_test.mjs.) Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
Deno.env.set('RESEND_KEY', 're_test');
Deno.env.set('APP_URL', 'https://app.studio.example');
const db = installFakePostgrest({});
const P = '../../supabase/functions/presence';
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const read = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url));

// 25 #16: a Download section's photo is the file that was uploaded
{
  const { mediaResolver, composeBlocks } = await import(`${P}/lib/serializer.ts`);
  const { renderSiteBlocks } = await import(`${P}/lib/site_blocks.ts`);
  const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
  const { getTemplate } = await import(`${P}/lib/render.ts`);
  const manifest = getTemplate('aurora', '1.0.0').manifest;
  const ID = '7a7a7a7a-1111-4222-8333-444455556666';
  const media = [{ id: ID, storage_path: 'presence-media/site/menu.jpg', mime: 'image/jpeg', alt_text: 'Our menu', width: 2400, height: 3200 }];
  const r = mediaResolver(media, manifest);
  const c = composeBlocks([{ type: 'download', file_id: ID, label: 'Our menu' }, { type: 'image', image_id: ID }], () => null, r.ref);
  const html = renderSiteBlocks(c.blocks, { esc, attr, safeHref }).map((x) => x.html).join('');
  const dl = (/class="dl" href="([^"]+)"/.exec(html) || [])[1] || '';
  ok('25 #16: a photo in a Download section downloads as uploaded (a .jpg file), not its 1,600 px WebP', /^\/files\/[a-z0-9]+\.jpg$/.test(dl), dl);
  const entry = r.used().find((e) => e.media_id === ID);
  ok('25 #16: and the publish ships that file', !!entry && entry.variants.some((v) => v.format === 'original' && v.output_path === dl), JSON.stringify(entry && entry.variants.map((v) => v.format)));
  const only = mediaResolver(media, manifest);
  composeBlocks([{ type: 'image', image_id: ID }], () => null, only.ref);
  ok('25 #16: a photo shown only as a photo ships no original', !only.used()[0].variants.some((v) => v.format === 'original'));
}

// L05 #15c: "Your website is live" goes once it really went
{
  const SITE = '9b9b9b9b-1111-4222-8333-444455556666', CLIENT = '8c8c8c8c-1111-4222-8333-444455556666';
  db.reset({ clients: [{ id: CLIENT, email: 'owner@bakery.example', name: 'Jo Rivera' }], presence_sites: [{ id: SITE, client_id: CLIENT }], presence_sales_templates: [], presence_service_links: [], presence_identity: [{ site_id: SITE, business_name: 'Bread & Butter' }] });
  let sends = 0, fail = true;
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { const u = String(url); if (u.startsWith('https://api.resend.com/emails')) { sends++; return fail ? new Response('{"message":"down"}', { status: 500 }) : new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); } if (u.startsWith('https://api.resend.com/domains')) return new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }); return inner(url, init); };
  const { announceLiveOnce } = await import(`${P}/lib/domain_notify.ts`);
  const first = await announceLiveOnce({ id: SITE, client_id: CLIENT }, 'bakery.example', '2026-12-13T18:00:00Z');
  fail = false;
  const second = await announceLiveOnce({ id: SITE, client_id: CLIENT }, 'bakery.example', '2026-12-13T19:00:00Z');
  const third = await announceLiveOnce({ id: SITE, client_id: CLIENT }, 'bakery.example', '2026-12-13T20:00:00Z');
  globalThis.fetch = inner;
  ok('L05 #15c: a "website is live" email that failed is tried again at the next check, and then only once', first === false && second === true && third === false && sends >= 2, JSON.stringify({ first, second, third, sends }));
  // PR 703 review S10: an address that fails every time is tried three times, then left
  const SITE2 = '9b9b9b9c-1111-4222-8333-444455556666';
  db.tables.presence_sites.push({ id: SITE2, client_id: CLIENT });
  let tries = 0;
  globalThis.fetch = async (url, init = {}) => { const u = String(url); if (u.startsWith('https://api.resend.com/emails')) { tries++; return new Response('{"message":"bounced"}', { status: 500 }); } if (u.startsWith('https://api.resend.com/domains')) return new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }); return inner(url, init); };
  for (let k = 0; k < 6; k++) await announceLiveOnce({ id: SITE2, client_id: CLIENT }, 'bakery2.example', `2026-12-13T2${k}:00:00Z`);
  globalThis.fetch = inner;
  ok('S10: a "website is live" email that always fails is tried three times, not at every check', tries === 3, String(tries));
}

// L06 #12: the only Google listing is this business's only when its website is not another's
{
  const { autoPickGbp } = await import(`${P}/lib/gbp.ts`);
  const mine = { name: 'locations/1', title: 'Bread & Butter', website: 'https://www.bakery.example/' };
  const other = { name: 'locations/2', title: 'Another Bakery', website: 'https://another-bakery.example/' };
  const bare = { name: 'locations/3', title: 'Bread & Butter', website: '' };
  ok('L06 #12: the only listing, naming another website, is left for a person to choose', autoPickGbp([other], 'bakery.example') === null);
  ok('L06 #12: the only listing naming this site, or no website, is still taken', autoPickGbp([mine], 'bakery.example') === mine && autoPickGbp([bare], 'bakery.example') === bare);
}

// L01 #15: one address for a client
{
  const leaving = read('supabase/functions/presence/agency/client_leaving.ts');
  const tools = read('supabase/functions/presence/agency/client_tools.ts');
  ok('L01 #15: the leaving email and the kit email take the client’s address by one rule (the client row’s own first)', /client\?\.email \|\| client\?\.contact_email/.test(leaving) && /clientReach\(site\.client_id\)/.test(tools));
}

// 21 #17e: the pay thank-you page's Sign in stays on the app
ok('21 #17e: "Sign in to your workspace" on the thank-you page goes to this app’s portal', !/davisdigitalstudio\.com\/portal\.html/.test(read('payment-success.html')) && /href="\/portal\.html">Sign in to your workspace/.test(read('payment-success.html')));

const failed = results.filter((r) => !r.p);
console.log(`\n════ SENT WRONG, ITEM 760: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
