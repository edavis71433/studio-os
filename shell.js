/* ── Studio OS — Unified Workspace Shell (Phase C1) ───────────────────────────
   ONE application frame for every signed-in surface. It consumes buildNav (the
   one nav source of truth) via /portal/context — it does NOT define navigation,
   permissions, or visibility. Include on any page:
       <link rel="stylesheet" href="/shell.css">
       <script src="/shell.js" defer></script>
   The shell injects its own top bar, so pages need no structural change; it
   adapts by role/edition/capabilities/entitlements exactly as buildNav does. */
(function () {
  'use strict';
  if (window.__ddsShell) return; window.__ddsShell = true;
  // Builder item 510: the one catcher for a page's script errors, on every page the shell frames
  // (page-errors.js sends them to the server's crash list, scrubbed of anything personal)
  if (!window.ddsPageErrors && !document.querySelector('script[data-dds-page-errors]')) {
    try { var pe = document.createElement('script'); pe.src = '/page-errors.js'; pe.async = true; pe.setAttribute('data-dds-page-errors', ''); document.head.appendChild(pe); } catch (_) { /* the page works without it */ }
  }

  var SUPABASE_URL = "https://qksstlqzbhesadrrofgn.supabase.co";
  var SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFrc3N0bHF6Ymhlc2FkcnJvZmduIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE5NzMwMDMsImV4cCI6MjA5NzU0OTAwM30.4V94Ua7z5cntPWtvtqN24TUnfY5A6K6-zCxY0iEcgYo";
  var FN = SUPABASE_URL + "/functions/v1/presence";
  // The calls themselves go through shell-kit.js (window.ddsApi), which says why they carry x-region.
  var TOKEN = "";

  // ── Appearance: every app page ships light + dark tokens keyed on
  // :root[data-theme]; this is the ONE control that sets it. Default (no
  // choice stored) follows the device via prefers-color-scheme, exactly as
  // before — applying nothing changes nothing. Applied before boot so a saved
  // choice doesn't flash the wrong theme.
  var THEME = '';
  try { THEME = localStorage.getItem('dds-theme') || ''; } catch (_) { /* */ }
  function applyTheme(mode) {
    if (mode === 'light' || mode === 'dark') document.documentElement.setAttribute('data-theme', mode);
    else document.documentElement.removeAttribute('data-theme');
  }
  applyTheme(THEME);
  function themeLabel() { return 'Appearance: ' + (THEME === 'light' ? 'Light' : THEME === 'dark' ? 'Dark' : 'System'); }
  function cycleTheme() {
    THEME = THEME === '' ? 'light' : THEME === 'light' ? 'dark' : '';
    try { THEME ? localStorage.setItem('dds-theme', THEME) : localStorage.removeItem('dds-theme'); } catch (_) { /* */ }
    applyTheme(THEME);
  }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); };

  // ── pure nav helpers (mirror of lib/shell.ts — locked by shell_test.mjs) ──
  function normalizePath(p) {
    var s = String(p || '').split('#')[0].split('?')[0].trim();
    s = s.replace(/^https?:\/\/[^/]+/, '');
    if (s.charAt(0) !== '/') s = '/' + s;
    s = s.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
    if (s.length > 1) s = s.replace(/\/$/, '');
    return s || '/';
  }
  function activeItemKey(pathname, nav) {
    var here = normalizePath(pathname), best = null;
    (nav || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) {
        var href = normalizePath(it.href);
        // the FIRST exact match wins (lib/shell.ts returns on it) — the old
        // "last exact wins" let /presence.html#settings outrank /presence.html,
        // so the Website page read as "Settings" in the breadcrumb
        if (href === here) { if (!(best && best.exact)) best = { key: it.key, len: 999, exact: true }; }
        else if (!(best && best.exact) && href !== '/' && (here === href || here.indexOf(href + '/') === 0)) {
          if (!best || href.length > best.len) best = { key: it.key, len: href.length };
        }
      });
    });
    return best ? best.key : null;
  }
  // Oct 2026 nav cut: `hidden: true` items are ⌘K destinations the menu does not
  // draw. flatten keeps them (the palette reaches every page); visibleItems is
  // what the sidebar, the drawer and the account menu draw.
  function flatten(nav) { var o = []; (nav || []).forEach(function (s) { (s.items || []).forEach(function (i) { o.push({ key: i.key, label: i.label, href: i.href, section: s.label, desc: i.desc || "", words: i.words || SR_WORDS[i.key] || "", say: i.say || "", hidden: !!i.hidden }); }); }); return o; }
  function visibleItems(sec) { return ((sec && sec.items) || []).filter(function (i) { return i && !i.hidden; }); }

  /* search-pure:start — no DOM; tests/presence/frame_r10_test.mjs runs this exact text */
  // Builder item 804 (Dec 2026, the ease-of-use review): search answers everyday words.
  // "Opening hours" found nothing and "invite" offered no way to invite anyone: a place
  // matched only when the whole of what was typed sat inside its name or its line. Now
  // what's typed is read as words, the filler dropped ("how do I change my …"), and a
  // word counts when one of a place's words starts with it: its name first, then the
  // everyday words lib/navigation.ts gives it (`words`), then its section and line. A
  // place has to hold every word (one may be missing once three or more are typed), and
  // the best come first.
  // the everyday words people type for each place, by its key (lib/navigation.ts): "opening hours" finds Business
  // details, "teammate" the Team. A plural reads as its singular, so each word is written once.
  var SR_WORDS = {
    home: 'home start dashboard today overview what needs me back studio',
    today: 'home start dashboard today overview what needs me',
    overview: 'home overview start today what needs me',
    week: 'week plan calendar schedule upcoming due',
    inbox: 'message email reply enquiry lead approval notice conversation',
    broadcasts: 'newsletter announcement email everyone mass mailing bulk list',
    todos: 'task reminder todo list follow up',
    customers: 'client people crm account',
    add_client: 'new client add customer onboard',
    contacts: 'people person contact phone number email',
    client_portal: 'portal invite client sign in login access share',
    sites: 'website site web',
    domains: 'domain url web address dns www connect',
    kits: 'template starter kit',
    usage: 'usage cost netlify storage visit publish',
    changes: 'change history who changed edit activity log',
    new_site: 'new website build create make start',
    projects: 'work job task milestone checklist delivery',
    pipeline: 'deal sale lead stage board',
    billing: 'who owes me owe owed money unpaid outstanding billing',
    prospects: 'prospect find business pitch cold outreach lead near me',
    documents: 'proposal estimate quote agreement contract sign',
    invoices: 'invoice bill billing who owes me owed money unpaid paid payment cancel void refund',
    files_all: 'photo picture image logo upload document library brand',
    files_visual: 'make image ai picture generate design graphic',
    analytics: 'number stat statistic visitor traffic report chart',
    content: 'website site web page',
    business_info: 'hour opening open closed holiday phone address name email contact detail location',
    design: 'edit change word text page design',
    add_page: 'new page add page',
    photos: 'photo picture image logo icon hero cover gallery',
    google: 'google search seo show up ranking rank console business profile map found connect',
    domain: 'domain url web address dns www email padlock ssl connect',   // builder item 800: "record" is the customer's page first; "email records" stays in its line
    publish: 'publish go live launch put website make push',
    history: 'undo restore go back earlier version history unpublish',
    site_health: 'health broken check problem',
    connections: 'google yelp booking email connect integration calendar account',
    settings: 'setting preference account option',
    plan: 'plan billing subscription upgrade price',
    team: 'teammate team staff employee colleague people seat role invite member',
    deleted: 'deleted trash restore undo bin removed',
    care: 'retainer monthly care plan this month maintenance',
    sharing: 'sharing access invite people role reviewer link share',
    developer: 'code css html developer',
    password: 'password reset forgot sign in login',
    help: 'help how do i question support guide',
    record: 'record detail customer client profile deal contact information',
    project: 'work job task milestone approval',
    messages: 'inbox message email reply conversation request'
  };
  var SR_STOP = ' a an the my our your their me i im we you us to of for on in at by with from about and or how do does did can could would should will where what which is are was be it its this that these those please want need change edit set setup update upload add make put get go see find show open use using have has there here ';
  // the words in a text, lower case, "to-do" as one word
  function srSplit(text) {
    var t = String(text == null ? '' : text).toLowerCase().replace(/[’']/g, '').replace(/\bto[\s-]?dos?\b/g, 'todo').replace(/[^a-z0-9]+/g, ' ').trim();
    return t ? t.split(' ') : [];
  }
  // a plural's s left off, so "hours" meets "hour" and "invoices" meets "invoice"
  function srStem(w) { return w.length > 3 && w.charAt(w.length - 1) === 's' && w.charAt(w.length - 2) !== 's' ? w.slice(0, -1) : w; }
  function srWords(text) { return srSplit(text).map(srStem); }
  function srQuery(q) { return srSplit(q).filter(function (w) { return SR_STOP.indexOf(' ' + w + ' ') < 0; }).map(srStem); }
  // how well a typed word meets a list of words: 3 one of them, 2 the start of one, 0 neither
  function srHit(list, w) { var best = 0; for (var i = 0; i < list.length; i++) { if (list[i] === w) return 3; if (list[i].indexOf(w) === 0) best = 2; } return best; }
  // the places that answer what was typed, the best first; nothing typed lists them all
  function srMatch(dests, q) {
    var raw = String(q || '').trim().toLowerCase();
    if (!raw) return (dests || []).slice();
    var words = srQuery(raw);
    if (!words.length) return (dests || []).filter(function (d) { return [d.label, d.section, d.desc].some(function (v) { return String(v || '').toLowerCase().indexOf(raw) >= 0; }); });
    var need = words.length >= 3 ? words.length - 1 : words.length, found = [];
    (dests || []).forEach(function (d, at) {
      var name = srWords(d.label), more = srWords(d.words), rest = srWords((d.section || '') + ' ' + (d.desc || ''));
      var got = 0, score = 0;
      words.forEach(function (w) { var s = Math.max(srHit(name, w) * 3, srHit(more, w) * 2, srHit(rest, w)); if (s) { got++; score += s; } });
      if (got >= need) found.push({ d: d, got: got, score: score, at: at });
    });
    found.sort(function (a, b) { return b.got - a.got || b.score - a.score || a.at - b.at; });
    return found.map(function (x) { return x.d; });
  }
  /* search-pure:end */

  // ── recent records (slice 7): the last ~5 records the operator opened, cached
  // locally for the Customers caret's "Recent" group. Written from (1) a ⌘K
  // record selection and (2) a crm.html record open (trackCrmRecent below).
  // hrefs are full record URLs (identity params included) — rendered as-is,
  // never re-scoped by withScope.
  var RECENTS_KEY = 'dds-recent-records';
  // Strict same-origin-path guard: a single leading '/', NOT '//host' (protocol-
  // relative) and NOT '/\host' (backslash tricks). Applied on WRITE (pushRecent),
  // on READ (readRecents — localStorage is user-tamperable/legacy), and in
  // withScope so no scheme-carrying href ever renders as a live shell link.
  var SAFE_HREF = /^\/(?![/\\])/;
  function readRecents() {
    try {
      var a = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]');
      return Array.isArray(a) ? a.filter(function (r) { return r && r.label && typeof r.href === 'string' && SAFE_HREF.test(r.href); }).slice(0, 5) : [];
    } catch (_) { return []; }
  }
  function pushRecent(label, href) {
    label = String(label == null ? '' : label).trim(); href = String(href == null ? '' : href);
    if (!label || !SAFE_HREF.test(href)) return;
    try {
      var list = readRecents().filter(function (r) { return r.href !== href; });
      list.unshift({ label: label, href: href, at: Date.now() });
      localStorage.setItem(RECENTS_KEY, JSON.stringify(list.slice(0, 5)));
    } catch (_) { /* private mode: recents are a nicety, never load-bearing */ }
  }
  // crm.html renders the record name into #pagehead (renderShell) — poll for it
  // once per record-open and cache {name, canonical record URL}. Read-only; no
  // crm.html change needed. 'Client' is renderShell's placeholder name — skip it.
  function trackCrmRecent() {
    if (normalizePath(location.pathname) !== '/crm') return;
    var keep = [];
    try {
      var p = new URLSearchParams(location.search);
      ['client', 'client_id', 'deal', 'contact', 'project'].forEach(function (k) { var v = p.get(k); if (v) keep.push(k + '=' + encodeURIComponent(v)); });
    } catch (_) { return; }
    if (!keep.length) return;
    var href = '/crm.html?' + keep.join('&'), tries = 0;
    (function poll() {
      var h = document.getElementById('pagehead');
      var t = h && h.textContent ? h.textContent.trim() : '';
      if (t && t !== 'Client') { pushRecent(t, href); return; }
      if (++tries < 25) setTimeout(poll, 400);
    })();
  }

  // ── supabase (reuse the portal session) ──
  function ensureSupabase() {
    return new Promise(function (resolve) {
      if (window.supabase) return resolve();
      var s = document.createElement('script');
      s.src = "/vendor/supabase-js-2.45.4.js";
      s.onload = function () { resolve(); }; s.onerror = function () { resolve(); };
      document.head.appendChild(s);
    });
  }
  // Builder item 797 (ask-r10): "Show me" walks a help answer's presses on the real pages. A walk
  // that opened another page carries on here: show-me.js is loaded only while one is under way.
  try { if (sessionStorage.getItem('dds-showme')) { var smj = document.createElement('script'); smj.src = '/show-me.js?v=caf37e1e'; smj.async = true; document.head.appendChild(smj); } } catch (_) { /* no storage: nothing to carry on */ }
  // SC-1: the active client scope lives in the URL (?client=<id>) — per-tab,
  // shareable, refresh-safe. It is a REQUEST; the server re-validates it and
  // fails closed. Only send something UUID-shaped (cosmetic guard; server is law).
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function scopeId() { try { var v = new URLSearchParams(location.search).get('client') || ''; return UUID_RE.test(v) ? v : ''; } catch (_) { return ''; } }
  function withScope(href) {
    var s = scopeId(); if (!s || !href || !SAFE_HREF.test(href)) return href;
    var hash = '', h = href, hi = h.indexOf('#'); if (hi >= 0) { hash = h.slice(hi); h = h.slice(0, hi); }
    return h + (h.indexOf('?') >= 0 ? '&' : '?') + 'client=' + encodeURIComponent(s) + hash;
  }
  // shell-kit.js: the one API helper. Who-is-this answered with a no is noted: a read that failed isn't one (minimalShell)
  var saidNo = false;
  function api(path) {
    return window.ddsApi(path).then(function (r) { if (path.indexOf('/portal/context') === 0) { saidNo = r.status >= 400 && r.status < 500 && r.status !== 429; noteKeyboard(); } return r; });
  }

  // ── THE shared API helper for app pages ──────────────────────────────────────
  // Every app page historically defines its own api() fetch wrapper (~28 copies);
  // any auth-header or error-shape change means ~28 coordinated edits. This is
  // the ONE canonical helper: same headers (incl. scope carry), same normalized
  // {ok,status,body} shape, plus method/body support. New code MUST use it;
  // existing pages migrate opportunistically after human browser QA.
  // ── Editing opens the full editor IN PLACE (same tab) ────────────────────────
  // Owner preference: when you open a page/section to edit — from the site map,
  // Today, Inbox, anywhere — the whole editor opens in the SAME TAB so you don't
  // lose your session. presence.html reads the same operator realm
  // ('dds-portal-auth'), so a same-tab navigation carries the live session — no
  // separate-window "signed out" edge case, no popup blocker to fight. Any link
  // marked [data-dds-editor] or .edit, or a deep-link into the editor
  // (/presence.html#section), routes through here.
  window.ddsOpenEditor = function (href) { location.assign(href); return true; };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || a.target === '_blank') return;
    var href = a.getAttribute('href') || '';
    // builder item 201: at studio level a link into the builder asks which client first (openWhichClient)
    if (!e.defaultPrevented && !e.button && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && !a.hasAttribute('data-own-site') && whichClientWanted(href)) {
      e.preventDefault(); e.stopPropagation(); openWhichClient(href, a); return;
    }
    var isEdit = a.hasAttribute('data-dds-editor') || a.classList.contains('edit') || /\/presence\.html#[a-z]/i.test(href);
    if (!isEdit) return;
    e.preventDefault();
    window.ddsOpenEditor(a.href);
  }, true);

  // The one API helper (window.ddsApi), the toast, the styled confirm, money and dates live in
  // shell-kit.js (builder item 101), which every page loads before its own script and this one.
  // opts.scope: '' sends a request without the client in the address (sales item 91).

  // ── An emailed reply's quoted earlier email (item 71, Nov 2026). A client who
  //    answers by email sends back the whole thread under their words ("On Sun,
  //    Nov 8 … wrote:" and every line after it starting with ">"), nested deeper
  //    with each reply. ddsQuote.split finds that TRAILING quote and nothing else:
  //    a client who answers INSIDE the quote (their lines between the ">" lines)
  //    keeps the whole message as it is, and a message that is only a quote is
  //    never folded to nothing. ddsQuote.html shows the reply and puts the rest
  //    behind "Show earlier email" — folded, never cut.
  /* quote-fold:start — pure; tests/presence/inbound_rough_edges_test.mjs runs this exact text */
  function ddsSplitQuote(text) {
    var s = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    var lines = s.split('\n');
    var ATTR = /\b(wrote|writes|escribió|a écrit|schrieb|scrisse|escreveu)\s*:\s*$/i;
    var quoted = function (l) { return /^\s*>/.test(l); };
    var blank = function (l) { return !/\S/.test(l); };
    var restQuoted = function (from) {
      var any = false;
      for (var k = from; k < lines.length; k++) { if (blank(lines[k])) continue; if (!quoted(lines[k])) return false; any = true; }
      return any;
    };
    var start = -1;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i], next = lines[i + 1] || '';
      if (quoted(l)) { if (restQuoted(i)) { start = i; break; } continue; }
      // Gmail / Apple Mail: "On <date>, <name> <address> wrote:" — Gmail wraps it, so "wrote:" may sit alone on the next line
      if (ATTR.test(l) && restQuoted(i + 1)) { start = i; break; }
      if (/^\s*On\s\S/i.test(l) && ATTR.test(next) && !quoted(next) && restQuoted(i + 2)) { start = i; break; }
      // Outlook: "-----Original Message-----", or a From: line (under a rule of underscores) followed by Sent:/Date:
      if (/^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i.test(l)) { start = i; break; }
      if (/^\s*From:\s*\S/i.test(l) && /^\s*(Sent|Date):\s*\S/i.test(next)) { start = (i > 0 && /^\s*_{8,}\s*$/.test(lines[i - 1])) ? i - 1 : i; break; }
    }
    var head = start > 0 ? lines.slice(0, start).join('\n').trim() : '';
    if (!head) return { text: s.trim(), quoted: '' };
    return { text: head, quoted: lines.slice(start).join('\n').trim() };
  }
  /* quote-fold:end */
  window.ddsQuote = {
    split: ddsSplitQuote,
    html: function (text, esc) {
      var raw = String(text == null ? '' : text);
      var p = ddsSplitQuote(raw);
      if (!p.quoted) return esc(raw);
      if (!document.getElementById('dds-quoted-css')) {
        var st = document.createElement('style'); st.id = 'dds-quoted-css';
        st.textContent = '.dds-quoted{display:block;margin-top:8px;white-space:normal}.dds-quoted>summary{cursor:pointer;font-size:12px;color:var(--faint,#6b6478);min-height:24px;line-height:24px}.dds-quoted-body{white-space:pre-wrap;font-size:12.5px;color:var(--faint,#6b6478);border-left:2px solid var(--line,#e2dff0);padding-left:8px;margin-top:4px}';
        document.head.appendChild(st);
      }
      return esc(p.text) + '<details class="dds-quoted"><summary>Show earlier email</summary><div class="dds-quoted-body">' + esc(p.quoted) + '</div></details>';
    },
  };

  // ── The list tools Customers, Contacts and Pipeline share (sales review items
  //    31, 32 and 39, Nov 2026): saved views, a column picker, "send an update to
  //    the people you picked" and the CSV import (the contacts importer, shared).
  //    A page hands over its own request function with use(); without one, ddsApi.
  window.ddsListKit = (function () {
    var REQ = null, VIEWS_P = null, styled = false;
    function req(path, method, body) { return REQ ? REQ(path, method, body) : window.ddsApi(path, { method: method, body: body }); }
    function esc2(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function style() {
      if (styled) return; styled = true;
      var st = document.createElement('style');
      st.textContent = '.dds-colmenu{position:absolute;z-index:40;top:calc(100% + 4px);left:0;min-width:200px;background:var(--card,#fff);border:1px solid var(--line,#e6e1ee);border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.14);padding:8px}'
        + '.dds-colmenu label{display:flex;align-items:center;gap:8px;padding:7px 8px;font-size:14px;border-radius:6px;cursor:pointer}.dds-colmenu label:hover{background:var(--p-soft,#efe9fa)}.dds-colmenu input{width:16px;height:16px}'
        + '.dds-bulk{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:0 0 10px;padding:8px 12px;border:1px solid var(--p,#5b3fa0);border-radius:10px;background:var(--p-soft,#efe9fa);font-size:13.5px}'
        + '.dds-bulk b{margin-right:4px}.dds-bulk button,.dds-bulk select{font:inherit;font-size:13px;font-weight:600;border-radius:999px;padding:5px 12px;min-height:32px;border:1px solid var(--line,#e6e1ee);background:var(--card,#fff);color:var(--ink,#1b1525);cursor:pointer}'
        + '.dds-bulk .go{background:var(--p,#5b3fa0);border-color:var(--p,#5b3fa0);color:#fff}.dds-bulk .clr{border-color:transparent;background:none;color:var(--p,#5b3fa0)}'
        + 'td.pick,th.pick{width:34px;padding-right:0!important;cursor:pointer}td.pick input,th.pick input{width:17px;height:17px;cursor:pointer}'
        // final pass (Nov 8, batch C): white on the dark theme's light purple read 2.3:1 — dark text on the filled buttons
        + '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .dds-bulk .go,:root:not([data-theme="light"]) .dds-confirm .go{color:#171320}}'
        + ':root[data-theme="dark"] .dds-bulk .go,:root[data-theme="dark"] .dds-confirm .go{color:#171320}'
        // …a confirm that asks in place, where the button was
        + '.dds-confirm{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px 8px}.dds-confirm .q{font-weight:600}'
        + '.dds-confirm button{font:inherit;font-size:13px;font-weight:600;border-radius:999px;padding:5px 12px;min-height:32px;border:1px solid var(--line,#e6e1ee);background:var(--card,#fff);color:var(--ink,#1b1525);cursor:pointer}'
        + '.dds-confirm .go{background:var(--p,#5b3fa0);border-color:var(--p,#5b3fa0);color:#fff}'
        // builder item 75 + sales item 90: a question that takes an answer (askIn), in the same place
        + '.dds-askin select,.dds-askin input{font:inherit;font-size:13px;min-height:32px;max-width:240px;box-sizing:border-box;border:1px solid var(--line,#e6e1ee);border-radius:8px;padding:4px 8px;background:var(--card,#fff);color:var(--ink,#1b1525)}'
        + '.dds-askin input[type=text]{min-width:180px}.dds-askin .why{flex-basis:100%;font-size:12.5px;color:var(--bad,#a3423a)}.dds-askin .why:empty{display:none}'
        // sales item 90: field filter chips (pressed = on; the two with a value carry a select)
        + '.dds-fchips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 10px}'
        + '.dds-fchip{font:inherit;font-size:13px;font-weight:500;border:1px solid var(--line,#e6e1ee);background:var(--card,#fff);color:var(--soft,#5c5468);border-radius:999px;padding:5px 12px;min-height:32px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;box-sizing:border-box}'
        + '.dds-fchip .n{font-size:11.5px;font-weight:600;color:var(--faint,#6b6478);font-variant-numeric:tabular-nums}'
        + '.dds-fchip:hover{border-color:var(--p,#5b3fa0);color:var(--ink,#1b1525)}'
        + '.dds-fchip[aria-pressed="true"],.dds-fchip.on{background:var(--p-soft,#efe9fa);border-color:transparent;color:var(--p,#5b3fa0);font-weight:600}'
        + '.dds-fchip.sel{padding-right:6px}.dds-fchip select{font:inherit;font-size:13px;font-weight:600;border:0;background:transparent;color:inherit;padding:2px 4px;cursor:pointer;max-width:150px}'
        + '.dds-fclear{font:inherit;font-size:13px;font-weight:600;border:0;background:none;color:var(--p,#5b3fa0);padding:5px 8px;cursor:pointer;min-height:32px}'
        // …and on a phone every control here is at least 44px, the pick cell included
        + '@media (max-width:767px){td.pick,th.pick{width:44px;min-width:44px}td.pick input,th.pick input{width:22px;height:22px}.dds-bulk button,.dds-bulk select,.dds-confirm button{min-height:44px}.dds-colmenu label{min-height:44px}.dds-askin select,.dds-askin input,.dds-fchip,.dds-fclear{min-height:44px}.dds-askin input[type=text]{min-width:0;flex:1 1 160px}}'
        // builder item 98: a touch tablet too (wider than a phone, the same finger)
        + '@media (pointer:coarse){.dds-bulk button,.dds-bulk select,.dds-confirm button,.dds-colmenu label,.dds-askin select,.dds-askin input,.dds-fchip,.dds-fclear{min-height:44px}}'
        // Safari draws a native drop-down at its own height whatever min-height says — the bulk bar's is drawn here, arrow included
        + '.dds-bulk select{-webkit-appearance:none;appearance:none;padding-right:28px;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2710%27 height=%276%27 viewBox=%270 0 10 6%27%3E%3Cpath d=%27M1 1l4 4 4-4%27 fill=%27none%27 stroke=%27%236b6478%27 stroke-width=%271.6%27/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 11px center;background-size:10px 6px}'
        + '.dds-sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}'
        // item 89: a tag box and the tag chips a list shows
        + '.dds-tags{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:42px;box-sizing:border-box;border:1px solid var(--line,#e6e1ee);border-radius:10px;background:var(--bg,#fff);padding:5px 8px;cursor:text}'
        + '.dds-tags:focus-within{border-color:var(--p,#5b3fa0)}.dds-tags .chips{display:contents}'
        + '.dds-tags input{flex:1 1 120px;min-width:100px;border:0!important;outline:none;background:none!important;padding:4px 2px!important;font:inherit;font-size:15px;color:inherit;width:auto!important}'
        + '.dds-tags input:focus,.dds-tags input:focus-visible{outline:none!important;box-shadow:none!important}'   // the box shows the focus, once
        + '.dds-tags .chip,.dds-tag{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;font-weight:600;line-height:1.3;color:var(--p,#5b3fa0);background:var(--p-soft,#efe9fa);border-radius:999px;padding:3px 10px;white-space:nowrap}'
        + '.dds-tags .chip button{font:inherit;font-size:11px;line-height:1;color:inherit;background:none;border:0;padding:2px;margin-right:-4px;cursor:pointer;min-width:20px;min-height:20px}'
        + 'button.dds-tag{border:0;cursor:pointer;font-family:inherit}button.dds-tag:hover{text-decoration:underline}'
        // builder item 98: on a touch screen a tag is a 44px tap; the pill keeps its size (the extra is clear border)
        + '@media (pointer:coarse){button.dds-tag{border:11px solid transparent;border-left-width:0;border-right-width:0;background-clip:padding-box;min-width:44px;justify-content:center}}'
        + '@media (pointer:coarse){.dds-tags .chip button{min-width:32px;min-height:32px}}'
        // item 86: the import's matching step
        + '.dds-csvfile{margin:10px 0 8px;font-size:13px;color:var(--soft,#5c5468)}'
        + '.dds-csvmap{border:1px solid var(--line,#e6e1ee);border-radius:12px;overflow:auto;max-height:min(52vh,520px)}'
        + '.dds-csvmap table{width:100%;border-collapse:collapse;font-size:13.5px;min-width:520px}'
        + '.dds-csvmap thead th{position:sticky;top:0;background:var(--card,#fff);text-align:left;font-size:12px;font-weight:600;color:var(--faint,#6b6478);padding:9px 12px;border-bottom:1px solid var(--line,#e6e1ee)}'
        + '.dds-csvmap tbody th,.dds-csvmap td{text-align:left;font-weight:500;padding:7px 12px;border-bottom:1px solid var(--line,#e6e1ee);vertical-align:middle}'
        + '.dds-csvmap td:nth-child(2){color:var(--soft,#5c5468);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
        + '.dds-csvmap tr:last-child th,.dds-csvmap tr:last-child td{border-bottom:0}.dds-csvmap tr.off th,.dds-csvmap tr.off td:nth-child(2){color:var(--faint,#6b6478);opacity:.75}'
        + '.dds-csvmap select{font:inherit;font-size:13.5px;min-height:36px;width:100%;max-width:220px;border:1px solid var(--line,#e6e1ee);border-radius:8px;background:var(--card,#fff);color:inherit;padding:4px 8px}'
        + '.dds-csvexist{border:0;margin:14px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px 18px;font-size:14px}.dds-csvexist legend{font-weight:600;margin-bottom:6px;padding:0}'
        + '.dds-csvexist label{display:inline-flex;align-items:center;gap:8px;min-height:32px;cursor:pointer}.dds-csvexist input{width:17px;height:17px;accent-color:var(--p,#5b3fa0)}'
        + '.dds-csvmax{display:inline-block;margin:12px 0 0;font-size:12.5px;color:var(--p,#5b3fa0);background:var(--p-soft,#efe9fa);border-radius:999px;padding:4px 12px}'
        + '.dds-csvact{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px}'
        + '@media (pointer:coarse){.dds-csvmap select,.dds-csvexist label{min-height:44px}}';
      document.head.appendChild(st);
    }
    // ── saved views: GET/PUT /sales/views (one read per page) ──
    var VIEWS_OK = false;
    function views(list) {
      if (!VIEWS_P) VIEWS_P = req('/sales/views').then(function (r) { var d = r && r.ok && r.body && r.body.data ? r.body.data : null; VIEWS_OK = !!d; return d; }).catch(function () { VIEWS_OK = false; return null; });
      return VIEWS_P.then(function (all) { return all ? (all[list] || []) : null; });
    }
    function saveViews(list, arr) {
      // final pass (Nov 8, batch D): a page whose views couldn't be read builds its list from
      // nothing, and saving that list replaced the team's saved views. Read again first and keep
      // every view the page didn't know about; if the read fails again, don't save.
      var ready = VIEWS_OK ? Promise.resolve(arr) : (VIEWS_P = null, views(list).then(function (cur) {
        if (cur === null) return null;
        var mine = arr || [];
        return cur.filter(function (v) { return !mine.some(function (a) { return (a.id && a.id === v.id) || String(a.name || '').toLowerCase() === String(v.name || '').toLowerCase(); }); }).concat(mine);
      }));
      return ready.then(function (body) {
        if (!body) return null;
        return req('/sales/views', 'PUT', { list: list, views: body }).then(function (r) {
          if (!r || !r.ok || !r.body || !r.body.data) return null;
          VIEWS_P = Promise.resolve(r.body.data); VIEWS_OK = true; return r.body.data[list] || [];
        });
      }).catch(function () { return null; });
    }
    // ── a small named prompt: the shell's one prompt (shell-kit.js ddsAsk), never window.prompt ──
    function ask(o) {
      o = o || {};
      // batch C: focus goes back where it came from (it was left on <body>). Safari never
      // focuses a clicked button, so a page names its button (o.back) rather than trusting it
      var back = pickBack(o.back, document.activeElement);
      return window.ddsAsk({ title: o.title || 'Name it', label: o.label || 'Name', yes: o.ok || 'Save', value: o.value || '', max: 60 }).then(function (v) {
        if (back && back.isConnected && back.focus) try { back.focus(); } catch (_) { /* */ }
        return v;
      });
    }
    // ── the column picker: a checkbox per column; the first column always shows ──
    function columnsMenu(anchor, cols, hidden, onChange) {
      style();
      var host = anchor.parentNode, open = host.querySelector('.dds-colmenu');
      if (open) { open.remove(); anchor.setAttribute('aria-expanded', 'false'); return; }
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      var m = document.createElement('div'); m.className = 'dds-colmenu'; m.setAttribute('role', 'group'); m.setAttribute('aria-label', 'Columns to show');
      m.innerHTML = cols.map(function (c, i) { return '<label><input type="checkbox" data-col="' + esc2(c[0]) + '"' + (hidden.has(c[0]) ? '' : ' checked') + (i === 0 ? ' disabled' : '') + '> ' + esc2(c[1]) + '</label>'; }).join('');
      host.appendChild(m); anchor.setAttribute('aria-expanded', 'true'); fit(m);
      var first = m.querySelector('input:not([disabled])'); if (first) first.focus();
      m.addEventListener('change', function (e) {
        var k = e.target && e.target.getAttribute('data-col'); if (!k) return;
        var next = new Set(hidden); if (e.target.checked) next.delete(k); else next.add(k); hidden = next; onChange(next);
      });
      function close(back) { if (!m.isConnected) return; m.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside, true); if (back) anchor.focus(); }
      function outside(e) { if (!m.contains(e.target) && e.target !== anchor) close(false); }
      m.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); close(true); } });
      setTimeout(function () { document.addEventListener('click', outside, true); }, 0);
    }
    // ── send an update to the people picked: keep them as a list, open the composer on it ──
    function sendTo(people, name) {
      return req('/broadcasts/lists', 'POST', { name: name || '', people: people }).then(function (r) {
        // S4: people who aren't your contacts, enquiries or customers are left off; the composer says how many
        // sales item 303: the list was saved on the business in hand (inside a client, theirs), so the composer
        // opens inside it too; without ?client= it opened the studio's own Send an update, with the studio's lists
        if (r && r.ok && r.body && r.body.data && r.body.data.id) { var left = Number(r.body.data.left_out) || 0; location.href = withScope('/broadcasts.html?list=' + encodeURIComponent(r.body.data.id) + (left > 0 ? '&left=' + left : '')); return true; }
        if (window.ddsToast) window.ddsToast((r && r.body && r.body.message) || 'That list didn’t save — try again in a moment.', 'err');
        return false;
      });
    }
    // ── CSV: the contacts importer's parser, shared ──
    function parseCsv(text, sep) {
      var rows = [], row = [], cell = '', inQ = false;
      // final pass (Nov 8, batch D): Excel starts a "CSV UTF-8" file with a byte-order mark. The
      // importers' header match trims it off, but the first cell kept it, so the reader drops it here
      text = String(text || ''); if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
      // sales item 420: what splits the columns. Excel in much of the world writes a semicolon, its "Text" a tab: the one
      // that gives the heading row several columns, and most of the rows under it as many. None does: one column a line
      if (sep === undefined) text = text.replace(/^sep=(.)\r?\n/i, function (_, s) { sep = s; return ''; });   // Excel's own first line, naming it
      if (sep === undefined) {
        var most = 1; sep = '';
        [',', ';', '\t'].forEach(function (s) {
          var top = parseCsv(text.slice(0, 20000), s).slice(0, 20), n = top.length ? top[0].length : 0, v = n * top.filter(function (r) { return r.length === n; }).length;
          if (n > 1 && v > most) { most = v; sep = s; }
        });
      }
      for (var i = 0; i < text.length; i++) {
        var ch = text[i];
        if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch; }
        // a quote opens a quoted cell only as its first character: `6" sub` mid-cell is an inch mark,
        // and reading it as an opening quote swallowed every row after it into that one cell
        else if (ch === '"' && cell === '') inQ = true;
        else if (ch === sep) { row.push(cell); cell = ''; }
        else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row); row = []; }
        else cell += ch;
      }
      if (cell !== '' || row.length) { row.push(cell); if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row); }
      return rows;
    }
    // Google and Outlook exports put a label, type or display-name column beside each value
    // ("E-mail 1 - Label" · "E-mail 1 - Value", "E-mail Type", "Phonetic First Name", "Surname Yomi").
    // None of those is ever what a key means, so none is read as one.
    // (a heading that is only "Labels" or "Categories" is the person's groups, not a side column: item 86 reads it as tags)
    function csvSideColumn(h) { var t = String(h || '').trim(); if (/^(labels|categories)$/i.test(t)) return false; return /\b(label|labels|type|display name|yomi|phonetic)\b/i.test(t); }
    // One row under the keys. When several columns mean the same key, the first one with a value
    // wins: the last one used to, even when it was empty or held "Home", so a Google or Outlook
    // file came in without its emails, phones and names.
    function csvObject(keys, r) {
      var obj = {};
      keys.forEach(function (k, i) { if (!k) return; var v = String(r[i] || '').trim(); if (v && !obj[k]) obj[k] = v; });
      return obj;
    }
    var IMPORT_MAX = 500;   // one run's worth; the rest of a bigger file is named, never dropped in silence
    // builder item 795: an Excel file goes in as it is. excel-reader.js makes the rows parseCsv makes of the
    // same list, and is fetched the first time someone picks one, so no page carries it for nothing. Its ?v=
    // is its own (scripts/ask-help/stamp.ts)
    var EXCEL_SRC = '/excel-reader.js?v=8e545a36', excelLoad = null;
    function loadExcel() {
      if (!excelLoad) excelLoad = new Promise(function (res, rej) {
        var s = document.createElement('script'); s.src = EXCEL_SRC;
        s.onerror = function () { excelLoad = null; s.remove(); rej(new Error('excel-reader')); };   // the next pick asks again
        s.onload = function () { if (window.ddsExcel) res(window.ddsExcel); else s.onerror(); };
        document.head.appendChild(s);
      });
      return excelLoad;
    }
    // a picked file, of either kind → { rows, exact } or { why }, the one sentence that says why it can't be
    // read. exact: its numbers are the cells' own, with a point for the decimals, never 1.200,50
    function fileRows(f) {
      return f.slice(0, 4).arrayBuffer().then(function (b) {
        // whatever it is called, an .xlsx begins PK, and an old .xls, or a file with a password, D0 CF 11 E0
        if (!/\.(xls\w?|numbers)$/i.test(f.name || '') && !/^(80,75,3,4|208,207,17,224)$/.test(new Uint8Array(b).join())) return window.ddsFileText(f).then(function (t) { return t ? { rows: parseCsv(t.text), older: t.older } : { why: 'That file isn’t a list that can be read here, so choose an Excel file (.xlsx) or a CSV.' }; });
        return loadExcel().then(function (x) { return x.read(f); }, function () { return { why: 'The Excel reader didn’t load, so check your connection and choose the file again, or save it as CSV.' }; });
      });
    }
    // Sales item 420: what the sheet says about a list that may not have come in whole, and the guess it keeps. One column is
    // said, never guessed to be the email ("name;email;phone" was, whole). Letters read as older ones are shown once, to check
    function csvLook(rows, guess, older) {
      var one = rows[0].length < 2, lost = '', odd = '', q = function (c) { return '“' + c.trim().slice(0, 60) + '”'; };
      if (one && !(guess[0] === 'email' ? /^[\w.+'-]+@[\w.-]+$/.test(rows[1][0].trim()) : /^[\w .-]+$/.test(rows[0][0]))) guess = [null];
      rows.slice(1).forEach(function (r) {
        r.forEach(function (c, i) {
          if (!lost && (/\ufffd/.test(c) || /^(name|first|last|company|business|title)$/.test(guess[i] || '') && /\?[\p{L}?]/u.test(c))) lost = c;
          if (!odd && /[^\x00-\x7f]/.test(c)) odd = c;
        });
      });
      return { guess: guess, say: one ? 'Only one column was found. The first row needs a heading for each column, like Name and Email. If yours has them, save the file as .xlsx and choose that one.'
        : lost ? 'Some letters were already lost when this file was saved, as in ' + q(lost) + '. Save the list again as .xlsx and choose that one.'
        : older && odd ? 'This file was saved in an older way. Check that this reads right: ' + q(odd) + '. If not, save the list as .xlsx and choose that one.' : '' };
    }
    // host: an element to fill. o: {title, help, mapHeader(h)→key|null, ready(keys)→'' or a message, toItem(obj, exact)→item|null,
    // label(item)→string, noun, send(item)→Promise<'added'|'existed'|'skipped'|'failed'>, summary(counts)→string, done()}
    // Sales item 122: a page that can take the whole file at once gives sendAll(items, ctx)→Promise<counts> instead;
    // then the file goes in ONE request (Contacts), not five rows at a time. send stays for the pages without it.
    function importPanel(host, o) {
      // One run per panel: Import again while rows are going in leaves the running panel as it is
      // (a second run of the same file doubled everyone without an email, who can't be matched)
      if (host.__ddsImport && host.__ddsImport.running) return;
      var run = host.__ddsImport = { running: false, stop: false };
      // builder item 795: display:block, because Pipeline's own .card is a deal's row, which set the sheet's title,
      // words and buttons side by side (two letters a line on a phone). An old .xls and a Numbers file can be picked
      // too, so the sheet can say what to do with them: greyed out in the picker, they would leave a person guessing
      host.innerHTML = '<div class="card" style="display:block;cursor:auto;margin:10px 0;padding:14px 16px"><p style="font-weight:600;margin:0 0 4px"></p><p class="muted" style="margin-top:0"></p>'
        + '<label style="display:block;margin:12px 0 0;font-size:14px;font-weight:600;color:inherit">Choose an Excel file (.xlsx) or a CSV<input type="file" accept=".xlsx,.csv,.txt,.tsv,.xls,.numbers,text/csv,text/plain,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:block;margin:6px 0 0;font-weight:400"></label>'
        + '<p class="muted" style="margin:6px 0 0">From an Excel file, the first sheet with rows is read.</p>'
        + '<div class="muted dds-csvsay" role="status" style="margin:10px 0 0"></div><div class="dds-csvprev"></div><p class="muted" style="margin:10px 0 0"><button type="button" class="linkbtn dds-csvx" style="font:inherit;color:var(--p,#5b3fa0);background:none;border:none;padding:0;cursor:pointer">Close</button></p></div>';
      host.querySelector('p').textContent = o.title; host.querySelectorAll('p')[1].textContent = o.help;
      var prev = host.querySelector('.dds-csvprev'), say = host.querySelector('.dds-csvsay'), file = host.querySelector('input[type=file]'), closer = host.querySelector('.dds-csvx');
      var opener = pickBack(o.back, document.activeElement);   // batch C: closing the panel gives focus back (it was left on <body>)
      closer.addEventListener('click', function () {
        // Close (Stop, while it runs) ends the run before its next rows: closing only hid the panel
        // and every row still went in. What already went in stays, and the summary says how far it got.
        run.stop = true; if (host.__ddsImport === run) host.__ddsImport = null;
        host.innerHTML = '';
        // on a phone the button that opened this has gone back into the header's ⋯ sheet: the ⋯ gets the focus
        var to = pickBack(opener) || pickBack('header.dds-ph .dds-ph-dots');
        if (to) try { to.focus(); } catch (_) { /* */ }
      });
      file.addEventListener('change', function (e) {
        var f = e.target.files && e.target.files[0]; if (run.running) return;
        if (!f) { say.textContent = ''; return; }   // the picker was opened again and cancelled, perhaps while a file was being read
        prev.innerHTML = ''; say.textContent = 'Reading the file…';   // never the last file's rows beside this one's name
        fileRows(f).catch(function () { return { why: 'That file couldn’t be opened, so check it’s still there and choose it again.' }; }).then(function (got) {
          if (run.stop || run.running || file.files[0] !== f) return;   // closed, started, or another file picked while this one was read
          var rows = got.rows || [], full = rows.length > 1;
          run.exact = !!got.exact;
          say.textContent = got.why || (full ? '' : 'That file looks empty (or has only a header row).');
          var guess = full && rows[0].map(function (h) { return csvSideColumn(h) ? null : o.mapHeader(h); });
          if (full && !got.exact) { var look = csvLook(rows, guess, got.older); guess = look.guess; say.textContent = look.say; }
          if (full && o.targets) matchStep(rows, guess, f.name || '');   // item 86: a page that names its fields lets you match each column
          else if (full) preview(rows, guess, {});
          // nothing to bring in: the same name, put right and saved again, counts as a new pick (a browser
          // takes it for no change, and the sheet would just sit there)
          if (!prev.querySelector('button')) file.value = '';
        });
      });
      // ── item 86: match the columns. One row per column of the file: its heading, its first
      //    value, and where it goes (the guess first; label and type columns start at "Don't
      //    bring in"). Then, for a page that can update, what to do with people already there.
      function matchStep(rows, guess, fileName) {
        var n = rows.length - 1;
        var first = function (i) { for (var r = 1; r < rows.length && r < 50; r++) { var v = String(rows[r][i] || '').trim(); if (v) return v; } return ''; };
        var opts = o.targets.concat([['', 'Don’t bring in']]);
        var trs = rows[0].map(function (h, i) {
          var g = guess[i] || '';
          var sel = '<select data-col="' + i + '" aria-label="Where ' + esc2(h || ('column ' + (i + 1))) + ' goes">' + opts.map(function (t) { return '<option value="' + esc2(t[0]) + '"' + (t[0] === g ? ' selected' : '') + '>' + esc2(t[1]) + '</option>'; }).join('') + '</select>';
          return '<tr' + (g ? '' : ' class="off"') + '><th scope="row">' + esc2(h || ('Column ' + (i + 1))) + '</th><td>' + esc2(first(i)) + '</td><td>' + sel + '</td></tr>';
        }).join('');
        var left = Math.max(0, n - IMPORT_MAX);
        prev.innerHTML = '<p class="dds-csvfile">' + esc2(fileName ? fileName + ' · ' : '') + n + ' ' + o.noun + (n === 1 ? '' : 's') + ' in the file</p>'
          + '<div class="dds-csvmap"><table><thead><tr><th scope="col">In your file</th><th scope="col">First row</th><th scope="col">Goes to</th></tr></thead><tbody>' + trs + '</tbody></table></div>'
          + (o.existing ? '<fieldset class="dds-csvexist"><legend>' + esc2(o.existing.legend) + '</legend>'
            + '<label><input type="radio" name="dds-csvex" value="update" checked> ' + esc2(o.existing.update) + '</label>'
            + '<label><input type="radio" name="dds-csvex" value="skip"> ' + esc2(o.existing.skip) + '</label></fieldset>' : '')
          + (left ? '<p class="dds-csvmax">' + n + ' in the file. This brings in the first ' + IMPORT_MAX + ' now; run it again for the other ' + left + '.</p>' : '')
          + '<div class="dds-csvact"><button type="button" class="btn dds-csvmatch">Import ' + Math.min(n, IMPORT_MAX) + '</button><span class="muted dds-csvwhy" role="status" aria-live="polite"></span></div>';
        prev.querySelectorAll('select[data-col]').forEach(function (s) { s.addEventListener('change', function () { s.closest('tr').classList.toggle('off', !s.value); }); });
        prev.querySelector('.dds-csvmatch').addEventListener('click', function () {
          var keys = rows[0].map(function (_, i) { var s = prev.querySelector('select[data-col="' + i + '"]'); return s && s.value ? s.value : null; });
          var why = o.ready(keys); if (why) { prev.querySelector('.dds-csvwhy').textContent = why; return; }
          var ex = prev.querySelector('input[name="dds-csvex"]:checked');
          preview(rows, keys, { onExisting: ex ? ex.value : 'skip', fileName: fileName, go: true });
        });
        var fs = prev.querySelector('select[data-col]'); if (fs) fs.focus();
      }
      function preview(rows, keys, how) {
          var why = o.ready(keys); if (why) { prev.innerHTML = '<p class="muted"></p>'; prev.firstChild.textContent = why; return; }
          // counted before the cut: an 800-row file said "500 found", finished "500 imported" and never named the other 300
          var all = rows.slice(1).map(function (r) { return o.toItem(csvObject(keys, r), run.exact); }).filter(Boolean);
          var items = all.slice(0, IMPORT_MAX), left = all.length - items.length;
          if (!items.length) { prev.innerHTML = '<p class="muted">None of the rows had what an import needs.</p>'; return; }
          var many = function (n) { return n + ' ' + o.noun + (n === 1 ? '' : 's'); };
          prev.innerHTML = '<p class="muted" style="margin:10px 0 6px"></p><button type="button" class="btn dds-csvgo"></button> <span class="muted dds-csvlive" role="status" aria-live="polite"></span>';
          prev.querySelector('p').textContent = (left ? many(all.length) + ' in the file — this imports the first ' + IMPORT_MAX + '. Put the other ' + left + ' in a second file and import that. First few: ' : many(items.length) + ' found — first few: ')
            + items.slice(0, 3).map(o.label).join(', ') + (items.length > 3 ? '…' : '');
          var go = prev.querySelector('.dds-csvgo'), live = prev.querySelector('.dds-csvlive');
          go.textContent = 'Import ' + items.length;
          go.addEventListener('click', function () {
            if (run.running || run.stop) return;
            run.running = true; go.disabled = true; file.disabled = true; closer.textContent = 'Stop';   // no second file under a running one
            var counts = { added: 0, updated: 0, existed: 0, skipped: 0, failed: 0 }, done = 0, i = 0, ctx = { onExisting: how.onExisting || 'skip', importId: null, fileName: how.fileName || '' };
            function finish(stopped) {
              run.running = false;
              if (host.__ddsImport === run) { host.__ddsImport = null; host.innerHTML = ''; }
              var msg = (stopped ? 'Stopped after ' + done + ' of ' + items.length + ' — ' : '') + o.summary(counts)
                + (left && !stopped ? ' ' + left + ' more in the file weren’t imported — put them in a second file.' : '');
              if (window.ddsToast) window.ddsToast(msg, counts.failed ? 'err' : 'ok');
              if (o.done) o.done(counts, ctx);
            }
            function next() {
              if (run.stop) { finish(true); return; }
              if (i >= items.length) { finish(false); return; }
              var chunk = items.slice(i, i + 5); i += 5;
              Promise.all(chunk.map(function (it) { return Promise.resolve().then(function () { return o.send(it, ctx); }).catch(function () { return 'failed'; }).then(function (k) { counts[k in counts ? k : 'failed']++; done++; }); }))
                .then(function () { go.textContent = 'Importing ' + Math.min(done, items.length) + '/' + items.length + '…'; live.textContent = 'Imported ' + done + ' of ' + items.length; next(); });
            }
            // item 122: the whole file in one request. It can't be stopped halfway, so Close waits for it;
            // what went in is said when it lands, and Undo takes it back for a day
            if (o.sendAll) {
              closer.disabled = true; closer.textContent = 'Close';
              go.textContent = 'Importing ' + items.length + '…'; live.textContent = 'Importing ' + many(items.length) + ' in one go…';
              Promise.resolve().then(function () { return o.sendAll(items, ctx); }).catch(function () { return null; }).then(function (got) {
                if (got && typeof got === 'object') { for (var k in counts) counts[k] = Number(got[k]) || 0; } else counts.failed = items.length;
                done = items.length; finish(false);
              });
              return;
            }
            // item 86: a page that keeps imports starts one first (its id rides on every row, for Undo)
            Promise.resolve(o.start ? o.start({ onExisting: ctx.onExisting, fileName: how.fileName || '' }) : null).then(function (id) { ctx.importId = id || null; }, function () { ctx.importId = null; }).then(next);
          });
          if (how.go) go.click();   // the matching step's Import button already said go
      }
    }
    // ── batch C (final pass, Nov 8) ──
    // where focus goes back to: the button a page names (shown on screen), else whatever had focus —
    // never <body> (Safari leaves a clicked button unfocused)
    function pickBack(named, active) {
      var n = typeof named === 'string' ? document.querySelector(named) : named;
      if (n && n.getClientRects && n.getClientRects().length) return n;
      return (active && active !== document.body && active !== document.documentElement) ? active : null;
    }
    // keep a dropdown on screen: on a phone the Columns and Views menus ran off the right edge
    function fit(m) {
      try {
        m.style.transform = ''; var r = m.getBoundingClientRect(), vw = document.documentElement.clientWidth, pad = 8, dx = 0;
        if (r.right > vw - pad) dx = (vw - pad) - r.right;
        if (r.left + dx < pad) dx = pad - r.left;
        if (dx) m.style.transform = 'translateX(' + Math.round(dx) + 'px)';
      } catch (_) { /* */ }
    }
    // a confirm that asks in place: the button steps aside for "the question · [Yes, …] [Cancel]".
    // The newer pages ask this way (never a pop-up). Focus lands on Cancel, the safe answer.
    function confirmIn(anchor, o) {
      style(); o = o || {};
      return new Promise(function (resolve) {
        if (!anchor || !anchor.parentNode) { resolve(false); return; }
        var id = 'ddsCq' + Math.random().toString(36).slice(2, 8);
        var box = document.createElement('span'); box.className = 'dds-confirm'; box.setAttribute('role', 'group'); box.setAttribute('aria-labelledby', id);
        box.innerHTML = '<span class="q"></span><button type="button" class="go"></button><button type="button" class="no">Cancel</button>';
        box.querySelector('.q').id = id; box.querySelector('.q').textContent = o.text || 'Are you sure?';
        box.querySelector('.go').textContent = o.yes || 'Yes';
        box.querySelector('.go').setAttribute('aria-describedby', id); box.querySelector('.no').setAttribute('aria-describedby', id);
        anchor.hidden = true; anchor.parentNode.insertBefore(box, anchor.nextSibling);
        var done = false;
        function finish(v) {
          if (done) return; done = true;
          // builder item 201: focus goes back to the button that asked, after Yes as well as
          // Cancel. Removing the box took the focused Yes with it, so focus fell to the page's top
          // (Safari doesn't focus a clicked button at all, so this never asks where focus was).
          if (box.isConnected) box.remove();
          anchor.hidden = false; resolve(v);
          if (anchor.isConnected && anchor.focus) try { anchor.focus(); } catch (_) { /* */ }
        }
        box.querySelector('.go').addEventListener('click', function () { finish(true); });
        box.querySelector('.no').addEventListener('click', function () { finish(false); });
        box.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
        box.querySelector('.no').focus();
      });
    }
    // ── builder item 75 + sales item 90: a question that takes an answer, asked in place the way
    //    confirmIn asks: "the question · [answer] · [Yes, …] [Cancel]". o.field (or o.fields, for
    //    more than one) = { kind: 'select'|'date'|'text', label, options: [[value, label]], value,
    //    placeholder, required, need }. Resolves the answer (an array of them for o.fields; '' for
    //    an optional one left empty), or null for Cancel or Escape. Focus starts in the first answer.
    function askIn(anchor, o) {
      style(); o = o || {};
      var specs = o.fields || [o.field || {}];
      return new Promise(function (resolve) {
        if (!anchor || !anchor.parentNode) { resolve(null); return; }
        var id = 'ddsAq' + Math.random().toString(36).slice(2, 8);
        var box = document.createElement('span'); box.className = 'dds-confirm dds-askin'; box.setAttribute('role', 'group'); box.setAttribute('aria-labelledby', id);
        box.innerHTML = '<span class="q"></span>';
        box.querySelector('.q').id = id; box.querySelector('.q').textContent = o.text || '';
        var inputs = specs.map(function (f) {
          var el;
          if (f.kind === 'select') {
            el = document.createElement('select');
            el.innerHTML = (f.placeholder ? '<option value="">' + esc2(f.placeholder) + '</option>' : '') + (f.options || []).map(function (op) { return '<option value="' + esc2(op[0]) + '">' + esc2(op[1]) + '</option>'; }).join('');
          } else {
            el = document.createElement('input'); el.type = f.kind === 'date' ? 'date' : 'text';
            if (f.kind !== 'date') { el.maxLength = f.max || 200; el.autocomplete = 'off'; }
            if (f.placeholder) el.placeholder = f.placeholder;
          }
          if (f.value != null) el.value = f.value;
          el.setAttribute('aria-label', f.label || o.text || '');
          box.appendChild(el);
          return el;
        });
        var go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.textContent = o.yes || 'Yes';
        var no = document.createElement('button'); no.type = 'button'; no.className = 'no'; no.textContent = 'Cancel';
        var why = document.createElement('span'); why.className = 'why'; why.setAttribute('role', 'status');
        box.appendChild(go); box.appendChild(no); box.appendChild(why);
        go.setAttribute('aria-describedby', id); no.setAttribute('aria-describedby', id);
        anchor.hidden = true; anchor.parentNode.insertBefore(box, anchor.nextSibling);
        var done = false, half = null;
        // Builder item 992: the date rule in shell-kit.js empties a box left on half a date, or on a year of three digits.
        // This hears of it first, so the answer isn't sent without its date. Two digits mean this century there.
        box.addEventListener('focusout', function (e) {
          var t = e.target;
          if (t.type === 'date') half = t.validity.badInput || /^0(?!0[1-9])/.test(t.value) ? t : null;
        });
        function finish(v) {
          if (done) return; done = true;
          if (box.isConnected) box.remove();
          anchor.hidden = false; resolve(v);
          // item 201: as confirmIn, after an answer as well as Cancel, so focus never falls to the page's top
          if (anchor.isConnected && anchor.focus) try { anchor.focus(); } catch (_) { /* */ }
        }
        go.addEventListener('click', function () {
          var vals = inputs.map(function (el) { return String(el.value || '').trim(); });
          if (half) { why.textContent = 'Type the whole date, with the year.'; half.focus(); return; }
          for (var i = 0; i < specs.length; i++) if (specs[i].required && !vals[i]) { why.textContent = specs[i].need || 'Fill this in first.'; inputs[i].focus(); return; }
          finish(o.fields ? vals : vals[0]);
        });
        no.addEventListener('click', function () { finish(null); });
        box.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') { e.preventDefault(); finish(null); }
          else if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') { e.preventDefault(); go.focus(); go.click(); }   // leaving the box finishes a typed date
        });
        inputs[0].focus();
      });
    }
    // ── sales item 90: a list's field filters as chips (lib/list_filters.ts is the server's copy of
    //    the rules). o = { value: { quiet, owes, nodeal, closing, added, via }, offer: the keys this
    //    list has, in order, counts: { key: n } (optional), vias: the "How they found you" picks,
    //    onChange(next) }. A chip is pressed or not; "Not contacted in" and "Found via" pick a value.
    var FCHIP_WORDS = { owes: 'Owes you money', nodeal: 'No deal yet', closing: 'Closing this month', added: 'Added this month' };
    function filterChips(host, o) {
      style(); o = o || {};
      if (!host) return;
      var v = o.value || {}, counts = o.counts || {};
      var n = function (k) { return counts[k] != null ? ' <span class="n">' + counts[k] + '</span>' : ''; };
      var h = '<div class="dds-fchips" role="group" aria-label="Filter this list">';
      (o.offer || []).forEach(function (k) {
        if (k === 'quiet') {
          h += '<label class="dds-fchip sel' + (v.quiet ? ' on' : '') + '"><span>Not contacted in</span><select data-fchip="quiet" aria-label="Not contacted in">'
            + '<option value="">any time</option>' + [30, 60, 90].map(function (d) { return '<option value="' + d + '"' + (v.quiet === d ? ' selected' : '') + '>' + d + ' days</option>'; }).join('') + '</select></label>';
        } else if (k === 'via') {
          h += '<label class="dds-fchip sel' + (v.via ? ' on' : '') + '"><span>Found via</span><select data-fchip="via" aria-label="How they found you">'
            + '<option value="">anywhere</option>' + (o.vias || []).map(function (x) { return '<option value="' + esc2(x) + '"' + (v.via === x ? ' selected' : '') + '>' + esc2(x) + '</option>'; }).join('') + '</select></label>';
        } else if (FCHIP_WORDS[k]) {
          h += '<button type="button" class="dds-fchip" data-fchip="' + k + '" aria-pressed="' + (v[k] ? 'true' : 'false') + '">' + esc2(FCHIP_WORDS[k]) + n(k) + '</button>';
        }
      });
      var any = Object.keys(v).some(function (k) { return !!v[k]; });
      if (any) h += '<button type="button" class="dds-fclear" data-fchip="clear">Clear filters</button>';
      host.innerHTML = h + '</div>';
      function next(k, val) {
        var out = {}; Object.keys(v).forEach(function (x) { if (v[x]) out[x] = v[x]; });
        if (k === 'clear') out = {};
        else if (val) out[k] = val; else delete out[k];
        if (o.onChange) o.onChange(out, k);
      }
      host.querySelectorAll('button[data-fchip]').forEach(function (b) {
        b.addEventListener('click', function () { var k = b.getAttribute('data-fchip'); next(k, k === 'clear' ? null : !v[k]); });
      });
      host.querySelectorAll('select[data-fchip]').forEach(function (s) {
        s.addEventListener('change', function () { var k = s.getAttribute('data-fchip'); next(k, k === 'quiet' ? (Number(s.value) || 0) : s.value); });
      });
    }
    // a bulk change's message with its Undo (the Undo runs once; a second press does nothing)
    function undoToast(msg, undo, kind) {
      if (!window.ddsToast) return null;
      var used = false;
      return window.ddsToast(msg, kind || 'ok', { label: 'Undo', onClick: function () { if (used) return; used = true; Promise.resolve().then(undo).catch(function () { window.ddsToast('That couldn’t be undone just now.', 'err'); }); } });
    }
    // one polite announcer for the whole page ("3 selected")
    function announce(text) {
      style();
      var n = document.getElementById('dds-sr-status');
      if (!n) { n = document.createElement('div'); n.id = 'dds-sr-status'; n.className = 'dds-sr'; n.setAttribute('role', 'status'); n.setAttribute('aria-live', 'polite'); document.body.appendChild(n); }
      n.textContent = ''; setTimeout(function () { n.textContent = String(text || ''); }, 30);
    }
    // whole-cell picking: the cell around a row's checkbox toggles it (17px was hard to hit on
    // a phone), and the new count is announced — the pages' own change handlers do the rest
    document.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      var cell = t.closest('td.pick,th.pick'); if (!cell || t.closest('input')) return;
      var box = cell.querySelector('input[type=checkbox]'); if (box && !box.disabled) box.click();
    });
    document.addEventListener('change', function (e) {
      var t = e.target; if (!t || !t.matches || !t.matches('td.pick input[type=checkbox],th.pick input[type=checkbox]')) return;
      setTimeout(function () { var b = document.querySelector('.dds-bulk b'); announce(b ? b.textContent : 'None selected'); }, 60);
    });
    // ── tags (sales item 89): a box that turns what you type into chips. Enter or a comma adds
    //    one, ✕ or Backspace in an empty box takes one off. Lower-case words, each once, at
    //    most twelve (lib/contact_fields.ts normalizeTags is the server's copy of the rule).
    function cleanTag(t) { return String(t == null ? '' : t).replace(/[,;#]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).toLowerCase(); }
    function tagInput(host, initial, o) {
      style(); o = o || {};
      var tags = [];
      host.classList.add('dds-tags');
      host.innerHTML = '<span class="chips"></span><input type="text" autocomplete="off" maxlength="60">';
      var box = host.querySelector('.chips'), inp = host.querySelector('input');
      if (o.id) inp.id = o.id;
      inp.placeholder = o.placeholder || 'Add a tag…';
      if (o.label) inp.setAttribute('aria-label', o.label);
      function paint() {
        box.innerHTML = tags.map(function (t, i) { return '<span class="chip">' + esc2(t) + '<button type="button" data-i="' + i + '" aria-label="Remove the tag ' + esc2(t) + '">✕</button></span>'; }).join('');
      }
      function add(v) {
        String(v || '').split(/[,;\n]/).forEach(function (p) { var t = cleanTag(p); if (t && tags.indexOf(t) < 0 && tags.length < 12) tags.push(t); });
        paint();
      }
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ',') { if (inp.value.trim()) { e.preventDefault(); add(inp.value); inp.value = ''; } else if (e.key === ',') e.preventDefault(); }
        else if (e.key === 'Backspace' && !inp.value && tags.length) { tags.pop(); paint(); }
      });
      // no chip on blur: the box would grow under a finger on its way to Save, and the tap would miss.
      // What is still typed is taken when the form saves (get, below).
      host.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('button[data-i]') : null;
        if (b) { tags.splice(Number(b.getAttribute('data-i')), 1); paint(); inp.focus(); return; }
        if (e.target === host || e.target === box) inp.focus();
      });
      add((initial || []).join(','));
      // what is still being typed counts too, so Save never drops it
      return { get: function () { if (inp.value.trim()) { add(inp.value); inp.value = ''; } return tags.slice(); }, set: function (list) { tags = []; add((list || []).join(',')); }, input: inp };
    }
    // ── charts on a list, and a printable list (sales item 105) ──────────────
    // charts(panels, foot) returns a chart card's insides, one plain bar list per
    // panel: panels = [{ title, rows: [{ label, n, extra, none }], unit: ['deal',
    // 'deals'], extra: true, empty }]. A bar is as long as its count against the
    // panel's longest row; the count is written beside it (then `extra`, a stage's
    // value), so no figure rests on a bar alone. Rows of nothing are left out; a
    // `none` row ("Not recorded") is grey. shell.css styles it (.dds-charts).
    function charts(panels, foot) {
      var h = '<h2 class="dc-h">Charts</h2><div class="dc-grid">';
      (panels || []).forEach(function (p) {
        var rows = (p.rows || []).filter(function (r) { return r && r.n > 0; });
        var max = 0, all = 0; rows.forEach(function (r) { max = Math.max(max, r.n); all += r.n; });
        var unit = p.unit || ['', ''];
        h += '<div class="dc-panel"><h3>' + esc2(p.title) + '</h3>';
        if (!rows.length) { h += '<p class="dc-none">' + esc2(p.empty || 'Nothing to count in this view.') + '</p></div>'; return; }
        h += '<ul class="dc-bars' + (p.extra ? ' has-v' : '') + '">' + rows.map(function (r) {
          var word = r.n === 1 ? unit[0] : unit[1];
          var tip = r.label + ': ' + r.n + (word ? ' ' + word : '') + (r.extra ? ', ' + r.extra : '') + ' · ' + Math.round(r.n / all * 100) + '% of this view';
          return '<li class="dc-row' + (r.none ? ' none' : '') + '" data-tip="' + esc2(tip) + '"><span class="dc-l">' + esc2(r.label) + '</span>'
            + '<span class="dc-track" aria-hidden="true"><span class="dc-fill" style="width:' + Math.max(2, Math.round(r.n / max * 100)) + '%"></span></span>'
            + '<span class="dc-n">' + r.n + (word ? '<span class="sr-only"> ' + esc2(word) + '</span>' : '') + '</span>'
            + (p.extra ? '<span class="dc-v">' + esc2(r.extra || '') + '</span>' : '') + '</li>';
        }).join('') + '</ul></div>';
      });
      return h + '</div>' + (foot ? '<p class="dc-foot">' + esc2(foot) + '</p>' : '');
    }
    // pointing at a row (or touching it) shows its count and its share of the view
    var TIP = null;
    function chartTips(host) {
      if (!host || host.__ddsTips) return; host.__ddsTips = true;
      function hide() { if (TIP) TIP.hidden = true; }
      host.addEventListener('pointerover', function (e) {
        var row = e.target && e.target.closest ? e.target.closest('.dc-row[data-tip]') : null;
        if (!row) { hide(); return; }
        if (!TIP) { TIP = document.createElement('div'); TIP.className = 'dc-tip'; TIP.setAttribute('aria-hidden', 'true'); document.body.appendChild(TIP); }
        var bar = (row.querySelector('.dc-fill') || row).getBoundingClientRect(), r = row.getBoundingClientRect();
        TIP.textContent = row.getAttribute('data-tip'); TIP.hidden = false;
        var half = TIP.offsetWidth / 2 + 8, above = r.top > TIP.offsetHeight + 16;
        TIP.style.left = Math.min(Math.max(bar.right, half), window.innerWidth - half) + 'px';
        TIP.style.top = (above ? r.top : r.bottom + TIP.offsetHeight + 16) + 'px';   // under the row when it sits at the top of the screen
      });
      host.addEventListener('pointerleave', hide);
      window.addEventListener('scroll', hide, { passive: true });
    }
    // printList(o) prints exactly the rows in view as a plain table:
    // o = { title, sub, cols: [{ label, num }], rows: [[cell, …]] }. While it prints,
    // shell.css shows only #ddsPrint (body[data-print=list]); then the page is back.
    function printList(o) {
      var old = document.getElementById('ddsPrint'); if (old) old.remove();
      var cols = o.cols || [], d = document.createElement('div'); d.id = 'ddsPrint';
      var num = function (i) { return cols[i] && cols[i].num ? ' class="num"' : ''; };
      d.innerHTML = '<h1>' + esc2(o.title) + '</h1>' + (o.sub ? '<p class="pl-sub">' + esc2(o.sub) + '</p>' : '')
        + '<table><thead><tr>' + cols.map(function (c, i) { return '<th scope="col"' + num(i) + '>' + esc2(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>'
        + (o.rows || []).map(function (r) { return '<tr>' + r.map(function (v, i) { return '<td' + num(i) + '>' + esc2(v) + '</td>'; }).join('') + '</tr>'; }).join('')
        + '</tbody></table><p class="pl-foot">Printed from Studio OS</p>';
      document.body.appendChild(d);
      document.body.setAttribute('data-print', 'list');
      var done = false;
      function back() {
        if (done) return; done = true;
        document.body.removeAttribute('data-print'); d.remove();
        window.removeEventListener('afterprint', back); document.removeEventListener('pointerdown', back, true); document.removeEventListener('keydown', back, true);
      }
      window.addEventListener('afterprint', back);
      window.print();
      // a browser that never says the print is done gets the page back on the next tap or key
      setTimeout(function () { if (!done) { document.addEventListener('pointerdown', back, true); document.addEventListener('keydown', back, true); } }, 0);
    }
    // ── Sales item 213 (Nov 22 2026 review): Download beside Print. downloadList(o) makes a CSV of
    // the same o printList prints ({ title, cols, rows }); downloadTables(el, title) of each table a
    // report draws, as it is on screen. A cell that starts like a formula gets a leading apostrophe
    // (the server's lib/zip_csv.ts csvCell); a byte-order mark lets Excel read accents. ──
    function csvCell(v) { var t = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(t) && !/^-\d+(\.\d+)?$/.test(t)) t = "'" + t; return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
    function csvText(rows) { return '\ufeff' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }
    function csvName(title) {
      var d = new Date(), day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      return (String(title || 'list').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'list') + '-' + day + '.csv';
    }
    function saveCsv(title, rows) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
      a.download = csvName(title); a.hidden = true; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
      return a.download;
    }
    function downloadList(o) {
      var cols = (o && o.cols) || [];
      return saveCsv(o && o.title, [cols.map(function (c) { return c && c.label != null ? c.label : c; })].concat((o && o.rows) || []));
    }
    function downloadTables(el, title) {
      var out = [], cell = function (c) { return String(c.textContent || '').replace(/\s+/g, ' ').trim(); };
      (el ? Array.prototype.slice.call(el.querySelectorAll('table')) : []).forEach(function (t, i) {
        if (i) out.push([]);
        var cap = t.querySelector('caption'); if (cap && cell(cap)) out.push([cell(cap)]);
        Array.prototype.forEach.call(t.querySelectorAll('tr'), function (tr) { var r = Array.prototype.map.call(tr.querySelectorAll('th,td'), cell); if (r.length) out.push(r); });
      });
      return out.length ? saveCsv(title, out) : '';
    }
    return { use: function (fn) { REQ = fn; }, views: views, saveViews: saveViews, ask: ask, columnsMenu: columnsMenu, sendTo: sendTo, parseCsv: parseCsv, importPanel: importPanel, style: style, fit: fit, confirmIn: confirmIn, askIn: askIn, filterChips: filterChips, undoToast: undoToast, announce: announce, tagInput: tagInput, cleanTag: cleanTag, charts: charts, chartTips: chartTips, printList: printList, downloadList: downloadList, downloadTables: downloadTables, csvText: csvText };
  })();

  // ── Correct or remove a line you logged (sales item 186, Nov 22 2026 review) ──────────
  //    One editor for the deal page's history and the record's timeline: what it was (call,
  //    email, meeting, note), the words and the day, then Save, Cancel or Remove. A removed line
  //    stays in Recently deleted for 30 days and Undo brings it straight back. PATCH /sales/logs/:id.
  //    o = { send(path, method, body) → Promise<{ ok, status, body }>, saved(), removed(), cancel() } ──
  window.ddsLogEdit = (function () {
    var KINDS = [['call', 'Call'], ['email', 'Email'], ['meeting', 'Meeting'], ['note', 'Note']];
    var CSS = '.dds-le{display:grid;gap:8px;margin:8px 0;padding:10px;border:1px solid var(--line,#e3e0d8);border-radius:10px;background:var(--card,#fff)}'
      + '.dds-le-k{display:flex;flex-wrap:wrap;gap:6px}.dds-le button{min-height:44px;min-width:44px;padding:0 14px;border-radius:8px;border:1px solid var(--line,#d9d5cc);background:transparent;color:inherit;font:inherit;cursor:pointer}'
      + '.dds-le-k button[aria-pressed=true]{background:var(--ink,#1f1d1a);color:var(--bg,#fff);border-color:transparent}'
      + '.dds-le textarea{min-height:72px;width:100%;box-sizing:border-box;font:inherit;padding:8px;border:1px solid var(--line,#d9d5cc);border-radius:8px}'
      + '.dds-le input[type=date]{min-height:44px;font:inherit;padding:0 8px;border:1px solid var(--line,#d9d5cc);border-radius:8px;max-width:200px}'
      + '.dds-le-a{display:flex;flex-wrap:wrap;gap:8px}.dds-le .le-save{background:var(--ink,#1f1d1a);color:var(--bg,#fff);border-color:transparent}.dds-le .le-rm{margin-left:auto;color:var(--bad,#a3423a)}';
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function day(iso) { var t = Date.parse(iso || ''); if (!isFinite(t)) return ''; var d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function say(m, bad, action) { try { if (window.ddsToast) window.ddsToast(m, bad ? 'err' : 'ok', action); } catch (_) { /* a toast is never worth an error */ } }
    function msg(r, fallback) { return (r && r.body && (r.body.message || (r.body.error && r.body.error.message))) || fallback; }
    function open(host, log, o) {
      if (!host || !log || !log.id) return;
      if (!document.getElementById('dds-le-css')) { var st = document.createElement('style'); st.id = 'dds-le-css'; st.textContent = CSS; document.head.appendChild(st); }
      var kind = KINDS.some(function (k) { return k[0] === log.kind; }) ? log.kind : 'note', was = day(log.at);
      var f = document.createElement('form'); f.className = 'dds-le'; f.setAttribute('aria-label', 'Change this line');
      f.innerHTML = '<div class="dds-le-k" role="group" aria-label="What it was">' + KINDS.map(function (k) { return '<button type="button" data-le-k="' + k[0] + '" aria-pressed="' + (k[0] === kind) + '">' + k[1] + '</button>'; }).join('') + '</div>'
        + '<label class="sr-only" for="le-body-' + esc(log.id) + '">What was said</label><textarea id="le-body-' + esc(log.id) + '" maxlength="2000" placeholder="What was said">' + esc(log.body || '') + '</textarea>'
        + '<label class="sr-only" for="le-day-' + esc(log.id) + '">The day it happened</label><input type="date" id="le-day-' + esc(log.id) + '" value="' + esc(was) + '">'
        + '<div class="dds-le-a"><button type="submit" class="le-save">Save</button><button type="button" class="le-x">Cancel</button><button type="button" class="le-rm">Remove</button></div>';
      host.innerHTML = ''; host.appendChild(f);
      var ta = f.querySelector('textarea'); ta.focus();
      f.querySelectorAll('[data-le-k]').forEach(function (b) { b.addEventListener('click', function () { kind = b.getAttribute('data-le-k'); f.querySelectorAll('[data-le-k]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); }); });
      f.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); if (o.cancel) o.cancel(); } });
      f.querySelector('.le-x').addEventListener('click', function () { if (o.cancel) o.cancel(); });
      var busy = function (on) { f.querySelectorAll('button,textarea,input').forEach(function (x) { x.disabled = on; }); };
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var words = ta.value.trim(), d = f.querySelector('input[type=date]').value;
        if (kind === 'note' && !words) { say('A note needs a few words.', true); ta.focus(); return; }
        var body = { kind: kind, body: words };
        if (d && d !== was) body.occurred_at = d;   // an unchanged day keeps the time it was logged at
        busy(true);
        Promise.resolve(o.send('/sales/logs/' + encodeURIComponent(log.id), 'PATCH', body)).then(function (r) {
          if (!r || !r.ok) { busy(false); say(msg(r, 'That didn’t save. Try again in a moment.'), true); return; }
          say('Saved. The line says it was edited.');
          if (o.saved) o.saved();
        }, function () { busy(false); say('That didn’t save. Try again in a moment.', true); });
      });
      f.querySelector('.le-rm').addEventListener('click', function () {
        busy(true);
        Promise.resolve(o.send('/sales/logs/' + encodeURIComponent(log.id), 'PATCH', { remove: true })).then(function (r) {
          if (!r || !r.ok) { busy(false); say(msg(r, 'That couldn’t be removed just now.'), true); return; }
          if (o.removed) o.removed();
          say('Removed. It stays in Recently deleted for 30 days.', false, { label: 'Undo', onClick: function () {
            Promise.resolve(o.send('/sales/logs/' + encodeURIComponent(log.id), 'PATCH', { restore: true })).then(function (u) {
              if (!u || !u.ok) { say(msg(u, 'That couldn’t be put back just now.'), true); return; }
              say('Put back.'); if (o.saved) o.saved();
            }, function () { say('That couldn’t be put back just now.', true); });
          } });
        }, function () { busy(false); say('That couldn’t be removed just now.', true); });
      });
    }
    return { open: open };
  })();

  // ── The Email box (sales item 80, Nov 2026; drawn in Figma 264:1136, 264:1604 and 265:1452):
  //    email one person from their record or their deal, with or without a project. GET
  //    /sales/email says who it goes to (the address on file, never one typed here), who it goes
  //    out as and where a reply comes back, so a missing or stopped address is said before a word
  //    is written; POST /sales/email sends it and keeps it on their timeline. One box, two homes:
  //    the record's composer and Pipeline's deal card. The page hands over its own request
  //    function (the record asks the studio's own site, even from inside a client). ──
  window.ddsEmailBox = (function () {
    var INFO = {}, SR = null, styled = false, seq = 0;
    var NOT_YET = 'Email from here arrives with an update that’s on its way. Try again a little later.';
    var MAIL = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6 8.5-6"/></svg>';
    function esc3(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function first(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }
    function initials(n) { var w = String(n || '').trim().split(/\s+/).filter(Boolean); return (Array.from(w[0] || '?')[0] + (w.length > 1 ? Array.from(w[w.length - 1])[0] : '')).toUpperCase(); }
    function key(ids) { var k = ['deal_id', 'contact_id', 'client_id']; for (var i = 0; i < k.length; i++) if (ids && ids[k[i]]) return k[i] + '=' + encodeURIComponent(ids[k[i]]); return ''; }
    function style() {
      if (styled) return; styled = true;
      var st = document.createElement('style');
      st.textContent = '.dm{display:flex;flex-direction:column;gap:10px;margin:0}'
        + '.dm-r{display:flex;align-items:center;gap:12px;min-width:0}.dm-l{flex:0 0 56px;font-size:13px;color:var(--soft,#5c5468)}'
        + '.dm-to{display:inline-flex;align-items:center;gap:8px;min-width:0;max-width:100%;padding:4px 14px 4px 4px;border-radius:999px;background:var(--p-soft,#efe9fa);font-size:14px;color:var(--ink,#1b1525)}'
        + '.dm-to b{font-weight:600;white-space:nowrap}.dm-a{color:var(--soft,#5c5468);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}'
        + '.dm-av{flex:0 0 auto;width:26px;height:26px;border-radius:50%;display:inline-grid;place-items:center;font-size:11px;font-weight:700;letter-spacing:.02em;background:var(--p,#5b3fa0);color:#fff}'
        + '.dm-s{flex:1;min-width:0;font:inherit;font-size:14.5px;padding:9px 12px;min-height:40px;box-sizing:border-box;border:1px solid var(--line,#e6e1ee);border-radius:10px;background:var(--card,#fff);color:var(--ink,#1b1525)}'
        + '.dm-b{display:block;width:100%;box-sizing:border-box;min-height:150px;resize:vertical;font:inherit;font-size:14.5px;line-height:1.5;padding:12px 14px;border:1px solid var(--line,#e6e1ee);border-radius:12px;background:var(--card,#fff);color:var(--ink,#1b1525)}'
        + '.dm-sr{align-self:flex-start;max-width:100%;font:inherit;font-size:13px;color:var(--ink,#1b1525);background:var(--card,#fff);border:1px solid var(--line,#e6e1ee);border-radius:999px;padding:6px 12px;min-height:32px;cursor:pointer}'
        + '.dm-t{display:flex;align-items:center;gap:8px 10px;flex-wrap:wrap;min-width:0}.dm-t .dm-sr{align-self:auto}'
        + '.dm-f{display:flex;align-items:center;gap:10px 14px;flex-wrap:wrap}'
        + '.dm-n{flex:1 1 220px;margin:0;display:flex;gap:8px;align-items:flex-start;font-size:12.5px;line-height:1.45;color:var(--soft,#5c5468)}.dm-n svg{flex:0 0 auto;margin-top:1px}.dm-n span{overflow-wrap:anywhere}'
        + '.dm-go{font:inherit;font-size:14px;font-weight:600;border:0;border-radius:999px;padding:10px 22px;min-height:40px;background:var(--p,#5b3fa0);color:#fff;cursor:pointer;margin-left:auto}.dm-go:disabled{opacity:.65;cursor:default}'
        + '.dm-err{margin:0;font-size:13px;color:var(--bad,#a3423a)}.dm-err:empty{display:none}.dm-hint{margin:0;font-size:12.5px;color:var(--soft,#5c5468)}'
        + '.dm-say{margin:0;font-size:13.5px;line-height:1.5;color:var(--soft,#5c5468)}.dm-say button{font:inherit;font-size:13px;font-weight:600;margin-left:6px;border:1px solid var(--line,#e6e1ee);border-radius:999px;padding:4px 12px;min-height:32px;background:var(--card,#fff);color:var(--ink,#1b1525);cursor:pointer}'
        // white on the dark theme's light purple reads 2.3:1: dark text on the filled parts
        + '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .dm-go,:root:not([data-theme="light"]) .dm-av{color:#171320}}'
        + ':root[data-theme="dark"] .dm-go,:root[data-theme="dark"] .dm-av{color:#171320}'
        // a phone: 16px type, so focusing a field never zooms the page, and finger-sized controls
        + '@media (max-width:767px){.dm-s,.dm-b{font-size:16px}.dm-s,.dm-sr,.dm-go,.dm-say button{min-height:44px}.dm-l{flex-basis:50px}.dm-go{flex:1 1 auto}}'
        + '@media (pointer:coarse){.dm-s,.dm-sr,.dm-go,.dm-say button{min-height:44px}}'
        // sales item 203: the files an email carries, as links
        + '.dm-fhint{margin:0;font-size:12.5px;color:var(--soft,#5c5468)}.dm-fhint[hidden]{display:none}'
        + '.dm-files{display:flex;flex-direction:column;gap:6px}.dm-files[hidden]{display:none}.dm-fr{display:flex;align-items:center;gap:8px;flex-wrap:wrap}'
        + '.dm-att{font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line,#e6e1ee);border-radius:999px;padding:6px 12px;min-height:32px;background:var(--card,#fff);color:var(--ink,#1b1525);cursor:pointer}.dm-att:disabled{opacity:.6;cursor:default}'
        + '.dm-fl{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}.dm-fl:empty{display:none}.dm-fl li{display:inline-flex;align-items:center;gap:6px;font-size:13px;padding:4px 6px 4px 12px;border-radius:999px;background:var(--p-soft,#efe9fa);color:var(--ink,#1b1525)}'
        + '.dm-fl button{font:inherit;font-size:15px;line-height:1;border:0;background:none;color:var(--soft,#5c5468);cursor:pointer;padding:2px 6px;border-radius:999px}'
        + '.dm-pick{border:1px solid var(--line,#e6e1ee);border-radius:12px;padding:8px;display:flex;flex-direction:column;gap:6px;max-height:260px;overflow:auto;background:var(--card,#fff)}.dm-pick[hidden]{display:none}'
        + '.dm-pick input{font:inherit;font-size:14px;padding:7px 10px;border:1px solid var(--line,#e6e1ee);border-radius:9px}.dm-pick ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}'
        + '.dm-pick li button{width:100%;text-align:left;font:inherit;font-size:13.5px;border:0;background:none;padding:8px 10px;border-radius:8px;cursor:pointer;color:var(--ink,#1b1525)}.dm-pick li button:hover{background:var(--p-soft,#efe9fa)}'
        + '.dm-pl{display:flex;flex-direction:column;gap:6px}.dm-ph{margin:4px 0 0;padding:0 10px;font-size:12.5px;font-weight:600;color:var(--soft,#5c5468)}.dm-whose{display:block;font-size:12.5px;color:var(--soft,#5c5468)}.dm-oth{align-self:flex-start}'   // sales item 391
        + '@media (pointer:coarse){.dm-att,.dm-pick li button,.dm-fl button{min-height:44px}}'
        // sales item 203: "Tell me when it's opened", off unless ticked
        + '.dm-track{display:inline-flex;align-items:center;gap:8px;align-self:flex-start;font-size:13.5px;color:var(--ink,#1b1525);cursor:pointer}.dm-track input{width:16px;height:16px;margin:0;accent-color:var(--p,#5b3fa0)}'
        + '@media (pointer:coarse){.dm-track{min-height:44px}}';
      document.head.appendChild(st);
    }
    // host: where the box draws. o: { req(path, method, body) → {ok, status, body}, ids: one of
    // {deal_id} {contact_id} {client_id}, idp: the field ids' start (idp+'Subject', idp+'Body'),
    // values: {subject, body} typed before, focus: put the caret in it once drawn, onSent(data, firstName),
    // tools(row, {body, subj, form, go}): a page's own controls beside the saved replies (sales item 94's Draft it for me) }
    function open(host, o) {
      style(); o = o || {};
      var req = o.req || function (p, m, b) { return window.ddsApi(p, { method: m, body: b }); };
      var k = key(o.ids), mine = String(++seq);
      host.setAttribute('data-dm', mine);
      var live = function () { return host.isConnected && host.getAttribute('data-dm') === mine; };
      if (!k) { host.innerHTML = '<p class="dm-say">Open their Customer details to email them.</p>'; return; }   // builder item 800: the page's name
      var c = INFO[k];
      if (c && c.r) { draw(c.r); return; }   // read before: drawn at once, so a redraw keeps what's typed
      if (!c) c = INFO[k] = { p: Promise.resolve(req('/sales/email?' + k)).then(function (r) { if (r && r.ok && r.body && r.body.data) c.r = r; else delete INFO[k]; return r; }, function () { delete INFO[k]; return { ok: false, status: 0, body: {} }; }) };
      host.innerHTML = '<p class="dm-say" role="status">Getting the email ready…</p>';
      c.p.then(function (r) { if (live()) draw(r); });
      function draw(r) {
        var d = r && r.body && r.body.data;
        if (!r || !r.ok || !d) {
          // pages go live before the server's update: an older server has no /sales/email yet
          if (r && r.status === 404 && !(r.body && r.body.message)) { host.innerHTML = '<p class="dm-say">' + esc3(NOT_YET) + '</p>'; return; }
          host.innerHTML = '<p class="dm-say">' + esc3((r && r.body && r.body.message) || (r && r.status === 0 ? 'You look offline. Try again when you’re back online.' : 'We couldn’t get the email ready just now.')) + '<button type="button" class="dm-retry">Try again</button></p>';
          host.querySelector('.dm-retry').onclick = function () { open(host, o); };
          return;
        }
        var to = d.to || {}, nm = to.name || to.email || 'them', fn = first(to.name) || nm;
        if (!to.email) { host.innerHTML = '<p class="dm-say">There’s no email address on file for ' + esc3(nm) + '. Add one on their details first.</p>'; return; }
        if (d.stopped) { host.innerHTML = '<p class="dm-say">' + esc3(d.stopped === 'complaint' ? fn + ' marked an earlier email as spam, so no more email goes to them from here.' : 'Email to ' + to.email + ' bounced, so it can’t be sent there. Check the address on their details.') + '</p>'; return; }
        var idp = o.idp || ('dm' + mine), v = o.values || {};
        var back = d.replies === 'inbox' ? 'Replies come to your Inbox' : 'Replies go to ' + (d.reply_to || 'your email');
        host.innerHTML = '<form class="dm" novalidate>'
          + '<div class="dm-r"><span class="dm-l">To</span><span class="dm-to"><span class="dm-av" aria-hidden="true">' + esc3(initials(to.name || to.email)) + '</span><b>' + esc3(to.name || to.email) + '</b>' + (to.name ? '<span class="dm-a">' + esc3(to.email) + '</span>' : '') + '</span></div>'
          + '<div class="dm-r"><label class="dm-l" for="' + idp + 'Subject">Subject</label><input id="' + idp + 'Subject" class="dm-s" type="text" maxlength="200" autocomplete="off" value="' + esc3(v.subject || '') + '"></div>'
          + '<textarea id="' + idp + 'Body" class="dm-b" rows="7" maxlength="8000" placeholder="Write your email…" aria-label="Your email to ' + esc3(fn) + '">' + esc3(v.body || '') + '</textarea>'
          + '<div class="dm-files"' + (d.files_max ? '' : ' hidden') + '><div class="dm-fr"><span class="dm-l">Files</span><button type="button" class="dm-att" data-att="files">From Files</button><button type="button" class="dm-att" data-att="computer">From your computer</button><input type="file" class="dm-in" multiple hidden accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf" aria-label="Files from your computer"></div>'
          + '<ul class="dm-fl" aria-label="Files this email carries"></ul><div class="dm-pick" hidden></div><p class="dm-fhint" hidden>Each file goes as a link in the email. A file from your computer goes into Files too.</p></div>'
          + (d.track_opens ? '<label class="dm-track"><input type="checkbox" class="dm-tr"> Tell me when it’s opened</label>' : '')   // sales item 203: off unless ticked
          + (d.unsubscribed ? '<p class="dm-hint">' + esc3(fn) + ' unsubscribed from your updates. An email you write to just them still reaches them.</p>' : '')
          + '<div class="dm-f"><p class="dm-n">' + MAIL + '<span>Sent as <b>' + esc3(d.as || 'your studio') + '</b>' + (d.from ? ' from ' + esc3(d.from) : '') + ' · ' + esc3(back) + '</span></p><button type="submit" class="dm-go">Send email</button></div>'
          + '<p class="dm-err" role="alert"></p></form>';
        var form = host.querySelector('form'), subj = form.querySelector('.dm-s'), body = form.querySelector('.dm-b'), go = form.querySelector('.dm-go'), errEl = form.querySelector('.dm-err');
        // sales item 203: files from Files or the computer, carried as links (the server checks each is this site's own)
        var files = [], maxFiles = Number(d.files_max) || 0, fl = form.querySelector('.dm-fl'), pick = form.querySelector('.dm-pick'), fin = form.querySelector('.dm-in');
        var kb = function (b) { b = Number(b) || 0; return b <= 0 ? '' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; };
        var theirFile = function (c) { return c + '’s file'; };   // sales item 391
        function paintFiles() {
          fl.innerHTML = files.map(function (f, i) { return '<li>' + esc3(f.name) + (kb(f.bytes) ? ' <span class="dm-a">' + kb(f.bytes) + '</span>' : '') + (f.customer ? ' <span class="dm-a">' + esc3(theirFile(f.customer)) + '</span>' : '') + '<button type="button" data-unfile="' + i + '" aria-label="Take ' + esc3(f.name) + ' off this email">×</button></li>'; }).join('');
          form.querySelector('.dm-fhint').hidden = !files.length;
          Array.prototype.forEach.call(fl.querySelectorAll('[data-unfile]'), function (b) { b.onclick = function () { files.splice(Number(b.getAttribute('data-unfile')), 1); paintFiles(); form.querySelector('[data-att="files"]').focus(); }; });
        }
        function addFile(f) {
          if (!f || !f.media_id) return;
          if (files.some(function (x) { return x.media_id === f.media_id; })) return;
          if (files.length >= maxFiles) { err('An email can carry ' + maxFiles + ' files at most.'); return; }
          files.push(f); paintFiles();
        }
        form.querySelector('[data-att="computer"]').onclick = function () { fin.click(); };
        fin.onchange = function () {
          var list = Array.prototype.slice.call(fin.files || []); fin.value = '';
          var btn = form.querySelector('[data-att="computer"]');
          var next = function () {
            var file = list.shift(); if (!file) { btn.disabled = false; btn.textContent = 'From your computer'; return; }
            if (files.length >= maxFiles) { err('An email can carry ' + maxFiles + ' files at most.'); btn.disabled = false; btn.textContent = 'From your computer'; return; }
            btn.disabled = true; btn.textContent = 'Adding ' + file.name + '…';
            // builder item 737 (review Dec 13, 21 #8): an upload that dropped mid-way rejected past the handler,
            // and the button stayed on "Adding …" for good. Every way out now says so and goes on to the next file.
            var said = false;
            var failed = function () { if (said) return; said = true; err('“' + file.name + '” couldn’t be added just now.'); next(); };
            Promise.resolve(req('/media/upload-url', 'POST', { mime: file.type || 'application/octet-stream', bytes: file.size, alt_text: file.name })).then(function (up) {
              var u = up && up.ok && up.body && up.body.data;
              if (!u || !u.upload_url || !u.media_id) { said = true; err((up && up.body && up.body.message) || ('“' + file.name + '” couldn’t be added just now.')); return next(); }
              return fetch(u.upload_url, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }).then(function (put) {
                if (!put.ok) return failed();
                // review of PR 706: if adding the file to the form throws, the button still moves on
                return Promise.resolve(req('/assets/' + u.media_id, 'PATCH', { name: file.name })).catch(function () {}).then(function () { said = true; try { addFile({ media_id: u.media_id, name: file.name, bytes: file.size }); } finally { next(); } });
              });
            }).catch(failed);
          };
          next();
        };
        form.querySelector('[data-att="files"]').onclick = function () {
          if (!pick.hidden) { pick.hidden = true; return; }
          pick.hidden = false; pick.innerHTML = '<p class="dm-say" role="status">Looking in Files…</p>';
          // sales item 391: whose each file is comes from the server, by who this email goes to. Theirs first, then the
          // studio's own; other customers' files wait behind a press, each naming its customer, and the send asks again
          Promise.resolve(req('/sales/email?' + k + '&files=1')).then(function (r) {
            var got = r && r.ok && r.body && r.body.data;
            if (!got || !Array.isArray(got.files)) { pick.innerHTML = '<p class="dm-say">Files couldn’t load just now.</p>'; return; }
            var all = got.files, showOthers = false, MOST = 40, whom = d.business || to.name || '';
            if (!all.length) { pick.innerHTML = '<p class="dm-say">Nothing in Files yet. Add one from your computer instead.</p>'; return; }
            pick.innerHTML = '<input type="search" placeholder="Find a file" aria-label="Find a file in Files"><div class="dm-pl"></div>';
            var q = pick.querySelector('input'), box = pick.querySelector('.dm-pl');
            var part = function (title, rows) {
              return rows.length ? '<p class="dm-ph">' + esc3(title) + '</p><ul>' + rows.slice(0, MOST).map(function (a) { return '<li><button type="button" data-pickfile="' + esc3(a.id) + '">' + esc3(a.name || 'A file') + (kb(a.bytes) ? ' · ' + kb(a.bytes) : '') + (a.customer ? '<span class="dm-whose">' + esc3(theirFile(a.customer)) + '</span>' : '') + '</button></li>'; }).join('') + '</ul>'
                + (rows.length > MOST ? '<p class="dm-say">' + MOST + ' of ' + rows.length + ' shown. Type part of a name to find the rest.</p>' : '') : '';
            };
            var draw = function () {
              var t = q.value.trim().toLowerCase();
              var hit = all.filter(function (a) { return !t || window.ddsFinds(a.name, t); });
              var of = function (w) { return hit.filter(function (a) { return a.whose === w; }); };
              var theirs = of('theirs'), ours = of('studio'), others = hit.filter(function (a) { return a.whose !== 'theirs' && a.whose !== 'studio'; });
              box.innerHTML = (part(whom ? whom + '’s files' : 'Their files', theirs) + part('Your own files', ours) || '<p class="dm-say">' + (t ? 'Nothing of theirs or yours by that name.' : 'No files of theirs or your own yet.') + '</p>')
                + (others.length ? '<button type="button" class="dm-att dm-oth" aria-expanded="' + showOthers + '">' + (showOthers ? 'Hide' : 'Show') + ' other customers’ files (' + others.length + ')</button>' + (showOthers ? part('Other customers’ files', others) : '') : '')
                + (got.more ? '<p class="dm-say">These are your newest files. Older ones aren’t shown here.</p>' : '');
              var oth = box.querySelector('.dm-oth');
              if (oth) oth.onclick = function () { showOthers = !showOthers; draw(); var o2 = box.querySelector('.dm-oth'); o2.focus({ preventScroll: true }); if (showOthers) pick.scrollTop += o2.getBoundingClientRect().top - pick.getBoundingClientRect().top - 8; };   // the files just shown, in view
              Array.prototype.forEach.call(box.querySelectorAll('[data-pickfile]'), function (b) { b.onclick = function () { var a = all.filter(function (x) { return x.id === b.getAttribute('data-pickfile'); })[0]; if (a) addFile({ media_id: a.id, name: a.name || 'A file', bytes: a.bytes, customer: a.customer || '' }); pick.hidden = true; form.querySelector('[data-att="files"]').focus(); }; });
            };
            q.addEventListener('input', draw); draw(); q.focus();
          }, function () { pick.innerHTML = '<p class="dm-say">Files couldn’t load just now.</p>'; });
        };
        // one row above the message for the saved replies and a page's own tools, made when either needs it
        var tools = null;
        function toolsRow() { if (!tools) { tools = document.createElement('div'); tools.className = 'dm-t'; body.parentNode.insertBefore(tools, body); } return tools; }
        if (o.tools) o.tools(toolsRow(), { body: body, subj: subj, form: form, go: go });
        // saved replies, when there are any (read once a page)
        if (!SR) SR = Promise.resolve(req('/service/saved-replies')).then(function (r) { return (r && r.ok && r.body && r.body.data && r.body.data.replies) || []; }, function () { return []; });
        SR.then(function (list) {
          if (!list.length || !body.isConnected || form.querySelector('.dm-sr')) return;
          var map = {}; list.forEach(function (x) { map[x.id] = x.body; });
          var sel = document.createElement('select'); sel.className = 'dm-sr'; sel.setAttribute('aria-label', 'Insert a saved reply');
          sel.innerHTML = '<option value="">Insert a saved reply…</option>' + list.map(function (x) { return '<option value="' + esc3(x.id) + '">' + esc3(x.title) + '</option>'; }).join('');
          // sales item 203: {first name} and {business} are filled in for the person it goes to (shell-kit.js ddsFillIn):
          // the server's first name, the person's ('' for a customer with no person on file, so "Hi,")
          sel.onchange = function () { var b = map[sel.value]; if (b) { if (window.ddsFillIn) b = window.ddsFillIn(b, typeof d.first_name === 'string' ? { first: d.first_name, business: d.business } : { name: to.name, business: d.business }); var cur = body.value; body.value = cur ? cur.replace(/\s*$/, '') + '\n\n' + b : b; body.dispatchEvent(new Event('input', { bubbles: true })); body.focus(); } sel.value = ''; };
          var row = toolsRow(); row.insertBefore(sel, row.firstChild);
        });
        function err(m) { errEl.textContent = m || ''; }
        function ready() { go.disabled = false; go.textContent = 'Send email'; }
        form.addEventListener('input', function () { if (errEl.textContent) err(''); });
        body.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });
        form.addEventListener('submit', function (e) { e.preventDefault(); send(); });
        if (o.focus) (subj.value ? body : subj).focus({ preventScroll: true });
        // sales item 391: the server names another customer's file; only this yes, to those files, sends it
        function askOthers(list) {
          var one = list.length === 1, n = function (f) { return '“' + (f.name || 'A file') + '”'; };
          var ask = window.ddsConfirm || (window.ddsKit && window.ddsKit.confirm);
          if (!ask) return Promise.resolve(false);
          return ask({ title: one ? 'This is ' + theirFile(list[0].customer) : 'These files are other customers’', text: (one ? n(list[0]) + ' would go to ' + (to.name || to.email) + '.' : list.map(function (f) { return n(f) + ' is ' + theirFile(f.customer) + '.'; }).join(' ')) + ' Send ' + (one ? 'it' : 'them') + ' anyway?', yes: 'Send ' + (one ? 'it' : 'them') + ' anyway', no: 'Don’t send' });
        }
        function send(okFiles) {
          if (go.disabled) return;
          var s = subj.value.trim(), b = body.value.trim();
          if (!s) { err('Give the email a subject.'); subj.focus(); return; }
          if (!b) { err('Write your message first.'); body.focus(); return; }
          go.disabled = true; go.textContent = 'Sending…'; err('');
          var payload = {}; for (var x in o.ids) if (o.ids[x]) payload[x] = o.ids[x];
          payload.subject = s; payload.body = b;
          if (files.length) payload.files = files.map(function (f) { return f.media_id; });   // sales item 203
          if (okFiles) payload.other_files_ok = okFiles;   // sales item 391: the files just said yes to
          var tr = form.querySelector('.dm-tr'); if (tr && tr.checked) payload.track = true;   // sales item 203: only when ticked
          Promise.resolve(req('/sales/email', 'POST', payload)).then(function (r) {
            ready();
            if (r && r.ok && r.body && r.body.data && r.body.data.sent) { subj.value = ''; body.value = ''; files = []; paintFiles(); var t2 = form.querySelector('.dm-tr'); if (t2) t2.checked = false; if (o.onSent) o.onSent(r.body.data, fn); return; }
            var not = r && r.status === 409 && r.body && r.body.error === 'other_customer_file' && Array.isArray(r.body.files) && r.body.files.length ? r.body.files : null;
            if (not) { askOthers(not).then(function (yes) { if (!live()) return; if (yes) return send((okFiles || []).concat(not.map(function (f) { return f.id; }))); err('Not sent. Take ' + (not.length === 1 ? 'that file' : 'those files') + ' off, or pick another.'); }); return; }
            err(r && r.status === 404 && !(r.body && r.body.message) ? NOT_YET : (r && r.body && r.body.message) || (r && r.status === 0 ? 'You look offline. Nothing was sent.' : 'That didn’t send, and nothing went out. Try again in a moment.'));
          }, function () { ready(); err('That didn’t send, and nothing went out. Try again in a moment.'); });
        }
      }
    }
    return { open: open };
  })();

  // ── DOM ──
  var root, sb, CTX = null, DESTS = [];
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  function brandCtxLabel(nav, sectionKey) {
    var lbl = '';
    (nav || []).forEach(function (s) { if (s.key === sectionKey) lbl = s.label; });
    return lbl;
  }

  // Section-level active state (the underline) is SEPARATE from item-level
  // aria-current: a record page (/crm.html) is Customers WORK, so the Customers
  // section underlines — but no item link gets `here`/aria-current there,
  // because the operator is not ON any of those pages (screen-reader honesty).
  function activeSectionKey(nav, itemKey) {
    var k = null;
    (nav || []).forEach(function (s) { if ((s.items || []).some(function (i) { return i.key === itemKey; })) k = s.key; });
    if (!k && normalizePath(location.pathname) === '/crm' && (nav || []).some(function (s) { return s.key === 'customers'; })) k = 'customers';
    return k;
  }

  var UTILS = [];
  // The body of a multi-item section's dropdown. Factored out so the Customers
  // caret can REBUILD it each time it opens (recents re-read from localStorage —
  // the record you just opened shows up without a reload; cross-tab too).
  function sectionMenuHtml(sec, activeKey) {
    var items = visibleItems(sec).map(function (i) { return '<a href="' + esc(withScope(i.href)) + '" class="' + (i.key === activeKey ? 'here' : '') + '"' + (i.key === activeKey ? ' aria-current="page"' : '') + '>' + esc(i.label) + '</a>'; }).join('');
    // The Customers caret also lists RECENT RECORDS (⌘K/crm.html opens,
    // localStorage-cached — see pushRecent) + quick actions. Recents hrefs are
    // full record URLs (they already carry their identity params), so they are
    // NOT re-scoped; data-noscope keeps carryScopeGlobally's rewrite pass off
    // them too — a recent must navigate exactly as originally addressed.
    if (sec.key === 'customers') {
      var recents = readRecents();
      if (recents.length) {
        items += '<div class="grp">Recent</div>' + recents.map(function (r) {
          return '<a class="rec" data-noscope="1" href="' + esc(r.href) + '">' + esc(r.label) + '</a>';
        }).join('');
      }
      // "+ New deal" links plain /pipeline.html — pipeline.html has no ?new=1
      // handling today (verified), so the link opens the pipeline where the
      // + New deal button sits, rather than carrying a dead parameter.
      items += '<div class="grp">Quick actions</div>' +
        '<a class="qa" href="' + esc(withScope('/pipeline.html')) + '">+ New deal</a>' +
        '<a class="qa" href="' + esc(withScope('/contacts.html')) + '">+ Contact</a>';
    }
    return items;
  }
  // The bell's contents (icon + badge) — factored out of render() so the B4
  // refresh below can repaint JUST the badge without re-rendering the whole bar
  // (a re-render would tear down any open dropdown under the operator's cursor).
  // ── Visual refresh: stroke icons for the chrome and the nav (no emoji) ──────
  // Keyed by nav section key; unknown keys fall back to a plain dot so a new
  // section never renders without an icon slot (the sidebar aligns labels on it).
  var ICON = {
    today: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    overview: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    record: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/>',
    project: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    messages: '<path d="M4 5h16v11H9l-5 4z"/>',
    get_started: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M9 12l2 2 4-4"/>',
    connections: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.3 10.8l7.4-3.6M8.3 13.2l7.4 3.6"/>',
    inbox: '<path d="M3 13l2-8h14l2 8v6H3z"/><path d="M3 13h5l1.5 3h5L16 13h5"/>',
    customers: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.5A5 5 0 0 1 21.5 20"/>',
    client_portal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><circle cx="12" cy="13.5" r="2"/><path d="M8.5 19a3.5 3.5 0 0 1 7 0"/>',   // builder list item 236: the Client portal page
    pipeline: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="9.5" y="4" width="5" height="10" rx="1"/><rect x="16" y="4" width="5" height="13" rx="1"/>',
    projects: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    files: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
    analytics: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 15l4-5 3 3 5-6"/>',
    website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    sites: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 9h18M8 21h8"/>',   // builder item 165: the phone bar's Sites, as drawn
    studio: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/>',
    client: '<path d="M4 4h16v12H4z"/><path d="M8 20h8M12 16v4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    spark: '<path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9z"/><path d="M19 3v3.5M17.25 4.75h3.5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5"/><path d="M12 17h.01"/>',
    account: '<circle cx="12" cy="9" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    dot: '<circle cx="12" cy="12" r="3"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    // ⌘K results (sales item 84): a document, a to-do, a note, money, a phone
    doc: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    todo: '<path d="M5 12l4 4 10-10"/>',
    todos: '<path d="M5 12l4 4 10-10"/>',   // sales item 85: the To-dos page in the menu
    invoices: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',   // …and Invoices
    documents: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',   // sales item 180: …and Documents
    note: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
    money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    prospects: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.5"/>'   // builder item 428: local businesses to pitch, a pin (it fell back to the small dot)
  };
  function icon(key, cls) { return '<svg class="' + (cls || 'nic') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (ICON[key] || ICON.dot) + '</svg>'; }
  // builder item 800: a client's first page is their Home now (it was Overview); its key stays
  function navIcon(key) { return key === 'overview' ? 'home' : key; }
  // builder item 799 (Figma PC6veAy1hwHicCZCP5SS47, 1:2 and 2:367): the headings over the studio's
  // menu. lib/navigation.ts says which group each place is in; "more" is a gap beside the sidebar
  // and the "More" row of a phone's tiles, where Settings joins it.
  var GROUP_WORDS = { clients: 'Clients', sales: 'Sales', more: 'More' };
  // runs of places that share a group, in the menu's order: [[group, [sections]], …]
  function navRuns(secs) {
    var runs = [];
    (secs || []).forEach(function (s) { var g = s.group || ''; if (!runs.length || runs[runs.length - 1][0] !== g) runs.push([g, []]); runs[runs.length - 1][1].push(s); });
    return runs;
  }
  // ── What's new (builder list item 128) ─────────────────────────────────────
  // Beside the bell: each week's changes to the tools, a picture and a sentence each
  // (whats-new.js reads /whats-new.json). A studio reads every entry, a business running
  // its own site the ones that touch a website; a client in the portal finds it in Help
  // instead, since the portal's bell is already its news. A dot says there is something
  // this device hasn't seen; nothing opens by itself.
  function whatsNewWho() {
    if (!CTX || CTX.is_client_portal || isReviewerCtx()) return '';   // a studio's client reads it in the portal's Help
    return CTX.is_agency ? 'studio' : 'owner';
  }
  var WN_LOAD = null;
  function loadWhatsNew() {
    if (window.DDSWhatsNew) return Promise.resolve(window.DDSWhatsNew);
    if (!WN_LOAD) WN_LOAD = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = '/whats-new.js?v=1';
      s.onload = function () { res(window.DDSWhatsNew); };
      s.onerror = function () { WN_LOAD = null; rej(new Error('whats-new')); };
      document.head.appendChild(s);
    });
    return WN_LOAD;
  }
  function setWhatsNewDot(on) {
    var b = document.getElementById('dds-new'); if (!b) return;
    var d = b.querySelector('.wn-dot');
    if (on && !d) b.insertAdjacentHTML('beforeend', '<span class="dot wn-dot" aria-hidden="true"></span>');
    if (!on && d) d.remove();
    b.setAttribute('aria-label', on ? 'What’s new, with something you haven’t seen' : 'What’s new');
  }
  function paintWhatsNewDot() {
    var who = whatsNewWho(); if (!who) return;
    loadWhatsNew().then(function (W) { return W.hasNew(who); }).then(setWhatsNewDot)['catch'](function () { /* no dot */ });
  }
  function openWhatsNew(opener) {
    var who = whatsNewWho(); if (!who) return;
    loadWhatsNew().then(function (W) { W.open({ who: who, opener: opener, onSeen: function () { setWhatsNewDot(false); } }); })['catch'](function () { /* a press retries */ });
  }
  function bellInner(n) { return icon('bell') + (n > 0 ? '<span class="dot">' + (n > 9 ? '9+' : n) + '</span>' : ''); }
  // builder item 201: the bell says its number ("Notifications, 3 need you"), not only shows it
  function bellLabel(n) { return n > 0 ? 'Notifications, ' + n + (n === 1 ? ' needs you' : ' need you') : 'Notifications'; }

  // ── Due today, from any page (sales item 123, drawn in Figma 307:8568) ────────
  // Salesforce docks a to-do list on every page. Here a small "3 due today" sits in the frame
  // (under Search in the sidebar, in the top bar on a phone), counted from the same list as
  // To-dos and Home's My to-dos (GET /sales/my-tasks) in your own day: red, late first, when
  // anything is late; gone when nothing is due. It opens the day's to-dos where you are: tick
  // one done (Undo in the message after), open what it's for, or go to To-dos. The count is
  // read behind the page and kept two minutes, so moving between pages asks nothing; leaving
  // a page where to-dos get ticked drops the kept copy.
  var DUE = null, DUE_AT = 0, DUE_LOADING = null, DUE_FRESH_MS = 120000;
  function dueWanted() {
    if (!CTX || !TOKEN || isReviewerCtx()) return false;
    if (CTX.is_agency && CTX.scope && CTX.scope.site_id) return true;   // inside a client it's still the studio's day
    return (CTX.nav || []).some(function (s) { return s.key === 'todos'; });
  }
  function localYmd(d) { d = d || new Date(); var m = d.getMonth() + 1, day = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day; }
  // the day's to-dos from My tasks' items: dated ones only, late first, then today's
  function dueOf(items, today) {
    var late = [], now = [];
    (items || []).forEach(function (t) { if (!t || !t.due) return; if (t.due < today) late.push(t); else if (t.due === today) now.push(t); });
    return { late: late.length, today: now.length, items: late.concat(now) };
  }
  window.ddsDueOf = dueOf;
  // the studio's own book: inside a client the read goes without the client, as Create's do
  function bookApi(path, opts) { return window.ddsApi(path, Object.assign({}, opts || {}, CTX && CTX.scope && CTX.scope.site_id ? { scope: '' } : {})); }
  function dueKey() { return 'dds-due:' + (ctxUid || '-') + ':' + (CTX && CTX.scope ? '-' : (scopeId() || '-')); }
  function dropDue() { try { sessionStorage.removeItem(dueKey()); } catch (_) { /* */ } }
  function readDue(fresh) {
    if (!dueWanted()) return Promise.resolve(null);
    if (!fresh) {
      try {
        var k = JSON.parse(sessionStorage.getItem(dueKey()) || 'null');
        if (k && k.day === localYmd() && Date.now() - k.at < DUE_FRESH_MS) { DUE = k.d; DUE_AT = k.at; paintDue(); return Promise.resolve(DUE); }
      } catch (_) { /* storage may be denied: read it */ }
    }
    if (DUE_LOADING) return DUE_LOADING;
    var given = earlyBox().due;
    if (given && Date.now() - given.at < 30000) { earlyBox().due = null; return takeDue(given.p); }
    return takeDue(bookApi('/sales/my-tasks'));
  }
  function takeDue(p) {
    earlyBox().dueRaw = p;
    DUE_LOADING = p.then(function (r) {
      DUE_LOADING = null; earlyBox().dueRaw = null;
      var d = r && r.ok && r.body && r.body.data;
      if (!d || !Array.isArray(d.items)) return DUE;   // a failed read keeps what is shown, never "nothing due"
      DUE = dueOf(d.items, localYmd());
      DUE.capped = d.items.length >= 50 && DUE.items.length === d.items.length;   // the read stops at 50
      DUE_AT = Date.now();
      try { sessionStorage.setItem(dueKey(), JSON.stringify({ at: DUE_AT, day: localYmd(), d: DUE })); } catch (_) { /* */ }
      paintDue(); paintDuePop();
      return DUE;
    }, function () { DUE_LOADING = null; earlyBox().dueRaw = null; return DUE; });
    return DUE_LOADING;
  }
  window.ddsDueRefresh = function () { return readDue(true); };
  // the Nov 30 speed test: Home reads My to-dos from the same address at the same moment. Whichever
  // asks first, the other takes its read, through window.__ddsEarly (Home's own script can run
  // before this deferred file): Home leaves its read as .due for the badge (taken within half a
  // minute), and the badge leaves its own as .dueRaw for Home. The list is asked for once on Home.
  function earlyBox() { try { return window.__ddsEarly || (window.__ddsEarly = {}); } catch (_) { return {}; } }
  function dueWords(d) { var p = d.capped ? '+' : ''; return d.late ? d.late + p + ' late' + (d.today ? ' · ' + d.today + ' today' : '') : d.today + p + ' due today'; }
  function paintDue() {
    var b = document.getElementById('dds-due'); if (!b) return;
    var n = DUE ? DUE.late + DUE.today : 0;
    if (!n || !dueWanted()) { b.hidden = true; return; }
    b.hidden = false; b.classList.toggle('late', DUE.late > 0);
    b.innerHTML = icon('overview') + '<span class="dw">' + esc(dueWords(DUE)) + '</span><span class="dn" aria-hidden="true">' + (n > 9 ? '9+' : n) + '</span><span class="car" aria-hidden="true">›</span>';
    b.setAttribute('aria-label', 'To-dos: ' + dueWords(DUE).replace(' · ', ', '));
  }
  var duePop = null;
  function closeDue(refocus) {
    if (!duePop || !duePop.classList.contains('open')) return;
    duePop.classList.remove('open'); setExpanded('dds-due', false);
    if (refocus) { var b = document.getElementById('dds-due'); if (b) b.focus(); }
  }
  // what ticking does, the same requests To-dos and Home send (and their Undo)
  function dueDoneReq(t, back) {
    // sales item 191: ticking it writes "Done: …" in the deal's history; Undo takes that line back
    if (t.kind === 'next_step') return ['PATCH', '/sales/deals/' + encodeURIComponent(t.id), back ? { next_step: t.title, next_step_at: t.due || null, step_undo: true } : { next_step: '', next_step_at: '', step_done: true }];
    if (t.kind === 'deal_task') return ['PATCH', '/sales/deal-tasks/' + encodeURIComponent(t.id), { status: back ? 'open' : 'done' }];
    return ['PATCH', '/projects/' + encodeURIComponent(t.parent_id) + '/tasks/' + encodeURIComponent(t.id), { status: back ? 'todo' : 'done' }];
  }
  function dueWhen(t, today) {
    if (t.due === today) return 'Today';
    var a = new Date(t.due + 'T12:00:00'), b = new Date(today + 'T12:00:00'), n = Math.round((b - a) / 86400000);
    return n === 1 ? 'Yesterday' : n + ' days late';
  }
  function paintDuePop() {
    if (!duePop) return;
    var d = DUE || { late: 0, today: 0, items: [] }, today = localYmd();
    var inClient = !!(CTX && CTX.scope && CTX.scope.site_id);   // the studio's pages, never re-scoped onto the client
    var ns = inClient ? ' data-noscope="1"' : '';
    duePop.querySelector('.dc').innerHTML = (d.late ? '<span class="late">' + d.late + ' late</span>' : '') + (d.today ? '<span class="now">' + d.today + ' today</span>' : '');
    var body = duePop.querySelector('.body');
    if (!d.items.length) { body.innerHTML = '<p class="muted">Nothing is due today.</p>'; return; }
    body.innerHTML = '<div role="list">' + d.items.slice(0, 8).map(function (t, i) {
      var late = t.due !== today;
      return '<div class="drow" role="listitem"><button type="button" class="tick" data-i="' + i + '"' + (t.blocked ? ' disabled title="Blocked, so it can’t be ticked here"' : '') + ' aria-label="' + esc('Mark done: ' + t.title) + '"></button>' +
        '<div class="dt"><a href="' + esc(t.href || '/todos.html') + '"' + ns + '>' + esc(t.title) + '</a><span class="dm"><span class="who">' + esc(t.context || '') + '</span><span class="when' + (late ? ' late' : '') + '">' + esc(dueWhen(t, today)) + '</span></span></div></div>';
    }).join('') + '</div>' + (d.items.length > 8 ? '<p class="more">' + (d.items.length - 8) + ' more on To-dos</p>' : '');
    var foot = duePop.querySelector('.dfoot a'); if (foot) { if (inClient) foot.setAttribute('data-noscope', '1'); else foot.removeAttribute('data-noscope'); }
  }
  function tickDue(i) {
    if (!DUE || !DUE.items[i]) return;
    var t = DUE.items[i], late = t.due !== localYmd();
    DUE.items.splice(i, 1); if (late) DUE.late--; else DUE.today--;
    paintDue(); paintDuePop(); dropDue();
    var f = duePop && duePop.querySelector('.tick'); if (f) f.focus(); else { var a = duePop && duePop.querySelector('.dfoot a'); if (a) a.focus(); }
    var q = dueDoneReq(t, false);
    bookApi(q[1], { method: q[0], body: q[2] }).then(function (r) {
      if (!r || !r.ok) {   // put it back where it was, and say so
        DUE.items.splice(i, 0, t); if (late) DUE.late++; else DUE.today++;
        paintDue(); paintDuePop();
        if (window.ddsToast) window.ddsToast('That didn’t save. It’s still on your list.', 'err');
        return;
      }
      if (window.ddsToast) window.ddsToast('Done — ' + t.title, 'ok', { label: 'Undo', onClick: function () {
        var u = dueDoneReq(t, true);
        // builder item 737 (review Dec 13, 21 #17d): an undo that didn't save said nothing
        var undoFailed = function () { if (window.ddsToast) window.ddsToast('That undo didn’t save. “' + t.title + '” is still marked done.', 'err'); };
        Promise.resolve(bookApi(u[1], { method: u[0], body: u[2] })).then(function (r) { if (!r || !r.ok) undoFailed(); readDue(true); }, function () { undoFailed(); readDue(true); });
      } });
    });
  }
  function toggleDue(viaKey) {
    if (duePop && duePop.classList.contains('open')) { closeDue(false); return; }
    closeAllLayers();
    if (!duePop) {
      duePop = el('<div class="dds-pop dds-due-pop" id="dds-due-pop" role="dialog" aria-labelledby="dds-due-h">' +
        '<div class="dh"><h2 id="dds-due-h">Due today</h2><span class="dc"></span></div><div class="body"></div>' +
        '<div class="dfoot"><span>Tick one to mark it done</span><a href="/todos.html">Open To-dos →</a></div></div>');
      document.body.appendChild(duePop);
      duePop.addEventListener('click', function (e) {
        e.stopPropagation();
        var t = e.target && e.target.closest ? e.target.closest('.tick') : null;
        if (t && !t.disabled) tickDue(Number(t.getAttribute('data-i')));
      });
      tabOutCloses(duePop, function () { closeDue(false); }, 'dds-due');
    }
    paintDuePop();
    duePop.classList.add('open'); setExpanded('dds-due', true);
    var b = document.getElementById('dds-due');
    if (b && sidebarMode()) placeSiteSwitch(b, duePop); else { duePop.style.left = ''; duePop.style.top = ''; }
    if (viaKey) { var f = duePop.querySelector('.tick:not([disabled]), .dt a'); if (f) f.focus(); }
    readDue(true);   // the list you open is today's, not the kept count's
  }
  document.addEventListener('click', function () { closeDue(false); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && CTX && Date.now() - DUE_AT > 60000) readDue(true); });
  window.addEventListener('dds:created', function () { readDue(true); });   // Create made a to-do, a call's next step, a deal
  // leaving a page where to-dos get ticked: the next page reads the count afresh
  window.addEventListener('pagehide', function () { if (/^\/(todos|agency|today|pipeline|crm|projects)$/.test(normalizePath(location.pathname))) dropDue(); });

  // ── "+ Create" (sales list item 70, the bold redesign, Nov 2026) ─────────────
  // Timed against Salesforce, every everyday job (log a call, a new deal, an
  // invoice, a proposal, a to-do) began by finding the customer and opening
  // their page. A studio at studio level with the sales tools (Pipeline in its
  // menu) gets one button for all of them on every page: the top of the
  // sidebar, the middle of the phone bar, "c", ⌘K ("log a call") and any
  // "#create:<kind>" link. create.js draws the forms; it loads while the
  // browser is idle, so the first press opens at once.
  // Sales item 91: Create stays inside a client (it used to vanish there, just when "send this
  // client an invoice" is the job), opening for that client. Their menu carries Pipeline as a
  // search-only item under Studio, so it is found by item as well as by section.
  function canCreate() {
    if (!CTX || !CTX.is_agency || isReviewerCtx()) return false;
    return (CTX.nav || []).some(function (s) { return s.key === 'pipeline' || (s.items || []).some(function (i) { return i && i.key === 'pipeline'; }); });
  }
  // amount.js reads its boxes for money (builder item 996): it comes first, so Create is never there without it
  var createP = null;
  function addScript(src, name) {
    return window[name] ? Promise.resolve(window[name]) : new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = src; sc.async = true;
      sc.onload = function () { if (window[name]) resolve(window[name]); else reject(new Error(name)); };
      sc.onerror = function () { sc.remove(); reject(new Error(name)); };
      document.head.appendChild(sc);
    });
  }
  function loadCreate() {
    if (!createP) {
      createP = addScript('/amount.js', 'ddsAmount').then(function () { return addScript('/create.js', 'ddsCreate'); });
      createP.catch(function () { createP = null; });
    }
    return createP;
  }
  // viaKey: opened from the keyboard, so the menu's first job takes focus (a tap leaves no ring)
  // preset: { deal_id } starts the form on that deal (a page that already knows
  // it, like the Customers preview)
  function openCreate(kind, from, viaKey, preset) {
    if (!canCreate()) return false;
    closeAllLayers(); closePalette();
    var inC = CTX && CTX.scope && CTX.scope.site_id ? { site_id: CTX.scope.site_id, name: CTX.scope.name || '' } : null;   // sales item 91
    loadCreate().then(function (c) { c.open(kind || '', from || null, !!viaKey, preset || null, inC); }, function () {
      if (window.ddsToast) window.ddsToast('Create didn’t load — check your connection and try again.', 'err');
    });
    return true;
  }
  window.ddsOpenCreate = openCreate;
  // ── Tap to call, then log it (sales item 89, Nov 2026) ──────────────────────
  // A phone number on a deal (data-call-deal) is a call link. The tap is kept for half
  // an hour; coming back to the page (a phone returns from its dialler) offers to log
  // that call on the deal in one tap, through + Create's Log a call. Nothing is logged
  // by itself, and a tap that never left the page (a computer with no phone app) asks nothing.
  var CALL_KEY = 'dds-call-tap';
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="tel:"][data-call-deal]') : null;
    if (!a || !a.getAttribute('data-call-deal')) return;
    try { sessionStorage.setItem(CALL_KEY, JSON.stringify({ deal: a.getAttribute('data-call-deal'), who: a.getAttribute('data-call-who') || '', at: Date.now(), left: false })); } catch (_) { /* storage may be denied */ }
  }, true);
  function callTap() { try { return JSON.parse(sessionStorage.getItem(CALL_KEY) || 'null'); } catch (_) { return null; } }
  function dropCallTap() { try { sessionStorage.removeItem(CALL_KEY); } catch (_) { /* */ } }
  // Asked once, from whichever comes last: the page showing again, or the shell learning
  // who is signed in. A page back before its first read has finished keeps the question
  // until then, and a phone that reloaded the page during the call (no visibilitychange
  // comes after a reload) still asks.
  function offerCallLog() {
    var t = callTap();
    if (!t || !t.left || document.visibilityState === 'hidden') return;
    if (Date.now() - t.at > 30 * 60000) { dropCallTap(); return; }
    if (!CTX) return;   // asked again on dds:context
    dropCallTap();
    if (!canCreate() || !window.ddsToast) return;
    var ask = window.ddsToast('Back from your call' + (t.who ? ' with ' + t.who : '') + '?', 'ok', { label: 'Log it', onClick: function () { openCreate('call', null, false, { deal_id: t.deal }); } });
    // an open sheet (a modal dialog, like the deal's preview on a phone) blocks taps on everything
    // outside it, so the question goes inside the sheet
    var sheet = null; try { sheet = document.querySelector('dialog:modal'); } catch (_) { /* an older browser: no :modal */ }
    if (sheet && ask && ask.parentNode !== sheet) sheet.appendChild(ask);
  }
  document.addEventListener('visibilitychange', function () {
    var t = callTap(); if (!t) return;
    if (document.visibilityState === 'hidden') { t.left = true; try { sessionStorage.setItem(CALL_KEY, JSON.stringify(t)); } catch (_) { /* */ } return; }
    if (!t.left) { dropCallTap(); return; }   // a tap that never left the page asks nothing
    offerCallLog();
  });
  document.addEventListener('dds:context', offerCallLog);
  // ⌘K finds them by what you'd type ("log a call", "invoice"); listed last so
  // a page's own name still comes first
  var CREATE_DESTS = [
    { key: 'create_call', create: 'call', label: 'Log a call', section: 'Create', desc: 'phone call talked note' },
    { key: 'create_deal', create: 'deal', label: 'New deal', section: 'Create', desc: 'add a deal lead' },
    { key: 'create_invoice', create: 'invoice', label: 'Send an invoice', section: 'Create', desc: 'new invoice bill' },
    { key: 'create_proposal', create: 'proposal', label: 'Send a proposal', section: 'Create', desc: 'new proposal quote' },
    { key: 'create_todo', create: 'todo', label: 'Add a to-do', section: 'Create', desc: 'new task reminder' },
    { key: 'create_project', create: 'project', label: 'New project', section: 'Create', desc: 'add a project checklist work' },   // sales item 91
    // builder item 801: one Invite someone, which asks who they are and opens the right place
    { key: 'create_invite', create: 'invite', label: 'Invite someone', section: 'Create', desc: 'invite a teammate, a client to their portal, or someone at a client’s business', words: 'invite add teammate team staff employee colleague client portal someone person people access share' },
  ].map(function (d) { d.href = '#create:' + d.create; return d; });
  var SETTINGS_DESTS = [
    { key: 'set_stages', label: 'Deal stages', section: 'Settings', desc: 'stage names rename pipeline chance', href: '/settings.html#stages' },
    { key: 'set_automations', label: 'Automations', section: 'Settings', desc: 'reminders follow up review request automatic emails switches', href: '/settings.html#automations' },
  ];
  // "#create" or "#create:call" in the address (a link from another page, a
  // bookmark) opens it once; the hash is cleared so a reload doesn't reopen it
  var CREATE_HASH = /^#create(?::(call|deal|invoice|proposal|todo|project|site|customer|update|invite))?$/;
  function createFromHash() {
    var m = CREATE_HASH.exec(location.hash || '');
    if (!m || !canCreate()) return;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (_) { /* */ }
    openCreate(m[1] || '', document.getElementById('dds-create'));
  }
  window.addEventListener('hashchange', createFromHash);

  function render() {
    var nav = (CTX && CTX.nav) || [];
    // builder item 799: a page's studio-only tab (Prospects on Pipeline, Client portal on Customers) is for a studio
    // at studio level alone; shell-kit.js said so from the kept context before the page drew (studioLevel there)
    try { document.documentElement.classList.toggle('dds-studio-level', !!CTX && !!CTX.is_agency && !(CTX.scope && CTX.scope.site_id)); } catch (_) { /* */ }
    var activeKey = activeItemKey(location.pathname, nav);
    // Slice 7 (context bar): crm.html is never IN the nav (records open from
    // rosters/⌘K), but a record page is Customers work — activeSectionKey keeps
    // the Customers SECTION lit (underline) so the flat bar never reads
    // "nowhere", while item-level `here`/aria-current stays honest (only a
    // genuine item href match earns it). The pure activeItemKey mirror of
    // lib/shell.ts stays byte-identical.
    var secKey = activeSectionKey(nav, activeKey);
    DESTS = flatten(nav);                          // ⌘K reaches EVERY capability (primary + utility)
    // builder item 202: search lists only what this person can open. Settings hides the plan from
    // anyone but the account's owner (data-needs="owner"), so a team member's "plan" found nothing
    // there; the server stops sending it too, this covers an older one.
    if (window.ddsLacks && window.ddsLacks('owner')) DESTS = DESTS.filter(function (d) { return d.key !== 'plan'; });
    if (canCreate()) DESTS = DESTS.concat(CREATE_DESTS);
    // item 84: two Settings cards by name ("deal stages", "automations"), for whoever can change them
    if ((CTX && CTX.nav || []).some(function (s) { return s.key === 'settings'; }) && !(CTX.scope && CTX.scope.site_id) && !(window.ddsLacks && window.ddsLacks('configure')))
      DESTS = DESTS.concat(SETTINGS_DESTS);
    // Architecture v1.0: the primary bar is outcomes only; utility sections
    // (Connections, Settings, Help) render in the profile/overflow menu.
    // Oct 2026 nav cut: a section whose items are ALL hidden (⌘K-only) is not drawn.
    // Get started is the first run of a NEW client site. A studio at studio level
    // keeps its own draft site as a practice site, so the wizard never belongs in
    // its menu (the server stops sending it; this covers the deployed version).
    if (CTX && CTX.is_agency && !(CTX.scope && CTX.scope.name)) nav = nav.filter(function (s) { return s.key !== 'get_started'; });
    var drawn = nav.filter(function (s) { return visibleItems(s).length > 0; });
    var primary = drawn.filter(function (s) { return !s.utility; });
    UTILS = drawn.filter(function (s) { return s.utility; });
    var ctxLabel = brandCtxLabel(nav, secKey);
    var att = badgeCount();   // Phase FLOW: bell badge from context (no extra request); quiet after Mark read until the count changes

    // ── Lightning context bar (salesforce-reference §11.5): each nav SECTION is
    // ONE flat item. Single-link sections render as a plain link (aria-current
    // marks the active page — nav landmark semantics, not a tablist); multi-item
    // sections render label + caret and open their dropdown on CLICK (never
    // hover), with the slice-2 popup contract (Escape/arrows/outside-click).
    var secHtml = function (sec) {
      var vis = visibleItems(sec);
      var single = vis.length === 1;
      var isActive = sec.key === secKey;                                              // section-level: the underline (a hidden child page counts — /broadcasts lights Inbox)
      var hasItem = vis.some(function (i) { return i.key === activeKey; });           // item-level: a genuine, DRAWN href match
      if (single) {
        var it = vis[0];
        return '<div class="sec' + (isActive ? ' active' : '') + '"><a class="it" data-href="' + esc(it.href) + '" href="' + esc(withScope(it.href)) + '"' + (hasItem ? ' aria-current="page"' : '') + '>' + icon(navIcon(sec.key)) + '<span class="lbl">' + esc(sec.label) + '</span></a></div>';
      }
      // Visual refresh (sidebar ≥761px): a multi-item section's menu is an INLINE
      // list under its item, not a flyout — and the section you are IN starts
      // expanded (pinned: see pinnedSec), with the current page's row lit.
      var startOpen = isActive && sidebarMode();
      return '<div class="sec' + (isActive ? ' active' : '') + (startOpen ? ' open' : '') + '"><button class="it" data-sec="' + esc(sec.key) + '" aria-haspopup="true" aria-expanded="' + (startOpen ? 'true' : 'false') + '"' + (hasItem ? ' aria-current="true"' : '') + '>' + icon(navIcon(sec.key)) + '<span class="lbl">' + esc(sec.label) + '</span> <span class="car" aria-hidden="true">▾</span></button><div class="menu">' + sectionMenuHtml(sec, activeKey) + '</div></div>';
    };
    // Builder item 799 (Figma 1:2): the studio's places under their headings, Clients and
    // Sales, each run a group a screen reader names; "more" (Files, Analytics) is a gap.
    var runHtml = function (run) {
      var g = run[0], inner = run[1].map(secHtml).join('');
      if (!g) return inner;
      if (g === 'more') return '<div class="ngroup more" role="group" aria-label="' + esc(GROUP_WORDS.more) + '">' + inner + '</div>';
      return '<div class="ngroup" role="group" aria-labelledby="dds-ng-' + esc(g) + '"><p class="ngh" id="dds-ng-' + esc(g) + '">' + esc(GROUP_WORDS[g] || g) + '</p>' + inner + '</div>';
    };
    // Oct 2026 nav cut: the utilities (Your website · Settings · Get started until
    // live) are drawn at the FOOT of the sidebar, under a rule; on the top-bar
    // layout (phones, the website builder) shell.css hides the group and the
    // account menu lists them, as before. Builder item 799: a labelled Ask for help
    // sits above Settings, Settings last (Figma 1:2).
    var setSecs = UTILS.filter(function (s) { return s.key === 'settings'; }), footSecs = UTILS.filter(function (s) { return s.key !== 'settings'; });
    // a link to the Help page that opens the helper in place, as the ? always did (with scripts off it is still Help)
    var askHtml = askShown() ? '<a class="dds-askhelp" id="dds-ask" href="/help.html">' + icon('help') + '<span class="lbl">Ask for help</span></a>' : '';
    var footHtml = footSecs.map(secHtml).join('') + askHtml + setSecs.map(secHtml).join('');
    var navHtml = navRuns(primary).map(runHtml).join('') + (footHtml ? '<div class="dds-util">' + footHtml + '</div>' : '');

    // SC-1: the breadcrumb — "Studio › {client}" whenever an operator is scoped.
    var scope = CTX && CTX.scope;
    var brandHtml = scope && scope.name
      ? '<span class="dds-brand"><span class="mark">S</span><a href="/agency.html" id="dds-scope-exit" style="color:inherit;text-decoration:none">Studio OS</a> <span class="ctx">›</span> <span class="ctx" style="color:var(--dds-p);font-weight:600">' + esc(scope.name) + '</span></span>'
      : '<a class="dds-brand" href="' + esc((CTX && CTX.landing) || '/today.html') + '"><span class="mark">S</span>Studio OS' + (ctxLabel ? ' <span class="ctx">· ' + esc(ctxLabel) + '</span>' : '') + '</a>';
    root.innerHTML =
      // The App Launcher waffle (the burger's successor at EVERY width): CLICK-
      // invoked only (§11.5 — the one nav element that never opens on hover);
      // its panel is the full grouped destination list the burger sheet held.
      // Builder item 165: its name is Menu, for screen readers too; on a phone the
      // bottom bar's Menu is the one Menu (shell.css hides this there).
      '<button class="dds-ic dds-waffle" id="dds-waffle" aria-label="Menu" aria-haspopup="true" aria-expanded="false" aria-controls="dds-drawer"><span class="wic" aria-hidden="true"></span></button>' +
      brandHtml + roleCardHtml() +   // builder item 220: the role card beside the brand
      (canCreate() ? '<button type="button" class="dds-create" id="dds-create" aria-haspopup="dialog" aria-expanded="false" aria-keyshortcuts="c">' + icon('plus') + '<span class="lbl">Create</span><kbd aria-hidden="true">C</kbd></button>' : '') +
      '<nav class="dds-nav" aria-label="Workspace">' + navHtml + '</nav>' +
      '<div class="dds-search" id="dds-search" role="button" tabindex="0" aria-label="Search"><span>' + icon('search', 'nic') + '</span><span>Search</span><kbd>' + (/Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘K' : 'Ctrl K') + '</kbd></div>' +
      // sales item 123: "3 due today", drawn only when something is due (paintDue)
      '<button type="button" class="dds-due" id="dds-due" aria-haspopup="dialog" aria-expanded="false" aria-controls="dds-due-pop" hidden></button>' +
      '<div class="dds-right">' +
        '<button class="dds-ic" id="dds-bell" aria-label="' + esc(bellLabel(att)) + '" aria-haspopup="true" aria-expanded="false">' + bellInner(att) + '</button>' +
        (whatsNewWho() ? '<button class="dds-ic" id="dds-new" aria-label="What’s new" aria-haspopup="dialog">' + icon('spark') + '</button>' : '') +
        // builder item 799: the ? is Ask for help too; it shows only where nothing else says Ask (the
        // website editor on a phone, which keeps its own dock instead of the bottom bar)
        (askShown() ? '<a class="dds-ic" href="/help.html" id="dds-help" aria-label="Ask for help" aria-haspopup="true" aria-expanded="false">' + icon('help') + '</a>' : '') +
        '<button class="dds-ic" id="dds-profile" aria-label="Account" aria-haspopup="true" aria-expanded="false">' + icon('account') + '</button>' +
      '</div>';

    wire(nav);
    paintDue(); readDue(false);   // sales item 123
    mountMobileBar(nav, activeKey, att);
    mountContextBar(scope);
    if (canCreate()) {
      (window.requestIdleCallback || function (f) { return setTimeout(f, 1500); })(function () { loadCreate()['catch'](function () { /* a press retries */ }); });
      createFromHash();
    }
  }

  // ── client context bar (Phase 1 overhaul) ────────────────────────────────────
  // Whenever an agency operator is drilled into ONE client, a colored band sits
  // under the top bar saying so — with the record, the client's own Today, and
  // the exit back to the studio. The breadcrumb alone ("Studio › name") was too
  // quiet: the studio-level and client-level pages look identical otherwise.
  function mountContextBar(scope) {
    var old = document.getElementById('dds-ctxbar'); if (old) old.remove();
    closeBizSwitch(false);
    // builder item 83: someone with a place in two or more businesses sees which one this is, and can switch
    var biz = !(scope && scope.name) ? businessInHand() : null;
    if (biz) { mountBusinessBar(biz); return; }
    if (!scope || !scope.name || !CTX || !CTX.is_agency) { document.documentElement.classList.remove('dds-has-ctxbar'); return; }
    // Oct 2026 nav cut: the card carries WHO (initials + name) and the way out.
    // Their details, Home and website are the client's own menu items now
    // (Customer details · Home · Website, builder item 800), not links here. Item 96: "Switch client" and
    // "Exit to studio" both opened Home, so it is one "Back to studio" until a
    // real client switcher exists.
    var initials = String(scope.name).split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || 'C';
    var bar = el('<div id="dds-ctxbar" role="region" aria-label="Client context">' +
      '<span class="lbl">Viewing client</span>' +
      '<span class="who"><span class="av" aria-hidden="true">' + esc(initials) + '</span><strong>' + esc(scope.name) + '</strong></span>' +
      '<span class="acts">' +
        // item 44 (Nov 9 2026): jump to another site from inside one, like Wix's All Sites switcher
        '<button type="button" class="switch" id="dds-site-switch" aria-haspopup="dialog" aria-expanded="false" aria-controls="dds-sites-pop">Switch site</button>' +
        '<a href="/agency.html" class="exit" data-noscope="1">Back to studio</a>' +
      '</span></div>');
    bar.querySelector('#dds-site-switch').addEventListener('click', function (e) { e.stopPropagation(); toggleSiteSwitch(); });
    // Visual refresh: the bar lives INSIDE the shell so the desktop sidebar can
    // lay it out as a card ABOVE the client's menu; on phones shell.css keeps it
    // fixed under the top bar (a fixed child escapes the column's flow).
    root.appendChild(bar);
    document.documentElement.classList.add('dds-has-ctxbar');
  }

  // ── builder item 83 (Nov 2026): one person, two businesses ─────────────────────
  // /portal/context lists `businesses` only for someone invited somewhere with two or
  // more, each with their role in words, the one in hand marked `current` and the one
  // the server opens unasked marked `default`. The bar says which business this is
  // ("You’re Staff"); Switch business lists them. A pick opens that business's own
  // first page: the default one with no ?client=, any other with ?client=<its id>,
  // which every page already sends, and which the server reads as one of the person's
  // own businesses, never as a studio inside a client. A business seen through the
  // client portal opens at the client door. The last one used is remembered, so the
  // sign-in doors open it next time.
  var HELD_KEY = 'dds-held-businesses', LAST_KEY = 'dds-last-business';
  function businessInHand() {
    if (!CTX || (CTX.scope && CTX.scope.site_id) || !CTX.business) return null;
    return Array.isArray(CTX.businesses) && CTX.businesses.length > 1 ? CTX.business : null;
  }
  function rememberBusinesses() {
    try {
      var list = CTX && Array.isArray(CTX.businesses) ? CTX.businesses : [];
      if (list.length > 1) localStorage.setItem(HELD_KEY, JSON.stringify(list.map(function (b) { return b.site_id; })));
      else localStorage.removeItem(HELD_KEY);
      if (list.length > 1 && CTX.business && ctxUid) localStorage.setItem(LAST_KEY, JSON.stringify({ uid: ctxUid, site_id: CTX.business.site_id }));
    } catch (_) { /* storage may be denied: the bar still works, nothing is remembered */ }
  }
  // the URL scope is one of this person's own businesses (known before the context lands, from the last visit)
  function heldBusinessId(id) {
    if (!id) return false;
    if (CTX && Array.isArray(CTX.businesses) && CTX.businesses.some(function (b) { return b.site_id === id; })) return true;
    try { var held = JSON.parse(localStorage.getItem(HELD_KEY) || '[]'); return Array.isArray(held) && held.indexOf(id) >= 0; } catch (_) { return false; }
  }
  function bizInitials(name) { return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || 'B'; }
  function bizRoleLine(b) {
    if (b.role === 'client_reviewer') return 'You review its work · opens the client view';
    return b.role_words === 'Owner' ? 'You own it' : 'You’re ' + b.role_words;
  }
  function mountBusinessBar(b) {
    var bar = el('<div id="dds-ctxbar" class="biz" role="region" aria-label="Your business">' +
      '<span class="lbl">' + esc(b.role_words === 'Owner' ? 'You own it' : 'You’re ' + b.role_words) + '</span>' +
      '<span class="who"><span class="av" aria-hidden="true">' + esc(bizInitials(b.name)) + '</span><strong>' + esc(b.name) + '</strong></span>' +
      '<span class="acts"><button type="button" class="switch" id="dds-biz-switch" aria-haspopup="dialog" aria-expanded="false" aria-controls="dds-biz-pop">Switch business</button></span></div>');
    bar.querySelector('#dds-biz-switch').addEventListener('click', function (e) { e.stopPropagation(); toggleBizSwitch(); });
    root.appendChild(bar);
    document.documentElement.classList.add('dds-has-ctxbar');
  }
  function bizPop() { return document.getElementById('dds-biz-pop'); }
  function closeBizSwitch(refocus) {
    var pop = bizPop(); if (pop) pop.remove();
    var b = document.getElementById('dds-biz-switch'); if (b) { b.setAttribute('aria-expanded', 'false'); if (refocus) b.focus(); }
  }
  function toggleBizSwitch() {
    if (bizPop()) { closeBizSwitch(true); return; }
    var btn = document.getElementById('dds-biz-switch'); if (!btn || !CTX) return;
    [].forEach.call(document.querySelectorAll('.dds-pop.open'), function (o) { o.classList.remove('open'); });
    var list = CTX.businesses || [];
    var pop = el('<div class="dds-pop dds-sites-pop open" id="dds-biz-pop" role="dialog" aria-label="Your businesses">' +
      '<div class="n" style="font-weight:600;padding:4px 6px 8px">Your businesses</div>' +
      (list.length > 6 ? '<input type="search" class="q" id="dds-biz-q" placeholder="Find a business…" aria-label="Find a business" autocomplete="off">' : '') +
      '<div class="list" id="dds-biz-list" role="list"></div>' +
      '<div class="sub" style="font-size:12px;color:var(--dds-faint);padding:8px 6px 2px">Each business keeps its own pages, people and settings. Next time you sign in, you come back to the last one you used.</div></div>');
    document.body.appendChild(pop);
    btn.setAttribute('aria-expanded', 'true');
    paintBizRows(pop, '');
    placeSiteSwitch(btn, pop);
    var q = pop.querySelector('#dds-biz-q');
    var firstRow = pop.querySelector('.list a.row');
    (q || firstRow || btn).focus();
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    pop.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeBizSwitch(true); return; }
      var rows = [].slice.call(pop.querySelectorAll('.list a.row'));
      var i = rows.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (rows[i + 1] || rows[0] || q).focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? rows[i - 1] : (q || rows[rows.length - 1])).focus(); }
    });
    if (q) q.addEventListener('input', function () { paintBizRows(pop, q.value); });
  }
  function paintBizRows(pop, query) {
    var box = pop.querySelector('#dds-biz-list'); if (!box) return;
    var q = String(query || '').trim().toLowerCase();
    var rows = (CTX.businesses || []).filter(function (b) { return !q || window.ddsFinds(b.name, q); });
    if (!rows.length) { box.innerHTML = '<div class="muted">No business matches that.</div>'; return; }
    box.innerHTML = rows.map(function (b) {
      // builder item 201: each row is a link inside a list item, so it is read as a link
      return '<div role="listitem"><a class="row site' + (b.current ? ' now' : '') + '" href="#" data-biz="' + esc(b.site_id) + '" data-noscope="1"' + (b.current ? ' aria-current="true"' : '') + '>' +
        '<span class="av" aria-hidden="true">' + esc(bizInitials(b.name)) + '</span><span class="tx"><span class="n">' + esc(b.name) + '</span><span class="sub">' + esc(bizRoleLine(b)) + (b.current ? ' · here now' : '') + '</span></span></a></div>';
    }).join('');
    [].forEach.call(box.querySelectorAll('[data-biz]'), function (a) { a.addEventListener('click', function (e) { e.preventDefault(); openBusiness(a.getAttribute('data-biz')); }); });
  }
  // a business's own first page, as the server says for that business (a studio's client lands in the portal)
  function openBusiness(id) {
    var b = (CTX && CTX.businesses || []).filter(function (x) { return x.site_id === id; })[0];
    if (!b) return;
    if (b.current) { closeBizSwitch(true); return; }
    try { if (ctxUid) localStorage.setItem(LAST_KEY, JSON.stringify({ uid: ctxUid, site_id: id })); } catch (_) { /* */ }
    var withId = function (path) { return b['default'] ? path : path + (path.indexOf('?') >= 0 ? '&' : '?') + 'client=' + encodeURIComponent(id); };
    if (b.role === 'client_reviewer') { location.href = withId('/portal.html'); return; }
    window.ddsApi('/portal/context', { scope: b['default'] ? '' : id })
      .then(function (r) { return r.ok ? r.body : null; })
      .then(function (j) {
        var land = j && j.data && j.data.landing;
        if (!land || !SAFE_HREF.test(land)) { if (window.ddsToast) window.ddsToast('That business wouldn’t open just now. Try again in a moment.', 'err'); return; }
        location.href = land === '/client.html' ? withId('/portal.html') : withId(land);
      })['catch'](function () { if (window.ddsToast) window.ddsToast('That business wouldn’t open just now. Try again in a moment.', 'err'); });
  }
  document.addEventListener('click', function () { if (bizPop()) closeBizSwitch(false); });
  window.addEventListener('resize', function () { var b = document.getElementById('dds-biz-switch'), p = bizPop(); if (b && p) placeSiteSwitch(b, p); });

  // ── item 44 (Nov 9 2026): the site switcher. "Switch site" on the client card
  // opens a small panel with a search box and every site the studio looks after
  // (the same rows the Sites page shows, GET /agency/sites at studio level, read
  // once per page and kept). A pick opens that site's own home, as the Sites page
  // does; "All sites" opens the Sites page. Escape or a click outside closes it. ──
  var SWITCH_ROWS = null, SWITCH_LOADING = null;
  function siteRows() {
    if (SWITCH_ROWS) return Promise.resolve(SWITCH_ROWS);
    if (SWITCH_LOADING) return SWITCH_LOADING;
    SWITCH_LOADING = window.ddsApi('/agency/sites', { scope: '' })
      .then(function (r) { return r.ok ? r.body : null; })
      .then(function (b) { if (!b || !Array.isArray(b.data)) return null; SWITCH_ROWS = b.data; return SWITCH_ROWS; })   // a failed read is said, never "no sites"; the next open tries again
      .catch(function () { return null; })
      .then(function (rows) { SWITCH_LOADING = null; return rows; });
    return SWITCH_LOADING;
  }
  function siteSwitchPop() { return document.getElementById('dds-sites-pop'); }
  function closeSiteSwitch(refocus) {
    var pop = siteSwitchPop(); if (pop) pop.remove();
    var b = document.getElementById('dds-site-switch'); if (b) { b.setAttribute('aria-expanded', 'false'); if (refocus) b.focus(); }
  }
  function toggleSiteSwitch() {
    if (siteSwitchPop()) { closeSiteSwitch(true); return; }
    var btn = document.getElementById('dds-site-switch'); if (!btn) return;
    [].forEach.call(document.querySelectorAll('.dds-pop.open'), function (o) { o.classList.remove('open'); });   // one panel at a time
    var pop = el('<div class="dds-pop dds-sites-pop open" id="dds-sites-pop" role="dialog" aria-label="Switch site">' +
      '<input type="search" class="q" id="dds-sites-q" placeholder="Find a site…" aria-label="Find a site" autocomplete="off">' +
      '<div class="list" id="dds-sites-list" role="list"><div class="muted">Loading your sites…</div></div>' +
      '<a class="row all" href="/sites.html" data-noscope="1">All sites →</a></div>');
    document.body.appendChild(pop);
    btn.setAttribute('aria-expanded', 'true');
    placeSiteSwitch(btn, pop);
    var q = pop.querySelector('#dds-sites-q'); q.focus();
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    pop.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeSiteSwitch(true); return; }
      // arrows move between the box and the rows
      var rows = [].slice.call(pop.querySelectorAll('.list a.row'));
      var i = rows.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (rows[i + 1] || rows[0] || q).focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? rows[i - 1] : q).focus(); }
    });
    q.addEventListener('input', function () { paintSiteRows(pop, q.value); });
    siteRows().then(function (rows) {
      if (!siteSwitchPop()) return;
      if (rows === null) { pop.querySelector('#dds-sites-list').innerHTML = '<div class="muted">Couldn’t load your sites just now.</div>'; return; }
      paintSiteRows(pop, q.value);
    });
  }
  function placeSiteSwitch(btn, pop) {
    var r = btn.getBoundingClientRect();
    pop.style.right = 'auto'; pop.style.bottom = 'auto';   // the sidebar layout pins panels to the bottom; this one hangs from its button
    var left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left));
    var below = r.bottom + 6 + pop.offsetHeight <= window.innerHeight - 8;
    pop.style.left = left + 'px';
    pop.style.top = (below ? r.bottom + 6 : Math.max(8, r.top - 6 - pop.offsetHeight)) + 'px';
  }
  function paintSiteRows(pop, query) {
    var list = pop.querySelector('#dds-sites-list'); if (!list) return;
    var q = String(query || '').trim().toLowerCase();
    var here = scopeId();
    var host = function (u) { return String(u || '').replace(/^https?:\/\//, '').replace(/\/.*$/, ''); };
    var rows = (SWITCH_ROWS || []).filter(function (x) {
      if (!q) return true;
      return [x.name, x.domain, host(x.address), (x.tags || []).join(' ')].some(function (v) { return window.ddsFinds(v, q); });
    });
    if (!rows.length) { list.innerHTML = '<div class="muted">' + (SWITCH_ROWS && SWITCH_ROWS.length ? 'No site matches that.' : 'No client sites yet.') + '</div>'; return; }
    list.innerHTML = rows.map(function (x) {
      var now = x.site_id === here;
      var ini = String(x.name || '?').trim().charAt(0).toUpperCase();
      // builder item 201: a link inside a list item, read as a link (it was announced as a list item only)
      return '<div role="listitem"><a class="row site' + (now ? ' now' : '') + '" href="/today.html?client=' + encodeURIComponent(x.site_id) + '" data-noscope="1"' + (now ? ' aria-current="true"' : '') + '>' +
        '<span class="av" aria-hidden="true">' + esc(ini) + '</span><span class="tx"><span class="n">' + esc(x.name || '(unnamed)') + '</span><span class="sub">' + esc(host(x.address) || x.domain || 'No address yet') + (x.state_words ? ' · ' + esc(x.state_words) : '') + (now ? ' · here now' : '') + '</span></span></a></div>';
    }).join('');
  }
  document.addEventListener('click', function () { if (siteSwitchPop()) closeSiteSwitch(false); });
  window.addEventListener('resize', function () { var b = document.getElementById('dds-site-switch'), p = siteSwitchPop(); if (b && p) placeSiteSwitch(b, p); });

  // ── builder item 201 (Nov 12 review, finding 66): "Which client?" ──────────────
  // At studio level a link into the website builder opened the studio's OWN site, an empty
  // placeholder while that site isn't live here (Nov 9 took "Your website" out of the menu for
  // that reason). Settings' Domain & email, Help's Your website, the ? panel's answers and search
  // results like Publish or Domain still led there. Such a link now asks which client's website
  // first, from the same rows as Switch site; a pick opens that client's page at the same place.
  // The studio's own site stays one quiet row at the foot. Drawn in Figma (307:8560).
  var WHICH_PLACES = { domain: 'Domain & email', publish: 'Publishing', business: 'Business details', design: 'Editing pages', addpage: 'Adding a page', history: 'Versions', search: 'The health check', export: 'The website’s export', bookings: 'Bookings', reviews: 'Reviews', media: 'Photos', settings: 'The website’s settings' };
  function whichClientWanted(href) {
    if (!CTX || !CTX.is_agency || CTX.site_live !== false || (CTX.scope && CTX.scope.site_id) || scopeId()) return false;
    var h = String(href || '');
    return SAFE_HREF.test(h) && !/[?&]client=/.test(h) && normalizePath(h) === '/presence';
  }
  var whichOpener = null;
  function whichPop() { return document.getElementById('dds-which'); }
  function closeWhich(refocus) {
    var pop = whichPop(), dim = document.getElementById('dds-which-dim');
    if (pop) pop.remove(); if (dim) dim.remove();
    var back = whichOpener; whichOpener = null;
    if (refocus && back && back.isConnected && back.focus) try { back.focus(); } catch (_) { /* */ }
  }
  function atClient(href, id) {
    var i = href.indexOf('#'), h = i >= 0 ? href.slice(0, i) : href, hash = i >= 0 ? href.slice(i) : '';
    return h + (h.indexOf('?') >= 0 ? '&' : '?') + 'client=' + encodeURIComponent(id) + hash;
  }
  function openWhichClient(href, opener) {
    closeAllLayers(); closePalette(); closeWhich(false);
    whichOpener = opener || document.activeElement || null;
    var m = /#([a-z]+)/.exec(href), place = (m && WHICH_PLACES[m[1]]) || 'Editing a website';
    var dim = el('<div id="dds-which-dim" aria-hidden="true"></div>');
    var pop = el('<div class="dds-pop dds-sites-pop dds-which open" id="dds-which" role="dialog" aria-labelledby="dds-which-h" aria-describedby="dds-which-p">' +
      '<h2 id="dds-which-h">Which client’s website?</h2><p id="dds-which-p">' + esc(place) + ' is part of each client’s website. Pick one and it opens there.</p>' +
      '<input type="search" class="q" id="dds-which-q" placeholder="Find a client…" aria-label="Find a client" autocomplete="off">' +
      '<div class="list" id="dds-which-list" role="list"><div class="muted">Loading your clients’ sites…</div></div>' +
      '<div class="wfoot"><a class="row all" href="/sites.html" data-noscope="1">All sites →</a><a class="row all" href="/sites.html#new" data-noscope="1">+ New site</a></div>' +
      '<a class="row own" href="' + esc(href) + '" data-own-site="1">Your studio’s own site (not live yet)</a></div>');
    document.body.appendChild(dim); document.body.appendChild(pop);
    dim.addEventListener('click', function () { closeWhich(true); });
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    // beside what was pressed on a computer; a phone (CSS) or a press with nothing to hang from gets the sheet / the middle
    var r = whichOpener && whichOpener.getClientRects && whichOpener.getClientRects().length && whichOpener !== document.body ? whichOpener.getBoundingClientRect() : null;
    if (r && window.matchMedia && window.matchMedia('(min-width:761px)').matches) {
      var left = r.right + 12 + pop.offsetWidth <= window.innerWidth - 8 ? r.right + 12 : Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left));
      pop.style.left = left + 'px';
      pop.style.top = Math.max(8, Math.min(window.innerHeight - pop.offsetHeight - 8, r.top)) + 'px';
    } else pop.classList.add('mid');
    var q = pop.querySelector('#dds-which-q'); q.focus();
    pop.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeWhich(true); return; }
      var rows = [].slice.call(pop.querySelectorAll('.list a.row'));
      var i = rows.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (rows[i + 1] || rows[0] || q).focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? rows[i - 1] : q).focus(); }
    });
    q.addEventListener('input', function () { paintWhichRows(pop, href, q.value); });
    siteRows().then(function (rows) {
      if (whichPop() !== pop) return;
      if (rows === null) { pop.querySelector('#dds-which-list').innerHTML = '<div class="muted">Couldn’t load your clients’ sites just now.</div>'; return; }
      paintWhichRows(pop, href, q.value);
    });
  }
  function paintWhichRows(pop, href, query) {
    var list = pop.querySelector('#dds-which-list'); if (!list) return;
    var q = String(query || '').trim().toLowerCase();
    var host = function (u) { return String(u || '').replace(/^https?:\/\//, '').replace(/\/.*$/, ''); };
    var rows = (SWITCH_ROWS || []).filter(function (x) {
      return !q || [x.name, x.domain, host(x.address), (x.tags || []).join(' ')].some(function (v) { return window.ddsFinds(v, q); });
    });
    if (!rows.length) { list.innerHTML = '<div class="muted">' + (SWITCH_ROWS && SWITCH_ROWS.length ? 'No client matches that.' : 'No client sites yet. + New site makes the first.') + '</div>'; return; }
    list.innerHTML = rows.map(function (x) {
      var ini = String(x.name || '?').trim().charAt(0).toUpperCase();
      return '<div role="listitem"><a class="row site" href="' + esc(atClient(href, x.site_id)) + '" data-noscope="1">' +
        '<span class="av" aria-hidden="true">' + esc(ini) + '</span><span class="tx"><span class="n">' + esc(x.name || '(unnamed)') + '</span><span class="sub">' + esc(host(x.address) || x.domain || 'No address yet') + (x.state_words ? ' · ' + esc(x.state_words) : '') + '</span></span></a></div>';
    }).join('');
  }
  document.addEventListener('click', function () { if (whichPop()) closeWhich(false); });

  // ── mobile bottom bar (≤760px). presence.html keeps its own dock, so we stay
  //    out of its way. ──
  // Builder item 165 (Nov 2026, drawn in Figma 296:29) put the websites on the bar. Builder item
  // 799 (Dec 2026, Figma PC6veAy1hwHicCZCP5SS47 frame 2:310, Eric's yes Dec 15) makes it the same
  // five everywhere, with Ask for help on every screen:
  //   a studio at studio level   Home · Inbox · Create · Ask · Menu
  //   a studio inside a client   Home · Messages · Create · Ask · Menu (their Home, their Messages)
  //   an owner, their own site   Home · Inbox · Website · Ask · Menu (Website where Create would be)
  //   a studio's client          Updates · Menu
  // Menu opens every place as tiles under the menu's headings, Settings among them (frame 2:367).
  // A place the menu doesn't draw (the studio hid it in Settings › Your menu) isn't on the bar
  // either, and Create shows only for whoever may create.
  function mountMobileBar(nav, activeKey, att) {
    if (location.pathname.indexOf('/presence') === 0) return;
    var isReviewer = (CTX && CTX.site_role === 'client_reviewer') || (CTX && CTX.is_managed_client);
    var old = document.getElementById('dds-mbar'); if (old) old.remove();
    var bar = document.createElement('nav');
    bar.id = 'dds-mbar'; bar.setAttribute('aria-label', 'Quick navigation');
    // Inside a client the first item is the client's (their Home) and the inbox is their
    // Messages; at studio level / for an owner it is Home (the landing) · Inbox.
    var scopedNow = !!(CTX && CTX.scope && CTX.scope.name && CTX.is_agency);
    var studioLevel = !!(CTX && CTX.is_agency) && !scopedNow;
    var firstPrimary = null, inboxItem = null, inboxHidden = false;
    (nav || []).forEach(function (s) {
      var vis = visibleItems(s);
      if (!s.utility && !firstPrimary && vis.length) firstPrimary = vis[0];
      vis.forEach(function (i) { if (!inboxItem && (i.key === 'inbox' || i.key === 'messages')) inboxItem = i; });
      // bug hunt C17: the studio hid Inbox in Settings › Your menu (its items come ⌘K-only)
      ((s && s.items) || []).forEach(function (i) { if (i && i.hidden && i.key === 'inbox' && s.key === 'inbox') inboxHidden = true; });
    });
    // the first drawn item of a section the menu draws (null when it is hidden or absent)
    var first = function (key) { var f = null; (nav || []).forEach(function (s) { if (!f && s.key === key) f = visibleItems(s)[0] || null; }); return f; };
    var home = isReviewer ? { href: '/client.html', label: 'Updates' }
      : (scopedNow && firstPrimary) ? { href: firstPrimary.href, label: firstPrimary.label }
      : { href: (CTX && CTX.landing) || '/today.html', label: 'Home' };
    // the fallback stands in for a menu that names no Inbox at all, never for one the studio hid
    var inbox = isReviewer || window.ddsLacks('business') ? null : inboxItem ? { href: inboxItem.href, label: inboxItem.label } : inboxHidden ? null : { href: '/inbox.html', label: 'Inbox' };   // item 220: none for a Designer
    var herePath = normalizePath(location.pathname);
    var cur = function (href) { return normalizePath(href) === herePath ? ' aria-current="page"' : ''; };
    // Look refresh E: an icon over each word (the words stay the names)
    var homeA = '<a data-mbar="home" href="' + esc(withScope(home.href)) + '"' + cur(home.href) + '>' + icon(isReviewer ? 'messages' : 'home') + '<span class="mlbl">' + esc(home.label) + '</span></a>';
    var inboxA = inbox ? '<a data-mbar="inbox" href="' + esc(withScope(inbox.href)) + '"' + cur(inbox.href) + '>' + icon('inbox') + '<span class="mlbl">' + esc(inbox.label) + (att > 0 ? ' <span class="mdot">' + (att > 9 ? '9+' : att) + '</span>' : '') + '</span></a>' : '';
    // the middle: Create for whoever may create (bug hunt A3: a studio that hid Pipeline or Customers
    // still creates, and on a phone this is its only Create button); else the website, an owner's
    // own (a studio's sites are on Menu). A studio's own site is a utility, never this place.
    var plusHere = canCreate();
    var siteItem = plusHere || isReviewer || studioLevel ? null : first('website');
    var middle = plusHere ? '<button type="button" id="dds-mbar-create" aria-haspopup="dialog" aria-expanded="false">' + icon('plus') + '<span class="mlbl">Create</span></button>'
      : siteItem ? '<a data-mbar="website" href="' + esc(withScope(siteItem.href)) + '"' + cur(siteItem.href) + '>' + icon('website') + '<span class="mlbl">Website</span></a>' : '';
    // builder item 799: Ask, on every screen a studio or an owner works on (a client's portal has its own)
    // (a link to the Help page that opens the helper in place, like the menu's Ask for help)
    var askB = !isReviewer && askShown() ? '<a id="dds-mbar-ask" data-mbar="ask" href="/help.html" aria-label="Ask for help">' + icon('help') + '<span class="mlbl">Ask</span></a>' : '';
    // "Menu", the word, for screen readers too (never "App Launcher")
    var menuB = '<button type="button" id="dds-mbar-menu" aria-expanded="false" aria-controls="dds-drawer" aria-haspopup="true">' + icon('menu') + '<span class="mlbl">Menu</span></button>';
    bar.innerHTML = homeA + inboxA + middle + askB + menuB;
    document.body.appendChild(bar);
    var plus = document.getElementById('dds-mbar-create');
    if (plus) plus.addEventListener('click', function (e) { e.stopPropagation(); openCreate('', plus, e.detail === 0); });
    var askM = document.getElementById('dds-mbar-ask');
    if (askM) askM.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openAsk('', askM); });
    var mb = document.getElementById('dds-mbar-menu');
    if (mb) mb.addEventListener('click', function (e) {
      e.stopPropagation(); toggleDrawer(nav, 'dds-mbar-menu');
      var open = drawer && drawer.classList.contains('open');
      mb.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  var docWired = false;   // wire() may run again on a re-render — document-level listeners register ONCE
  function wire(nav) {
    // section dropdowns — click-invoked (never hover), slice-2 popup contract:
    // a keyboard invocation focuses the first item (pointer clicks leave focus
    // on the trigger — menu-button pattern), arrows move, Escape closes back to
    // the trigger, outside clicks close via the document-level listener below.
    root.querySelectorAll('.dds-nav .sec > button[data-sec]').forEach(function (b) {
      var sec = b.parentNode;
      function openSec(focusFirst) {
        closeAllLayers();
        // the Customers caret re-reads recents each OPEN — the record you just
        // opened (this tab or another) appears without a reload
        if (b.getAttribute('data-sec') === 'customers') {
          var cs = null; (nav || []).forEach(function (x) { if (x.key === 'customers') cs = x; });
          var m0 = sec.querySelector('.menu');
          if (cs && m0) m0.innerHTML = sectionMenuHtml(cs, activeItemKey(location.pathname, nav));
        }
        sec.classList.add('open'); b.setAttribute('aria-expanded', 'true');
        if (focusFirst) { var f = sec.querySelector('.menu a'); if (f) f.focus(); }
      }
      // A pointer press on the trigger or inside the menu must NOT move focus.
      // Safari (and WebKit on iPad with a trackpad) does not focus a <button> or
      // <a> on mousedown — it moves focus to the nearest focusable ANCESTOR
      // (#main on every page) — so the focusout guard below saw focus "leave"
      // the section and closed the menu before mouseup: a menu link's click
      // fell through to the page, and a click on the trigger of an OPEN menu
      // closed-then-reopened it. Focus is placed explicitly instead: the
      // trigger after a pointer click, the first item after a keyboard one.
      sec.addEventListener('mousedown', function (e) {
        if (e.target.closest && e.target.closest('button, a')) e.preventDefault();
      });
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var wasOpen = sec.classList.contains('open');
        closeAllLayers();
        // e.detail === 0 → keyboard activation (Enter/Space): move focus into the
        // menu. A pointer click keeps focus on the trigger (menu-button pattern)
        // — placed explicitly, since the mousedown above no longer does it.
        // The trigger of an OPEN section folds it — a pinned (active, sidebar)
        // section too, since closeAllLayers leaves pinned sections alone.
        if (e.detail !== 0) b.focus();
        if (wasOpen) closeSec(sec); else openSec(e.detail === 0);
      });
      // ArrowDown from the trigger opens the menu (if needed) and enters it
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault();
        if (!sec.classList.contains('open')) openSec(true);
        else { var f = sec.querySelector('.menu a'); if (f) f.focus(); }
      });
      // focus leaving the section (menu AND trigger) closes it — no stuck-open
      // panel after Tab-out. Never steals focus back on this path. A NULL
      // relatedTarget is NOT "focus left the document": on iOS Safari a tap
      // blurs the current element and focuses nothing, so closing here would
      // un-render the menu between pointerdown and click and eat the tap
      // (.dds-nav shows ≥761px and iPads have touch). Only a demonstrable move
      // to an element OUTSIDE the section closes it.
      sec.addEventListener('focusout', function (e) {
        if (!sec.classList.contains('open')) return;
        var to = e.relatedTarget;
        if (!to) return;                      // iOS tap / focus left the document — keep open
        if (sec.contains(to)) return;         // focus moved WITHIN the section — keep open
        if (pinnedSec(sec)) return;           // the section you are in stays expanded (sidebar)
        closeSec(sec);
      });
      var menu = sec.querySelector('.menu');
      if (menu) menu.addEventListener('keydown', function (e) {
        var links = [].slice.call(menu.querySelectorAll('a'));
        var i = links.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenus(); closeSec(sec); b.focus(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); if (links.length) links[Math.min(i + 1, links.length - 1)].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (links.length) links[Math.max(i - 1, 0)].focus(); }
      });
    });
    var cr = document.getElementById('dds-create');
    if (cr) cr.addEventListener('click', function (e) { e.stopPropagation(); openCreate('', cr, e.detail === 0); });
    var due = document.getElementById('dds-due');
    if (due) due.addEventListener('click', function (e) { e.stopPropagation(); toggleDue(e.detail === 0); });
    // search
    var s = document.getElementById('dds-search');
    s.addEventListener('click', openPalette);
    s.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPalette(); } });
    if (!docWired) {
      docWired = true;
      document.addEventListener('click', closeMenus);
      document.addEventListener('keydown', function (e) { if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openPalette(); } });
    }
    // bell + profile. Builder item 201: opened from the keyboard (e.detail 0), focus moves into the panel
    document.getElementById('dds-bell').addEventListener('click', function (e) { e.stopPropagation(); toggleNotifications(e.detail === 0); });
    document.getElementById('dds-profile').addEventListener('click', function (e) { e.stopPropagation(); toggleProfile(e.detail === 0); });
    var newTrig = document.getElementById('dds-new');
    if (newTrig) {
      newTrig.addEventListener('click', function (e) { e.stopPropagation(); closeMenus(); openWhatsNew(newTrig); });
      (window.requestIdleCallback || function (f) { return setTimeout(f, 1200); })(paintWhatsNewDot);
    }
    // in-app help (HELP-1): the "?" opens a grounded "how do I…?" panel; the href
    // stays a real fallback to the full Help page if JS is off.
    // Builder item 799: the menu's labelled Ask for help, and the ? where it still shows, open the one helper
    var helpTrig = document.getElementById('dds-help');
    if (helpTrig) helpTrig.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openAsk('', helpTrig); });
    var askTrig = document.getElementById('dds-ask');
    if (askTrig) askTrig.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openAsk('', askTrig); });
    // waffle App Launcher — CLICK-invoked; the panel is the drawer element
    document.getElementById('dds-waffle').addEventListener('click', function (e) { e.stopPropagation(); toggleDrawer(nav, 'dds-waffle'); });
    // create the (closed) panel now so aria-controls="dds-drawer" always
    // references a real element, not a lazily-created one
    ensureDrawer();
  }
  // The sidebar layout (shell.css html.dds-side, ≥761px). Phones/tablets under
  // 761px keep the top bar, where a section menu is still a dropdown.
  function sidebarMode() {
    try { return document.documentElement.classList.contains('dds-side') && window.matchMedia('(min-width:761px)').matches; } catch (_) { return false; }
  }
  // A PINNED section: in the sidebar, the section the operator is working in
  // stays expanded — outside clicks and Tab-out never fold it (it is the map
  // of where you are, not a popup). Its own trigger and Escape still toggle it.
  function pinnedSec(sec) { return sidebarMode() && sec.classList.contains('active'); }
  function closeSec(sec) {
    sec.classList.remove('open');
    var b = sec.querySelector('button[data-sec]'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function closeMenus() {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('.dds-nav .sec.open').forEach(function (s) {
      if (pinnedSec(s)) return;   // the section you are in stays expanded in the sidebar
      closeSec(s);
    });
  }
  // ── layer mutual exclusion: the shell has five floating layers (section
  // dropdowns, bell popover, profile menu, help panel, App Launcher drawer).
  // Opening ANY of them closes all the others — never two at once. (The ⌘K
  // palette is a modal overlay above them; it closes them on open instead.)
  function closeAllLayers() {
    closeMenus(); closeNotifications(); closeProfile(); closeHelp(); closeDrawer(); closeShortcuts();
    if (siteSwitchPop()) closeSiteSwitch(false);   // bug hunt A11: Switch site is one of the layers too
    if (whichPop()) closeWhich(false);             // builder item 201: and Which client?
    closeDue(false);                               // sales item 123: and Due today
  }

  // ── command palette ──
  var pal;
  function openPalette() {
    if (window.ddsCreate && window.ddsCreate.isOpen()) window.ddsCreate.close();
    closeAllLayers();   // the palette is the front-most layer — no stacking under it
    if (!pal) {
      pal = el('<div class="dds-palette"><div class="box" role="dialog" aria-modal="true" aria-label="Search Studio OS"><div class="inrow">' + icon('search', 'pic') + '<input placeholder="Search people, websites, deals, messages…" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="dds-pal-list" aria-autocomplete="list"><button type="button" class="pclose">Cancel</button></div><div class="pstat"></div><div class="results" id="dds-pal-list" role="listbox" aria-label="Results"></div><p class="hint" aria-hidden="true"></p></div></div>');
      document.body.appendChild(pal);
      pal.addEventListener('click', function (e) {
        if (e.target === pal) return closePalette();
        if (e.target && e.target.closest && e.target.closest('.pclose')) return closePalette();   // a phone fills the screen with search: Cancel closes it
        var cr = e.target && e.target.closest ? e.target.closest('a.res[data-create]') : null;
        if (cr) { e.preventDefault(); openCreate(cr.getAttribute('data-create'), document.getElementById('dds-create')); return; }
        // builder item 804: the last row hands what was typed to Ask for help
        var ak = e.target && e.target.closest ? e.target.closest('a.res[data-ask]') : null;
        if (ak) { e.preventDefault(); openAsk(pal.querySelector('input').value, document.getElementById('dds-search')); return; }
        // item 84: "Open website" on a website row opens the live site, not the row's own place
        var alt = e.target && e.target.closest ? e.target.closest('.res [data-alt-href]') : null;
        if (alt) { e.preventDefault(); e.stopPropagation(); window.open(alt.getAttribute('data-alt-href'), '_blank', 'noopener'); return; }
        // a record selection feeds the Customers caret's "Recent" group
        var a = e.target && e.target.closest ? e.target.closest('a.res[data-rec-label]') : null;
        if (a) pushRecent(a.getAttribute('data-rec-label'), a.getAttribute('data-rec-href'));
      });
      pal.querySelector('input').addEventListener('input', function (e) { paintResults(e.target.value); });
      pal.querySelector('input').addEventListener('keydown', function (e) {
        var sel = pal.querySelector('.res.sel');
        if (e.key === 'Escape') return closePalette();
        if (e.key === 'Enter' && sel && sel.hasAttribute('data-create')) { e.preventDefault(); openCreate(sel.getAttribute('data-create'), document.getElementById('dds-create'), true); return; }
        if (e.key === 'Enter' && sel && sel.hasAttribute('data-ask')) { e.preventDefault(); openAsk(e.target.value, document.getElementById('dds-search')); return; }
        // Shift+Enter on a website row opens the site itself (its "Open website")
        if (e.key === 'Enter' && sel && e.shiftKey && sel.querySelector('[data-alt-href]')) { e.preventDefault(); window.open(sel.querySelector('[data-alt-href]').getAttribute('data-alt-href'), '_blank', 'noopener'); return; }
        if (e.key === 'Enter' && sel) {
          // builder item 201: a website place at studio level asks which client first
          if (!sel.hasAttribute('data-own-site') && whichClientWanted(sel.getAttribute('href'))) { e.preventDefault(); openWhichClient(sel.getAttribute('href'), null); return; }
          if (sel.hasAttribute('data-rec-label')) pushRecent(sel.getAttribute('data-rec-label'), sel.getAttribute('data-rec-href'));
          location.href = sel.getAttribute('href');
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault(); var all = [].slice.call(pal.querySelectorAll('.res')); if (!all.length) return;
          var i = all.indexOf(sel); i = e.key === 'ArrowDown' ? Math.min(all.length - 1, i + 1) : Math.max(0, i - 1);
          all.forEach(function (r) { r.classList.remove('sel'); r.setAttribute('aria-selected', 'false'); });
          var pick = all[i < 0 ? 0 : i]; pick.classList.add('sel'); pick.setAttribute('aria-selected', 'true');
          e.target.setAttribute('aria-activedescendant', pick.id);
          if (pick.scrollIntoView) pick.scrollIntoView({ block: 'nearest' });
          palHint();
        }
      });
    }
    pal.classList.add('open'); var inp = pal.querySelector('input'); inp.value = ''; paintResults(''); setTimeout(function () { inp.focus(); }, 20);
  }
  function closePalette() {
    if (!pal || !pal.classList.contains('open')) return;
    pal.classList.remove('open');
    // return focus to the control that opened it (same pattern as bell/profile)
    var s = document.getElementById('dds-search'); if (s) s.focus();
  }
  function hasFiles() { return (CTX && CTX.nav || []).some(function (s) { return s.key === 'files'; }); }
  // ── ⌘K across everything (sales item 84, Nov 2026) ──
  // Results come in groups under small headings (Places, People, Websites, Enquiries,
  // Deals and documents, Money, Projects, To-dos, Messages, Notes, Files, Actions), the
  // words typed in bold, an icon for each kind, and what it is on the right. A website
  // row carries "Open website" (Shift+Enter) beside opening it in Studio OS. A search
  // that couldn't run says so above the places; it never reads as "nothing matches".
  var PAL_GROUP = { places: 'Places', people: 'People', websites: 'Websites', enquiries: 'Enquiries', deals: 'Deals and documents', money: 'Money', projects: 'Projects', todos: 'To-dos', messages: 'Messages', notes: 'Notes', files: 'Files', actions: 'Actions' };
  var PAL_ICON = { customer: 'customers', contact: 'customers', website: 'website', enquiry: 'inbox', deal: 'pipeline', proposal: 'doc', estimate: 'doc', agreement: 'doc', invoice: 'money', page: 'money', project: 'projects', todo: 'todo', message: 'messages', note: 'note', action: 'plus', file: 'files', place: 'dot' };
  function palMark(text, q) {
    // the typed words in bold (escaped first); a phone typed as digits marks its digits in a written number
    var t = String(text == null ? '' : text), qq = String(q || '').trim();
    if (!qq) return esc(t);
    var at = t.toLowerCase().indexOf(qq.toLowerCase()), bare = window.ddsBare(t);
    if (at < 0 && bare.length === t.length) at = bare.indexOf(window.ddsBare(qq));   // sales item 413: José, for "jose"
    if (at >= 0) return esc(t.slice(0, at)) + '<b>' + esc(t.slice(at, at + qq.length)) + '</b>' + esc(t.slice(at + qq.length));
    var d = qq.replace(/\D/g, '');
    if (d.length >= 4 && /^[\d\s().+\-]+$/.test(qq)) {
      for (var i = 0; i < t.length; i++) {
        if (!/\d/.test(t[i])) continue;
        var j = i, got = '';
        while (j < t.length && got.length < d.length) { if (/\d/.test(t[j])) { if (t[j] !== d[got.length]) break; got += t[j]; } j++; }
        if (got === d) return esc(t.slice(0, i)) + '<b>' + esc(t.slice(i, j)) + '</b>' + esc(t.slice(j));
      }
    }
    return esc(t);
  }
  function palRow(o, n, q, selFirst) {
    var sel = selFirst ? ' sel' : '';
    var attrs = o.rec ? ' data-rec-label="' + esc(o.label) + '" data-rec-href="' + esc(o.href) + '"' : '';
    if (o.create) attrs += ' data-create="' + esc(o.create) + '"';
    if (o.own) attrs += ' data-own-site="1"';   // item 201: "Your studio’s own site" opens it, never asks which client
    var href = o.raw ? o.href : (/[?&]client=/.test(o.href) ? o.href : withScope(o.href));
    var alt = o.alt && o.alt.href ? '<span class="alt" data-alt-href="' + esc(o.alt.href) + '" title="Opens the website itself (Shift+Enter)">' + esc(o.alt.label || 'Open website') + '</span>' : '';
    return '<a class="res' + sel + '" id="dds-res-' + n + '" role="option" aria-selected="' + (selFirst ? 'true' : 'false') + '" href="' + esc(href) + '"' + attrs + '>'
      + '<span class="ri" aria-hidden="true">' + icon(PAL_ICON[o.kind] || 'dot', 'pic') + '</span>'
      + '<span class="rt"><span class="rl">' + palMark(o.label, q) + '</span>' + (o.snippet ? '<span class="rs">' + palMark(o.snippet, q) + '</span>' : '') + '</span>'
      + alt + '<span class="s">' + palMark(o.sub || '', q) + '</span></a>';
  }
  function palGroups(groups, q) {
    // groups: [[key, rows]]; one heading per group, the first row selected
    var n = 0, html = '';
    groups.forEach(function (g) {
      if (!g[1].length) return;
      var hid = 'dds-grp-' + g[0];
      html += '<div class="grp" role="group" aria-labelledby="' + hid + '"><div class="gh" id="' + hid + '" role="presentation">' + esc(PAL_GROUP[g[0]] || g[0]) + '</div>';
      g[1].forEach(function (o) { html += palRow(o, n, q, n === 0); n++; });
      html += '</div>';
    });
    return html;
  }
  function palHint() {
    var h = pal && pal.querySelector('.hint'); if (!h) return;
    var sel = pal.querySelector('.res.sel');
    h.textContent = '↑ ↓ to move · Enter to open · Esc to close' + (sel && sel.querySelector('[data-alt-href]') ? ' · Shift+Enter opens the website' : '');
  }
  var fileSearchTok = 0;
  // builder item 804: every search ends with Ask for help, which is handed what was typed; with
  // nothing else found it is the one answer (alone), and once the whole search has answered it is
  // already chosen (chosen), so Enter asks
  function palAsk(q, alone, chosen) {
    return '<div class="grp pask" role="group" aria-label="Ask for help">' + (alone ? '' : '<div class="gh" aria-hidden="true">Not what you need?</div>') +
      '<a class="res ask' + (chosen ? ' sel' : '') + '" id="dds-res-ask" role="option" aria-selected="' + (chosen ? 'true' : 'false') + '" href="/help.html" data-ask="1">' +
      '<span class="ri" aria-hidden="true">' + icon('help', 'pic') + '</span><span class="rt"><span class="rl">Ask for help</span><span class="rs">' + esc('\u201c' + String(q || '').trim() + '\u201d') + '</span></span><span class="s">Ask</span></a></div>';
  }
  function palNone(q) { return '<div class="none">Nothing matches \u201c' + esc(q) + '\u201d.</div>'; }
  // review of PR 715 (M1): what shows while records and files are still being read, where "Nothing matches" will go
  // (a line like it, no role: a results list holds only its groups and rows)
  function palWait() { return '<div class="none wait">Searching\u2026</div>'; }
  function paintResults(q) {
    var qq = String(q || '').trim().toLowerCase();
    // builder item 804: everyday words find their place (srMatch, above), the best first
    var list = srMatch(DESTS, qq);
    var box = pal.querySelector('.results');
    // builder item 800: a place's `say` is its second line ("Customer details" at the studio's level: pick a customer)
    var places = list.map(function (d) { return { kind: d.create ? 'action' : 'place', label: d.label, sub: d.section, snippet: d.say || '', href: d.href, create: d.create || '', raw: !!d.create, own: d.key === 'content' }; });
    var placesHtml = palGroups([['places', places]], q);
    var asks = qq && askShown();
    // review of PR 715 (M1): until the records and files answer, nothing is "Nothing matches" yet and Ask for help waits
    // unchosen, so Enter never hands what was typed (a client's name, their email) to the helper before their record could
    var reading = qq.length >= 2 && (hasFiles() || hasCrm());
    box.innerHTML = (qq && !places.length ? (reading ? palWait() : palNone(q)) : '') + placesHtml + (asks ? palAsk(q, !places.length, !places.length && !reading) : '');
    var stat = pal.querySelector('.pstat'); if (stat) stat.innerHTML = '';
    var inp0 = pal.querySelector('input'), sel0 = box.querySelector('.res.sel'); if (inp0) inp0.setAttribute('aria-activedescendant', sel0 ? sel0.id : '');
    palHint();
    // ── Records + Files: global search across CRM records (GET /crm/search) AND
    //    files (GET /assets?q=) — the Salesforce global-search pattern. Both join the
    //    SAME listbox contract as nav rows (role=option + id + aria-selected).
    var tok = ++fileSearchTok;
    if (reading) {
      var enc = encodeURIComponent(qq);
      // finding A15: both searches went out on every key press, so a seven-letter name sent
      // fourteen. Wait for a short pause in the typing; a newer key press cancels this one.
      new Promise(function (go) { setTimeout(go, 200); }).then(function () { return tok !== fileSearchTok ? [null, []] : Promise.all([
        hasCrm() ? api('/crm/search?q=' + enc).then(function (r) { return (r.ok && r.body && r.body.data) ? r.body.data : { failed: true }; }, function () { return { failed: true }; }) : Promise.resolve({ results: [] }),
        hasFiles() ? api('/assets?q=' + enc + '&limit=6').then(function (r) { return (r.ok && r.body && r.body.data && r.body.data.assets) || []; }, function () { return []; }) : Promise.resolve([]),
      ]); }).then(function (res) {
        if (tok !== fileSearchTok || !res[0]) return; // a newer keystroke won
        var crm = res[0], files = res[1];
        var recs = crm.results || [];
        var cur = pal.querySelector('.results'); if (!cur) return;
        // a search that couldn't run says so, above whatever places still match: just above the list, since a
        // results list holds only its groups and rows (review of PR 715)
        var note = crm.failed ? '<div class="pnote" role="status">' + icon('overview', 'pic') + '<span>We couldn\u2019t search just now. Try again in a moment.</span></div>' : '';
        if (!recs.length && !files.length && !note && !crm.partial && places.length) return;   // the places and Ask for help are drawn already
        var byGroup = {};
        recs.forEach(function (r) { var g = r.group || (r.kind === 'action' ? 'actions' : 'people'); (byGroup[g] = byGroup[g] || []).push({ kind: r.kind, label: r.label, sub: r.sub, href: r.href, snippet: r.snippet, alt: r.alt, rec: true }); });
        var order = ['places', 'people', 'websites', 'enquiries', 'deals', 'money', 'projects', 'todos', 'messages', 'notes', 'files', 'actions'];
        byGroup.places = places;
        byGroup.files = files.map(function (a) { return { kind: 'file', label: a.name || 'File', sub: a.in_use ? 'Files \u00b7 on your site' : 'Files', href: '/files.html?focus=' + a.id }; });
        var found = palGroups(order.map(function (k) { return [k, byGroup[k] || []]; }), q);
        // review of PR 715 (S1): a search that couldn't run says only that, never "Nothing matches"; Ask is chosen for
        // Enter only when the whole search answered and found nothing
        if (stat) stat.innerHTML = note;
        cur.innerHTML = (found ? found : crm.failed ? '' : palNone(q))
          + (crm.partial ? '<p class="pnote quiet">Some places couldn\u2019t be searched just now.</p>' : '')
          + (askShown() ? palAsk(q, !found, !found && !crm.failed && !crm.partial) : '');
        var inpF = pal.querySelector('input'); var firstSel = cur.querySelector('.res.sel');
        if (inpF) inpF.setAttribute('aria-activedescendant', firstSel ? firstSel.id : '');
        palHint();
      });
    }
  }
  function hasCrm() { return (CTX && CTX.nav || []).some(function (s) { return s.key === 'customers' || s.key === 'record'; }); }

  // ── B4: the attention badge refreshes when the tab comes back ───────────────
  // CTX.attention_count used to be baked in at page load and only moved on
  // navigation, so a client message could arrive, email the operator, and the
  // badge would still read stale while the tab sat open — the email beat the
  // badge. Refresh on RETURN TO THE TAB only.
  //
  // ENDPOINT: /portal/context. It is the only surface that produces
  // attention_count (workspace.ts computes it there via studioBellCount);
  // /portal/feed returns the bell RAIL — notices, approvals, moments — and no
  // count, and it is not cheaper (its own ~14-query wave plus a content-tree
  // read). Reusing the count's own endpoint keeps one source of truth.
  //
  // NO INTERVAL, deliberately: a polling timer would have a backgrounded tab
  // generating traffic forever, against the single most expensive read in the
  // app. visibilitychange fires only when someone actually comes back.
  //
  // THROTTLE: at most one read per 60s, and the window is CLAIMED BEFORE the
  // request goes out — so a tab-flipper cannot stack requests, and a failing
  // endpoint waits out the full window instead of being retried on every flip.
  // boot() primes the clock because boot's own /portal/context read IS a read of
  // this endpoint; a badge is therefore never more than ~60s stale.
  //
  // DEGRADES SILENTLY: a failed, non-OK, malformed or non-numeric response is
  // NOT a zero. Anything short of a good number leaves the last good badge
  // exactly where it is, and nothing here can throw into the shell.
  var ATTENTION_THROTTLE_MS = 60000;
  var lastAttentionAt = 0;
  function markAttentionFresh() { lastAttentionAt = Date.now(); }
  function paintBell() {
    var b = document.getElementById('dds-bell');
    if (b) { b.innerHTML = bellInner(badgeCount()); b.setAttribute('aria-label', bellLabel(badgeCount())); }
    paintMobileInboxDot();
  }
  // bug hunt A7: the phone bar's Inbox number was drawn once at boot; it follows the bell now
  function paintMobileInboxDot() {
    var lbl = document.querySelector('#dds-mbar a[data-mbar="inbox"] .mlbl'); if (!lbl) return;
    var n = badgeCount(), dot = lbl.querySelector('.mdot');
    if (n > 0) { if (!dot) { lbl.appendChild(document.createTextNode(' ')); dot = document.createElement('span'); dot.className = 'mdot'; lbl.appendChild(dot); } dot.textContent = n > 9 ? '9+' : String(n); }
    else if (dot) { if (dot.previousSibling && dot.previousSibling.nodeType === 3) dot.previousSibling.remove(); dot.remove(); }
  }
  // Final pass (Nov 8, batch B): at STUDIO level /portal/context no longer
  // builds the needs-you list on every page boot. It hands back the kept total
  // (null when none is kept yet) and attention_stale; the shell then reads just
  // the total (/agency/needs-you?only=total) behind the page. Home reads the
  // whole list anyway and hands the bell its number (ddsBellSet), so the shell
  // skips its own read there. Every new number also goes out as 'dds:attention'
  // for a page that shows it (Analytics' "things need you" line).
  function studioTotals() { return !!(CTX && CTX.is_agency && !(CTX.scope && CTX.scope.site_id) && typeof CTX.attention_stale === 'boolean'); }
  function setAttention(n) {
    if (!CTX || typeof n !== 'number' || !isFinite(n) || n < 0) return;   // anything short of a good number keeps the last good badge
    var changed = n !== CTX.attention_count;
    CTX.attention_count = n; CTX.attention_stale = false;
    try { window.__ddsContext = CTX; } catch (_) { /* */ }
    keepContext(ctxKeptAt);
    if (changed) paintBell();
    try { document.dispatchEvent(new CustomEvent('dds:attention', { detail: n })); } catch (_) { /* */ }
  }
  var pageSetBell = false, pendingBell = null;
  // the Nov 30 speed test: a page that reads the whole list itself (Home, the Inbox) says so, as
  // window.__ddsEarly.bell (its own script can run before this deferred file), so the shell never
  // reads the total behind it; the page then hands the bell the number (ddsBellSet), or asks the
  // bell to read it when its own read failed (ddsBellRefresh). The list is asked for once.
  function bellFromPage() { return pageSetBell || !!(window.__ddsEarly && window.__ddsEarly.bell); }
  window.ddsBellSet = function (n) {
    pageSetBell = true; markAttentionFresh();
    if (!CTX) { pendingBell = n; return; }                        // the page beat the shell's own boot read — applied when it lands
    setAttention(Number(n));
  };
  // sales item 222: the bell asks on this device's own day, as Home does (agency.html dayQ), so its
  // count and Home's agree after 4 pm in Burbank instead of following London's day
  function bellDay() {
    var d = new Date();
    return 'today=' + d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + '&tzo=' + d.getTimezoneOffset();
  }
  function readStudioTotal(fresh) {
    return api('/agency/needs-you?only=total&' + bellDay() + (fresh ? '&fresh=1' : '')).then(function (r) {
      if (r && r.ok && r.body && r.body.data) setAttention(r.body.data.total);
    })['catch'](function () { /* keep the last good badge */ });
  }
  // Oct 2026 review: a page that just CLEARED a needs-you item (the Inbox
  // resolving a support request) can ask for the badge now, past the throttle.
  window.ddsBellRefresh = function () { lastAttentionAt = 0; refreshAttention(true); };
  function refreshAttention(changed) {
    if (!TOKEN || !CTX) return;                                   // signed out, or the minimal shell — nothing to refresh
    if (Date.now() - lastAttentionAt < ATTENTION_THROTTLE_MS) return;
    markAttentionFresh();                                         // claim the window BEFORE the request
    if (studioTotals()) { try { readStudioTotal(!!changed); } catch (_) { /* */ } return; }   // batch B: just the studio's total
    try {
      api('/portal/context').then(function (r) {
        if (!r || !r.ok || !r.body || !r.body.data) return;        // a failed read is not "nothing needs you"
        var n = r.body.data.attention_count;
        if (typeof n !== 'number' || !isFinite(n) || n < 0) return; // keep the last good badge
        if (!CTX || n === CTX.attention_count) return;
        CTX.attention_count = n;
        try { window.__ddsContext = CTX; } catch (_) { /* */ }
        paintBell();                                              // badge only — never a full re-render
        keepContext(ctxKeptAt);
      })['catch'](function () { /* keep the last good badge */ });
    } catch (_) { /* the shell must never break over its own badge */ }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') refreshAttention();
  });

  // ── notifications (lazy; reuses /portal/feed — no new system) ──
  // Benchmark 8 — the bell grows up: three tabs (All · Needs you · Updates),
  // "Mark read" distinct from "Clear", and a priority tier (approvals + money)
  // that sits on top with a stronger left accent. The rows are the SAME feed
  // rows every other surface reads; each arrives tagged `tier` and `priority`
  // by routes/workspace.ts. The Inbox stays the one place for conversations —
  // the bell is the glance, and its footer still sends you there.
  var notif, bellTab = 'all', bellRows = [], bellReach = '';
  var BELL_READ_KEY = 'dds-bell-read';
  var NOTICE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function bellRead() { try { return JSON.parse(localStorage.getItem(BELL_READ_KEY) || 'null') || null; } catch (_) { return null; } }
  // "Mark read" is the operator's own read mark, kept locally: the rows dim and
  // the badge quiets until the server's count CHANGES (something new arrived,
  // or something cleared). The server's number itself is never touched — a
  // marked-read invoice is still unpaid, and the Inbox still lists it.
  function markBellRead() {
    var ids = bellRows.map(function (r) { return r.id; }).filter(Boolean);
    try { localStorage.setItem(BELL_READ_KEY, JSON.stringify({ count: (CTX && CTX.attention_count) || 0, ids: ids, at: Date.now() })); } catch (_) { /* */ }
    paintBell(); paintBellRows();
  }
  function badgeCount() {
    var n = (CTX && CTX.attention_count) || 0, m = bellRead();
    return (m && typeof m.count === 'number' && m.count === n) ? 0 : n;
  }
  function setExpanded(id, open) { var b = document.getElementById(id); if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false'); }
  // Builder item 201: the bell and account panels sit at the end of the page, so Tab from the
  // last control (or Shift+Tab from the first) closes the panel and puts focus back on its button,
  // instead of walking off the page.
  function tabOutCloses(pop, close, triggerId) {
    pop.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = [].filter.call(pop.querySelectorAll('a[href],button:not([disabled]),input:not([disabled])'), function (n) { return n.tabIndex >= 0 && n.getClientRects().length; });
      if (!f.length || document.activeElement !== (e.shiftKey ? f[0] : f[f.length - 1])) return;
      e.preventDefault(); close();
      var b = document.getElementById(triggerId); if (b) b.focus();
    });
  }
  // one row shape for every kind of feed item the bell draws
  function shapeBellRows(d, revr) {
    var out = [];
    var at = function (href) { return revr ? '/client.html' : withScope(href || '/today.html'); };
    (d.notices || []).forEach(function (n) {
      out.push({ id: String(n.id || ''), at: n.created_at || '', href: at(n.href), title: n.headline || 'Needs a look', sub: n.body || '', tier: n.tier === 'update' ? 'update' : 'needs_you', priority: !!n.priority, clearable: NOTICE_ID_RE.test(String(n.id || '')) && n.dismissible !== false });
    });
    // An approval tap lands on the thing that RESOLVES it (file → Files,
    // connected → Connections, infra → the Foundations desk) — never a generic landing.
    (d.pending_approvals || []).forEach(function (p) {
      var target = revr ? '/client.html' : (p.href ? p.href : p.kind === 'connected' ? '/connections.html' : p.kind === 'file' ? '/files.html' : '/presence.html#foundations');
      out.push({ id: 'approval:' + String(p.id || ''), href: revr ? target : withScope(target), title: 'Waiting for approval', sub: p.title || 'A change is ready', tier: 'needs_you', priority: true, clearable: false });
    });
    (d.moments || []).slice(0, 4).forEach(function (m) {
      out.push({ id: 'moment:' + String(m.id || ''), href: at('/today.html'), title: m.headline || 'A moment', sub: m.summary || '', tier: 'update', priority: false, clearable: false });
    });
    // priority first, then the asks, then the updates — stable within each band
    return out.map(function (r, i) { r.i = i; return r; }).sort(function (a, b) {
      var ka = (a.priority ? 0 : 2) + (a.tier === 'needs_you' ? 0 : 1), kb = (b.priority ? 0 : 2) + (b.tier === 'needs_you' ? 0 : 1);
      return ka - kb || a.i - b.i;
    });
  }
  // Studio level: the needs-you rows (one per thing, money first) + the feed's news.
  function studioBellRows(d, ny) {
    // builder list item 126: a client site's new enquiries fold into one line in the bell,
    // naming the site, the number and one link ("3 new enquiries on Bacchus Kitchen");
    // Home keeps a row for each, with its own Reply
    var all = (ny.rows || []).concat(ny.rest || []), bySite = {}, folded = {}, needs = [];
    all.forEach(function (n) { if (n && n.kind === 'enquiry' && n.site_id) (bySite[n.site_id] = bySite[n.site_id] || []).push(n); });
    all.forEach(function (n) {
      var g = n && n.kind === 'enquiry' && n.site_id ? bySite[n.site_id] : null;
      if (g && g.length > 1) {
        if (folded[n.site_id]) return;
        folded[n.site_id] = true;
        needs.push({ id: 'need:enquiries:' + n.site_id, href: '/inbox.html?client=' + encodeURIComponent(n.site_id) + '#enquiries', title: g.length + ' new enquiries on ' + (n.name || 'a client’s site'), sub: g[0].when ? 'The oldest: ' + String(g[0].when).replace(/^\w/, function (c) { return c.toLowerCase(); }) : '', go: 'Reply', tier: 'needs_you', priority: false, clearable: false });
        return;
      }
      needs.push({ id: 'need:' + String(n.key || ''), href: n.href || '/agency.html', title: (n.name ? n.name + ' — ' : '') + (n.what || ''), sub: n.when || '', tier: 'needs_you', priority: n.kind === 'money', clearable: false });
    });
    var news = shapeBellRows({ notices: (d.notices || []).filter(function (n) { return n.tier === 'update'; }) }, false);
    // builder list item 47: news per client site, each naming the site and opening the right
    // place inside it; the server carries ?client=. Item 126: the server folds repeats and
    // words each line (title), and names its one link (link): "3 new bookings on Bacchus Kitchen"
    var perSite = (ny.news || []).map(function (n) {
      return { id: 'news:' + String(n.id || n.site_id + ':' + n.kind), at: n.at || '', href: n.href || ('/today.html?client=' + encodeURIComponent(n.site_id)), title: n.title || ((n.name ? n.name + ' — ' : '') + (n.headline || '')), sub: n.title ? (n.sub || '') : (n.body || ''), go: n.link || '', tier: 'update', priority: false, clearable: false };
    });
    return needs.concat(perSite).concat(news);
  }
  // sales item 283: an update says when it happened ("Dec 2, 10:14 AM"); none had a day or a time
  function bellWhen(at) {
    var t = Date.parse(String(at || '')); if (!isFinite(t)) return '';
    var d = new Date(t), now = new Date();
    var day = d.toDateString() === now.toDateString() ? 'Today' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
    return day + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  function bellRowHtml(r, seen) {
    var when = r.tier === 'update' ? bellWhen(r.at) : '';
    var sub = (r.sub ? esc(r.sub) : '') + (r.go ? (r.sub ? ' · ' : '') + '<span class="go">' + esc(r.go) + '</span>' : '') + (when ? (r.sub || r.go ? ' · ' : '') + '<span class="when">' + esc(when) + '</span>' : '');
    return '<a class="row' + (r.priority ? ' pri' : '') + (seen ? ' seen' : '') + '" data-tier="' + r.tier + '" href="' + esc(r.href) + '"><b>' + esc(r.title) + '</b>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</a>';
  }
  function paintBellRows() {
    if (!notif) return;
    var body = notif.querySelector('.body'); if (!body) return;
    var m = bellRead(), seenIds = {};
    (m && m.ids || []).forEach(function (id) { seenIds[id] = 1; });
    var list = bellRows.filter(function (r) { return bellTab === 'all' || r.tier === bellTab; });
    var out = list.map(function (r) { return bellRowHtml(r, !!seenIds[r.id]); }).join('');
    // PR 719's reach: a Home that reads only the clients' sites never says nothing needs you (review of 719, S7)
    var siteOnly = !!bellReach && bellReach !== 'full';
    var empty = bellTab === 'update' ? 'No updates right now.' : bellTab === 'needs_you' ? (siteOnly ? 'Nothing on your clients’ sites needs you right now. To-dos and the studio’s money aren’t shown here.' : 'Nothing needs you right now.') : 'You’re all caught up.';
    body.innerHTML = out || '<div class="muted">' + empty + '</div>';
    Array.prototype.forEach.call(notif.querySelectorAll('.tabs [role=tab]'), function (t) {
      var on = t.getAttribute('data-tab') === bellTab;
      t.setAttribute('aria-selected', on ? 'true' : 'false'); t.setAttribute('tabindex', on ? '0' : '-1'); t.classList.toggle('on', on);
    });
    var clr = notif.querySelector('#dds-bell-clear');
    if (clr) { var can = bellRows.some(function (r) { return r.clearable; }); clr.disabled = !can; clr.title = can ? 'Clear the rows that can be cleared by hand' : 'Nothing here can be cleared by hand — money and approvals clear when they are resolved'; }
    var mr = notif.querySelector('#dds-bell-read');
    if (mr) mr.disabled = !bellRows.length;
  }
  // "Clear" dismisses every row the server lets a hand dismiss — the SAME rule
  // Today's "Done" buttons follow (a real notice id + dismissible). Approvals,
  // money and the synthetic rows stay: they clear when the thing is resolved.
  function clearBell() {
    var targets = bellRows.filter(function (r) { return r.clearable; });
    if (!targets.length) return;
    var btn = notif.querySelector('#dds-bell-clear'); if (btn) btn.disabled = true;
    Promise.all(targets.map(function (r) {
      return window.ddsApi('/commerce/notices/dismiss', { method: 'POST', body: { id: r.id } }).then(function (res) { return res && res.ok ? r.id : null; });
    })).then(function (done) {
      var gone = {}; done.forEach(function (id) { if (id) gone[id] = 1; });
      var n = Object.keys(gone).length;
      bellRows = bellRows.filter(function (r) { return !gone[r.id]; });
      paintBellRows();
      if (n) { if (window.ddsToast) window.ddsToast(n === 1 ? 'Cleared.' : 'Cleared ' + n + '.'); window.ddsBellRefresh(); }
      else if (window.ddsToast) window.ddsToast('Couldn’t clear those just now — try again in a moment.', 'err');
    });
  }
  function toggleNotifications(viaKey) {
    if (notif && notif.classList.contains('open')) { notif.classList.remove('open'); setExpanded('dds-bell', false); return; }
    closeAllLayers();
    if (!notif) {
      notif = el('<div class="dds-pop dds-bell-pop" role="region" aria-label="Notifications"><h4>Needs a look</h4>' +
        '<div class="tabs" role="tablist" aria-label="Notification views"><button type="button" role="tab" data-tab="all" aria-selected="true">All</button><button type="button" role="tab" data-tab="needs_you" aria-selected="false">Needs you</button><button type="button" role="tab" data-tab="update" aria-selected="false">Updates</button></div>' +
        '<div class="body"><div class="muted">Loading…</div></div>' +
        '<div class="acts"><button type="button" id="dds-bell-read" disabled>Mark read</button><button type="button" id="dds-bell-clear" disabled>Clear</button></div></div>');
      document.body.appendChild(notif);
      // a line that opens a place on this very page left the bell open over it (builder item 905)
      notif.addEventListener('click', function (e) { e.stopPropagation(); if (e.target.closest('a') && !e.metaKey && !e.ctrlKey) closeNotifications(); });
      Array.prototype.forEach.call(notif.querySelectorAll('.tabs [role=tab]'), function (t) {
        t.addEventListener('click', function () { bellTab = t.getAttribute('data-tab'); paintBellRows(); t.focus(); });
      });
      // the tablist keyboard contract: arrows move between tabs
      notif.querySelector('.tabs').addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        var tabs = [].slice.call(notif.querySelectorAll('.tabs [role=tab]')), i = tabs.indexOf(document.activeElement);
        if (i < 0) return; e.preventDefault();
        var j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : (i - 1 + tabs.length) % tabs.length;
        bellTab = tabs[j].getAttribute('data-tab'); paintBellRows(); tabs[j].focus();
      });
      notif.querySelector('#dds-bell-read').addEventListener('click', markBellRead);
      notif.querySelector('#dds-bell-clear').addEventListener('click', clearBell);
      tabOutCloses(notif, closeNotifications, 'dds-bell');
    }
    notif.classList.add('open');
    setExpanded('dds-bell', true);
    if (viaKey) { var tab0 = notif.querySelector('.tabs [role=tab][aria-selected="true"]') || notif.querySelector('.tabs [role=tab]'); if (tab0) tab0.focus(); }
    // Sales review item 11: at STUDIO level the badge is the studio's one
    // needs-you list, so the Needs-you tab lists exactly those rows (the same
    // read Home heads its list with); Updates keeps the news from the feed.
    var studioLevel = !!(CTX && CTX.is_agency && !(CTX.scope && CTX.scope.site_id));
    // Final pass (Nov 8, batch B): at studio level ONE call. /agency/needs-you
    // builds the studio's feed anyway and sends its update rows along
    // (update_notices); an older server without them gets the feed as before.
    var nyP = studioLevel ? api('/agency/needs-you?' + bellDay()) : Promise.resolve(null);
    var feedP = studioLevel ? nyP.then(function (x) {
      var dd = x && x.ok && x.body && x.body.data;
      return (dd && Array.isArray(dd.update_notices)) ? { ok: true, status: 200, body: { data: { notices: dd.update_notices } } } : api('/portal/feed');
    }) : api('/portal/feed');
    Promise.all([feedP, nyP]).then(function (res) {
      var r = res[0], ny = res[1];
      if (ny && ny.ok && ny.body && ny.body.data) setAttention(Number(ny.body.data.total));   // the list in the bell and its badge agree
      var body = notif.querySelector('.body');
      // A FAILED read is not an empty one — never claim "caught up" on an error.
      if (!r.ok || (ny && !ny.ok)) { body.innerHTML = '<div class="muted">We couldn’t check just now — try again in a moment.</div>'; return; }
      var d = r.body.data || {};
      // A reviewer's whole world is client.html — every bell row lands THERE
      // (the owner pages these rows normally target are 403 walls for them).
      var revr = (CTX && CTX.site_role === 'client_reviewer') || (CTX && CTX.is_managed_client);
      bellReach = ny && ny.body && ny.body.data && ny.body.data.reach ? String(ny.body.data.reach) : '';
      bellRows = ny ? studioBellRows(d, (ny.body && ny.body.data) || {}) : shapeBellRows(d, revr);
      // A read lands each time the bell opens. Someone already tabbing through the panel kept
      // their place only if nothing they were on was drawn again: the Inbox link was swapped for
      // a new one, so focus fell to the page and Tab no longer closed the panel (Dec 2026).
      var wasIn = notif.contains(document.activeElement);
      paintBellRows();
      // W4: the bell is the quick glance; the Inbox is the complete "everything that
      // needs you" (also client messages, surveys, new leads). Send them to the one
      // place rather than have two surfaces compete. A client's "one place" is their
      // updates page — never the owner Inbox.
      var foot = notif.querySelector('.foot');
      if (!foot) { foot = el('<a class="row foot" style="text-align:center;font-weight:600;color:var(--dds-accent,#5b3fa0)"></a>'); notif.appendChild(foot); }
      // builder 806 (round ten, home-r10): at studio level the bell's Needs you is Home's list, so its foot opens Home
      foot.setAttribute('href', revr ? '/client.html' : studioLevel ? '/agency.html' : withScope('/inbox.html'));
      if (studioLevel) foot.setAttribute('data-noscope', '1');
      // builder item 202: inside a client that page is their Messages, the name their menu uses
      foot.textContent = revr ? 'See all your updates →' : studioLevel ? 'See what needs you on Home →' : (CTX && CTX.scope && CTX.scope.name ? 'See everything in Messages →' : 'See everything in your Inbox →');
      if (wasIn && !notif.contains(document.activeElement)) { var tab = notif.querySelector('.tabs [role=tab][aria-selected="true"]'); if (tab) tab.focus(); }   // a row they were on was drawn again
    });
  }
  function closeNotifications() { if (notif) notif.classList.remove('open'); setExpanded('dds-bell', false); }

  // ── in-app "how do I…?" helper (HELP-1) ─────────────────────────────────────
  // A grounded product-help panel: type a question, the server (/help/ask) matches
  // it to a curated answer with a deep link straight to the right screen. Deterministic
  // and honest — no invented features; the full Help page is always one tap away.
  // Distinct from the site-aware Concierge; this is help ABOUT the product.
  var help, helpTok = 0;
  var HELP_IN = 'width:100%;box-sizing:border-box;margin:var(--dds-s2,8px) 0;padding:var(--dds-s2,8px) 10px;border:1px solid var(--dds-line,#e5e5e5);border-radius:var(--dds-r,8px);font:inherit;font-size:14px;background:var(--dds-card,#fff);color:inherit';
  var HELP_CHIP = 'font:inherit;font-size:12.5px;margin:var(--dds-s1,4px) var(--dds-s1,4px) 0 0;padding:var(--dds-s1,4px) var(--dds-s3,12px);border-radius:999px;border:1px solid var(--dds-line,#ddd);background:transparent;color:inherit;cursor:pointer';
  var HELP_LINK = 'display:inline-block;margin:6px var(--dds-s2,8px) 0 0;font-weight:600;font-size:13px;color:var(--dds-accent,#5b3fa0);text-decoration:none';
  // ── Ask for help (builder item 799, Figma PC6veAy1hwHicCZCP5SS47 frames 1:2 and 2:310) ──
  // A labelled "Ask for help" at the foot of the menu, above Settings; Ask on a phone's bottom
  // bar; the ? on the website editor's top bar on a phone; the account menu's first row; and the
  // end of a search that found nothing: each opens the one helper, window.ddsHelp.open(question),
  // which ask-help.js brings (builder item 797, ask-r10). That file loads on the first press, the
  // way the shell's other late scripts do. Until it is there, or when it can't load, the press
  // opens the "How do I…?" panel below, with the question already asked. (window.ddsAsk is
  // shell-kit.js's small prompt box, a different thing: the helper never touches it.)
  var ASK_SRC = '/ask-help.js?v=e4407fc4', askLoad = null, helpFrom = null;
  // everyone the studio's helper is for: not a studio's client looking at what was shared with them
  function askShown() { return !!CTX && !isReviewerCtx(); }
  function askReady() { return !!(window.ddsHelp && typeof window.ddsHelp.open === 'function'); }
  function loadAsk() {
    if (askReady()) return Promise.resolve(true);
    // review of PR 715: one script tag a page, whatever becomes of it (a press used to add another each time
    // the helper hadn't come); without the helper, the panel below answers every press
    if (!askLoad) askLoad = new Promise(function (resolve) {
      var sc = document.createElement('script');
      sc.src = ASK_SRC; sc.async = true;
      sc.onload = sc.onerror = function () { resolve(); };
      document.head.appendChild(sc);
    });
    return askLoad.then(askReady);
  }
  function openAsk(question, opener) {
    var q = String(question || '').trim();
    if (pal && pal.classList.contains('open')) { pal.classList.remove('open'); }
    closeAllLayers();
    return loadAsk().then(function (ok) {
      if (ok) { try { window.ddsHelp.open(q, opener || null); return true; } catch (_) { /* the panel below answers instead */ } }   // builder 797: focus goes back to the opener
      showHelp(q, opener || null);
      return false;
    });
  }
  // today's "How do I…?" panel, opened (never toggled shut), asked the question when there is one
  function showHelp(q, opener) {
    if (!(help && help.classList.contains('open'))) togglePanel();
    helpFrom = opener && opener.focus ? opener : null;
    if (q) { var i = help.querySelector('#dds-help-q'); if (i) i.value = q; askHelp(q); }
  }
  // the account menu's Ask for help row calls this: the panel shuts if it is open, else the helper opens
  function toggleHelp() {
    if (help && help.classList.contains('open')) { closeHelp(); return; }
    openAsk('', document.getElementById('dds-profile'));
  }
  // today's "How do I…?" panel itself (Ask for help's stand-in until ask-help.js is there)
  function togglePanel() {
    if (help && help.classList.contains('open')) { closeHelp(); return; }
    closeAllLayers();
    if (!help) {
      help = el('<div class="dds-pop" role="region" aria-label="Ask for help"><h4>How do I…?</h4>' +
        '<input id="dds-help-q" type="text" placeholder="Ask a question — e.g. change my hours" aria-label="Ask a how-to question" autocomplete="off" style="' + HELP_IN + '">' +
        '<div class="body" id="dds-help-body"></div>' +
        '<a class="row" href="/help.html" style="text-align:center;font-weight:600;color:var(--dds-accent,#5b3fa0)">Open full Help →</a></div>');
      document.body.appendChild(help);
      help.addEventListener('click', function (e) { e.stopPropagation(); });
      var inp = help.querySelector('#dds-help-q'); var deb;
      inp.addEventListener('input', function () { clearTimeout(deb); var v = inp.value; deb = setTimeout(function () { askHelp(v); }, 250); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(deb); askHelp(inp.value); } else if (e.key === 'Escape') { closeHelp(); var t = helpButton(); if (t) t.focus(); } });
    }
    help.classList.add('open'); setExpanded('dds-help', true);
    helpSuggest();
    setTimeout(function () { var i = help.querySelector('#dds-help-q'); if (i) i.focus(); }, 20);
  }
  function closeHelp() { if (help) help.classList.remove('open'); setExpanded('dds-help', false); }
  // where focus goes back to: what opened it (Ask for help, a phone's Ask), else the ? button, else the account menu
  function helpButton() {
    if (helpFrom && helpFrom.isConnected && helpFrom.getClientRects().length) return helpFrom;
    var t = document.getElementById('dds-help'); return (t && t.getClientRects().length) ? t : document.getElementById('dds-profile');
  }
  function helpSuggest() {
    var body = help.querySelector('#dds-help-body');
    var qs = ['Change my hours', 'Publish my changes', 'Set up booking', 'Send an update', 'Connect a service'];
    body.innerHTML = '<div class="muted" style="font-size:12px;margin-bottom:2px">Popular questions</div>' +
      qs.map(function (q) { return '<button type="button" class="dds-help-chip" style="' + HELP_CHIP + '">' + esc(q) + '</button>'; }).join('');
    Array.prototype.forEach.call(body.querySelectorAll('.dds-help-chip'), function (b) {
      b.addEventListener('click', function () { var i = help.querySelector('#dds-help-q'); i.value = b.textContent; askHelp(b.textContent); });
    });
  }
  function askHelp(q) {
    q = String(q || '').trim();
    var body = help.querySelector('#dds-help-body');
    if (q.length < 2) { helpSuggest(); return; }
    var tok = ++helpTok;
    body.innerHTML = '<div class="muted" style="font-size:12px">Looking…</div>';
    window.ddsApi('/help/ask', { method: 'POST', body: { question: q } }).then(function (r) {
      if (tok !== helpTok) return;
      var d = (r && r.body && r.body.data) || {};
      // builder item 597: the box's foot is the one "Open full Help"; an answer's own copy said it twice
      var links = (d.links || []).filter(function (l) { return !/^\/help(\.html)?([?#]|$)/.test(String((l && l.href) || '')); }).map(function (l) {
        var href = String(l.href || '');
        return '<a style="' + HELP_LINK + '" href="' + esc(href.charAt(0) === '/' ? withScope(href) : href) + '">' + esc(l.label) + ' →</a>';
      }).join('');
      body.innerHTML = '<div style="font-size:13.5px;line-height:1.55">' + esc(d.answer || 'Open the full Help below for more.') + '</div>' +
        (links ? '<div style="margin-top:4px">' + links + '</div>' : '');
    }).catch(function () {
      if (tok !== helpTok) return;
      body.innerHTML = '<div style="font-size:13.5px;line-height:1.55">Couldn’t reach help just now — open the full Help below.</div>';
    });
  }

  // ── profile / context menu (role, edition, agency, sign out) ──
  var prof;
  function toggleProfile(viaKey) {
    if (prof && prof.classList.contains('open')) { prof.classList.remove('open'); setExpanded('dds-profile', false); return; }
    closeAllLayers();
    if (!prof) { prof = el('<div class="dds-pop" role="region" aria-label="Account menu"></div>'); document.body.appendChild(prof); prof.addEventListener('click', function (e) { e.stopPropagation(); }); tabOutCloses(prof, closeProfile, 'dds-profile'); }
    setExpanded('dds-profile', true);
    var email = (sb && sb.__email) || 'Signed in';
    var role = (CTX && CTX.site_role) || '';
    // Item 96: the role and the plan in words, not their codes ("business owner · presence")
    var ROLE_WORDS = { business_owner: 'Owner', business_staff: 'Team member', client_reviewer: 'Client', developer: 'Developer' };
    var roleWord = ROLE_WORDS[role] || (role ? role.replace(/_/g, ' ').replace(/^\w/, function (c) { return c.toUpperCase(); }) : '');
    // builder item 426: the plan in the words Sites uses ("Website + tools plan"), none with no plan on
    // file; only a server from before it (no plan_words) still sends just the edition's name
    var planW = CTX ? ('plan_words' in CTX ? CTX.plan_words : CTX.edition_name) : '';
    var plan = (planW && role !== 'client_reviewer') ? planW + ' plan' : '';
    // builder item 201: Help first. A phone (under 420px) has no room for the ? button, and the
    // first-day tour has always said help lives in this menu. Builder item 799: it is Ask for help,
    // the same helper as the menu's button.
    var rows = askShown() ? '<a class="row" href="/help.html" id="dds-help-row">Ask for help<span class="sub">Type what you need in your own words</span></a>' : '';
    if (CTX && CTX.is_agency) rows += '<a class="row" href="/agency.html">Studio</a>' +
      // item 44: the Sites page in one click, from anywhere
      '<a class="row" href="/sites.html" id="dds-all-sites">All sites<span class="sub">Every website you look after</span></a>';
    // builder 784b (people-r10): Switch studio, for someone on two or more studios' teams. A pick pins this tab to that
    // studio (shell-kit.js ddsPickStudio sends it with every call), remembers it and opens its Home; other tabs keep theirs.
    if (CTX && Array.isArray(CTX.studios) && CTX.studios.length > 1 && window.ddsPickStudio) rows += '<div class="dds-studio-head" style="padding:var(--dds-s2,8px) var(--dds-s4,16px) 2px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dds-soft,#8a8198)">Switch studio</div>' +
      CTX.studios.map(function (st) { return '<a class="row" href="#" data-studio="' + esc(st.agency_id) + '"' + (st.current ? ' aria-current="true"' : '') + '>' + esc(st.name) + '<span class="sub">' + esc(st.role_words + (st.current ? ' · here now' : '')) + '</span></a>'; }).join('');
    // Item 96: the platform's health door, for staff only. It sat on the studio's
    // Home as "Platform: 3 areas need a look", staff wording on the owner's page.
    if (CTX && CTX.is_operator) rows += '<a class="row" href="/admin-health.html" id="dds-health-row">Health Center<span class="sub" id="dds-health-sub"></span></a>';
    // Architecture v1.0: utility destinations (Connections, Settings, Help) live here.
    // Multi-item groups get a quiet header so a long menu stays scannable.
    UTILS.forEach(function (sec) {
      var vis = visibleItems(sec);
      if (vis.length > 1) rows += '<div style="padding:var(--dds-s2,8px) var(--dds-s4,16px) 2px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dds-soft,#8a8198)">' + esc(sec.label) + '</div>';
      vis.forEach(function (i) { rows += '<a class="row" href="' + esc(withScope(i.href)) + '">' + esc(i.label) + (i.desc ? '<span class="sub">' + esc(i.desc) + '</span>' : '') + '</a>'; });
    });
    // Notifications toggle (Web Push) — reviewers don't get it (their world is
    // one calm page). Label reflects current permission/subscription state.
    if (!isReviewerCtx() && 'serviceWorker' in navigator && 'PushManager' in window) {
      rows += '<a class="row" href="#" id="dds-notif-toggle">' + (pushOn ? 'Turn off notifications' : 'Turn on notifications') + '</a>';
    }
    // Light / Dark / System — the styling for both themes has always shipped;
    // this row makes the choice reachable (clients get it too — it's their eyes).
    rows += '<a class="row" href="#" id="dds-theme-toggle">' + esc(themeLabel()) + '</a>';
    // Re-take the first-login tour any time (it marks itself seen on finish/skip)
    if (tourAvailable()) rows += '<a class="row" href="#" id="dds-tour-again">Show me around</a>';
    if (whatsNewWho()) rows += '<a class="row" href="#" id="dds-new-row">What’s new<span class="sub">Changes to your tools, week by week</span></a>';
    rows += '<a class="row" href="mailto:support@davisdigitalstudio.com">Support</a>';
    rows += '<a class="row" href="#" id="dds-signout">Sign out</a>';
    prof.innerHTML = '<div class="who"><div class="n">' + esc(email) + '</div><div class="r">' + esc([roleWord, plan].filter(Boolean).join(' · ')) + '</div></div>' + rows;
    prof.classList.add('open');
    if (viaKey) { var r0 = prof.querySelector('a.row'); if (r0) r0.focus(); }
    var hr = document.getElementById('dds-help-row');
    if (hr) hr.addEventListener('click', function (e) { e.preventDefault(); closeProfile(); toggleHelp(); });
    [].forEach.call(prof.querySelectorAll('[data-studio]'), function (a) { a.addEventListener('click', function (e) { e.preventDefault(); if (a.getAttribute('aria-current') === 'true') { closeProfile(); return; } window.ddsPickStudio(a.getAttribute('data-studio'), ctxUid); }); });   // builder 784b
    if (document.getElementById('dds-health-row')) api('/admin/health-center').then(function (r) {
      var sub = document.getElementById('dds-health-sub'); if (!sub || !r.ok) return;
      var areas = (r.body && r.body.data && Array.isArray(r.body.data.areas)) ? r.body.data.areas : [];
      var n = areas.filter(function (a) { return a && a.state === 'attention'; }).length;
      sub.textContent = n ? n + (n === 1 ? ' area needs' : ' areas need') + ' a look' : 'All clear';
      // builder item 360: those areas are on Health's second tab, so the row opens it
      var hr = document.getElementById('dds-health-row'); if (hr && n) hr.setAttribute('href', '/admin-health.html#behind');
    });
    var nt = document.getElementById('dds-notif-toggle');
    if (nt) nt.addEventListener('click', function (e) { e.preventDefault(); togglePush(); });
    var th = document.getElementById('dds-theme-toggle');
    if (th) th.addEventListener('click', function (e) { e.preventDefault(); cycleTheme(); th.textContent = themeLabel(); });
    var wr = document.getElementById('dds-new-row');
    if (wr) wr.addEventListener('click', function (e) { e.preventDefault(); var op = document.getElementById('dds-profile'); closeProfile(); openWhatsNew(op); });
    var ta = document.getElementById('dds-tour-again');
    if (ta) ta.addEventListener('click', function (e) { e.preventDefault(); var op = document.getElementById('dds-profile'); closeProfile(); try { startTour(op); } catch (_) { /* */ } });
    var so = document.getElementById('dds-signout');
    // Sign out to the RIGHT door: clients back to the client door, everyone else
    // (owners, team, agency) to the Studio OS door.
    var door = ((CTX && CTX.site_role === 'client_reviewer') || (CTX && CTX.is_managed_client)) ? '/portal.html' : '/studio.html';
    if (so) so.addEventListener('click', function (e) {
      e.preventDefault();
      // PII: recent-record names must not persist for the next user of a shared machine
      try { localStorage.removeItem(RECENTS_KEY); } catch (_) { /* */ }
      try { indexedDB.deleteDatabase('dds-pictures'); } catch (_) { /* builder item 504: the Sites pictures kept here go too */ }
      // builder 728 (review 05 #8): this phone's alerts stop first, so the next person here doesn't get them (two seconds at most)
      stopPushHere().then(function () {
        window.ddsContextForget();
        // builder item 737 (review Dec 13, 21 #17h): offline, signing out failed and the press did nothing. This
        // device is signed out whatever the server says; only the other devices' sign-ins wait for a connection.
        var go = function () { location.href = door; };
        var localOnly = function () { try { return Promise.resolve(sb.auth.signOut({ scope: 'local' })).then(go, go); } catch (_) { go(); } };
        if (sb) Promise.resolve(sb.auth.signOut()).then(function (r) { if (r && r.error) return localOnly(); go(); }, localOnly); else go();
      });
    });
  }
  // builder 728: at sign-out, this device's alert subscription is taken off the server and the browser. Two
  // seconds at most: signing out never waits longer on it.
  function stopPushHere() {
    if (!('serviceWorker' in navigator)) return Promise.resolve();
    var work = navigator.serviceWorker.getRegistration().then(function (reg) {
      return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
    }).then(function (sub) {
      if (!sub) return;
      var ep = sub.endpoint;
      return Promise.resolve(window.ddsApi('/push/unsubscribe', { method: 'POST', scope: '', body: { endpoint: ep } })).catch(function () {}).then(function () { return sub.unsubscribe(); });
    }).catch(function () {});
    return Promise.race([work, new Promise(function (r) { setTimeout(r, 2000); })]);
  }
  function closeProfile() { if (prof) prof.classList.remove('open'); setExpanded('dds-profile', false); }
  document.addEventListener('click', function () { closeNotifications(); closeProfile(); closeHelp(); closeShortcuts(); });
  // Escape closes whatever shell popover is open (WCAG 1.4.13) and returns
  // focus to its trigger so a keyboard user isn't stranded.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    // an open context-bar dropdown closes back to its trigger even when focus
    // wandered outside the menu (the menu's own keydown handles the inside case)
    var openSec = root && root.querySelector ? root.querySelector('.dds-nav .sec.open') : null;
    if (openSec) { var sb0 = openSec.querySelector('button[data-sec]'); closeMenus(); if (sb0) sb0.focus(); }
    if (notif && notif.classList.contains('open')) { closeNotifications(); var b1 = document.getElementById('dds-bell'); if (b1) b1.focus(); }
    if (prof && prof.classList.contains('open')) { closeProfile(); var b2 = document.getElementById('dds-profile'); if (b2) b2.focus(); }
    if (help && help.classList.contains('open')) { closeHelp(); var b3 = helpButton(); if (b3) b3.focus(); }
    if (keys && keys.classList.contains('open')) closeShortcuts();
    if (whichPop()) closeWhich(true);   // builder item 201
    if (duePop && duePop.classList.contains('open')) closeDue(true);   // sales item 123
    // ⌘K palette too — its input handles Escape while focused, but the dialog must
    // also close when focus is elsewhere (closePalette returns focus to its trigger).
    if (pal && pal.classList.contains('open')) closePalette();
  });

  // ── Keyboard beyond ⌘K (benchmark item 10) ──────────────────────────────────
  // Three plain keys on every signed-in page: `/` opens the search (the ⌘K
  // input), `?` opens a small sheet listing what exists, `n` fires the page's
  // own "New" action. Plain keys only — nothing while typing in a field,
  // nothing with a modifier held, nothing while the palette or the tour is
  // up. Pages need no change: `n` finds a [data-new] element, else the first
  // visible "+ …" / "New …" / "Add …" button, a filled one first.
  var keys;
  function typingIn(t) {
    if (!t || !t.tagName) return false;
    var tag = t.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!t.isContentEditable;
  }
  function modalOpen() { return !!((pal && pal.classList.contains('open')) || tour || (window.ddsCreate && window.ddsCreate.isOpen())); }
  var NEW_RE = /^(\+|new\b|add\b)/i;
  function onScreen(n) { return !!(n && n.getClientRects && n.getClientRects().length); }
  function findNewAction() {
    var marked = document.querySelector('[data-new]');
    if (marked && onScreen(marked)) return marked;
    var all = document.querySelectorAll('button, a[href]'), first = null;
    for (var i = 0; i < all.length; i++) {
      var n = all[i];
      if (n.closest && n.closest('#dds-shell, .dds-pop, .dds-palette, .dds-drawer, #dds-mbar')) continue;
      if (!onScreen(n) || n.disabled) continue;
      if (!NEW_RE.test(String(n.textContent || '').trim())) continue;
      if (/(^|\s)(primary|filled)(\s|$)/.test(String(n.className || ''))) return n;
      if (!first) first = n;
    }
    return first;
  }
  window.ddsNewAction = findNewAction;   // read by tests; pages never need it
  // The Inbox's own keys (inbox.html wires them) are LISTED here, not rebuilt.
  var INBOX_KEYS = [['↑ ↓', 'Move between conversations'], ['Enter', 'Open the conversation'], ['Esc', 'Close a menu or sheet']];
  function keyRow(r) { return '<div class="row krow"><kbd>' + esc(r[0]) + '</kbd><span>' + esc(r[1]) + '</span></div>'; }
  function toggleShortcuts() {
    if (keys && keys.classList.contains('open')) { closeShortcuts(); return; }
    closeAllLayers();
    if (!keys) {
      keys = el('<div class="dds-pop dds-keys" role="dialog" aria-label="Keyboard shortcuts" tabindex="-1"><h4>Keyboard shortcuts</h4><div class="body"></div><button type="button" class="row kclose" id="dds-keys-close">Close</button></div>');
      document.body.appendChild(keys);
      keys.addEventListener('click', function (e) { e.stopPropagation(); });
      keys.querySelector('#dds-keys-close').addEventListener('click', closeShortcuts);
    }
    var rows = [[/Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘K' : 'Ctrl K', 'Search Studio OS'], ['/', 'Search'], ['n', 'New — the page’s + button'], ['?', 'These shortcuts'], ['Esc', 'Close whatever is open']];
    if (canCreate()) rows.splice(3, 0, ['c', 'Create — log a call, a deal, an invoice, a project…']);
    var html = rows.map(keyRow).join('');
    if (normalizePath(location.pathname) === '/inbox') html += '<div class="grp">In the Inbox</div>' + INBOX_KEYS.map(keyRow).join('');
    keys.querySelector('.body').innerHTML = html;
    keys.classList.add('open');
    try { keys.focus(); } catch (_) { /* */ }
  }
  function closeShortcuts() { if (keys) keys.classList.remove('open'); }
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || !CTX) return;   // signed out / minimal shell: no app keys
    if (typingIn(e.target)) return;
    if (e.key === '/') { if (modalOpen()) return; e.preventDefault(); openPalette(); }
    else if (e.key === '?') { if (modalOpen()) return; e.preventDefault(); toggleShortcuts(); }
    else if (e.key === 'c' && !e.shiftKey && canCreate()) { if (modalOpen()) return; e.preventDefault(); openCreate('', document.getElementById('dds-create'), true); }
    else if (e.key === 'n' && !e.shiftKey) {
      if (modalOpen()) return;
      var t = findNewAction();
      if (!t) { if (window.ddsToast) window.ddsToast('Nothing to create on this page.'); return; }
      e.preventDefault(); closeAllLayers();
      t.click(); try { t.focus(); } catch (_) { /* */ }
    }
  });

  // ── Web Push opt-in (notifications when the app is closed) ──────────────────
  var pushOn = false;
  function isReviewerCtx() { return (CTX && CTX.site_role === 'client_reviewer') || (CTX && CTX.is_managed_client); }
  function urlB64ToU8(s) { var pad = '='.repeat((4 - s.length % 4) % 4); var b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')); var u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function refreshPushState() {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.ready) return;
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (s) { pushOn = !!s; }).catch(function () { pushOn = false; });
  }
  function togglePush() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(false);
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription().then(function (existing) {
        if (existing) {
          // turn OFF
          var ep = existing.endpoint;
          return existing.unsubscribe().then(function () {
            pushOn = false;
            return window.ddsApi('/push/unsubscribe', { method: 'POST', scope: '', body: { endpoint: ep } }).then(function (r) { window.ddsToast && window.ddsToast(r && r.ok ? 'Notifications turned off' : 'Notifications are off on this device, but we couldn’t tell the server just now.', r && r.ok ? undefined : 'err'); closeProfile(); });
          });
        }
        // turn ON — fetch the VAPID key, request permission, subscribe, save.
        return fetch(FN + '/push/key', { headers: { 'Authorization': 'Bearer ' + SUPABASE_KEY, 'apikey': SUPABASE_KEY } })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            var key = j && j.data && j.data.key;
            if (!j || !j.data || !j.data.enabled || !key) { window.ddsToast && window.ddsToast('Notifications aren’t switched on yet.', 'err'); return; }
            return Notification.requestPermission().then(function (perm) {
              if (perm !== 'granted') { window.ddsToast && window.ddsToast('Notifications need permission — allow them in your browser.', 'err'); return; }
              return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToU8(key) }).then(function (sub) {
                var j2 = sub.toJSON();
                return window.ddsApi('/push/subscribe', { method: 'POST', scope: '', body: { endpoint: j2.endpoint, keys: j2.keys } })
                  .then(function (r) {
                    // builder 728 (review 21 #5): "on" only when the server saved this phone; otherwise the browser lets go again
                    if (!r || !r.ok) { return sub.unsubscribe().catch(function () {}).then(function () { pushOn = false; window.ddsToast && window.ddsToast('Couldn’t turn notifications on just now. Try again in a moment.', 'err'); }); }
                    pushOn = true; window.ddsToast && window.ddsToast('Notifications on — we’ll ping you when something needs you.'); closeProfile();
                  });
              });
            });
          });
      });
    }).catch(function () { window.ddsToast && window.ddsToast('Couldn’t change notifications just now.', 'err'); }).then(function () { return pushOn; });
  }
  // builder item 202: Settings' Notifications holds the same switch as the account menu's row
  window.ddsPush = {
    supported: function () { return !isReviewerCtx() && 'serviceWorker' in navigator && 'PushManager' in window; },
    // the browser's own answer, else (no worker within a moment) what this tab last knew
    state: function () {
      if (!('serviceWorker' in navigator) || !navigator.serviceWorker.ready) return Promise.resolve(pushOn);
      return Promise.race([
        navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (s) { pushOn = !!s; return pushOn; }, function () { return pushOn; }),
        new Promise(function (r) { setTimeout(function () { r(pushOn); }, 1500); }),
      ]);
    },
    toggle: togglePush,
  };

  // ── Menu: the whole list of places (builder item 165, Figma 296:109) ─────────
  // ONE element serves both: ≥761px it is the sidebar Menu button's click-invoked
  // popover (every place grouped by section — the burger's old mega-list);
  // ≤760px it is a sheet that rises from the bottom when the bottom bar's Menu is
  // pressed: "Menu" over a row per place, each with its icon — the same places as
  // the sidebar on a computer. The bar stays above the sheet, so Menu closes what it
  // opened, and a tap on the dimmed page above it only closes it.
  var drawer, drawerOpener = '';
  function ensureDrawer() {
    if (drawer) return;
    drawer = el('<div class="dds-drawer" id="dds-drawer" role="navigation" aria-label="Menu"><div class="dsheet"><h2 class="dh">Menu</h2><div class="dlist"></div></div></div>');
    // clicks INSIDE the panel (links navigate) must not bubble to the
    // document-level outside-click closer; the dimmed page around the phone's
    // sheet is the panel's own box, and a tap there closes it without reaching
    // whatever is underneath
    drawer.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target === drawer) { closeDrawer(); var b = document.getElementById(drawerOpener || 'dds-waffle'); if (b) b.focus(); }
    });
    // slice-2 popup contract: arrows move between the panel's links
    drawer.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      var links = [].slice.call(drawer.querySelectorAll('a'));
      var i = links.indexOf(document.activeElement);
      e.preventDefault();
      if (links.length) links[e.key === 'ArrowDown' ? Math.min(i + 1, links.length - 1) : Math.max(i - 1, 0)].focus();
    });
    // focus Tabbing out of the panel closes it (no stuck-open panel + stale
    // aria-expanded). Focus is NOT stolen back on this path. A NULL
    // relatedTarget is NOT "focus left the document": on iOS Safari a tap does
    // not focus a link, it only blurs the current element — closing here would
    // set display:none between pointerdown and click, so the tap misses the
    // item and falls through to the page underneath. Only a demonstrable move
    // to an element OUTSIDE the panel closes it; a move INTO the panel (or onto
    // either trigger — its click handles the toggle) keeps it.
    drawer.addEventListener('focusout', function (e) {
      if (!drawer.classList.contains('open')) return;
      var to = e.relatedTarget;
      if (!to) return;                        // iOS tap / focus left the document — keep open
      if (drawer.contains(to) || to.id === 'dds-waffle' || to.id === 'dds-mbar-menu') return;
      closeDrawer();
    });
    document.body.appendChild(drawer);
  }
  function closeDrawer() {
    if (drawer && drawer.classList.contains('open')) {
      drawer.classList.remove('open');
      document.documentElement.classList.remove('dds-menu-on');
      setExpanded('dds-waffle', false); setExpanded('dds-mbar-menu', false);
    }
  }
  // Escape closes the panel and returns focus to whichever control opened it
  // (waffle or the mobile Menu) — WCAG 1.4.13 / the slice-2 popup contract.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !drawer || !drawer.classList.contains('open')) return;
    closeDrawer(); var b = document.getElementById(drawerOpener || 'dds-waffle'); if (b) b.focus();
  });
  // outside click closes the open panel (the waffle/Menu triggers stopPropagation)
  document.addEventListener('click', closeDrawer);
  function toggleDrawer(nav, openerId) {
    if (drawer && drawer.classList.contains('open')) { closeDrawer(); return; }
    closeAllLayers();
    drawerOpener = openerId || 'dds-waffle';
    var activeKey = activeItemKey(location.pathname, nav);
    // same split as the bar: the SECTION marks active (heading emphasis — covers
    // /crm.html record pages), item aria-current only on a genuine href match
    var secKey = activeSectionKey(nav, activeKey);
    // Oct 2026 nav cut: the drawer follows the menu's lists — hidden (⌘K-only)
    // items are not drawn. Builder item 799 (Figma PC6veAy1hwHicCZCP5SS47 frame 2:367):
    // every place is a tile, three to a row, under the menu's headings (Clients, Sales),
    // and the foot's places (Your website, Settings) join the last row, "More" in a
    // studio's menu, so Settings is on the first screen of a phone.
    var drawnSecs = (nav || []).filter(function (s) { return visibleItems(s).length; });
    var prim = drawnSecs.filter(function (s) { return !s.utility; }), util = drawnSecs.filter(function (s) { return s.utility; });
    var runs = navRuns(prim);
    if (util.length) { var last = runs[runs.length - 1]; if (last && last[0] === 'more') last[1] = last[1].concat(util); else runs.push(['more', util]); }
    var tile = function (s, i, solo) {
      return '<a class="tile' + (i.key === activeKey ? ' here' : '') + '" href="' + esc(withScope(i.href)) + '"' + (i.key === activeKey ? ' aria-current="page"' : '') + '>' + icon(solo ? navIcon(s.key) : navIcon(i.key)) + '<span class="dl">' + esc(solo ? s.label : i.label) + '</span></a>';
    };
    var html = runs.map(function (run, n) {
      var g = run[0], tiles = run[1].map(function (s) { var vis = visibleItems(s); return vis.map(function (i) { return tile(s, i, vis.length === 1); }).join(''); }).join('');
      var head = g ? '<p class="t" id="dds-tg-' + esc(g) + '-' + n + '">' + esc(GROUP_WORDS[g] || g) + '</p>' : '';
      var act = run[1].some(function (s) { return s.key === secKey; }) ? ' active' : '';
      return '<div class="g tg' + act + '"' + (g ? ' role="group" aria-labelledby="dds-tg-' + esc(g) + '-' + n + '"' : '') + '>' + head + '<div class="tgrid">' + tiles + '</div></div>';
    }).join('');
    ensureDrawer();
    drawer.querySelector('.dlist').innerHTML = (sidebarMode() ? '' : roleCardHtml(true)) + html;   // builder item 220: a phone's Menu says the role too
    drawer.classList.add('open');
    document.documentElement.classList.add('dds-menu-on');
    setExpanded('dds-waffle', true); setExpanded('dds-mbar-menu', true);
    var f = drawer.querySelector('a'); if (f) f.focus();
  }

  // ── SC-1 (global): carry the agency drill-in scope on EVERY static app link ──
  // Nav/bell/palette links already scope via withScope(); this covers the page-
  // authored anchors ("← Back to Today", empty-state CTAs, rail exits) that were
  // the one systematic leak — a scoped operator must never silently switch
  // tenants by tapping a hardcoded exit.
  // customers.html is deliberately EXCLUDED: it is the agency-portfolio roster,
  // fetched via /studio/customers keyed on agency_site_id=eq.{site}. Carrying a
  // drilled LEAF client's scope onto "← Customers" / "Open Customers" resolves
  // that query to the leaf (no sub-customers) → an empty roster, stranding the
  // operator. Those two anchors are the intended escape hatch UP to the full
  // list, so they must stay unscoped. (broadcasts stays: its handler is per-site,
  // so a drilled scope correctly shows that client's broadcasts.)
  var APP_PAGES = /^\/(today|presence|crm|contacts|broadcasts|pipeline|leads|projects|inbox|files|visual-studio|analytics|schedule|connections|sharing|attention|approval-center|timeline|upcoming|business-insights|content-tree|snapshot-history|website-health|changes)\.html/;
  function carryScopeGlobally() {
    var s = scopeId(); if (!s) return;
    document.querySelectorAll('a[href^="/"]').forEach(function (a) {
      var h = a.getAttribute('href') || '';
      // data-noscope: the anchor addresses a specific record exactly as cached
      // (the Customers caret's recents) — re-scoping it would resolve the record
      // against the wrong tenant. Skip; a recent navigates as originally stored.
      if (a.hasAttribute('data-noscope') || !APP_PAGES.test(h) || h.indexOf('client=') >= 0) return;
      a.setAttribute('href', withScope(h));
    });
  }
  document.addEventListener('DOMContentLoaded', carryScopeGlobally);
  // re-apply after page re-renders (delegated, cheap, debounced by rAF)
  (function () {
    var pend = false;
    var mo2 = (typeof MutationObserver !== 'undefined') ? new MutationObserver(function () {
      if (pend || !scopeId()) return; pend = true;
      (window.requestAnimationFrame || setTimeout)(function () { pend = false; carryScopeGlobally(); });
    }) : null;
    if (mo2) document.addEventListener('DOMContentLoaded', function () { if (document.body) mo2.observe(document.body, { childList: true, subtree: true }); });
  })();

  // ── boot ──
  // Make every signed-in page installable as the "Studio OS" app — inject the
  // workspace manifest + iOS install meta into <head> centrally (the public site
  // keeps its own manifest; these tags only exist on shelled pages).
  function ensureInstallable() {
    try {
      var head = document.head; if (!head) return;
      if (!head.querySelector('link[rel="manifest"][href="/manifest-app.json"]')) {
        // replace any existing (public-site) manifest link so the app identity wins
        var old = head.querySelector('link[rel="manifest"]'); if (old) old.remove();
        var m = document.createElement('link'); m.rel = 'manifest'; m.href = '/manifest-app.json'; head.appendChild(m);
      }
      var add = function (sel, make) { if (!head.querySelector(sel)) head.appendChild(make()); };
      add('link[rel="apple-touch-icon"]', function () { var l = document.createElement('link'); l.rel = 'apple-touch-icon'; l.href = '/icon-192.png'; return l; });
      add('meta[name="apple-mobile-web-app-capable"]', function () { var t = document.createElement('meta'); t.name = 'apple-mobile-web-app-capable'; t.content = 'yes'; return t; });
      add('meta[name="apple-mobile-web-app-title"]', function () { var t = document.createElement('meta'); t.name = 'apple-mobile-web-app-title'; t.content = 'Studio OS'; return t; });
      add('meta[name="mobile-web-app-capable"]', function () { var t = document.createElement('meta'); t.name = 'mobile-web-app-capable'; t.content = 'yes'; return t; });
      if (!head.querySelector('meta[name="theme-color"]')) { var tc = document.createElement('meta'); tc.name = 'theme-color'; tc.content = '#5b3fa0'; head.appendChild(tc); }
    } catch (_) { /* best-effort */ }
  }

  function mountFrame() {
    ensureInstallable();
    root = document.getElementById('dds-shell');
    if (!root) { root = document.createElement('div'); root.id = 'dds-shell'; document.body.insertBefore(root, document.body.firstChild); }
    document.documentElement.classList.add('dds-has-shell');
    // Visual refresh: the left sidebar (shell.css ≥761px). The website builder
    // keeps the top bar — it has its own left rail — and embedded frames have
    // no chrome at all.
    // Look refresh E: dds-app marks the same pages for shell.css's shared page anatomy
    // (the builder pre-stamps dds-side for the frame but keeps its own controls)
    if (location.pathname.indexOf('/presence') !== 0 && !document.documentElement.classList.contains('dds-embed')) document.documentElement.classList.add('dds-side', 'dds-app');
    // A11y (central): give EVERY shelled page a skip link + a main landmark
    // without editing each one. The page's primary container is #main on most
    // pages; fall back to .wrap or a real <main>. role=main is the ARIA landmark
    // screen-reader users jump to; the skip link is the first focusable element.
    try {
      var mainEl = document.getElementById('main') || document.querySelector('main') || document.querySelector('.wrap');
      if (mainEl) {
        if (mainEl.tagName !== 'MAIN' && !mainEl.getAttribute('role')) mainEl.setAttribute('role', 'main');
        if (!mainEl.id) mainEl.id = 'dds-main-target';
        if (!mainEl.hasAttribute('tabindex')) mainEl.setAttribute('tabindex', '-1');
        if (!document.getElementById('dds-skip')) {
          var skip = el('<a id="dds-skip" href="#' + mainEl.id + '" class="dds-skip">Skip to content</a>');
          document.body.insertBefore(skip, document.body.firstChild);
        }
      }
    } catch (_) { /* a11y enhancement is best-effort */ }
  }
  function minimalShell() {
    // Builder item 192: nobody is signed in. Leave this page's address for the studio's
    // sign-in page, which takes the person back here once they're in (studio.html).
    if (!TOKEN) try { localStorage.setItem('dds-studio-return', JSON.stringify({ path: location.pathname + location.search + location.hash, at: Date.now() })); } catch (_) {}
    if (!saidNo && signInKept()) { menuLater(); return; }
    root.innerHTML = '<a class="dds-brand" href="/"><span class="mark">S</span>Studio OS</a><div style="flex:1"></div><a class="dds-ic" href="/help.html" aria-label="Help">?</a><a class="dds-ic" href="/studio.html" aria-label="Sign in">◐</a>';
  }

  // ── Builder item 677 (F301): signed in, and the menu couldn't be read just now ──
  // No connection, the server out, or a sign-in that couldn't be renewed this minute. That read as signed out: no menu, a
  // "Sign in" link, and nothing asked again. Now the frame asks again by itself, after a second, then less and less often,
  // and at once when the connection comes back or the person comes back to the tab. From the second miss it says so, with
  // a button. The page is left as it is, with whatever was typed.
  var menuMisses = 0, menuTimer = 0, askSoon = false, inFrame = false;
  // the sign-in library keeps a sign-in on this device until they sign out or the service refuses it
  function signInKept() { if (TOKEN) return true; try { return !!localStorage.getItem('dds-portal-auth'); } catch (_) { return false; } }
  function menuLater() {
    var say = root.querySelector('.dds-nomenu');
    if (!say) {
      root.innerHTML = '<a class="dds-brand" href="/"><span class="mark">S</span>Studio OS</a><div style="flex:1"></div><span class="dds-nomenu" role="status"></span><a class="dds-ic" href="/help.html" aria-label="Help">?</a>';
      say = root.querySelector('.dds-nomenu');
    }
    var again = say.querySelector('button');
    if (again) again.textContent = 'Try again';
    else if (menuMisses) {
      say.innerHTML = 'Couldn’t load the menu. <button type="button">Try again</button>';
      say.querySelector('button').addEventListener('click', function () { this.textContent = 'Trying…'; askMenu(); });
    }
    clearTimeout(menuTimer);
    var wait = [1000, 3000, 10000, 30000][menuMisses++] || 60000;
    menuTimer = setTimeout(askMenu, askSoon ? 1000 : wait); askSoon = false;
  }
  function askMenu() {
    if (!menuTimer) { askSoon = true; return; }   // one is on its way, and never two at once: if it fails, the next goes in a second
    clearTimeout(menuTimer); menuTimer = 0;
    noteKeyboard();
    openMenu();
  }
  // is the keyboard in the frame, while the menu isn't there yet? Looked at when a try goes out and again when it is answered
  function noteKeyboard() { inFrame = !!root.querySelector('.dds-nomenu') && root.contains(document.activeElement); }
  window.addEventListener('online', askMenu);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') askMenu(); });
  // the menu is drawn over the button: a keyboard that was on it goes to the menu's start, not to the top of the page
  document.addEventListener('dds:context', function () {
    if (inFrame && (!document.activeElement || document.activeElement === document.body)) {   // one that is hidden at this width takes no focus: on to the next
      Array.prototype.some.call(root.querySelectorAll('a,button'), function (el) { el.focus({ preventScroll: true }); return document.activeElement === el; });
    }
    inFrame = false;
  });

  // Builder item 191: two-step sign-in is on and this device hasn't had the code from the
  // phone yet, so the server treats it as signed out. The studio's sign-in page asks for
  // the code, then brings them back here (dds-studio-return, as for anyone signed out).
  // The sign-in kept on this device says so, with no call: a fresh sign-in carries the
  // person's factors, and the token says whether the code was typed (aal2).
  function secondStepDue(sess) {
    try {
      var f = (sess && sess.user && sess.user.factors) || [];
      if (!f.some(function (x) { return x && x.status === 'verified'; })) return false;
      return JSON.parse(atob(String(sess.access_token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal !== 'aal2';
    } catch (_) { return false; }
  }
  function toSecondStep() {
    // never twice in a row: if the sign-in page sent them straight back, the page shows signed out
    try { if (Date.now() - Number(sessionStorage.getItem('dds-step-sent') || 0) < 30000) { saidNo = true; minimalShell(); return; } sessionStorage.setItem('dds-step-sent', String(Date.now())); } catch (_) { /* */ }
    try { localStorage.setItem('dds-studio-return', JSON.stringify({ path: location.pathname + location.search + location.hash, at: Date.now() })); } catch (_) { /* */ }
    location.replace('/studio.html');
  }

  // ── PT-5: contextual onboarding — teach in context, show ONCE, disappear ────
  // Declarative + reuses the shell: any page marks a `.dds-hint[data-hint]`
  // element (hidden) next to the thing it explains. We reveal unseen ones with a
  // "Got it", remember the dismissal, and never show it again. No tour, no steps.
  function hintsSeen() { try { return JSON.parse(localStorage.getItem('dds-hints') || '{}'); } catch (_) { return {}; } }
  function markHint(k) { try { var s = hintsSeen(); s[k] = 1; localStorage.setItem('dds-hints', JSON.stringify(s)); } catch (_) { /* */ } seenToAccount('hint:' + k); }
  // Sales review item 27 (Nov 2026), the builder's rule (contextHint) for every
  // page: ONE tip per visit, and a tip that was shown is retired when the page is
  // left, Got it or not. "Notes here stay private…" came back on every visit to a
  // record, and the bell tip on every Home, because only Got it retired them.
  var hintThisVisit = '';
  window.addEventListener('pagehide', function () { if (hintThisVisit) markHint(hintThisVisit); });
  // Builder item 612: on a phone a tip sits in the page, at the top of its content, so it never covers
  // a menu, the reply box or Send (on the record it sat over all three, fixed above the tab bar). Wider
  // screens keep the floating pill; Edit mode places its own.
  function hintInPage(node) {
    try {
      if (window.innerWidth > 760 || document.documentElement.classList.contains('dc-edit')) return;
      var main = document.getElementById('main') || document.querySelector('main');
      if (!main || !main.parentNode) return;
      main.parentNode.insertBefore(node, main);
      node.classList.add('dds-hint-in');
    } catch (_) { /* */ }
  }
  function attachDismiss(node, key) {
    hintThisVisit = key;
    hintInPage(node);
    var x = document.createElement('button');
    // no aria-label: the visible text IS the accessible name (WCAG 2.5.3 —
    // an aria-label here would make "Got it" unmatchable by voice control).
    x.className = 'x'; x.type = 'button'; x.textContent = 'Got it';
    x.addEventListener('click', function () { markHint(key); node.classList.remove('show'); setTimeout(function () { node.remove(); }, 200); });
    node.appendChild(x);
    requestAnimationFrame(function () { node.classList.add('show'); });
  }
  // declarative page-level hints (marked in the HTML). One at a time; never intrusive.
  function scanHints() {
    if (tour) return;   // Phase 4: never stack a hint on top of the first-login tour
    var seen = hintsSeen();
    Array.prototype.forEach.call(document.querySelectorAll('.dds-hint[data-hint]:not(.dds-live)'), function (node) {
      var key = node.getAttribute('data-hint');
      if (!key || seen[key]) { node.remove(); return; }
      if (hintThisVisit) return;   // one tip per visit; the next waits for the next visit
      if (document.querySelector('.dds-hint.show')) return;   // only one hint visible at once
      node.classList.add('dds-live'); node.hidden = false; attachDismiss(node, key);
    });
  }
  // imperative: teach the moment a context opens (a Studio-OS view, a desk).
  window.ddsHint = function (key, html) {
    var seen = hintsSeen();
    if (!key || seen[key]) return false;
    if (tour) return false;   // Phase 4: the tour is already teaching — one thing at a time
    if (hintThisVisit) return false;   // one tip per visit
    if (document.querySelector('.dds-hint.show')) return false;   // never stack
    var bar = el('<div class="dds-hint dds-live" role="note"><span class="t"></span></div>');
    bar.setAttribute('data-hint-key', key);
    bar.querySelector('.t').innerHTML = html;
    document.body.appendChild(bar); attachDismiss(bar, key);
    return true;
  };

  // ── Builder item 612: "seen" kept on the account ──────────────────────────────
  // A tip that was shown, and the welcome tour once finished or skipped, stay seen on every
  // phone and browser the person signs in on (the phone pass, Nov 30: the six-step tour started
  // again on a phone after months of use). The list lives in the person's own account notes
  // (the sign-in's user_metadata.dds_seen, set with sb.auth.updateUser, which changes no other
  // note), as "hint:<key>" and "tour:<role>". When the page knows who is signed in, the list is
  // merged into this browser's copy before a tour or a tip decides, and what only this browser
  // knew goes to the account. A browser that can't reach it keeps its own copy, as before.
  var SEEN_MAX = 60, accountSeen = null, seenWaiting = [], seenSendT = 0;
  function localSeen() {
    var out = Object.keys(hintsSeen()).map(function (k) { return 'hint:' + k; });
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i) || ''; if (k.indexOf('dds-toured:') === 0 && localStorage.getItem(k)) out.push('tour:' + k.slice(11)); } } catch (_) { /* */ }
    return out;
  }
  function seenSend() {
    clearTimeout(seenSendT);
    seenSendT = setTimeout(function () {
      try { var p = sb.auth.updateUser({ data: { dds_seen: accountSeen.slice(-SEEN_MAX) } }); if (p && p.catch) p.catch(function () { /* kept in this browser */ }); } catch (_) { /* */ }
    }, 300);
  }
  function seenFromAccount(user) {
    try {
      if (!user || !sb || !sb.auth || typeof sb.auth.updateUser !== 'function') return;
      var md = user.user_metadata || {}, acct = Array.isArray(md.dds_seen) ? md.dds_seen.filter(function (t) { return typeof t === 'string'; }) : [];
      var hints = hintsSeen(), more = false;
      acct.forEach(function (t) {
        if (t.indexOf('hint:') === 0 && !hints[t.slice(5)]) { hints[t.slice(5)] = 1; more = true; }
        else if (t.indexOf('tour:') === 0) { try { localStorage.setItem('dds-toured:' + t.slice(5), '1'); } catch (_) { /* */ } }
      });
      if (more) { try { localStorage.setItem('dds-hints', JSON.stringify(hints)); } catch (_) { /* */ } }
      // a tip that came up before the account was read, and was seen on another device, goes
      Array.prototype.forEach.call(document.querySelectorAll('.dds-hint.dds-live'), function (n) {
        var k = n.getAttribute('data-hint') || n.getAttribute('data-hint-key');
        if (k && hints[k] && acct.indexOf('hint:' + k) >= 0) { if (hintThisVisit === k) hintThisVisit = ''; n.remove(); }
      });
      accountSeen = acct.slice();
      localSeen().concat(seenWaiting).forEach(function (t) { if (accountSeen.indexOf(t) < 0) accountSeen.push(t); });
      seenWaiting = [];
      if (accountSeen.length > acct.length) seenSend();
    } catch (_) { /* the tips must never break the shell */ }
  }
  function seenToAccount(tag) {
    try {
      if (accountSeen === null) { if (seenWaiting.indexOf(tag) < 0) seenWaiting.push(tag); return; }   // sent once the account is read
      if (accountSeen.indexOf(tag) >= 0) return;
      accountSeen.push(tag); seenSend();
    } catch (_) { /* */ }
  }

  // ── First-login tour: a short walk around the chrome, once per role ─────────
  // PT-5 hints teach page-by-page; nothing TOURED the chrome on first arrival.
  // Trigger: after /portal/context loads, if 'dds-toured:<role>' is absent and
  // this isn't the setup wizard (get-started stays single-purpose). Every step
  // points at the REAL element; a step whose target isn't on screen (the desktop
  // nav on a phone) falls back to its mobile-bar equivalent or is skipped.
  // Finish OR skip marks it seen — it never nags. Re-runnable from the profile
  // menu ("Show me around"). Every entry point is wrapped: a tour bug must
  // never break the shell.
  var tour = null; // { steps, i, ring, card, opener }
  function tourKey() { return 'dds-toured:' + ((CTX && CTX.site_role) || 'member'); }
  function tourSeen() { try { return !!localStorage.getItem(tourKey()); } catch (_) { return true; } }
  function tourMark() { try { localStorage.setItem(tourKey(), '1'); } catch (_) { /* */ } seenToAccount('tour:' + ((CTX && CTX.site_role) || 'member')); }
  function tourStepList() {
    if (isReviewerCtx()) {
      // a reviewer's whole world is client.html — tour it there, nowhere else
      if (normalizePath(location.pathname) !== '/client') return [];
      return [
        { sel: ['#main'], title: 'Your updates', text: 'Everything your studio shares with you lands on this one page — updates, files, and anything waiting for your OK.' },
        { sel: ['.card.approve'], title: 'Your OK matters', text: 'When something is ready for you, it appears as a card like this. Approve it or ask for changes — nothing happens without you.' },
        { sel: ['#dds-bell'], title: 'The bell', text: 'When something new arrives, the bell will let you know. Quiet means you’re all caught up.' }
      ];
    }
    return [
      { sel: ['.dds-nav .sec > [data-href^="/today"]', '.dds-nav .sec > [data-href^="/agency"]', '#dds-mbar a[href^="/today"]', '#dds-mbar a[href^="/agency"]'], title: 'Home', text: 'This is your home — the one page that tells you what’s changed and what needs you. Nothing here is urgent by surprise.' },
      { sel: ['#dds-create', '#dds-mbar-create'], title: 'Create', text: 'Log a call, add a deal, send an invoice or a proposal — from any page. You pick who inside the form, so there’s no hunting for their page first.' },
      // builder item 165: on a phone the website is on the bar (Website; a studio's Sites)
      { sel: ['.dds-nav .sec > button[data-sec="website"]', '.dds-nav .sec > [data-href^="/presence"]', '#dds-mbar a[data-mbar="website"]'], title: 'Your website', text: 'Everything about your website lives behind this one door — edit pages, update business info, and publish. Nothing goes live without your OK.' },
      { sel: ['.dds-nav .sec > button[data-sec="customers"]', '.dds-nav .sec > [data-href^="/customers"]'], title: 'Customers', text: 'Your customers and the people behind them — their deal, billing, project, files and messages on one page.' },
      // sales item 91: a studio's tour stops at Sites too; on a phone, the bar's Sites (builder item 165)
      { sel: ['.dds-nav .sec > [data-href^="/sites"]', '#dds-mbar a[data-mbar="sites"]'], title: 'Sites', text: 'Every client’s website is a card here. + New site starts one in private; nobody is emailed until you invite the owner.' },
      // …and Menu is called Menu, here and for screen readers (it was "App Launcher")
      // builder item 799: Ask for help, at the foot of the menu (a phone's Ask)
      { sel: ['#dds-ask', '#dds-mbar-ask', '#dds-help'], title: 'Ask for help', text: 'Not sure where something is? Type what you need in your own words, like “change opening hours”. It’s here on every page.' },
      { sel: ['#dds-waffle', '#dds-mbar-menu'], title: 'Menu', text: 'Menu opens the whole list of places in one go — the same list as the menu down the side.', mtext: 'Menu opens the whole list of places — the same list as the menu down the side on a computer.' },
      { sel: ['#dds-bell'], title: 'The bell', text: 'The bell gathers what needs you — approvals, new enquiries, anything worth a look. Quiet means you’re all caught up.' },
      { sel: ['#dds-profile'], title: 'Your account', text: 'Notifications, light or dark appearance and your sign-in live here — and you can take this tour again any time.' }
    ];
  }
  // resolve a step to a VISIBLE element (selectors in order; later = fallback)
  function tourFind(step) {
    for (var i = 0; i < step.sel.length; i++) {
      var els = document.querySelectorAll(step.sel[i]);
      for (var j = 0; j < els.length; j++) { if (els[j].getClientRects().length) return { el: els[j], fb: i > 0 }; }
    }
    return null;
  }
  function tourAvailable() {
    try {
      if (normalizePath(location.pathname) === '/get-started') return false;
      var steps = tourStepList();
      for (var i = 0; i < steps.length; i++) if (tourFind(steps[i])) return true;
    } catch (_) { /* */ }
    return false;
  }
  // position ring + card to the CURRENT step's live element (re-resolved every
  // time — mountFrame/pages re-render via innerHTML, so cached nodes go stale)
  function tourPlace() {
    if (!tour) return;
    var found = tourFind(tour.steps[tour.i]); if (!found) return;
    var r = found.el.getBoundingClientRect(), pad = 6;
    var rs = tour.ring.style;
    rs.top = (r.top - pad) + 'px'; rs.left = (r.left - pad) + 'px';
    rs.width = (r.width + pad * 2) + 'px'; rs.height = (r.height + pad * 2) + 'px';
    var c = tour.card, vw = window.innerWidth, vh = window.innerHeight;
    var cw = c.offsetWidth || 320, ch = c.offsetHeight || 160;
    var top = r.bottom + pad + 12;                                   // below the ring…
    if (top + ch > vh - 12) top = Math.max(12, r.top - pad - 12 - ch); // …or above if no room
    var left = Math.min(Math.max(12, r.left), Math.max(8, vw - cw - 12));
    c.style.top = top + 'px'; c.style.left = left + 'px';
  }
  function tourShow(i) {
    if (!tour) return;
    var dir = i >= tour.i ? 1 : -1, idx = i, found = null;
    // a target can leave the page between steps — keep skipping in the travel direction
    while (idx >= 0 && idx < tour.steps.length && !(found = tourFind(tour.steps[idx]))) idx += dir;
    if (!found) { endTour(true); return; }
    tour.i = idx;
    var step = tour.steps[idx], last = idx === tour.steps.length - 1;
    tour.card.setAttribute('aria-label', step.title + ' — step ' + (idx + 1) + ' of ' + tour.steps.length);
    tour.card.querySelector('#dds-tour-t').textContent = step.title;
    tour.card.querySelector('#dds-tour-p').textContent = (found.fb && step.mtext) ? step.mtext : step.text;
    var dots = ''; for (var d = 0; d < tour.steps.length; d++) dots += '<span class="' + (d === idx ? 'on' : '') + '"></span>';
    tour.card.querySelector('.dots').innerHTML = dots;
    var back = tour.card.querySelector('.back');
    back.style.display = idx === 0 ? 'none' : '';
    tour.card.querySelector('.next').textContent = last ? 'Done' : 'Next';
    tour.ring.classList.add('open'); tour.card.classList.add('open');
    // bring an off-screen target into view first (approve cards live mid-page)
    var r = found.el.getBoundingClientRect();
    if (r.top < 60 || r.bottom > window.innerHeight - 40) { try { found.el.scrollIntoView({ block: 'center' }); } catch (_) { try { found.el.scrollIntoView(); } catch (__) { /* */ } } }
    tourPlace();
    // Back just vanished under the focused finger — keep focus inside the card
    if (idx === 0 && document.activeElement === back) tour.card.querySelector('.next').focus();
  }
  function startTour(opener) {
    if (tour) return;
    var steps = [], all = tourStepList();
    for (var i = 0; i < all.length; i++) if (tourFind(all[i])) steps.push(all[i]); // only steps whose target is really on screen
    if (!steps.length) return;
    var ring = el('<div class="dds-tour-ring" aria-hidden="true"></div>');
    // role=dialog + aria-modal + display:none-when-closed → the shell's shared
    // focus trap handles Tab; Escape (below) skips.
    var card = el('<div class="dds-tour-card" role="dialog" aria-modal="true" aria-describedby="dds-tour-p" tabindex="-1">' +
      '<h3 id="dds-tour-t"></h3><p id="dds-tour-p"></p><div class="dots" aria-hidden="true"></div>' +
      '<div class="btns"><button type="button" class="skip">Skip the tour</button><span class="grow"></span>' +
      '<button type="button" class="back">Back</button><button type="button" class="next">Next</button></div></div>');
    document.body.appendChild(ring); document.body.appendChild(card);
    tour = { steps: steps, i: 0, ring: ring, card: card, opener: opener || null };
    card.querySelector('.skip').addEventListener('click', function () { endTour(true); });
    card.querySelector('.back').addEventListener('click', function () { try { tourShow(tour ? tour.i - 1 : 0); } catch (_) { endTour(true); } });
    card.querySelector('.next').addEventListener('click', function () {
      try { if (tour && tour.i >= tour.steps.length - 1) endTour(true); else tourShow(tour.i + 1); } catch (_) { endTour(true); }
    });
    tourShow(0);
    try { card.focus(); } catch (_) { /* */ }
  }
  function endTour(mark) {
    if (!tour) return;
    if (mark) tourMark();                       // finish OR skip — never nag again
    var op = tour.opener;
    tour.ring.remove(); tour.card.remove(); tour = null;
    if (op && op.focus) { try { op.focus(); } catch (_) { /* */ } }
  }
  function maybeTour() {
    if (tourSeen()) return;
    if (normalizePath(location.pathname) === '/get-started') return; // never stack onto the setup wizard
    // small pause: let the page paint so the tour arrives calm, not mid-load
    setTimeout(function () { try { if (!tour && !tourSeen()) startTour(); } catch (_) { /* */ } }, 600);
  }
  window.ddsTour = function () { try { startTour(); } catch (_) { /* */ } };
  // Escape = skip (capture: the tour is the front-most layer while it's open)
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && tour) { e.stopPropagation(); endTour(true); }
  }, true);
  // the page scrolls/resizes under the tour — follow the target
  var tourRz;
  window.addEventListener('resize', function () { if (!tour) return; clearTimeout(tourRz); tourRz = setTimeout(function () { try { tourPlace(); } catch (_) { /* */ } }, 120); });
  var tourScrollPend = false;
  window.addEventListener('scroll', function () {
    if (!tour || tourScrollPend) return; tourScrollPend = true;
    (window.requestAnimationFrame || setTimeout)(function () { tourScrollPend = false; try { tourPlace(); } catch (_) { /* */ } });
  }, true);

  // ── BR-1: shared state helpers — one empty / loading / error / success set for
  //    every surface. Additive; pages opt in. Markup uses the canonical shell
  //    classes above, so it's theme-aware and consistent everywhere it's used.
  function sEsc(s) { var d = document.createElement('div'); d.textContent = String(s == null ? '' : s); return d.innerHTML; }
  function hostOf(h) { return typeof h === 'string' ? document.querySelector(h) : h; }
  window.ddsEmpty = function (host, opts) {
    host = hostOf(host); if (!host) return; opts = opts || {};
    var act = opts.actionLabel ? '<div class="act"><button type="button" class="primary" data-dds-act>' + sEsc(opts.actionLabel) + '</button></div>' : '';
    host.innerHTML = '<div class="dds-empty">' + (opts.icon ? '<div class="ico">' + sEsc(opts.icon) + '</div>' : '') +
      '<h3>' + sEsc(opts.title || 'Nothing here yet') + '</h3>' +
      (opts.body ? '<p>' + sEsc(opts.body) + '</p>' : '') + act + '</div>';
    if (opts.onAction) { var b = host.querySelector('[data-dds-act]'); if (b) b.addEventListener('click', opts.onAction); }
  };
  // ── The studio-level empty state ─────────────────────────────────────────────
  // Some records — projects, deals, contacts, invoices — live ONLY on the
  // studio's own site. Scope is sticky across navigation (carryScopeGlobally),
  // so once an operator drills into a client, those pages read `site_id = <the
  // client's site>` and can only ever come back empty. "No projects yet · Create
  // a project" is then false twice over: the studio HAS projects, and creating
  // one from a client scope is a trap.
  //
  // A state that can never be non-empty must not borrow the wording of one that
  // can. This says whose records these are, and hands over the way back —
  // never a create CTA that would do the wrong thing.
  //   window.ddsStudioLevel({ noun:'Projects', lower:'projects' })  → false when
  //   unscoped (the page renders its normal empty state), true when it painted.
  // The URL fallback matters: a page renders its own data as soon as ITS fetch
  // lands, which can be before the shell's context fetch. Keying only on CTX
  // would make the notice appear or not depending on which request won — so the
  // SCOPE comes from the URL (always present, never racy) and the NAME from CTX
  // when it has arrived. Unknown name degrades the copy, never the correctness.
  window.ddsScopeInfo = function () {
    var s = CTX && CTX.scope, id = scopeId();
    if (s && s.site_id) return { id: s.site_id, name: s.name || '' };
    if (heldBusinessId(id)) return null;   // builder item 83: one of the person's own businesses, not a studio inside a client
    return id ? { id: id, name: '' } : null;
  };
  window.ddsStudioLevel = function (host, opts) {
    var sc = window.ddsScopeInfo(); if (!sc) return false;
    host = hostOf(host); if (!host) return false;
    opts = opts || {};
    var noun = opts.noun || 'These records', lower = opts.lower || 'they';
    var who = sc.name || 'one client';
    // data-noscope is LOAD-BEARING: carryScopeGlobally rewrites every same-origin
    // APP_PAGES anchor to carry ?client=, so without it the escape hatch would be
    // re-scoped straight back into the client it is trying to leave.
    var href = opts.href || (location.pathname || '/agency.html');
    host.innerHTML = '<div class="dds-empty"><div class="ico">🏛️</div>' +
      '<h3>' + sEsc(noun + ' live at the studio level') + '</h3>' +
      '<p>' + sEsc('You’re looking at ' + who + '. Your ' + lower + ' belong to your studio, not to one client, so there’s nothing here to show — and nothing you could usefully add from inside a client.') + '</p>' +
      '<div class="act"><a class="primary" data-noscope href="' + sEsc(href) + '" style="display:inline-block;text-decoration:none">' + sEsc(opts.cta || ('Leave ' + who + ' and open ' + noun)) + '</a></div></div>';
    // The page's own fetch usually beats the shell's context fetch, so the first
    // paint often knows the scope but not the client's NAME. When context lands,
    // repaint once so the notice says who you are actually looking at. Guarded by
    // `!sc.name` so this can never loop.
    if (!sc.name) document.addEventListener('dds:context', function () { window.ddsStudioLevel(host, opts); }, { once: true });
    return true;
  };
  window.ddsSkeleton = function (host, rows) {
    host = hostOf(host); if (!host) return;
    var n = rows || 3, out = '';
    for (var i = 0; i < n; i++) out += '<div class="dds-skeleton" style="height:14px;width:' + (100 - (i % 3) * 12) + '%"></div>';
    host.innerHTML = out;
  };
  window.ddsError = function (host, message, onRetry) {
    host = hostOf(host); if (!host) return;
    host.innerHTML = '<div class="dds-error"><span class="ico">!</span><span>' + sEsc(message || 'Something went wrong.') + '</span>' +
      (onRetry ? '<button type="button" class="retry" data-dds-retry>Try again</button>' : '') + '</div>';
    if (onRetry) { var b = host.querySelector('[data-dds-retry]'); if (b) b.addEventListener('click', onRetry); }
  };
  // window.ddsToast lives in shell-kit.js (builder item 101): ddsToast(message, 'err' | 'ok', { label, onClick }).

  // ── Offline awareness (B-5): a save that silently dies mid-edit is data loss
  // to a non-technical owner. One central banner: appears offline, retracts on
  // reconnect with a toast. Pages need nothing — fetch failures already surface
  // their own errors; this explains WHY.
  var offBanner;
  function setOffline(off) {
    if (off) {
      if (!offBanner) {
        offBanner = el('<div id="dds-offline" role="alert" style="position:fixed;top:var(--dds-shell-h,54px);left:0;right:0;z-index:2147483003;background:#8a6d3b;color:#fff;font-family:var(--dds-sans,sans-serif);font-size:13px;font-weight:600;text-align:center;padding:var(--dds-s2,8px) 14px">You’re offline — changes can’t save until the connection returns. Keep this tab open.</div>');
        document.body.appendChild(offBanner);
      }
      offBanner.style.display = 'block';
    } else if (offBanner && offBanner.style.display !== 'none') {
      offBanner.style.display = 'none';
      if (window.ddsToast) window.ddsToast('Back online.');
    }
  }
  window.addEventListener('offline', function () { setOffline(true); });
  window.addEventListener('online', function () { setOffline(false); });
  if (typeof navigator !== 'undefined' && navigator.onLine === false) setOffline(true);

  // ── Draft preservation (opt-in): long-form fields marked data-dds-draft keep
  // a local draft (this browser only), restored while the field is empty and
  // cleared by the page via window.ddsDraftClear(el) after a successful send.
  document.addEventListener('input', function (e) {
    var f = e.target;
    if (!f || !f.hasAttribute || !f.hasAttribute('data-dds-draft')) return;
    var key = 'dds-draft:' + location.pathname + ':' + (f.id || f.getAttribute('data-dds-draft'));
    try { f.value ? localStorage.setItem(key, f.value) : localStorage.removeItem(key); } catch (_) { /* */ }
  });
  window.ddsDraftRestore = function (f) {
    if (!f || f.value) return;
    var key = 'dds-draft:' + location.pathname + ':' + (f.id || f.getAttribute('data-dds-draft'));
    try { var v = localStorage.getItem(key); if (v) f.value = v; } catch (_) { /* */ }
  };
  window.ddsDraftClear = function (f) {
    if (!f) return;
    var key = 'dds-draft:' + location.pathname + ':' + (f.id || f.getAttribute('data-dds-draft'));
    try { localStorage.removeItem(key); } catch (_) { /* */ }
  };

  // ── Shared context handoff (PERF) ──
  // /portal/context is the single most expensive boot read and the shell already
  // fetches it — boot() publishes it as window.__ddsContext + the 'dds:context'
  // event. Pages await this instead of firing an identical second request:
  // resolves immediately when the shell's copy exists, else on the shell's
  // event; rejects after ~2500ms (minimal shell, signed out, or a non-shell
  // embed) so the caller falls back to its own api('/portal/context') read.
  window.ddsContext = function () {
    return new Promise(function (resolve, reject) {
      if (window.__ddsContext) return resolve(window.__ddsContext);
      var done = false;
      function settle() {
        if (done) return; done = true;
        if (window.__ddsContext) resolve(window.__ddsContext);
        else reject(new Error('shell context unavailable'));
      }
      document.addEventListener('dds:context', settle, { once: true });
      setTimeout(settle, 2500);
    });
  };

  // ── What an invited member's role can't use ──
  // The server refuses a member's delete or configure write (routes/workspace.ts
  // memberWriteGate). A page marks those controls data-needs="delete|configure|owner";
  // this names what the caller lacks on <html> and shell.css hides them, including any
  // the page draws later. Owners, a studio scoped in and platform staff never meet that
  // gate, so they lack nothing. Nor does anyone whose context didn't load: the server
  // still refuses, and a hidden button would be the worse failure for an owner.
  function markRoleLimits(ctx) {
    var caps = ctx.capabilities;
    if (ctx.site_role === 'business_owner' || ctx.scope || ctx.is_operator || !Array.isArray(caps)) return;
    var lacks = ['owner'];   // a few routes ask for the account owner by role, not by capability
    if (caps.indexOf('delete') < 0) lacks.push('delete');
    if (caps.indexOf('configure') < 0) lacks.push('configure');
    // builder item 220: a Designer sees the website alone ("business" goes: its places, the bell,
    // Inbox), publishes only when their seat says so, and restyles ("design", which staff lack)
    if (caps.indexOf('publish') < 0) lacks.push('publish');
    if (caps.indexOf('approve') < 0) lacks.push('approve');   // an AI image is kept by approving it
    if (caps.indexOf('design') < 0) lacks.push('design');
    if (caps.indexOf('view_all') < 0) lacks.push('business');
    document.documentElement.setAttribute('data-dds-lacks', lacks.join(' '));
    guardRolePage(ctx);
  }

  // ── Builder item 220: a member's own role, in one sentence ──
  // Someone with a seat on a business reads what their role sees and never sees, the words the
  // owner read when inviting them (GET /portal/context my_role); a Designer also reads who puts
  // their work live. Owners, a studio and platform staff get no card.
  var ROLE_SVG = {
    designer: '<path d="M4 20c2.5 0 4-1.3 4-3.5S9.5 13 11 13l8.5-8.5a1.4 1.4 0 0 0-2-2L9 11c0 1.5-1 3-3.5 3S4 16 4 20z"/>',
    person: '<circle cx="12" cy="9" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  };
  function roleSvg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ROLE_SVG[k] + '</svg>'; }
  function roleCardHtml(inDrawer) {
    var r = CTX && CTX.my_role;
    if (!r || !r.name || !r.you) return '';
    var who = r.name === 'Staff' ? 'Staff' : 'a ' + r.name;
    return '<div class="dds-rolecard"' + (inDrawer ? '' : ' id="dds-rolecard"') + ' role="note" aria-label="Your role">' +
      '<p class="rc-t">' + roleSvg(r.role === 'designer' ? 'designer' : 'person') + '<span>You’re ' + esc(who) + (r.business ? ' on ' + esc(r.business) : ' here') + '</span></p>' +
      '<p class="rc-s">' + esc(r.you) + '</p>' +
      (r.publish ? '<p class="rc-p">' + roleSvg('clock') + '<span>' + esc(r.publish) + '</span></p>' : '') + '</div>';
  }
  // ── Builder item 220: a page outside a Designer's role says so ──
  // The server refuses a Designer every read on it (index.ts), so an old link, a bookmark or a
  // typed address would open a page of errors. The page's own content goes (shell.css), and this
  // says what the role sees, with the way back.
  var DESIGNER_PAGES = /^\/(presence|files|help)(\.html)?$/;
  var PAGE_NAMES = { today: 'Home', agency: 'Home', inbox: 'Inbox', customers: 'Customers', contacts: 'Contacts', crm: 'Customer details', pipeline: 'Pipeline', invoices: 'Invoices', documents: 'Documents', projects: 'Projects', todos: 'To-dos', analytics: 'Analytics', settings: 'Settings', sharing: 'Sharing', connections: 'Connections', broadcasts: 'Updates', prospects: 'Prospects', sites: 'Sites', domains: 'Domains', 'visual-studio': 'Visual Studio', developer: 'Developer tools', week: 'Plan my week' };
  function guardRolePage(ctx) {
    if (!ctx || ctx.site_role !== 'designer' || ctx.scope || ctx.is_operator) return;
    if (DESIGNER_PAGES.test(location.pathname) || document.getElementById('dds-notyours')) return;
    var page = PAGE_NAMES[location.pathname.replace(/^\//, '').replace(/\.html$/, '')] || 'This page';
    var biz = ctx.my_role && ctx.my_role.business;
    document.documentElement.classList.add('dds-notyours');
    document.body.appendChild(el('<section id="dds-notyours" role="main" aria-labelledby="dds-notyours-h"><span class="ny-ic">' + roleSvg('lock') + '</span>' +
      '<h1 id="dds-notyours-h" tabindex="-1">' + esc(page) + ' isn’t part of your role</h1>' +
      '<p>As a Designer' + (biz ? ' on ' + esc(biz) : '') + ' you see the website, its pages, styles and photos. Customers, contacts, deals, invoices and messages stay with the owner and the studio, so this page shows nothing to you.</p>' +
      '<div class="ny-acts"><a class="ny-pri" href="' + esc(withScope('/presence.html')) + '">Open the website</a><a href="' + esc(withScope('/files.html')) + '">Files</a></div>' +
      '<p class="ny-note">Need something from here? Ask the owner or the studio, who can change your role on People.</p></section>'));
    var h = document.getElementById('dds-notyours-h'); if (h) try { h.focus({ preventScroll: true }); } catch (_) { /* */ }
  }
  window.ddsLacks = function (need) {
    return (' ' + (document.documentElement.getAttribute('data-dds-lacks') || '') + ' ').indexOf(' ' + need + ' ') >= 0;
  };

  // ── The sign-in context is kept for the visit (speed, Nov 10 2026) ──
  // Every page used to wait for /portal/context before its menu drew, and every
  // move between pages asked again. The answer is now kept in this tab
  // (sessionStorage, per signed-in user and per client scope), so the next page
  // draws its menu at once and asks nothing. A copy older than CTX_FRESH_MS is
  // still used at once and read again behind the page; one older than
  // CTX_KEEP_MS is not used. It is a convenience only: the server checks every
  // call for itself. Sign out, and a page that changes the menu or the plan
  // (ddsContextForget), drop it.
  var CTX_FRESH_MS = 120000, CTX_KEEP_MS = 30 * 60000, CTX_PREFIX = 'dds-ctx:';
  var ctxUid = '';
  function ctxKey(uid) { return CTX_PREFIX + uid + ':' + (scopeId() || '-'); }
  function keptContext(uid) {
    if (!uid) return null;
    try {
      var k = JSON.parse(sessionStorage.getItem(ctxKey(uid)) || 'null');
      if (!k || !k.data || typeof k.at !== 'number') return null;
      var age = Date.now() - k.at;
      return (age >= 0 && age <= CTX_KEEP_MS) ? k : null;
    } catch (_) { return null; }
  }
  function keepContext(at) {
    if (!ctxUid || !CTX) return;
    try { sessionStorage.setItem(ctxKey(ctxUid), JSON.stringify({ at: at || Date.now(), data: CTX })); } catch (_) { /* storage may be full or denied */ }
  }
  var ctxKeptAt = 0;
  window.ddsContextForget = function () {
    try {
      for (var i = sessionStorage.length - 1; i >= 0; i--) { var k = sessionStorage.key(i); if (k && k.indexOf(CTX_PREFIX) === 0) sessionStorage.removeItem(k); }
    } catch (_) { /* */ }
  };
  // everything but the bell's number, which has its own refresh
  function ctxShape(c) { var o = {}; for (var k in c) if (k !== 'attention_count' && k !== 'attention_stale') o[k] = c[k]; return JSON.stringify(o); }
  function useContext(data, uid, keptAt) {
    CTX = data; ctxUid = uid; ctxKeptAt = keptAt || Date.now(); markRoleLimits(CTX); render();
    try { paintStudioRequests(); } catch (_) { /* a request banner must never break the shell */ }
    rememberBusinesses();   // builder item 83
    // B4: a fresh read IS the endpoint's read, so the 60s throttle window starts
    // here; a kept copy starts it when it was read
    if (keptAt) lastAttentionAt = keptAt; else markAttentionFresh();
    // batch B: a studio total Home already handed over wins; a stale or
    // missing one is refreshed behind the page unless Home hands one over first
    if (pendingBell !== null) { setAttention(Number(pendingBell)); pendingBell = null; }
    else if (!keptAt && studioTotals() && CTX.attention_stale) setTimeout(function () { if (!bellFromPage()) readStudioTotal(false); }, 1200);
    try { trackCrmRecent(); } catch (_) { /* recents are best-effort */ }
    // PERF: /portal/context is the single most expensive boot read (~17
    // queries incl. 3× auth). The shell already has it — publish it so
    // a page can reuse it instead of firing an identical second request.
    try { window.__ddsContext = CTX; document.dispatchEvent(new CustomEvent('dds:context', { detail: CTX })); } catch (_) { /* */ }
    if (!keptAt) keepContext(ctxKeptAt);
    try { maybeTour(); } catch (_) { /* the tour must never break the shell */ }
  }
  // An older kept copy is read again behind the page. The frame is redrawn only
  // when something other than the bell's number changed; a failed read keeps
  // the copy on screen, and a refused one (signed out elsewhere) drops it.
  function rereadContext(uid) {
    api('/portal/context').then(function (r) {
      if (!r || !r.ok || !r.body || !r.body.data) { if (r && (r.status === 401 || r.status === 403)) window.ddsContextForget(); return; }
      var next = r.body.data, changed = ctxShape(next) !== ctxShape(CTX);
      var n = next.attention_count;
      if (changed) {
        if (pageSetBell) { next.attention_count = CTX.attention_count; next.attention_stale = CTX.attention_stale; }   // Home's own number stands
        CTX = next; markRoleLimits(CTX); render();
        try { paintStudioRequests(); } catch (_) { /* */ }
        rememberBusinesses();   // builder item 83
        try { window.__ddsContext = CTX; document.dispatchEvent(new CustomEvent('dds:context', { detail: CTX })); } catch (_) { /* */ }
      } else if (!pageSetBell) {
        CTX.attention_stale = next.attention_stale;
        if (typeof n === 'number' && isFinite(n) && n >= 0 && n !== CTX.attention_count) { CTX.attention_count = n; paintBell(); }
      }
      markAttentionFresh(); ctxKeptAt = Date.now(); keepContext(ctxKeptAt);
      if (!bellFromPage() && studioTotals() && CTX.attention_stale) readStudioTotal(false);
    })['catch'](function () { /* keep the copy on screen */ });
  }

  function boot() {
    mountFrame();
    scanHints();
    openMenu();
  }
  function openMenu() {   // builder item 677: asked again from here, the sign-in first
    ensureSupabase().then(function () {
      if (!window.supabase) { minimalShell(); return; }
      // Reuse the page's client when it made one for the same project: two clients on
      // one storage key both auto-refresh, and a refresh token only works once.
      sb = window.__ddsSb || sb || window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'dds-portal-auth', persistSession: true, autoRefreshToken: true } });
      // Keep TOKEN fresh: the SDK auto-refreshes the session (~hourly) and fires
      // this — without it the captured token goes stale and every call 401s.
      sb.auth.onAuthStateChange(function (_evt, session) { if (session && session.access_token) TOKEN = session.access_token; });
      sb.auth.getSession().then(function (res) {
        var sess = res && res.data && res.data.session;
        TOKEN = (sess && sess.access_token) || "";
        sb.__email = (sess && sess.user && sess.user.email) || '';
        if (!TOKEN) { minimalShell(); return; }
        seenFromAccount(sess && sess.user);   // builder item 612: tips and the tour seen on another device stay seen here
        if (secondStepDue(sess)) { toSecondStep(); return; }   // builder item 191
        var uid = (sess && sess.user && sess.user.id) || '';
        var kept = keptContext(uid);
        if (kept) {
          // kept from an earlier page of this visit: the menu draws now and the page's
          // own reads start now. An older copy is read again behind the page.
          useContext(kept.data, uid, kept.at);
          var age = Date.now() - kept.at;
          if (age > CTX_FRESH_MS || (age > ATTENTION_THROTTLE_MS && !studioTotals())) rereadContext(uid);
          else if (studioTotals() && (CTX.attention_stale || age > ATTENTION_THROTTLE_MS)) setTimeout(function () { if (!bellFromPage()) { markAttentionFresh(); readStudioTotal(false); } }, 1200);
          return;
        }
        api('/portal/context').then(function (r) {
          if (!r.ok || !r.body || !r.body.data) { minimalShell(); return; }
          useContext(r.body.data, uid, 0);
        });
      }).catch(minimalShell);
    });
  }
  // ── A studio asked to work with you (final pass, Nov 8: S1) ──────────────
  // /portal/context lists the requests waiting on this site's OWNER. Each shows
  // once at the top of the page, with what saying yes means; nothing is linked
  // until Accept. Accepting can change what the owner sees (their studio's
  // projects and messages), so the page reloads after.
  function paintStudioRequests() {
    var list = (CTX && Array.isArray(CTX.studio_requests)) ? CTX.studio_requests : [];
    var old = document.getElementById('dds-studio-req'); if (old) old.remove();
    if (!list.length) return;
    var host = document.querySelector('main') || document.getElementById('main') || document.body;
    var wrap = document.createElement('div'); wrap.id = 'dds-studio-req';
    list.forEach(function (rq) {
      var box = document.createElement('section'); box.className = 'dds-req'; box.setAttribute('aria-label', 'A studio asked to work with you');
      var p = document.createElement('p');
      var b = document.createElement('b'); b.textContent = String(rq.studio || 'A studio');
      p.appendChild(b); p.appendChild(document.createTextNode(' asked to work with you on Studio OS. If you accept, they can open and work on your website, and send you messages and invoices here.'));
      var acts = document.createElement('div'); acts.className = 'acts';
      var yes = document.createElement('button'); yes.type = 'button'; yes.className = 'yes'; yes.textContent = 'Accept';
      var no = document.createElement('button'); no.type = 'button'; no.textContent = 'Decline';
      function answer(verb) {
        yes.disabled = true; no.disabled = true;
        window.ddsApi('/portal/studio-requests/' + encodeURIComponent(rq.id) + '/' + verb, { method: 'POST', body: {} }).then(function (r) {
          var msg = (r && r.body && r.body.message) || '';
          if (!r || !r.ok) { yes.disabled = false; no.disabled = false; if (window.ddsToast) window.ddsToast(msg || 'That didn’t save. Please try again.', 'err'); return; }
          box.remove();
          window.ddsContextForget();   // answered: the kept copy still lists this request
          if (verb === 'accept') {
            if (window.ddsToast) window.ddsToast('You’re connected with ' + String(rq.studio || 'the studio') + '.');
            setTimeout(function () { location.reload(); }, 900);
          } else if (window.ddsToast) window.ddsToast('Declined. ' + String(rq.studio || 'The studio') + ' won’t be connected.');
        });
      }
      yes.addEventListener('click', function () { answer('accept'); });
      no.addEventListener('click', function () { answer('decline'); });
      acts.appendChild(yes); acts.appendChild(no); box.appendChild(p); box.appendChild(acts); wrap.appendChild(box);
    });
    host.insertBefore(wrap, host.firstChild);
  }

  // Register the service worker on app pages too — this is what makes the
  // workspace installable (manifest + SW) and enables push. sw.js caches only
  // the marketing pages it lists, so every app page comes from the network.
  if ('serviceWorker' in navigator) {
    try { navigator.serviceWorker.register('/sw.js').then(function () { refreshPushState(); }).catch(function () {}); } catch (_) { /* */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

/* ── A11y enhancer (shared) ───────────────────────────────────────────────────
   The single most common a11y defect across the app is a clickable <div>/<span>/
   <tr> with an onclick but no keyboard support. This makes every such element
   keyboard-operable (role=button + tabindex + Enter/Space activates) and traps
   Tab inside a visible modal. Additive + delegated, so it survives the constant
   innerHTML re-renders. Included automatically wherever shell.js loads. (The
   standalone doors — portal.html, the admin console — do NOT load shell.js and
   do not inline this; they are transitional surfaces slated for retirement.) */
(function () {
  'use strict';
  if (window.__ddsA11y) return; window.__ddsA11y = true;
  function enhance() {
    var els = document.querySelectorAll('[onclick]:not(button):not(a):not(input):not(select):not(textarea):not([data-kbd])');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      el.setAttribute('data-kbd', '1');
      if (el.isContentEditable) continue;
      if (!el.getAttribute('role')) el.setAttribute('role', 'button');
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
    }
    scrollCues();
  }
  // ── Builder item 98: a row that scrolls sideways shows it ──────────────────────
  // A list's table on a phone, Pipeline's stage chips, a page's filter chips: the row
  // fades out at the edge that has more (shell.css .dds-cue-r / .dds-cue-l), and a row
  // of chips gets a round arrow at its end that moves it along. Only a "half-cut
  // button" said there was more, and only to someone who already guessed.
  var CUE_ROWS = '.tscroll, .rscroll, .board-scroll, .stabs, .bchips, #filters, .chips:not(.dds-tags .chips), .qtabs, .pcols, .dds-ph-tabs, .dds-fchips, .tray-chips, [data-scrollcue]';
  var CUE_CHIPS = '.stabs, .bchips, #filters, .chips:not(.dds-tags .chips), .qtabs, .dds-ph-tabs, .dds-fchips, .tray-chips, [data-scrollcue="chips"]';   // .tray-chips: the website editor's Add card (builder item 98)
  function cueOne(el) {
    var max = el.scrollWidth - el.clientWidth, more = max > 2 && getComputedStyle(el).overflowX !== 'visible';
    el.classList.toggle('dds-cue-r', more && el.scrollLeft < max - 2);
    el.classList.toggle('dds-cue-l', more && el.scrollLeft > 2);
  }
  function scrollCues() {
    var rows = document.querySelectorAll(CUE_ROWS);
    for (var i = 0; i < rows.length; i++) {
      var el = rows[i];
      if (!el.__ddsCue) {
        el.__ddsCue = true;
        el.addEventListener('scroll', (function (row) { return function () { cueOne(row); }; })(el), { passive: true });
      }
      // the arrow: a span, not a button, so a page that wires every button in its chip row never takes it for a chip;
      // it is a pointer's way along (a keyboard moves through the chips themselves), so it stays out of the reading order
      if (el.matches(CUE_CHIPS) && !el.querySelector(':scope > .dds-cue-more')) {
        var a = document.createElement('span'); a.className = 'dds-cue-more'; a.setAttribute('aria-hidden', 'true');
        a.addEventListener('click', (function (row) { return function (e) { e.preventDefault(); e.stopPropagation(); row.scrollBy({ left: Math.max(120, row.clientWidth * 0.7), behavior: 'smooth' }); }; })(el));
        el.appendChild(a);
      }
      cueOne(el);
    }
  }
  window.addEventListener('resize', function () { try { scrollCues(); } catch (_) { /* a cue must never break the page */ } });
  var pending = false;
  function schedule() { if (pending) return; pending = true; (window.requestAnimationFrame || setTimeout)(function () { pending = false; enhance(); }); }
  // Enter/Space activates a click-handler element (delegated → covers re-renders).
  // An element that handles its own Enter/Space (a Pipeline card, a Files tile)
  // calls preventDefault and has already acted — clicking it as well opened the
  // card twice, and the second open took the focus-return target with it.
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented) return;
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    var t = e.target;
    if (!t || !t.matches) return;
    if (t.isContentEditable || t.matches('button,a,input,select,textarea')) return;
    if (t.hasAttribute('onclick') || t.getAttribute('role') === 'button') { e.preventDefault(); t.click(); }
  });
  // Tab focus-trap for a visible dialog; pulls focus in on the first Tab.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    // getClientRects, NOT offsetParent: offsetParent is always null for
    // position:fixed elements in Chromium, which silently exempted every
    // fixed-position modal (files slide-over, presence ritual) from the trap.
    // Builder item 195: a closed card can still take up room (the editor's cards fade
    // out with visibility:hidden and aria-hidden), and a dialog marked
    // aria-modal="false" (the editor's side cards) never holds the keyboard. Counting
    // those as open sent every Tab to a button that couldn't take focus, so Tab did
    // nothing in the editor.
    var vis = function (el) { return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    var open = function (el) { return el.getAttribute('aria-modal') !== 'false' && !el.closest('[aria-hidden="true"],[inert]') && vis(el); };
    var mm = document.querySelectorAll('[aria-modal="true"],[role="dialog"]'), modal = null;
    for (var i = 0; i < mm.length; i++) { if (open(mm[i])) modal = mm[i]; }
    if (!modal) return;
    var f = modal.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
    f = Array.prototype.filter.call(f, vis);
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (!modal.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  var mo = (typeof MutationObserver !== 'undefined') ? new MutationObserver(schedule) : null;
  function start() { enhance(); if (mo && document.body) mo.observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
