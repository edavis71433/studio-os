// ── An invited member is held to their role on every write route (MC-2) ──────
// MC-1 gave a member their site's content and enforced lib/site_roles.ts there. Every
// other write route runs on the service role and looked at no role, so a business_staff
// seat could delete a file, void an invoice or rewrite DNS, whatever the table said.
// Proven first on the real router, route by route, then decided 2026-11-05.
//
// memberWriteGate now holds a member to the table on all of them. Only delete and
// configure refuse anyone today: staff, developer and owner seats hold the rest. Owners,
// a studio scoped in and platform staff never meet the gate. This drives the REAL gate
// and handlers against a stubbed PostgREST that answers any read with a row, so a
// handler reaches its write. No Supabase, no credentials, no outside call leaves.
//   · the decided list, route by route, and what each role gets from it
//   · a write on no list is refused, and a reviewer keeps what the boundary gives them
//   · every route that changed: refused with nothing written, or the owner's answer
//   · a failed role read no longer hands anyone the owner's powers
//   · a new write handler in index.ts fails here until someone decides what it needs
//
//   deno run --allow-read --allow-env --allow-net tests/presence/member_capability_test.mjs
for (const [k, v] of Object.entries({
  SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example',
  NETLIFY_AUTH_TOKEN: 'fake', AWS_ACCESS_KEY_ID: 'fake', AWS_SECRET_ACCESS_KEY: 'fake', AWS_REGION: 'us-east-1', ROUTE53_ENABLED: '1', DNS_ZONE_ENABLED: '1',
  RESEND_INBOUND_DOMAIN: 'reply.example.com',   // item 69: the log address needs a reply domain to be made
  RESEND_KEY: 're_test_unused',   // builder list item 58: the report preview's send is the outside call that proves the owner reached it (the stub answers 404)
})) Deno.env.set(k, v);
Deno.env.set('NAMECOM_USERNAME', 'studio-test'); Deno.env.set('NAMECOM_TOKEN', 'tok');   // builder item 519: the shop's call to Name.com is the outside call that proves the owner reached it

const P = '../../supabase/functions/presence';
const { SITE_ROLES, siteCan, contentWriteNeeds, memberWriteNeeds } = await import(`${P}/lib/site_roles.ts`);
const { resolveSiteRoleCached } = await import(`${P}/lib/workspace.ts`);
const { memberWriteGate, reviewerAllowed } = await import(`${P}/routes/workspace.ts`);
const { handleMediaDelete } = await import(`${P}/routes/media.ts`);
const { handleInvoicePaymentUndo } = await import(`${P}/routes/invoice_payments.ts`);   // sales review item 77
const { handleInvoiceMoneyBack, handleInvoiceMoneyBackUndo } = await import(`${P}/routes/invoice_changes.ts`);   // sales items 165, 225
const { handleCost } = await import(`${P}/routes/costs.ts`);   // sales item 176
const { handleAssetDelete, handleAssetStatus, handleAssetDeleteForGood } = await import(`${P}/routes/assets.ts`);
const { handleRedirectDelete } = await import(`${P}/routes/search.ts`);
const { handleContentLibraryDelete } = await import(`${P}/routes/content_library.ts`);
const { handleCheckpointDelete, handleTakeOffline, handleBackOnline, handleSitePassword, handleComingSoon } = await import(`${P}/routes/publish.ts`);
const { handleBookingTypeDelete, handleBookingSettingsPut } = await import(`${P}/routes/booking.ts`);
const { handleKnowledgeDelete } = await import(`${P}/routes/knowledge.ts`);
const { handleCommentDelete } = await import(`${P}/routes/comments.ts`);
const { handleSalesContact, handleSalesContactFields, handleSalesDeal, handleSalesProposalDelete, handleSalesContractDelete, handleSalesTemplateDelete, handleSalesInvoiceVoid, handleSalesRetainerCancel, handleSalesContractWithdraw, handleSalesProposalWithdraw } = await import(`${P}/routes/sales.ts`);
const { handleDeliverable } = await import(`${P}/routes/project_delivery.ts`);
const { handleProjectTemplates } = await import(`${P}/routes/projects.ts`);   // sales item 106
const { handleTodoTemplates } = await import(`${P}/routes/todo_templates.ts`);   // sales item 106
const { handleDomain, handleDomainForward } = await import(`${P}/routes/admin.ts`);
const { handleFoundationsPrepare } = await import(`${P}/routes/foundations.ts`);
const { handlePreviewSettings } = await import(`${P}/routes/preview_env.ts`);
const { handlePutTemplate } = await import(`${P}/routes/site.ts`);
const { handleDevCustomizationPut, handleBrandKitPut } = await import(`${P}/routes/dev.ts`);
const { handleLaunchDecide } = await import(`${P}/routes/launches.ts`);
const { handleBroadcastListDelete, handleBroadcastDelete } = await import(`${P}/routes/broadcasts.ts`);
const { handleSalesStages } = await import(`${P}/routes/sales.ts`);
const { handleCalendarLink } = await import(`${P}/routes/calendar.ts`);
const { handleEmailLogAddress } = await import(`${P}/routes/email_log.ts`);
const { handleReviewGoogleLink } = await import(`${P}/routes/reviews.ts`);   // sales review item 115
const { handleEstimateDelete } = await import(`${P}/routes/estimates.ts`);   // sales review item 47
const { handleProspect } = await import(`${P}/routes/prospects.ts`);   // sales review item 112
const { handleFormDelete } = await import(`${P}/routes/commercial.ts`);   // builder list item 203
const { handleRecurringAction } = await import(`${P}/routes/recurring_invoices.ts`);
const { handleReportPut, handleReportPreview } = await import(`${P}/ops/monthly_report.ts`);   // builder list item 58
const { handleWelcomePut, handleWelcomeTest } = await import(`${P}/routes/list_welcome.ts`);   // builder list item 221
const { handleContactImportUndo, handleContactMerge, handleContactUnmerge } = await import(`${P}/routes/contacts_more.ts`);   // sales review items 86 + 105

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE_A = uuid('a'), CLIENT_A = uuid('c'), ROW = uuid('1'), ROW2 = uuid('2');
const A = { id: SITE_A, client_id: CLIENT_A, status: 'live', last_published_at: '2026-01-01T00:00:00Z', template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: 'alpha.example', netlify_site_id: 'nf-1', edition: 'presence' };
const USERS = {
  'jwt-owner': { id: uuid('3'), email: 'owner-a@example.com' },
  'jwt-coowner': { id: uuid('4'), email: 'coowner@example.com' },
  'jwt-staff': { id: uuid('5'), email: 'staff@example.com' },
  'jwt-dev': { id: uuid('6'), email: 'dev@example.com' },
  'jwt-reviewer': { id: uuid('7'), email: 'reviewer@example.com' },
  'jwt-platform': { id: uuid('8'), email: 'platform@example.com' },
  'jwt-studio': { id: uuid('9'), email: 'studio@example.com' },
};
const principalOf = (jwt, extra = {}) => ({ kind: 'client', userId: USERS[jwt].id, tenantId: null, role: 'client', email: USERS[jwt].email, jwt, requestId: 'test', ...extra });
const seated = (jwt, role) => principalOf(jwt, { member: { site_id: SITE_A, role } });
const SEATS = [['business_owner', 'jwt-coowner'], ['business_staff', 'jwt-staff'], ['developer', 'jwt-dev']];
const owner = () => principalOf('jwt-owner');
const scopedStudio = () => principalOf('jwt-studio', { scope: { site_id: SITE_A, name: 'Alpha' } });
const platformStaff = () => principalOf('jwt-platform', { kind: 'staff', role: 'owner' });

/* ── a tiny PostgREST: seats are real rows; any other read by the service role or the owner gets a row ── */
const STATUS = { presence_estimates: 'draft', presence_recurring_invoices: 'active', presence_launches: 'draft', presence_invoices: 'open', presence_publishes: 'live', presence_media: 'approved', presence_proposals: 'draft', presence_contracts: 'draft', presence_infra_plans: 'proposed', presence_connection_writes: 'proposed' };
const rowOf = (table, id) => ({ id: id || ROW, site_id: SITE_A, status: STATUS[table] || 'draft', name: 'Thing', title: 'Thing', email: 'someone@example.com', metadata: {}, storage_path: `${SITE_A}/a.jpg`, mime: 'image/jpeg', bytes: 10, alt_text: 'a photo', stage: 'lead', deal_id: ROW, contact_id: ROW, project_id: ROW, client_id: CLIENT_A, snapshot_id: ROW, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null });
let seats, siteRow, calls, outside, failSeatReads, fixture;
function reset(fx = {}) {
  const seat = (jwt, role) => ({ id: crypto.randomUUID(), site_id: SITE_A, email: USERS[jwt].email, user_id: USERS[jwt].id, role, status: 'active', created_at: '2026-01-01T00:00:00Z' });
  seats = [seat('jwt-coowner', 'business_owner'), seat('jwt-staff', 'business_staff'), seat('jwt-dev', 'developer'), seat('jwt-reviewer', 'client_reviewer')];
  siteRow = { ...A, ...(fx.site || {}) };
  calls = []; outside = []; failSeatReads = false; fixture = fx;
}
const reply = (body, status = 200) => new Response(status === 204 ? null : (body === null ? '' : JSON.stringify(body)), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url), 'http://stub.local');
  const headers = new Headers(init.headers);
  const token = (headers.get('Authorization') || '').replace(/^Bearer /, '');
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname !== 'stub.local') { outside.push(`${method} ${u.hostname}`); return reply({}, 404); }
  if (u.pathname === '/auth/v1/user') return USERS[token] ? reply(USERS[token]) : reply({}, 401);
  if (u.pathname.startsWith('/storage/v1/')) { if (method !== 'GET') calls.push({ table: 'storage', method }); return reply({ signedURL: '/x' }); }
  if (!u.pathname.startsWith('/rest/v1/')) return reply({}, 404);
  const table = u.pathname.replace('/rest/v1/', '');
  const seesAll = token === 'SERVICE-KEY' || token === 'jwt-owner';
  const prefer = headers.get('Prefer') || '';
  const query = decodeURIComponent(u.search);
  if (method !== 'GET' && method !== 'HEAD') calls.push({ table, method, role: token === 'SERVICE-KEY' ? 'service' : 'user' });
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
  if (table === 'presence_site_members') {
    if (method !== 'GET') return reply([]);
    if (failSeatReads || token !== 'SERVICE-KEY') return reply({ message: 'boom' }, 500);
    const who = Object.values(USERS).find((x) => query.includes(`user_id.eq.${x.id}`));
    return reply(seats.filter((s) => s.status === 'active' && (!who || s.user_id === who.id)));
  }
  if (table === 'presence_sites') return method === 'GET' ? reply([siteRow]) : reply([siteRow]);
  const eqs = Object.fromEntries([...u.searchParams.entries()].filter(([, v]) => v.startsWith('eq.')).map(([k, v]) => [k, v.slice(3)]));
  const row = () => ({ ...rowOf(table, eqs.id), ...(fixture.rows?.[table] || {}), ...eqs });
  if (method === 'GET') {
    if (!seesAll || (fixture.only && !fixture.only.includes(table)) || fixture.empty?.includes(table)) return reply([]);
    if (table === 'presence_publishes' && /status=(in\.\(queued|eq\.deploying|eq\.queued)/.test(query)) return reply([]);
    return reply([row()]);
  }
  const body = init.body ? JSON.parse(init.body) : null;
  if (!seesAll) return method === 'POST' ? reply({ code: '42501' }, 403) : reply([]);
  if (method === 'DELETE') return prefer.includes('representation') ? reply([row()]) : reply(null, 204);
  return prefer.includes('representation') ? reply([{ ...row(), ...(Array.isArray(body) ? body[0] : body) }], method === 'POST' ? 201 : 200) : reply(null, method === 'POST' ? 201 : 200);
};

const cors = {};
const quiet = (fn) => async (...a) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(...a); } finally { console.error = e; console.warn = w; } };
const pathOf = (name) => name.split(' ')[1].replaceAll(':id2', ROW2).replaceAll(':id', ROW).replaceAll(':key', 'google_search_console');
const methodOf = (name) => name.split(' ')[0];
const req = (method, route, body) => new Request(`http://stub.local/functions/v1/presence${route}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const answer = async (res) => ({ status: res.status, body: await res.json().catch(() => null) });
const wrote = () => calls.filter((c) => !(c.table === 'presence_site_members' && c.method === 'PATCH')).length;
const reached = () => wrote() > 0 || outside.length > 0;

// ═══ the decided list. Every write a member reaches off the content path. ═══
const DECIDED = {
  delete: [
    'DELETE /assets/:id', 'DELETE /bookings/types/:id', 'DELETE /content-library/:id', 'DELETE /knowledge/docs/:id',
    'DELETE /media/:id', 'DELETE /projects/:id/deliverables/:id2', 'DELETE /publishes/checkpoints/:id',
    'DELETE /redirects/:id', 'DELETE /sales/contacts/:id', 'DELETE /sales/contracts/:id', 'DELETE /sales/deals/:id',
    'DELETE /sales/proposals/:id', 'DELETE /sales/templates/:id', 'POST /comments/:id/delete',
    'POST /sales/deals/:id/retainer/cancel', 'POST /sales/invoices/:id/void', 'DELETE /broadcasts/lists/:id', 'DELETE /broadcasts/:id',   // sales item 375: a saved update nobody was sent
    'POST /client/retainers/:id/cancel',   // sales item 117: a client stopping their own retainer is the owner's call
    'DELETE /sales/estimates/:id', 'POST /sales/recurring/:id/stop',   // sales review item 47
    'POST /sales/contracts/:id/withdraw',   // sales item 181: taking back a sent agreement, like voiding an invoice
    'POST /sales/proposals/:id/withdraw',   // sales item 321: withdrawing a sent proposal, the same
    'DELETE /sales/prospects/:id',   // sales review item 112: taking a prospect off the list
    'DELETE /forms/inbox/:id',   // builder list item 203: an enquiry and its files go for good
    'POST /sales/contacts/:id/erase',   // builder item 546: erasing a person for good
    'POST /people/erase',   // builder item 794: the same erase, found by their record or by an email alone
    'POST /people/erasures/:id/again',   // builder item 794: erasing again the people a restore brought back
    // sales review items 86 + 105: undoing an import takes people off; a merge folds a record away (and back)
    'POST /sales/contacts/imports/:id/undo', 'POST /sales/contacts/:id/merge', 'POST /sales/contacts/:id/unmerge',
    'POST /sales/invoices/:id/payment/undo',   // sales review item 77: taking back a recorded payment changes the books, like a void
    'POST /sales/invoices/:id/money-back',   // sales item 165: money given back by hand changes the books, like an undo
    'POST /sales/invoices/:id/money-back/undo',   // sales item 225: taking money given back off changes the books the same way
    'DELETE /sales/costs/:id',   // sales item 176: removing a cost changes the books
    'DELETE /projects/templates/:id',   // sales item 106: removing a saved project template
    'DELETE /projects/:id',   // builder item 954: a project off Projects and its client's portal, kept in Recently deleted
    'DELETE /sales/todo-templates/:id',   // sales item 106: removing a saved to-do list
    'DELETE /assets/:id/forever',   // builder list item 218: a file in the Trash deleted for good, like the Delete that put it there
    'POST /sales/customers/:id/delete',   // builder list item 241: a customer added by mistake leaves Customers (their website to the Trash or kept)
  ],
  configure: [
    'DELETE /foundations/domain', 'POST /foundations/domain', 'POST /foundations/prepare',
    'POST /foundations/domain/forward', 'DELETE /foundations/domain/forward',   // builder list item 174
    'POST /foundations/records',   // builder item 550: a domain's records, on a domain the studio runs
    'POST /domains/shop/buy', 'POST /domains/shop/settings', 'POST /domains/shop/renew', 'POST /domains/shop/owner', 'POST /domains/shop/nameservers',
    'POST /domains/shop/auth-code', 'POST /domains/shop/forwarding', 'DELETE /domains/shop/forwarding', 'POST /domains/shop/transfer', 'POST /domains/shop/transfer/cancel',
    'PUT /domains/shop/price',   // builder item 519: a domain bought or kept here is a domain setting
    'POST /preview/settings', 'POST /site/offline', 'POST /site/online', 'POST /site/password', 'PUT /bookings/settings',
    'POST /site/coming-soon',   // builder list item 158: a Coming soon page before the first publish, a setting like taking the site offline
    'PUT /sales/contacts/fields', 'PUT /sales/stages', 'POST /calendar/link', 'DELETE /calendar/link',
    'POST /email/log-address', 'DELETE /email/log-address',
    'PUT /sales/time/report',   // sales item 199: the tick is a report setting
    'PUT /report/monthly', 'POST /report/monthly/preview',   // builder list item 58
    'PUT /broadcasts/welcome', 'POST /broadcasts/welcome/test',   // builder list item 221: the welcome email to each new person on the list
    'POST /reviews/google-link',   // sales review item 115: where Google review requests send people is a setting
    'POST /sales/setup',   // sales item 105: hiding Home's setup strip
    'PUT /sales/auto-reminders',   // sales item 390: the one reminder about a document
    'PUT /sales/goal-ai',   // sales item 94: the month's goal (the AI help switch in it is the owner's alone, said by the route)
  ],
  approve: [
    'POST /approvals/:id/decide', 'POST /assets/:id/status', 'POST /client/approvals/:id/decide',
    'POST /connections/:key/write/:id/decide', 'POST /foundations/plans/:id/decide', 'POST /launches/:id/decide',
    'POST /visual/plans/:id/decide',
  ],
  connect: [
    'DELETE /monitor/connection', 'POST /connections/:key/callback', 'POST /connections/:key/connect',
    'POST /connections/:key/disconnect', 'POST /connections/:key/property', 'POST /connections/:key/refresh',
    'POST /connections/:key/write/:id/execute', 'POST /connections/:key/write/:id/rollback',
    'POST /connections/:key/write/prepare', 'POST /connections/ask', 'POST /monitor/connect', 'POST /monitor/verify',
  ],
  publish: [
    'POST /broadcasts/:id/send', 'POST /launches/:id/promote', 'POST /launches/:id/rollback',
    'POST /launches/:id/schedule', 'POST /preview/promote', 'POST /publish', 'POST /restore', 'POST /schedule',
    'POST /schedule/:id/cancel',
    'POST /posts/:id/publish', 'POST /posts/:id/unpublish',   // builder list item 40: one blog post onto (or off) the live site
  ],
  comment: [
    'POST /client/projects/:id/messages', 'POST /client/support', 'POST /client/support/:id/messages',
    'POST /client/surveys/:id/respond', 'POST /comments', 'POST /comments/:id/resolve',
    'POST /projects/:id/messages', 'POST /support/:id/messages', 'POST /surveys/:id/respond',
    'POST /client/approvals/:id/notes',   // builder list item 179: a note on one part of the website draft
    'POST /client/ask', 'POST /client/ask/:id/send',   // builder list item 235: a question to the portal's AI, and sending it on to the studio, as a message is
  ],
  edit: [
    'PATCH /assets/:id', 'PATCH /bookings/types/:id', 'PATCH /broadcasts/:id', 'PATCH /projects/:id',
    'PATCH /projects/:id/deliverables/:id2', 'PATCH /projects/:id/milestones/:id2', 'PATCH /projects/:id/tasks/:id2', 'PATCH /projects/:id/asks/:id2',   // builder item 1062: one taken back
    'PATCH /sales/contacts/:id', 'PATCH /sales/deal-tasks/:id', 'PATCH /sales/deals/:id', 'PATCH /support/:id',
    'PATCH /sales/invoices/:id', 'POST /sales/invoices/:id/remind',   // sales items 162, 166: changing an unpaid invoice and a reminder now are everyday bookkeeping, like sending it
    'POST /sales/invoices/:id/not-paid', 'POST /sales/deals/:id/costs', 'PATCH /sales/costs/:id', 'POST /sales/time', 'PATCH /sales/time/:id', 'DELETE /sales/time/:id', 'POST /sales/statement/email',   // sales items 172, 176, 171
    'POST /sales/invoices/:id/waive-late-fee',   // sales item 224: taking a late fee off an unpaid invoice is a change to it, like Change
    'POST /sales/documents/remind',   // sales item 180: re-sending a client's link, once
    'POST /sales/drafts/send',   // sales item 210: one drafted follow-up, on one press
    'POST /visibility/check', 'PUT /visibility/follow', 'PUT /visibility/phrases', 'PUT /site/usable', 'PUT /visibility/ai/questions', 'POST /approve/send', 'POST /assets/:id/duplicate', 'POST /assets/:id/remove-background', 'POST /assets/:id/cutout',
    'POST /assets/:id/replace', 'POST /assets/:id/rollback', 'POST /assets/:id/suggest', 'POST /assets/bulk', 'POST /assets/folders/move',
    'POST /assets/:id/put-back',   // builder list item 218: taking a file out of the Trash deletes nothing
    'POST /assets/words', 'POST /media/words',   // builder item 776: drafting the photos' descriptions, and saving them, as changing one is
    'POST /bookings/appointments/:id/cancel', 'POST /bookings/appointments/:id/complete',
    'POST /bookings/appointments/:id/confirm', 'POST /bookings/appointments/:id/no_show', 'POST /bookings/types', 'PUT /offerings/:id/booking',   // builder item 740
    'POST /bookings/appointments', 'POST /bookings/appointments/:id/move',   // builder item 544: a phone booking added, or one moved, like confirming one
    'POST /brand/reports/:id/dismiss', 'POST /brand/review', 'POST /broadcasts', 'POST /broadcasts/lists', 'POST /broadcasts/:id/cancel',
    'POST /broadcasts/:id/test',   // bold redesign: "Send me a test" goes only to the member's own address
    'POST /sales/invoices/test',   // builder list item 175: a sample invoice email to the member's own address; nothing is made or charged
    'POST /broadcasts/draft-assist', 'POST /client/projects/:id/tasks/:id2/done',
    'POST /client/projects/:id/upload-url', 'POST /client/projects/:id/uploads',
    'POST /coach/opportunities/:id/decide', 'POST /coach/run', 'POST /content-library', 'POST /editor/improve',
    'POST /forms/inbox/:id', 'POST /forms/inbox/:id/reply', 'POST /knowledge/import', 'POST /launches',
    'POST /launches/:id/cancel', 'POST /launches/:id/recapture', 'POST /media/upload-url',
    'POST /moments/:id/dismiss', 'POST /preview/publish',
    'POST /preview/section', 'POST /preview/share-link', 'POST /projects', 'POST /projects/:id/approvals', 'POST /projects/:id/checklist',
    'POST /projects/:id/deliverables', 'POST /projects/:id/deliverables/upload-url', 'POST /projects/:id/milestones',
    'POST /projects/:id/status', 'POST /projects/:id/surveys', 'POST /projects/:id/tasks',
    'POST /projects/:id/asks', 'POST /projects/:id/wrap/review',   // builder item 810: Ask the client's one door; Wrap up's review ask (the same email as POST /reviews/request)
    'POST /publishes/:id/label', 'POST /publishes/checkpoints', 'POST /publishes/checkpoints/:id/restore',
    'PUT /publishes/stars',   // builder item 158: starring a version is edit, as naming one is
    'POST /page-locks',   // builder items 48 and 120: a page's password, as editing the page's settings is
    'POST /redirects', 'POST /restore-to-draft', 'POST /review/reports/:id/dismiss', 'POST /review/run',
    'POST /redirects/old', 'POST /redirects/old/check',   // builder item 524: keeping the old site's page list and checking each old address, as forwarding them is
    'POST /move/mark',   // builder item 525: marking a move's outside step done
    'POST /import/old-site/plan', 'POST /import/old-site/bring',   // builder item 535: an old website into the draft, as writing its pages is
    'POST /reviews/:id/approve', 'POST /reviews/:id/hide', 'POST /reviews/:id/reply', 'POST /sales/contacts',
    'POST /reviews/google/:id/show', 'POST /reviews/google/:id/reply',   // builder items 545 and 378: a Google review on the site's wall, and a reply on Google, as with the site's own reviews
    'POST /sales/contacts/:id/restore', 'POST /sales/deals/:id/restore', 'POST /sales/enquiries/:id/restore',   // builder item 546: an enquiry back, like a contact
    'POST /sales/contracts/:id/send', 'POST /sales/contracts/:id/term',
    'POST /sales/customers/:id/restore', 'POST /sales/customers/:id/invite', 'POST /sales/customers/:id/website', 'POST /sales/customers/:id/owner',   // builder list item 241: a deleted customer back; their portal invite, like a deal's resend-invite; a site they keep elsewhere; who gets the invoices after a site changed hands (sales item 421), as a deal’s person is
    'POST /sales/customers', 'POST /sales/deals', 'POST /sales/deals/:id/activity',
    'POST /sales/tasks', 'POST /sales/people/activity',   // sales items 85 and 106: to-dos and calls for anyone
    'PATCH /sales/logs/:id',   // sales item 186: correct or remove a call, email, meeting or note you logged
    'POST /sales/email',   // sales item 80: an email from the record, like the reply to an enquiry
    'POST /handover/notify',   // sales item 93: the hand-over pack email (only a studio scoped in gets past the route)
    'POST /sales/ai/draft', 'POST /sales/ai/summary',   // sales item 94: a draft only fills the box; a summary is kept on the record
    'POST /sales/deals/:id/contracts', 'POST /sales/deals/:id/convert', 'POST /sales/deals/:id/invoice',
    'POST /sales/deals/:id/proposals', 'POST /sales/deals/:id/resend-invite', 'POST /sales/deals/:id/retainer',
    'POST /sales/deals/:id/schedule', 'POST /sales/deals/:id/send', 'POST /sales/deals/:id/stage',
    'POST /sales/deals/:id/tasks', 'POST /sales/invoices/:id/send', 'POST /sales/proposals/:id/revise',
    'POST /sales/proposals/:id/send', 'POST /sales/templates', 'POST /stock/import', 'POST /support',
    'POST /visual/generate', 'POST /visual/plans/:id/edit', 'POST /visual/plans/:id/vary',
    'POST /writer/drafts/:id/accept', 'POST /writer/drafts/:id/discard', 'POST /writer/generate',
    'POST /writer/rewrite', 'PUT /content-library/:id', 'PUT /media/:id', 'PUT /sales/services', 'PUT /service/faq',
    'PUT /service/saved-replies', 'PUT /sales/views',
    // sales review item 47: estimates and recurring invoices (stopping one is delete, above)
    'POST /sales/deals/:id/estimates', 'POST /sales/estimates/:id/send', 'POST /sales/estimates/:id/proposal', 'POST /sales/estimates/:id/invoice',
    'POST /sales/estimates/:id/revise', 'PATCH /sales/estimates/:id', 'PATCH /sales/proposals/:id',   // sales item 183: a draft changed, a next version
    'POST /sales/deals/:id/recurring', 'PATCH /sales/recurring/:id', 'POST /sales/recurring/:id/pause', 'POST /sales/recurring/:id/resume', 'POST /sales/recurring/:id/skip',
    // sales review item 112: prospecting — find, save, move along, start the deal; the draft only returns words
    'POST /sales/prospects', 'POST /sales/prospects/discover', 'PATCH /sales/prospects/:id',
    'POST /sales/prospects/:id/convert', 'POST /sales/prospects/:id/draft',
    'POST /sales/prospects/:id/pack',   // sales review item 113: the pitch pack build
    'POST /sales/contacts/imports',   // sales review item 86: starting an import (each row is a POST /sales/contacts)
    'POST /sales/invoices/:id/payment',   // sales review item 77: recording a check, cash, transfer or Zelle payment
    'POST /sales/deals/:id/retainer/card-link', 'POST /client/retainers/:id/card',   // sales item 129: Stripe's page for a new card keeps a retainer paid and stops nothing
    'POST /projects/templates',   // sales item 106: saving a project as a template
    'POST /projects/names',   // sales item 476: the list of projects with their deal's title, looked at
    'POST /projects/:id/restore',   // builder item 954: a deleted project back, like a contact
    'POST /sales/todo-templates', 'POST /sales/deals/:id/tasks/from-template',   // sales item 106: saving a deal's to-dos as a list, and adding one to a deal
    'POST /sales/deals/:id/proposals/page', 'PUT /sales/proposals/:id/page',   // sales item 178: starting a proposal page and changing its draft, like the price list
  ],
  open: [
    'POST /people/find', 'POST /people/data',   // builder item 794: they write nothing and check the role themselves
    'DELETE /crm/notes/:id', 'POST /client/notifications/read', 'POST /concierge/ask', 'POST /crm/notes',
    'POST /crm/notes/:id/pin', 'POST /dev/brand-kit/apply', 'POST /notifications/read', 'POST /portal/members',
    'POST /portal/members/:id/revoke', 'POST /portal/shares', 'POST /threads/read', 'PUT /dev/brand-kit',
    'PUT /dev/customization', 'PUT /site/template', 'POST /portal/studio-requests/:id/accept', 'POST /portal/studio-requests/:id/decline',
    // builder item 53: a seat's role changes like the invite (the route asks for the invite capability);
    // only the owner, or their studio asking the owner, can start or stop a transfer (the route refuses anyone else)
    'POST /portal/members/:id/role', 'POST /portal/transfer', 'POST /portal/transfer/cancel',
    'POST /foundations/plans/:id/done',   // builder item 193: studio-only, checked by the route itself
    'POST /pages/from-saved',   // builder item 216: studio-only, checked by the route itself
    'PUT /site/publish-lock',   // builder item 214: the studio, platform staff, or the owner of a site no studio looks after, checked by the route itself
    'POST /bookings/stripe/connect', 'POST /bookings/stripe/disconnect',   // builder item 312: the owner or their studio only, checked by the route itself
    'POST /bookings/stripe/refresh',   // builder item 312: reads the account from Stripe again; writes only what Stripe says
  ],
};
const ALL = Object.entries(DECIDED).flatMap(([need, names]) => names.map((name) => ({ name, need })));

// ═══ 1. the list says what was decided ═══
{
  for (const { name, need } of ALL) ok(`list: ${name} needs ${need}`, memberWriteNeeds(pathOf(name), methodOf(name)) === need, String(memberWriteNeeds(pathOf(name), methodOf(name))));
  ok('list: nothing was classified twice', new Set(ALL.map((r) => r.name)).size === ALL.length);
  const has = (need, ...names) => names.every((n) => DECIDED[need].includes(n));
  ok('decided: withdrawing an invoice and cancelling a retainer count as delete', has('delete', 'POST /sales/invoices/:id/void', 'POST /sales/deals/:id/retainer/cancel'));
  ok('decided: taking the site offline and back is configure, not publish', has('configure', 'POST /site/offline', 'POST /site/online'));
  ok('decided: a visitor password is configure, like taking the site offline (list item 175)', has('configure', 'POST /site/password'));
  ok('decided: a Coming soon page is configure, like taking the site offline (builder list item 158)', has('configure', 'POST /site/coming-soon'));
  ok('decided: removing the domain is configure, so a developer keeps it', has('configure', 'DELETE /foundations/domain'));
  ok('decided: the everyday lists stay edit', has('edit', 'PUT /sales/services', 'PUT /service/faq', 'PUT /service/saved-replies', 'POST /bookings/types', 'PATCH /bookings/types/:id', 'POST /redirects'));
  ok('decided: archiving a file is not deleting it', has('edit', 'POST /assets/bulk') && has('approve', 'POST /assets/:id/status'));
  ok('decided: stopping a recurring invoice is delete, like cancelling a retainer; staff can still start, change, pause and skip one', has('delete', 'POST /sales/recurring/:id/stop') && has('edit', 'POST /sales/deals/:id/recurring', 'PATCH /sales/recurring/:id', 'POST /sales/recurring/:id/pause', 'POST /sales/recurring/:id/skip'));
  ok('decided: removing a draft estimate is delete; sending one and turning it into a draft proposal or invoice is edit', has('delete', 'DELETE /sales/estimates/:id') && has('edit', 'POST /sales/estimates/:id/send', 'POST /sales/estimates/:id/proposal', 'POST /sales/estimates/:id/invoice'));
  ok('decided: staff can still send what they can\'t withdraw', has('edit', 'POST /sales/deals/:id/invoice', 'POST /sales/invoices/:id/send') && has('publish', 'POST /broadcasts/:id/send'));

  const CONTENT = [['PUT', '/identity'], ['PUT', '/location'], ['PUT', '/settings'], ['PUT', '/brand/profile'], ['POST', '/pages/duplicate'], ['POST', `/pages/deleted/${ROW}/restore`], ['POST', `/posts/${ROW}/restore`], ['POST', `/offerings/${ROW}/restore`], ['POST', '/offerings'], ['PUT', `/posts/${ROW}`], ['DELETE', `/faqs/${ROW}`]];
  ok('list: the content routes answer from contentWriteNeeds, and only there', CONTENT.every(([m, r]) => contentWriteNeeds(r, m) !== null && memberWriteNeeds(r, m) === null));
  ok('list: nothing here is on the content path', ALL.every(({ name }) => contentWriteNeeds(pathOf(name), methodOf(name)) === null));
  ok('list: a read is not its business', memberWriteNeeds('/media', 'GET') === null && memberWriteNeeds('/export', 'GET') === null);
}

// ═══ 2. what the gate does with it, for every role, on every route ═══
{
  for (const role of SITE_ROLES) {
    const wrong = [];
    for (const { name, need } of ALL) {
      const seat = { site_id: SITE_A, role };
      const r = await memberWriteGate(req(methodOf(name), pathOf(name), {}), pathOf(name), methodOf(name), seat, cors);
      const allowed = need === 'open' || siteCan(role, need);
      if ((r === null) !== allowed || (r && r.status !== 403) || seat.cleared) wrong.push(name);
    }
    ok(`gate: ${role} gets exactly what the table gives, and is never cleared for siteDb`, wrong.length === 0, wrong.join(', '));
  }
  const refused = (role, cap) => ALL.filter(({ need }) => need === cap && !siteCan(role, cap)).length;
  ok('gate: staff lose delete and configure', refused('business_staff', 'delete') === DECIDED.delete.length && refused('business_staff', 'configure') === DECIDED.configure.length);
  // builder item 495: a Developer is a Designer plus the code tools, so settings, connections and
  // approving went with the business; publishing is their seat's switch (seatCan), never the role
  ok('gate: a developer loses delete, configure, connect and approve', ['delete', 'configure', 'connect', 'approve'].every((c) => refused('developer', c) === DECIDED[c].length));
  ok('gate: an owner seat loses nothing', ['delete', 'configure', 'edit', 'publish', 'connect', 'approve', 'comment'].every((c) => refused('business_owner', c) === 0));
  ok('gate: staff keep everything else; a developer keeps editing and notes', ['edit', 'publish', 'connect', 'approve', 'comment'].every((c) => refused('business_staff', c) === 0) && ['edit', 'comment'].every((c) => refused('developer', c) === 0));

  const UNLISTED = [['POST', '/brand-new-route'], ['DELETE', `/support/${ROW}`], ['DELETE', `/media/${ROW}/extra`], ['DELETE', '/media/not-a-uuid'], ['PUT', `/redirects/${ROW}`], ['PATCH', '/publish']];
  for (const [m, r] of UNLISTED) {
    for (const role of SITE_ROLES) {
      const res = await memberWriteGate(req(m, r, {}), r, m, { site_id: SITE_A, role }, cors);
      ok(`gate: ${m} ${r} is on no list, so ${role} is refused`, res?.status === 403);
    }
  }
  const seat = { site_id: SITE_A, role: 'business_staff' };
  ok('gate: a content write they may make is still cleared for siteDb', await memberWriteGate(req('PUT', '/identity', {}), '/identity', 'PUT', seat, cors) === null && seat.cleared === true);
  await memberWriteGate(req('POST', '/publish', {}), '/publish', 'POST', seat, cors);
  ok('gate: …and a write off that path resets it, so siteDb stays shut', seat.cleared === false);
}

// ═══ 3. a reviewer keeps exactly what the boundary gives them ═══
{
  const REVIEWER = ALL.filter(({ name }) => reviewerAllowed(pathOf(name), methodOf(name)));
  ok('reviewer: the boundary lets through the four sign-offs and nothing else on this list',
    JSON.stringify(REVIEWER.map((r) => r.name).sort()) === JSON.stringify(['POST /assets/:id/status', 'POST /connections/:key/write/:id/decide', 'POST /foundations/plans/:id/decide', 'POST /launches/:id/decide']), REVIEWER.map((r) => r.name).join(', '));
  ok('reviewer: all four need approve, which the table gives them', REVIEWER.every((r) => r.need === 'approve') && siteCan('client_reviewer', 'approve'));
  for (const { name } of REVIEWER) ok(`reviewer: the gate passes ${name}`, await memberWriteGate(req('POST', pathOf(name), {}), pathOf(name), 'POST', { site_id: SITE_A, role: 'client_reviewer' }, cors) === null);
}

// ═══ 4. every route that changed, through the gate and the real handler ═══
// builder item 794: an erase's fingerprints for the stand-in's own address, so Erase again finds it
const ERASE_MARKS = (await import('../../supabase/functions/presence/lib/person_copy.ts')).eraseMarks(SITE_A, ['someone@example.com'], '');
const CHANGED = [
  { name: 'DELETE /media/:id', fx: { only: ['presence_media'] }, run: (r, p) => handleMediaDelete(A, p, ROW, cors) },
  { name: 'DELETE /assets/:id', fx: { only: ['presence_media'] }, run: (r, p) => handleAssetDelete(A, p, ROW, cors) },
  { name: 'DELETE /assets/:id/forever', fx: { only: ['presence_media'] }, run: (r, p) => handleAssetDeleteForGood(A, p, ROW, cors) },   // builder list item 218
  { name: 'DELETE /redirects/:id', run: (r, p) => handleRedirectDelete(A, p, ROW, cors) },
  { name: 'DELETE /content-library/:id', run: (r, p) => handleContentLibraryDelete(A, p, ROW, cors) },
  { name: 'DELETE /publishes/checkpoints/:id', run: (r, p) => handleCheckpointDelete(A, p, ROW, cors) },
  { name: 'DELETE /bookings/types/:id', run: (r, p) => handleBookingTypeDelete(A, ROW, p, cors) },
  { name: 'DELETE /knowledge/docs/:id', run: (r, p) => handleKnowledgeDelete(A, ROW, p, cors) },
  { name: 'POST /comments/:id/delete', run: (r, p) => handleCommentDelete(A, p, ROW, cors) },
  { name: 'DELETE /sales/contacts/:id', query: '?confirm=1', run: (r, p) => handleSalesContact(r, A, p, ROW, cors) },
  { name: 'DELETE /sales/deals/:id', run: (r, p) => handleSalesDeal(r, A, p, ROW, cors) },
  { name: 'DELETE /sales/proposals/:id', run: (r, p) => handleSalesProposalDelete(A, p, ROW, cors) },
  { name: 'DELETE /sales/contracts/:id', run: (r, p) => handleSalesContractDelete(A, p, ROW, cors) },
  { name: 'DELETE /sales/templates/:id', run: (r, p) => handleSalesTemplateDelete(A, ROW, cors) },
  { name: 'DELETE /projects/:id', run: async (r, p) => (await import('../../supabase/functions/presence/routes/project_delete.ts')).handleProjectDelete(p.jwt, A, p, ROW, cors) },   // builder item 954
  { name: 'DELETE /projects/templates/:id', fx: { only: ['presence_sales_templates'], rows: { presence_sales_templates: { body: JSON.stringify([{ id: ROW, name: 'Website build', milestones: [{ title: 'Kickoff', tasks: [{ title: 'Brief' }] }], created_at: '2026-11-11T00:00:00Z' }]), updated_at: '2026-11-11T00:00:00Z' } } }, run: (r, p) => handleProjectTemplates(r, p.jwt, A, p, ROW, cors) },   // sales item 106
  { name: 'DELETE /sales/todo-templates/:id', fx: { only: ['presence_sales_templates'], rows: { presence_sales_templates: { body: JSON.stringify([{ id: ROW, name: 'Website kickoff', items: [{ title: 'Send the contract', days: 2 }], created_at: '2026-11-11T00:00:00Z' }]), updated_at: '2026-11-11T00:00:00Z' } } }, run: (r, p) => handleTodoTemplates(r, A, p, ROW, cors) },   // sales item 106
  { name: 'DELETE /projects/:id/deliverables/:id2', run: (r, p) => handleDeliverable(r, p.jwt, A, p, ROW, ROW2, cors) },
  { name: 'POST /sales/invoices/:id/void', run: (r, p) => handleSalesInvoiceVoid(A, p, ROW, cors) },
  { name: 'POST /sales/contracts/:id/withdraw', fx: { rows: { presence_contracts: { status: 'sent' } } }, run: (r, p) => handleSalesContractWithdraw(A, p, ROW, cors) },
  { name: 'POST /sales/proposals/:id/withdraw', fx: { rows: { presence_proposals: { status: 'sent' } } }, run: (r, p) => handleSalesProposalWithdraw(A, p, ROW, cors) },   // sales item 321: only a sent one is withdrawn   // sales item 181: only a sent one is taken back
  { name: 'DELETE /broadcasts/:id', fx: { only: ['presence_broadcasts'], rows: { presence_broadcasts: { status: 'draft' } } }, run: () => handleBroadcastDelete(A, ROW, cors) },   // sales item 375
  { name: 'DELETE /broadcasts/lists/:id', fx: { only: ['presence_sales_templates'], rows: { presence_sales_templates: { body: JSON.stringify([{ id: ROW, name: 'Picked', people: [{ email: 'a@example.com' }], created_at: '2026-01-01T00:00:00Z' }]) } } }, run: (r, p) => handleBroadcastListDelete(A, p, ROW, cors) },
  { name: 'POST /sales/deals/:id/retainer/cancel', fx: { rows: { presence_deals: { retainer: { status: 'pending' } } } }, run: (r, p) => handleSalesRetainerCancel(r, A, p, ROW, cors) },
  { name: 'POST /client/retainers/:id/cancel', fx: { rows: { presence_deals: { retainer: { status: 'active' } } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/client_retainers.ts')).handleClientRetainerCancel(r, A, p, ROW, cors) },   // sales item 117
  { name: 'DELETE /sales/estimates/:id', run: (r, p) => handleEstimateDelete(A, p, ROW, cors) },     // sales review item 47
  { name: 'DELETE /sales/prospects/:id', run: (r, p) => handleProspect(r, A, p, ROW, cors) },     // sales review item 112
  { name: 'DELETE /forms/inbox/:id', run: (r, p) => handleFormDelete(A, ROW, cors) },     // builder list item 203
  { name: 'POST /sales/contacts/:id/erase', body: { confirm: 'erase' }, fx: { rows: { presence_contacts: { email: '' } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/erase_person.ts')).handleErasePerson(r, 'POST', A, p, ROW, cors) },     // builder item 546: someone with no email confirms with the word
  { name: 'POST /people/erase', body: { contact: ROW, confirm: 'erase' }, fx: { rows: { presence_contacts: { email: '' } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/erase_person.ts')).handlePeopleErase(r, 'POST', A, p, cors) },     // builder item 794
  { name: 'POST /people/erasures/:id/again', body: { confirm: 'erase', people: [`c:${ROW}`] }, fx: { rows: { presence_erasures: { marks: ERASE_MARKS } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/erase_person.ts')).handleEraseAgain(r, 'POST', A, p, ROW, cors) },     // builder item 794: the stand-in's address carries the erase's fingerprint
  { name: 'POST /sales/recurring/:id/stop', run: (r, p) => handleRecurringAction(r, A, p, ROW, 'stop', cors) },
  // sales review items 86 + 105
  { name: 'POST /sales/contacts/imports/:id/undo', fx: { rows: { presence_contact_imports: { created_at: new Date().toISOString(), undone_at: null } } }, run: (r, p) => handleContactImportUndo(r, A, p, ROW, cors) },
  { name: 'POST /sales/contacts/:id/merge', body: { from: ROW2, confirm: true }, fx: { rows: { presence_contacts: { client_id: null, deleted_at: null } } }, run: (r, p) => handleContactMerge(r, A, p, ROW, cors) },
  { name: 'POST /sales/contacts/:id/unmerge', fx: { rows: { presence_contacts: { merged_into: ROW2, merge_record: { at: new Date().toISOString(), into: ROW2, moved: { deals: [], appointments: [], reviews: [] }, keep_before: {}, keep_after: {} } } } }, run: (r, p) => handleContactUnmerge(r, A, p, ROW, cors) },
  { name: 'POST /sales/customers/:id/delete', body: { site: 'keep' }, fx: { empty: ['presence_invoices', 'presence_recurring_invoices'] }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/customers.ts')).handleCustomerDelete(r, A, p, ROW, cors) },   // builder list item 241
  { name: 'POST /sales/invoices/:id/payment/undo', fx: { rows: { presence_invoices: { status: 'paid', paid_method: 'check', payment_for: null } } }, run: (r, p) => handleInvoicePaymentUndo(r, A, p, ROW, cors) },   // sales review item 77
  { name: 'DELETE /sales/costs/:id', fx: { rows: { presence_customer_costs: { invoice_id: null, deleted_at: null } } }, run: (r, p) => handleCost(r, A, p, ROW, cors) },   // sales item 176
  { name: 'POST /sales/invoices/:id/money-back', body: { amount_cents: 100, on: '2020-01-02', method: 'check' }, fx: { rows: { presence_invoices: { status: 'paid', paid_method: 'check', payment_for: null, amount_cents: 100000, refunded_cents: 0 } } }, run: (r, p) => handleInvoiceMoneyBack(r, A, p, ROW, cors) },   // sales item 165
  { name: 'POST /sales/invoices/:id/money-back/undo', body: { return_id: ROW2 }, fx: { rows: { presence_invoices: { status: 'paid', paid_method: 'check', payment_for: null, amount_cents: 100000, refunded_cents: 100 }, presence_money_returns: { stripe_id: 'hand:x', amount_cents: 100, kind: 'refund' } } }, run: (r, p) => handleInvoiceMoneyBackUndo(r, A, p, ROW, cors) },   // sales item 225
  { name: 'POST /foundations/domain', body: { domain: 'beta.example' }, run: (r, p) => handleDomain(r, 'POST', A, p, cors) },
  { name: 'DELETE /foundations/domain', body: { confirm: 'alpha.example' }, run: (r, p) => handleDomain(r, 'DELETE', A, p, cors) },   // item 163: removing needs the name typed back
  { name: 'POST /foundations/domain/forward', body: { domain: 'gamma.example' }, run: (r, p) => handleDomainForward(r, 'POST', A, p, cors) },   // item 174
  { name: 'DELETE /foundations/domain/forward', body: { domain: 'gamma.example' }, run: (r, p) => handleDomainForward(r, 'DELETE', A, p, cors) },
  { name: 'POST /foundations/records', body: { action: 'add', record: { type: 'TXT', name: 'x', value: 'y' } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/dns_records.ts')).handleRecordsWrite(r, A, p, cors) },   // builder item 550
  { name: 'POST /domains/shop/buy', body: { domain: 'beta.example', expect_cents: 0, owner: { firstName: 'A', lastName: 'B', address1: '1 X St', city: 'Y', state: 'CA', zip: '90001', email: 'a@b.example', phone: '5551234567' } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopBuy(r, A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/settings', body: { autorenew: false }, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'active' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopSettings(r, A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/renew', body: { years: 1, expect_expires_at: '2027-12-06T00:00:00Z', expect_cents: 0 }, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'active' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopRenew(r, A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/owner', body: { owner: { firstName: 'A', lastName: 'B', address1: '1 X St', city: 'Y', state: 'CA', zip: '90001', email: 'a@b.example', phone: '5551234567' } }, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'active' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopOwner(r, A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/nameservers', body: { nameservers: ['ns1.name.com', 'ns2.name.com'] }, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'active' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopNameservers(r, A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/auth-code', body: {}, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'active' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopAuthCode(A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/forwarding', body: { host: 'shop', to: 'https://x.example' }, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'active' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopForwarding(r, 'POST', A, p, cors) },   // builder item 519
  { name: 'DELETE /domains/shop/forwarding', body: { id: 1 }, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'active' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopForwarding(r, 'DELETE', A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/transfer', body: { domain: 'gamma.example', auth_code: 'x' }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopTransfer(r, A, p, cors) },   // builder item 519
  { name: 'POST /domains/shop/transfer/cancel', body: {}, fx: { rows: { presence_sales_templates: { body: JSON.stringify({ registrar: 'namecom', domain: 'alpha.example', status: 'transfer_in' }) } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopTransferCancel(A, p, cors) },   // builder item 519
  { name: 'PUT /domains/shop/price', body: { markup_cents: 0 }, fx: { empty: ['presence_service_links'] }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/domain_shop.ts')).handleShopPrice(r, 'PUT', A, p, cors) },   // builder item 519
  { name: 'POST /foundations/prepare', body: { goal: 'email_auth' }, run: (r, p) => handleFoundationsPrepare(r, A, p, cors) },
  { name: 'POST /preview/settings', body: {}, run: (r, p) => handlePreviewSettings(r, A, p, cors) },
  { name: 'PUT /bookings/settings', body: { enabled: true }, run: (r, p) => handleBookingSettingsPut(r, A, p, cors) },
  { name: 'PUT /sales/contacts/fields', body: { fields: [{ label: 'A' }] }, run: (r, p) => handleSalesContactFields(r, A, p, cors) },
  { name: 'PUT /sales/stages', body: { names: { lead: 'Enquiry' } }, run: (r, p) => handleSalesStages(r, A, p, cors) },
  { name: 'POST /calendar/link', run: (r, p) => handleCalendarLink(r, A, p, cors) },     // sales review item 46
  { name: 'DELETE /calendar/link', run: (r, p) => handleCalendarLink(r, A, p, cors) },
  { name: 'POST /email/log-address', run: (r, p) => handleEmailLogAddress(r, A, p, cors) },     // sales review item 69
  { name: 'DELETE /email/log-address', run: (r, p) => handleEmailLogAddress(r, A, p, cors) },
  { name: 'POST /reviews/google-link', body: { place_id: 'ChIJTestPlace_1234' }, run: (r, p) => handleReviewGoogleLink(r, A, p, cors) },     // sales review item 115
  { name: 'POST /sales/setup', body: { hidden: true }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/setup_strip.ts')).handleSetupStrip(r, A, p, cors) },     // sales item 105: hiding Home's setup strip
  { name: 'PUT /sales/auto-reminders', body: { documents: false }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/auto_reminders.ts')).handleAutoReminders(r, A, p, cors) },   // sales item 390
  { name: 'PUT /sales/goal-ai', body: { goal_cents: 800000 }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/sales_ai.ts')).handleGoalAi(r, p.jwt || '', A, p, cors) },     // sales item 94: the month's goal
  { name: 'PUT /report/monthly', body: { note: 'A line for the client' }, run: (r, p) => handleReportPut(r, A, p, cors) },     // builder list item 58 (a line, not the switch: this stub answers every read with a row, which reads as a do-not-send entry)
  { name: 'PUT /sales/time/report', body: { client_id: ROW, show: true }, fx: { rows: { presence_service_links: { customer_site_id: ROW2 }, presence_agencies: { id: ROW, home_site_id: SITE_A, status: 'active' }, presence_agency_members: { agency_id: ROW, role: 'owner', status: 'active' } } }, run: async (r, p) => (await import('../../supabase/functions/presence/routes/customer_time.ts')).handleCustomerTime(r, '/sales/time/report', A, p, cors) },   // sales item 199: this site is the studio's home, and the callers are on its team (teamSeatHere; customer_time_199_test refuses the rest)
  { name: 'POST /report/monthly/preview', fx: { only: ['clients'] }, run: (r, p) => handleReportPreview(A, p, cors) },   // with every read answering a row the address reads as suppressed; the send is the write
  { name: 'PUT /broadcasts/welcome', body: { enabled: false }, run: (r, p) => handleWelcomePut(r, A, p, cors) },   // builder list item 221
  { name: 'POST /broadcasts/welcome/test', body: {}, fx: { only: ['clients'] }, run: (r, p) => handleWelcomeTest(r, A, p, cors) },   // the test email is the outside call that proves the owner reached it
  { name: 'POST /site/offline', run: (r, p) => handleTakeOffline(A, p, cors) },
  { name: 'POST /site/online', fx: { site: { offline_at: '2026-01-01T00:00:00Z' } }, run: (r, p) => handleBackOnline(A, p, cors) },
  { name: 'POST /site/coming-soon', body: { line: 'Opening soon.' }, fx: { empty: ['presence_publishes'] }, run: (r, p) => handleComingSoon(r, A, p, cors) },   // builder list item 158: never published, so the deploy to Netlify is the outside call that proves the owner reached it
  { name: 'POST /site/password', body: { password: 'letmein' }, run: (r, p) => handleSitePassword(r, A, p, cors) },   // list item 175: Netlify's answer is the outside call that proves the owner reached it
];
{
  const expected = ALL.filter(({ need }) => need === 'delete' || need === 'configure').map((r) => r.name).sort();
  ok('changed: this section drives every delete and configure route', JSON.stringify(CHANGED.map((w) => w.name).sort()) === JSON.stringify(expected), expected.filter((n) => !CHANGED.some((w) => w.name === n)).join(', '));
  const drive = quiet(async (w, p) => {
    const r = req(methodOf(w.name), pathOf(w.name) + (w.query || ''), w.body);
    return answer(await w.run(r, p));
  });
  const asMember = quiet(async (w, p) => {
    const route = pathOf(w.name), method = methodOf(w.name);
    const r = req(method, route + (w.query || ''), w.body);
    const refused = await memberWriteGate(r, route, method, p.member, cors);
    return answer(refused || await w.run(r, p));
  });
  const needOf = (name) => ALL.find((r) => r.name === name).need;
  for (const w of CHANGED) {
    reset(w.fx);
    const mine = await drive(w, owner());
    const ownerWrote = reached();
    ok(`${w.name} owner: reaches its write`, ownerWrote, `${mine.status} ${mine.body?.error ?? ''}`);
    for (const [role, jwt] of SEATS) {
      reset(w.fx);
      const out = await asMember(w, seated(jwt, role));
      if (siteCan(role, needOf(w.name))) {
        ok(`${w.name} ${role}: the owner's answer, and the write happens`, out.status === mine.status && reached(), `${out.status} ${out.body?.error ?? ''}`);
      } else {
        ok(`${w.name} ${role}: refused, nothing written, nothing sent`, out.status === 403 && out.body?.error === 'forbidden' && wrote() === 0 && outside.length === 0, `${out.status} ${out.body?.error ?? ''}`);
      }
    }
    // these never meet the gate: index.ts stamps principal.member for a seated client alone
    for (const [label, who] of [['a studio scoped in', scopedStudio], ['platform staff', platformStaff]]) {
      reset(w.fx);
      const out = await drive(w, who());
      ok(`${w.name} ${label}: the owner's answer, and the write happens`, out.status === mine.status && reached(), `${out.status} ${out.body?.error ?? ''}`);
    }
  }
}

// ═══ 5. a failed role read hands nobody the owner's powers ═══
// resolveSiteRole answers business_owner after a failed read. These routes used to ask
// it directly, so one bad read made a staff member or a reviewer the owner.
{
  const failing = quiet(async (p, run, fx) => {
    reset(fx);
    failSeatReads = true;
    const out = await answer(await run(p));
    return { ...out, wrote: wrote() };
  });
  const template = (p) => handlePutTemplate(req('PUT', '/site/template', { slug: 'business-classic' }), p.jwt, A, p, cors);
  const status = (action) => (p) => handleAssetStatus(req('POST', `/assets/${ROW}/status`, { action }), A, p, ROW, cors);
  const palette = (p) => handleDevCustomizationPut(req('PUT', '/dev/customization', { theme_tokens: {} }), p.jwt, A, p, cors);
  const kit = (p) => handleBrandKitPut(req('PUT', '/dev/brand-kit', { primary: '#2f5d8a' }), p.jwt, A, p, cors);
  const refused = (o) => o.status === 403 && o.wrote === 0;

  ok('failed read: staff can\'t change the look', refused(await failing(seated('jwt-staff', 'business_staff'), template)));
  ok('failed read: a developer can\'t change the look', refused(await failing(seated('jwt-dev', 'developer'), template)));
  ok('failed read: staff can\'t restyle the site', refused(await failing(seated('jwt-staff', 'business_staff'), palette)));
  ok('failed read: staff can\'t set the brand kit', refused(await failing(seated('jwt-staff', 'business_staff'), kit)));
  ok('failed read: a reviewer can\'t archive a file', refused(await failing(seated('jwt-reviewer', 'client_reviewer'), status('archive'))));
  ok('failed read: a reviewer can\'t publish a file', refused(await failing(seated('jwt-reviewer', 'client_reviewer'), status('publish'))));
  // on a client's own site (no service link names it as a studio's); a studio's shared site refuses reviewers (reviewer_shared_site_test)
  ok('failed read: a reviewer can still approve a file', (await failing(seated('jwt-reviewer', 'client_reviewer'), status('approve'), { empty: ['presence_service_links'] })).status !== 403);
  ok('failed read: a developer keeps developer mode', (await failing(seated('jwt-dev', 'developer'), palette)).status === 200);
  ok('failed read: an owner seat keeps the look', (await failing(seated('jwt-coowner', 'business_owner'), template)).status === 200);

  const unchanged = async (p) => (await failing(p, template)).status === 200;
  ok('failed read: the owner with no seat keeps today\'s answer', await unchanged(owner()));
  ok('failed read: platform staff keep today\'s answer', await unchanged(platformStaff()));
  ok('failed read: a studio scoped in keeps today\'s answer', await unchanged(scopedStudio()));

  reset();
  const launch = (p) => handleLaunchDecide(req('POST', `/launches/${ROW}/decide`, { decision: 'approve' }), p.jwt, A, p, ROW, cors);
  ok('a reviewer can still sign off a launch', (await answer(await launch(seated('jwt-reviewer', 'client_reviewer')))).status === 200);

  reset();
  const once = seated('jwt-staff', 'business_staff');
  await template(once);
  const before = calls.length;
  failSeatReads = true;
  ok('the role is read once per request', (await answer(await template(once))).status === 403 && calls.length === before);
  reset();
  ok('a seat on another site doesn\'t speak for this one', await resolveSiteRoleCached(principalOf('jwt-staff', { member: { site_id: uuid('b'), role: 'developer' } }), 'jwt-staff', SITE_A) !== 'developer');
}

// ═══ 6. wiring: what production runs, and what fails when someone adds a route ═══
// A new write handler fails here until someone decides what it needs in lib/site_roles.ts
// and adds it to DECIDED and to this list. At runtime an unlisted write is refused anyway.
const WRITE_HANDLERS = [
  'handleVisibilityCheck', 'handleFollowPut', 'handlePhrasesPut', 'handleUsablePut', 'handleAiQuestionsPut', 'handleApprovalDecide', 'handleApprovalsCreate', 'handleApproveSend', 'handleAssetDelete', 'handleAssetDuplicate',
  'handleAssetPutBack', 'handleAssetDeleteForGood',   // builder list item 218: POST /assets/:id/put-back is edit; DELETE /assets/:id/forever is delete
  'handleAssetRemoveBackground', 'handleAssetCutout', 'handleAssetReplace', 'handleAssetRollback', 'handleAssetStatus',
  'handleAssetSuggest', 'handleAssetUpdate', 'handleAssetsBulk', 'handleAssetsFolderMove', 'handleBackOnline', 'handleBookingCancel',
  'handleBookingConfirm', 'handleBookingMark', 'handleBookingSettingsPut', 'handleBookingTypeCreate', 'handleOwnerBookingCreate', 'handleOwnerBookingMove',
  'handleBookingTypeDelete', 'handleBookingTypeUpdate', 'handleOfferingBooking', 'handleBrandKitApply', 'handleBrandKitPut',   // builder item 740: PUT /offerings/:id/booking is edit
  'handleBrandProfilePut', 'handleBrandReportDismiss', 'handleBrandReviewRun', 'handleBroadcastCancel',
  'handleBroadcastCreate', 'handleBroadcastDelete', 'handleBroadcastDraftAssist', 'handleBroadcastListCreate', 'handleBroadcastListDelete', 'handleBroadcastSend', 'handleBroadcastTest', 'handleBroadcastUpdate',
  'handleCheckpointDelete', 'handleCheckpointRestore', 'handleCheckpointSave', 'handleClientApprovalDecide',
  'handleClientMessages', 'handleClientNotificationsRead', 'handleClientRetainerCancel', 'handleClientSupport', 'handleClientSupportMessage',
  'handleClientSurveyRespond', 'handleClientTaskDone', 'handleClientUploadCreate', 'handleClientUploadUrl',
  'handleClientDraftNote',   // builder list item 179: POST /client/approvals/:id/notes needs comment
  'handleClientAsk', 'handleClientAskSend',   // builder list item 235: POST /client/ask and /client/ask/:id/send need comment
  'handleCoachDecide', 'handleCoachRun', 'handleCollection', 'handleCommentCreate', 'handleCommentDelete',
  'handleCommentResolve', 'handleConciergeAsk', 'handleConnectionAsk', 'handleConnectionCallback',
  'handleConnectionConnect', 'handleConnectionDisconnect', 'handleConnectionPropertySelect',
  'handleConnectionRefresh', 'handleContentLibraryDelete', 'handleContentLibrarySave', 'handleContentLibraryUpdate',
  'handleCrmNoteAdd', 'handleCrmNoteDelete', 'handleCrmNotePin', 'handleDealTaskCreate', 'handleDealTaskUpdate',
  'handleDeliverable', 'handleDeliverableUploadUrl', 'handleDeliverablesCreate', 'handleDevCustomizationPut',
  'handleDomain', 'handleDomainForward', 'handleEditorImprove', 'handleFaqAdmin', 'handleFormReply', 'handleHeldLetIn', 'handleHeldDismiss', 'handleContactOtherEmailRemove',
  'handleRecordsWrite',   // builder item 550: POST /foundations/records needs configure
  'handleShopBuy', 'handleShopSettings', 'handleShopRenew', 'handleShopOwner', 'handleShopNameservers', 'handleShopAuthCode',
  'handleShopForwarding', 'handleShopTransfer', 'handleShopTransferCancel', 'handleShopPrice',   // builder item 519: each needs configure
  'handleFormDelete',   // builder list item 203: DELETE /forms/inbox/:id needs delete
  'handleErasePerson', 'handleEnquiryRestore',   // builder item 546: POST /sales/contacts/:id/erase needs delete; POST /sales/enquiries/:id/restore is an edit
  'handlePeopleErase', 'handleEraseAgain', 'handlePeopleFind', 'handlePeopleCopy',   // builder item 794: POST /people/erase and POST /people/erasures/:id/again need delete
  'handleFormStatus', 'handleFoundationsDecide', 'handleFoundationsPrepare', 'handleKnowledgeDelete',
  'handleKnowledgeImport', 'handleLaunchCancel', 'handleLaunchCreate', 'handleLaunchDecide', 'handleLaunchPromote',
  'handleLaunchRecapture', 'handleLaunchRollback', 'handleLaunchSchedule', 'handleLocation', 'handleMediaDelete',
  'handlePhotoWordsDraft', 'handlePhotoWordsSave',   // builder item 776
  'handleMediaUpdate', 'handleMediaUpload', 'handleMemberAdd', 'handleMemberRevoke', 'handleMessages',
  'handleMilestone', 'handleMilestonesCreate', 'handleMomentDismiss', 'handleMonitorConnect',
  'handleMonitorDisconnect', 'handleMonitorVerify', 'handleNotificationsRead',
  'handlePageDuplicate', 'handlePageFromSaved', 'handleDeletedPageRestore', 'handleItemRestore', 'handlePageLockCreate', 'handlePreviewPromote', 'handlePreviewPublish', 'handlePreviewSection', 'handlePreviewSettings',   // item 154: putting a deleted page back is an edit (contentWriteNeeds); item 216: adding a page saved to the studio is open on the member list, the route admits the studio alone
  'handlePreviewShareLink', 'handleProject', 'handleProjectChecklist', 'handleProjectStatus', 'handleProjectSurveys',
  'handleProjectDelete', 'handleProjectRestore',   // builder item 954: DELETE /projects/:id (delete) and POST /projects/:id/restore (edit)
  'handleProjects', 'handleProjectNames' /* sales item 476: POST /projects/names is edit */, 'handleProjectTemplates', 'handleTodoTemplates', 'handleDealTasksFromTemplate', 'handlePublish', 'handlePutIdentity', 'handlePutTemplate', 'handleRedirectCreate',
  'handleRedirectDelete', 'handleRestore', 'handleRestoreToDraft', 'handleReviewApprove', 'handleReviewDismiss',
  'handleReviewHide', 'handleReviewReply', 'handleReviewRequest', 'handleReviewRun', 'handleSalesAddCustomer', 'handleCustomerRoute',
  'handleSalesContact', 'handleSalesContactFields', 'handleSalesContactRestore', 'handleSalesRestoreDeal', 'handleSalesContacts',
  'handleSalesTasks', 'handlePeopleActivity',   // sales items 85 and 106 (see DECIDED.edit)
  'handleRecordEmail',   // sales item 80: POST /sales/email is an edit
  'handleSalesContractCreate', 'handleSalesContractDelete', 'handleSalesContractSend', 'handleSalesContractTerm',
  'handleSalesConvert', 'handleSalesDeal', 'handleSalesDealActivity', 'handleSalesDealSend', 'handleSalesDealStage',
  'handleSalesDeals', 'handleSalesInvoice', 'handleSalesInvoiceSend', 'handleSalesInvoiceVoid',
  'handleSalesProposalCreate', 'handleSalesProposalDelete', 'handleSalesProposalRevise', 'handleSalesProposalSend',
  'handleSalesContractWithdraw', 'handleSalesProposalEdit',   // sales items 181, 183 (see DECIDED.delete and .edit)
  'handleSalesProposalWithdraw',   // sales item 321 (see DECIDED.delete)
  'handleSalesResendInvite', 'handleSalesRetainer', 'handleSalesRetainerCancel', 'handleSalesSchedule',
  'handleSalesServices', 'handleSalesTemplateDelete', 'handleSalesStages', 'handleSalesTemplates', 'handleSalesViews', 'handleSavedReplies',
  'handleCalendarLink',   // sales review item 46: POST and DELETE /calendar/link need configure
  'handleEmailLogAddress',   // sales review item 69: POST and DELETE /email/log-address need configure
  'handleCustomerTime',   // sales item 199: POST, PATCH and DELETE /sales/time need edit, its report tick configure
  'handleReportPut', 'handleReportPreview',   // builder list item 58: PUT /report/monthly and its preview need configure
  'handleWelcomePut', 'handleWelcomeTest',   // builder list item 221: PUT /broadcasts/welcome and its test need configure
  'handleReviewGoogleLink',   // sales review item 115: POST /reviews/google-link needs configure
  'handleGoogleReviewShow', 'handleGoogleReviewReply',   // builder items 545 and 378: POST /reviews/google/:id/(show|reply) need edit
  // sales review item 47: estimates and recurring invoices (see DECIDED.edit and .delete)
  'handleEstimateCreate', 'handleEstimateSend', 'handleEstimateToProposal', 'handleEstimateToInvoice', 'handleEstimateDelete',
  'handleEstimateEdit', 'handleEstimateRevise',   // sales item 183
  'handleRecurringStart', 'handleRecurringChange', 'handleRecurringAction',
  'handleInvoicePayment', 'handleInvoicePaymentUndo',   // sales review item 77 (see DECIDED.edit and .delete)
  'handleInvoiceEdit', 'handleInvoiceRemindNow', 'handleInvoiceMoneyBack',   // sales items 162, 166, 165 (see DECIDED.edit and .delete)
  'handleInvoiceNotPaid', 'handleDealCosts', 'handleCost', 'handleStatementEmail',   // sales items 172, 176, 171 (handleSaidPaid is public, under the invoice's own token, so it never meets the gate)
  'handleInvoiceMoneyBackUndo', 'handleInvoiceWaiveLateFee',   // sales items 225, 224 (see DECIDED.delete and .edit)
  'handleDocumentRemind',   // sales item 180 (see DECIDED.edit)
  'handleProposalPageCreate', 'handleProposalPagePut',   // sales item 178 (see DECIDED.edit)
  'handleSalesRetainerCardLink', 'handleClientRetainerCard',   // sales item 129 (see DECIDED.edit)
  'handleSalesRetainerAmount',   // sales item 260: POST and DELETE /sales/deals/:id/retainer/amount need configure, like setting up a retainer
  'handleCareSave',   // sales item 261: PUT /sales/care/:dealId needs configure
  // sales review item 112: prospects (DELETE and PATCH /sales/prospects/:id share handleProspect)
  'handleProspects', 'handleProspect', 'handleProspectDiscover', 'handleProspectConvert', 'handleProspectDraft', 'handleProspectPack',
  // sales review items 86 + 105: imports (POST edit; undo delete) and merging two records (delete)
  'handleTryAddress',   // builder item 1380: POST /sales/contacts/:id/try-address (edit)
  'handleContactImports', 'handleContactImportUndo', 'handleContactMerge', 'handleContactUnmerge',
  // sales review item 114: free-tool leads are the PLATFORM's own enquiries. Deliberately on
  // no member list (an unlisted write refuses every seat — asserted above), and the handlers
  // themselves refuse anyone who isn't platform staff (tool_leads_routes_test.mjs proves it).
  'handleToolLead', 'handleToolLeadConvert',
  // builder list item 185: the map rank grid spends the platform's Google key, so it is the studio's
  // alone. Its writes are on no member list (every seat is refused at the gate), and the handlers
  // refuse anyone who isn't platform staff or a studio scoped in (rank_grid_test.mjs proves it).
  'handleMapsPut', 'handleMapsPlace', 'handleMapsFind', 'handleMapsScan',
  'handleStudioRequests',   // final pass S1: POST /portal/studio-requests/:id/(accept|decline) are open; the route answers the owner only
  'handleMemberRole', 'handleTransferStart', 'handleTransferCancel',   // builder item 53: open on the member list; each route checks the role itself
  'handleFoundationsPlanDone',   // builder item 193: open on the member list; the route answers the studio only
  'handlePublishLockPut',   // builder item 214: open on the member list; the route answers the studio, staff, or the owner of a site no studio looks after
  'handleSitePassword',   // builder list item 175: POST /site/password needs configure
  'handleComingSoon',   // builder list item 158: POST /site/coming-soon needs configure
  'handleSampleInvoice',   // builder list item 175: POST /sales/invoices/test is edit, like Send me a test on an update
  'handlePostPublish', 'handlePostUnpublish',   // builder list item 40: POST /posts/:id/(publish|unpublish) need publish
  'handleScheduleCancel', 'handleScheduleCreate', 'handleSettings', 'handleShareSet', 'handleStockImport',
  'handleSupport', 'handleSupportMessage', 'handleSupportOne', 'handleSurveyRespond', 'handleTakeOffline',
  'handleTask', 'handleTasksCreate', 'handleThreadRead', 'handleVersionLabel', 'handleVersionStar', 'handleVisualDecide',
  'handleVisualEdit', 'handleVisualGenerate', 'handleVisualVary', 'handleWriteDecide',
  'handleWriteExecute', 'handleWritePrepare', 'handleWriteRollback', 'handleWriterAccept', 'handleWriterDiscard',
  'handleWriterGenerate', 'handleWriterRewrite',
  'handleSetupStrip',   // sales item 105: POST hides Home's setup strip (configure)
  'handleHandoverPack',   // sales item 93: POST /handover/notify (edit; the route refuses anyone but the studio)
  'handleAutoReminders',   // sales item 390: PUT /sales/auto-reminders (configure)
  'handleGoalAi', 'handleAiDraft', 'handleAiSummary',   // sales item 94: PUT /sales/goal-ai (configure; the switch is the owner's), POST /sales/ai/(draft|summary) (edit)
  'handleSalesLog',   // sales item 186: PATCH /sales/logs/:id (edit; only the person who logged it can)
  'handleDrafts',   // sales item 210: POST /sales/drafts/send (edit; the route answers only the studio's own team, at Account manager or above)
  'handleOldPagesRead', 'handleOldPagesCheck',   // builder item 524: POST /redirects/old(/check) (edit, as forwarding is)
  'handleMoveMark',   // builder item 525: POST /move/mark (edit)
  'handleImportPlan', 'handleImportBring',   // builder item 535: POST /import/old-site/(plan|bring) (edit)
  'handleStripeConnect', 'handleStripeRefresh', 'handleStripeDisconnect',   // builder item 312: POST /bookings/stripe/(connect|refresh|disconnect) (open: the route keeps connect and disconnect to the owner)
  'handleProjectAsks', 'handleProjectAsk', 'handleProjectWrapReview',   // builder item 810: POST /projects/:id/asks and /wrap/review (edit, like the project writes beside them)
];
{
  const idx = read('supabase/functions/presence/index.ts');
  const router = idx.slice(idx.indexOf('// 5. router'));
  const found = new Set();
  for (const line of router.split('\n')) {
    const readOnly = /method === 'GET'/.test(line) && !/method === '(POST|PUT|PATCH|DELETE)'/.test(line);
    if (!readOnly) for (const m of line.matchAll(/\b(handle[A-Z]\w+)\(/g)) found.add(m[1]);
  }
  const fresh = [...found].filter((h) => !WRITE_HANDLERS.includes(h));
  const gone = WRITE_HANDLERS.filter((h) => !found.has(h));
  ok('tripwire: no write handler in index.ts is undecided', fresh.length === 0, fresh.length ? `decide what a member needs for: ${fresh.join(', ')}` : '');
  ok('tripwire: the list names no handler that left', gone.length === 0, gone.join(', '));

  const at = (s) => idx.indexOf(s);
  ok('index: the gate runs for every write by a seated member, after the reviewer boundary and before any route', at("if (siteRole === 'client_reviewer'") > 0 && at("if (siteRole === 'client_reviewer'") < at('if (principal.member && isWrite) {') && at('if (principal.member && isWrite) {') < at('// 5. router'));
  ok('index: its refusal returns', /const refused = await memberWriteGate\(req, route, method, principal\.member, cors\);\s*if \(refused\) return refused;/.test(idx));
  // builder item 401: the seat is worked out in lib/who_asks.ts and stamped by index.ts
  const who = read('supabase/functions/presence/lib/who_asks.ts');
  // builder 783d: and a seat on the studio's home by the team role, which holds platform staff on a studio's team to it
  ok('index: a seat is stamped for a client caller, or a home seat by the team role, so other staff and a scoped studio never meet the gate', idx.includes("if (seat.member && (principal.kind === 'client' || seat.member.via === 'studio')) principal.member = { ...seat.member };") && idx.split('principal.member =').length === 2 && who.includes("if (principal.kind === 'client' || seated.member?.via === 'studio') member = seated.member;"));
  const beforeGate = idx.slice(idx.indexOf('async function route_'), at('if (principal.member && isWrite) {'));
  ok('index: the routes that run before the gate are the public, operator and account ones', ['/system', '/agency', '/commerce', '/admin', '/marketplace', '/push/subscribe', '/help/ask'].every((r) => beforeGate.includes(`'${r}`)));

  const direct = [...Deno.readDirSync(new URL('supabase/functions/presence/routes/', ROOT))].filter((f) => f.name.endsWith('.ts') && /\bresolveSiteRole\(/.test(read(`supabase/functions/presence/routes/${f.name}`))).map((f) => f.name);
  ok('routes: none asks resolveSiteRole directly, so the seat always outranks a failed read', direct.length === 0, direct.join(', '));
  const gate = read('supabase/functions/presence/lib/member_gate.ts').split('export async function memberWriteGate')[1].split('\n}')[0];
  ok('gate: there is one, and it reads both lists', gate.includes('contentWriteNeeds(route, method, fields)') && gate.includes('memberWriteNeeds(route, method)'));
  ok('gate: siteDb clearance still comes from the content list alone', gate.includes('member.cleared = !!content;'));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ MEMBER CAPABILITIES: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
Deno.exit(0);
