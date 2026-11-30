// ── Sales items from the full hands-on test of Nov 30 2026 (the server halves) ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_fixes_nov30_test.mjs
// Drives the real handlers on the in-memory PostgREST (fake_pgrst.mjs). Every name is made up.
//   268  adding a person whose email is already saved: Add a contact asks (same_email 'ask') and
//        names whose email it is; "Add these details to them" (same_email 'add') fills in what
//        they don't have yet and says what stayed theirs; other callers are unchanged
//   269  the send rule for an agreement drafted while they choose, or before their choice, as one
//        pure rule (agreementWaitsFor) the deal read puts on each draft
//   270  dates on the studio's day, not London's: a picked list's name, and the deal read names the
//        studio's zone for the agreement's Effective date
//   271  someone set aside by a merge is listed in Recently deleted (merged), with whom they went into
//   273  what a client reads for the work is the proposal's own headline, never the deal's title: the
//        one link's answer carries no deal title, and invoices and printables name the work by it
import { installFakePostgrest } from './fake_pgrst.mjs';
import { withClock } from './clock.mjs';
const SITE = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222', U = '33333333-3333-4333-8333-333333333333';
const ERIC = 'aaaaaaaa-0000-4000-8000-000000000268';
const db = installFakePostgrest({ unique: { presence_contacts: [{ cols: ['site_id', 'email'], where: (r) => r.deleted_at == null && String(r.email || '') !== '', key: (r) => r.site_id + '|' + String(r.email || '').toLowerCase() }] } });
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const M = await import('../../supabase/functions/presence/lib/contact_merge.ts');
const B = await import('../../supabase/functions/presence/routes/broadcasts.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const contact = (id, email, extra = {}) => ({ id, site_id: SITE, name: '', email, phone: '', phone2: '', company: '', job_title: '', address: {}, tags: [], found_via: '', notes: '', custom: {}, client_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', ...extra });
const typed = { name: 'Proposal Tester', email: 'eric.test@example.com', phone: '(818) 555-0170', company: 'Tester Co', tags: ['test'] };

// ═══ 268: the rule ═══
{
  const r = M.addDetails({ name: 'Eric Test', phone: '', company: '', tags: ['client'] }, { name: 'Proposal Tester', phone: '(818) 555-0170', company: 'Tester Co', tags: ['test'] });
  ok('268 rule: what they don’t have yet is added', JSON.stringify(r.patch) === JSON.stringify({ phone: '(818) 555-0170', company: 'Tester Co', tags: ['client', 'test'] }), JSON.stringify(r));
  ok('268 rule: the added list names each one', JSON.stringify(r.added) === JSON.stringify(['phone', 'company', 'tags']), JSON.stringify(r.added));
  ok('268 rule: a different name is kept as theirs, and said', JSON.stringify(r.kept) === JSON.stringify(['name']) && !('name' in r.patch));
}
{
  const r = M.addDetails({ name: 'Eric Test', phone: '818-555-0100', company: 'Eric Co' }, { name: 'eric test', phone: '(818) 555-0100', company: 'Other Co' });
  ok('268 rule: the same phone written another way is the same phone', !('phone' in r.patch) && !r.kept.includes('phone'), JSON.stringify(r));
  ok('268 rule: their own company is never written over, and is named as kept', !('company' in r.patch) && r.kept.includes('company'), JSON.stringify(r));
  ok('268 rule: the same name in other capitals is not a difference', !r.kept.includes('name'));
}
{
  const r = M.addDetails({ name: 'Eric Test', tags: ['test'], address: { city: 'Burbank' } }, { tags: ['TEST'], address: { street: '1 Elm St', city: 'Glendale' } });
  ok('268 rule: a tag they already have adds nothing', !('tags' in r.patch) && !r.added.includes('tags'), JSON.stringify(r));
  ok('268 rule: an address they have stays, and is named as kept', !('address' in r.patch) && r.kept.includes('address'), JSON.stringify(r));
  const e = M.addDetails({ name: 'Eric Test' }, {});
  ok('268 rule: nothing typed changes nothing', !Object.keys(e.patch).length && !e.added.length && !e.kept.length);
}

// ═══ 268: Add a contact asks whose email it is ═══
{
  db.reset({ presence_contacts: [contact(ERIC, 'Eric.Test@example.com', { name: 'Eric Test', tags: ['client'] })] });
  const r = await res(await S.handleSalesContacts(req('POST', '/sales/contacts', { ...typed, dedupe_check: true, same_email: 'ask' }), site, owner, cors));
  ok('268: same_email ask is a 409 email_taken naming them (was 200 "already existed")', r.status === 409 && r.body?.error === 'email_taken' && r.body?.match?.id === ERIC && r.body?.message === 'This email belongs to Eric Test.', JSON.stringify(r));
  ok('268: …and writes nothing', db.writes('presence_contacts').length === 0);
}
{
  db.reset({ presence_contacts: [contact(ERIC, 'eric.test@example.com', { name: 'Eric Test', tags: ['client'] })] });
  const r = await res(await S.handleSalesContacts(req('POST', '/sales/contacts', { ...typed, same_email: 'add' }), site, owner, cors));
  const row = db.tables.presence_contacts.find((c) => c.id === ERIC);
  ok('268: same_email add answers with the person and what changed', r.status === 200 && r.body?.deduped === true && r.body?.data?.id === ERIC && JSON.stringify(r.body?.added) === JSON.stringify(['phone', 'company', 'tags']) && JSON.stringify(r.body?.kept) === JSON.stringify(['name']), JSON.stringify(r));
  ok('268: …the phone, company and tag are on them now', row.phone === '(818) 555-0170' && row.company === 'Tester Co' && JSON.stringify(row.tags) === JSON.stringify(['client', 'test']), JSON.stringify(row));
  ok('268: …their name stays theirs', row.name === 'Eric Test');
  ok('268: …and no second person was made', db.tables.presence_contacts.length === 1);
}
{
  db.reset({ presence_contacts: [contact(ERIC, 'eric.test@example.com', { name: 'Eric Test', phone: '(818) 555-0170', company: 'Tester Co', tags: ['test'] })] });
  const r = await res(await S.handleSalesContacts(req('POST', '/sales/contacts', { ...typed, same_email: 'add' }), site, owner, cors));
  ok('268: when they have it all already, nothing is written and the answer says so', r.status === 200 && Array.isArray(r.body?.added) && r.body.added.length === 0 && db.writes('presence_contacts').length === 0, JSON.stringify(r));
}
{
  db.reset({ presence_contacts: [contact(ERIC, 'eric.test@example.com', { name: 'Eric Test' })] });
  const r = await res(await S.handleSalesContacts(req('POST', '/sales/contacts', { name: 'Someone', email: 'eric.test@example.com' }), site, owner, cors));
  ok('268: without same_email (New deal, quick add, the Inbox) the answer is as before', r.status === 200 && r.body?.deduped === true && r.body?.data?.id === ERIC && !('added' in (r.body || {})) && db.writes('presence_contacts').length === 0, JSON.stringify(r));
}
{
  db.reset({ presence_contacts: [contact(ERIC, 'new.person@example.com', { name: 'Eric Test', deleted_at: '2026-11-01T00:00:00Z' })] });
  const r = await res(await S.handleSalesContacts(req('POST', '/sales/contacts', { name: 'New Person', email: 'new.person@example.com', same_email: 'ask' }), site, owner, cors));
  ok('268: a deleted person’s email is free, so a new person is made', r.status === 201 && r.body?.data?.name === 'New Person', JSON.stringify(r));
}

// ═══ 269: an agreement drafted while they choose, or before their choice ═══
{
  const page = (n) => ({ v: 1, design: 'photo', cover: { title: 'A new site' }, sections: [{ id: 's1', kind: 'price', items: [] }], price: { lines: [], packages: Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), name: 'Package ' + (i + 1), cents: 100000 * (i + 1), points: [], starts: i === 0 })), addons: [] } });
  const sent = { id: 'pr-1', status: 'sent', line_items: [{ label: 'Package 1', qty: 1, unit_cents: 100000 }], decided_at: null, page: page(3) };
  const accepted = { ...sent, status: 'accepted', decided_at: '2026-11-30T06:49:35Z' };
  const before = { created_at: '2026-11-30T06:46:00Z' }, after = { created_at: '2026-11-30T07:10:00Z' };
  ok('269 rule: while they choose, a draft waits (choose_first)', S.agreementWaitsFor([sent], before)?.error === 'choose_first');
  ok('269 rule: …and so does the deal with no draft yet', S.agreementWaitsFor([sent], null)?.error === 'choose_first');
  ok('269 rule: after they accept, a draft written before is out of date', S.agreementWaitsFor([accepted], before)?.error === 'agreement_before_choice');
  ok('269 rule: a draft written after they accepted goes as it is', S.agreementWaitsFor([accepted], after) === null);
  ok('269 rule: a proposal with one price and nothing to choose never waits', S.agreementWaitsFor([{ ...sent, page: page(1) }], before) === null);
  ok('269 rule: a plain proposal (no page) never waits', S.agreementWaitsFor([{ ...sent, page: null }], before) === null);
  ok('269 rule: a proposal a newer version replaced is not the one', S.agreementWaitsFor([{ ...sent, line_items: [{ __meta__: { superseded_by: 'pr-2' } }] }], before) === null);
  ok('269 rule: a withdrawn or declined proposal is not the one', S.agreementWaitsFor([{ ...sent, status: 'withdrawn' }, { ...sent, status: 'declined' }], before) === null);
  ok('269 rule: the accepted one wins over a newer one still out', S.agreementWaitsFor([sent, accepted], after) === null);
}

// ═══ 270: the studio's day ═══
{
  const NOV29_LATE = '2026-11-30T06:30:00Z';   // 10:30 PM on Nov 29 in Burbank, 06:30 on Nov 30 in London
  const world = (locations) => ({ presence_contacts: [contact(ERIC, 'eric.test@example.com', { name: 'Eric Test' })], presence_form_submissions: [], presence_service_links: [], clients: [], presence_sales_templates: [], presence_locations: locations });
  const pick = async () => res(await B.handleBroadcastListCreate(req('POST', '/broadcasts/lists', { people: [{ email: 'eric.test@example.com', name: 'Eric Test' }] }), site, owner, cors));
  await withClock(NOV29_LATE, async () => {
    db.reset(world([]));
    const a = await pick();
    ok('270: a list picked at 10:30 PM in Burbank is named for Nov 29 (was "Picked on Nov 30")', a.status === 201 && a.body?.data?.name === 'Picked on Nov 29 · 1 person', JSON.stringify(a.body));
    db.reset(world([{ id: 'loc-1', site_id: SITE, timezone: 'America/New_York' }]));
    const b = await pick();
    ok('270: …and a studio in New York, where it is already Nov 30, gets Nov 30', b.body?.data?.name === 'Picked on Nov 30 · 1 person', JSON.stringify(b.body));
    db.reset(world([{ id: 'loc-1', site_id: SITE, timezone: 'Not/AZone' }]));
    const c = await pick();
    ok('270: a zone that isn’t one falls back to Pacific, never an error', c.status === 201 && c.body?.data?.name === 'Picked on Nov 29 · 1 person', JSON.stringify(c.body));
  });
  const DEAL = 'dddddddd-0000-4000-8000-000000000270';
  db.reset({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Juniper Floral site', stage: 'proposal', contact_id: ERIC, expected_value_cents: 480000, deleted_at: null, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-30T06:50:00Z' }],
    presence_contacts: [contact(ERIC, 'eric.test@example.com', { name: 'Eric Test' })], presence_locations: [{ id: 'loc-1', site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_proposals: [], presence_contracts: [{ id: 'cccccccc-0000-4000-8000-000000000270', site_id: SITE, deal_id: DEAL, title: 'Service agreement', body: 'We build it.', status: 'draft', version: 1, created_at: '2026-11-30T06:46:00Z', deleted_at: null }] });
  const d = await res(await S.handleSalesDeal(req('GET', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  ok('270: the deal read names the studio’s zone, for the agreement’s Effective date', d.status === 200 && d.body?.data?.studio_tz === 'America/Los_Angeles', JSON.stringify(d.body?.data?.studio_tz) + ' ' + d.status);
  ok('269: …and each draft agreement carries the send rule’s answer (none here: nothing to choose)', d.body?.data?.contracts?.[0]?.waits === null && d.body?.data?.contracts?.[0]?.created_at === '2026-11-30T06:46:00Z', JSON.stringify(d.body?.data?.contracts?.[0]));
}

// ═══ 271: Recently deleted lists who a merge set aside ═══
await withClock('2026-11-30T07:00:00Z', async () => {
  const KEEPER = 'aaaaaaaa-0000-4000-8000-000000000271', KEEPR = 'aaaaaaaa-0000-4000-8000-000000000272', GONE = 'aaaaaaaa-0000-4000-8000-000000000273';
  db.reset({ presence_contacts: [
    contact(KEEPER, 'keeper@example.com', { name: 'Merge Keeper' }),
    contact(KEEPR, '', { name: 'Merge Keepr', deleted_at: '2026-11-30T06:21:00Z', merged_into: KEEPER, merge_record: { at: '2026-11-30T06:21:00Z', into: KEEPER } }),
    contact(GONE, 'gone@example.com', { name: 'Plain Delete', deleted_at: '2026-11-29T20:00:00Z', merged_into: null }),
  ], presence_deals: [], presence_deal_tasks: [] });
  const r = await res(await S.handleSalesDeleted(site, cors, owner));
  const m = r.body?.data?.merged || [];
  ok('271: the one a merge set aside is listed, with whom they went into (it was left out: "Recently deleted lists no contacts")', r.status === 200 && m.length === 1 && m[0].id === KEEPR && m[0].into_id === KEEPER && m[0].into_name === 'Merge Keeper', JSON.stringify(r.body?.data?.merged));
  ok('271: …and a plain delete stays in contacts, not in merged', (r.body?.data?.contacts || []).map((c) => c.id).join() === GONE, JSON.stringify(r.body?.data?.contacts));
});

// ═══ 273: the client never reads the deal's own title ═══
{
  const W = await import('../../supabase/functions/presence/lib/client_words.ts');
  const DC = await import('../../supabase/functions/presence/lib/doc_context.ts');
  const page = { cover: { title: 'A new website for Tester Co' }, price: { packages: [], addons: [], lines: [] }, sections: [] };
  ok('273 rule: a page proposal is read by its cover headline', W.proposalHeadline({ title: 'Proposal', page }) === 'A new website for Tester Co');
  ok('273 rule: a plain proposal by its own title, when it has one', W.proposalHeadline({ title: 'Kitchen site, phase two' }) === 'Kitchen site, phase two');
  ok('273 rule: "Proposal" alone is no name, so nothing stands in for it', W.proposalHeadline({ title: 'Proposal' }) === '' && W.proposalHeadline(null) === '');
  const at = (d) => `2026-11-${d}T06:00:00Z`;
  ok('273 rule: the accepted one wins, then one still out; a replaced or declined one never', W.workProposal([{ id: 'a', status: 'sent', created_at: at(29), line_items: [] }, { id: 'b', status: 'accepted', created_at: at(20), line_items: [] }])?.id === 'b'
    && W.workProposal([{ id: 'c', status: 'sent', created_at: at(29), line_items: [{ __meta__: { superseded_by: 'd' } }] }, { id: 'e', status: 'declined', created_at: at(28), line_items: [] }]) === null);
  ok('273 rule: "Deposit — the work", or just "Deposit"', W.withWork('Deposit', 'A new website for Tester Co') === 'Deposit — A new website for Tester Co' && W.withWork('Deposit', '') === 'Deposit');
  const DEAL = 'dddddddd-0000-4000-8000-000000000273';
  db.reset({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Smith, cheap', contact_id: null, deleted_at: null }],
    presence_proposals: [{ id: 'pppppppp-0000-4000-8000-000000000273', site_id: SITE, deal_id: DEAL, title: 'A new website for Tester Co', status: 'accepted', page, line_items: [], deleted_at: null, created_at: at(29) }],
    presence_identity: [], presence_locations: [], presence_settings: [], presence_contacts: [] });
  ok('273: the work’s name is read from the deal’s proposals, never its title', (await W.clientWorkName(SITE, DEAL)) === 'A new website for Tester Co');
  const ctx = await DC.docContextFor(SITE, 'invoice', { id: 'iiiiiiii-0000-4000-8000-000000000273', deal_id: DEAL });
  ok('273: a printable invoice says "For" the proposal’s headline (it said "For Smith, cheap")', ctx.forWhat === 'A new website for Tester Co', JSON.stringify(ctx.forWhat));
  db.reset({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Smith, cheap', contact_id: null, deleted_at: null }], presence_proposals: [], presence_identity: [], presence_locations: [], presence_settings: [], presence_contacts: [] });
  const bare = await DC.docContextFor(SITE, 'invoice', { id: 'iiiiiiii-0000-4000-8000-000000000273', deal_id: DEAL });
  ok('273: …and with no proposal it says nothing, rather than the deal’s title', bare.forWhat === null, JSON.stringify(bare.forWhat));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
