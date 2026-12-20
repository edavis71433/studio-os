/* show-me.js — builder item 797: "Show me" walks a help answer's steps on the real pages.
 *
 * Ask for help (ask-help.js) answers from Studio OS's own written help; an answer's steps can
 * carry "marks": the page a press happens on and the thing to press there. Show me rings that
 * thing and puts a dark tip beside it, "Step 2 of 3, Press Business details", with Next and
 * Stop (Figma PC6veAy1hwHicCZCP5SS47, frame 1:366). Pressing the ringed thing goes on to the next
 * press; Next goes on without it. A press that opens another page carries the walk there: it
 * waits in this tab's sessionStorage, and shell.js loads this file again on the new page.
 *
 *   window.ddsShowMe.start(steps, { title })   steps: [{ text, marks: [{ page, target, title, tip, press }] }]
 *   window.ddsShowMe.stop()
 *   window.ddsShowMe.active()
 *
 * A mark's page is a path ("/sites.html"), or "*" for any page (the menu is on all of them). Its
 * target is a CSS selector; the first one showing wins. Something hidden in a closed menu is
 * reached through the button that opens it. Something that isn't there at all is said plainly,
 * with the step's words, and never stops the walk. On a phone the tip sits at the foot of the
 * screen, above the page, and every button is a finger wide. */
(function () {
  'use strict';
  if (window.ddsShowMe) return;
  var KEY = 'dds-showme';
  var KEEP_MS = 30 * 60 * 1000;   // a walk left for half an hour is over
  var S = null;                   // { steps, step, mark, title, at }
  var ring = null, tip = null, timer = 0, lastEl = null, lastKey = '';

  function now() { return Date.now(); }
  function loadState() {
    try {
      var s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (s && Array.isArray(s.steps) && s.steps.length && now() - (s.at || 0) < KEEP_MS) return s;
    } catch (_) { /* nothing kept */ }
    return null;
  }
  function saveState() { if (!S) return; S.at = now(); try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { /* this page only */ } }
  function clearState() { try { sessionStorage.removeItem(KEY); } catch (_) { /* */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function reduced() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } }
  function phone() { return (window.innerWidth || 1024) < 640; }

  // ── which page, which thing ──
  /** One of our own pages: a path on this site, never another site or a script (PR 717 review). */
  var SAME_SITE = /^\/(?![\/\\])[A-Za-z0-9._\/-]*(\?[^#]*)?(#.*)?$/;
  function goTo(page) { if (SAME_SITE.test(String(page || ''))) location.assign(withScope(page)); }
  function bare(p) { return String(p || '').split('#')[0].split('?')[0].replace(/\.html$/, '').replace(/\/+$/, '') || '/'; }
  function onPage(mark) { return !mark || !mark.page || mark.page === '*' || bare(mark.page) === bare(location.pathname); }
  function shows(el) {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    var cs = window.getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function firstShowing(sel) {
    var list = [];
    try { list = document.querySelectorAll(sel); } catch (_) { return null; }
    for (var i = 0; i < list.length; i++) if (shows(list[i]) && !inOwnUi(list[i])) return list[i];
    return null;
  }
  function anyThere(sel) { try { var e = document.querySelector(sel); return e && !inOwnUi(e) ? e : null; } catch (_) { return null; } }
  function inOwnUi(el) { return !!(el.closest && el.closest('#dds-showme-tip,#dds-askhelp')); }
  /** The visible button that opens whatever holds `el`: one that names its box (aria-controls: the
   *  phone menu, a closed panel), or a folded group's own heading button (the website menu's Site
   *  settings), the closest first. */
  function opener(el) {
    var openers = document.querySelectorAll('[aria-controls]');
    for (var i = 0; i < openers.length; i++) {
      var o = openers[i]; if (!shows(o)) continue;
      var ids = String(o.getAttribute('aria-controls') || '').split(/\s+/);
      for (var k = 0; k < ids.length; k++) { var box = ids[k] && document.getElementById(ids[k]); if (box && box.contains(el)) return o; }
    }
    // a menu link in the sidebar, which a phone hides: the phone's Menu button opens the drawer
    // that draws the same links
    if (el.closest && el.closest('#dds-shell, #dds-drawer')) {
      var menus = document.querySelectorAll('[aria-controls="dds-drawer"]');
      for (var j = 0; j < menus.length; j++) if (shows(menus[j])) return menus[j];
    }
    // a folded group: its heading button comes first in it (the website menu's Site settings)
    var a = el.parentElement;
    for (var up = 0; a && a !== document.body && up < 4; up++, a = a.parentElement) {
      var c = a.firstElementChild;
      if (c && c !== el && c.tagName === 'BUTTON' && c.getAttribute('aria-expanded') === 'false' && !c.contains(el) && shows(c)) return c;
    }
    return null;
  }

  // ── the walk ──
  function cur() { var st = S && S.steps[S.step]; return st ? { step: st, mark: (st.marks || [])[S.mark] || null } : null; }
  /** Walking into a page where a later press already is (they started on Sites, or inside the
   *  client): the presses before it are done. Looks ahead within the next few presses. */
  function skipAhead() {
    var c = cur(); if (!c || !c.mark || (c.mark.page && c.mark.page !== '*' && onPage(c.mark))) return;
    var s = S.step, m = S.mark;
    for (var seen = 0; seen < 4; seen++) {
      m++; if (m >= (S.steps[s].marks || []).length) { s++; m = 0; }
      var st = S.steps[s]; if (!st) return;
      var mk = (st.marks || [])[m]; if (!mk) return;
      if (mk.page && mk.page !== '*' && onPage(mk)) { S.step = s; S.mark = m; saveState(); return; }
    }
  }
  /** On to the next press. `leaving`: the press opens another page, so nothing is drawn here. */
  function advance(leaving) {
    if (!S) return;
    var st = S.steps[S.step];
    if (st && S.mark + 1 < (st.marks || []).length) S.mark++;
    else { S.step++; S.mark = 0; }
    if (S.step >= S.steps.length) { finish(); return; }
    saveState();
    if (!leaving) draw();
  }
  function finish() { stop('done'); }

  // ── drawing ──
  function css() {
    if (document.getElementById('dds-showme-css')) return;
    var st = document.createElement('style'); st.id = 'dds-showme-css';
    st.textContent =
      '#dds-showme-ring{position:fixed;z-index:2147483005;pointer-events:none;border:3px solid var(--dds-p,#6d3fd4);border-radius:10px;box-shadow:0 0 0 4px color-mix(in srgb,var(--dds-p,#6d3fd4) 28%,transparent);transition:all .18s ease-out}' +
      '#dds-showme-tip{position:fixed;z-index:2147483006;width:320px;max-width:calc(100vw - 24px);box-sizing:border-box;background:#3d2185;color:#fff;border-radius:16px;padding:16px 18px;box-shadow:0 20px 48px -12px rgba(23,21,34,.45);font-family:var(--dds-sans,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif);font-size:14px;line-height:1.5}' +
      '#dds-showme-tip .n{font-size:12.5px;font-weight:600;color:#e4dcfb;margin:0 0 4px}' +
      '#dds-showme-tip h2{font-family:var(--dds-serif,Fraunces,Georgia,serif);font-size:19px;font-weight:600;line-height:1.25;margin:0 0 6px;color:#fff}' +
      '#dds-showme-tip p{margin:0 0 12px;color:#f3effd}' +
      '#dds-showme-tip .acts{display:flex;align-items:center;gap:8px}' +
      '#dds-showme-tip button{font:inherit;font-size:14px;font-weight:600;min-height:44px;padding:0 18px;border-radius:999px;cursor:pointer}' +
      '#dds-showme-tip .next{background:#fff;color:#2a1b4a;border:1px solid #fff}' +
      '#dds-showme-tip .stop{background:transparent;color:#fff;border:1px solid transparent;text-decoration:underline;text-underline-offset:3px}' +
      '#dds-showme-tip button:focus-visible{outline:3px solid #f3c969;outline-offset:2px}' +
      '#dds-showme-tip.dock{left:12px !important;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));top:auto !important;width:auto;max-width:none}' +
      '#dds-showme-tip.dock.up{top:calc(12px + env(safe-area-inset-top,0px)) !important;bottom:auto}' +
      '@media (prefers-reduced-motion:reduce){#dds-showme-ring{transition:none}}';
    document.head.appendChild(st);
  }
  function ensureUi() {
    css();
    if (!ring) { ring = document.createElement('div'); ring.id = 'dds-showme-ring'; ring.setAttribute('aria-hidden', 'true'); document.body.appendChild(ring); }
    if (!tip) {
      tip = document.createElement('div'); tip.id = 'dds-showme-tip';
      tip.setAttribute('role', 'dialog'); tip.setAttribute('aria-modal', 'false'); tip.setAttribute('aria-labelledby', 'dds-showme-h');
      document.body.appendChild(tip);
      tip.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('button'); if (!b) return;
        if (b.classList.contains('stop')) stop('stopped');
        else if (b.classList.contains('next')) next();
      });
    }
  }
  function next() {
    var c = cur(); if (!c) return;
    var st = S.steps[S.step], lastMark = S.mark + 1 >= (st.marks || []).length;
    var after = lastMark ? (S.steps[S.step + 1] && (S.steps[S.step + 1].marks || [])[0]) : st.marks[S.mark + 1];
    advance();
    // the next press is on a page this one isn't: go there, when it is a page anyone can open
    if (S && after && after.page && after.page !== '*' && !onPage(after) && !after.inside) goTo(after.page);
  }
  function withScope(href) {
    var id = ''; try { id = new URLSearchParams(location.search).get('client') || ''; } catch (_) { /* */ }
    if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\/[^/]/.test(href)) return href;
    var parts = href.split('#'), path = parts[0], hash = parts.length > 1 ? '#' + parts.slice(1).join('#') : '';
    return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'client=' + encodeURIComponent(id) + hash;
  }
  function place(el) {
    if (!ring || !tip) return;
    var r = el ? el.getBoundingClientRect() : null;
    if (r) { ring.style.display = 'block'; ring.style.left = (r.left - 5) + 'px'; ring.style.top = (r.top - 5) + 'px'; ring.style.width = (r.width + 10) + 'px'; ring.style.height = (r.height + 10) + 'px'; }
    else ring.style.display = 'none';
    if (phone() || !r) {
      tip.classList.add('dock');
      // on a phone the tip sits at the foot, unless what it points at is down there: then at the top,
      // so it never covers the press it is asking for (the bottom bar's Menu button)
      tip.classList.toggle('up', !!r && r.top + r.height / 2 > (window.innerHeight || 0) / 2);
      if (!r && !phone()) { tip.classList.remove('dock'); tip.style.left = Math.max(12, (window.innerWidth - tip.offsetWidth) / 2) + 'px'; tip.style.top = '96px'; }
      return;
    }
    tip.classList.remove('dock');
    var w = tip.offsetWidth, h = tip.offsetHeight, vw = window.innerWidth, vh = window.innerHeight, gap = 14;
    var left, top;
    if (r.right + gap + w <= vw - 8) { left = r.right + gap; top = r.top + r.height / 2 - h / 2; }        // beside, to the right (the drawing)
    else if (r.left - gap - w >= 8) { left = r.left - gap - w; top = r.top + r.height / 2 - h / 2; }      // to the left
    else if (r.bottom + gap + h <= vh - 8) { left = r.left + r.width / 2 - w / 2; top = r.bottom + gap; } // below
    else { left = r.left + r.width / 2 - w / 2; top = r.top - gap - h; }                                   // above
    tip.style.left = Math.round(Math.min(Math.max(8, left), vw - w - 8)) + 'px';
    tip.style.top = Math.round(Math.min(Math.max(8, top), vh - h - 8)) + 'px';
  }
  function draw() {
    if (!S) return;
    skipAhead();
    var c = cur(); if (!c) { finish(); return; }
    ensureUi();
    var mk = c.mark || {}, total = S.steps.length, n = S.step + 1;
    var el = null, words = mk.tip || '', title = mk.title || c.step.text || '', canNext = true, nextWord = n === total && S.mark + 1 >= (c.step.marks || []).length ? 'Done' : 'Next';
    if (!onPage(mk)) {
      // its page isn't this one: say where it is; Next goes there unless only a press can
      title = c.step.text || title;
      words = mk.inside ? 'This happens inside a client. Open one from Sites, and this walk carries on there.' : 'That’s on another page. Press Next to go there.';
      canNext = !mk.inside;
    } else if (mk.target) {
      el = firstShowing(mk.target);
      if (!el) {
        var hidden = anyThere(mk.target), op = hidden && opener(hidden);
        if (op) {
          el = op;
          var named = (op.getAttribute('aria-controls') ? '' : String(op.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 40);
          title = named ? 'Open ' + named : 'Open the menu';
          words = 'Then ' + (mk.title ? mk.title.charAt(0).toLowerCase() + mk.title.slice(1) : 'press it') + '.';
        }
        else { words = (words ? words + ' ' : '') + 'I can’t point at it on this screen, so look for it here.'; }
      }
      if (mk.press && el) canNext = false;   // only the press itself can go on (it picks which one)
    }
    var key = S.step + '.' + S.mark + '|' + title;
    tip.innerHTML = '<p class="n">Step ' + n + ' of ' + total + '</p><h2 id="dds-showme-h" tabindex="-1">' + esc(title) + '</h2>' + (words ? '<p>' + esc(words) + '</p>' : '') +
      '<div class="acts">' + (canNext ? '<button type="button" class="next">' + nextWord + '</button>' : '') + '<button type="button" class="stop">Stop</button></div>';
    tip.setAttribute('aria-label', 'Show me, step ' + n + ' of ' + total);
    if (el && key !== lastKey) { try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); } catch (_) { el.scrollIntoView(); } }
    lastEl = el;
    place(el);
    if (key !== lastKey) {
      lastKey = key;
      var h = tip.querySelector('#dds-showme-h'); if (h) try { h.focus({ preventScroll: true }); } catch (_) { h.focus(); }
    }
    // the ringed thing moves as the page scrolls and draws: follow it, and find it again if it was redrawn
    clearInterval(timer);
    timer = setInterval(function () {
      if (!S) { clearInterval(timer); return; }
      if (lastEl && !lastEl.isConnected) { lastKey = ''; draw(); return; }
      if (!lastEl && mk.target && onPage(mk) && firstShowing(mk.target)) { lastKey = ''; draw(); return; }
      place(lastEl);
    }, 250);
  }

  // pressing the ringed thing is the step; it goes on once the press has done its work
  document.addEventListener('click', function (e) {
    if (!S || !lastEl || !e.target || !lastEl.contains(e.target)) return;
    var c = cur(); if (!c) return;
    var wasOpener = !(c.mark && c.mark.target && firstShowingIs(c.mark.target, lastEl));
    if (wasOpener) { setTimeout(function () { lastKey = ''; draw(); }, 350); return; }   // the menu opened: point at the thing inside it
    var a = e.target.closest && e.target.closest('a[href]');
    var leaving = !!(a && !a.hasAttribute('download') && a.target !== '_blank' && (function () { try { var u = new URL(a.href, location.href); return u.origin === location.origin && bare(u.pathname) !== bare(location.pathname); } catch (_) { return false; } })());
    advance(leaving);
    if (leaving && tip) tip.style.visibility = 'hidden';   // the next page draws it again
  }, true);
  function firstShowingIs(sel, el) { try { return Array.prototype.indexOf.call(document.querySelectorAll(sel), el) >= 0; } catch (_) { return false; } }
  window.addEventListener('resize', function () { if (S) place(lastEl); });
  window.addEventListener('scroll', function () { if (S) place(lastEl); }, true);
  document.addEventListener('keydown', function (e) { if (S && e.key === 'Escape' && !e.defaultPrevented) stop('stopped'); });

  function start(steps, opts) {
    var list = (Array.isArray(steps) ? steps : []).filter(function (s) { return s && Array.isArray(s.marks) && s.marks.length; });
    if (!list.length) return false;
    S = { steps: list, step: 0, mark: 0, title: String((opts && opts.title) || ''), at: now() };
    lastKey = ''; saveState();
    var first = list[0].marks[0];
    if (first && first.page && first.page !== '*' && !onPage(first) && !first.inside && !laterHere()) { goTo(first.page); return true; }
    draw();
    return true;
  }
  function laterHere() { for (var s = 0; s < S.steps.length; s++) for (var m = 0; m < S.steps[s].marks.length; m++) { var mk = S.steps[s].marks[m]; if (mk.page && mk.page !== '*' && onPage(mk)) return true; } return false; }
  function stop(why) {
    S = null; clearState(); clearInterval(timer); lastEl = null; lastKey = '';
    if (ring) { ring.remove(); ring = null; }
    if (tip) { tip.remove(); tip = null; }
    try { document.dispatchEvent(new CustomEvent('dds:showme-end', { detail: { why: why || 'stopped' } })); } catch (_) { /* */ }
  }

  window.ddsShowMe = { start: start, stop: stop, active: function () { return !!S; } };
  // a walk that moved here from another page goes on, once the page has drawn
  var kept = loadState();
  if (kept) {
    S = kept;
    var go = function () { setTimeout(draw, 300); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }
})();
