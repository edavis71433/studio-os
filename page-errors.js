// ── One catcher for a script error on any of the app's pages (builder item 510) ─────────────
// A script error on a page (one nobody caught, or a promise nobody answered) goes once to the
// server's crash list: POST /page-error (routes/page_errors.ts), kept beside the server's own
// crashes, and the Health page lists both. shell.js loads this on the studio's pages; the client
// portal, the sign-in pages and the hand-over page load it themselves, after a one-line keeper in
// their <head> that holds the errors that come before it, 20 at most:
//   <script>window.__ddsErrs=[];['error','unhandledrejection'].forEach(function(t){addEventListener(t,function(e){__ddsErrs.length<20&&__ddsErrs.push(e)})})</script>
//
// Nothing personal goes. The page by its path alone, no query or hash; the error's words with
// links cut at their path and emails, ids, long numbers and long codes taken out (the server takes
// them out again); the file and line it came from; and a browser's name and version ("Safari 18").
// Never a person, a sign-in, or anything typed. Not the app's, so never sent: an error from a
// browser add-on, another site's script that won't say what went wrong ("Script error."), and a
// connection that dropped. A page sends 3 at most and the same error once, a tab 10 at most in a
// visit, and the server limits a caller and everyone together as well. A page served from this
// computer (a preview, a test) sends nothing unless it sets window.__ddsPageErrorsHere.
//
//   window.ddsPageErrors.report(error)   a page that caught an error itself can send it too
(function () {
  'use strict';
  if (window.ddsPageErrors) return;
  var PROD = 'https://qksstlqzbhesadrrofgn.supabase.co', STAGING = 'https://wjlpursnwbmlcdwbeowv.supabase.co';
  var staging = false;
  try { staging = new URLSearchParams(location.search).get('env') === 'staging'; } catch (e) { /* an old browser */ }
  var TO = (staging ? STAGING : PROD) + '/functions/v1/presence/page-error';
  var PAGE_MAX = 3, TAB_MAX = 10, TAB_KEY = 'dds-page-errors';
  var sent = 0, seen = {};
  // a page served from this computer (a preview, a test) never reports into the real crash list,
  // unless it asks to (the browser tests set window.__ddsPageErrorsHere to look at a report)
  var HERE = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$|\.localhost$|\.test$/i.test(location.hostname || '');

  function scrub(s, max) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\b(https?:\/\/[^\s?#'"<>]+)[?#][^\s'"<>]*/gi, '$1')
      .replace(/[^\s@'"<>()[\]]+@[^\s@'"<>()[\]]+\.[a-z]{2,}/gi, '[email]')
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
      .replace(/(^|[^A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}(?![A-Za-z0-9_-])/g, '$1[code]')
      .replace(/\+?\d[\d ().-]{4,}\d/g, function (m) { return m.replace(/\D/g, '').length >= 6 ? '[number]' : m; })
      .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').slice(0, max);
  }
  /** Where the error came from: a path on this address, or another site's host and path.
   *  null for a browser add-on, a blob or data: not the app's. */
  function from(file) {
    var f = String(file || '');
    if (!f) return '';
    if (/^(chrome|moz|safari|safari-web|ms-browser|edge)-extension:|^webkit-masked-url:|^blob:|^data:|^about:/i.test(f)) return null;
    try {
      var u = new URL(f, location.href);
      if (u.origin === location.origin) return u.pathname;
      return /^https?:$/.test(u.protocol) ? u.host + u.pathname : null;
    } catch (e) { return ''; }
  }
  function browser() {
    var ua = navigator.userAgent || '', m;
    var kind = /iPad/.test(ua) ? ' iPad' : /iPhone/.test(ua) ? ' iPhone' : /Android/.test(ua) ? ' Android' : '';
    if ((m = ua.match(/Edg(?:A|iOS)?\/(\d+)/))) return 'Edge ' + m[1] + kind;
    if ((m = ua.match(/(?:Chrome|CriOS)\/(\d+)/))) return 'Chrome ' + m[1] + kind;
    if ((m = ua.match(/(?:Firefox|FxiOS)\/(\d+)/))) return 'Firefox ' + m[1] + kind;
    if ((m = ua.match(/Version\/(\d+)[.\d]* (?:Mobile\/\S+ )?Safari\//))) return 'Safari ' + m[1] + kind;
    return 'Other' + kind;
  }
  function tabCount(add) {
    try {
      var n = Number(sessionStorage.getItem(TAB_KEY) || 0) || 0;
      if (add) sessionStorage.setItem(TAB_KEY, String(n + 1));
      return n;
    } catch (e) { return sent; }
  }
  // a connection that dropped, a request a page called off, the browser's own resize note: not the app's
  var NOT_OURS = /^(Script error\.?|ResizeObserver loop)|Failed to fetch|Load failed|NetworkError|network connection was lost|The Internet connection appears to be offline|AbortError|The operation was aborted|signal is aborted/i;

  function send(kind, message, file, line, col) {
    try {
      if (HERE && !window.__ddsPageErrorsHere) return false;
      if (sent >= PAGE_MAX || tabCount(false) >= TAB_MAX) return false;
      var what = scrub(String(message || '').replace(/^Uncaught (\w*Error|exception):?\s*/, function (x, name) { return name ? name + ': ' : ''; }), 300);
      if (!what || NOT_OURS.test(what)) return false;
      var source = from(file);
      if (source === null) return false;
      var key = what + '|' + source + '|' + (line || 0);
      if (seen[key]) return false;
      seen[key] = 1; sent++; tabCount(true);
      var body = JSON.stringify({ page: location.pathname, message: what, source: scrub(source, 160), line: line || null, col: col || null, kind: kind, browser: browser() });
      fetch(TO, { method: 'POST', body: body, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }).catch(function () { /* the report never makes an error */ });
      return true;
    } catch (e) { return false; }
  }
  /** The file, line and column at the top of an error's stack that names an address. */
  function topOf(err) {
    var m = String((err && err.stack) || '').match(/((?:https?|chrome-extension|moz-extension|safari-web-extension|webkit-masked-url|blob):[^\s()]+?):(\d+):(\d+)/);
    return m ? { file: m[1], line: Number(m[2]), col: Number(m[3]) } : { file: '', line: 0, col: 0 };
  }
  function wordsOf(err) {
    if (err && typeof err === 'object' && (err.message || err.name)) return (err.name ? err.name + ': ' : '') + (err.message || '');
    return typeof err === 'string' ? err : '';
  }
  function onError(e) {
    try {
      if (!e || (e.target && e.target !== window && e.target !== self)) return;   // a picture or script that didn't load is not a script error
      var err = e.error, at = topOf(err);
      send('error', e.message || wordsOf(err), e.filename || at.file, e.lineno || at.line, e.colno || at.col);
    } catch (x) { /* never */ }
  }
  function onRejection(e) {
    try {
      var r = e && e.reason;
      if (r && typeof r === 'object' && r.name === 'AbortError') return;
      var words = wordsOf(r), at = topOf(r);
      if (!words) return;   // refused with nothing: no words to go on
      send('rejection', words, at.file, at.line, at.col);
    } catch (x) { /* never */ }
  }
  function onEither(e) { (e && e.type === 'unhandledrejection' ? onRejection : onError)(e); }
  // A page with the one-line keeper in its <head> already listens: what it kept goes now, and
  // what it hears from here on comes straight here. A page without one gets listeners now.
  var kept = null;
  try { kept = window.__ddsErrs; } catch (e) { /* none */ }
  if (kept && typeof kept.length === 'number') {
    for (var i = 0; i < kept.length; i++) onEither(kept[i]);
    window.__ddsErrs = { length: 0, push: onEither };   // the keeper keeps 20 at most: `length` stays 0 here
  } else {
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
  }

  window.ddsPageErrors = {
    /** Sends an error a page caught itself. True when it went. */
    report: function (err) { var at = topOf(err); return send('error', wordsOf(err), at.file, at.line, at.col); },
  };
})();
