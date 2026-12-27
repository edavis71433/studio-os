// ── Sales lifecycle END-TO-END (P2-C) — integration (staging) ────────────────
//   deno run --allow-net --allow-env tests/presence/sales_e2e_test.mjs
// Runs the full 12-step lifecycle against a LIVE function. Requires migration
// 0074 applied + an authed operator JWT. Skips cleanly here (no creds).
// Env: SALES_E2E_TARGET (…/functions/v1/presence) · SALES_E2E_ANON ·
//      SALES_E2E_JWT (operator) · SALES_E2E_SITE (x-dds-scope-site, optional) ·
//      SALES_E2E_APPROVAL_SECRET (to mint accept/sign links, else those steps skip)
const TARGET = Deno.env.get('SALES_E2E_TARGET');
const ANON = Deno.env.get('SALES_E2E_ANON');
const JWT = Deno.env.get('SALES_E2E_JWT');
if (!TARGET || !ANON || !JWT) { console.log('need SB integration creds — set SALES_E2E_TARGET/ANON/JWT to run (skipped)'); Deno.exit(0); }

const SITE = Deno.env.get('SALES_E2E_SITE') || '';
const H = () => ({ 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ANON, 'x-dds-user-jwt': JWT, 'x-dds-scope-site': SITE });
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const why = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`;
async function call(path, method, body, headers) {
  const r = await fetch(TARGET + path, { method: method || 'GET', headers: headers || H(), body: body ? JSON.stringify(body) : undefined });
  let b = {}; try { b = await r.json(); } catch { /* */ }
  return { status: r.status, ok: r.ok, body: b };
}

// 1. contact + deal (a "captured lead" as a manual deal; form capture is reused separately)
const c = await call('/sales/contacts', 'POST', { name: 'E2E Buyer', email: `e2e+${Date.now()}@example.com` });
ok('1. contact created', c.ok && c.body?.data?.id);
const d0 = await call('/sales/deals', 'POST', { title: 'E2E deal', contact_id: c.body?.data?.id, expected_value_cents: 250000 });
ok('2. deal created (appears in this tenant)', d0.ok && d0.body?.data?.id);
const dealId = d0.body?.data?.id;
const listed = await call(`/sales/deals?stage=lead`);
ok('3. deal shows in the pipeline (lead stage)', listed.ok && (listed.body?.data || []).some((x) => x.id === dealId));

// 3→4. advance to qualified→proposal
await call(`/sales/deals/${dealId}/stage`, 'POST', { to: 'qualified' });
const prop = await call(`/sales/deals/${dealId}/proposals`, 'POST', { line_items: [{ label: 'Website', qty: 1, unit_cents: 250000 }], terms: 'Net 15' });
ok('4. proposal created from the opportunity', prop.ok && prop.body?.data?.id && prop.body?.data?.subtotal_cents === 250000);
const propId = prop.body?.data?.id;

// 5. send + accept the proposal (needs the signing secret to mint the link). Since sales item 184
// (PR 515) Accept takes the name the client types, as sign.html sends it.
const sent = await call(`/sales/proposals/${propId}/send`, 'POST', {});
ok('5a. proposal sent', sent.ok);
if (sent.body?.url) {
  const token = decodeURIComponent(String(sent.body.url).split('?t=')[1] || '');   // sign.html?t=<token> (a deal-bound flow token since Oct 2026)
  const dec = await call(`/sales/proposals/${propId}/decide`, 'POST', { decision: 'accepted', token, name: 'E2E Buyer' }, { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ANON });
  ok('5b. proposal accepted via signed link (public)', dec.ok);
  const decAgain = await call(`/sales/proposals/${propId}/decide`, 'POST', { decision: 'accepted', token, name: 'E2E Buyer' }, { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ANON });
  ok('5c. accept is idempotent', decAgain.ok && decAgain.body?.already === true);
} else { console.log('SKIP  5b/c. accept link (no signing secret in env)'); }   // builder item 753: a skip is not a pass

// 6. contract created + sent + signed (version integrity)
const con = await call(`/sales/deals/${dealId}/contracts`, 'POST', { body: 'Service agreement — E2E.', proposal_id: propId });
ok('6a. contract created with a content hash', con.ok && con.body?.data?.content_hash);
const conId = con.body?.data?.id, hash = con.body?.data?.content_hash;
const conSent = await call(`/sales/contracts/${conId}/send`, 'POST', {});
ok('6b. contract sent', conSent.ok);
if (conSent.body?.url) {
  const token = decodeURIComponent(String(conSent.body.url).split('?t=')[1] || '');
  const badSign = await call(`/sales/contracts/${conId}/sign`, 'POST', { token, presented_hash: 'deadbeef', signer_name: 'X' }, { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ANON });
  ok('6c. signing a MISMATCHED version is rejected (integrity)', !badSign.ok && badSign.status === 409);
  // sales item 88 (Nov 2026): the signed copy goes to the signer, so their email is required
  const sign = await call(`/sales/contracts/${conId}/sign`, 'POST', { token, presented_hash: hash, signer_name: 'E2E Buyer', signer_email: `e2e+signer-${Date.now()}@example.com` }, { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ANON });
  ok('6d. contract signed with the correct version', sign.ok, why(sign));
} else { console.log('SKIP  6c/d. sign link (no signing secret)'); }

// 7-10. convert once → the customer, saved with the deal's person and project and no site, sign-in or
// email (builder item 615, Nov 30: "it shouldnt auto create a site when i create a record"). Invite to
// their portal then gives the sign-in, the workspace the portal needs and the email. The plan is what
// older pages still send; Convert ignores it now. business_os_only keeps the invite's workspace off the
// hosting step, which a scratch database doesn't have.
const conv = await call(`/sales/deals/${dealId}/convert`, 'POST', { plan: 'business_os_only' });
ok('7. deal converted once', conv.ok && conv.body?.data?.converted, why(conv));
const clientId = conv.body?.data?.client_id;
const prof = clientId ? await call(`/sales/customers/${clientId}`) : { ok: false, status: 0, body: {} };
ok('8. the customer is saved with the deal\'s person and project, and no site, sign-in or email', !!clientId && conv.body?.data?.site_id === null && conv.body?.data?.invited === false && !!conv.body?.data?.project_id && prof.ok && prof.body?.data?.website?.state === 'none' && prof.body?.data?.portal?.state === 'none' && prof.body?.data?.person?.email === c.body?.data?.email, why(prof));
// sales item 476: what their client reads is their own name, never the deal's title ("E2E deal"); the accepted proposal here is only called "Proposal"
const work = conv.body?.data?.project_id ? await call(`/projects/${conv.body.data.project_id}`) : { ok: false, status: 0, body: {} };
ok('8b. the customer and their project carry the customer\'s own name, not the deal\'s title', conv.body?.data?.name === 'E2E Buyer' && work.ok && work.body?.data?.project?.name === 'E2E Buyer', `${why(conv)} ${why(work)}`);
const inv = clientId ? await call(`/sales/customers/${clientId}/invite`, 'POST', {}) : { ok: false, status: 0, body: {} };
ok('9. Invite to their portal gives the customer access (their sign-in and the email)', inv.ok && inv.body?.data?.invited === true && !!inv.body?.data?.site_id, why(inv));
ok('10. and lands them in their portal', String(inv.body?.data?.portal_url || '').includes('/portal.html?studio='), why(inv));

// 10b-10f. sales item 262: End our work together on that customer. It begins with a last day and
// sends and cancels nothing; the steps that need no outside service are pressed; Delete customer
// waits while their portal is promised open; They're staying calls it off.
const lastDay = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
const end0 = clientId ? await call(`/sales/customers/${clientId}/ending`, 'POST', { last_day: lastDay }) : { ok: false, status: 0, body: {} };
ok('10b. End our work together begins with their last day, seven steps, and they read Leaving', end0.status === 201 && end0.body?.data?.status?.key === 'leaving' && (end0.body?.data?.steps || []).length === 7, why(end0));
const endInv = clientId ? await call(`/sales/customers/${clientId}/ending/invoice`, 'POST', { how: 'nothing' }) : { ok: false, status: 0, body: {} };
ok('10c. Nothing more to bill ticks the final invoice', endInv.ok && (endInv.body?.data?.steps || []).find((x) => x.key === 'invoice')?.done === true, why(endInv));
const endPortal = clientId ? await call(`/sales/customers/${clientId}/ending/portal`, 'POST', {}) : { ok: false, status: 0, body: {} };
ok('10d. their portal stays open 30 more days for the pack', endPortal.ok && !!endPortal.body?.data?.ending?.portal_until && (endPortal.body?.data?.steps || []).find((x) => x.key === 'portal')?.done === true, why(endPortal));
const endDel = clientId ? await call(`/sales/customers/${clientId}/delete`, 'POST', { site: 'keep' }) : { ok: false, status: 0, body: {} };
ok('10e. Delete customer waits while their portal is promised open', endDel.status === 409 && endDel.body?.error === 'portal_open', why(endDel));
const endStay = clientId ? await call(`/sales/customers/${clientId}/ending`, 'DELETE') : { ok: false, status: 0, body: {} };
ok('10f. They’re staying calls the list off', endStay.ok && endStay.body?.data?.stopped === true, why(endStay));

// 11. retry convert → no duplicate
const conv2 = await call(`/sales/deals/${dealId}/convert`, 'POST', { plan: 'business_os_only' });
ok('11. retrying convert is idempotent (same client_id, no dup)', conv2.ok && conv2.body?.data?.idempotent === true && conv2.body?.data?.client_id === conv.body?.data?.client_id, why(conv2));

// 12. cross-tenant isolation (best-effort: a random other site id must not be readable via our scope)
const cross = await call(`/sales/deals/00000000-0000-4000-8000-000000000000`, 'GET');
ok('12. another tenant’s record id is not reachable (404/again scoped)', cross.status === 404 || cross.status === 400);

const passed = results.filter((r) => r.p).length;
console.log(`\n════ SALES E2E (P2-C): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
