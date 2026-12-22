// ── Builder item 774 (Dec 21 2026): a page opened from an email says whose business it's from ──
// join, review, intake, spam and unsubscribe wear the business's name, with its logo and colour.
// This proves:
//   · each route answers the business its own token names: name, logo, colour, nothing else
//   · a made-up, changed or run-out link names no business at all
//   · a business with no name on file is told as none, never as the product
//   · no page takes the business from its address, or from a sign-in left in the browser
//
//   deno run --allow-read --allow-env --allow-net tests/presence/client_pages_look_774_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';

Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('APP_URL', 'https://app.example');
const db = installFakePostgrest();
const fake = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/rest/v1/rpc/rate_hit')) return json(true);
  if (u.includes('/storage/v1/object/sign/')) return json({ signedURL: `/object/sign/${u.split('/object/sign/')[1]}?token=signed` });
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const { linkStudioOf } = await import(`${P}/routes/studio_brand.ts`);
const { handleJoinGet, handleSpamLinkGet } = await import(`${P}/routes/commercial.ts`);
const { joinLinkToken } = await import(`${P}/lib/join_confirm.ts`);
const { spamLinkToken } = await import(`${P}/lib/form_check.ts`);
const { handleUnsubscribe } = await import(`${P}/routes/email_infra.ts`);
const { unsubscribeToken } = await import('../../supabase/functions/_shared/email_infra.ts');
const { handleReviewPage } = await import(`${P}/routes/reviews.ts`);
const { handleIntakePublic } = await import(`${P}/routes/intake_public.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log('PASS  ' + n); } else { fail++; console.log('FAIL  ' + n + (d ? `\n      ${d}` : '')); } };

const SHOP = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', BARE = '33333333-3333-4333-8333-333333333333';
const LOGO = '44444444-4444-4444-8444-444444444444', MSG = '55555555-5555-4555-8555-555555555555', MSG_BARE = '66666666-6666-4666-8666-666666666666';
const FN = 'https://db.test/functions/v1/presence', PAT = 'pat@customer.example';
const SECRET = 'ab'.repeat(20), form = (studio) => JSON.stringify({ v: 1, secret: SECRET, status: 'open', business_name: 'Corner Bakery', kind: 'shop', questions: [{ id: 'about', label: 'About your business', hint: '', kind: 'words' }], studio_site_id: studio, created_by: 'sam@studio.example', created_at: '2026-12-01T00:00:00Z' });
db.reset({
  presence_sites: [SHOP, OTHER, BARE].map((id) => ({ id, client_id: null, status: 'live' })),
  presence_identity: [{ site_id: SHOP, business_name: 'Juniper Floral', email: 'hello@juniper.example', phone: '555 0142' }, { site_id: OTHER, business_name: 'Corner Bakery' }],
  presence_settings: [{ site_id: SHOP, brand_kit: { primary: '#b4532a' }, logo_media_id: LOGO }],
  presence_media: [{ id: LOGO, site_id: SHOP, storage_path: 'presence-media/shop/logo.png', mime: 'image/png', deleted_at: null }],
  presence_locations: [], presence_contacts: [], suppressed_emails: [], clients: [], presence_agency_clients: [],
  presence_form_submissions: [{ id: MSG, site_id: SHOP, name: 'Sam', message: 'Cheap backlinks', spam: false }, { id: MSG_BARE, site_id: BARE, name: 'Sam', message: 'Hello', spam: false }],
  presence_sales_templates: [[OTHER, SHOP], [BARE, BARE]].map(([site_id, studio], i) => ({ id: `t${i}`, site_id, kind: 'proposal', name: RESERVED_NAMES.intakeForm, body: form(studio), deleted_at: null, updated_at: '2026-12-01T00:00:00Z' })),
});
const read = async (r) => { const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* a page */ } return { status: r.status, text, data: j?.data }; };
const named = (s) => !!s && s.name === 'Juniper Floral' && /^#[0-9a-f]{6}$/i.test(s.accent) && s.accent !== '#5b3fa0' && /^https:\/\/.*logo\.png/.test(s.logo_url || '') && Object.keys(s).sort().join() === 'accent,logo_url,name';
const names = (t) => /Juniper|Corner Bakery|Studio OS|logo\.png/.test(t);
const now = Math.floor(Date.now() / 1000);

// ── the one lookup ──
ok('a business: its name, logo and colour, and nothing else', named(await linkStudioOf(SHOP)), JSON.stringify(await linkStudioOf(SHOP)));
ok('no name on file: none, never the product’s name', await linkStudioOf(BARE) === null);
ok('not a site id: none', await linkStudioOf('') === null && await linkStudioOf('platform') === null);

// ── join ──
const join = async (t) => read(await handleJoinGet(new Request(`${FN}/join?t=${encodeURIComponent(t)}`), {}));
const jt = await joinLinkToken(SHOP, PAT, '/');
{
  const r = await join(jt);
  ok('join: the link’s own business', r.status === 200 && named(r.data.studio) && r.data.business === 'Juniper Floral', r.text);
  const bare = await join(await joinLinkToken(BARE, PAT, '/'));
  ok('join: a business with no name says none, not the product’s', bare.status === 200 && bare.data.studio === null && bare.data.business === '' && !names(bare.text), bare.text);
  for (const [what, t] of [['made up', 'abc.def'], ['changed', jt.slice(0, -1) + (jt.endsWith('0') ? '1' : '0')], ['run out', await joinLinkToken(SHOP, PAT, '/', now - 30 * 86400)]]) {
    const b = await join(t); ok(`join: a ${what} link names nobody`, b.status >= 400 && !names(b.text), b.text);
  }
}
// ── spam ──
const spam = async (t) => read(await handleSpamLinkGet(new Request(`${FN}/forms/spam?t=${encodeURIComponent(t)}`), {}));
{
  const r = await spam(await spamLinkToken(SHOP, MSG));
  ok('spam: the business the message was sent to', r.status === 200 && named(r.data.studio) && r.data.who === 'Sam', r.text);
  const bare = await spam(await spamLinkToken(BARE, MSG_BARE));
  ok('spam: no name on file, none shown', bare.status === 200 && bare.data.studio === null, bare.text);
  for (const [what, t] of [['made up', 'abc.def'], ['run out', await spamLinkToken(SHOP, MSG, now - 400 * 86400)], ['someone else’s message', await spamLinkToken(OTHER, MSG)]]) {
    const b = await spam(t); ok(`spam: ${what}, names nobody`, b.status >= 400 && !names(b.text), b.text);
  }
}
// ── unsubscribe ──
const unsub = async (q) => read(await handleUnsubscribe(new Request(`${FN}/unsubscribe?e=${encodeURIComponent(PAT)}${q}`, { headers: { Accept: 'application/json' } }), 'GET'));
{
  const t = await unsubscribeToken(PAT, SHOP);
  const r = await unsub(`&t=${t}&s=${SHOP}&studio=${OTHER}`);
  ok('unsubscribe: the business the link was signed for, whatever ?studio= says', r.status === 200 && named(r.data.studio) && r.data.business === 'Juniper Floral' && !/Corner/.test(r.text), r.text);
  const old = await unsub(`&t=${await unsubscribeToken(PAT)}&studio=${SHOP}`);
  ok('unsubscribe: an older link names none, so no name', old.status === 200 && old.data.studio === null && !names(old.text), old.text);
  const forged = await unsub(`&t=${t}&s=${OTHER}`), made = await unsub(`&t=nope&s=${SHOP}`);
  ok('unsubscribe: a changed or made-up link names nobody', forged.status === 400 && made.status === 400 && !names(forged.text + made.text));
  const plat = await unsub(`&t=${await unsubscribeToken(PAT, 'platform')}&s=platform`);
  ok('unsubscribe: the platform’s own mail wears its sender’s name', plat.data.studio?.name === plat.data.business && !!plat.data.business && !/Studio OS/.test(plat.text), plat.text);
}
// ── review: the page the server draws ──
const review = async (id) => read(await handleReviewPage(new Request(`${FN}/reviews/${id}?embed=1`), id, {}));
{
  const r = await review(SHOP);
  ok('review: the shared frame, with the business’s name, logo and colour', r.status === 200 && r.text.includes('/public-frame.css') && r.text.includes('data-pf-studio') && r.text.includes('"name":"Juniper Floral"') && r.text.includes('logo.png') && r.text.includes('Your feedback for Juniper Floral'), r.text.slice(0, 600));
  ok('review: the product is never named to a customer', !/Studio OS/.test(r.text));
  const bare = await review(BARE);
  ok('review: no name on file, no name shown', bare.status === 200 && !/Studio OS|undefined|null</.test(bare.text) && bare.text.includes('<title>Leave a review</title>'), bare.text.slice(0, 600));
  db.tables.presence_identity.find((x) => x.site_id === OTHER).business_name = '</script><script>alert(1)</script>';
  const evil = await review(OTHER);
  ok('review: a name is only ever words', !evil.text.includes('<script>alert(1)'));
  db.tables.presence_identity.find((x) => x.site_id === OTHER).business_name = 'Corner Bakery';
  const gone = await review('77777777-7777-4777-8777-777777777777');
  ok('review: a site that isn’t there names nobody', gone.status === 404 && !names(gone.text));
}
// ── intake ──
const intake = async (site, secret = SECRET) => { const t = site.replace(/-/g, '') + secret; return read(await handleIntakePublic(new Request(`${FN}/intake/${t}`), t, '', 'GET', {})); };
{
  const r = await intake(OTHER);
  ok('intake: the studio that sent the form', r.status === 200 && named(r.data.studio), r.text);
  const bare = await intake(BARE);
  ok('intake: a studio with no name on file is none, not a stand-in name', bare.status === 200 && bare.data.studio === null && !/Studio OS|Your studio/.test(bare.text), bare.text);
  const bad = await intake(OTHER, 'cd'.repeat(20));
  ok('intake: a made-up link names nobody', bad.status === 404 && !names(bad.text));
}
// ── the pages ──
const page = (f) => Deno.readTextFileSync(new URL(`../../${f}`, import.meta.url));
for (const f of ['join.html', 'review.html', 'intake.html', 'spam.html', 'unsubscribe.html']) {
  const h = page(f);
  ok(`${f}: wears the shared frame, as a link page`, /<html[^>]* data-pf-link\b/.test(h) && h.includes('<link rel="stylesheet" href="/public-frame.css">') && h.includes('<script src="/public-frame.js" defer></script>') && ['data-pf-band', 'data-pf-studio', 'data-pf-foot'].every((x) => h.includes(x)));
  ok(`${f}: never reads the business from its address, never says the product’s name`, !/get\('studio'\)/.test(h) && !/Studio OS/.test(h));
}

console.log(`\n════ CLIENT PAGES LOOK (item 774): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
