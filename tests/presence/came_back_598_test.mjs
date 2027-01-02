// ── Sales item 598 and builder item 1380: an email that came back ──
//   deno run --allow-read --allow-env --allow-net tests/presence/came_back_598_test.mjs
// An invoice, a proposal or an agreement whose email bounced told nobody, and one full mailbox
// stopped all email to that person for good. Now:
//   1  the studio gets one line for each email that came back, whoever's it was, opening their record
//   2  the lists read "Came back" until an email about it goes out again
//   3  an email the mail service never sent is told too
//   4  a full mailbox is counted: three in a row rest the address for three days, then it goes again
//   5  "Try this address again" lifts a bounce, never a spam report or an unsubscribe
// Every name and address is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest({ unique: { suppressed_emails: [['email', 'scope']], email_outbox: [['id']], presence_plan_notices: [['client_id', 'kind', 'period']] } });
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
const secret = 'whsec_' + btoa('a-test-webhook-secret-1234567890');
Deno.env.set('RESEND_WEBHOOK_SECRET', secret);
const pg = globalThis.fetch;
let mail = [], onPost = null, noNotices = false, noMarks = false, noList = false;
globalThis.fetch = async (url, init = {}) => {
  if (noNotices && String(url).includes('/rest/v1/presence_plan_notices') && init.method === 'POST') return new Response('{"message":"down"}', { status: 503 });
  if (noList && /suppressed_emails\?email=/.test(String(url)) && (init.method || 'GET') === 'GET') return new Response('{"message":"down"}', { status: 503 });
  if (noMarks && /presence_plan_notices\?.*cameback/.test(String(url))) return new Response('{"message":"down"}', { status: 503 });
  if (!String(url).startsWith('https://resend.test/')) return pg(url, init);
  mail.push(JSON.parse(String(init.body)));
  if (onPost) await onPost();
  return new Response('{"id":"em_1"}', { status: 200 });
};
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(11)}${n}`;
const SITE = uuid('a'), CLIENT = uuid('b'), DEAL = uuid('d'), MARIA = uuid('c'), INV = uuid('1'), WRONG = 'maria@gmial.example', RIGHT = 'maria@gmail.example';
const T0 = Date.parse('2026-12-01T18:00:00Z');
let restore = pinClock(new Date(T0).toISOString());
const day = (n) => { restore(); restore = pinClock(new Date(T0 + n * 86_400_000).toISOString()); };

const { sendEmail } = await import('../../supabase/functions/presence/commerce/account.ts');
const { handleResendEvents } = await import('../../supabase/functions/presence/routes/email_infra.ts');
const { handleTryAddress } = await import('../../supabase/functions/presence/routes/try_address.ts');
const { noticeHrefFor } = await import('../../supabase/functions/presence/routes/workspace.ts');
const E = await import('../../supabase/functions/_shared/email_infra.ts');
const M = await import('../../supabase/functions/presence/lib/came_back_marks.ts').catch(() => ({ cameBackMarks: async () => new Set(), whatBack: () => '' })), B = M;

const fresh = () => {
  day(0); mail = []; noNotices = false;
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT }], suppressed_emails: [], presence_plan_notices: [], email_outbox: [], rate_limit_state: [],
    presence_contacts: [{ id: MARIA, site_id: SITE, name: 'Maria Lopez', email: WRONG, deleted_at: null, created_at: '2026-11-01T00:00:00Z' }],
    presence_deals: [{ id: DEAL, site_id: SITE, contact_id: MARIA, title: 'Website', deleted_at: null, updated_at: '2026-11-30T00:00:00Z' }],
    presence_invoices: [{ id: INV, site_id: SITE, deal_id: DEAL, status: 'open', amount_cents: 120000, stripe_url: 'https://pay.example/1', deleted_at: null, processing_since: null }],
    presence_proposals: [{ id: uuid('2'), site_id: SITE, deal_id: DEAL, status: 'sent', sent_at: new Date(T0).toISOString(), deleted_at: null }],
    presence_contracts: [{ id: uuid('3'), site_id: SITE, deal_id: DEAL, status: 'sent', sent_at: new Date(T0).toISOString(), deleted_at: null }],
  });
};
const event = async (type, to, data = {}) => {
  const id = 'msg_' + crypto.randomUUID(), ts = String(Math.floor(Date.now() / 1000)), payload = JSON.stringify({ type, data: { to: [to], ...data } });
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(secret.slice(6)), (c) => c.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${payload}`)))));
  return await handleResendEvents(new Request('https://fn.test/functions/v1/presence/email/events', { method: 'POST', headers: { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` }, body: payload }));
};
const GONE = { bounce: { type: 'Permanent', subType: 'General' } }, FULL = { bounce: { type: 'Transient', subType: 'MailboxFull' } };
const tagged = (m = mail.at(-1)) => ({ subject: m.subject, tags: Object.fromEntries((m.tags || []).map((t) => [t.name, t.value])) });
const invoice = (to = WRONG) => sendEmail(to, 'Invoice #0042 — $1,200.00', '<p>Your invoice.</p>', undefined, { critical: true, asBusiness: true, siteId: SITE, keep: 'money', about: { invoice_id: INV, status: 'open', url: 'https://pay.example/1', amount_cents: 120000 } });
const paper = (kind, subject, to = WRONG) => sendEmail(to, subject, '<p>Here it is.</p>', undefined, { critical: true, asBusiness: true, siteId: SITE, keep: kind });
const lines = () => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'email_not_sent');
const list = (e = WRONG) => (db.tables.suppressed_emails || []).filter((r) => r.email === e);

try {
  // ═══ 1. the studio is told, once, with the person's record behind it ═══
  fresh(); await invoice();
  let r = await event('email.bounced', WRONG, { email_id: 'e1', ...GONE, ...tagged() });
  let n = lines()[0];
  ok('an invoice email that came back: one line, naming whose it was', r.status === 200 && lines().length === 1 && n?.headline === 'Your invoice to Maria Lopez came back', JSON.stringify(lines()));
  ok('…and why, and what to do', n?.body === `${WRONG} doesn’t take email. Check the address and send it again.`, n?.body);
  ok('…it is a line that asks (Needs you and the bell), on the studio’s own account', n?.status === 'active' && n?.client_id === CLIENT && n?.site_id === SITE);
  ok('…and it opens that person’s record, at the invoice', noticeHrefFor(n || { kind: 'x' }) === `/crm.html?deal=${DEAL}&tab=billing`, noticeHrefFor(n || { kind: 'x' }));
  ok('…the address is on the list for good', list().length === 1 && list()[0].reason === 'bounce' && (await E.maySend(WRONG, { critical: true, scope: SITE })).ok === false);
  await event('email.bounced', WRONG, { email_id: 'e1', ...GONE, ...tagged() });
  ok('the mail service tells it again: still one line', lines().length === 1);
  ok('nobody was emailed because of it', mail.length === 1);

  fresh(); await invoice(); delete mail.at(-1).tags;
  await event('email.bounced', WRONG, { ...GONE, subject: mail.at(-1).subject });
  ok('an email sent before emails carried their id is found by its address and subject', lines().length === 1);

  fresh(); await invoice(); noNotices = true;
  r = await event('email.bounced', WRONG, { ...GONE, ...tagged() });
  ok('the line can’t be saved: answered 503, so the mail service tells us again', r.status === 503 && !lines().length, String(r.status));
  noNotices = false; r = await event('email.bounced', WRONG, { ...GONE, ...tagged() });
  ok('…and then the studio is told', r.status === 200 && lines().length === 1);

  for (const [kind, subject, called, marks] of [
    ['proposal', 'Your proposal is ready to review', 'proposal', [`${DEAL}:proposal`]],
    ['agreement', 'Your agreement is ready to sign', 'agreement', [`${DEAL}:contract`]],
    ['agreement', 'Your proposal and agreement from Alder Studio', 'proposal and agreement', [`${DEAL}:proposal`, `${DEAL}:contract`]],
  ]) {
    fresh(); await paper(kind, subject);
    await event('email.bounced', WRONG, { ...GONE, ...tagged() });
    n = lines()[0];
    const m = await B.cameBackMarks(SITE);
    ok(`a ${called} that came back says so, opens their record, and is marked`, n?.headline === `Your ${called} to Maria Lopez came back` && noticeHrefFor(n) === `/crm.html?deal=${DEAL}` && marks.every((k) => m.has(k)) && m.size === marks.length, JSON.stringify([n?.headline, n?.period, [...m]]));
  }

  // ═══ 2. "Came back", until it goes out again ═══
  fresh(); await invoice(); await event('email.bounced', WRONG, { ...GONE, ...tagged() });
  ok('the invoice reads Came back', (await B.cameBackMarks(SITE)).has(INV));
  db.tables.presence_contacts[0].email = RIGHT; await invoice(RIGHT);
  ok('the address is put right and it is sent again: the mark and the line go', !(await B.cameBackMarks(SITE)).has(INV) && lines().length === 0);
  fresh(); await paper('proposal', 'Your proposal is ready to review'); await event('email.bounced', WRONG, { ...GONE, ...tagged() });
  await paper('proposal', 'Your proposal is ready to review', 'someone@else.example');
  ok('a proposal to somebody else leaves this one’s mark', (await B.cameBackMarks(SITE)).has(`${DEAL}:proposal`));
  db.tables.presence_contacts[0].email = RIGHT; await paper('proposal', 'Your proposal is ready to review', RIGHT);
  ok('a proposal sent again to the right address loses its mark', (await B.cameBackMarks(SITE)).size === 0 && lines().length === 0);

  // a bounce can take hours: the address was put right and the invoice sent again before it came
  fresh(); await invoice(); const first = tagged(); db.tables.presence_contacts[0].email = RIGHT; day(0.01); await invoice(RIGHT); day(0.02);
  await event('email.bounced', WRONG, { email_id: 'k1', ...GONE, ...first });
  ok('the wrong address’s bounce comes after the right one got it: no line, and the invoice doesn’t read Came back', lines().length === 0 && !(await B.cameBackMarks(SITE)).has(INV) && list().length === 1, JSON.stringify(lines()));
  await event('email.bounced', RIGHT, { email_id: 'k2', ...GONE, ...tagged() });
  ok('…and when the second comes back too, that is told', lines().length === 1 && (await B.cameBackMarks(SITE)).has(INV));

  // the service took the email and only its answer was lost: the kept one's own later try isn't "sent again"
  const { runEmailOutbox } = await import('../../supabase/functions/presence/lib/email_outbox.ts');
  for (const [called, data] of [['a full mailbox', FULL], ['no such address', GONE]]) {
    fresh(); onPost = () => { throw new Error('no answer'); }; await invoice(); onPost = null;
    await event('email.bounced', WRONG, { email_id: 'l1', ...data, ...tagged() });
    day(0.02); await runEmailOutbox();
    ok(`the answer was lost and the email came back (${called}): the one line stays, and nothing more is sent`, lines().length === 1 && /came back$/.test(lines()[0].headline) && (await B.cameBackMarks(SITE)).has(INV) && mail.length === 1, JSON.stringify([mail.length, lines().map((x) => x.headline)]));
  }
  fresh(); onPost = async () => { await event('email.suppressed', WRONG, tagged()); }; await invoice(); onPost = null;
  ok('the service says so before the send is written down: the line stays', lines().length === 1 && (await B.cameBackMarks(SITE)).has(INV), JSON.stringify(lines()));

  // an email can be kept with the id of its agreement: never taken for an invoice, and its deal is the agreement's own
  const agreed = { kind: 'agreement', subject: 'Your agreement is ready to sign', about: { contract_id: uuid('3') } };
  ok('an email kept with its agreement’s id is an agreement, not an invoice', M.whatBack(agreed) === 'agreement', M.whatBack(agreed));
  fresh(); await paper('agreement', agreed.subject);
  db.tables.email_outbox[0].about = agreed.about;
  const LATER = uuid('4');
  db.tables.presence_deals.push({ id: LATER, site_id: SITE, contact_id: MARIA, title: 'Logo', deleted_at: null, updated_at: '2026-12-01T00:00:00Z' });
  db.tables.presence_contracts[0].sent_at = '2026-11-01T00:00:00Z';   // sent again now; another deal's went out nearer to this email
  db.tables.presence_contracts.push({ id: uuid('5'), site_id: SITE, deal_id: LATER, status: 'sent', sent_at: new Date(T0).toISOString(), deleted_at: null });
  await event('email.bounced', WRONG, { ...GONE, ...tagged() });
  ok('…and the mark is on that agreement’s deal, not on the one sent nearest to it', JSON.stringify([...(await B.cameBackMarks(SITE)) || []]) === JSON.stringify([`${DEAL}:contract`]), lines()[0]?.period);

  // the deal's own read, Invoices and Documents carry it: this studio's only, and nothing at all when it can't be read
  const OTHER = uuid('8'), owner = { userId: uuid('7'), email: 'owner@alder.example', role: 'owner' };
  const { handleSalesDeal } = await import('../../supabase/functions/presence/routes/sales.ts');
  const { handleSalesInvoicesList } = await import('../../supabase/functions/presence/routes/invoices_list.ts');
  const { handleDocumentsList } = await import('../../supabase/functions/presence/routes/documents_list.ts');
  const ask = async (f, url, ...a) => { const x = await f(new Request('https://fn.test' + url), ...a, {}); return (await x.json()).data || {}; };
  const deal = () => ask(handleSalesDeal, `/sales/deals/${DEAL}`, { id: SITE }, owner, DEAL);
  fresh(); await invoice(); await event('email.bounced', WRONG, { ...GONE, ...tagged() });
  ok('the deal says which invoice came back', JSON.stringify((await deal()).came_back) === JSON.stringify([INV]), JSON.stringify((await deal()).came_back));
  ok('…and so does Invoices', (await ask(handleSalesInvoicesList, '/sales/invoices', { id: SITE })).items?.[0]?.came_back === true);
  db.tables.presence_plan_notices[0].site_id = OTHER;
  ok('another studio’s line never comes along', JSON.stringify((await deal()).came_back) === '[]' && !(await ask(handleSalesInvoicesList, '/sales/invoices', { id: SITE })).items?.[0]?.came_back);
  noMarks = true;
  const unread = await deal();
  ok('the marks can’t be read: the deal still opens, and says nothing of them', unread.deal?.id === DEAL && !('came_back' in unread), JSON.stringify(Object.keys(unread)));
  noMarks = false;
  fresh(); await paper('agreement', 'Your proposal and agreement from Alder Studio'); await event('email.bounced', WRONG, { ...GONE, ...tagged() });
  ok('the deal says its proposal and its agreement came back', JSON.stringify((await deal()).came_back) === JSON.stringify(['proposal', 'contract']));
  const docs = (await ask(handleDocumentsList, '/sales/documents', { id: SITE })).items || [];
  ok('…and so does Documents', docs.length === 2 && docs.every((d) => d.came_back === true), JSON.stringify(docs.map((d) => [d.kind, d.state, d.came_back])));
  db.tables.presence_proposals[0].first_viewed_at = new Date(T0).toISOString();
  ok('…until they opened it: then it arrived some other way', !(await ask(handleDocumentsList, '/sales/documents', { id: SITE })).items?.find((d) => d.kind === 'proposal')?.came_back);

  // ═══ 3. an email that never left ═══
  fresh(); await invoice(); await event('email.suppressed', WRONG, { ...tagged(), suppressed: { type: 'OnAccountSuppressionList' } });
  ok('the mail service holds the address itself: the studio hears it didn’t go out', lines()[0]?.headline === 'Your invoice to Maria Lopez didn’t go out' && /sends nothing to/.test(lines()[0]?.body || ''), JSON.stringify(lines()));
  fresh(); await invoice(); await event('email.failed', WRONG, { ...tagged(), failed: { reason: 'reached_daily_quota' } });
  ok('the mail service couldn’t send it: the studio hears, and the address isn’t blamed', lines()[0]?.headline === 'Your invoice to Maria Lopez didn’t go out' && list().length === 0);

  // ═══ 4. a full mailbox isn't a dead address ═══
  fresh(); await invoice();
  await event('email.bounced', WRONG, { email_id: 'f1', ...FULL, ...tagged() });
  ok('a full mailbox: the studio hears, and email still goes to them', /mailbox may be full/.test(lines()[0]?.body || '') && (await E.maySend(WRONG, { critical: true })).ok === true && (await E.suppressionDetail(WRONG)) === null, JSON.stringify(list()));
  await event('email.bounced', WRONG, { email_id: 'f1', ...FULL }); await event('email.bounced', WRONG, { email_id: 'f1', ...FULL });
  ok('one email told three times counts once', (await E.maySend(WRONG, { critical: true })).ok === true);
  await event('email.bounced', WRONG, { email_id: 'f2', bounce: { type: 'Undetermined' } });
  ok('two in a row: email still goes', (await E.maySend(WRONG, { critical: true })).ok === true);
  await invoice(); await event('email.bounced', WRONG, { email_id: 'f3', ...FULL, ...tagged() });
  const rest = await E.suppressionDetail(WRONG);
  ok('three in a row: the address rests for three days', rest?.reason === 'bounce' && rest.until === new Date(T0 + 3 * 86_400_000).toISOString() && (await E.maySend(WRONG, { critical: true })).ok === false, JSON.stringify(rest));
  ok('…and the studio is told that too', lines().some((x) => /third in a row/.test(x.body)));
  // writing to them from their record says so, and what ends it; to somebody else's address there is no such button
  const { handleRecordEmail, handleRecordEmailInfo } = await import('../../supabase/functions/presence/routes/record_email.ts');
  const write = async (to) => { const x = await handleRecordEmail(new Request('https://fn.test/functions/v1/presence/crm/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: 'Hello', body: 'How is it going?', ...to }) }), { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, { kind: 'client', userId: uuid('9'), email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' }, {}); return { status: x.status, body: await x.json() }; };
  db.tables.presence_locations = [{ id: uuid('8'), site_id: SITE, timezone: 'Pacific/Auckland', created_at: '2026-11-01T00:00:00Z' }];
  let w = await write({ contact_id: MARIA });
  ok('writing to them in those days says the address rests, until which day in the studio’s own days, and what ends it', w.status === 409 && w.body.message === `Their mailbox refused the last three emails, so nothing goes to that address until ${new Date(T0 + 3 * 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Pacific/Auckland' })}. To write sooner, press Try this address again on their record.`, JSON.stringify(w));
  const box = async () => (await (await handleRecordEmailInfo(new Request(`https://fn.test/functions/v1/presence/sales/email?contact_id=${MARIA}`), { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, {})).json()).data;
  ok('…the Email box opens with the same words, since it has no Send to press', (await box()).stopped_words === w.body.message, JSON.stringify(await box()));
  db.tables.presence_contacts[0].client_id = uuid('7'); db.tables.clients = [{ id: uuid('7'), name: 'Lopez Bakery', contact_email: 'office@lopez.example', status: 'active' }];
  w = await write({ contact_id: MARIA });
  ok('…and names no button when their record shows the customer’s other address, which isn’t stopped', w.status === 409 && /until \w+ \d+\.$/.test(w.body.message), JSON.stringify(w));
  Object.assign(db.tables.presence_contacts[0], { email: '', client_id: uuid('7') }); db.tables.clients = [{ id: uuid('7'), name: 'Lopez Bakery', contact_email: WRONG, status: 'active' }];
  w = await write({ contact_id: MARIA });
  ok('…and names no button where there is none: the address is the customer’s, not their own', w.status === 409 && /until \w+ \d+\.$/.test(w.body.message), JSON.stringify(w));
  day(3.1);
  ok('three days on, email goes to them again by itself', (await E.maySend(WRONG, { critical: true })).ok === true);
  await event('email.bounced', WRONG, { email_id: 'f4', ...FULL });
  ok('…and one more bounce rests it again', (await E.maySend(WRONG, { critical: true })).ok === false);
  day(8); await event('email.delivered', WRONG, { email_id: 'f5' });
  ok('an email that arrived starts the count over', list().length === 0);
  await event('email.bounced', WRONG, { email_id: 'f6', ...FULL }); await event('email.bounced', WRONG, { email_id: 'f7', ...FULL }); day(30); await event('email.bounced', WRONG, { email_id: 'f8', ...FULL });
  ok('two bounces weeks ago and one today aren’t three in a row', (await E.maySend(WRONG, { critical: true })).ok === true);
  fresh(); for (const i of [1, 2, 3, 4]) await event('email.bounced', WRONG, { email_id: 's' + i, bounce: { type: 'Transient', subType: 'MessageTooLarge' } });
  ok('an email that was too large says nothing against the address', list().length === 0);
  fresh(); await event('email.bounced', WRONG, { email_id: 'g1', ...FULL }); await event('email.bounced', WRONG, { email_id: 'g2', ...GONE });
  ok('a full mailbox that is then gone is on the list for good', list().length === 1 && (day(20), (await E.maySend(WRONG, { critical: true })).ok === false));
  await event('email.bounced', WRONG, { email_id: 'g3', ...FULL }); await event('email.delivered', WRONG, {});
  ok('…and neither a passing bounce nor a stray "arrived" takes it off', (await E.maySend(WRONG, { critical: true })).ok === false);

  // an unsubscribe and the count share a row
  fresh(); await E.suppress(WRONG, 'opt_out', 'unsubscribe_page'); const since = list()[0].created_at; day(1);
  for (const i of [1, 2, 3]) await event('email.bounced', WRONG, { email_id: 'u' + i, ...FULL });
  ok('someone unsubscribed from everyone: three bounces rest the address for invoices too', (await E.maySend(WRONG, { critical: true })).ok === false && list().length === 1);
  day(5);
  ok('…and after the rest they are still unsubscribed, since the same day', (await E.suppressionDetail(WRONG))?.reason === 'opt_out' && list()[0].created_at === since && (await E.maySend(WRONG, { critical: true })).ok === true);
  fresh(); await event('email.bounced', WRONG, { email_id: 'v1', ...FULL }); await E.suppress(WRONG, 'opt_out', 'unsubscribe_page');
  ok('an unsubscribe from everyone after a passing bounce is kept', (await E.suppressionDetail(WRONG, SITE))?.reason === 'opt_out');

  // ═══ 5. Try this address again ═══
  const again = async () => { const x = await handleTryAddress({ id: SITE }, MARIA, {}); return { status: x.status, body: await x.json() }; };
  fresh(); await event('email.bounced', WRONG, { ...GONE });
  let a = await again();
  ok('Try this address again: email goes to it again', a.status === 200 && (await E.maySend(WRONG, { critical: true })).ok === true, JSON.stringify(a));
  fresh(); await event('email.complained', WRONG, {});
  a = await again();
  ok('a spam report stays', a.status === 409 && (await E.maySend(WRONG, { critical: true })).ok === false);
  fresh(); await E.suppress(WRONG, 'opt_out', 'unsubscribe_page', SITE);
  a = await again();
  ok('an unsubscribe stays', a.status === 409 && (await E.suppressionOf(WRONG, SITE)) === 'opt_out');
  // the address's row holds one reason: what a later bounce may never write away
  for (const [called, type, data] of [['bounced for good', 'email.bounced', GONE], ['was held back', 'email.suppressed', {}]]) {
    fresh(); await event('email.complained', WRONG, {}); await event(type, WRONG, { email_id: 'w1', ...data });
    a = await again();
    ok(`a spam report, and then another email ${called}: the button still frees nothing`, a.status === 409 && list()[0]?.reason === 'complaint' && (await E.maySend(WRONG, { critical: true })).ok === false, JSON.stringify([a.status, list()]));
  }
  fresh(); await E.suppress(WRONG, 'opt_out', 'unsubscribe_page'); const asked = list()[0].created_at; day(1); await event('email.bounced', WRONG, { email_id: 'w2', ...GONE });
  ok('unsubscribed from everyone, then bounced for good: nothing goes, not an invoice either', (await E.maySend(WRONG, { critical: true })).ok === false);
  a = await again();
  ok('…and after Try this address again they are still unsubscribed, since the same day', a.status === 200 && (await E.suppressionDetail(WRONG, SITE))?.reason === 'opt_out' && list()[0].created_at === asked && (await E.maySend(WRONG, { critical: true })).ok === true, JSON.stringify(list()));
  fresh(); await event('email.bounced', WRONG, { email_id: 'w3', ...GONE }); await E.suppress(WRONG, 'opt_out', 'unsubscribe_page'); await again();
  ok('bounced for good, then unsubscribed from everyone: the same', (await E.suppressionOf(WRONG, SITE)) === 'opt_out', JSON.stringify(list()));
  fresh(); await event('email.bounced', WRONG, { email_id: 'w4', ...FULL }); noList = true;
  const kept = await E.suppress(WRONG, 'opt_out', 'unsubscribe_page'); noList = false;
  ok('the list can’t be read: an unsubscribe is never said to be saved when it isn’t', kept === ((await E.suppressionOf(WRONG, SITE)) === 'opt_out'), String(kept));
  fresh(); noList = true; r = await event('email.bounced', WRONG, { email_id: 'w5', ...GONE }); noList = false;
  ok('the list can’t be read: the bounce is answered 503, so the mail service tells us again', r.status === 503 && !list().length, String(r.status));
  const other = await handleTryAddress({ id: uuid('9') }, MARIA, {});
  ok('another studio’s person isn’t found', other.status === 404);
} catch (e) { ok('the run finished', false, String(e?.stack || e)); } finally { restore(); }

const passed = results.filter(Boolean).length;
console.log(`\n════ CAME BACK (598 + 1380): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
