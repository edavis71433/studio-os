// ── Builder item 531: a full mailing address at the foot of marketing email, and no update without one ──
//   deno run --allow-read --allow-env --allow-net tests/presence/mailing_531_test.mjs
// The law on commercial email asks each one for a valid physical postal address. The platform's
// line was a town, a business that travels kept no street address, and nothing stopped Send an
// update without one. Part A is pure, B finds the address (the business's own, its full Business
// details, its studio's, the platform's), C puts it at the foot of the email, D is Settings'
// field, E is Send an update refusing without one, F the database change.
// The addresses here are made up for the test.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const STUDIO = '53100000-0000-4000-8000-0000000000aa';
const SALON = '53100000-0000-4000-8000-0000000000bb';
const VAN = '53100000-0000-4000-8000-0000000000cc';      // a business that goes to its customers: no street address
const ALONE = '53100000-0000-4000-8000-0000000000dd';    // no studio, no address
const BOX = 'PO Box 100, Testville, CA 90000';
const STREET = { address_line1: '12 Example Street', address_line2: '', city: 'Testville', region: 'CA', postal_code: '90001' };
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('APP_URL', 'https://app.example');
Deno.env.delete('PLATFORM_POSTAL_ADDRESS');
const db = installFakePostgrest({ unique: { presence_settings: [['site_id']] } });
const fake = globalThis.fetch;
const mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: `e${mail.length}` }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.resend.com/domains')) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const M = await import(`${P}/lib/mailing_address.ts`);
const { platformPostalLine, platformPostalAddress, PLATFORM_POSTAL_TOWN } = await import('../../supabase/functions/_shared/postal.ts');
const { emailFooterHtml, emailFooterText, loadEmailBrand } = await import(`${P}/lib/email_brand.ts`);
const { sendEmail } = await import(`${P}/commerce/account.ts`);
const { handleSettings } = await import(`${P}/routes/content.ts`);
const { svc } = await import(`${P}/lib/db.ts`);
const { handleBroadcastSend, handleBroadcastGet } = await import(`${P}/routes/broadcasts.ts`);
const { dispatchBroadcast, runScheduledBroadcasts, NoMailingError } = await import(`${P}/lib/broadcast.ts`);

const seed = (over = {}) => {
  db.reset({
    presence_sites: [{ id: STUDIO, client_id: null }, { id: SALON, client_id: null }, { id: VAN, client_id: null }, { id: ALONE, client_id: null }],
    presence_identity: [{ site_id: STUDIO, business_name: 'Example Studio Co' }, { site_id: SALON, business_name: 'Bella’s Salon' }, { site_id: VAN, business_name: 'Mobile Pet Groomers' }, { site_id: ALONE, business_name: 'Corner Shop' }],
    presence_settings: [{ site_id: STUDIO, mailing_address: BOX }],
    presence_locations: [{ site_id: SALON, ...STREET }, { site_id: VAN, city: 'Testville', region: 'CA' }],
    presence_service_links: [{ agency_site_id: STUDIO, customer_site_id: VAN, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
    presence_agency_clients: [], suppressed_emails: [], presence_email_months: [],
    ...over,
  });
  mail.length = 0; M.forgetMailing(); Deno.env.delete('PLATFORM_POSTAL_ADDRESS');
};

// ═══ A · pure ═══
{
  ok('a typed address becomes one line', M.cleanMailing('PO Box 100\nTestville, CA 90000') === 'PO Box 100, Testville, CA 90000');
  ok('a street or box with a ZIP is a full address', M.mailingLooksFull(BOX) && M.mailingLooksFull('12 Example Street, Testville, CA 90001') && M.mailingLooksFull('12 Example St, Testville CA 90001-1234'));
  ok('a town alone is not, with or without a ZIP', !M.mailingLooksFull('Testville, CA') && !M.mailingLooksFull('Testville, CA 90000') && !M.mailingLooksFull(''));
  ok('Business details: a street, the town, the state and the ZIP make a full address', M.fullPostal(STREET) === '12 Example Street, Testville, CA 90001');
  ok('…a town and a state don’t (the old footer showed just that)', M.fullPostal({ city: 'Testville', region: 'CA' }) === '' && M.fullPostal(null) === '');
  ok('the platform’s line is the town until its full address is set', platformPostalLine() === PLATFORM_POSTAL_TOWN && platformPostalAddress() === '');
  Deno.env.set('PLATFORM_POSTAL_ADDRESS', 'Example Studio LLC, PO Box 200, Testville, CA 90000');
  ok('…and its full address once it is', platformPostalLine() === 'Example Studio LLC, PO Box 200, Testville, CA 90000');
  Deno.env.delete('PLATFORM_POSTAL_ADDRESS');
}

// ═══ B · whose address goes at the foot ═══
{
  seed();
  ok('the business’s own mailing address first', JSON.stringify(await M.mailingAddressOf(STUDIO)) === JSON.stringify({ line: BOX, from: 'own', via: '' }));
  const salon = await M.mailingAddressOf(SALON);
  ok('else its full Business details address', salon.from === 'business' && salon.line === '12 Example Street, Testville, CA 90001');
  const van = await M.mailingAddressOf(VAN);
  ok('a business with only a town: its studio’s, named as theirs', van.from === 'studio' && van.line === BOX && van.via === 'Example Studio Co', JSON.stringify(van));
  ok('no studio and no address anywhere: none', (await M.mailingAddressOf(ALONE)).from === 'none');
  M.forgetMailing(); Deno.env.set('PLATFORM_POSTAL_ADDRESS', 'Example Studio LLC, PO Box 200, Testville, CA 90000');
  ok('…unless the platform’s full address is set', (await M.mailingAddressOf(ALONE)).from === 'platform');
  Deno.env.delete('PLATFORM_POSTAL_ADDRESS');
  seed({ presence_settings: [{ site_id: STUDIO, mailing_address: 'Testville, CA' }] });
  ok('a saved line that is only a town doesn’t count', (await M.mailingAddressOf(VAN)).from === 'none');
  seed(); db.fail.add('presence_locations');
  ok('a read that fails is unsure (null), never none', await M.mailingAddressOf(SALON) === null);
  db.fail.delete('presence_locations');
  seed();
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => String(url).includes('/presence_settings') ? Promise.resolve(new Response(JSON.stringify({ code: '42703', message: 'column presence_settings.mailing_address does not exist' }), { status: 400 })) : real(url, init);
  const before = await M.mailingAddressOf(SALON);
  globalThis.fetch = real;
  ok('before the database change: Business details still count', before && before.from === 'business');
}

// ═══ C · the foot of the email ═══
{
  const SAL = { name: 'Bella’s Salon', accent: '#8c3b2e', accentDark: '#6e2e24', address: '12 Example Street, Testville, CA 90001', siteId: SALON };
  const own = emailFooterHtml(SAL, { asBusiness: true, unsubscribeUrl: 'https://app.example/u', mailing: { line: '12 Example Street, Testville, CA 90001', from: 'business', via: '' } });
  ok('the business’s own address beside its name', /Bella’s Salon<\/strong> · 12 Example Street, Testville, CA 90001<br>/.test(own) && /Unsubscribe/.test(own));
  const VANB = { name: 'Mobile Pet Groomers', accent: '#336699', accentDark: '#224466', address: 'Testville, CA', siteId: VAN };
  const st = emailFooterHtml(VANB, { asBusiness: true, unsubscribeUrl: 'https://app.example/u', mailing: { line: BOX, from: 'studio', via: 'Example Studio Co' } });
  ok('the studio’s address, said as the studio’s', /Mobile Pet Groomers<\/strong><br>Sent through Example Studio Co · PO Box 100, Testville, CA 90000<br>/.test(st), st);
  const txt = emailFooterText(VANB, { asBusiness: true, unsubscribeUrl: 'https://app.example/u', mailing: { line: BOX, from: 'studio', via: 'Example Studio Co' } });
  ok('…and the same in plain text, without the Unsubscribe line', txt === 'Mobile Pet Groomers\nSent through Example Studio Co · PO Box 100, Testville, CA 90000');
  const pl = emailFooterHtml(VANB, { asBusiness: true, unsubscribeUrl: 'https://app.example/u', mailing: { line: 'Example Studio LLC, PO Box 200, Testville, CA 90000', from: 'platform', via: '' } });
  ok('the platform’s full address when nothing nearer exists', /Sent through Example Studio LLC, PO Box 200, Testville, CA 90000/.test(pl));
  ok('mail that always arrives keeps its footer as before', emailFooterHtml(SAL, { asBusiness: true }) === '<strong style="color:#6b6478;font-weight:600">Bella’s Salon</strong> · 12 Example Street, Testville, CA 90001');
  Deno.env.set('PLATFORM_POSTAL_ADDRESS', 'Example Studio LLC, PO Box 200, Testville, CA 90000');
  ok('the platform’s own mail ends with its full address once it is set', emailFooterHtml(SAL, {}) === 'Sent by Bella’s Salon.<br>Example Studio LLC, PO Box 200, Testville, CA 90000');
  Deno.env.delete('PLATFORM_POSTAL_ADDRESS');
  // the one send point finds it and puts it in both parts
  seed();
  const brand = await loadEmailBrand(VAN);
  await sendEmail('pat@customer.example', 'Spring update', '<p>Hi</p>', brand, { asBusiness: true, siteId: VAN });
  ok('an update from a business that travels carries its studio’s address, in the HTML', mail[0].html.includes('Sent through Example Studio Co · PO Box 100, Testville, CA 90000'), mail[0].html.slice(-600));
  ok('…and in the text part, before the Unsubscribe line', /\n\nMobile Pet Groomers\nSent through Example Studio Co · PO Box 100, Testville, CA 90000\n\nUnsubscribe: https:\/\/app\.example\/unsubscribe\.html\?/.test(mail[0].text), mail[0].text);
  await sendEmail('pat@customer.example', 'Your booking', '<p>Booked</p>', brand, { critical: true, asBusiness: true });
  ok('a booking confirmation (always arrives) is unchanged: no unsubscribe, no extra lines', !/Sent through/.test(mail[1].html) && !/Unsubscribe/.test(mail[1].text));
}

// ═══ D · Settings: the field ═══
{
  seed({ presence_settings: [{ site_id: SALON }] });
  const site = { id: SALON, client_id: null }, who = { kind: 'client', userId: 'u1', email: 'owner@salon.example', role: 'owner', jwt: 'jwt', tenantId: null, requestId: 't' };
  const put = async (v) => { const r = await handleSettings(new Request('https://x/settings', { method: 'PUT', body: JSON.stringify({ mailing_address: v }) }), svc, site, who, {}); return { status: r.status, body: await r.json().catch(() => null) }; };
  const town = await put('Testville, CA');
  ok('a town alone is refused, in plain words', town.status === 422 && JSON.stringify(town.body).includes('Add the street address or P.O. box, with the town, state and ZIP.'), JSON.stringify(town));
  const good = await put('PO Box 100\nTestville, CA 90000');
  ok('a full one is saved, on one line', good.status === 200 && db.tables.presence_settings.find((r) => r.site_id === SALON)?.mailing_address === BOX, JSON.stringify(good.body));
  const cleared = await put('');
  ok('an empty box clears it', cleared.status === 200 && db.tables.presence_settings.find((r) => r.site_id === SALON)?.mailing_address === null);
}

// ═══ E · Send an update needs an address ═══
{
  const BC = '53100000-0000-4000-8000-0000000000ee';
  const draft = (site) => ({ id: BC, site_id: site, subject: 'Spring news', body: 'Hi there', audience: 'contacts', status: 'draft' });
  const who = { kind: 'client', userId: 'u1', email: 'owner@example.com', role: 'owner' };
  seed({ presence_broadcasts: [draft(ALONE)], presence_contacts: [{ id: 'c1', site_id: ALONE, email: 'pat@customer.example', name: 'Pat', deleted_at: null }], presence_broadcast_sends: [] });
  const refused = await handleBroadcastSend(new Request('https://x/send', { method: 'POST', body: '{}' }), { id: ALONE }, who, BC, {});
  const said = await refused.json();
  ok('no address anywhere: Send is refused, saying where to add one', refused.status === 409 && said.error === 'no_mailing_address' && /It goes in Settings, under “Mailing address for emails”\./.test(said.message) && !/Studio profile/.test(said.message));
  const later = await handleBroadcastSend(new Request('https://x/send', { method: 'POST', body: JSON.stringify({ scheduled_at: '2099-01-01T10:00:00Z' }) }), { id: ALONE }, who, BC, {});
  ok('…and so is Schedule, and nothing went out', later.status === 409 && mail.length === 0 && db.tables.presence_broadcasts[0].status === 'draft');
  const pv = (await (await handleBroadcastGet({ id: ALONE }, BC, {})).json()).data;
  ok('the preview says there is no address', pv.mailing && pv.mailing.ok === false && pv.mailing.from === 'none');
  seed({ presence_broadcasts: [draft(SALON)], presence_contacts: [{ id: 'c1', site_id: SALON, email: 'pat@customer.example', name: 'Pat', deleted_at: null }], presence_broadcast_sends: [] });
  const pv2 = (await (await handleBroadcastGet({ id: SALON }, BC, {})).json()).data;
  ok('with one, the preview shows what goes at the foot', pv2.mailing.ok === true && pv2.mailing.line === '12 Example Street, Testville, CA 90001');
  const went = await handleBroadcastSend(new Request('https://x/send', { method: 'POST', body: '{}' }), { id: SALON }, who, BC, {});
  ok('…and the update goes, with it at the foot', went.status === 200 && mail.length === 1 && mail[0].html.includes('Bella’s Salon</strong> · 12 Example Street, Testville, CA 90001'), String(went.status));
  // sales item 304: Preview & send says it is exactly what lands in their inbox, so its foot is the sent one
  const footOf = (html) => { const m = /border-top:1px solid #eee9e0;[^"]*">([\s\S]*?)<\/td><\/tr>\s*<\/table>/.exec(String(html || '')); return m ? m[1].replace(/href="[^"]*"/g, 'href=""') : ''; };
  const pvFoot = footOf(pv2.preview_html), sentFoot = footOf(mail[0].html);
  ok('sales item 304: the preview’s foot is the sent email’s, word for word: the business, its mailing address, the Unsubscribe line', !!pvFoot && pvFoot === sentFoot && pvFoot.includes('12 Example Street, Testville, CA 90001') && /Unsubscribe/.test(pvFoot), `${pvFoot} ≠ ${sentFoot}`);
  seed({ presence_broadcasts: [draft(SALON)] }); db.fail.add('presence_locations');
  const unsure = await handleBroadcastSend(new Request('https://x/send', { method: 'POST', body: '{}' }), { id: SALON }, who, BC, {});
  db.fail.delete('presence_locations');
  ok('an address that can’t be checked: nothing goes, try again', unsure.status === 503 && (await unsure.json()).error === 'mailing_unchecked');
  // a scheduled update whose address went away waits; it isn't a failure
  let threw = null;
  try { await dispatchBroadcast(draft(ALONE), { resolveFn: async () => ({ recipients: [{ email: 'pat@customer.example', firstName: 'Pat' }], suppressed: 0, audience: 1 }), sentInLastDayFn: async () => 0, loadBrand: async () => ({ name: 'Corner Shop', accent: '#333333', accentDark: '#222222' }), sendFn: async () => true, claimFn: async () => 'inserted', mailingFn: async () => ({ line: '' }) }); } catch (e) { threw = e; }
  ok('the send itself checks too: no address, nothing goes', threw instanceof NoMailingError);
  seed({ presence_broadcasts: [{ ...draft(ALONE), status: 'scheduled', scheduled_at: '2026-11-01T10:00:00Z' }] });
  const tick = await runScheduledBroadcasts(5);
  // builder item 738: it goes back to drafts (the owner is told; see broadcast_resume_738_test), so it isn't
  // tried every 15 minutes for ever
  ok('a scheduled update with no address goes back to drafts, and doesn’t count as a failure', tick.failures === 0 && tick.dispatched === 0 && db.tables.presence_broadcasts[0].status === 'draft' && mail.length === 0, JSON.stringify(tick));
}

// ═══ F · the database change (its text is the contract) ═══
{
  const read = (p) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
  for (const [name, sql] of [['migration', read('supabase/migrations/0333_mailing_address.sql')], ['apply pack', read('docs/presence/APPLY-0333-prod.sql')]]) {
    ok(`${name}: one line of text on the site’s settings`, /alter table public\.presence_settings add column if not exists mailing_address text;/.test(sql));
    ok(`${name}: at most 200 characters`, /check \(mailing_address is null or char_length\(mailing_address\) <= 200\)/.test(sql));
    ok(`${name}: it writes its number down`, /select public\.presence_ledger_note\(333, 'mailing_address'\);\s*$/.test(sql));
  }
}

const passed = results.filter(Boolean).length;
console.log(`\n════ A MAILING ADDRESS ON MARKETING EMAIL (builder item 531): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
