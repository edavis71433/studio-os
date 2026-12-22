// ── Builder item 373: what each client costs, beside what they pay ──────────────────────
// Usage stopped at publishes and storage; AI, map scans and emails were known elsewhere, and
// nothing set the cost beside the client's retainer. GET /agency/usage now carries, per client,
// the month's publishes, AI (tokens, the monthly AI check, portal questions), map scans and
// emails (counted per website from migration 0437), their sum, and the retainer from the
// studio's active recurring invoice, as a month. Fake names only.
//
//   deno run --allow-read --allow-env --allow-net tests/presence/client_cost_373_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ users: { 'jwt-eric': { id: 'u-eric', email: 'owner@studio.example' } } });
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const U = await import('../../supabase/functions/presence/agency/usage.ts');
const { foldCosts, handleUsage, EMAIL_CENTS_EACH } = U;

// ═══ 1. the pure fold ═══
{
  const usage = {
    s1: { publishes: 3, cost_cents: 30, asks: { count: 2, cost_cents: 2 } },
    s2: { publishes: null, cost_cents: 0, publishes_why: 'hosted_elsewhere' },
  };
  const c = foldCosts({
    sites: [{ id: 's1', client_id: 'c1' }, { id: 's2', client_id: 'c2' }],
    usage,
    ai: [{ client_id: 'c1', input_tokens: 1_000_000, output_tokens: 100_000 }],   // 10 + 5 cents, at the small model's price (item 874; it was the sales AI's, 300)
    checks: [{ site_id: 's1', cost_usd: 0.42 }],
    scans: [{ site_id: 's1', cost_usd: 0.9 }, { site_id: 's1', cost_usd: 0.1 }],
    emails: [{ site_id: 's1', sent: 250 }], emailsReady: true,
    deals: [{ id: 'd1', converted_site_id: 's1' }, { id: 'd2', converted_site_id: 's2' }],
    recurring: [{ deal_id: 'd1', amount_cents: 30000, every: 'month', currency: 'usd' }, { deal_id: 'd2', amount_cents: 120000, every: 'year', currency: 'usd' }],
  });
  const a = c.get('s1');
  ok('AI: the tokens, the monthly AI check and the portal questions', a.ai.cents === 15 + 42 + 2, JSON.stringify(a.ai));
  ok('map scans: each one, at Google’s charge', a.scans.count === 2 && a.scans.cents === 100);
  ok(`emails: counted for the website, about ${EMAIL_CENTS_EACH} cents each`, a.emails.count === 250 && a.emails.cents === 10 && a.emails_why === null);
  ok('the total is every part, publishes included', a.total_cents === 30 + 59 + 100 + 10, String(a.total_cents));
  ok('the retainer beside it, as a month', a.retainer.monthly_cents === 30000 && a.retainer.currency === 'usd');
  const b = c.get('s2');
  ok('a yearly retainer is a twelfth a month; a site on its own host costs no publishes', b.retainer.monthly_cents === 10000 && b.publishes_cents === 0 && b.scans.count === 0 && b.emails.count === 0);
  const before = foldCosts({ sites: [{ id: 's1', client_id: 'c1' }], usage, ai: null, checks: null, scans: null, emails: null, emailsReady: false, deals: [], recurring: [] });
  ok('before 0437 the emails say they aren’t counted yet; a read that failed is null, never a zero', before.get('s1').emails === null && before.get('s1').emails_why === 'not_ready' && before.get('s1').ai === null && before.get('s1').scans === null && before.get('s1').retainer === null);
  ok('…and the total is what could be counted', before.get('s1').total_cents === 30);
}

// ═══ 2. the route, against the database ═══
{
  const AG = 'aaaaaaaa-0000-4000-8000-000000000001';
  const S1 = '11111111-1111-4111-8111-111111111111', S2 = '22222222-2222-4222-8222-222222222222', OTHER = '33333333-3333-4333-8333-333333333333';
  const C1 = 'c1c1c1c1-0000-4000-8000-000000000001', C2 = 'c2c2c2c2-0000-4000-8000-000000000002';
  const D1 = 'd1d1d1d1-0000-4000-8000-000000000001', D9 = 'd9d9d9d9-0000-4000-8000-000000000009';
  db.reset({
    presence_agency_clients: [{ agency_id: AG, site_id: S1, status: 'active' }, { agency_id: AG, site_id: S2, status: 'active' }, { agency_id: 'someone-else', site_id: OTHER, status: 'active' }],
    presence_sites: [{ id: S1, client_id: C1, edition: 'presence', status: 'live', last_published_at: '2026-11-09T09:00:00Z' }, { id: S2, client_id: C2, edition: 'monitor', status: 'ready', last_published_at: null }, { id: OTHER, client_id: 'c3', edition: 'presence', status: 'live' }],
    presence_publishes: [{ site_id: S1, kind: 'publish', status: 'live', netlify_deploy_id: 'd1', unchanged: false, created_at: '2026-11-09T09:00:00Z' }],
    presence_ai_usage: [{ client_id: C1, period: '2026-11', input_tokens: 500_000, output_tokens: 50_000 }, { client_id: C1, period: '2026-10', input_tokens: 9_000_000, output_tokens: 0 }],
    presence_ai_checks: [{ site_id: S1, month: '2026-11', cost_usd: 0.42 }],
    presence_rank_grid_scans: [{ site_id: S1, scanned_at: '2026-11-28T15:00:00Z', cost_usd: 1.6 }, { site_id: S1, scanned_at: '2026-10-28T15:00:00Z', cost_usd: 1.6 }],
    presence_email_site_months: [{ site_id: S1, month: '2026-11-01', sent: 40 }, { site_id: S2, month: '2026-11-01', sent: 12 }],
    presence_deals: [{ id: D1, site_id: 'studio-site', converted_site_id: S1 }],
    presence_recurring_invoices: [{ deal_id: D1, amount_cents: 25000, every: 'month', currency: 'usd', status: 'active', deleted_at: null }, { deal_id: D9, amount_cents: 99999, every: 'month', currency: 'usd', status: 'active', deleted_at: null }],
  });
  const member = { agency_id: AG, role: 'owner', user_id: 'u-eric', email: 'owner@studio.example' };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.startsWith('/rest/v1/rpc/')) return new Response(JSON.stringify([]), { status: 200 });
    return real(url, init);
  };
  const body = await (await quiet(() => handleUsage(new Request('http://x/agency/usage'), '/agency/usage', 'GET', member, {}, '2026-11-30T15:00:00Z'))).json();
  const d1 = body.data[S1]?.cost, d2 = body.data[S2]?.cost;
  ok('route: each client carries its cost for the month', !!d1 && !!d2 && !body.data[OTHER], JSON.stringify(body.data[S1]));
  ok('route: AI is this month’s tokens and AI check, never last month’s', d1.ai.cents === 7.5 + 42, JSON.stringify(d1.ai));
  ok('route: this month’s map scan only, and the emails sent for the site', d1.scans.count === 1 && d1.scans.cents === 160 && d1.emails.count === 40, JSON.stringify(d1));
  ok('route: the retainer from the studio’s recurring invoice for this client', d1.retainer && d1.retainer.monthly_cents === 25000 && d2.retainer === null);
  ok('route: the month’s total beside every retainer', body.cost_totals.retainer_cents === 25000 && body.cost_totals.cost_cents === Math.round((d1.total_cents + d2.total_cents) * 1000) / 1000, JSON.stringify(body.cost_totals));

  // before 0437: the per-website count isn't there yet
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname === '/rest/v1/presence_email_site_months') return new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find the table' }), { status: 404 });
    if (u.pathname.startsWith('/rest/v1/rpc/')) return new Response(JSON.stringify([]), { status: 200 });
    return real(url, init);
  };
  const before = await (await quiet(() => handleUsage(new Request('http://x/agency/usage'), '/agency/usage', 'GET', member, {}, '2026-11-30T15:00:00Z'))).json();
  globalThis.fetch = real;
  ok('before 0437: the emails say they aren’t counted per client yet, never a zero', before.data[S1].cost.emails === null && before.data[S1].cost.emails_why === 'not_ready');
}

// ═══ 3. each email is counted for its website too ═══
{
  const SITE_X = '11111111-1111-4111-8111-111111111111';
  Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('EMAIL_FROM', 'Example Studio <hello@studio.example>');
  Deno.env.set('PLATFORM_REPLY_TO', 'owner@studio.example'); Deno.env.set('APP_URL', 'https://app.studio.example');
  Deno.env.delete('RESEND_INBOUND_DOMAIN'); Deno.env.delete('CLIENT_EMAIL_FROM');
  const calls = [], sent = [];
  const real = globalThis.fetch;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.resend.com/emails')) { sent.push(1); return reply({ id: 'e' + sent.length }); }
    if (u.startsWith('https://api.resend.com/domains')) return reply({ data: [] });
    if (/\/rest\/v1\/rpc\/presence_(site_)?email_count$/.test(new URL(u).pathname)) { calls.push({ fn: new URL(u).pathname.split('/').pop(), body: JSON.parse(String(init.body || '{}')) }); return new Response('', { status: 204 }); }
    return real(url, init);
  };
  const { sendEmail } = await import('../../supabase/functions/presence/commerce/account.ts');
  const one = await quiet(() => sendEmail('someone@customer.example', 'Your booking', '<p>See you soon.</p>', undefined, { siteId: SITE_X }));
  const site = calls.filter((c) => c.fn === 'presence_site_email_count');
  ok('the one sender counts the month, and the website it sent for', one === true && sent.length === 1 && calls.filter((c) => c.fn === 'presence_email_count').length === 1 && site.length === 1 && site[0].body.p_site === SITE_X, JSON.stringify(calls));
  calls.length = 0;
  await quiet(() => sendEmail('owner@studio.example', 'A platform notice', '<p>Hello.</p>'));
  ok('…and an email for no website counts the month only', calls.length === 1 && calls[0].fn === 'presence_email_count', JSON.stringify(calls));
  globalThis.fetch = real;
  // the database change: the text is the contract (text_checks_allowed.json allows this one)
  const apply = Deno.readTextFileSync(new URL('../../docs/presence/APPLY-0437-prod.sql', import.meta.url));
  ok('APPLY-0437: row rules on, only the server may count, and the ledger note', /enable row level security/.test(apply) && /revoke all on public\.presence_email_site_months from anon, authenticated;/.test(apply) && /grant execute on function public\.presence_site_email_count\(uuid\) to service_role;/.test(apply) && /select public\.presence_ledger_note\(437, 'email_site_months'\);\s*$/.test(apply) && /Covers: supabase\/migrations\/0437_email_site_months\.sql/.test(apply));
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ COST PER CLIENT, ITEM 373: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
