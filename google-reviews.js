// ── Your Google reviews, on the Reviews page (builder items 545 and 378) ─────────────
// presence-reviews.js loads this once a site's Google listing is connected and the Reviews page draws
// its Google card. It lists the listing's reviews, read from Google as the page opens
// (GET /reviews/google), with a tick that shows a review on the site's reviews wall, marked
// From Google (POST /reviews/google/:id/show), and a Reply box under each. A reply goes to Google
// only when Send is pressed (POST /reviews/google/:id/reply), and the box says first that it will
// be public on Google. A studio replying for a business ticks that the business asked: Google's
// rule for a tool that replies for someone else. Nothing here sends anything by itself.
(function () {
  'use strict';
  var BTN = 'padding:7px 14px;border:1px solid var(--line,#ddd);border-radius:999px;background:var(--sheet,#fff);font:inherit;font-size:13px;cursor:pointer';
  var MAX_BYTES = 4096;
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; return n; }
  function day(iso) { var t = new Date(String(iso || '')); return isNaN(t) ? '' : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); }
  function stars(n) { var f = Math.max(0, Math.min(5, Math.round(+n || 0))); var s = el('span', 'grv-stars', '★★★★★'.slice(0, f) + '☆☆☆☆☆'.slice(0, 5 - f)); s.setAttribute('aria-label', f ? f + ' out of 5' : 'No stars given'); s.style.cssText = 'color:var(--plum,#5b3fa0);letter-spacing:2px;font-size:15px'; return s; }
  function bytes(s) { try { return new TextEncoder().encode(s).length; } catch (_) { return s.length; } }

  function mount(host, deps) {
    var api = deps.api, toast = deps.toast, nice = deps.nice;
    // builder item 915: a tick shows nothing while no page has the wall, or before it is published
    function ticked() {
      var w = deps.wall;
      return w && !w.on.length ? 'Ticked. It shows once a page has a Reviews wall' : w && !w.published ? 'Ticked. It shows once your site is published' : w && !w.live_on.length ? 'Ticked. It shows after your next publish' : 'Shown on your reviews wall, marked From Google';
    }
    host.innerHTML = '';
    var note = el('p', 'hint grv-note', 'Tick a review to show it on your website’s reviews wall, marked From Google. The first one needs a publish; after that, ticks show on your live site within minutes. A reply you send here is public on Google, under the review.');
    note.style.cssText = 'margin:12px 0 8px;font-size:12.5px';
    host.appendChild(note);
    var listBox = el('div', 'grv-list');
    host.appendChild(listBox);
    var more = el('button', null, 'Show more Google reviews');
    more.type = 'button'; more.style.cssText = BTN + ';margin-top:6px'; more.hidden = true;
    host.appendChild(more);
    var state = { studio: false, next: null, shownCount: 0, showMax: 24, canShow: true };

    function line(text, cls) { var p = el('p', cls || 'hint', text); p.style.cssText = 'margin:8px 0;font-size:13px'; return p; }

    function row(r) {
      var box = el('div', 'grv-row');
      box.dataset.review = r.id;
      box.style.cssText = 'padding:12px 14px;border:1px solid var(--line,#eee);border-radius:10px;margin-bottom:8px';
      var head = el('div'); head.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap';
      head.appendChild(stars(r.rating));
      var who = el('span', 'grv-who', r.author || 'A Google user'); who.style.fontWeight = '600'; head.appendChild(who);
      if (r.written_at) { var d = el('span', 'hint', day(r.written_at)); d.style.cssText = 'font-size:12px;color:var(--soft,#888)'; head.appendChild(d); }
      box.appendChild(head);
      if (r.text) { var q = el('p', 'grv-text', r.text); q.style.cssText = 'margin:8px 0 0;color:var(--ink,#3d3646);font-size:14px;line-height:1.5;white-space:pre-line'; box.appendChild(q); }
      var replyShown = el('div', 'grv-reply'); box.appendChild(replyShown);
      function drawReply(rep) {
        replyShown.innerHTML = '';
        if (!rep || !rep.text) return;
        var p = el('p', null, 'Your reply on Google: ' + rep.text);
        p.style.cssText = 'margin:6px 0 0;padding:6px 10px;border-left:3px solid var(--plum,#5b3fa0);color:var(--soft,#6b6478);font-size:13px;background:var(--bg,#faf9fc);white-space:pre-line';
        replyShown.appendChild(p);
        if (rep.state_words) { var s = el('p', 'hint grv-state', rep.state_words); s.style.cssText = 'margin:4px 0 0;font-size:12px'; replyShown.appendChild(s); }
      }
      drawReply(r.reply);

      var acts = el('div'); acts.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-top:10px';
      if (state.canShow) {
        var lab = el('label'); lab.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer';
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!r.shown; cb.className = 'grv-show';
        lab.appendChild(cb); lab.appendChild(el('span', null, 'Show on my website'));
        cb.addEventListener('change', function () {
          var want = cb.checked; cb.disabled = true;
          api('POST', '/reviews/google/' + encodeURIComponent(r.id) + '/show', { show: want }).then(function () {
            r.shown = want; state.shownCount += want ? 1 : -1;
            toast(want ? ticked() : 'Taken off your reviews wall');
          }, function (err) { cb.checked = !want; toast(nice(err), true); }).then(function () { cb.disabled = false; });
        });
        acts.appendChild(lab);
      }
      var rep = el('button', 'grv-reply-btn', r.reply && r.reply.text ? 'Change reply' : 'Reply');
      rep.type = 'button'; rep.style.cssText = BTN;
      rep.setAttribute('aria-expanded', 'false');
      rep.addEventListener('click', function () {
        var open = box.querySelector('.grv-box');
        if (open) { open.remove(); rep.setAttribute('aria-expanded', 'false'); rep.focus(); return; }
        rep.setAttribute('aria-expanded', 'true');
        box.appendChild(replyBox(r, rep, drawReply));
      });
      acts.appendChild(rep);
      box.appendChild(acts);
      return box;
    }

    function replyBox(r, opener, drawReply) {
      var wrap = el('div', 'grv-box'); wrap.style.cssText = 'margin-top:10px;display:flex;flex-direction:column;gap:8px';
      var id = 'grv-ta-' + r.id.replace(/[^A-Za-z0-9_-]/g, '');
      var lab = el('label', null, r.reply && r.reply.text ? 'Your new reply' : 'Your reply'); lab.htmlFor = id; lab.style.cssText = 'font-size:13px;font-weight:600';
      var ta = el('textarea'); ta.id = id; ta.value = (r.reply && r.reply.text) || ''; ta.rows = 4;
      ta.style.cssText = 'width:100%;padding:9px 11px;border:1px solid var(--line,#ddd);border-radius:9px;font:inherit;box-sizing:border-box;min-height:84px';
      var warn = el('p', 'grv-public', 'This reply will be public on Google, under this review, with your business’s name. Google checks replies before they show.' + (r.reply && r.reply.text ? ' Sending replaces the reply there now.' : ''));
      warn.style.cssText = 'margin:0;font-size:12.5px;color:var(--ink,#3d3646)';
      var count = el('p', 'hint'); count.style.cssText = 'margin:0;font-size:12px';
      var ask = null, askCb = null;
      if (state.studio) {
        ask = el('label'); ask.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:13px';
        askCb = el('input'); askCb.type = 'checkbox'; askCb.className = 'grv-asked';
        ask.appendChild(askCb); ask.appendChild(el('span', null, 'The business asked us to send this reply'));
      }
      var row2 = el('div'); row2.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
      var send = el('button', 'grv-send', 'Send to Google'); send.type = 'button'; send.style.cssText = BTN + ';border-color:var(--plum,#5b3fa0);color:var(--plum,#5b3fa0);font-weight:600';
      var cancel = el('button', null, 'Cancel'); cancel.type = 'button'; cancel.style.cssText = BTN;
      function check() {
        var n = bytes(ta.value.trim());
        count.textContent = n > MAX_BYTES ? 'That’s longer than Google takes. Shorten it a little.' : 'Up to about 4,000 letters.';
        send.disabled = !ta.value.trim() || n > MAX_BYTES || (askCb ? !askCb.checked : false);
      }
      ta.addEventListener('input', check); if (askCb) askCb.addEventListener('change', check);
      cancel.addEventListener('click', function () { wrap.remove(); opener.setAttribute('aria-expanded', 'false'); opener.focus(); });
      send.addEventListener('click', function () {
        send.disabled = true; cancel.disabled = true; send.textContent = 'Sending…';
        var body = { comment: ta.value };
        if (askCb) body.on_behalf = askCb.checked === true;
        api('POST', '/reviews/google/' + encodeURIComponent(r.id) + '/reply', body).then(function (res) {
          var got = (res && res.data && res.data.reply) || { text: ta.value.trim(), state_words: '' };
          r.reply = got; drawReply(got);
          opener.textContent = 'Change reply'; opener.setAttribute('aria-expanded', 'false');
          wrap.remove(); opener.focus();
          toast('Sent to Google. Google checks replies before they show.');
        }, function (err) {
          toast(nice(err), true); send.textContent = 'Send to Google'; cancel.disabled = false; check();
        });
      });
      row2.appendChild(send); row2.appendChild(cancel);
      wrap.appendChild(lab); wrap.appendChild(ta); wrap.appendChild(warn);
      if (ask) wrap.appendChild(ask);
      wrap.appendChild(count); wrap.appendChild(row2);
      check();
      setTimeout(function () { ta.focus(); }, 0);
      return wrap;
    }

    function load(page) {
      more.disabled = true;
      if (!page) { listBox.innerHTML = ''; listBox.appendChild(line('Reading your Google reviews…')); }
      return api('GET', '/reviews/google' + (page ? '?page=' + encodeURIComponent(page) : '')).then(function (res) {
        var d = (res && res.data) || {};
        if (!page) listBox.innerHTML = '';
        state.studio = d.studio === true; state.canShow = d.can_show !== false; state.next = d.next || null;
        if (typeof d.show_max === 'number') state.showMax = d.show_max;
        if (d.state && d.state !== 'ok') { listBox.appendChild(line(d.message || 'Your Google reviews couldn’t be read just now.')); more.hidden = true; return; }
        var list = Array.isArray(d.reviews) ? d.reviews : [];
        if (!list.length && !page && d.state === 'ok') listBox.appendChild(line('No Google reviews yet.'));
        list.forEach(function (r) { if (r && r.id) listBox.appendChild(row(r)); });
        more.hidden = !state.next; more.disabled = false;
      }, function (err) {
        if (!page) listBox.innerHTML = '';
        listBox.appendChild(line(nice(err)));
        more.disabled = false;
      });
    }
    more.addEventListener('click', function () { if (state.next) load(state.next); });
    return load('');
  }

  window.ddsGoogleReviews = { mount: mount };
})();
