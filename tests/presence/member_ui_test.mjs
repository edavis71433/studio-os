// ── A member's pages offer only what their role can use (MC-3) ───────────────
// MC-2 made the server refuse a member's delete and configure writes, so a staff seat
// could still press Delete and be told no. Pages now mark those controls data-needs;
// shell.js names what the caller lacks and shell.css hides them. This reads the page
// source against the real role lists, so a new delete or configure call fails here
// until its control is marked. tests/e2e/member-roles.spec.ts drives the same controls
// in a browser for each kind of person.
//
//   deno run --allow-read tests/presence/member_ui_test.mjs
import { editorSource, EDITOR_FILES } from './editor_source.mjs';   // builder item 38: the editor is four files now
const P = '../../supabase/functions/presence';
const { memberWriteNeeds, contentWriteNeeds, siteCan } = await import(`${P}/lib/site_roles.ts`);

const ROOT = new URL('../../', import.meta.url);
const read = (p) => { if (p === 'presence.html') return editorSource(); return Deno.readTextFileSync(new URL(p, ROOT)); };   // builder item 38: the editor is four files now
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };
const count = (text, s) => text.split(s).length - 1;

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const fill = (route) => route.replaceAll(':id2', ID).replaceAll(':id', ID);
const needOf = (name) => { const [m, r] = name.split(' '); return contentWriteNeeds(fill(r), m) ?? memberWriteNeeds(fill(r), m); };

// ═══ every call a page makes to a delete or configure route, and what marks its control ═══
// [route, page, the call as the page writes it, the marks on its control]
const CONTROLS = [
  ['DELETE /assets/:id', 'files.html', `api('/assets/'+id,'DELETE')`, ['data-needs="delete" onclick="del(']],
  ['DELETE /assets/:id/forever', 'files.html', `api('/assets/'+id+'/forever','DELETE')`, ['data-needs="delete" data-forever="']],   // builder list item 218: Delete for good, in the Trash
  ['DELETE /bookings/types/:id', 'presence.html', `api("DELETE", "/bookings/types/" + t.id)`, ['el("button", null, "Remove"); del.dataset.needs = "delete"']],
  ['DELETE /content-library/:id', 'presence.html', `api("DELETE", "/content-library/" + it.id)`, ['icoBtn("x", "Remove from library", null, 14); del.dataset.needs = "delete"']],
  ['DELETE /knowledge/docs/:id', 'presence.html', 'api("DELETE", `/knowledge/docs/${d.id}`)', ['el("button", "quietact", "Remove"); del.dataset.needs = "delete"']],
  ['DELETE /media/:id', 'presence.html', 'api("DELETE", `/media/${m.id}`)', ['icoBtn("x", "Remove photograph: " + (m.alt_text || ""), "del", 14); del.dataset.needs = "delete"']],
  ['DELETE /publishes/checkpoints/:id', 'presence.html', 'api("DELETE", `/publishes/checkpoints/${c.id}`)', ['el("button", "ver-star", "Remove"); b.type = "button"; b.dataset.needs = "delete"']],   // builder item 321: with the checkpoint, beside the list
  ['DELETE /redirects/:id', 'presence.html', `api("DELETE", "/redirects/" + row.id)`, ['x.dataset.needs = "delete"']],
  ['POST /comments/:id/delete', 'presence.html', `"/comments/" + c.id + "/delete"`, ['d.dataset.needs = "delete"']],
  // sales item 382: an import's Undo takes back the people it made too; it's offered only to those who may delete
  ['DELETE /sales/contacts/:id', 'pipeline.html', `api('/sales/contacts/'+encodeURIComponent(id)+'?confirm=1','DELETE')`, [`undoes=()=>made.length>0&&!/\\bdelete\\b/.test(document.documentElement.getAttribute('data-dds-lacks')||'')`, `undo=undoes();`, `if(undo)bulkDone(`]],
  ['DELETE /sales/contacts/:id', 'contacts.html', `api('/sales/contacts/'+encodeURIComponent(id),'DELETE')`, ['class="rowact danger" data-needs="delete" data-del=', 'class="danger" data-needs="delete" data-del=']],
  ['DELETE /sales/contacts/:id', 'contacts.html', `api('/sales/contacts/'+encodeURIComponent(id)+'?confirm=1','DELETE')`, []],
  ['DELETE /sales/contacts/:id', 'contacts.html', `api('/sales/contacts/'+encodeURIComponent(id)+'?confirm=1','DELETE')`, ['id="bulkDel" data-needs="delete"']],   // sales item 90: Delete for the people picked
  ['DELETE /sales/contacts/:id', 'crm.html', `apiP('/sales/contacts/'+cid,'DELETE')`, ['id="ec-del" data-needs="delete"']],
  ['DELETE /sales/contacts/:id', 'crm.html', `apiP('/sales/contacts/'+cid+'?confirm=1','DELETE')`, []],
  ['DELETE /sales/deals/:id', 'pipeline.html', `api('/sales/deals/'+id,'DELETE')`, ['<div class="sec" data-needs="delete"']],
  ['DELETE /sales/proposals/:id', 'pipeline.html', `api('/sales/proposals/'+b.dataset.delProp,'DELETE')`, ['data-needs="delete" data-del-prop=']],
  ['DELETE /sales/contracts/:id', 'pipeline.html', `api('/sales/contracts/'+b.dataset.delCon,'DELETE')`, ['data-needs="delete" data-del-con=']],
  ['DELETE /sales/contracts/:id', 'pipeline.html', `api('/sales/contracts/'+b.dataset.remakeCon,'DELETE')`, ['data-needs="delete" data-remake-con=']],   // sales item 269: Make it again removes the never-sent draft
  ['DELETE /sales/contracts/:id', 'crm.html', `apiAg('/sales/contracts/'+encodeURIComponent(o.draft.id),'DELETE')`, ['data-needs="delete" id="conRemake"']],   // round ten (builder item 807): Check and send's Write it again removes the never-sent draft
  ['DELETE /sales/templates/:id', 'pipeline.html', `api('/sales/templates/'+b.dataset.delTpl,'DELETE')`, ['data-needs="delete" data-del-tpl=']],
  ['DELETE /projects/templates/:id', 'projects.html', `api('/projects/templates/'+b.dataset.delPtpl,'DELETE')`, ['data-needs="delete" data-del-ptpl=']],   // sales item 106
  ['DELETE /projects/:id', 'projects.html', `api('/projects/'+id,'DELETE')`, ['id="delProj" data-needs="delete"']],   // builder item 954: under the project's ⋯
  ['DELETE /sales/todo-templates/:id', 'pipeline.html', `api('/sales/todo-templates/'+b.dataset.delTtpl,'DELETE')`, ['data-needs="delete" data-del-ttpl=']],   // sales item 106: a saved to-do list
  ['POST /sales/invoices/:id/void', 'pipeline.html', `const at='/sales/invoices/'+b.dataset.voidInv+'/void'`, ['data-needs="delete" data-void-inv="${esc(i.id)}"', 'data-needs="delete" data-void-inv="${v.id}"']],
  ['POST /sales/invoices/:id/void', 'deal-path.js', `replace_id: list[`, ['data-needs="delete" data-oa-replace=']],   // sales item 398: Replace it voids the old one
  ['POST /sales/contracts/:id/withdraw', 'pipeline.html', `api('/sales/contracts/'+b.dataset.withdrawCon+'/withdraw','POST',{})`, ['data-needs="delete" data-withdraw-con=']],
  ['POST /sales/proposals/:id/withdraw', 'pipeline.html', `api('/sales/proposals/'+b.dataset.withdrawProp+'/withdraw','POST',{})`, ['data-needs="delete" data-withdraw-prop=']],   // sales item 321: Withdraw   // sales item 181: Take it back
  ['POST /sales/invoices/:id/void', 'crm.html', `const at='/sales/invoices/'+b.getAttribute('data-void-inv')+'/void'`, ['data-void-inv="${esc(v.id)}" data-needs="delete"']],
  ['DELETE /sales/deals/:id', 'pipeline.html', `api('/sales/deals/'+encodeURIComponent(id),'DELETE')`, ['id="bulkDel" data-needs="delete"']],   // sales item 382: Delete for the deals picked, and an import's Undo
  ['POST /sales/deals/:id/retainer/cancel', 'pipeline.html', `api('/sales/deals/'+id+'/retainer/cancel','POST',{})`, ['id="cancelRetainer" data-needs="delete"']],
  ['POST /sales/deals/:id/retainer/cancel', 'crm.html', `apiAg('/sales/deals/'+d.id+'/retainer/cancel','POST',{})`, [`data-ret-cancel="1" data-needs="delete"`]],
  ['DELETE /sales/estimates/:id', 'pipeline.html', `api('/sales/estimates/'+b.dataset.delEst,'DELETE')`, ['data-needs="delete" data-del-est=']],   // sales review item 47
  ['DELETE /sales/prospects/:id', 'prospects.html', `api('/sales/prospects/'+b.dataset.remove,'DELETE')`, ['data-needs="delete" data-remove=']],   // sales review item 112
  ['DELETE /forms/inbox/:id', 'inbox.html', `api('/forms/inbox/'+encodeURIComponent(it.lead_id),'DELETE')`, ['id="leadDel" class="quiet" data-needs="delete"']],   // builder list item 203
  ['POST /sales/contacts/:id/erase', 'crm.html', `ddsPersonData.erase({get:path,post:path,scope:personScope()`, ['id="ec-erase" data-needs="delete"', 'id="pd-erase" data-needs="delete"']],   // builder item 546: Erase this person (builder item 794: the dialog is person-data.js; Their data has the button too)
  ['POST /people/erase', 'settings.html', `ddsPersonData.erase({ find: { path: '/people/find', body: { ...PD_WHO } }, post: '/people/erase'`, ['id="pdErase" data-needs="delete"']],   // builder items 794 and 867: someone found by their email or phone, in Settings
  ['POST /people/erasures/:id/again', 'settings.html', `ddsPersonData.again({ id: btn.getAttribute('data-again')`, ['data-again="${esc(x.id)}" data-needs="delete"']],   // builder item 794: Erase again after a restore
  ['POST /sales/recurring/:id/stop', 'pipeline.html', `api('/sales/recurring/'+sid+'/'+act,'POST',{})`, ['data-needs="delete" data-rec-stop=']],
  // sales review items 86 + 105: undoing an import, and merging two records (the dry run, the merge, its undo)
  ['POST /sales/contacts/imports/:id/undo', 'contacts.html', `api('/sales/contacts/imports/'+encodeURIComponent(IMPORT.id)+'/undo','POST',{})`, ['id="undoImport" data-needs="delete"']],
  ['POST /sales/contacts/:id/merge', 'contacts.html', `api('/sales/contacts/'+encodeURIComponent(keepId)+'/merge','POST',{from:otherId})`, ['data-needs="delete" data-merge=', 'id="e-merge" data-needs="delete"']],
  ['POST /sales/contacts/:id/merge', 'contacts.html', `api('/sales/contacts/'+encodeURIComponent(MERGE.keep)+'/merge','POST',body)`, ['id="mergeGo" data-needs="delete"']],
  ['POST /sales/contacts/:id/unmerge', 'contacts.html', `api('/sales/contacts/'+encodeURIComponent(away.id)+'/unmerge','POST',{})`, []],
  // sales item 108: the record's Billing tab carries the estimates and the recurring invoice too
  ['DELETE /sales/estimates/:id', 'crm.html', `apiAg('/sales/estimates/'+b.getAttribute('data-del-est'),'DELETE')`, ['data-del-est="${esc(e.id)}" data-needs="delete"']],
  ['POST /sales/recurring/:id/stop', 'crm.html', `apiAg('/sales/recurring/'+id+'/'+verb,'POST',{})`, ['data-rec-stop="${esc(s.id)}" data-needs="delete"']],
  // sales item 77: Undo a payment recorded by mistake changes the books, like a void
  ['POST /sales/invoices/:id/payment/undo', 'crm.html', `apiAg('/sales/invoices/'+encodeURIComponent(id)+'/payment/undo','POST',{})`, ['data-undo-pay="${esc(v.id)}" data-needs="delete"']],
  // sales item 176: removing a cost changes the books
  ['DELETE /sales/costs/:id', 'crm.html', `apiAg('/sales/costs/'+b.getAttribute('data-cost-del'),'DELETE')`, ['data-cost-del="${esc(c.id)}" data-needs="delete"']],
  // sales item 165: money given back by hand changes the books, like an undo
  ['POST /sales/invoices/:id/money-back', 'crm.html', `apiAg('/sales/invoices/'+encodeURIComponent(v.id)+'/money-back?today='`, ['data-back-inv="${esc(v.id)}" data-needs="delete"']],
  // sales item 225: taking money given back off changes the books the same way, on the record and the Invoices page
  ['POST /sales/invoices/:id/money-back/undo', 'crm.html', `apiAg('/sales/invoices/'+encodeURIComponent(id)+'/money-back/undo','POST',{return_id:rid})`, ['data-unback="${esc(r.id)}" data-inv="${esc(v.id)}" data-needs="delete"']],
  ['POST /sales/invoices/:id/money-back/undo', 'invoices.html', `api('/sales/invoices/'+encodeURIComponent(i.id)+'/money-back/undo','POST',{return_id:rid})`, [`k.startsWith('unback:')||k.startsWith('unpart:')?' data-needs="delete"'`]],
  ['POST /sales/invoices/:id/payment/undo', 'pipeline.html', `api('/sales/invoices/'+b.dataset.undoPay+'/payment/undo','POST',{})`, ['data-needs="delete" data-undo-pay="${v.id}"']],
  // the content path answers from contentWriteNeeds
  ['DELETE /offerings/:id', 'presence.html', 'api("DELETE", `/offerings/${o.id}`)', ['data-act="del" data-needs="delete"']],
  ['DELETE /faqs/:id', 'presence.html', 'api("DELETE", `/${collection}/${entity.id}`)', ['data-act="del" data-needs="delete"']],
  ['DELETE /testimonials/:id', 'presence.html', 'api("DELETE", `/${collection}/${entity.id}`)', ['data-act="del" data-needs="delete"']],
  ['DELETE /posts/:id', 'presence.html', 'api("DELETE", `/posts/${p.id}`)', ['data-act="del" data-needs="delete"']],
  // Undo: undoing an add removes the row, so a role without delete isn't offered that step
  ['DELETE /offerings/:id', 'presence.html', 'api("DELETE", `/${rec.col}/${rec.id}`)', ['window.ddsLacks && window.ddsLacks("delete") ? null : { kind: "create"']],

  ['POST /foundations/domain', 'presence.html', `api("POST", "/foundations/domain", { domain })`, ['choose.dataset.needs = "configure"', 'havePanel.dataset.needs = "configure"', 'needPanel.dataset.needs = "configure"', 'btn.dataset.needs = "configure"; btn.textContent = "Connect your domain"']],
  ['DELETE /foundations/domain', 'presence.html', `api("DELETE", "/foundations/domain", { confirm, ...extra })`, ['rm.dataset.needs = "configure"']],   // item 163: the name typed back; item 191: and a fresh code
  ['POST /foundations/domain', 'presence.html', `api("POST", "/foundations/domain", { domain: ans.domain, keep_old: ans.keepOld })`, ['b.dataset.needs = "configure"; b.dataset.change = "domain"']],   // item 163: change to a different domain
  ['POST /foundations/prepare', 'presence.html', `api("POST", "/foundations/prepare", { goal: "email_auth" })`, ['acts.dataset.needs = "configure"', 'after.dataset.needs = "configure"']],
  ['POST /foundations/prepare', 'presence.html', `api("POST", "/foundations/prepare", { goal })`, ['mh.dataset.needs = "configure"']],
  ['POST /foundations/prepare', 'presence.html', `api("POST", "/foundations/prepare", { goal: "email_setup", provider: "google_workspace" })`, ['gm.dataset.needs = "configure"']],   // item 174: Gmail's records in one pick
  ['POST /foundations/prepare', 'presence.html', `api("POST", "/foundations/prepare", { goal: "email_setup", provider: "improvmx" })`, ['fw.dataset.needs = "configure"']],   // item 525: the forwarding route
  ['POST /foundations/domain', 'presence.html', `api("POST", "/foundations/domain", { domain: twin })`, ['sw.dataset.needs = "configure"; sw.dataset.main = "switch"']],   // item 174: the www. switch
  ['POST /foundations/domain/forward', 'presence.html', `api("POST", "/foundations/domain/forward", { domain: d })`, ['add.dataset.needs = "configure"']],   // item 174: another domain sends visitors here
  ['POST /foundations/records', 'presence.html', `api("POST", "/foundations/records", body)`, ['acts.dataset.needs = "configure"', 'form.dataset.needs = "configure"']],   // builder item 550: the records screen
  ['POST /domains/shop/buy', 'presence.html', `api("POST", "/domains/shop/buy", {`, ['go.dataset.needs = "configure"']],   // builder item 519: find and buy a domain
  ['POST /domains/shop/settings', 'presence.html', `send("/domains/shop/settings"`, ['sw.dataset.needs = "configure"']],
  ['POST /domains/shop/renew', 'presence.html', `send("/domains/shop/renew"`, ['acts.dataset.needs = "configure"']],
  ['POST /domains/shop/owner', 'presence.html', `send("/domains/shop/owner"`, ['save.dataset.needs = "configure"']],
  ['POST /domains/shop/nameservers', 'presence.html', `send("/domains/shop/nameservers"`, ['ns.dataset.needs = "configure"']],
  ['POST /domains/shop/auth-code', 'presence.html', `api("POST", "/domains/shop/auth-code", {})`, ['acts.dataset.needs = "configure"']],
  ['POST /domains/shop/forwarding', 'presence.html', `send("/domains/shop/forwarding"`, ['fw.dataset.needs = "configure"']],
  ['DELETE /domains/shop/forwarding', 'presence.html', `api("DELETE", "/domains/shop/forwarding", { id: f.id })`, ['fa.dataset.needs = "configure"']],
  ['POST /domains/shop/transfer', 'presence.html', `api("POST", "/domains/shop/transfer", {`, ['mv.dataset.needs = "configure"']],
  ['POST /domains/shop/transfer/cancel', 'presence.html', `send("/domains/shop/transfer/cancel"`, ['stop.dataset.needs = "configure"']],
  ['PUT /domains/shop/price', 'presence.html', `api("PUT", "/domains/shop/price", {`, ['markupBox.dataset.needs = "configure"']],
  ['DELETE /foundations/domain/forward', 'presence.html', `api("DELETE", "/foundations/domain/forward", { domain: n })`, ['stop.dataset.needs = "configure"']],   // builder list item 162, part two: the domain sheet's "More help" guides
  ['POST /preview/settings', 'presence.html', `act("/preview/settings", "Preview access updated"`, ['"Preview access updated", { password: pw }); });\n    acts.lastChild.dataset.needs = "configure";']],
  ['POST /preview/settings', 'presence.html', `act("/preview/settings", "Preview link reset"`, ['"Preview link reset", { regenerate_token: true }); });\n    acts.lastChild.dataset.needs = "configure";']],
  ['POST /site/offline', 'presence.html', `siteSetState("/site/offline"`, ['offBtn.dataset.needs = "configure"']],
  ['POST /site/online', 'presence.html', `siteSetState("/site/online"`, ['offBtn.dataset.needs = "configure"']],
  ['POST /site/password', 'presence.html', `api("POST", "/site/password", { password: pw })`, ['pw.dataset.needs = "configure"']],   // list item 175
  ['POST /site/coming-soon', 'presence.html', `api("POST", "/site/coming-soon", {`, ['cs.dataset.needs = "configure"', 'go.dataset.needs = "configure"']],   // builder list item 158: the panel's button and the sheet's
  ['PUT /bookings/settings', 'presence.html', `api("PUT", "/bookings/settings", payload)`, ['c1.dataset.needs = "configure"', 'c2.dataset.needs = "configure"']],
  ['PUT /bookings/settings', 'presence.html', `api("PUT", "/bookings/settings", { keep_when_closed: now })`, ['id="closedKeepRow" data-needs="configure"']],   // builder item 1092: beside "Temporarily closed right now"
  ['PUT /bookings/settings', 'presence.html', `api("PUT", "/bookings/settings", { keep_zone: true })`, ['class="biz-clock" data-needs="configure"', 'c2.dataset.needs = "configure"']],   // builder item 998: "Keep Pacific time", under the time zone and on Bookings' hours card
  ['PUT /sales/contacts/fields', 'contacts.html', `api('/sales/contacts/fields','PUT',{fields})`, ['id="manageFields" data-needs="configure"']],
  ['PUT /sales/stages', 'settings.html', `api('/sales/stages', 'PUT', { names })`, ['id="automations" aria-labelledby="autoHead" hidden data-needs="configure"']],
  ['POST /sales/setup', 'agency.html', `apiSend('POST','/sales/setup',{hidden})`, ['id="setup" class="scard setup" aria-labelledby="setupHead" hidden data-needs="configure"', 'id="setupHide" data-needs="configure"']],   // sales item 105: Home's setup strip, and its Hide
  ['PUT /sales/auto-reminders', 'settings.html', `api('/sales/auto-reminders', 'PUT', { documents: want })`, ['id="automations" aria-labelledby="autoHead" hidden data-needs="configure"']],   // sales item 390
  ['PUT /sales/goal-ai', 'settings.html', `api('/sales/goal-ai', 'PUT', patch)`, ['id="goal" aria-labelledby="goalHead" hidden data-needs="configure"']],   // sales item 94: the month's goal and the AI help switch (the switch is the owner's alone: the route says so)
  // sales item 124: a stage's "what to do now" note, from Settings and from the note under the stage bar
  ['PUT /sales/stages', 'settings.html', `api('/sales/stages', 'PUT', { note })`, ['id="stages" aria-labelledby="stagesHead" hidden data-needs="configure"']],
  // builder item 102: the record and the Pipeline draw the note's Edit note from the one stage bar (deal-path.js)
  ['PUT /sales/stages', 'crm.html', `apiAg('/sales/stages','PUT',{note:{stage,text}})`, [['deal-path.js', 'id="snEdit" data-needs="configure"']]],
  ['PUT /sales/stages', 'pipeline.html', `api('/sales/stages','PUT',{note:{stage,text}})`, [['deal-path.js', 'id="snEdit" data-needs="configure"']]],
  // builder item 241: Delete customer is one box (customer-add.js), opened from the profile's More menu and a customer's preview on Customers
  ['POST /sales/customers/:id/delete', 'customer-add.js', `'/sales/customers/' + encodeURIComponent(c.client_id) + '/delete'`, ['id="cd-go" data-needs="delete"']],
  ['PUT /sales/time/report', 'customer-time.js', `o.req('/sales/time/report', 'PUT', { client_id: o.clientId, show })`, ['<label class="ct-tick" data-needs="configure">']],   // sales item 199
  ['PUT /report/monthly', 'settings.html', `api('/report/monthly', 'PUT', patch)`, ['id="report" aria-labelledby="reportHead" hidden data-needs="configure"']],   // builder list item 58
  ['POST /report/monthly/preview', 'settings.html', `api('/report/monthly/preview', 'POST', {})`, ['id="report" aria-labelledby="reportHead" hidden data-needs="configure"']],
  ['DELETE /broadcasts/lists/:id', 'broadcasts.html', `api('/broadcasts/lists/'+encodeURIComponent(SEL.slice(5)),'DELETE')`, ['id="dropList" data-needs="delete"']],
  ['DELETE /broadcasts/:id', 'broadcasts.html', `api('/broadcasts/'+id,'DELETE')`, ['data-del="${esc(b.id)}" data-needs="delete"']],   // sales item 375
  // builder list item 221: the welcome email card on Send an update, its save and its test (the card and its "couldn't load" stand-in both carry the mark)
  ['PUT /broadcasts/welcome', 'broadcasts.html', `api('/broadcasts/welcome','PUT',patch)`, ['class="card wel${on?\'\':\' off\'}" id="welcome" aria-labelledby="welH" data-needs="configure"', 'class="card" id="welcome" aria-labelledby="welH" data-needs="configure"']],
  ['POST /broadcasts/welcome/test', 'broadcasts.html', `api('/broadcasts/welcome/test','POST',words)`, ['class="card wel${on?\'\':\' off\'}" id="welcome" aria-labelledby="welH" data-needs="configure"']],
  ['POST /calendar/link', 'connections.html', `make(mk, 'POST', 'Your calendar link is ready.')`, ['id="calMake" data-needs="configure"']],   // sales review item 46
  ['POST /calendar/link', 'connections.html', `make(nw, 'POST', 'Your new calendar link is ready.')`, ['id="calNew" data-needs="configure"']],
  ['DELETE /calendar/link', 'connections.html', `make(off, 'DELETE', 'Your calendar link is off.')`, ['id="calOff" data-needs="configure"']],
  ['POST /email/log-address', 'connections.html', `make(mk, 'POST', 'Your log address is ready.')`, ['id="logMake" data-needs="configure"']],   // sales review item 69
  ['POST /email/log-address', 'connections.html', `make(nw, 'POST', 'Your new log address is ready.')`, ['id="logNew" data-needs="configure"']],
  ['DELETE /email/log-address', 'connections.html', `make(off, 'DELETE', 'Your log address is off.')`, ['id="logOff" data-needs="configure"']],
  ['POST /reviews/google-link', 'presence.html', `api("POST", "/reviews/google-link"`, ['el("button", null, "Save Google link"); sv.dataset.needs = "configure"']],   // sales review item 115
];
// nothing in a page calls these: they answer scripts and the operator's tools
const NO_CONTROL = {
  'DELETE /projects/:id/deliverables/:id2': /\/deliverables\/[^\n]*DELETE|DELETE[^\n]*\/deliverables\//,
};
// Sales item 117: the client portal has no shell and no data-needs marks. Its one owner-only
// control, Cancel retainer, sits on the Documents shelf, which draws nothing of billing for anyone
// but the client themself; the server's gate refuses any other seat.
const PORTAL_OWNER_ONLY = {
  'POST /client/retainers/:id/cancel': { page: 'client.html', call: `api('/client/retainers/'+encodeURIComponent(id)+'/cancel','POST',{})`, guard: `if(PORTAL.persona!=='client'){ // reviewer: /client/* is 403 server-side — the calm read-only state, NO fetches, never an error line; money lives with the account owner` },
};
// builder item 38: the editor's two scripts are read as part of presence.html (editorSource), not apart
const PAGES = [...Deno.readDirSync(ROOT)].filter((f) => f.isFile && /\.(html|js)$/.test(f.name) && (f.name === 'presence.html' || !EDITOR_FILES.includes(f.name))).map((f) => f.name);
const SOURCE = Object.fromEntries(PAGES.map((p) => [p, read(p)]));

// ═══ 1. the table tells the truth, against the lists the server enforces ═══
{
  for (const [route, page, call, marks] of CONTROLS) {
    const need = needOf(route);
    ok(`${route} on ${page}: staff can't, so it needs its control marked`, (need === 'delete' || need === 'configure') && !siteCan('business_staff', need), String(need));
    ok(`${route} on ${page}: the page makes this call`, SOURCE[page].includes(call), call);
    // a mark may live in a shared script the page loads (builder item 102: deal-path.js)
    for (const m of marks) { const [where, mark] = Array.isArray(m) ? m : [page, m]; ok(`${route} on ${page}: its control is marked${where === page ? '' : ' (in ' + where + ', which the page loads)'}`, SOURCE[where].includes(mark) && (where === page || SOURCE[page].includes(`<script src="/${where}"></script>`)), mark); }
  }
  ok('the row delete and the card delete on Contacts both carry the mark', count(SOURCE['contacts.html'], 'data-needs="delete" data-del=') === 2);
  ok('the three builder "Remove for good" buttons all carry the mark', count(SOURCE['presence.html'], 'data-act="del" data-needs="delete"') === 3 && !SOURCE['presence.html'].includes('data-act="del">'));
  ok('both saved-template lists carry the mark', count(SOURCE['pipeline.html'], 'data-needs="delete" data-del-tpl=') === 2);
  ok('no unmarked Void or template remove is left on the deal page', !/<button class="btn ghost( sm)?" data-(void-inv|del-tpl|del-prop|del-con|del-est|rec-stop|undo-pay)=/.test(SOURCE['pipeline.html']));
  ok('the recurring invoice\'s Stop is the one marked action in its row (Skip, Change, Pause and Resume are edit)', count(SOURCE['pipeline.html'], 'data-needs="delete" data-rec-stop=') === 1 && !/data-needs="delete" data-rec-(skip|change|pause|resume)=/.test(SOURCE['pipeline.html']));
}

// ═══ 2. every decided route is either offered, and marked, or not offered at all ═══
{
  const decided = read('tests/presence/member_capability_test.mjs');
  const listed = (name) => [...decided.split('const DECIDED = {')[1].split(`\n  ${name}: [`)[1].split('\n  ],')[0].matchAll(/'((?:DELETE|POST|PUT|PATCH) [^']+)'/g)].map((m) => m[1]);
  const routes = [...listed('delete'), ...listed('configure')];
  ok('the decided delete and configure lists were read', routes.length === 78, String(routes.length));   // sales item 390 added the reminder about a document   // builder item 954 added Delete a project   // sales item 375 added Delete a saved update   // sales item 321 added Withdraw on a proposal   // builder item 550 added the records screen; 519, eleven for a domain bought here   // builder item 546 added Erase this person   // sales item 225 added Undo of money given back   // sales item 181 added Take it back   // sales items 165, 176 added Give money back and removing a cost   // builder list item 241 added Delete customer   // builder list item 218 added Delete for good; builder list item 221 added the welcome email and its test   // builder item 158 added the Coming soon page; builder item 203 added the enquiry delete; sales item 94 added the month's goal; sales item 105 added Home's setup strip; item 47 added two; item 104 took away the seven DNS document and zone writes; item 58 added two; item 112 added the prospect delete; item 115 added the Google review link; item 175 the visitor password; item 77 the payment undo; item 174 added the two domain forwards; items 86 + 105 added three (import undo, merge, unmerge); item 106 the project template and saved to-do list removals; sales item 117 the client's retainer cancel
  const covered = new Set(CONTROLS.map(([r]) => r));
  const open = routes.filter((r) => !covered.has(r) && !NO_CONTROL[r] && !PORTAL_OWNER_ONLY[r]);
  for (const [route, c] of Object.entries(PORTAL_OWNER_ONLY)) {
    const src = SOURCE[c.page];
    ok(`${route}: offered only on the portal's client-only Documents shelf`, count(src, c.call) === 1 && src.indexOf(c.guard) > src.indexOf('async function renderDocuments(){') && src.indexOf(c.guard) < src.indexOf('  paintShelf();\n') && count(src, 'wireRetainers();') === 1 && src.indexOf('  wireRetainers();') > src.indexOf('function paintShelf(){') && PAGES.filter((p) => SOURCE[p].includes('/client/retainers/')).join() === c.page);
  }
  ok('every decided delete and configure route is accounted for here', open.length === 0, open.join(', '));
  for (const [route, rx] of Object.entries(NO_CONTROL)) {
    const pages = PAGES.filter((p) => rx.test(SOURCE[p]));
    ok(`${route}: no page calls it`, pages.length === 0, pages.join(', '));
  }
}

// ═══ 3. tripwire: a new call fails until its control is marked and it is listed here ═══
{
  const known = (page) => [
    ...CONTROLS.filter((c) => c[1] === page).map((c) => c[2]),
    // these answer to other capabilities: connect, and the studio-only note routes
    'api("DELETE", "/monitor/connection")', `api('/crm/notes/'+b.getAttribute('data-delnote'),'DELETE')`,
    // builder list item 216: removing one of the studio's own saved pages answers to the studio's roles (agency/saved_pages.ts), not a seat
    'api("DELETE", "/agency/pages/" + it.id)',
    // builder list item 221: removing one of the studio's own update templates, the same (agency/update_templates.ts)
    `api('/agency/update-templates/'+encodeURIComponent(t.id),'DELETE')`,
    // builder list item 234: removing a portal page or quick link answers to the studio's roles too (manage_clients, agency/routes.ts)
    "api(`/agency/portal/${kind}/` + encodeURIComponent(ed.id), 'DELETE')",
    // sales item 260: Keep the old amount takes back a change that hasn't started; an edit, as setting the
    // retainer up is (lib/site_roles.ts), so staff may, and its control needs no mark
    `api('/sales/deals/'+id+'/retainer/amount','DELETE')`,
    // sales item 262: They're staying calls off a customer's End our work together list; it sends and
    // cancels nothing, an edit (lib/site_roles.ts), so staff may, and its control needs no mark
    `apiAg('/sales/customers/'+encodeURIComponent(CUST.client_id)+'/ending','DELETE')`,
    // sales item 357: Remove under "Also writes from" takes back a let-in from Didn't land; the same need as
    // letting it in, answering the Inbox (lib/site_roles.ts), so staff may, and its control needs no mark
    `api('/sales/contacts/'+encodeURIComponent(id)+'/other-emails/'+encodeURIComponent(b.getAttribute('data-oe')),'DELETE')`,
  ];
  // both spellings the pages use: api("DELETE", route) and api(route, 'DELETE')
  const deletes = /\bapi\(\s*"DELETE"\s*,[^)\n]*\)|\b(?:api|apiAg|apiP)\(['`][^;\n]*?,\s*'DELETE'\)/g;   // builder item 794: apiP, the record's own person, on the site they live on
  const sent = (page) => SOURCE[page].match(deletes) || [];
  for (const page of PAGES) {
    const fresh = sent(page).filter((call) => !known(page).includes(call));
    ok(`${page}: every DELETE it sends is decided`, fresh.length === 0, fresh.join(' | '));
  }
  // crm.html: 4 — the record's two note removals are one removeNote since item 98 (it asks first now); item 108 added the draft estimate's
  // crm.html: 7 since round ten (builder item 807): Check and send's Write it again removes a never-sent draft agreement
  // contacts.html: 3 since item 90 (Delete for the people picked sends the confirmed call too); 4 since sales item 357 (Also writes from, Remove)
  // pipeline.html: 11 since sales item 382 (Delete for the deals picked, and an import's Undo: its deals, then its people)
  // elsewhere-card.js: 1, Disconnect on the card for a website on another host, out of the editor's own script since builder item 947
  // pipeline.html: 8 since sales item 260 added Keep the old amount (7 since sales item 269 added Make it again)
  ok('tripwire: the DELETE scan found the calls it is meant to find', sent('pipeline.html').length === 11 && sent('presence.html').length === 14 && sent('elsewhere-card.js').length === 1 && sent('contacts.html').length === 4 && sent('crm.html').length === 7 && sent('files.html').length === 2);   // crm.html: 5 since sales item 176 (removing a cost)   // files.html: 2 since item 218 (Delete for good in the Trash)

  const CONFIG = /\/(?:foundations\/(?:domain|prepare)|preview\/settings|site\/(?:offline|online)|bookings\/settings|sales\/contacts\/fields)\b/;
  const writes = new RegExp(`(?:api\\(\\s*["'](?:POST|PUT|DELETE)["']\\s*,\\s*["'\`]|act\\(["']|siteSetState\\(["'])${CONFIG.source}|api\\(["'\`]${CONFIG.source}["'\`]\\s*,\\s*["'](?:POST|PUT|DELETE)["']`, 'g');
  let seen = 0;
  for (const page of PAGES) {
    for (const call of SOURCE[page].match(writes) || []) {
      seen++;
      if (!known(page).some((k) => k.includes(call))) ok(`${page}: this configure write is listed`, false, call);
    }
  }
  // builder list item 149: the Bookings view's own-calendar and change-or-cancel cards save through PUT /bookings/settings too
  ok('tripwire: the configure scan found every call in the table', seen === 19, String(seen));   // builder item 998: Keep the time zone   // builder item 1092: Keep taking bookings for later   // item 525: the forwarding route   // item 174: the www. switch and the two forward calls   // item 162, part two: the domain sheet's "More help" guides; item 163: change to a different domain
}

// ═══ 4. settings: one row, two kinds of field ═══
{
  const settingsNeed = (...f) => contentWriteNeeds('/settings', 'PUT', f);
  for (const f of ['industry_key', 'google_site_verification', 'bing_site_verification']) ok(`PUT /settings ${f} is configure`, settingsNeed(f) === 'configure');
  for (const f of ['auto_ack_enquiries', 'invoice_reminders', 'deal_nudges', 'invoice_remind_after_days', 'deal_nudge_days', 'stage_stale_days']) ok(`PUT /settings ${f} is configure`, settingsNeed(f) === 'configure');
  ok('the rest the builder saves stays edit, so staff keep it', settingsNeed('category_order', 'pages_noindex', 'page_seo', 'hero_layout', 'nav_style', 'pages', 'nav', 'blocks', 'sections_order', 'sections_hidden', 'announcement_text', 'announcement_url', 'announcement_expires_at', 'logo_media_id', 'cover_media_id', 'og_media_id') === 'edit');

  const builder = SOURCE['presence.html'], settings = SOURCE['settings.html'];
  // builder item 998: the address and the hours stay an edit; the time zone moves what Bookings offers at once, so it is the owner's
  ok('PUT /location timezone is configure, the rest of it edit', contentWriteNeeds('/location', 'PUT', ['timezone']) === 'configure' && contentWriteNeeds('/location', 'PUT', ['city', 'hours', 'hours_mode', 'holiday_exceptions', 'temporarily_closed']) === 'edit');
  ok('builder: the one save of a time zone is saveZone, from the marked menu and its answers', count(builder, 'api("PUT", "/location", { timezone') === 1 && builder.includes('class="biz-clock" data-needs="configure"><label for="bizTz">') && !/class(Name)? ?= ?"bk-tz"/.test(builder));
  ok('builder: the industry field is marked', builder.includes('<div class="field" data-needs="configure"><label for="f-industry">'));
  ok('builder: the verification codes are marked', /<details data-needs="configure"[^>]*>\s*<summary[^>]*>Verification codes/.test(builder));
  ok('settings: the industry field is marked', settings.includes('<div data-needs="configure"><div class="flab"><label for="f-industry">'));
  ok('settings: the automations card and its section are marked', settings.includes(`studioOnly: true, needs: 'configure' }`) && settings.includes('id="automations" aria-labelledby="autoHead" hidden data-needs="configure"'));
  // builder item 165: each box saves on its own; the kind of business (and who signs) never for a role without configure
  ok('settings: saving the profile sends no industry for a role without configure', /\{ id: 'f-industry', to: 'settings', key: 'industry_key', configure: true \}/.test(settings) && /if \(f\.configure && window\.ddsLacks && window\.ddsLacks\('configure'\)\) return;/.test(settings));
}

// ═══ 5. what asks for the owner by role, not by capability ═══
{
  const site = read('supabase/functions/presence/routes/site.ts');
  ok('PUT /site/template still refuses everyone but the owner and platform staff', site.includes(`if (!isOperator && role !== 'business_owner') return json({ error: 'forbidden'`));
  ok('…and is open on the member list, so the handler is what refuses', memberWriteNeeds('/site/template', 'PUT') === 'open');
  const builder = SOURCE['presence.html'];
  ok('both ways to change the template are marked', builder.includes('<div id="designGallery" hidden data-needs="owner">') && builder.includes('"Use this template"); use.dataset.needs = "owner"'));
  ok('the one template call is the marked one', count(builder, 'api("PUT", "/site/template"') === 1);
  // builder item 220: Styles is restyling ("design": the owner seat, a developer and a Designer), which staff lack
  ok('Styles holds only what staff can\'t use: its button is marked, and the panel says so if reached another way', builder.includes('id="btnSettingsOpen" data-needs="design"') && builder.includes('id="stylesAsk" hidden data-if-lacks="design"') && builder.includes('#settingsPanel:not([data-mode="styles"]) #stylesAsk{display:none !important}'));
  ok('account deletion moved to Settings, inside the owner-only billing section', !builder.includes('deleteCard') && /id="billing"[^>]*data-needs="owner"[\s\S]*?id="deleteCard"[\s\S]*?<\/section>/.test(SOURCE['settings.html']));
  ok('the Sharing link in the menu is marked', builder.includes('b.dataset.link = "sharing"; b.dataset.needs = "owner"'));
  ok('the plan card and its section are marked: /commerce only knows the caller\'s own account', SOURCE['settings.html'].includes("ownerOnly: true, needs: 'owner' }") && SOURCE['settings.html'].includes('id="billing" aria-labelledby="billingHead" hidden data-needs="owner"'));
}

// ═══ 6. the mechanism ═══
{
  const shell = SOURCE['shell.js'];
  const css = read('shell.css');
  ok('shell: owners, a studio scoped in and platform staff lack nothing, and neither does a context with no list', shell.includes(`if (ctx.site_role === 'business_owner' || ctx.scope || ctx.is_operator || !Array.isArray(caps)) return;`));
  // Nov 10 2026 (speed): the context is read once per visit and kept; the read one, the kept one and
  // one read again behind the page all go through the same two places, each marking limits before drawing
  ok('shell: it marks limits from the context it just read or kept, before drawing', /CTX = data; [^\n]*markRoleLimits\(CTX\); render\(\);/.test(shell) && shell.includes('useContext(r.body.data, uid, 0);') && shell.includes('useContext(kept.data, uid, kept.at);'));
  ok('shell: a context read again behind the page marks limits again before redrawing', shell.includes('CTX = next; markRoleLimits(CTX); render();'));
  for (const need of ['delete', 'configure', 'owner']) ok(`css: data-needs="${need}" goes away when it is lacking`, css.includes(`html[data-dds-lacks~="${need}"] [data-needs="${need}"]`));
  ok('css: it beats a page that shows the control itself', /\[data-needs="owner"\]\{display:none!important\}/.test(css));
  ok('css: a note beats the builder\'s [hidden] rule only for someone lacking it', css.includes('html[data-dds-lacks~="configure"] [data-if-lacks="configure"][hidden]{display:block!important}'));
  ok('builder: a note starts hidden, so nobody else ever sees it', SOURCE['presence.html'].includes('n.hidden = true; n.dataset.ifLacks = "configure"'));
  const SHARED = ['deal-path.js', 'customer-add.js', 'customer-time.js'];   // builder items 102 and 241: drawn into pages that load them (all of which load the shell)
  ok('Delete customer’s ways in carry the mark too: the profile’s More menu and the preview on Customers', SOURCE['crm.html'].includes("label:'Delete customer…',danger:true,needs:'delete'") && SOURCE['customers.html'].includes('data-pv-del data-needs="delete"'));
  // shell-kit.js is the shell's own (item 101), loaded before every shell page's script: its Website menu
  // (builder item 370) marks the business tabs and Sharing as the website page's own menu does
  const marked = PAGES.filter((p) => /data-needs|dataset\.needs|needs: '/.test(SOURCE[p]) && p !== 'shell.js' && p !== 'shell-kit.js' && !SHARED.includes(p));
  for (const sh of SHARED) ok(`${sh} is drawn only into pages that load the shell`, PAGES.filter((p) => SOURCE[p].includes(`<script src="/${sh}"></script>`)).every((p) => SOURCE[p].includes('src="/shell.js"')));
  ok('the fifteen pages with marked controls are the ones expected (customers.html: Delete customer, builder item 241; invoices.html: sales items 165 and 169; documents.html: Remind, sales item 180)', JSON.stringify(marked.sort()) === JSON.stringify(['agency.html', 'broadcasts.html', 'connections.html', 'contacts.html', 'crm.html', 'customers.html', 'documents.html', 'files.html', 'inbox.html', 'invoices.html', 'pipeline.html', 'presence.html', 'projects.html', 'prospects.html', 'settings.html']), marked.join(', '));   // projects.html: Remove a project template (sales item 106)   // prospects.html: Remove (sales review item 112)   // connections.html: the calendar link (sales review item 46)   // broadcasts.html: Remove this list (sales review items 31 + 39)
  for (const p of marked) ok(`${p} loads the shell script and its stylesheet`, SOURCE[p].includes('src="/shell.js"') && SOURCE[p].includes('href="/shell.css"'));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ MEMBER UI: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
Deno.exit(0);
