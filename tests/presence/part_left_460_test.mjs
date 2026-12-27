// ── A payment plan's part that was stopped on its way (sales item 460) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/part_left_460_test.mjs
//
// A part set to go by itself gets its pay link first and its email after that. A round that stopped in between left it with a link
// and no email, and from then on it was taken for sent: no email, no sent date, no line. When it stopped a moment later, the email
// went and the invoice never got its sent date.
//   A  the round stops at each of its steps, or one of its questions gets no answer: the next rounds finish it. One email, one
//      sent date, one line in the history, and nothing on the bell
//   B  a part whose link the studio made by hand, and that never went: it stays, and the studio is asked, once
//   C  the email was refused: the studio is told, once, and it isn't tried again
//   D  it is held as any other part: nobody to send it to, taken off the list, the Trash, a lost deal
//   E  it isn't late before it went: no reminder and no late fee
//   F  two rounds at once, and Send pressed while the round is at it
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, calm as studioCalm, clock, cutOff, db, deal, events, everyWay, fault, inv, invoice, iso, lines, links, mail, mailAnswers, me, person, press, quiet, req, rows, sentOn, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const LC = await import(`${P}/commerce/lifecycle.ts`), S = await import(`${P}/routes/sales.ts`);
const H = 3_600_000, DAY = 24 * H, T = Date.parse('2026-11-28T18:00:00Z');   // Saturday Nov 28, 10 in the morning in Burbank
const part = (x, more = {}) => invoice(x, { title: 'Part 2 of 3', description: 'Part 2 of 3', amount_cents: 50000, due_date: '2026-12-01', send_on_due: true, created_at: iso(T - 20 * DAY), updated_at: iso(T - 20 * DAY), ...more });
const plan = (more = {}, tables = () => ({})) => (x) => ({ presence_invoices: [part(x, more)], ...tables(x) });
const run = () => quiet(() => LC.runInvoiceReminders(20));
const bell = () => lines(/^(invremind|removed):/, 'active');
const send = (x) => press(() => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), x.INV, {}));
const whole = (x) => (mail.length !== 1 ? `${mail.length} emails` : !inv(x).first_sent_at ? 'no sent date' : Date.parse(inv(x).first_sent_at) > T + 2 * H ? `sent date ${inv(x).first_sent_at}` : events('invoice_sent').length > 1 ? `${events('invoice_sent').length} lines in the history` : bell().length ? `on the bell: ${bell().map((l) => l.headline)}` : links.size !== 1 ? `${links.size} links` : '');

// ═══ A ═══
{
  const OB = await import(`${P}/lib/email_outbox.ts`), later = [1, 2, 25].map((h) => [T + h * H, async () => { await quiet(() => OB.runEmailOutbox()); await run(); }]);
  const r = await everyWay({ seed: () => studio(plan()), steps: [[T, run], ...later], check: whole });
  ok(`A1 whichever of the round’s ${r.requests} questions gets no answer: one email, its sent date, and nothing on the bell`, r.tried > 40 && !r.bad.length, r.bad);
  const stops = [
    ['before its link is made', { method: 'POST', has: 'v1/payment_links' }], ['before its link is saved', { method: 'PATCH', has: 'presence_invoices', body: 'stripe_url' }],
    ['when its link is saved', { method: 'PATCH', has: 'presence_invoices', body: 'stripe_url', after: true }], ['before its email is written down', { method: 'POST', has: 'email_outbox' }],
    ['when its email is written down', { method: 'POST', has: 'email_outbox', after: true }], ['when the email service has it', { method: 'POST', has: 'resend.test', after: true }],
    ['before its sent date is saved', { method: 'PATCH', has: 'presence_invoices', body: 'first_sent_at' }], ['when its sent date is saved', { method: 'PATCH', has: 'presence_invoices', body: 'first_sent_at', after: true }],
  ];
  for (const [when, where] of stops) {
    const x = studio(plan(), T);
    const stopped = await cutOff(where, run);
    for (const h of [0.25, 0.5, 1, 2, 24, 48]) { at(T + h * H); await quiet(() => OB.runEmailOutbox()); await run(); }
    ok(`A2 the round stops ${when}: the next one finishes it`, stopped && !whole(x), whole(x));
  }
  // the line in the history says it went by itself
  const x = studio(plan(), T); await cutOff(stops[2][1], run); at(T + H); await run();
  ok('A3 …and its history says it went by itself, once', events('invoice_sent').length === 1 && events('invoice_sent')[0].detail.by_itself === true);
  // Send was pressed, it went, and only its sent date couldn't be saved: the round writes the date, and no second line in the history
  const y = studio(plan(), T); fault({ method: 'PATCH', has: 'presence_invoices', body: 'first_sent_at', times: 9 });
  await send(y); const wrote = events('invoice_sent').length, undated = !inv(y).first_sent_at, day = clock();
  studioCalm(); at(T + H); await run(); at(T + 2 * H); await run();
  ok('A4 only the sent date was missing: it is written, and the history still has the one line', wrote === 1 && undated && inv(y).first_sent_at === iso(day) && events('invoice_sent').length === 1 && mail.length === 1, [wrote, undated, inv(y).first_sent_at, events('invoice_sent').length, mail.length]);
  // whose studio it is couldn't be read, so its mark couldn't be written: it waits, rather than go without one and be asked about for good
  const z = studio(plan(), T); fault({ has: 'presence_sites?id=eq.' });
  const stopped = await cutOff({ method: 'PATCH', has: 'presence_invoices', body: 'stripe_url', after: true }, run);
  for (const h of [1, 2, 3]) { at(T + h * H); await run(); }
  ok('A5 the studio’s own record couldn’t be read: nothing is begun that round, and the next one sends it', !stopped && !whole(z), [stopped, whole(z)]);
}

// ═══ B: a link made by hand ═══
{
  // Send was pressed weeks ahead, and the server stopped before the email
  const x = studio(plan(), T - 10 * DAY);
  await cutOff({ method: 'PATCH', has: 'presence_invoices', body: 'stripe_url', after: true }, () => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), x.INV, {}));
  ok('B1 Send stopped halfway: it has a link and no sent date', !!inv(x).stripe_url && !inv(x).first_sent_at && !mail.length);
  at(T - 5 * DAY); await run();
  ok('B2 before its days nothing is said', !bell().length && !mail.length);
  for (const h of [0, 1, 2, 24, 72, 24 * 20]) { at(T + h * H); await run(); }
  const said = bell();
  ok('B3 on its day it does not go by itself, and the studio is asked, once', !mail.length && said.length === 1 && said[0].headline === 'Part 2 of 3 didn’t go by itself' && /nothing shows that it was ever emailed to Jordan/.test(said[0].body) && /press Resend/.test(said[0].body), { mail: mail.length, said });
  ok('B4 …in plain words, without dashes or arrows', !/[—–→]/.test(said[0].headline + said[0].body));
  said[0].status = 'dismissed'; at(T + 21 * DAY); await run();
  ok('B5 …put away, it stays away', !bell().length);
  said[0].status = 'active'; at(T + 22 * DAY);
  const r = await send(x);
  ok('B6 Resend sends it', r.status === 200 && r.body.emailed === true && mail.length === 1 && !!inv(x).first_sent_at, r);
  at(T + 22 * DAY + H); await run();
  ok('B7 …and the line comes down', !bell().length && mail.length === 1);
  // the same press, stopped after its email went: only the date was missing
  const y = studio(plan(), T - 10 * DAY);
  await cutOff({ method: 'PATCH', has: 'presence_invoices', body: 'first_sent_at' }, () => S.handleSalesInvoiceSend(req({}), siteOf(y), me(y), y.INV, {}));
  at(T - 10 * DAY + H); await run(); at(T); await run();
  ok('B8 Send stopped after its email went: its sent date is that day, the history has it, and nothing goes again', mail.length === 1 && String(inv(y).first_sent_at).slice(0, 10) === iso(T - 10 * DAY).slice(0, 10) && events('invoice_sent').length === 1 && !events('invoice_sent')[0].detail.by_itself && !bell().length, { first: inv(y).first_sent_at, ev: events('invoice_sent') });
  // one the studio sent, whose link the studio copied by hand from a customer without an email: it is out, and stays as it is
  const z = studio(plan({}, (q) => ({ presence_contacts: [person(q, { email: '' })] })), T - 10 * DAY);
  await send(z); at(T); await run();
  ok('B9 a link handed over by hand to somebody with no email counts as sent, as before', !mail.length && !!inv(z).first_sent_at && !bell().length);
  // a link from somewhere nobody knows, set to go by itself
  studio(plan({ stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old' }), T);
  await run(); at(T + H); await run();
  ok('B10 a part whose link came from anywhere else is asked about, never sent', !mail.length && bell().length === 1);
}

// ═══ C: the email is refused ═══
{
  const x = studio(plan(), T);
  mailAnswers({ status: 422, message: 'Invalid `to` field.' });
  for (const h of [0, 1, 2, 24]) { at(T + h * H); await run(); }
  ok('C1 the email service refuses it: the studio is told once that it didn’t reach them', bell().length === 1 && /didn’t reach Jordan/.test(bell()[0].headline) && /Press Resend/.test(bell()[0].body), bell());
  mailAnswers(null); at(T + 25 * H); await run();
  ok('C2 …and it isn’t sent by itself after that', !mail.length && bell().length === 1);
  const y = studio(plan(), T);
  mailAnswers({ status: 422, message: 'Invalid `to` field.' });
  await cutOff({ method: 'PATCH', has: 'email_outbox', body: 'failed', after: true }, run);
  mailAnswers(null); for (const h of [1, 2, 24]) { at(T + h * H); await run(); }
  ok('C3 refused, and the round stopped before it said so: the next one says it, once', !mail.length && bell().length === 1 && /didn’t reach Jordan/.test(bell()[0].headline), bell());
  void x; void y;
  // the service is down: it waits in the outbox, as before, and is sent once
  const z = studio(plan(), T), OB = await import(`${P}/lib/email_outbox.ts`);
  mailAnswers({ status: 503, message: 'down' }); await run();
  mailAnswers(null); at(T + H); await run(); await quiet(() => OB.runEmailOutbox()); await run();
  ok('C4 the email service was down: it goes when it is back, once', mail.length === 1 && !!inv(z).first_sent_at && !bell().length);
  // an address on the do-not-send list leaves nothing in the outbox to look up, and one that was refused is only kept there a month
  studio(plan({}, () => ({ suppressed_emails: [{ id: crypto.randomUUID(), email: 'jordan@client.example', reason: 'bounce', created_at: iso(T - 9 * DAY) }] })), T); await run();
  const first = bell()[0]; for (const h of [1, 2, 25, 24 * 40]) { at(T + h * H); await run(); }
  ok('C5 their address is on the do-not-send list: that it didn’t reach them stays, and isn’t said again in vaguer words', !mail.length && bell().length === 1 && bell()[0].id === first?.id && /didn’t reach Jordan/.test(bell()[0].headline), bell());
  // the studio was told to press Resend: once the address is taken again it is still theirs to send
  studio(plan({}, () => ({ suppressed_emails: [{ id: crypto.randomUUID(), email: 'jordan@client.example', reason: 'bounce', created_at: iso(T - 9 * DAY) }] })), T); await run();
  rows('suppressed_emails').length = 0; for (const h of [1, 2, 25]) { at(T + h * H); await run(); }
  ok('C6 …and the address is taken again an hour later: it doesn’t go by itself behind their back', !mail.length && bell().length === 1, [mail.length, bell()]);
}

// ═══ D: held as any other ═══
const stopAtLink = { method: 'PATCH', has: 'presence_invoices', body: 'stripe_url', after: true };
{
  let x = studio(plan(), T); await cutOff(stopAtLink, run);
  rows('presence_contacts')[0].deleted_at = iso(T + 60_000); at(T + H); await run();
  ok('D1 its person was taken off the contact list meanwhile: it stays, and the studio is told', !mail.length && bell().length === 1 && /off your contact list/.test(bell()[0].body), bell());
  rows('presence_contacts')[0].deleted_at = null; at(T + 3 * H); await run();
  ok('D2 …back on it the same day, it goes, and the line comes down', mail.length === 1 && !!inv(x).first_sent_at && !bell().length, bell());
  x = studio(plan(), T); await cutOff(stopAtLink, run);
  rows('presence_deals')[0].stage = 'lost'; at(T + H); await run();
  ok('D3 its deal is Not a fit now: nothing goes', !mail.length && !inv(x).first_sent_at);
  x = studio(plan(), T); await cutOff(stopAtLink, run);
  Object.assign(inv(x), { status: 'void' }); at(T + H); await run();
  ok('D4 voided meanwhile: nothing goes', !mail.length);
  x = studio(plan(), T); await cutOff(stopAtLink, run);
  at(T + 2 * DAY); await run(); at(T + 3 * DAY); await run();
  ok('D5 no round came for two days: the studio is asked, as nobody can say any more', !mail.length && bell().length === 1 && /nothing shows that it was ever emailed/.test(bell()[0].body), bell());
  // one that is with the studio never goes by itself again, whoever is back, so no line says it does; and there is one line, never two
  const theirs = { stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old' }, off = (t) => { rows('presence_contacts')[0].deleted_at = t && iso(t); };
  const one = (re) => !mail.length && bell().length === 1 && re.test(bell()[0].body) && !/goes by itself|[Pp]ress Send/.test(bell()[0].body);
  const outbox = (q) => ({ email_outbox: [{ id: q.INV, site_id: q.SITE, to_email: 'jordan@client.example', subject: 'x', status: 'failed', created_at: iso(T - 5 * DAY), payload: {} }] });
  for (const [what, tables, re] of [['nobody can say was sent', () => ({}), /nothing shows that it was ever emailed to Jordan/], ['whose email was refused', outbox, /the email didn’t go out/]]) {
    x = studio(plan(theirs, tables), T); off(T - DAY); await run();
    const was = one(re); off(null); at(T + H); await run(); at(T + 2 * H); await run();
    ok(`D6 a part ${what}, its person off the contact list: the studio is asked in words that hold, and nothing changes once they’re back`, was && one(re), bell());
    x = studio(plan(theirs, tables), T); await run(); off(T + H); at(T + 2 * H); await run();
    ok('D7 …and taken off after that: still the one line', one(re), bell());
    x = studio(plan(theirs, tables), T); const [their, site] = [crypto.randomUUID(), crypto.randomUUID()]; rows('presence_contacts')[0].client_id = their; rows('presence_sites').push({ id: site, client_id: their }); rows('presence_agency_clients').push({ site_id: site, status: 'trashed' }); await run();
    const quietThen = !bell().length; rows('presence_agency_clients').find((c) => c.site_id === site).status = 'active'; at(T + H); await run();
    ok('D8 …in the Trash: nothing is promised, and the studio is asked once they’re restored', quietThen && one(re), [quietThen, bell()]);
  }
  x = studio(plan(), T); await cutOff(stopAtLink, run); off(T + 60_000); at(T + H); await run();
  ok('D9 stopped halfway, then off the list: the line names the button the deal has', one(/off your contact list\. Press Resend/), bell());
  at(T + 30 * H); await run(); off(null); at(T + 31 * H); await run();
  ok('D10 …back after a day: it is asked about, and the older line is gone', one(/nothing shows that it was ever emailed/), bell());
  // the same with no address on the deal: what to press is so then and later, and the studio hears of it once
  x = studio(plan(), T); await cutOff(stopAtLink, run); rows('presence_contacts')[0].email = ''; at(T + H); await run();
  const id = bell()[0]?.id, nobodys = /no email on the deal’s contact\. Once that’s fixed, press Resend on it on the deal\.$/;
  ok('D10 stopped halfway, and then there is no email on the deal: the line doesn’t promise that it goes by itself', one(nobodys), bell());
  rows('presence_contacts')[0].email = 'jordan@client.example'; at(T + 30 * H); await run(); at(T + 31 * H); await run();
  ok('D10 …there is one a day later: it is still theirs to send, and the line stays the same one', one(nobodys) && bell()[0].id === id, bell());
  x = studio(plan(), T); await cutOff(stopAtLink, run); rows('presence_contacts')[0].email = ''; at(T + H); await run(); rows('presence_contacts')[0].email = 'jordan@client.example'; at(T + 2 * H); await run();
  ok('D10 …there is one within the hour: it goes, once, and the line is gone', mail.length === 1 && !!inv(x).first_sent_at && !bell().length, [mail.length, bell()]);
  // stopped halfway, and in the Trash: nothing is said until they are restored
  x = studio(plan(), T); const [their, site] = [crypto.randomUUID(), crypto.randomUUID()]; await cutOff(stopAtLink, run);
  rows('presence_contacts')[0].client_id = their; rows('presence_sites').push({ id: site, client_id: their }); rows('presence_agency_clients').push({ site_id: site, status: 'trashed' });
  at(T + H); await run(); const hush = !mail.length && !bell().length;
  rows('presence_agency_clients').find((c) => c.site_id === site).status = 'active'; at(T + 30 * H); await run();
  ok('D10 …in the Trash for a day: nothing is promised, and they are asked about it after that', hush && one(/nothing shows that it was ever emailed/), [hush, bell()]);
  // the next round's own questions: with no answer it says nothing about it, and asks again
  let said = 0; const OB = await import(`${P}/lib/email_outbox.ts`), round = async () => { await run(); said += bell().length; await quiet(() => OB.runEmailOutbox()); };
  const halfway = (q) => ({ presence_invoices: [part(q, { ...theirs, updated_at: iso(T - H) })], presence_plan_notices: [{ id: crypto.randomUUID(), client_id: q.CLIENT, site_id: q.SITE, kind: 'deal_followup', period: `invremind:${q.INV}:byitself:going`, headline: 'x', body: 'x', status: 'dismissed', created_at: iso(T - H) }] });
  const r = await everyWay({ seed: () => { said = 0; return studio(halfway); }, steps: [[T, round], [T + H, round], [T + 2 * H, round]], check: (q) => (mail.length !== 1 || !inv(q).first_sent_at ? `${mail.length} emails` : said ? 'the studio was told something for an hour' : '') });
  ok(`D11 stopped halfway, and one of the next round’s ${r.requests} questions gets no answer: it goes once, and the studio is told nothing that isn’t so`, r.tried > 60 && !r.bad.length, r.bad);
}

// ═══ E: not late before it went ═══
{
  const x = studio(plan({ stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old' }, (q) => ({ presence_settings: [settings(q, { invoice_reminders: true, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 5 })] })), T);
  for (let d = 0; d < 20; d++) { at(T + d * DAY); await run(); }
  ok('E1 a part nobody can say was sent gets no reminder and no late fee', !mail.length && !inv(x).late_fee_cents && inv(x).amount_cents === 50000, { mail: mail.map((m) => m.subject), fee: inv(x).late_fee_cents });
  await send(x);
  for (let d = 20; d < 30; d++) { at(T + d * DAY); await run(); }
  ok('E2 …and once it went, both count from that day', mail.length === 3 && inv(x).late_fee_cents === 2500, mail.map((m) => m.subject));
  // the round asks for its invoices with every column first, and with fewer where the database has fewer. A refused question isn't that
  const owes = (q) => ({ presence_settings: [settings(q, { invoice_reminders: true, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 5 })] });
  const r = await everyWay({ seed: () => studio(plan({ stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old', due_date: '2026-11-10' }, owes)), steps: [[T, run], [T + H, run]], check: (q) => (mail.length || inv(q).late_fee_cents ? `${mail.map((m) => m.subject)}, fee ${inv(q).late_fee_cents}` : '') });
  ok(`E4 …also when any one of the round’s ${r.requests} questions gets no answer`, r.tried > 20 && !r.bad.length, r.bad);
  // an invoice that doesn't go by itself is as it was
  const y = studio((q) => ({ presence_settings: [settings(q, { invoice_reminders: true })], presence_invoices: [part(q, { send_on_due: false, stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old' })] }), T + 4 * DAY);
  await run();
  ok('E3 an invoice that doesn’t go by itself is reminded about as before', mail.length === 1 && !!y, mail.map((m) => m.subject));
}

// ═══ F: at the same moment ═══
{
  let x = studio(plan(), T); await cutOff(stopAtLink, run);
  at(T + H); await Promise.all([run(), run()]); at(T + 2 * H); await run();
  ok('F1 two rounds find it at the same moment: one email, one date, one line', !whole(x) && events('invoice_sent').length === 1, whole(x));
  x = studio(plan(), T); await cutOff(stopAtLink, run);
  at(T + H); const [, r] = await Promise.all([run(), send(x)]); at(T + 2 * H); await run();
  ok('F2 Send is pressed in the second the round finishes it: one email, and the press is answered', mail.length === 1 && !!inv(x).first_sent_at && events('invoice_sent').length === 1 && r.status === 200, { mail: mail.length, ev: events('invoice_sent').length, r });
  // a press at work this very minute isn't taken for one that stopped
  x = studio(plan(), T);
  await cutOff(stopAtLink, () => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), x.INV, {}));
  at(T + 60_000); await run();
  ok('F3 a press that is still at it a minute later is left alone', !mail.length && !bell().length);
  // an invoice they had before, whose link had come off (a payment in part, a new amount): nothing of this press went, so the next one sends it
  x = studio((q) => ({ presence_invoices: [invoice(q, { title: 'Website', due_date: '2026-12-10', first_sent_at: iso(T - 9 * DAY), link_gen: 1, updated_at: iso(T - 2 * H) })] }), T);
  await cutOff(stopAtLink, () => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), x.INV, {}));
  at(T + 30_000); const again = await send(x);
  ok('F4 Send stopped at its link, for one that went out before: pressed again half a minute later it goes, and isn’t called sent already', mail.length === 1 && again.body?.emailed === true && !again.body?.double_tap, { mail: mail.length, body: again.body });
}

// ═══ G: the first round after this goes live, and the parts that were left behind before it ═══
{
  // before it, a round that stopped left no mark of its own, and reminders went to a part with a link whether it had gone or not
  const old = (more = {}, tables) => plan({ stripe_url: 'https://pay.example/old', stripe_payment_link_id: 'plink_old', due_date: '2026-11-10', updated_at: iso(T - 20 * DAY), ...more }, tables);
  const withReminders = (q) => ({ presence_settings: [settings(q, { invoice_reminders: true, invoice_overdue_repeat: true, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 5 })] });
  const line = (q, leg, day, over = {}) => ({ id: crypto.randomUUID(), client_id: q.CLIENT, site_id: q.SITE, kind: 'deal_followup', period: `invremind:${q.INV}:${leg}`, headline: 'Reminder sent', body: 'Automatic reminder sent (on the due date).', status: 'dismissed', created_at: iso(T - day * DAY), ...over });
  const month = async () => { await run(); const first = mail.length; for (let h = 1; h < 24 * 30; h += 5) { at(T + h * H); await run(); } return first; };
  let x = studio(old(), T), first = await month();
  ok('G1 late for weeks, with a link and no trace of an email: nothing goes to them, the studio is asked once', first === 0 && !mail.length && bell().length === 1 && /didn’t go by itself/.test(bell()[0].headline), [mail.map((m) => m.subject), bell()]);
  x = studio(old({}, withReminders), T); first = await month();
  ok('G2 …nor a reminder or a late fee, with both switched on', !mail.length && inv(x).amount_cents === 50000 && bell().length === 1, mail.map((m) => m.subject));
  x = studio(old({}, (q) => ({ ...withReminders(q), presence_plan_notices: [line(q, 'due', 17), line(q, 'after', 16, { headline: 'Still unpaid — Part 2 of 3 ($500.00)', body: 'We nudged the client with the same secure link.', status: 'active' })] })), T);
  first = await run().then(() => mail.length);
  ok('G3 one they were reminded about has reached them: it counts as out since then, and nobody is asked', String(inv(x).first_sent_at) === iso(T - 17 * DAY) && !lines(/byitself/).length && !events('invoice_sent').length, [inv(x).first_sent_at, lines(/byitself/)]);
  ok('G4 …and that round sends no more than it did before: the second reminder or the fee that were due, one email', first <= 1, mail.map((m) => m.subject));
  x = studio(old({}, (q) => ({ email_outbox: [{ id: q.INV, site_id: q.SITE, to_email: 'jordan@client.example', subject: 'x', status: 'sent', created_at: iso(T - 18 * DAY), payload: {} }] })), T); await run();
  ok('G5 its email is on record: only its date is written, that day, and nothing goes', !mail.length && inv(x).first_sent_at === iso(T - 18 * DAY) && !bell().length, [mail.length, inv(x).first_sent_at, bell()]);
  x = studio(old({ link_gen: 1, late_fee_cents: 2500, amount_cents: 52500 }, (q) => ({ ...withReminders(q), presence_plan_notices: [line(q, 'due', 17)] })), T); await run();
  ok('G6 one with a late fee on it already: they had that email, so its reminders go on as before', mail.length === 1 && /reminder/i.test(mail[0].subject) && !lines(/byitself/).length, mail.map((m) => m.subject));
  // the line from before this set, about an email that was refused: it stays as it is
  x = studio(old({}, (q) => ({ email_outbox: [{ id: q.INV, site_id: q.SITE, to_email: 'jordan@client.example', subject: 'x', status: 'failed', created_at: iso(T - 18 * DAY), payload: {} }], presence_plan_notices: [line(q, 'byitself', 18, { status: 'dismissed', ...LC.planPartStuckCopy('Part 2 of 3', 'email_failed', 'Jordan') })] })), T); await month();
  ok('G7 one whose email was refused weeks ago, and whose line was put away: not said again, and nothing goes', !mail.length && !bell().length, [mail.length, bell()]);
}
void db; void deal; void fault; void sentOn;
done();
