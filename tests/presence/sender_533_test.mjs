// ── Builder item 533: a client's website emails in its own name, its replies go to it, and the month is counted ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sender_533_test.mjs
// Every client site's email went out from the studio's own address with one reputation and one
// monthly allowance, and a client's customer who replied could reach the platform's mailbox.
// Part A: which sites are a studio's clients. B: the address a send goes out from (a sending
// address kept for clients' websites, used only once the email service shows it verified).
// C: the one send point drives all of it, with the reply-to and the count. D: the month against
// the plan, for Health. E: Settings' sending line. F: the database change.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const STUDIO = '53300000-0000-4000-8000-0000000000aa';
const SALON = '53300000-0000-4000-8000-0000000000bb';
const BAKERY = '53300000-0000-4000-8000-0000000000cc';
const OWNER = '53300000-0000-4000-8000-0000000000dd';
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('PLATFORM_REPLY_TO', 'studio-owner@example.com');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.delete('RESEND_INBOUND_DOMAIN');
Deno.env.delete('CLIENT_EMAIL_FROM');
const db = installFakePostgrest();
const fake = globalThis.fetch;
const mail = [], counts = [];
let domains = [{ name: 'example.com', status: 'verified' }, { name: 'sites.example.com', status: 'verified' }];
let domainsDown = false, countDown = false;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: `e${mail.length}` }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.resend.com/domains')) return domainsDown ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ data: domains }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/rest/v1/rpc/presence_email_count')) { if (countDown) throw new TypeError('down'); counts.push(JSON.parse(String(init.body)).p_kind); return new Response('', { status: 204 }); }
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const { isClientSite, senderKind, sendingAddressFor, forgetClientSites, clientFromAddress } = await import(`${P}/lib/sender.ts`);
const { forgetProviderDomains, handleEmailSending } = await import(`${P}/routes/email_sending.ts`);
const { sendEmail, replyToForSend } = await import(`${P}/commerce/account.ts`);
const { loadEmailBrand } = await import(`${P}/lib/email_brand.ts`);
const { readEmailMonth, emailMonthWords, emailMonthAllowance, handleEmailMonth, EMAIL_MONTH_WARN } = await import(`${P}/lib/email_month.ts`);

const seed = () => {
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: null }, { id: SALON, client_id: OWNER }, { id: BAKERY, client_id: null }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Example Studio Co', email: 'studio@example.com' }, { site_id: SALON, business_name: 'Bella’s Salon', email: 'hello@bellas.example' }, { site_id: BAKERY, business_name: 'Corner Bakery', email: '' }],
    clients: [{ id: OWNER, email: 'owner@bellas.example' }],
    presence_service_links: [{ agency_site_id: STUDIO, customer_site_id: SALON, status: 'active' }],
    presence_agency_clients: [{ agency_id: 'a1', site_id: BAKERY, status: 'active' }],
    presence_settings: [], presence_locations: [], suppressed_emails: [], presence_email_months: [],
  });
  mail.length = 0; counts.length = 0; domainsDown = false; countDown = false;
  forgetClientSites(); forgetProviderDomains();
  Deno.env.delete('CLIENT_EMAIL_FROM');
};

// ═══ A · which sites are a studio's clients ═══
{
  seed();
  ok('a site on a studio’s list of sites is a client’s', await isClientSite(BAKERY) === true);
  ok('the customer side of a service link is a client’s', await isClientSite(SALON) === true);
  ok('the studio’s own site is not', await isClientSite(STUDIO) === false);
  ok('nothing that isn’t a site id is', await isClientSite('') === false && await isClientSite('nope') === false);
  ok('mail not in a business’s name is the platform’s', await senderKind(SALON, false) === 'platform' && await senderKind(null, true) === 'platform');
  ok('a business’s mail is the studio’s or a client’s', await senderKind(STUDIO, true) === 'studio' && await senderKind(SALON, true) === 'client');
  seed();
  db.fail.add('presence_agency_clients');
  ok('when it can’t be read, the mail keeps the studio’s address (it always works), and it is never taken for a yes', await senderKind(BAKERY, true) === 'studio' && await isClientSite(BAKERY) === null);
  db.fail.delete('presence_agency_clients');
  ok('…and the answer isn’t kept, so the next send asks again', await isClientSite(BAKERY) === true);
}

// ═══ B · the address a send goes out from ═══
{
  seed();
  ok('no clients’ address set: every kind sends from the studio’s', (await sendingAddressFor('client', 'hello@example.com')).address === 'hello@example.com' && clientFromAddress() === '');
  Deno.env.set('CLIENT_EMAIL_FROM', 'Clients <hello@sites.example.com>');
  ok('set and verified: a client’s mail uses it', (await sendingAddressFor('client', 'hello@example.com')).address === 'hello@sites.example.com');
  ok('…the studio’s own mail and the platform’s never do', (await sendingAddressFor('studio', 'hello@example.com')).address === 'hello@example.com' && (await sendingAddressFor('platform', 'hello@example.com')).address === 'hello@example.com');
  forgetProviderDomains(); domains = [{ name: 'example.com', status: 'verified' }, { name: 'sites.example.com', status: 'pending' }];
  const pending = await sendingAddressFor('client', 'hello@example.com');
  ok('set but not verified yet: the studio’s address, and it says why', pending.address === 'hello@example.com' && pending.state === 'client_not_verified');
  forgetProviderDomains(); domainsDown = true;
  const unsure = await sendingAddressFor('client', 'hello@example.com');
  ok('the email service can’t be asked: the studio’s address (setting it early never stops an email)', unsure.address === 'hello@example.com' && unsure.state === 'client_unknown');
  domains = [{ name: 'example.com', status: 'verified' }, { name: 'sites.example.com', status: 'verified' }];
}

// ═══ C · the one send point ═══
{
  seed();
  const salon = await loadEmailBrand(SALON), studio = await loadEmailBrand(STUDIO), bakery = await loadEmailBrand(BAKERY);
  await sendEmail('pat@customer.example', 'Your booking', '<p>Booked</p>', salon, { critical: true, asBusiness: true });
  ok('a client business’s mail is in its own name, from the studio’s address while no clients’ address is set', mail[0].from === '"Bella’s Salon" <hello@example.com>', mail[0].from);
  ok('its replies go to the business’s own address, never the platform’s mailbox', mail[0].reply_to === 'hello@bellas.example', mail[0].reply_to);
  ok('…and the email is counted as a client website’s', counts[0] === 'client');
  Deno.env.set('CLIENT_EMAIL_FROM', 'hello@sites.example.com');
  await sendEmail('pat@customer.example', 'Spring update', '<p>Hi</p>', salon, { asBusiness: true, siteId: SALON });
  ok('with the clients’ address set and verified, a client’s mail goes out from it, still in its own name', mail[1].from === '"Bella’s Salon" <hello@sites.example.com>', mail[1].from);
  await sendEmail('client@bellas.example', 'Your invoice', '<p>Due</p>', studio, { critical: true, asBusiness: true, siteId: STUDIO });
  ok('the studio’s own invoices keep the studio’s address', mail[2].from === '"Example Studio Co" <hello@example.com>' && counts[2] === 'studio', mail[2].from);
  await sendEmail('owner@bellas.example', 'New booking', '<p>New</p>', salon, { critical: true });
  ok('an alert to an owner stays the platform’s, with the platform’s reply-to', mail[3].from === 'Example Studio <hello@example.com>' && mail[3].reply_to === 'studio-owner@example.com' && counts[3] === 'platform');
  await sendEmail('pat@customer.example', 'Your review', '<p>Thanks</p>', salon, { asBusiness: true, replyTo: 'front-desk@bellas.example' });
  ok('a reply-to the caller gives still wins', mail[4].reply_to === 'front-desk@bellas.example');
  await sendEmail('pat@customer.example', 'Fresh bread', '<p>Hi</p>', bakery, { asBusiness: true, siteId: BAKERY });
  ok('a business with no email anywhere falls back to the platform’s reply-to (nothing better exists)', mail[5].reply_to === 'studio-owner@example.com' && mail[5].from === '"Corner Bakery" <hello@sites.example.com>');
  ok('replyToForSend leaves the platform’s mail alone', (await replyToForSend({}, null)) === 'studio-owner@example.com' && (await replyToForSend({}, SALON)) === 'hello@bellas.example');
  // a refused send isn't counted; a count that fails never stops a send
  seed();
  db.tables.suppressed_emails.push({ email: 'gone@customer.example', reason: 'bounce', scope: 'all' });
  await sendEmail('gone@customer.example', 'x', '<p>x</p>', salon, { critical: true, asBusiness: true });
  ok('an email the list stops is neither sent nor counted', mail.length === 0 && counts.length === 0);
  countDown = true;
  const sent = await sendEmail('pat@customer.example', 'x', '<p>x</p>', salon, { critical: true, asBusiness: true });
  ok('a count that can’t be made never stops the email', sent === true && mail.length === 1);
}

// ═══ D · the month against the plan, for Health ═══
{
  seed();
  ok('no row yet this month: nothing sent', JSON.stringify(await readEmailMonth('2026-12-03T10:00:00Z')) === JSON.stringify({ sent: 0, client: 0, allowance: 50000 }));
  db.tables.presence_email_months.push({ month: '2026-12-01', platform_sent: 120, studio_sent: 380, client_sent: 1500 });
  const m = await readEmailMonth('2026-12-03T10:00:00Z');
  ok('this month’s row, summed, with the clients’ share', m.sent === 2000 && m.client === 1500 && m.allowance === 50000);
  ok('another month’s row is not this month', (await readEmailMonth('2027-01-02T10:00:00Z')).sent === 0);
  db.fail.add('presence_email_months');
  ok('a count that can’t be read says so (null), never 0', await readEmailMonth('2026-12-03T10:00:00Z') === null);
  db.fail.delete('presence_email_months');
  const calm = emailMonthWords({ sent: 2000, client: 1500, allowance: 50000 });
  ok('well under the plan: OK, in plain words', calm.state === 'ok' && calm.words.startsWith('2,000 emails this month, 1,500 of them from clients’ websites, of the 50,000 a month the email plan allows.'));
  ok('…and it says what isn’t counted', /the sign-in service’s own emails aren’t in it/.test(calm.words));
  const near = emailMonthWords({ sent: 41000, client: 30000, allowance: 50000 });
  ok(`at ${EMAIL_MONTH_WARN * 100}% it asks for a look, and says what happens at the end`, near.state === 'attention' && /That is 82% of it: when it runs out, email stops for everyone, sign-in codes and invoices too, unless pay-as-you-go is switched on/.test(near.words));
  ok('used up says so', /The allowance is used up/.test(emailMonthWords({ sent: 50000, client: 0, allowance: 50000 }).words));
  ok('not counted is not known, never OK', emailMonthWords(null).state === 'unknown');
  Deno.env.set('EMAIL_MONTH_ALLOWANCE', '100000');
  ok('the allowance follows EMAIL_MONTH_ALLOWANCE when the plan changes', emailMonthAllowance() === 100000);
  Deno.env.delete('EMAIL_MONTH_ALLOWANCE');
  const page = await (await handleEmailMonth({}, '2026-12-03T10:00:00Z')).json();
  ok('Health’s card reads the month, its state and its words', page.data.month.sent === 2000 && page.data.state === 'ok' && typeof page.data.words === 'string');
}

// ═══ E · Settings says where clients’ websites send from ═══
{
  seed();
  const off = (await (await handleEmailSending({})).json()).data;
  ok('no clients’ address set: Settings hears none', off.sites_from === null && off.sites_sending === null && off.from === 'hello@example.com');
  Deno.env.set('CLIENT_EMAIL_FROM', 'hello@sites.example.com');
  forgetProviderDomains();
  const on = (await (await handleEmailSending({})).json()).data;
  ok('set: Settings hears the address and whether it is verified', on.sites_from === 'hello@sites.example.com' && on.sites_sending === 'verified');
  Deno.env.delete('CLIENT_EMAIL_FROM');
}

// ═══ F · the database change (its text is the contract) ═══
{
  const read = (p) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
  for (const [name, sql] of [['migration', read('supabase/migrations/0332_email_month_count.sql')], ['apply pack', read('docs/presence/APPLY-0332-prod.sql')]]) {
    ok(`${name}: one row a month, a count for each kind`, /create table if not exists public\.presence_email_months \(\s*month date primary key,\s*platform_sent integer not null default 0/.test(sql) && /client_sent integer not null default 0/.test(sql));
    ok(`${name}: only the server’s key may read it or count`, /revoke all on table public\.presence_email_months from anon, authenticated, public;/.test(sql) && /revoke all on function public\.presence_email_count\(text\) from public, anon, authenticated;/.test(sql) && /grant execute on function public\.presence_email_count\(text\) to service_role;/.test(sql));
    ok(`${name}: an unknown kind counts nothing`, /if p_kind is null or p_kind not in \('platform', 'studio', 'client'\) then return; end if;/.test(sql));
    ok(`${name}: it writes its number down`, /select public\.presence_ledger_note\(332, 'email_month_count'\);\s*$/.test(sql));
  }
}

const passed = results.filter(Boolean).length;
console.log(`\n════ CLIENTS' WEBSITES' EMAIL (builder item 533): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
