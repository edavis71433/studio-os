// ── Builder item 638: an opted-out review ask uses up nothing ──────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/review_opt_out_638_test.mjs
//
// A review ask to someone who opted out took the person's month and the site's hour before the
// send found the opt-out, so the next ask was refused as too soon though no email had gone. The
// route now asks the one send point's own gate first (the business's unsubscribe list, and
// bounces): a refused address gets nothing and spends nothing. Real handlers against the shared
// in-memory PostgREST; the limiter counts for real; Resend records what was sent. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), OTHER = uuid('4');
const CT_GONE = uuid('a'), CT_OK = uuid('b');
Deno.env.set('RESEND_KEY', 'test-key');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
let emails = [], rate = {};
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { emails.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: 'e' + emails.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') {
    const b = JSON.parse(String(init.body)); const k = `${b.p_bucket}|${b.p_window}`; rate[k] = (rate[k] || 0) + 1;
    return new Response(JSON.stringify(rate[k] <= b.p_max), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.hostname !== 'db.test') return new Response('{}', { status: 404 });
  return pg(url, init);
};
const RV = await import('../../supabase/functions/presence/routes/reviews.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (body) => new Request('https://fn.test/functions/v1/presence/reviews/request', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-owner' } });
const ask = async (body) => { const r = await RV.handleReviewRequest(req(body), site, owner, cors); return { status: r.status, body: await r.json().catch(() => null) }; };
const hits = () => Object.values(rate).reduce((n, x) => n + x, 0);
const world = (suppressed) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }],
    presence_identity: [{ site_id: SITE, business_name: 'Marlow Studio', email: 'owner@marlow.example' }],
    presence_contacts: [{ id: CT_GONE, site_id: SITE, name: 'Pat Gone', email: 'gone@client.example' }, { id: CT_OK, site_id: SITE, name: 'Sam Here', email: 'here@client.example' }],
    suppressed_emails: suppressed,
  });
  emails = []; rate = {};
};

// ═══ the single ask ═══
{
  world([{ email: 'gone@client.example', reason: 'opt_out', scope: SITE }]);
  const r = await ask({ email: 'gone@client.example' });
  ok('an address that opted out of this business: nothing sent, said as opted out', r.status === 200 && r.body?.data?.sent === false && r.body?.data?.reason === 'opted_out' && emails.length === 0, JSON.stringify(r.body));
  ok('…and neither the person’s month nor the site’s hour was spent', hits() === 0, JSON.stringify(rate));
  const again = await ask({ email: 'gone@client.example' });
  ok('asking again still says opted out, never "asked in the last month"', again.status === 200 && again.body?.data?.sent === false && again.body?.data?.reason === 'opted_out', JSON.stringify(again.body));
  db.tables.suppressed_emails = [];   // they opt back in
  const back = await ask({ email: 'gone@client.example' });
  ok('once they opt back in, the ask goes out at once: the month was never taken', back.status === 200 && back.body?.data?.sent === true && emails.length === 1, JSON.stringify(back.body));
  const twice = await ask({ email: 'gone@client.example' });
  ok('…and the month counts from that real ask, as before', twice.status === 429 && twice.body?.error === 'asked_recently');
}
{
  world([{ email: 'gone@client.example', reason: 'opt_out', scope: OTHER }]);
  const r = await ask({ email: 'gone@client.example' });
  ok('another business’s unsubscribe doesn’t stop this business’s ask', r.status === 200 && r.body?.data?.sent === true && emails.length === 1, JSON.stringify(r.body));
}
{
  world([{ email: 'gone@client.example', reason: 'bounce', scope: OTHER }]);
  const r = await ask({ email: 'gone@client.example' });
  ok('a bounce from anyone stops it, and spends nothing', r.body?.data?.sent === false && hits() === 0 && emails.length === 0, JSON.stringify(r.body));
}

// ═══ the ticked list ═══
{
  world([{ email: 'gone@client.example', reason: 'opt_out', scope: SITE }]);
  const r = await ask({ contact_ids: [CT_GONE, CT_OK] });
  const d = r.body?.data || {};
  ok('the list: the one who opted out is skipped as opted out, the other is asked', d.sent === 1 && (d.skipped || []).length === 1 && d.skipped[0].reason === 'opted_out' && emails.length === 1 && [].concat(emails[0].to)[0] === 'here@client.example', JSON.stringify(d));
  db.tables.suppressed_emails = [];
  const back = await ask({ contact_ids: [CT_GONE] });
  ok('…and once they opt back in they are asked: their month was never spent', back.body?.data?.sent === 1 && emails.length === 2, JSON.stringify(back.body));
}

// ═══ the store can't be read ═══
{
  world([]);
  db.fail.add('suppressed_emails');
  ok('a store that can’t be read never refuses here (the send still checks)', (await RV.reviewAskRefused(SITE, 'x@client.example')) === false);
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ OPTED-OUT REVIEW ASKS, ITEM 638: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
