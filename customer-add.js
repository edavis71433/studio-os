// ── Add a customer and Delete customer: one box each (builder items 102 and 241) ───
// Home (agency.html), Customers and Contacts open the same Add a customer box; the
// customer's profile (crm.html) and Customers open the same Delete customer box. They
// used to be copies kept in sync by hand (item 102). Drawn in Figma (page "Customers:
// save, Create website, invite, delete — items 241 and 102").
//
// Item 241 (Eric, Nov 15: "it looks like every time a customer has been created, it starts
// their site. shouldnt be that way"): adding a customer saves the customer and nothing
// else. No website, no sign-in, nobody emailed. Their profile then has Create website and
// Invite to their portal, each on its own.
//
//   const ADD = window.ddsAddCustomer.mount({ request(method, path, body), toast(msg, bad), done() });
//   ADD.open();
//   window.ddsCustomerDelete.open({ request, toast, customer: { client_id, name, website }, onDeleted(data) });
//
// They talk to POST /sales/customers (mode 'save') and POST /sales/customers/:id/delete
// (routes/customers.ts). The ids inside (cu-name, cu-submit, cust-done…) are the ones the
// browser tests have always used.
//
// Round ten (builder item 808): bringing a client in is ONE box wherever it starts. Add a customer,
// the Inbox's Make customer (open({ prefill, enquiry })) and Start building on a won deal or a
// customer (start({ mode: 'deal' | 'customer', … })) all ask the same two ticks: "Make their
// website" and "Invite them to their portal now", the second ticked only when an email is known.
// Nothing is made or sent unless it is ticked, and a website is never made by itself (Eric, Nov 30):
// ticked, New site opens for them next, where how it starts is picked. The project is always made:
// a customer on Customers is one with a project (presence_service_links needs one). The invite is the
// same route their page's Invite uses (POST /sales/customers/:id/invite).
(function () {
  'use strict';
  if (window.ddsAddCustomer) return;

  var CSS = [
    '#custDlg .done{text-align:center;padding:var(--dds-s2,8px) 0 var(--dds-s1,4px)}',
    '#custDlg .same-m{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--line,#e3e0d8)}',   // sales item 190
    '#custDlg .same-m>div{min-width:0;overflow-wrap:anywhere}#custDlg .same-m .btn{min-height:44px;flex:0 0 auto}',   // sales item 377: a long name wraps beside its Open button
    '#cust-done .btn{white-space:normal;overflow-wrap:anywhere;max-width:100%}',
    '#cust-same .btn{display:inline-flex;align-items:center;justify-content:center;text-align:center}',
    '#custDlg .row2{display:flex;gap:var(--dds-s2,8px);justify-content:flex-end;margin-top:var(--dds-s4,16px)}',   // sales item 407: the Inbox gave the buttons no row of their own, so they touched
    '@media (max-width:640px){#cust-same .row2{flex-direction:column-reverse}#cust-same .row2 .btn{width:100%;min-height:48px}}',   // builder item 868: a question's answers, one under the other on a phone
    '#custDlg .done .tick{width:48px;height:48px;border-radius:50%;background:var(--dds-good-soft,#e7f1ea);color:var(--dds-good,#33664b);display:flex;align-items:center;justify-content:center;font-size:22px;margin:0 auto var(--dds-s3,12px)}',
    '#custDlg .done p{color:var(--dds-soft,#6b6478);font-size:14px;margin:6px 0 0}',
    '#custDlg .cu-lead{font-size:13.5px;color:var(--dds-soft,#6b6478);margin:0 0 var(--dds-s2,8px);line-height:1.5}',
    '#custDlg .opt{font-weight:500;color:var(--dds-faint,#746b8a)}',
    // round ten (builder item 808): the two ticks, the same in every door
    '.cu-ticks{border:0;padding:0;margin:12px 0 4px;display:flex;flex-direction:column;gap:8px}',
    '.cu-ticks legend{font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dds-p,#5b3fa0);margin:0 0 8px;padding:0}',
    '.cu-tick{display:flex;align-items:flex-start;gap:10px;border:1px solid var(--dds-line,#eee9e0);border-radius:12px;padding:12px 14px;cursor:pointer;font-size:14px;color:var(--dds-ink,#1b1525);background:var(--dds-card,#fff)}',
    '.cu-ticks .cu-tick{display:flex;margin:0;font-size:14px;font-weight:400;color:var(--dds-ink,#1b1525)}',   // sales item 407: a page's own `.dbody label` put the tick on a line above its words, all of them bold
    '.cu-tick:has(input:checked){border:2px solid var(--dds-p,#5b3fa0);background:var(--dds-p-soft,#efeafa);padding:11px 13px}',
    '.cu-tick:has(input:disabled){opacity:.65;cursor:not-allowed}',
    '.cu-tick input{width:auto;min-height:0;margin-top:3px;accent-color:var(--dds-p,#5b3fa0)}',
    '.cu-tick strong{display:block;font-weight:600;font-size:14.5px}',
    '.cu-tick span span{display:block;font-size:13px;color:var(--dds-soft,#6b6478);margin-top:2px;line-height:1.45}',
    '.cu-tick[hidden]{display:none}',
    '.cu-done-list{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:6px;text-align:left;font-size:14px;color:var(--dds-soft,#6b6478)}',
    '.cu-done-list li.bad{color:var(--dds-bad,#b42318)}',
    // the Start building box brings its whole look, so it reads the same on the client's page and the Pipeline
    '#startDlg{max-width:540px;width:calc(100% - 32px);margin:auto;border:none;border-radius:20px;padding:0;background:var(--dds-card,#fff);color:var(--dds-ink,#1b1525);box-shadow:0 24px 60px rgba(26,13,64,.25);max-height:calc(100dvh - 32px);overflow:auto}',
    '#startDlg::backdrop{background:rgba(23,21,34,.42)}',
    '#startDlg [hidden],.cu-ticks[hidden]{display:none!important}',   // the box's own display rules never undo hidden (review S8)
    '#startDlg form{padding:24px 24px 20px}',
    '#startDlg input[type=email]{width:100%;box-sizing:border-box;font:inherit;font-size:16px;border:1px solid var(--dds-line,#eee9e0);border-radius:10px;padding:10px 12px;min-height:44px;background:var(--dds-bg,#faf8f5);color:var(--dds-ink,#1b1525)}',
    '#startDlg .row2{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px}',
    '#startDlg .btn{display:inline-flex;align-items:center;justify-content:center;font:inherit;font-size:14.5px;font-weight:600;min-height:44px;padding:0 20px;border-radius:999px;border:1px solid var(--dds-p,#5b3fa0);background:var(--dds-p,#5b3fa0);color:var(--dds-on-p,#fff);cursor:pointer;text-decoration:none}',
    '#startDlg .btn.ghost{background:var(--dds-card,#fff);color:var(--dds-ink,#1b1525);border-color:var(--dds-line,#d6d4e2)}',
    '#startDlg .btn:disabled{opacity:.6;cursor:progress}',
    '#startDlg .btn:focus-visible{outline:3px solid var(--dds-ink,#1b1525);outline-offset:2px}',
    "#startDlg h3{margin:0 0 6px;font-family:'Fraunces','Iowan Old Style',Georgia,serif;font-weight:600;font-size:21px;line-height:1.25;overflow-wrap:anywhere}",
    '#startDlg .st-lead{font-size:14px;color:var(--dds-soft,#6b6478);line-height:1.5;margin:0 0 6px}',
    '#startDlg .st-err{margin:10px 0 0;font-size:13.5px;color:var(--dds-bad,#b42318)}',
    '#startDlg label.st-em{display:block;font-size:13px;font-weight:600;color:var(--dds-soft,#6b6478);margin:8px 0 4px}',
    '#startDlg .done{text-align:center;padding:var(--dds-s2,8px) 0 var(--dds-s1,4px)}',
    '#startDlg .done .tick{width:48px;height:48px;border-radius:50%;background:var(--dds-good-soft,#e7f1ea);color:var(--dds-good,#33664b);display:flex;align-items:center;justify-content:center;font-size:22px;margin:0 auto var(--dds-s3,12px)}',
    '@media (max-width:640px){#startDlg{margin:auto 0 0;width:100%;max-width:none;border-radius:20px 20px 0 0}#startDlg .row2{flex-direction:column-reverse}#startDlg .row2 .btn{width:100%;min-height:48px}}',
    // the Delete customer box (item 241)
    '#custDelDlg{max-width:520px;margin:auto}',   // sales item 318: a page's *{margin:0} reset (crm.html) took the modal's own centring away, as in builder 637
    '#custDlg{margin:8vh auto}',   // the same guard for the Add customer box, at the 8vh its pages give it, so a page without a dialog rule can't leave it top-left
    '#custDelDlg .cd-head{display:flex;align-items:center;gap:12px;margin:0 0 10px}',
    '#custDelDlg .cd-mark{flex:0 0 auto;width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--dds-bad-soft,#fde8e6);color:var(--dds-bad,#b42318)}',
    "#custDelDlg h3{margin:0;font-family:'Fraunces','Iowan Old Style',Georgia,serif;font-weight:600;font-size:21px;line-height:1.25;overflow-wrap:anywhere}",
    '#custDelDlg .cd-what{font-size:14px;color:var(--dds-soft,#6b6478);line-height:1.5;margin:0 0 14px}',
    '#custDelDlg fieldset{border:0;padding:0;margin:0 0 12px;display:flex;flex-direction:column;gap:8px}',
    '#custDelDlg legend{font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dds-p,#5b3fa0);margin:0 0 8px;padding:0}',
    '#custDelDlg .cd-opt{display:flex;align-items:flex-start;gap:10px;border:1px solid var(--dds-line,#eee9e0);border-radius:12px;padding:12px 14px;cursor:pointer;font-size:14px;color:var(--dds-ink,#1b1525);background:var(--dds-card,#fff)}',
    '#custDelDlg .cd-opt:has(input:checked){border:2px solid var(--dds-p,#5b3fa0);background:var(--dds-p-soft,#efeafa);padding:11px 13px}',
    '#custDelDlg .cd-opt:has(input:disabled){opacity:.6;cursor:not-allowed}',
    '#custDelDlg .cd-opt input{width:auto;margin-top:2px;accent-color:var(--dds-p,#5b3fa0)}',
    '#custDelDlg .cd-opt strong{display:block;font-weight:600;font-size:14.5px}',
    '#custDelDlg .cd-opt span span{display:block;font-size:13px;color:var(--dds-soft,#6b6478);margin-top:2px;line-height:1.45}',
    '#custDelDlg .cd-note{display:flex;gap:10px;align-items:flex-start;font-size:13.5px;line-height:1.45;color:var(--dds-info,#245fa0);background:var(--dds-info-soft,#eef3fb);border-radius:10px;padding:10px 12px;margin:4px 0 0}',
    '#custDelDlg .cd-note svg{flex:0 0 auto;margin-top:2px}',
    '#custDelDlg .cd-err{margin:10px 0 0;font-size:13.5px;color:var(--dds-bad,#b42318)}',
    '#custDelDlg .btn.danger,#custDelDlg button.danger{background:var(--dds-bad,#b42318);color:#fff;border:0}',
    '@media (max-width:640px){#custDelDlg{margin:auto 0 0;width:100%;max-width:none;border-radius:20px 20px 0 0}#custDelDlg .row2{flex-direction:column-reverse}#custDelDlg .row2 .btn{width:100%;min-height:48px}}',
  ].join('\n');

  // the ticks, one markup for every door: p is the box's prefix (cu, st)
  function TICKS(p) {
    return '<fieldset class="cu-ticks" id="' + p + '-ticks"><legend>What to do now</legend>'
      + '<label class="cu-tick" id="' + p + '-t-deal" hidden><input type="checkbox" id="' + p + '-deal"><span><strong>Start a deal for them</strong><span>Their page then has the proposal, the agreement and invoices.</span></span></label>'
      + '<label class="cu-tick" id="' + p + '-t-web"><input type="checkbox" id="' + p + '-web"><span><strong>Make their website</strong><span>New site opens for them next, with their business details filled in. Nothing is published until you press Publish.</span></span></label>'
      + '<label class="cu-tick" id="' + p + '-t-inv"><input type="checkbox" id="' + p + '-inv"><span><strong>Invite them to their portal now</strong><span id="' + p + '-inv-why">We email them a link to sign in to their portal.</span></span></label>'
      + '</fieldset>';
  }
  var ADD_MARKUP = ''
    + '<dialog id="custDlg" aria-label="Add a customer">'
    + '<form id="custForm" class="dbody">'
    + '<div id="cust-fields">'
    + '<h3>Add a customer</h3>'
    + '<p class="cu-lead">Saves them to your customers, with a page for your work for them. Only what’s ticked below is made or sent.</p>'
    + '<label for="cu-name">Their name</label>'
    + '<input id="cu-name" type="text" maxlength="120" placeholder="Jane Doe" autocomplete="off">'
    + '<label for="cu-biz">Business name <span class="opt">(optional)</span></label>'
    + '<input id="cu-biz" type="text" maxlength="120" placeholder="Acme Bakery" autocomplete="off">'
    // builder item 484: one box, an email or a phone (it was two, "Email (or a phone)" beside "Phone (optional)").
    // It keeps the email box's id, which the browser tests have always filled.
    + '<label for="cu-email">Email or phone</label>'
    + '<input id="cu-email" type="text" maxlength="160" placeholder="jane@acmebakery.com or (555) 123-4567" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="cu-phone-too">'
    + '<p class="opt" id="cu-phone-too" style="margin:6px 0 0;font-size:13px" hidden></p>'   // sales item 407
    + TICKS('cu')
    + '<div class="row2"><button type="button" class="btn ghost" id="cu-cancel">Cancel</button><button type="submit" class="btn" id="cu-submit">Save customer</button></div>'
    + '</div>'
    + '<div id="cust-same" role="group" aria-label="Someone you already have?" style="display:none"></div>'
    + '<div id="cust-done" style="display:none"></div>'
    + '</form>'
    + '</dialog>';

  var O = null;   // the page's options (mount)
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // builder item 484: what the one box holds. An @ makes it an email (checked for its shape), else seven or more
  // digits a phone; anything else is neither, and says so. { email, phone } or { none } or { bad: words }.
  function contactOf(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return { none: true };
    if (s.indexOf('@') >= 0) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { email: s, phone: '' } : { bad: 'Check their email: it should look like name@example.com.' };
    if (s.replace(/\D/g, '').length >= 7 && /^[0-9+()\s.\-–\/#a-z]*$/i.test(s) && !/[a-wyz]/i.test(s.replace(/\b(?:ext|x)\b/gi, ''))) return { email: '', phone: s.slice(0, 40) };
    return { bad: 'Enter their email, or a phone number with its area code.' };
  }
  // The invite tick starts ticked only when an email is known as the box opens (a deal's person, an
  // enquiry's sender); an email typed into Add a customer never ticks it. Its words say where the
  // link goes, as the email is typed.
  function inviteTick(p, known, keep) {
    var t = $(p + '-inv'), why = $(p + '-inv-why'); if (!t) return;
    var em = p === 'cu' ? (contactOf($('cu-email').value).email || '') : ($(p + '-email') ? String($(p + '-email').value || '').trim() : '');
    if (!keep) t.checked = !!known;
    if (why) why.textContent = em ? 'We email ' + em + ' a link to sign in to their portal, on your studio’s brand.' : (p === 'cu' ? 'Type their email above, and we email them a link to sign in to their portal.' : 'We email them a link to sign in to their portal.');
  }
  // sales item 407: the one box holds their email, so the phone their enquiry came with goes along by itself, to the
  // check, the save and the details (it was left out of all three); a line under the box says so
  function phoneToo() { return String((OPEN.enquiry && OPEN.enquiry.phone) || '').trim(); }
  function phoneLine() {
    var el = $('cu-phone-too'), ph = phoneToo(), on = !!(ph && contactOf($('cu-email').value).email);
    el.hidden = !on; el.textContent = on ? 'Their phone, ' + (window.ddsPhoneWords ? window.ddsPhoneWords(ph) : ph) + ', is saved if they have none yet.' : '';
  }
  function toastWith(o, m, bad, action) { try { if (o && o.toast) o.toast(m, bad, action); else if (window.ddsToast) window.ddsToast(m, bad ? 'err' : 'ok', action); } catch (_) { /* a toast is never worth an error */ } }
  function css() {
    if (document.getElementById('dds-custdlg-css')) return;
    var st = document.createElement('style'); st.id = 'dds-custdlg-css'; st.textContent = CSS;
    document.head.appendChild(st);
  }
  var profileHref = function (clientId) { return '/crm.html?client_id=' + encodeURIComponent(clientId); };

  var OPEN = {};   // this opening's own: { prefill, enquiry: { id, found_via, phone }, after(data) }
  function open(o) {
    ensure();
    OPEN = o && typeof o === 'object' && !o.target ? o : {};   // a click event is no option
    var pf = OPEN.prefill || {};
    $('cu-name').value = pf.name || ''; $('cu-biz').value = pf.business_name || ''; $('cu-email').value = pf.email || pf.phone || '';
    // builder item 808: the two ticks start clear, the invite ticked only when an email is known; an
    // enquiry also offers its deal (ticked, as Make customer always made one)
    $('cu-t-deal').hidden = !OPEN.enquiry; $('cu-deal').checked = !!OPEN.enquiry;
    $('cu-web').checked = false;
    inviteTick('cu', !!contactOf($('cu-email').value).email); phoneLine();
    var h3 = document.querySelector('#cust-fields h3'); if (h3) h3.textContent = OPEN.title || 'Add a customer';
    $('cust-fields').style.display = ''; $('cust-done').style.display = 'none'; $('cust-done').innerHTML = '';
    $('cust-same').style.display = 'none'; $('cust-same').innerHTML = ''; SAME_OK = false; BACK = null; AS_NEW = false;
    var sb = $('cu-submit'); if (sb) { sb.disabled = false; sb.textContent = 'Save customer'; }
    // Name is the box's first field, so showModal already focuses it; the late nudge never
    // pulls focus back from a field someone has moved to (item 199's focus race)
    var d = $('custDlg'); d.showModal();
    // builder item 808: with the ticks the box can be taller than the screen, and a scrolling box is
    // focusable itself, so showModal lands on the form; the name field takes it (never a field moved to)
    var onBox = function (a) { return !d.contains(a) || a === d || a === $('custForm'); };
    if (onBox(document.activeElement)) $('cu-name').focus();
    setTimeout(function () { if (onBox(document.activeElement)) $('cu-name').focus(); }, 20);
  }

  function submit(e) {
    e.preventDefault();
    var name = $('cu-name').value.trim(), business_name = $('cu-biz').value.trim(), said = contactOf($('cu-email').value);
    // sales item 150: an email or a phone saves them; with a phone alone, a name says who this is
    if (said.none) { toastWith(O, 'Enter their email or phone number to save them.', true); $('cu-email').focus(); return; }
    if (said.bad) { toastWith(O, said.bad, true); $('cu-email').focus(); return; }
    var email = said.email, phone = said.phone || phoneToo();
    if (!email && !name) { toastWith(O, 'Enter their name too, so you know who this is.', true); $('cu-name').focus(); return; }
    var btn = $('cu-submit'); btn.disabled = true; btn.textContent = 'Saving…';
    var failed = function (m) { toastWith(O, m || 'We couldn’t save them just now.', true); btn.disabled = false; btn.textContent = 'Save customer'; };
    // sales item 190: "is this someone you already have?" first, the way Add a contact asks. A server
    // without the check (or one that can't answer) saves them, as before.
    if (!SAME_OK) {
      var q = new URLSearchParams(); if (name || business_name) q.set('name', name || business_name); if (email) q.set('email', email); if (phone) q.set('phone', phone);
      return Promise.resolve().then(function () { return O.request('GET', '/sales/people/check?' + q.toString()); }).then(function (r) {
        var m = r && r.ok && r.body && r.body.data && Array.isArray(r.body.data.matches) ? r.body.data.matches : [];
        // sales item 407: the same email is a contact's who isn't a customer yet (answering an enquiry makes its sender
        // one): that is who this is, so they are saved as the customer. Only a customer who looks the same is still
        // asked about. No `customer` in the answer is an older server, and is asked as before.
        var same = m.filter(function (x) { return (x.reasons || []).indexOf('same email') >= 0; })[0], contact = !!same && same.customer === false;
        if (same && same.customer === null) { failed('We couldn’t check your customers just now, so nothing was saved. Try again in a moment.'); return; }
        if (contact) m = m.filter(function (x) { return x.customer === true; });
        if (m.length || (contact && !itsThem(same, name, email))) { btn.disabled = false; btn.textContent = 'Save customer'; if (m.length) showSame(m); else showContact(same); return; }
        SAME_OK = true; return submit(e);
      }, function () { SAME_OK = true; return submit(e); });
    }
    SAME_OK = false;
    // The pages go live on merge and the server only with the deploy that follows. A server from
    // before item 241 reads every mode but 'connect' as "set up their website and invite them",
    // so the box asks for 'connect' with save: true. This server saves the customer; an older one
    // only saves them to the contacts and emails nobody.
    var ticks = { deal: !!OPEN.enquiry && $('cu-deal').checked, web: $('cu-web').checked, inv: $('cu-inv').checked };
    if (ticks.inv && !email) { toastWith(O, 'Type their email, or untick Invite them to their portal.', true); $('cu-email').focus(); btn.disabled = false; btn.textContent = 'Save customer'; return; }
    var body = { mode: 'connect', save: true, name: name || undefined, business_name: business_name || undefined, email: email || undefined, phone: phone || undefined };
    if (OPEN.enquiry && OPEN.enquiry.id) body.source_submission_id = OPEN.enquiry.id;   // builder item 808: the enquiry it came from leaves the queue
    if (AS_NEW) { body.new_anyway = true; AS_NEW = false; }
    return Promise.resolve().then(function () { return O.request('POST', '/sales/customers', body); }).then(function (r) {
      var gone = r && r.status === 409 && r.body && r.body.error === 'recently_deleted' && r.body.customer;   // builder item 868
      if (gone) { btn.disabled = false; btn.textContent = 'Save customer'; showDeleted(gone); return 'stop'; }
      if (!r || !r.ok) {
        failed(r && r.status === 403 ? 'Customers are part of your plan’s business tools — an upgrade adds them.' : (r && r.body && r.body.message) || '');
        return 'stop';
      }
      var data = (r.body && r.body.data) || {};
      return afterSave(data, ticks, { name: name, business_name: business_name, email: email, phone: phone }).then(function (done) {
        showDone(data, name, business_name, email || phone, done);
        if (OPEN.after) try { OPEN.after(data, done); } catch (_) { /* the page's own follow-up never undoes the save */ }
      });
    }).then(function (how) {
      if (how === 'stop') return;
      // the save SUCCEEDED: the list refresh is best-effort and never repaints that success as
      // a failure (SS6); its own failure gets the soft couldn't-refresh line
      return Promise.resolve().then(function () { return O.done ? O.done() : null; })
        .catch(function () { toastWith(O, 'We couldn’t refresh the list just now — Refresh will catch it up.', true); });
    }, function () { failed(''); });
  }

  // builder item 808: what the ticks asked for, after the customer is saved, each said as it went.
  // done: { deal: id|null|false, invited: true|false|null, invite_msg, web: client_id|'' }
  function afterSave(data, ticks, who) {
    var done = { deal: null, invited: null, invite_msg: '', web: '' };
    var cid = data && data.client_id && !data.requested ? String(data.client_id) : '';
    if (!cid) return Promise.resolve(done);
    var chain = Promise.resolve();
    if (ticks.deal && OPEN.enquiry) chain = chain.then(function () {
      var e = OPEN.enquiry, found = e.found_via ? { found_via: e.found_via } : {};
      return Promise.resolve(O.request('POST', '/sales/contacts', Object.assign({ name: who.name || '', email: who.email || '', phone: who.phone || e.phone || '' }, found))).then(function (c) {
        var contactId = c && c.ok && c.body && c.body.data ? c.body.data.id : null;
        return O.request('POST', '/sales/deals', Object.assign({ title: who.business_name || who.name || who.email, contact_id: contactId, source: 'website_form', source_submission_id: e.id }, found));
      }).then(function (d) { done.deal = d && d.ok && d.body && d.body.data ? d.body.data.id : false; }, function () { done.deal = false; });
    });
    if (ticks.inv && who.email && !data.connected) chain = chain.then(function () {
      return Promise.resolve(O.request('POST', '/sales/customers/' + encodeURIComponent(cid) + '/invite', { email: who.email })).then(function (r) {
        var x = r && r.body && r.body.data;
        done.invited = !!(r && r.ok && x && x.invited);
        if (!(r && r.ok)) done.invite_msg = (r && r.body && r.body.message) || 'The invite didn’t go just now.';
        else if (!done.invited) done.invite_msg = 'Their portal is ready, but our email didn’t go out.';
      }, function () { done.invited = false; done.invite_msg = 'The invite didn’t go just now.'; });
    });
    if (ticks.web) done.web = cid;
    return chain.then(function () { return done; });
  }

  var SAME_OK = false;
  // sales item 268: the same email is not a maybe. "Add as new anyway" with another customer's email
  // said the new business was already a customer, kept none of the name, business or phone, and
  // Open their profile opened the other customer. Now it says whose email it is, and offers Open
  // them, Add these details to them, or Use another email.
  var SAME_WORDS = { phone: 'phone', company: 'business name', name: 'name' };
  function sameList(ks) { var w = (ks || []).map(function (k) { return SAME_WORDS[k] || k; }); return w.length < 2 ? (w[0] || '') : w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1]; }
  function showSameEmail(m) {
    var box = $('cust-same'), who = m.name || m.email || 'someone you already have';
    var name = $('cu-name').value.trim(), business_name = $('cu-biz').value.trim(), said = contactOf($('cu-email').value), email = said.email || '', phone = said.phone || phoneToo();
    box.innerHTML = '<h3 style="margin:0 0 6px">This email belongs to ' + esc(who) + '</h3><p class="opt" style="margin:0 0 10px">' + esc(email) + ' is saved on ' + esc(who) + '. One email belongs to one person, so add what you typed to them, or use another email for ' + esc(business_name || name || 'this customer') + '.</p>'
      + '<div class="same-m"><div><b>' + esc(who) + '</b><div class="opt">' + esc([m.email, m.phone].filter(Boolean).join(' · ')) + '</div></div><a class="btn ghost" id="cu-same-open" aria-label="Open ' + esc(who) + '" href="/crm.html?contact=' + encodeURIComponent(m.id || '') + '">Open</a></div>'
      + '<div class="row2"><button type="button" class="btn ghost" id="cu-same-back">Use another email</button><button type="button" class="btn" id="cu-same-add">Add these details to them</button></div>';
    $('cust-fields').style.display = 'none'; box.style.display = '';
    $('cu-same-back').onclick = function () { box.style.display = 'none'; box.innerHTML = ''; $('cust-fields').style.display = ''; var el = $('cu-email'); el.focus(); el.select(); };
    $('cu-same-add').onclick = function () {
      var b = $('cu-same-add'); b.disabled = true; b.textContent = 'Adding…';
      Promise.resolve().then(function () { return O.request('POST', '/sales/contacts', { email: email, name: name || undefined, phone: phone || undefined, company: business_name || undefined, same_email: 'add' }); }).then(function (r) {
        if (!r || !r.ok) { toastWith(O, (r && r.body && r.body.message) || 'Those details didn’t save just now. Try again.', true); b.disabled = false; b.textContent = 'Add these details to them'; return; }
        var x = r.body || {}, added = Array.isArray(x.added) ? x.added : [], kept = Array.isArray(x.kept) ? x.kept : [];
        var line = added.length ? 'Added to ' + esc(who) + ': the ' + esc(sameList(added)) + '.' : esc(who) + ' already had everything you typed.';
        if (kept.length) line += ' Their own ' + esc(sameList(kept)) + ' stayed.';
        box.style.display = 'none'; box.innerHTML = '';
        var done = $('cust-done');
        done.innerHTML = '<div class="done"><div class="tick" aria-hidden="true">✓</div><h3 style="margin:0 0 4px">Added to ' + esc(who) + '</h3><p>' + line + '</p></div>'
          + '<div class="row2"><button type="button" class="btn ghost" id="cu-close">Done</button><a class="btn" id="cu-open" href="/crm.html?contact=' + encodeURIComponent(m.id || '') + '">Open ' + esc(who) + '</a></div>';
        done.style.display = '';
        $('cu-open').focus();
        $('cu-close').onclick = function () { $('custDlg').close(); };
        if (O.done) Promise.resolve().then(function () { return O.done(); }).catch(function () { /* the list catches up on its next load */ });
      }, function () { toastWith(O, 'Those details didn’t save just now. Try again.', true); b.disabled = false; b.textContent = 'Add these details to them'; });
    };
    $('cu-same-add').focus();
  }
  // sales item 407: is this contact plainly who was meant? Their own enquiry, or no other name typed.
  function itsThem(m, name, email) {
    var low = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); };
    return !!(OPEN.enquiry && low((OPEN.prefill || {}).email) === low(email)) || !name || !m.name || low(m.name) === low(name);
  }
  // …and when another name was typed, say whose email it is, and make them the customer on one press
  function showContact(m) {
    var box = $('cust-same'), who = m.name || m.email, as = $('cu-biz').value.trim() || $('cu-name').value.trim();
    box.innerHTML = '<h3 style="margin:0 0 6px">' + esc(who) + ' is in your contacts</h3><p class="opt" style="margin:0 0 10px">This is their email, and they aren’t a customer yet. Make them your customer as ' + esc(as) + ', and their own name stays. For somebody else, use another email.</p>'
      + '<div class="same-m"><div><b>' + esc(who) + '</b><div class="opt">' + esc([m.email, m.phone].filter(Boolean).join(' · ')) + '</div></div><a class="btn ghost" aria-label="Open ' + esc(who) + '" href="/crm.html?contact=' + encodeURIComponent(m.id || '') + '">Open</a></div>'
      + '<div class="row2"><button type="button" class="btn ghost" id="cu-same-back">Use another email</button><button type="button" class="btn" id="cu-same-add">Make them a customer</button></div>';
    $('cust-fields').style.display = 'none'; box.style.display = '';
    var fields = function () { box.style.display = 'none'; box.innerHTML = ''; $('cust-fields').style.display = ''; };
    $('cu-same-back').onclick = function () { fields(); var el = $('cu-email'); el.focus(); el.select(); };
    $('cu-same-add').onclick = function () { fields(); SAME_OK = true; $('custForm').requestSubmit(); };
    $('cu-same-add').focus();
  }
  function showSame(matches) {
    for (var i = 0; i < matches.length; i++) if ((matches[i].reasons || []).indexOf('same email') >= 0) return showSameEmail(matches[i]);
    var box = $('cust-same');
    box.innerHTML = '<h3 style="margin:0 0 6px">Is this someone you already have?</h3><p class="opt" style="margin:0 0 10px">It looks like:</p>'
      + matches.slice(0, 3).map(function (m) { var why = (m.customer === true ? ['your customer already'] : []).concat(m.reasons || []).join(', '); return '<div class="same-m"><div><b>' + esc(m.name || m.email || m.phone || 'Someone') + '</b>' + (why ? '<div class="opt">' + esc(why) + '</div>' : '') + '</div><a class="btn ghost" href="/crm.html?contact=' + encodeURIComponent(m.id || '') + '">Open</a></div>'; }).join('')
      + '<div class="row2"><button type="button" class="btn ghost" id="cu-same-back">Go back</button><button type="button" class="btn" id="cu-same-add">Add as new anyway</button></div>';
    $('cust-fields').style.display = 'none'; box.style.display = '';
    $('cu-same-back').onclick = function () { box.style.display = 'none'; box.innerHTML = ''; $('cust-fields').style.display = ''; $('cu-name').focus(); };
    $('cu-same-add').onclick = function () { box.style.display = 'none'; box.innerHTML = ''; $('cust-fields').style.display = ''; SAME_OK = true; $('custForm').requestSubmit(); };
    $('cu-same-add').focus();
  }

  // builder item 868: they are in Recently deleted. The server changed nothing and said who, so this asks: bring
  // them back whole, as Restore does, and the same Save goes on; or, for somebody who never had a sign-in, save
  // a new customer and leave the deleted one where it is. (It brought them back by itself, and said "nothing new was made".)
  var BACK = null, AS_NEW = false;
  function showDeleted(k) {
    var box = $('cust-same'), who = String(k.name || '').trim() || 'This customer', day = k.deleted_at && window.ddsDate ? window.ddsDate.short(k.deleted_at) : '';
    box.innerHTML = '<h3 style="margin:0 0 6px">' + esc(who) + ' is in Recently deleted</h3><p class="opt" style="margin:0 0 10px">' + (day ? 'They were deleted on ' + esc(day) + '. ' : '')
      + 'Bring them back, and their project and their people come back too' + (k.website ? ', and their website comes out of the Trash' : '') + '.' + (k.can_add ? ' Or save a new customer, and the deleted one stays where it is.' : '') + '</p>'
      + '<div class="row2"><button type="button" class="btn ghost" id="cu-same-back">Go back</button>' + (k.can_add ? '<button type="button" class="btn ghost" id="cu-same-new">Save as new</button>' : '') + '<button type="button" class="btn" id="cu-same-add">Bring them back</button></div>';
    $('cust-fields').style.display = 'none'; box.style.display = '';
    var fields = function () { box.style.display = 'none'; box.innerHTML = ''; $('cust-fields').style.display = ''; };
    var save = function () { fields(); SAME_OK = true; $('custForm').requestSubmit(); };
    $('cu-same-back').onclick = function () { fields(); $('cu-email').focus(); };
    if (k.can_add) $('cu-same-new').onclick = function () { AS_NEW = true; save(); };
    $('cu-same-add').onclick = function () {
      var b = $('cu-same-add'), opening = OPEN, busy = function (on) { [].forEach.call(box.querySelectorAll('button'), function (x) { x.disabled = on; }); b.textContent = on ? 'Bringing them back…' : 'Bring them back'; };
      var no = function (m) { toastWith(O, m || 'They didn’t come back just now. Please try again.', true); busy(false); };
      busy(true);
      window.ddsCustomerDelete.restore(O, k.client_id).then(function (r) {
        if (!r || !(r.ok || r.status === 404)) { no(r && r.body && r.body.message); return; }   // 404: somebody brought them back already
        if (OPEN !== opening || !$('custDlg').open) {   // the box was closed meanwhile: they are back all the same, and nothing else is saved
          toastWith(O, who + ' is back on Customers.');
          if (O.done) Promise.resolve().then(function () { return O.done(); }).catch(function () { /* the list catches up on its next load */ });
          return;
        }
        BACK = Object.assign({ client_id: k.client_id, name: who }, r.ok && r.body && r.body.data);
        save();
      }, function () { no(''); });
    };
    $('cu-same-add').focus();
  }

  function showDone(d, name, business_name, email, done) {
    done = done || {};
    var back = BACK && d.client_id === BACK.client_id ? BACK : null; BACK = null;
    var who = esc(business_name || name || email);
    var heading, line, openBtn = '';
    if (d.requested) {
      // final pass S1: an account that isn't yours yet is asked, never taken
      heading = 'Request sent';
      line = who + ' already has a Studio OS account, so they need to say yes first. They’ll see your request the next time they sign in.';
    } else if (back) {
      // builder item 868: what came back with them, and what couldn't
      heading = esc(back.name) + ' is back';
      line = 'They’re on your Customers list again, with their project and their people.' + (back.site ? ' ' + esc(back.site.restored ? 'Their website is back on Sites.' : back.site.message || 'Their website is still in the Trash on Sites.') : '')
        + (back.people_note ? ' ' + esc(back.people_note) : '') + (done.invited === true || done.web ? '' : ' Nobody was emailed.');
    } else if (d.connected && d.name) {
      // sales item 268: the email is another customer's, so say whose, and name the record Open opens
      heading = 'This email belongs to ' + esc(d.name);
      line = esc(d.name) + ' is already your customer, so nothing new was made and nothing was emailed. To add ' + who + ' as a customer of their own, use their own email.';
    } else if (d.connected) {
      heading = 'Connected again';
      line = who + ' was already your customer, so they’re connected again. Nothing was emailed and no website was made.';
    } else if (d.already) {
      heading = 'Already your customer';
      line = who + ' is already on your Customers list. Nothing new was made.';
    } else if (d.mode === 'connect') {
      // an older server's answer, in the minutes before the deploy: a contact, not a customer yet
      heading = 'Saved to your contacts';
      line = who + ' is in your contacts. No website yet, and nothing was emailed.';
    } else {
      heading = 'Saved to your customers';
      line = who + ' is on your Customers list.' + (done.invited === true ? '' : done.web ? ' Nothing was emailed.' : ' No website yet, and nothing was emailed.');
    }
    // builder item 808: each tick, said as it went
    var items = [];
    if (done.deal) items.push('<li>A deal is started for them.</li>'); else if (done.deal === false) items.push('<li class="bad">The deal didn’t start just now. Start it from their page.</li>');
    if (done.invited === true) items.push('<li>The invite went to ' + esc(email) + '.</li>'); else if (done.invited === false) items.push('<li class="bad">' + esc(done.invite_msg || 'The invite didn’t go.') + ' Invite them from their page.</li>');
    if (done.web) items.push('<li>Next, their website: New site opens for them, to pick how it starts.</li>');
    if (items.length) line += '</p><ul class="cu-done-list">' + items.join('') + '</ul><p>';
    if (d.client_id && !d.requested) openBtn = done.web
      ? '<a class="btn ghost" id="cu-open-page" href="' + esc(profileHref(d.client_id)) + '">Open their page</a><a class="btn" id="cu-open" href="/sites.html?for=' + encodeURIComponent(done.web) + '">Make their website</a>'
      : '<a class="btn" id="cu-open" href="' + esc(profileHref(d.client_id)) + '">' + (d.connected && d.name ? 'Open ' + esc(d.name) : 'Open their profile') + '</a>';
    $('cust-fields').style.display = 'none';
    var done = $('cust-done');
    done.innerHTML = '<div class="done"><div class="tick" aria-hidden="true">✓</div><h3 style="margin:0 0 4px">' + heading + '</h3><p>' + line + '</p></div>'
      + '<div class="row2">' + (openBtn ? (done.web ? '' : '<button type="button" class="btn ghost" id="cu-again">Add another</button>') + openBtn : '<button type="button" class="btn" id="cu-close">Done</button>') + '</div>';
    done.style.display = '';
    var first = $('cu-open') || $('cu-close'); if (first) first.focus();
    var cl = $('cu-close'); if (cl) cl.onclick = function () { $('custDlg').close(); };
    var ag = $('cu-again'); if (ag) ag.onclick = function () { open(); };
  }

  function ensure() {
    css();
    if ($('custDlg')) return;
    var holder = document.createElement('div'); holder.innerHTML = ADD_MARKUP;
    document.body.appendChild(holder.firstChild);
    $('cu-cancel').onclick = function () { $('custDlg').close(); };
    $('custForm').onsubmit = submit;
    $('cu-email').addEventListener('input', function () { inviteTick('cu', false, true); phoneLine(); });
  }

  // ── Start building (builder items 807 and 808): the same ticks for a won deal (Convert) or a customer ──
  // o: { request, toast, mode: 'deal' | 'customer', deal_id, client_id, name, email,
  //      has: { website, portal } (what they already have), onDone(result), onClose(result) }
  // A deal is saved as their customer with its project and the usual steps (POST /sales/deals/:id/convert,
  // which makes no website and emails nobody); then the ticks: the invite (their page's own route), and
  // their website, which New site makes once its start is picked. A customer gets only what they lack.
  function start(o) {
    css();
    o = o || {};
    var unknown = o.has === null && o.mode !== 'deal';   // review S8: their read failed, so what they have is not known
    var has = o.has || {}, deal = o.mode === 'deal';
    var who = String(o.name || '').trim() || 'them';
    var old = $('startDlg'); if (old) old.remove();
    var d = document.createElement('dialog'); d.id = 'startDlg'; d.setAttribute('aria-labelledby', 'st-title');
    var em = String(o.email || '').trim();
    d.innerHTML = '<form class="dbody" method="dialog" id="st-form">'
      + '<h3 id="st-title">Start building for ' + esc(who) + '</h3>'
      + (unknown ? '<p class="st-lead">We couldn’t check what they already have just now, so nothing is offered. Try again in a moment.</p>'
        : '<p class="st-lead">' + (deal ? 'Saves them as your customer, with their project and the usual steps to work through. ' : '') + 'Only what’s ticked below is made or sent.</p>')
      + TICKS('st')
      + '<p class="st-lead" id="st-when" hidden></p>'
      + '<div id="st-em-wrap" hidden><label class="st-em" for="st-email">Their email</label><input id="st-email" type="email" maxlength="160" autocomplete="off" value="' + esc(em) + '"></div>'
      + '<p class="st-err" id="st-err" role="alert" hidden></p>'
      + '<div class="row2"><button type="button" class="btn ghost" id="st-cancel">Cancel</button><button type="submit" class="btn" id="st-go">' + (deal ? 'Start building' : 'Do it') + '</button></div>'
      + '<div id="st-done" hidden></div>'
      + '</form>';
    document.body.appendChild(d);
    $('st-t-web').hidden = !!has.website || unknown; $('st-t-inv').hidden = !!has.portal || unknown;
    if (unknown) { $('st-ticks').hidden = true; $('st-go').hidden = true; }
    $('st-web').checked = false;
    inviteTick('st', !!em && !has.portal);
    var emWrap = $('st-em-wrap');
    // review S7: while the invite is ticked, the box says it goes on the press, where the button is
    var showEm = function () {
      emWrap.hidden = !$('st-inv').checked || !!em;
      var w = $('st-when'), on = $('st-inv').checked && !$('st-t-inv').hidden;
      w.hidden = !on; w.textContent = on ? 'The invite email goes ' + (em ? 'to ' + em + ' ' : '') + 'when you press ' + (deal ? 'Start building' : 'Do it') + '.' : '';
    };
    $('st-inv').addEventListener('change', showEm); showEm();
    $('st-email').addEventListener('input', function () { inviteTick('st', false, true); });
    var opener = o.back || document.activeElement, RES = null;
    d.addEventListener('close', function () { d.remove(); if (opener && opener.isConnected && opener.focus) try { opener.focus(); } catch (_) { /* */ } if (RES && o.onClose) try { o.onClose(RES); } catch (_) { /* */ } });
    $('st-cancel').onclick = function () { d.close(); };
    var req = function (m, p, b) { return Promise.resolve(o.request(m, p, b)); };
    $('st-form').onsubmit = function (e) {
      e.preventDefault();
      var go = $('st-go'), err = $('st-err');
      var ticks = { web: !$('st-t-web').hidden && $('st-web').checked, inv: !$('st-t-inv').hidden && $('st-inv').checked };
      var email = String($('st-email').value || '').trim();
      if (ticks.inv && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'Type their email for the invite, or untick it.'; err.hidden = false; emWrap.hidden = false; $('st-email').focus(); return; }
      if (!deal && !ticks.web && !ticks.inv) { d.close(); return; }
      go.disabled = true; go.textContent = deal ? 'Starting…' : 'Working…'; err.hidden = true;
      var res = { client_id: o.client_id || '', converted: false, invited: null, invite_msg: '', web: '' };
      var chain = Promise.resolve();
      if (deal) chain = chain.then(function () {
        return req('POST', '/sales/deals/' + encodeURIComponent(o.deal_id) + '/convert', {}).then(function (r) {
          if (!r || !r.ok) { var x = new Error((r && r.body && r.body.message) || 'That didn’t go through. Nothing changed.'); x.stop = true; throw x; }
          var x = (r.body && r.body.data) || {}; res.client_id = String(x.client_id || ''); res.converted = true; res.project_id = x.project_id || null; res.site_id = x.site_id || null;
        });
      });
      chain = chain.then(function () {
        if (!ticks.inv || !res.client_id) return;
        return req('POST', '/sales/customers/' + encodeURIComponent(res.client_id) + '/invite', { email: email }).then(function (r) {
          var x = r && r.body && r.body.data;
          res.invited = !!(r && r.ok && x && x.invited);
          if (!(r && r.ok)) res.invite_msg = (r && r.body && r.body.message) || 'The invite didn’t go just now.';
          else if (!res.invited) res.invite_msg = 'Their portal is ready, but our email didn’t go out.';
        }, function () { res.invited = false; res.invite_msg = 'The invite didn’t go just now.'; });
      }).then(function () {
        if (ticks.web && res.client_id) res.web = res.client_id;
        // what happened, each part said
        var items = [];
        if (res.converted) items.push('<li>' + esc(who) + ' is your customer, with their project and its usual steps.</li>');
        if (res.invited === true) items.push('<li>The invite went to ' + esc(email) + '.</li>');
        else if (res.invited === false) items.push('<li class="bad">' + esc(res.invite_msg) + ' Invite them from their page.</li>');
        else items.push('<li>Nobody was emailed.</li>');
        items.push(res.web ? '<li>Next, their website: New site opens for them, to pick how it starts.</li>' : '<li>No website was made.</li>');
        $('st-ticks').hidden = true; emWrap.hidden = true; go.parentNode.hidden = true;
        var lead = d.querySelector('.st-lead'); if (lead) lead.hidden = true;
        var done = $('st-done');
        done.innerHTML = '<div class="done"><div class="tick" aria-hidden="true">✓</div><ul class="cu-done-list">' + items.join('') + '</ul></div>'
          + '<div class="row2">' + (res.web ? '<button type="button" class="btn ghost" id="st-close">Done</button><a class="btn" id="st-site" href="/sites.html?for=' + encodeURIComponent(res.web) + '">Make their website</a>' : '<button type="button" class="btn" id="st-close">Done</button>') + '</div>';
        done.hidden = false;
        var first = $('st-site') || $('st-close'); if (first) first.focus();
        $('st-close').onclick = function () { d.close(); };
        RES = res;
        if (o.onDone) try { o.onDone(res); } catch (_) { /* the page's own refresh never undoes what was done */ }
      }).catch(function (x) {
        go.disabled = false; go.textContent = deal ? 'Start building' : 'Do it';
        err.textContent = (x && x.message) || 'That didn’t go through. Nothing changed.'; err.hidden = false;
      });
    };
    d.showModal();
    var first = function () { var f = !$('st-t-web').hidden ? $('st-web') : $('st-go'); var a = document.activeElement; if (f && (!d.contains(a) || a === d || a === $('st-form'))) f.focus(); };
    first(); setTimeout(first, 20);
    return d;
  }

  window.ddsAddCustomer = {
    // opts: { request(method, path, body) → {ok,status,body}, toast(msg, bad), done() }
    mount: function (opts) { O = opts || {}; ensure(); return { open: open }; },
    open: open,
    start: start,   // round ten (builder item 808): Start building, the same ticks for a deal or a customer
    contactOf: contactOf,   // builder item 484: what the one box holds (the tests read it)
  };

  // ── Delete customer (item 241): one box for their profile and the Customers list ──
  // customer: { client_id, name, website: { state: 'none'|'workspace'|'ours'|'elsewhere', in_trash, live }, can_manage_sites }
  var TRASH = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h16M10 7V5h4v2M6.5 7l1 13h9l1-13"/></svg>';
  var CLOCK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  // sales item 377: a deal still open isn't deleted with them, so the question says where it stays
  function dealsStay(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return list.length === 1 ? ' Their open deal, “' + esc(list[0].title || 'Deal') + '”, stays on your Pipeline.' : ' Their ' + list.length + ' open deals stay on your Pipeline.';
  }
  function openDelete(o) {
    css();
    var c = o.customer || {}, w = c.website || {};
    var hasSite = !!w.state && w.state !== 'none' && !w.in_trash;
    var canTrash = c.can_manage_sites !== false;
    var what = w.state === 'workspace' ? 'workspace' : 'website';
    var old = $('custDelDlg'); if (old) old.remove();
    var d = document.createElement('dialog'); d.id = 'custDelDlg'; d.setAttribute('aria-labelledby', 'cd-title');
    d.innerHTML = '<form class="dbody" method="dialog" id="cd-form">'
      + '<div class="cd-head"><span class="cd-mark">' + TRASH + '</span><h3 id="cd-title">Delete ' + esc(c.name || 'this customer') + '?</h3></div>'
      + '<p class="cd-what">They leave Customers and Contacts, with their project and its messages. Their invoices stay in Invoices, as money records always do.' + dealsStay(c.open_deals) + '</p>'
      + (hasSite ? '<fieldset id="cd-site"><legend>Their ' + what + '</legend>'
        + '<label class="cd-opt"><input type="radio" name="cdsite" value="trash"' + (canTrash ? ' checked' : ' disabled') + '><span><strong>Move it to the Trash</strong><span>'
        + (canTrash ? 'It leaves Sites' + (w.live ? ' and goes offline' : '') + '. You can restore it from the Trash on Sites for 90 days.' : 'Only someone who looks after your clients’ sites can move one to the Trash.') + '</span></span></label>'
        + '<label class="cd-opt"><input type="radio" name="cdsite" value="keep"' + (canTrash ? '' : ' checked') + '><span><strong>Keep it on Sites</strong><span>It stays as it is, and you keep looking after it without a customer.</span></span></label>'
        + '</fieldset>' : (w.in_trash ? '<p class="cd-what">Their website is already in the Trash on Sites.</p>' : ''))
      + '<p class="cd-note">' + CLOCK + '<span id="cd-back">Changed your mind? Bring them back from Recently deleted for 30 days' + (hasSite && canTrash ? ', and their ' + what + ' with them' : '') + '.</span></p>'
      + '<p class="cd-err" id="cd-err" role="alert" hidden></p>'
      + '<div class="row2"><button type="button" class="btn ghost" id="cd-cancel">Cancel</button><button type="submit" class="btn danger" id="cd-go" data-needs="delete">Delete customer</button></div>'
      + '</form>';
    document.body.appendChild(d);
    var back = function () { var b = $('cd-back'); var t = d.querySelector('input[name="cdsite"]:checked'); if (b) b.textContent = 'Changed your mind? Bring them back from Recently deleted for 30 days' + (t && t.value === 'trash' ? ', and their ' + what + ' with them' : '') + '.'; };
    d.querySelectorAll('input[name="cdsite"]').forEach(function (r) { r.addEventListener('change', back); });
    var opener = o.back || document.activeElement;
    var close = function () { d.close(); };
    d.addEventListener('close', function () { d.remove(); if (opener && opener.isConnected && opener.focus) try { opener.focus(); } catch (_) { /* */ } });
    $('cd-cancel').onclick = close;
    $('cd-form').onsubmit = function (e) {
      e.preventDefault();
      var go = $('cd-go'), err = $('cd-err'), t = d.querySelector('input[name="cdsite"]:checked');
      // sales item 323: a website already in the Trash stays there ('keep' leaves it as it is); the box sent {} and the server refused
      var body = hasSite ? { site: t ? t.value : 'keep' } : (w.in_trash ? { site: 'keep' } : {});
      go.disabled = true; go.textContent = 'Deleting…'; err.hidden = true;
      Promise.resolve().then(function () { return o.request('POST', '/sales/customers/' + encodeURIComponent(c.client_id) + '/delete', body); }).then(function (r) {
        if (!r || !r.ok) { err.textContent = (r && r.body && r.body.message) || 'We couldn’t delete them just now. Please try again.'; err.hidden = false; go.disabled = false; go.textContent = 'Delete customer'; return; }
        opener = null; d.close();
        if (o.onDeleted) o.onDeleted((r.body && r.body.data) || {});
      }, function () { err.textContent = 'We couldn’t delete them just now. Please try again.'; err.hidden = false; go.disabled = false; go.textContent = 'Delete customer'; });
    };
    d.showModal();
    setTimeout(function () { var f = d.querySelector('input[name="cdsite"]:checked') || $('cd-cancel'); var a = document.activeElement; if (f && (!d.contains(a) || a === d)) f.focus(); }, 20);
    return d;
  }
  /** Undo a delete (the toast right after, or Recently deleted). */
  function restore(o, clientId) {
    return Promise.resolve().then(function () { return o.request('POST', '/sales/customers/' + encodeURIComponent(clientId) + '/restore', {}); });
  }
  window.ddsCustomerDelete = { open: openDelete, restore: restore };
})();
