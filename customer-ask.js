// ── The questions Add a customer asks before it saves ───────────────────────────────
// customer-add.js fetches this as its box opens, so a question is there by the press, and no page's first
// visit carries it (page sizes, builder item 506). Four questions in one look, each with its own answers:
//   maybe(list)       is this someone you already have? (sales item 190)
//   same(m, typed)    this email is another customer's (sales item 268)
//   contact(m, typed) this email is a contact's, and another name was typed (sales item 407)
//   deleted(k)        they are in Recently deleted (builder item 868)
// K is what the box lends (KIT in customer-add.js); typed is what its form holds.
(function () {
  'use strict';
  if (window.ddsCustomerAsk) return;
  var st = document.createElement('style');
  st.textContent = '#custDlg .same-m{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--line,#e3e0d8)}'
    + '#custDlg .same-m>div{min-width:0;overflow-wrap:anywhere}#custDlg .same-m .btn{min-height:44px;flex:0 0 auto}'   // sales item 377: a long name wraps beside its Open button
    + '#cust-same .btn{display:inline-flex;align-items:center;justify-content:center;text-align:center}'
    + '@media (max-width:640px){#cust-same .row2{flex-direction:column-reverse}#cust-same .row2 .btn{width:100%;min-height:48px}}';   // builder item 868: a question's answers, one under the other on a phone
  document.head.appendChild(st);

  window.ddsCustomerAsk = function (K) {
    var $ = K.$, esc = K.esc;
    // one question in the form's place. answers: [id, words, what it does], the main one last, and focused
    function ask(head, words, people, answers) {
      var box = $('cust-same');
      box.innerHTML = '<h3 style="margin:0 0 6px">' + head + '</h3><p class="opt" style="margin:0 0 10px">' + words + '</p>' + people + '<div class="row2">'
        + answers.map(function (a, i) { return '<button type="button" class="btn' + (i < answers.length - 1 ? ' ghost' : '') + '" id="cu-same-' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>';
      $('cust-fields').style.display = 'none'; box.style.display = '';
      answers.forEach(function (a) { $('cu-same-' + a[0]).onclick = a[2]; });
      $('cu-same-add').focus();
    }
    var nameOf = function (m) { return m.name || m.email || m.phone || 'Someone'; };
    var link = function (m) { return '/crm.html?contact=' + encodeURIComponent(m.id || ''); };
    // who it is about, with Open beside them; the button says whose it is to a screen reader
    function person(m, under) {
      return '<div class="same-m"><div><b>' + esc(nameOf(m)) + '</b>' + (under ? '<div class="opt">' + esc(under) + '</div>' : '') + '</div><a class="btn ghost" aria-label="Open ' + esc(nameOf(m)) + '" href="' + link(m) + '">Open</a></div>';
    }
    var reach = function (m) { return [m.email, m.phone].filter(Boolean).join(' · '); };
    var other = ['back', 'Use another email', function () { K.form('cu-email'); $('cu-email').select(); }];

    function maybe(list) {
      ask('Is this someone you already have?', 'It looks like:',
        list.slice(0, 3).map(function (m) { return person(m, (m.customer === true ? ['your customer already'] : []).concat(m.reasons || []).join(', ')); }).join(''),
        [['back', 'Go back', function () { K.form('cu-name'); }], ['add', 'Add as new anyway', function () { K.save(); }]]);
    }

    // sales item 268: the same email is not a maybe. "Add as new anyway" with another customer's email
    // said the new business was already a customer, kept none of the name, business or phone, and
    // Open their profile opened the other customer. Now it says whose email it is, and offers Open
    // them, Add these details to them, or Use another email.
    var WORDS = { phone: 'phone', company: 'business name', name: 'name' };
    function listed(ks) { var w = ks.map(function (k) { return WORDS[k] || k; }); return esc(w.length < 2 ? (w[0] || '') : w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1]); }
    function same(m, typed) {
      var who = esc(m.name || m.email || 'someone you already have'), ADD = 'Add these details to them';
      ask('This email belongs to ' + who, esc(typed.email) + ' is saved on ' + who + '. One email belongs to one person, so add what you typed to them, or use another email for ' + esc(typed.business_name || typed.name || 'this customer') + '.',
        person(m, reach(m)), [other, ['add', ADD, function () {
          var b = $('cu-same-add'); b.disabled = true; b.textContent = 'Adding…';
          var no = function (r) { K.toast((r && r.body && r.body.message) || 'Those details didn’t save just now. Try again.', true); b.disabled = false; b.textContent = ADD; };
          K.send('/sales/contacts', { email: typed.email, name: typed.name || undefined, phone: typed.phone || undefined, company: typed.business_name || undefined, same_email: 'add' }).then(function (r) {
            if (!r || !r.ok) { no(r); return; }
            var x = r.body || {}, added = Array.isArray(x.added) ? x.added : [], kept = Array.isArray(x.kept) ? x.kept : [];
            K.done('Added to ' + who, (added.length ? 'Added to ' + who + ': the ' + listed(added) + '.' : who + ' already had everything you typed.') + (kept.length ? ' Their own ' + listed(kept) + ' stayed.' : ''),
              '<button type="button" class="btn ghost" id="cu-close">Done</button><a class="btn" id="cu-open" href="' + link(m) + '">Open ' + who + '</a>');
            K.refresh();
          }, no);
        }]]);
    }

    // sales item 407: whose email it is, and they are made the customer on one press
    function contact(m, typed) {
      var who = esc(nameOf(m));
      ask(who + ' is in your contacts', 'This is their email, and they aren’t a customer yet. Make them your customer as ' + esc(typed.business_name || typed.name) + ', and their own name stays. For somebody else, use another email.',
        person(m, reach(m)), [other, ['add', 'Make them a customer', function () { K.save(); }]]);
    }

    // builder item 868: they are in Recently deleted. The server changed nothing and said who, so this asks: bring
    // them back whole, as Restore does, and the same Save goes on; or, for somebody who never had a sign-in, save
    // a new customer and leave the deleted one where it is. (It brought them back by itself, and said "nothing new was made".)
    function deleted(k) {
      var who = String(k.name || '').trim() || 'This customer', day = k.deleted_at && window.ddsDate ? window.ddsDate.short(k.deleted_at) : '', BRING = 'Bring them back';
      var answers = [['back', 'Go back', function () { K.form('cu-email'); }], ['add', BRING, function () {
        var b = $('cu-same-add'), opening = K.opening(), busy = function (on) { [].forEach.call($('cust-same').querySelectorAll('button'), function (x) { x.disabled = on; }); b.textContent = on ? 'Bringing them back…' : BRING; };
        var no = function (m) { K.toast(m || 'They didn’t come back just now. Please try again.', true); busy(false); };
        busy(true);
        K.send('/sales/customers/' + encodeURIComponent(k.client_id) + '/restore', {}).then(function (r) {
          if (!r || !(r.ok || r.status === 404)) { no(r && r.body && r.body.message); return; }   // 404: somebody brought them back already
          if (K.opening() !== opening || !$('custDlg').open) { K.toast(who + ' is back on Customers.'); K.refresh(); return; }   // the box was closed meanwhile: they are back all the same, and nothing else is saved
          K.save({ back: Object.assign({ client_id: k.client_id, name: who }, r.ok && r.body && r.body.data) });
        }, function () { no(''); });
      }]];
      if (k.can_add) answers.splice(1, 0, ['new', 'Save as new', function () { K.save({ as_new: true }); }]);
      ask(esc(who) + ' is in Recently deleted', (day ? 'They were deleted on ' + esc(day) + '. ' : '')
        + 'Bring them back, and their project and their people come back too' + (k.website ? ', and their website comes out of the Trash' : '') + '.' + (k.can_add ? ' Or save a new customer, and the deleted one stays where it is.' : ''), '', answers);
    }
    return { maybe: maybe, same: same, contact: contact, deleted: deleted };
  };
})();
