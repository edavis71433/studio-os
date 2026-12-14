// ── Builder item 676: the 90-day let-go removes a customer's workspace, never the customer ──
// Dec 13 review, report 06 #4 (00-all-findings.md F12): the four Hosted elsewhere workspaces of real
// clients have sat in the Trash since Nov 30, and the 90-day job lets go of them about Feb 28.
// Eric, Dec 13: "do what you think is best". The coordinator's decision: the four stay removed, with
// no watching, no sign-in and no email to anyone; the let-go removes only the workspace, never the
// customer, its contacts, deals, invoices, documents, files or history.
// On main: a workspace with an owner was only taken off the studio's list and kept for ever, and a
// customer's workspace nobody signs in to closed the customer's account with it ("Deleted account").
// This suite runs the real job (ops/site_trash.ts) against an in-memory PostgREST that keeps the
// production database's rules for deleting a site (checked Dec 13 against production, select-only):
// its own rows go with it (on delete cascade), the customer's link, deals and Recently deleted record
// only forget which workspace they pointed at (on delete set null), and the change log refuses a
// direct delete but goes with its site (migration 0546).
//   deno run --allow-read --allow-env tests/presence/let_go_keeps_customer_676_test.mjs
Deno.env.set('SUPABASE_URL', 'http://stub.local');
Deno.env.set('SERVICE_ROLE_KEY', 'service-key');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('RESEND_KEY', 'test-resend-key');   // any email that went would show as an outside call
const T_ = await import('../../supabase/functions/presence/lib/site_trash.ts');
const { runSiteTrashPurge } = await import('../../supabase/functions/presence/ops/site_trash.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const DAY = 86_400_000;
const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
const clone = (x) => JSON.parse(JSON.stringify(x));

// ═══ 1. the pure rule ═══
if (typeof T_.letGoKind !== 'function') ok('rule: the let-go has one rule for whose a site is (lib/site_trash.ts letGoKind)', false, 'not there');
else {
  const k = T_.letGoKind;
  ok('rule: a Hosted elsewhere workspace never published here, of a customer with a sign-in (the four of Nov 30): only the workspace goes', k({ owned: true, customer: true, edition: 'monitor', published: false }) === 'remove_workspace');
  ok('rule: a customer\'s workspace nobody signs in to: only the workspace goes, website or not', k({ owned: false, customer: true, edition: 'monitor' }) === 'remove_workspace' && k({ owned: false, customer: true, edition: 'presence', published: true }) === 'remove_workspace');
  ok('rule: a customer\'s website that someone signs in to stays theirs (item 204)', k({ owned: true, customer: true, edition: 'presence', published: true }) === 'hand_back' && k({ owned: true, customer: true, edition: 'presence', published: false }) === 'hand_back');
  ok('rule: not a customer: as before, an owner keeps it and nobody\'s goes for good', k({ owned: true, customer: false, edition: 'monitor' }) === 'hand_back' && k({ owned: false, customer: false, edition: 'presence' }) === 'delete');
}

// ═══ 2. the job, against the database's own delete rules ═══
const AG = 'aaaaaaaa-0000-4000-8000-000000000001';
const STUDIO = '50000000-0000-4000-8000-000000000001';
// A: the four's shape. B: a customer's Hosted elsewhere workspace nobody signs in to. C: a website made
// for a customer who was never invited. D: an owner's Hosted elsewhere workspace that is no customer.
// E: a + New site nobody owns, no customer. F: a customer's website published here, with a sign-in.
const W = { A: 'a1000000-0000-4000-8000-00000000000a', B: 'a1000000-0000-4000-8000-00000000000b', C: 'a1000000-0000-4000-8000-00000000000c', D: 'a1000000-0000-4000-8000-00000000000d', E: 'a1000000-0000-4000-8000-00000000000e', F: 'a1000000-0000-4000-8000-00000000000f' };
const C = { A: 'c2000000-0000-4000-8000-00000000000a', B: 'c2000000-0000-4000-8000-00000000000b', C: 'c2000000-0000-4000-8000-00000000000c', D: 'c2000000-0000-4000-8000-00000000000d', E: 'c2000000-0000-4000-8000-00000000000e', F: 'c2000000-0000-4000-8000-00000000000f' };
// the production foreign keys to presence_sites(id) that matter here (pg_constraint, Dec 13)
const CASCADE = ['presence_agency_clients', 'presence_evidence', 'presence_identity', 'presence_notes', 'presence_change_events', 'presence_media', 'presence_contacts', 'presence_deals', 'presence_projects', 'presence_project_messages', 'presence_proposals'];
const SET_NULL = [['presence_service_links', 'customer_site_id'], ['presence_deals', 'converted_site_id'], ['presence_deleted_customers', 'site_id'], ['presence_backup_codes', 'site_id']];
let T, writes, netlify, storage, mails, opts;
function reset(o = {}) {
  opts = { linksFail: false, restoreDuring: null, ...o };
  writes = []; netlify = []; storage = []; mails = [];
  const site = (id, client, over = {}) => ({ id, client_id: client, edition: 'monitor', status: 'ready', last_published_at: null, custom_domain: null, domain_serving: null, domain_registered_name: null, netlify_site_id: null, ...over });
  const trashed = (site_id) => ({ site_id, agency_id: AG, status: 'trashed', trashed_at: ago(91), trashed_by: 'eric@studio.example', trashed_was_live: false, portal_only: false });
  const link = (k, over = {}) => ({ id: `l-${k}`, agency_site_id: STUDIO, customer_client_id: C[k], customer_site_id: W[k], project_id: `p-${k}`, status: 'active', ...over });
  T = {
    presence_agencies: [{ id: AG, name: 'Bright Studio' }],
    presence_sites: [
      site(STUDIO, 'c-studio', { edition: 'presence', status: 'live', last_published_at: ago(200), netlify_site_id: 'nf-studio' }),
      site(W.A, C.A), site(W.B, C.B),
      site(W.C, C.C, { edition: 'presence', status: 'live', last_published_at: ago(120), netlify_site_id: 'nf-c' }),
      site(W.D, C.D), site(W.E, C.E, { edition: 'presence', netlify_site_id: 'nf-e' }),
      site(W.F, C.F, { edition: 'presence', status: 'live', last_published_at: ago(150), netlify_site_id: 'nf-f' }),
    ],
    presence_agency_clients: [{ site_id: STUDIO, agency_id: AG, status: 'active' }, ...['A', 'B', 'C', 'D', 'E', 'F'].map((k) => trashed(W[k]))],
    clients: [
      { id: C.A, name: 'Harbor Dental', email: 'owner@harbor.example', contact_email: 'owner@harbor.example', contact_id: 'k-a', status: 'active' },
      { id: C.B, name: 'Quay Coffee', email: null, contact_email: null, contact_id: null, status: 'active' },
      { id: C.C, name: 'Juniper Floral', email: null, contact_email: null, contact_id: null, status: 'active' },
      { id: C.D, name: 'Maple Market', email: 'owner@maple.example', contact_email: null, contact_id: 'k-d', status: 'active' },
      { id: C.E, name: 'Test Site', email: null, contact_email: null, contact_id: null, status: 'active' },
      { id: C.F, name: 'Ortiz Photography', email: 'owner@ortiz.example', contact_email: null, contact_id: 'k-f', status: 'active' },
    ],
    // what the studio keeps about its customers, all under the studio's own site
    presence_service_links: [link('A'), link('A', { id: 'l-A2', project_id: 'p-A2' }), link('B'), link('C'), link('F')],
    presence_contacts: [
      { id: 'k-a-studio', site_id: STUDIO, client_id: C.A, name: 'Dana Reyes', email: 'owner@harbor.example', deleted_at: null },
      { id: 'k-b-studio', site_id: STUDIO, client_id: C.B, name: 'Sam Quay', email: 'sam@quay.example', deleted_at: null },
      { id: 'k-c-studio', site_id: STUDIO, client_id: C.C, name: 'June Park', email: 'june@juniper.example', deleted_at: null },
      { id: 'k-c-visitor', site_id: W.C, client_id: null, name: 'A visitor', email: 'visitor@example.com', deleted_at: null },   // the website's own enquirer
    ],
    presence_deals: [
      { id: 'd-a', site_id: STUDIO, title: 'Harbor Dental care plan', stage: 'won', converted_client_id: C.A, converted_site_id: W.A, value_cents: 120000 },
      { id: 'd-b', site_id: STUDIO, title: 'Quay Coffee refresh', stage: 'won', converted_client_id: C.B, converted_site_id: W.B, value_cents: 50000 },
      { id: 'd-c', site_id: STUDIO, title: 'Juniper Floral website', stage: 'won', converted_client_id: C.C, converted_site_id: W.C, value_cents: 300000 },
    ],
    presence_invoices: [
      { id: 'i-a', site_id: STUDIO, deal_id: 'd-a', customer_client_id: C.A, customer_site_id: W.A, amount_cents: 60000, status: 'paid', number: 12 },
      { id: 'i-c', site_id: STUDIO, deal_id: 'd-c', customer_client_id: C.C, customer_site_id: W.C, amount_cents: 150000, status: 'open', number: 13 },
    ],
    presence_proposals: [{ id: 'doc-a', site_id: STUDIO, deal_id: 'd-a', title: 'Care plan agreement', status: 'signed' }],
    presence_projects: [{ id: 'p-A', site_id: STUDIO, name: 'Harbor Dental' }, { id: 'p-A2', site_id: STUDIO, name: 'Harbor Dental, year two' }, { id: 'p-B', site_id: STUDIO, name: 'Quay Coffee' }, { id: 'p-C', site_id: STUDIO, name: 'Juniper Floral' }, { id: 'p-F', site_id: STUDIO, name: 'Ortiz Photography' }],
    presence_project_messages: [{ id: 'm-a', site_id: STUDIO, project_id: 'p-A', body: 'Here are the new photos' }],
    presence_media: [
      { id: 'f-a', site_id: STUDIO, client_id: C.A, kind: 'document', path: `${STUDIO}/harbor-agreement.pdf`, deleted_at: null },
      { id: 'f-c-photo', site_id: W.C, client_id: null, kind: 'image', path: `${W.C}/hero.jpg`, deleted_at: null },
    ],
    // the workspaces' own rows: the platform's checks and notes, and their change history
    presence_evidence: ['A', 'B', 'C', 'D'].map((k) => ({ id: `ev-${k}`, site_id: W[k], kind: 'uptime' })),
    presence_identity: ['A', 'B', 'C', 'D'].map((k) => ({ site_id: W[k], business_name: 'x' })),
    presence_notes: [{ id: 'n-a', site_id: W.A, body: 'platform note' }],
    presence_change_events: [{ id: 'ce-a', site_id: W.A, summary: 'Workspace made' }, { id: 'ce-c', site_id: W.C, summary: 'Published' }],
    presence_entitlements: ['A', 'B', 'C', 'D', 'E', 'F'].map((k) => ({ client_id: C[k], product: 'presence', status: 'paused', note: 'site-in-trash', stripe_subscription_id: null })),
    presence_deleted_customers: [],
    presence_backup_codes: [{ id: 'bc-a', site_id: W.A, user_hint: 'owner' }],
  };
}
function match(r, k, v) {
  const val = (x) => decodeURIComponent(x).replace(/^"(.*)"$/, '$1');
  if (v.startsWith('eq.')) return String(r[k]) === val(v.slice(3));
  if (v.startsWith('neq.')) return String(r[k]) !== val(v.slice(4));
  if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(r[k]));
  if (v.startsWith('lte.')) return r[k] != null && Date.parse(r[k]) <= Date.parse(val(v.slice(4)));
  if (v === 'is.null') return r[k] === null || r[k] === undefined;
  if (v === 'not.is.null') return r[k] !== null && r[k] !== undefined;
  return true;
}
const CTRL = ['select', 'limit', 'order', 'on_conflict', 'offset'];
const rowsFor = (table, params) => { const rows = (T[table] || []).filter((r) => [...params.entries()].every(([k, v]) => CTRL.includes(k) || match(r, k, v))); const lim = Number(params.get('limit')); return lim ? rows.slice(0, lim) : rows; };
/** DELETE on presence_sites keeps the production rules: cascade, set null, and the change log's guard. */
function deleteSites(hit) {
  const ids = new Set(hit.map((s) => String(s.id)));
  for (const t of CASCADE) if (T[t]) T[t] = T[t].filter((r) => !ids.has(String(r.site_id)));
  for (const [t, col] of SET_NULL) for (const r of T[t] || []) if (ids.has(String(r[col]))) r[col] = null;
  T.presence_sites = T.presence_sites.filter((s) => !ids.has(String(s.id)));
}
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const method = (init.method || 'GET').toUpperCase();
  const body = init.body ? (() => { try { return JSON.parse(String(init.body)); } catch { return init.body; } })() : null;
  const reply = (b, status = 200) => new Response(b === null ? null : JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.host === 'api.resend.com') { mails.push(body); return reply({ id: `e${mails.length}` }); }
  if (u.host === 'api.netlify.com') { netlify.push({ method, path: u.pathname }); return method === 'DELETE' ? reply(null, 204) : reply({}); }
  if (u.pathname.startsWith('/storage/v1/object')) {
    storage.push({ method, path: u.pathname, body });
    if (u.pathname.startsWith('/storage/v1/object/list/')) {
      const prefix = String(body?.prefix || '');
      return reply(prefix === W.C && !storage.some((s) => s.method === 'DELETE') ? [{ name: 'hero.jpg', id: 'obj-1' }] : []);
    }
    return reply({});
  }
  const table = u.pathname.replace(/^.*\/rest\/v1\//, '');
  if (method === 'GET') {
    if (table === 'presence_service_links' && opts.linksFail) return reply({ message: 'boom' }, 503);
    if (table === 'presence_agency_clients' && opts.restoreDuring && u.searchParams.get('site_id') === `eq.${opts.restoreDuring}` && u.searchParams.get('status') === 'eq.trashed' && !u.searchParams.get('trashed_at')) {
      const row = T.presence_agency_clients.find((r) => r.site_id === opts.restoreDuring);   // Restore pressed after the job read its list
      if (row) Object.assign(row, { status: 'active', trashed_at: null });
    }
    return reply(rowsFor(table, u.searchParams));
  }
  writes.push({ table, method, body, query: u.search });
  if (method === 'PATCH') { const hit = rowsFor(table, u.searchParams); hit.forEach((r) => Object.assign(r, body)); return reply(hit); }
  if (method === 'DELETE') {
    const hit = rowsFor(table, u.searchParams);
    if (table === 'presence_change_events') return reply({ code: 'P0001', message: 'presence: presence_change_events rows are immutable' }, 400);
    if (table === 'presence_sites') { deleteSites(hit); return reply(hit); }
    T[table] = (T[table] || []).filter((r) => !hit.includes(r));
    return reply(hit);
  }
  if (method === 'POST') {
    const list = Array.isArray(body) ? body : [body];
    const out = list.map((r) => { const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...r }; (T[table] = T[table] || []).push(row); return row; });
    return reply(out, 201);
  }
  return reply([]);
};
const site = (id) => T.presence_sites.find((s) => s.id === id);
const listRow = (id) => T.presence_agency_clients.find((l) => l.site_id === id);
const mailTo = (m) => (Array.isArray(m?.to) ? m.to[0] : m?.to);

{
  reset();
  const before = clone(T);
  const res = await runSiteTrashPurge(10);
  ok('purge: three customers\' workspaces removed, two kept by their owners, one deleted for good, nothing failed', res.due === 6 && res.removed === 3 && res.kept === 2 && res.deleted === 1 && res.failed === 0, JSON.stringify(res));

  // A: the four's shape
  ok('A (the four): the workspace is gone, and its place on the studio\'s list with it', !site(W.A) && !listRow(W.A));
  ok('A: its own rows went with it, the change history too (0546 lets it go with its site)', !T.presence_evidence.some((r) => r.site_id === W.A) && !T.presence_identity.some((r) => r.site_id === W.A) && !T.presence_notes.some((r) => r.site_id === W.A) && !T.presence_change_events.some((r) => r.site_id === W.A));
  const ca = T.clients.find((c) => c.id === C.A);
  ok('A: the customer record is exactly as it was: name, email, sign-in contact, active', JSON.stringify(ca) === JSON.stringify(before.clients.find((c) => c.id === C.A)));
  ok('A: their account is not closed: no deletion asked for, and their sign-in\'s spare codes stay', !(T.presence_account_deletions || []).some((d) => d.client_id === C.A) && T.presence_backup_codes.some((b) => b.id === 'bc-a'));
  ok('A: still on Customers: both links active, now with no workspace on them', T.presence_service_links.filter((l) => l.customer_client_id === C.A).length === 2 && T.presence_service_links.filter((l) => l.customer_client_id === C.A).every((l) => l.status === 'active' && l.customer_site_id === null));
  ok('A: their contact in the studio\'s contacts is untouched', JSON.stringify(T.presence_contacts.find((k) => k.id === 'k-a-studio')) === JSON.stringify(before.presence_contacts.find((k) => k.id === 'k-a-studio')));
  const dealA = T.presence_deals.find((d) => d.id === 'd-a');
  ok('A: their deal stays, won and theirs; it only forgets the workspace', !!dealA && dealA.stage === 'won' && dealA.converted_client_id === C.A && dealA.converted_site_id === null && dealA.value_cents === 120000);
  ok('A: their invoice, signed agreement, projects, messages and files all stay', JSON.stringify(T.presence_invoices.find((i) => i.id === 'i-a')) === JSON.stringify(before.presence_invoices.find((i) => i.id === 'i-a')) && T.presence_proposals.some((p) => p.id === 'doc-a' && p.status === 'signed') && T.presence_projects.filter((p) => /Harbor/.test(p.name)).length === 2 && T.presence_project_messages.some((m) => m.id === 'm-a') && T.presence_media.some((f) => f.id === 'f-a' && !f.deleted_at));
  ok('A: nothing outside: no email, no hosting call, no files touched', !mails.some((m) => mailTo(m) === 'owner@harbor.example') && !netlify.some((n) => n.path.includes(W.A)) && !storage.some((s) => JSON.stringify(s.body || '').includes(W.A)));

  // B: the same shape with nobody signing in (production has one, trashed Dec 7)
  ok('B: a customer\'s workspace nobody signs in to goes, and the customer stays as they were, not "Deleted account"', !site(W.B) && JSON.stringify(T.clients.find((c) => c.id === C.B)) === JSON.stringify(before.clients.find((c) => c.id === C.B)) && !(T.presence_account_deletions || []).some((d) => d.client_id === C.B));
  ok('B: their contact, deal and link stay', T.presence_contacts.some((k) => k.id === 'k-b-studio') && T.presence_deals.some((d) => d.id === 'd-b' && d.converted_client_id === C.B) && T.presence_service_links.some((l) => l.customer_client_id === C.B && l.status === 'active'));

  // C: a website made for a customer never invited
  ok('C: the website comes down first, hosting deleted', netlify.some((n) => n.method === 'DELETE' && n.path === '/api/v1/sites/nf-c'));
  ok('C: what the website stored goes before its row: its photos and its own enquirers', storage.some((s) => s.method === 'DELETE' && JSON.stringify(s.body).includes(`${W.C}/hero.jpg`)) && !T.presence_contacts.some((k) => k.id === 'k-c-visitor') && !T.presence_media.some((f) => f.id === 'f-c-photo'));
  ok('C: the workspace is gone; the customer, their contact, deal, open invoice and project stay', !site(W.C) && JSON.stringify(T.clients.find((c) => c.id === C.C)) === JSON.stringify(before.clients.find((c) => c.id === C.C)) && T.presence_contacts.some((k) => k.id === 'k-c-studio') && T.presence_deals.some((d) => d.id === 'd-c' && d.converted_site_id === null) && T.presence_invoices.some((i) => i.id === 'i-c' && i.status === 'open' && i.customer_client_id === C.C) && T.presence_projects.some((p) => p.id === 'p-C') && !(T.presence_account_deletions || []).some((d) => d.client_id === C.C));

  // the controls: as before item 676
  const d = site(W.D);
  ok('D: an owner\'s Hosted elsewhere workspace that is no customer is let go of and kept whole, as before (item 615)', !!d && d.status === 'ready' && !listRow(W.D) && T.presence_evidence.some((r) => r.site_id === W.D) && !mails.some((m) => mailTo(m) === 'owner@maple.example'));
  ok('E: a site nobody owns and no customer is deleted for good, as before: hosting down, marked deleting, account closed', site(W.E)?.status === 'deleting' && netlify.some((n) => n.method === 'DELETE' && n.path === '/api/v1/sites/nf-e') && (T.presence_account_deletions || []).filter((x) => x.client_id === C.E).length === 1);
  const f = site(W.F);
  ok('F: a customer\'s website published here, with a sign-in, stays theirs and they hear it once, as before (item 204)', !!f && f.netlify_site_id === 'nf-f' && f.status === 'live' && !listRow(W.F) && mails.length === 1 && mailTo(mails[0]) === 'owner@ortiz.example' && !netlify.some((n) => n.path.includes('nf-f')), JSON.stringify(mails.map(mailTo)));
  ok('the studio\'s own site and list row are never touched', !!site(STUDIO) && listRow(STUDIO)?.status === 'active' && !netlify.some((n) => n.path.includes('nf-studio')));
  ok('no plan was changed by the let-go (none charges: no money moves)', T.presence_entitlements.every((e) => e.status === 'paused' && e.note === 'site-in-trash'));
  const again = await runSiteTrashPurge(10);
  ok('a second run finds nothing left to do', again.due === 0 && again.failed === 0);
}
{
  reset({ linksFail: true });
  const res = await runSiteTrashPurge(10);
  ok('a failed read of who is a customer changes nothing: no workspace removed, no account closed, no hosting down, still in the Trash', res.failed === 6 && !res.removed && res.deleted === 0 && res.kept === 0 && ['A', 'B', 'C', 'D', 'E', 'F'].every((k) => !!site(W[k]) && listRow(W[k])?.status === 'trashed') && !(T.presence_account_deletions || []).length && netlify.length === 0 && mails.length === 0, JSON.stringify(res));
}
{
  reset({ restoreDuring: W.A });
  const res = await runSiteTrashPurge(10);
  ok('a Restore pressed after the job read its list keeps that workspace exactly as it is', !!site(W.A) && listRow(W.A)?.status === 'active' && T.presence_service_links.filter((l) => l.customer_client_id === C.A).every((l) => l.customer_site_id === W.A) && res.removed === 2, JSON.stringify(res));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
