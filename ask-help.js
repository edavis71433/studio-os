/* ask-help.js — builder item 797: Ask for help (Figma PC6veAy1hwHicCZCP5SS47, frame 1:172).
 *
 * One panel, from every screen: type what you need in your own words, and get the answer from
 * Studio OS's own written help (POST /help/ask): a plain answer, its steps, "Show me" (show-me.js
 * rings each press on the real page) and "Take me there". When it isn't sure, it says so and
 * offers the closest answers. "Not what you needed? Send my question" writes to Studio OS support
 * with the page it came from, in the person's own email, so a person answers.
 *
 *   window.ddsHelp.open(question?, opener?)   opens the panel; with a question, asks it at once;
 *                                             Escape and × give focus back to `opener`
 *
 * The menu's Ask for help button (frame-r10, shell.js) loads this file on its first press and calls
 * window.ddsHelp.open(); "dds:help-ready" says it is here. window.ddsAsk is a different thing,
 * shell-kit.js's prompt box, and is left alone. The Help page (help.html) loads this file too and
 * draws its own box's answers with window.ddsHelp.answer(). AI is used only on a press of Ask,
 * never while someone types, and only to pick one of the written answers (routes/help.ts). */
(function () {
  'use strict';
  if (window.__ddsAskHelp) return;
  window.__ddsAskHelp = true;
  var SHOW_ME = '/show-me.js?v=caf37e1e';
  var SUPPORT = 'support@davisdigitalstudio.com';
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  /** One of our own pages: a path on this site, never another site or a script (PR 717 review). */
  var SAME_SITE = /^\/(?![\/\\])[A-Za-z0-9._\/-]*(\?[^#]*)?(#.*)?$/;
  var CHIPS = ['Change opening hours', 'Send an invoice', 'Invite a teammate', 'Change a photo'];
  var panel = null, opener = null, busy = false, seq = 0, sitesP = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function scopeId() { try { var v = new URLSearchParams(location.search).get('client') || ''; return UUID.test(v) ? v : ''; } catch (_) { return ''; } }
  function context() { try { return window.ddsContext ? window.ddsContext().catch(function () { return null; }) : Promise.resolve(null); } catch (_) { return Promise.resolve(null); } }
  /** Who asks: a studio, a studio inside one client, or a business running its own website. */
  function whereOf(c) { if (c && c.is_agency) return scopeId() ? 'client' : 'studio'; return c ? 'site' : 'studio'; }
  function api(body) {
    if (typeof window.ddsApi !== 'function') return Promise.resolve({ ok: false, status: 0 });
    return window.ddsApi('/help/ask', { method: 'POST', body: body, scope: '' }).catch(function () { return { ok: false, status: 0 }; });
  }
  /** The studio's own clients (the Sites list), read once, so a question that names one ("change
   *  the hours for Harbor Bakery") can open theirs. Never more than the person can see already. */
  function studioSites() {
    if (!sitesP) sitesP = (typeof window.ddsApi === 'function' ? window.ddsApi('/agency/sites', { scope: '' }) : Promise.resolve(null))
      .then(function (r) { return r && r.ok && r.body && Array.isArray(r.body.data) ? r.body.data : []; })
      .catch(function () { return []; });
    return sitesP;
  }
  var PLAIN = ['home', 'site', 'website', 'page', 'pages', 'photo', 'photos', 'invoice', 'hours', 'studio', 'customer', 'client', 'portal', 'blog', 'google', 'team', 'shop', 'store', 'menu', 'help', 'test', 'demo', 'logo', 'domain', 'email'];
  function namedClient(q, rows) {
    var text = ' ' + String(q || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
    var best = null;
    (rows || []).forEach(function (r) {
      var id = String((r && (r.site_id || r.id)) || ''), name = String((r && r.name) || '').trim();
      var key = name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      if (!UUID.test(id) || key.length < 4 || PLAIN.indexOf(key) >= 0) return;   // "Home" or "Studio" is a word, not a client
      if (text.indexOf(' ' + key + ' ') >= 0 && (!best || key.length > best.key.length)) best = { id: id, name: name, key: key };
    });
    return best;
  }
  /** The answer, fitted to a client the question names: their card on Sites, and their website. */
  function fitToClient(d, c) {
    if (!c || !d || !Array.isArray(d.steps) || !d.steps.length || !d.steps[0].named) return d;
    var steps = d.steps.slice();
    var first = Object.assign({}, steps[0], { text: steps[0].named.replace('{name}', c.name) });
    first.marks = (first.marks || []).map(function (m) {
      return m.press && m.page === '/sites.html' ? Object.assign({}, m, { target: '#grid article.scard[data-site="' + c.id + '"] .sacts a.sbtn.main', title: 'Press Website on ' + c.name + '’s card' }) : m;
    });
    steps[0] = first;
    var go = d.go_client && d.go_client.href ? { href: withClient(d.go_client.href, c.id).href, label: d.go_client.label + ' for ' + c.name } : d.go;
    return Object.assign({}, d, { steps: steps, go: go });
  }
  function withClient(href, id) {
    var parts = String(href).split('#'), path = parts[0], hash = parts.length > 1 ? '#' + parts.slice(1).join('#') : '';
    return { href: path + (path.indexOf('?') >= 0 ? '&' : '?') + 'client=' + encodeURIComponent(id) + hash };
  }
  function goHref(go) {
    if (!go || !go.href || !SAME_SITE.test(String(go.href))) return '';
    var id = scopeId();
    return go.scoped && id && go.href.indexOf('client=') < 0 ? withClient(go.href, id).href : go.href;
  }

  // ── Send my question: to a person at Studio OS, with the page it came from ──
  function mailHref(q, d) {
    var page = (document.title || '').replace(/\s+/g, ' ').trim();
    var body = 'My question: ' + q + '\n\nI was on: ' + (page ? page + ', ' : '') + location.pathname + (location.hash || '') +
      '\nHelp answered: ' + (d && d.matched ? (d.question || d.id) : 'not sure') + '\n\n';
    return 'mailto:' + SUPPORT + '?subject=' + encodeURIComponent('Studio OS question: ' + Array.from(q).slice(0, 80).join('')) +   // whole letters: half an emoji can't be in a link (builder item 1102)
      '&body=' + encodeURIComponent(body);
  }

  // ── the answer, as the panel and the Help page draw it ──
  /** HTML for one answer: the question, the answer, its steps, Show me and Take me there, or the
   *  honest "not sure" with the closest answers. `inline`: inside the Help page's box. */
  function answerHtml(q, d, inline) {
    var h = inline ? '' : '<p class="dds-ask-q">' + esc(q) + '</p>';
    if (!d) return h + '<p class="dds-ask-a">Help couldn’t answer just now. I’d rather say so than guess: try again in a moment, or send your question to a person.</p>';
    var given = d.matched && d.sure !== false;
    if (!given) {
      h += '<p class="dds-ask-a">' + esc(d.answer || 'I’m not sure what you mean.') + '</p>';
      if (d.ai && d.ai.words) h += '<p class="dds-ask-note">' + esc(d.ai.words) + '</p>';
      if (Array.isArray(d.near) && d.near.length) h += '<div class="dds-ask-near" role="group" aria-label="Did you mean">' + d.near.map(function (n) { return '<button type="button" data-near="' + esc(n.id) + '">' + esc(n.q) + '</button>'; }).join('') + '</div>';
      return h;
    }
    if (d.lead) h += '<p class="dds-ask-a">' + esc(d.lead) + '</p>';
    var steps = Array.isArray(d.steps) ? d.steps : [];
    if (steps.length) h += '<ol class="dds-ask-steps">' + steps.map(function (s) { return '<li>' + esc(s.text) + '</li>'; }).join('') + '</ol>';
    else if (!d.lead) h += '<p class="dds-ask-a">' + esc(d.answer) + '</p>';
    var canShow = steps.some(function (s) { return Array.isArray(s.marks) && s.marks.length; });
    var go = goHref(d.go);
    if (canShow || go) h += '<div class="dds-ask-acts">' + (canShow ? '<button type="button" class="dds-ask-fill" data-act="show">Show me</button>' : '') + (go ? '<a class="dds-ask-line" data-act="go" href="' + esc(go) + '">Take me there</a>' : '') + '</div>';
    var links = Array.isArray(d.links) ? d.links : [];
    var more = links.filter(function (l) { return l && /^\/help\.html#how-/.test(String(l.href || '')); });
    if (more.length) h += '<p class="dds-ask-more"><a href="' + esc(inline ? String(more[0].href).replace(/^\/help\.html/, '') : more[0].href) + '">' + esc(more[0].label) + '</a></p>';
    // an answer with nowhere to take them (or from a server before item 797): its own links, as before
    if (!go) {
      var own = links.filter(function (l) { var x = String((l && l.href) || ''); return l && l.label && SAME_SITE.test(x) && !/^\/help(\.html)?([?#]|$)/.test(x); });
      if (own.length) h += '<p class="dds-ask-more">' + own.map(function (l) { return '<a href="' + esc(goHref({ href: l.href, scoped: /^\/presence\.html/.test(l.href) })) + '">' + esc(l.label) + '</a>'; }).join(' · ') + '</p>';
    }
    if (d.via === 'ai') h += '<p class="dds-ask-note">AI read your words and picked this answer from Studio OS help.</p>';
    // an answer that fits by one passing word says so (a server from before item 797 sends these)
    if (d.low_confidence) h += '<p class="dds-ask-note lowc">This is the closest answer we have. If it isn’t it, ask another way or send your question to a person.</p>';
    return h;
  }
  /** Wire one drawn answer: Show me, Take me there, and the "Did you mean" choices. */
  function wireAnswer(root, q, d, onNear) {
    var show = root.querySelector('[data-act="show"]');
    if (show) show.addEventListener('click', function () { showMe(d); });
    Array.prototype.forEach.call(root.querySelectorAll('[data-near]'), function (b) {
      b.addEventListener('click', function () { onNear(b.getAttribute('data-near'), b.textContent); });
    });
  }
  function showMe(d) {
    var steps = (d && d.steps) || [];
    loadShowMe().then(function (sm) {
      close(false);
      if (!sm || !sm.start(steps, { title: d.question })) { var g = goHref(d.go); if (g) location.assign(g); }
    });
  }
  var smP = null;
  function loadShowMe() {
    if (window.ddsShowMe) return Promise.resolve(window.ddsShowMe);
    if (!smP) smP = new Promise(function (resolve) {
      var s = document.createElement('script'); s.src = SHOW_ME; s.async = true;
      s.onload = function () { resolve(window.ddsShowMe || null); };
      s.onerror = function () { smP = null; s.remove(); resolve(null); };
      document.head.appendChild(s);
    });
    return smP;
  }

  /** Ask: the question, who asks, and the page. `press`: they pressed Ask (AI may help). */
  function ask(q, opts) {
    q = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    opts = opts || {};
    return context().then(function (c) {
      var where = whereOf(c);
      var body = { question: q, where: where, page: location.pathname };
      if (opts.press) body.ask = 'press';
      if (opts.id) body.id = opts.id;
      return Promise.all([api(body), where === 'studio' && c && c.is_agency ? studioSites() : Promise.resolve([])]).then(function (rr) {
        var r = rr[0], d = (r && r.ok && r.body && r.body.data) || null;
        if (d && d.matched && where === 'studio') d = fitToClient(d, namedClient(q, rr[1]));
        return { d: d, offline: !!(r && r.offline) };
      });
    });
  }

  // ── the panel ──
  function css() {
    if (document.getElementById('dds-ask-css')) return;
    var st = document.createElement('style'); st.id = 'dds-ask-css';
    st.textContent =
      '#dds-askhelp{position:fixed;top:12px;right:12px;bottom:12px;width:430px;max-width:calc(100vw - 24px);z-index:2147483003;display:flex;flex-direction:column;background:var(--dds-card,#fff);color:var(--dds-ink,#171522);border:1px solid var(--dds-line,#e7e6ef);border-radius:18px;box-shadow:var(--dds-shadow-pop,0 20px 48px -12px rgba(23,21,34,.24));font-family:var(--dds-sans,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif);font-size:15px;line-height:1.5;box-sizing:border-box}' +
      '#dds-askhelp[hidden]{display:none}' +
      '#dds-askhelp .hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:20px 20px 8px 24px}' +
      '#dds-askhelp h2{font-family:var(--dds-serif,Fraunces,Georgia,serif);font-size:26px;font-weight:600;line-height:1.2;margin:0;color:var(--dds-ink,#171522)}' +
      '#dds-askhelp .x{min-width:44px;min-height:44px;border:0;background:transparent;color:var(--dds-soft,#55526a);font-size:24px;line-height:1;border-radius:999px;cursor:pointer}' +
      '#dds-askhelp .x:hover{background:var(--dds-bg,#f3f3f8);color:var(--dds-ink,#171522)}' +
      '#dds-askhelp .bd{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:4px 24px 16px}' +
      '#dds-askhelp .intro{margin:4px 0 12px;color:var(--dds-soft,#55526a)}' +
      '.dds-ask-q{margin:8px 0 14px;padding:12px 16px;border-radius:14px;background:var(--dds-p-soft,#f0ebfd);color:var(--dds-p-deep,#3d2185);font-size:15px}' +
      '.dds-ask-a{margin:0 0 10px;color:var(--dds-ink,#171522)}' +
      '.dds-ask-steps{margin:0 0 14px;padding-left:22px}.dds-ask-steps li{margin:0 0 8px;padding-left:2px}' +
      '.dds-ask-acts{display:flex;flex-wrap:wrap;gap:10px;margin:4px 0 12px}' +
      '.dds-ask-fill,.dds-ask-line,.dds-ask-send,#dds-askhelp .chips button,.dds-ask-near button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:999px;font:inherit;font-size:14.5px;font-weight:600;cursor:pointer;text-decoration:none;box-sizing:border-box}' +
      '.dds-ask-fill{background:var(--dds-p,#6d3fd4);color:var(--dds-on-p,#fff);border:1px solid var(--dds-p,#6d3fd4)}.dds-ask-fill:hover{filter:brightness(.95)}' +
      '.dds-ask-line,.dds-ask-send{background:var(--dds-card,#fff);color:var(--dds-ink,#171522);border:1px solid var(--dds-line-strong,#d6d4e2)}.dds-ask-line:hover,.dds-ask-send:hover{border-color:var(--dds-p,#6d3fd4)}' +
      '#dds-askhelp .chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px}#dds-askhelp .chips button,.dds-ask-near button{background:var(--dds-card,#fff);color:var(--dds-ink,#171522);border:1px solid var(--dds-line,#e7e6ef);font-weight:500;font-size:14px;text-align:left;padding:8px 16px}' +
      '.dds-ask-near{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin:0 0 12px}' +
      '.dds-ask-note{margin:0 0 10px;font-size:13px;color:var(--dds-soft,#55526a)}' +
      '.dds-ask-more{margin:0 0 10px;font-size:14px}.dds-ask-more a{color:var(--dds-p,#6d3fd4);font-weight:600}' +
      '#dds-askhelp .send{margin:0 24px 12px;padding:14px 18px;border-radius:14px;background:var(--dds-bg,#f3f3f8)}' +
      '#dds-askhelp .send[hidden]{display:none}' +
      '#dds-askhelp .send h3{margin:0 0 4px;font-size:15px;font-weight:600}#dds-askhelp .send p{margin:0 0 10px;font-size:13.5px;color:var(--dds-soft,#55526a)}' +
      '#dds-askhelp form{display:flex;align-items:center;gap:6px;margin:0 20px 8px;padding:5px 5px 5px 16px;border:1px solid var(--dds-line-strong,#d6d4e2);border-radius:999px;background:var(--dds-card,#fff)}' +
      '#dds-askhelp form:focus-within{border-color:var(--dds-p,#6d3fd4);box-shadow:0 0 0 3px var(--dds-p-soft,#f0ebfd)}' +
      '#dds-askhelp input{flex:1;min-width:0;border:0;background:transparent;color:var(--dds-ink,#171522);font:inherit;font-size:16px;padding:10px 0;outline:none}' +
      '#dds-askhelp input::placeholder{color:var(--dds-faint,#69667d)}' +
      '#dds-askhelp .foot{margin:0 24px 14px;font-size:12px;color:var(--dds-faint,#69667d)}' +
      '#dds-askhelp :focus-visible{outline:2px solid var(--dds-p,#6d3fd4);outline-offset:2px}' +
      '#dds-askhelp .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
      '@media (max-width:640px){#dds-askhelp{top:0;right:0;bottom:0;left:0;width:auto;max-width:none;border-radius:0;border:0;padding-bottom:env(safe-area-inset-bottom,0px)}#dds-askhelp .hd{padding:14px 12px 6px 20px}#dds-askhelp .bd{padding:4px 20px 12px}#dds-askhelp .send{margin:0 16px 10px}#dds-askhelp form{margin:0 12px 8px}#dds-askhelp .foot{margin:0 20px 10px}}';
    document.head.appendChild(st);
  }
  function build() {
    css();
    panel = document.createElement('div');
    panel.id = 'dds-askhelp'; panel.hidden = true;   // the menu's own Ask for help link is #dds-ask (PR 715)
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'false'); panel.setAttribute('aria-labelledby', 'dds-ask-h');
    panel.innerHTML =
      '<div class="hd"><h2 id="dds-ask-h" tabindex="-1">Ask for help</h2><button type="button" class="x" aria-label="Close Ask for help">×</button></div>' +
      '<div class="bd"><div id="dds-ask-out" aria-live="polite"></div></div>' +
      '<div class="send" id="dds-ask-send" hidden><h3>Not what you needed?</h3><p>Send it to a person at Studio OS. The page you’re on goes with it, and the reply comes to your email.</p><a class="dds-ask-send" id="dds-ask-mail" href="mailto:' + SUPPORT + '">Send my question</a></div>' +
      '<form id="dds-ask-form" novalidate><label class="sr" for="dds-ask-q">Your question</label><input id="dds-ask-q" type="text" maxlength="500" autocomplete="off" placeholder="Ask in your own words"><button type="submit" class="dds-ask-fill" id="dds-ask-go">Ask</button></form>' +
      '<p class="foot">Answers come from Studio OS help. If it can’t match your words, an AI helper reads your question to pick an answer, up to 30 a day, so don’t type a customer’s details.</p>';
    document.body.appendChild(panel);
    panel.querySelector('.x').addEventListener('click', function () { close(true); });
    // Escape inside it closes it and goes no further (an open file or dialog under it stays open);
    // with focus left on the page itself (a press there), Escape closes it too
    panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !isOpen() || e.defaultPrevented) return;
      var a = document.activeElement;
      if (a && a !== document.body) return;
      e.preventDefault(); close(true);
    });
    panel.querySelector('#dds-ask-form').addEventListener('submit', function (e) { e.preventDefault(); var i = panel.querySelector('#dds-ask-q'); run(i.value, { press: true }); });
    start();
  }
  function start() {
    var out = panel.querySelector('#dds-ask-out');
    out.innerHTML = '<p class="intro">Type what you need in your own words. I’ll show you where it’s done, step by step.</p><div class="chips" role="group" aria-label="Popular questions">' +
      CHIPS.map(function (c) { return '<button type="button">' + esc(c) + '</button>'; }).join('') + '</div>';
    Array.prototype.forEach.call(out.querySelectorAll('.chips button'), function (b) { b.addEventListener('click', function () { run(b.textContent, { press: true }); }); });
    panel.querySelector('#dds-ask-send').hidden = true;
  }
  function run(q, opts) {
    q = String(q || '').replace(/\s+/g, ' ').trim();
    if (!q && !(opts && opts.id)) { panel.querySelector('#dds-ask-q').focus(); return; }
    if (busy) return;
    busy = true;
    var my = ++seq, out = panel.querySelector('#dds-ask-out'), go = panel.querySelector('#dds-ask-go'), input = panel.querySelector('#dds-ask-q');
    go.disabled = true; go.textContent = 'Asking…';
    out.innerHTML = '<p class="dds-ask-q">' + esc(q) + '</p><p class="dds-ask-note">Looking…</p>';
    ask(q, opts).then(function (res) {
      if (my !== seq) return;
      var d = res.d;
      out.innerHTML = res.offline && !d ? '<p class="dds-ask-q">' + esc(q) + '</p><p class="dds-ask-a">Your connection dropped before the question went through. Nothing changed. Try again when you’re back online.</p>' : answerHtml(q, d, false);
      wireAnswer(out, q, d, function (id, text) { run(text, { id: id }); });
      var send = panel.querySelector('#dds-ask-send'); send.hidden = false;
      panel.querySelector('#dds-ask-mail').setAttribute('href', mailHref(q, d));
      input.value = ''; input.setAttribute('placeholder', 'Ask something else');
    }).catch(function () {
      if (my === seq) out.innerHTML = answerHtml(q, null, false);
    }).then(function () {
      if (my !== seq) return;
      busy = false; go.disabled = false; go.textContent = 'Ask';
      var a = document.activeElement;
      if (isOpen() && (!a || a === document.body || a === go)) { try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); } }
    });
  }
  function open(question, from) {
    if (!panel) build();
    if (panel.hidden && from && from.nodeType === 1) opener = from;   // the shell says what opened it
    else if (panel.hidden) {
      // focus goes back to what opened it; a row in a menu goes back to the menu's own button (the account menu's)
      var a = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      var inPop = a && a.closest && a.closest('.dds-pop');
      opener = inPop ? (document.querySelector('[aria-haspopup][aria-expanded="true"]') || a) : a;
    }
    if (window.ddsShowMe && window.ddsShowMe.active()) window.ddsShowMe.stop();
    panel.hidden = false;
    var q = typeof question === 'string' ? question.trim() : '';
    if (q) run(q, { press: true });
    else { var i = panel.querySelector('#dds-ask-q'); try { i.focus({ preventScroll: true }); } catch (_) { i.focus(); } }
    return true;
  }
  function close(refocus) {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    if (refocus && opener && opener.isConnected) { try { opener.focus(); } catch (_) { /* */ } }
    opener = null;
  }
  function isOpen() { return !!(panel && !panel.hidden); }

  // ── window.ddsHelp (CONVENTIONS, round ten's seam). window.ddsAsk, shell-kit's prompt, is never touched. ──
  window.ddsHelp = { open: open, close: function () { close(true); }, isOpen: isOpen, ask: ask, answer: answerHtml, wire: wireAnswer, mail: mailHref, showMe: showMe };
  try { document.dispatchEvent(new CustomEvent('dds:help-ready')); } catch (_) { /* */ }
})();
