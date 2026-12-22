// ── A site changed hands: what is left to say (sales items 408 and 421) ─────────
// On a customer's record (crm.html), which loads this file only when there is something to ask: who gets
// the invoices now, and who left with the old owner. The server works out both questions
// (lib/new_owner.ts); nothing moves until a button here is pressed.
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var list = function (xs) { return xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : (xs[0] || ''); };
  var who = function (p) { return p.email && p.email !== p.name ? p.name + ', ' + p.email : p.name; };
  function css() {
    if (document.getElementById('no-css')) return;
    var s = document.createElement('style'); s.id = 'no-css';
    s.textContent = '#newowner:not(:empty){margin-bottom:var(--dds-s4,16px)}.no-part{border-top:1px solid var(--line);margin-top:8px;padding-top:14px}.no-part p{margin:0;overflow-wrap:anywhere}.no-part .cs-p{margin-top:4px}'
      + '.no-pick{border:0;margin:6px 0 0;padding:0}.no-pick label{display:flex;gap:10px;align-items:center;min-height:44px;cursor:pointer;overflow-wrap:anywhere}.no-pick input{width:20px;height:20px;flex:none;margin:0}.no-err{color:var(--bad,#b3261e);font-size:14px;margin:8px 0 0}';
    document.head.appendChild(s);
  }
  /** o: { data, business, day(iso), send(body), changed(new_owner, words) } */
  function draw(host, o) {
    var d = o.data;
    if (!d || !(d.bills || []).length && !(d.people || []).length && !(d.unread && d.transfer_id)) { host.innerHTML = ''; return; }
    css();
    var own = d.owner, open = '<section class="cs-card plain" aria-labelledby="noT"><span class="cs-k">New owner</span>';
    if (d.unread) { host.innerHTML = open + '<h2 class="cs-t" id="noT" tabindex="-1">We couldn’t check who gets the invoices</h2><p class="cs-p">' + esc(o.business) + ' has a new owner. Refresh this page to try again.</p></section>'; return; }
    var h = open + '<h2 class="cs-t" id="noT" tabindex="-1">' + (d.bills.length ? 'Who gets the invoices now?' : 'Who left with the old owner?') + '</h2><p class="cs-p">' + esc(who(own)) + (who(own) !== own.name ? ',' : '') + ' took over the website' + (d.since ? ' on ' + esc(o.day(d.since)) : '') + '.' + (d.bills.length ? ' No invoice has moved to them yet.' : '') + '</p>';
    d.bills.forEach(function (p) {
      h += '<div class="no-part" data-payer="' + esc(p.id) + '"><p>Invoices for <b>' + esc(list(p.jobs.map(function (j) { return j.title; }))) + '</b> go to ' + esc(who(p)) + '.</p>'
        + (p.card ? '<p class="cs-p">Their monthly plan stays on the card it’s paid with now, whichever you pick.</p>' : '')
        + '<div class="cs-acts"><button type="button" class="cs-go" data-bills="new">Send them to ' + esc(own.name) + '</button><button type="button" class="cs-go" data-bills="keep">Keep ' + esc(p.name) + '</button></div></div>';
    });
    if (d.people.length) {
      h += '<div class="no-part"' + '>' + (d.bills.length ? '<p><b>Who left with the old owner?</b></p>' : '') + '<p class="cs-p">New work for anyone listed here goes to ' + esc(o.business) + ', where the new owner sees it.</p><fieldset class="no-pick"><legend class="sr-only">Who left with the old owner</legend>'
        + d.people.map(function (p) { return '<label><input type="checkbox" value="' + esc(p.id) + '"><span>' + esc(who(p)) + '</span></label>'; }).join('')
        + '</fieldset><div class="cs-acts"><button type="button" class="cs-go" data-left>Take them off</button><button type="button" class="cs-go" data-none>Nobody left</button></div></div>';
    }
    host.innerHTML = h + '<p class="no-err" role="alert" hidden></p></section>';
    var err = host.querySelector('.no-err'), btns = [].slice.call(host.querySelectorAll('button'));
    var say = function (t) { err.textContent = t; err.hidden = !t; };
    var press = function (b, body) {
      var was = b.textContent; say(''); btns.forEach(function (x) { x.disabled = true; }); b.textContent = 'Saving…';
      o.send(body).then(function (r) {
        if (r && r.ok) { o.changed(r.body.data.new_owner || null, r.body.data.message); return; }
        btns.forEach(function (x) { x.disabled = false; }); b.textContent = was;
        say((r && r.body && r.body.message) || 'That didn’t save just now. Please try again.'); b.focus();
      });
    };
    btns.forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.hasAttribute('data-bills')) return press(b, { payer: b.closest('[data-payer]').getAttribute('data-payer'), bills: b.getAttribute('data-bills') });
        var left = b.hasAttribute('data-none') ? [] : [].map.call(host.querySelectorAll('.no-pick input:checked'), function (x) { return x.value; });
        if (!left.length && !b.hasAttribute('data-none')) { say('Tick who left, or press Nobody left.'); host.querySelector('.no-pick input').focus(); return; }
        press(b, { left: left });
      });
    });
  }
  window.ddsNewOwner = { draw: draw };
})();
