/* ── Builder item 794: a person's data, on their record (crm.html) and in Settings (settings.html) ──
   When a customer asks a business what it keeps about them, or asks to be deleted
   (reports/data-requests-2026-12-19.md, option A). Loaded on the first press:
     ddsPersonData.download({ path, body, scope, button, who })   one zip, saved as a file (/people/data; with a body, a POST);
       with `who` ({ contact }), a business on the Prospects list it left out is offered to tick, and downloaded again with it
     ddsPersonData.erase({ get | find: { path, body }, post, body, scope, who, button, done })
       says first what goes and what stays, offers to tick testimonials or Google review copies
       under their name, and erases only once their email (or the word erase) is typed in
     ddsPersonData.again({ id, scope, button, done })    Erase again, after a restore (GET/POST /people/erasures/:id/again):
       each person found again, ticked when an address found them, left for the owner to tick when only a phone did
   Review of 794a (L7): an address travels in a request's body, never its address, so request logs don't keep it.
   The dialog is builder item 546's, moved here so both pages use one (its ids and words are the same). */
(function () {
  'use strict';
  if (window.ddsPersonData) return;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var toast = function (m, bad) { if (window.ddsToast) window.ddsToast(m, bad ? 'err' : 'ok'); };
  var said = function (b, fallback) { return b && typeof b.message === 'string' && b.message ? b.message : fallback; };
  var dayWords = function (d) { var t = new Date(String(d || '') + 'T12:00:00'); return isNaN(t) ? '' : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  function css() {
    if (document.getElementById('dds-erase-css')) return;
    var st = document.createElement('style'); st.id = 'dds-erase-css';
    st.textContent = '.erasedlg{border:1px solid var(--line);border-radius:14px;padding:0;margin:auto;max-width:min(520px,calc(100vw - 32px));width:100%;background:var(--card);color:var(--ink)}' +
      '.erasedlg::backdrop{background:rgba(20,16,30,.45)}.erasedlg form{padding:20px 22px;display:grid;gap:8px}.erasedlg h2{margin:0;font-size:18px}' +
      '.erasedlg h3{margin:8px 0 0;font-size:13px;text-transform:none;color:var(--soft)}.erasedlg ul{margin:0;padding-left:18px;font-size:14px}.erasedlg li{padding:2px 0;overflow-wrap:anywhere}' +
      '.erasedlg label{font-weight:600;font-size:13.5px;margin-top:8px}.erasedlg input[type=text],.erasedlg input[type=email]{font:inherit;min-height:44px;border:1px solid var(--line);border-radius:10px;padding:8px 12px;background:var(--card);color:var(--ink)}' +
      '.erasedlg .msg{min-height:1.2em;margin:0;font-size:13px;color:var(--bad)}.erasedlg .acts{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}.erasedlg .acts button{min-height:44px}' +
      '.erasedlg .danger{background:var(--card);border:1px solid var(--bad);color:var(--bad);font-weight:600}' +
      '.erasedlg fieldset{border:0;margin:0;padding:0;display:grid;gap:4px}.erasedlg legend{padding:0;font-size:13px;color:var(--soft);margin-top:8px}' +
      '.erasedlg .tick{display:flex;gap:10px;align-items:flex-start;font-weight:400;margin:0;min-height:44px;padding:4px 0;font-size:14px;overflow-wrap:anywhere}.erasedlg .tick input{width:20px;height:20px;margin:2px 0 0;flex:0 0 auto}' +
      '.erasedlg .said{max-height:180px;overflow:auto;overscroll-behavior:contain}' +
      '.erasedlg .hint{margin:0;font-size:13px;color:var(--soft)}';
    document.head.appendChild(st);
  }

  /** The zip arrives as a file: one read of bytes, saved under the name the server gives. */
  async function download(o) {
    var b = o.button, was = b ? b.textContent : '';
    if (b) { b.disabled = true; b.textContent = 'Preparing…'; }
    try {
      var r = await window.ddsApi.raw(o.path, o.body ? { method: 'POST', body: o.body, scope: o.scope || '' } : { scope: o.scope || '' });
      if (!r.ok) { var j = await r.json().catch(function () { return null; }); toast(said(j, 'The download didn’t start. Try again in a moment.'), true); return false; }
      var cd = r.headers.get('content-disposition') || '', m = /filename="([^"]+)"/.exec(cd);
      var url = URL.createObjectURL(await r.blob());
      var a = document.createElement('a'); a.href = url; a.download = m ? m[1] : 'what-we-keep.zip';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      var left = parseInt(r.headers.get('x-dds-maybe-notes') || '0', 10) || 0;   // sales item 199
      var shops = parseInt(r.headers.get('x-dds-maybe-prospects') || '0', 10) || 0;   // builder item 871
      var held = parseInt(r.headers.get('x-dds-left-notes') || '0', 10) || 0;   // the ones whoever downloads may not read
      toast('Downloaded. The zip is in your Downloads folder: read it before you send it on.' +
        (held ? ' ' + (held === 1 ? '1 note on time logged was left out: only the studio’s team can read it.' : held + ' notes on time logged were left out: only the studio’s team can read them.') : '') +
        (left ? ' ' + (left === 1 ? '1 note on time logged may be about them and isn’t in it. Erase this person lists it' : left + ' notes on time logged may be about them and aren’t in it. Erase this person lists them') + ' before anything goes.' : '') +
        (shops ? ' ' + (shops === 1 ? '1 business on your Prospects list may be theirs and isn’t in it. If it is, tick it' : shops + ' businesses on your Prospects list may be theirs and aren’t in it. Tick the ones that are') + ' and download again.' : ''));
      if (shops && o.who) await offer(o);
      return true;
    } catch (_) { toast('The download didn’t start. Try again in a moment.', true); return false; }
    finally { if (b && b.isConnected) { b.disabled = false; b.textContent = was; } }
  }

  /** Builder item 871: a business on the Prospects list that may be theirs, each with why, to tick. */
  function shopTicks(sh) {
    return sh.map(function (x) { return '<label class="tick"><input type="checkbox" value="p:' + esc(x.id) + '"><span>' + esc(x.name) + (x.phone ? ', ' + esc(x.phone) : '') + ': ' + esc(x.why) + '</span></label>'; }).join('');
  }
  /** On a person's record: the businesses the download left out, to tick and download again with. */
  async function offer(o) {
    var r = await window.ddsApi('/people/find', { method: 'POST', body: o.who, scope: o.scope || '' });
    var sh = r.ok && r.body && r.body.data && r.body.data.maybe && r.body.data.maybe.prospects || [];
    if (!sh.length) { if (!r.ok) toast('We couldn’t list those businesses just now. Download again to see them.', true); return; }
    css();
    var old = document.getElementById('shopsDlg'); if (old) old.remove();
    var dlg = document.createElement('dialog'); dlg.id = 'shopsDlg'; dlg.className = 'erasedlg'; dlg.setAttribute('aria-labelledby', 'shopsH');
    dlg.innerHTML = '<form method="dialog"><h2 id="shopsH">Is one of these theirs too?</h2><p class="hint">Your download is saved, without these. Tick the ones that are theirs and download it again.</p>' +
      '<fieldset><legend>On your Prospects list, and maybe theirs</legend>' + shopTicks(sh) + '</fieldset><p class="msg" role="status" aria-live="polite"></p>' +
      '<div class="acts"><button type="button">None of them</button><button type="submit">Download again</button></div></form>';
    document.body.appendChild(dlg);
    var close = function () { dlg.close(); dlg.remove(); if (o.button && o.button.isConnected) o.button.focus(); };
    dlg.querySelector('.acts button').onclick = close;
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    dlg.querySelector('form').onsubmit = function (e) {
      e.preventDefault();
      var also = Array.prototype.map.call(dlg.querySelectorAll('.tick input:checked'), function (x) { return x.value; });
      if (!also.length) { dlg.querySelector('.msg').textContent = 'Tick the ones that are theirs first.'; return; }
      close();
      download({ path: '/people/data', body: Object.assign({}, o.who, { also: also }), scope: o.scope, button: o.button });
    };
    dlg.showModal();
  }

  /** The dialog: what goes, what stays, the ticks, the typed confirmation. `send(typed, ticks)` erases. */
  function dialog(p, focusBack, send, after) {
    css();
    var byEmail = p.confirm_with === 'email';
    var maybe = p.maybe || {}, tm = Array.isArray(maybe.testimonials) ? maybe.testimonials : [], gr = Array.isArray(maybe.google) ? maybe.google : [], tn = Array.isArray(maybe.time) ? maybe.time : [], sh = Array.isArray(maybe.prospects) ? maybe.prospects : [];
    // the second read of sales item 199: the words of every note that goes by itself, so nobody wipes one unseen
    var words = Array.isArray(p.going_notes) ? p.going_notes : [], noteLine = function (n) { return esc([dayWords(n.day), n.customer].filter(Boolean).join(', ')) + ': “' + esc(n.note) + '”'; };
    var pick = Array.isArray(p.choose) ? p.choose : [];
    var old = document.getElementById('eraseDlg'); if (old) old.remove();
    var dlg = document.createElement('dialog'); dlg.id = 'eraseDlg'; dlg.className = 'erasedlg'; dlg.setAttribute('aria-labelledby', 'eraseH');
    var ticks = tm.length + gr.length ? '<fieldset><legend>Under their name, and maybe theirs. Tick the ones that are, and they go too</legend>' +
      tm.map(function (t) { return '<label class="tick"><input type="checkbox" value="t:' + esc(t.id) + '"><span>Testimonial by ' + esc(t.author) + ': “' + esc(t.quote) + '”' + (t.shown ? ', shown on your website' : '') + '</span></label>'; }).join('') +
      gr.map(function (g) { return '<label class="tick"><input type="checkbox" value="g:' + esc(g.id) + '"><span>Google review copy by ' + esc(g.reviewer) + ': “' + esc(g.comment) + '”. The review itself stays on Google</span></label>'; }).join('') + '</fieldset>' : '';
    // sales item 199: a note on time logged that only has their surname, say
    if (tn.length) ticks += '<fieldset><legend>Notes on time logged that may be about them. Tick the ones that are, and the words go. The time stays</legend>' +
      tn.map(function (n) { return '<label class="tick"><input type="checkbox" value="n:' + esc(n.id) + '"><span>' + noteLine(n) + '</span></label>'; }).join('') + '</fieldset>';
    // builder item 871: a business on the Prospects list that something points to
    if (sh.length) ticks += '<fieldset><legend>On your Prospects list, and maybe theirs. Tick the ones that are, and they go with their notes, pitch pack and call-backs</legend>' +
      shopTicks(sh) + '</fieldset>';
    var pk = Array.isArray(maybe.packs) ? maybe.packs : [];
    if (pk.length) ticks += '<fieldset><legend>Pitch packs for other businesses that name theirs. Tick one to delete that pack. Its link stops working</legend>' +
      pk.map(function (x) { return '<label class="tick"><input type="checkbox" value="k:' + esc(x.id) + '"><span>The pack for ' + esc(x.for) + ', which names ' + esc(x.names) + '</span></label>'; }).join('') + '</fieldset>';
    if (pick.length) ticks += '<fieldset><legend>' + esc(p.chooseLegend || 'Tick who goes') + '</legend>' + pick.map(function (c) { return '<label class="tick"><input type="checkbox" value="' + esc(c.value) + '"' + (c.checked ? ' checked' : '') + '><span>' + esc(c.label) + '</span></label>'; }).join('') + '</fieldset>';
    dlg.innerHTML = '<form method="dialog" id="eraseForm" novalidate><h2 id="eraseH">' + esc(p.title || ('Erase ' + p.name + ' for good?')) + '</h2>' +
      '<p class="muted">This can’t be undone. It doesn’t go to Recently deleted.</p>' +
      ((p.goes || []).length ? '<h3>Goes for good</h3><ul>' + p.goes.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul>' : '') +
      (words.length ? '<h3>The words that go</h3><ul class="said" tabindex="0" aria-label="Notes on time logged that go">' + words.map(function (n) { return '<li>' + noteLine(n) + '</li>'; }).join('') + '</ul>' : '') +
      ((p.kept || []).length ? '<h3>Stays</h3><ul>' + p.kept.map(function (k) { return '<li>' + esc(k) + '</li>'; }).join('') + '</ul>' : '') + ticks +
      '<label for="eraseIn">' + (byEmail ? 'Type their email address to confirm' : 'Type the word erase to confirm') + '</label>' +
      '<input id="eraseIn" autocomplete="off" spellcheck="false" ' + (byEmail ? 'type="email" inputmode="email"' : 'type="text"') + ' aria-describedby="eraseMsg">' +
      '<p id="eraseMsg" class="msg" role="status" aria-live="polite"></p>' +
      '<div class="acts"><button type="button" id="eraseNo">Cancel</button><button type="submit" class="danger" id="eraseGo">Erase for good</button></div></form>';
    document.body.appendChild(dlg);
    var close = function () { dlg.close(); dlg.remove(); if (focusBack && focusBack.isConnected) focusBack.focus(); };
    document.getElementById('eraseNo').onclick = close;
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    document.getElementById('eraseForm').onsubmit = async function (e) {
      e.preventDefault();
      var go = document.getElementById('eraseGo'), msg = document.getElementById('eraseMsg'), box = document.getElementById('eraseIn'), typed = box.value.trim();
      if (!typed) { msg.textContent = byEmail ? 'Type their email address first.' : 'Type the word erase first.'; box.focus(); return; }
      var ticked = Array.prototype.map.call(dlg.querySelectorAll('.tick input:checked'), function (x) { return x.value; });
      if (pick.length && !ticked.some(function (v) { return pick.some(function (c) { return c.value === v; }); })) { msg.textContent = 'Tick who to erase first.'; return; }
      go.disabled = true; msg.textContent = 'Erasing…';
      var r = await send(typed, ticked);
      if (!r.ok) { go.disabled = false; msg.textContent = said(r.body, 'That didn’t go through. Nothing more was erased.'); box.focus(); return; }
      dlg.close(); dlg.remove();
      after(r);
    };
    dlg.showModal(); document.getElementById('eraseIn').focus();
  }

  /** Erase a person: GET `get` says what goes; the dialog; POST `post` with `body`, the typed words and any ticks. */
  async function erase(o) {
    var b = o.button; if (b) b.disabled = true;
    var pre = o.find ? await window.ddsApi(o.find.path, { method: 'POST', body: o.find.body, scope: o.scope || '' }) : await window.ddsApi(o.get, { scope: o.scope || '' });
    if (b && b.isConnected) b.disabled = false;
    if (!pre.ok || !pre.body || !pre.body.data) { toast(said(pre.body, 'We couldn’t gather what belongs to ' + (o.who || 'them') + ' just now. Nothing was erased.'), true); return; }
    var p = pre.body.data;
    if (p.nothing) { toast('Nothing is kept about that address here.'); return; }
    dialog(p, b, function (typed, ticked) {
      var body = Object.assign({}, o.body || {}, { confirm: typed });
      if (ticked.length) body.also = ticked;
      return window.ddsApi(o.post, { method: 'POST', body: body, scope: o.scope || '' });
    }, function (r) {
      var d = (r.body && r.body.data) || {};
      toast(p.name + ' is erased.' + (d.publish ? ' Their review stays on your live website until you publish it again.' : ''));
      if (o.done) o.done(d);
    });
  }

  /** Erase again: after a restore brought an erased person's rows back. Counts only, never who. */
  async function again(o) {
    var b = o.button; if (b) b.disabled = true;
    var path = '/people/erasures/' + encodeURIComponent(o.id) + '/again';
    var pre = await window.ddsApi(path, { scope: o.scope || '' });
    if (b && b.isConnected) b.disabled = false;
    if (!pre.ok || !pre.body || !pre.body.data) { toast(said(pre.body, 'We couldn’t look through this business just now. Nothing was erased.'), true); return; }
    var d = pre.body.data, people = Array.isArray(d.people) ? d.people : [];
    if (!d.found || !people.length) { toast('Nothing of theirs is here now. There is nothing to erase again.'); return; }
    // review of 794a (H2): each person found, and what they would lose, before the press; found by a phone alone, left unticked
    dialog({ title: 'Erase again what came back?', name: 'They', goes: [], kept: ['Only what is dated before this erase: anything they gave since stays', 'Copies in the daily backups go by themselves within 35 days'], confirm_with: 'word',
      chooseLegend: d.what + '. Tick who goes',
      choose: people.map(function (x) { return { value: x.id, checked: x.how === 'email', label: x.who + ': ' + x.what + (x.how === 'phone' ? ' Found by their phone number alone: tick only if it is them.' : x.how === 'address' ? ' It has one of their addresses. Tick only if it is them.' : '') }; }) }, b, function (typed, ticked) {
      return window.ddsApi(path, { method: 'POST', body: { confirm: typed, people: ticked }, scope: o.scope || '' });
    }, function (r) { toast('Erased again.'); if (o.done) o.done((r.body && r.body.data) || {}); });
  }

  window.ddsPersonData = { download: download, erase: erase, again: again };
})();
