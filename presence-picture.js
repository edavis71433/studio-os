// ── What a press does in a picture of the site (builder items 879 and 1117) ──────────────────
// The picture on the Overview, and an earlier version on Edit mode's canvas, run none of the page's
// own scripts, because the app listens inside them (item 190, frameWall in presence-core.js). So what
// the site's scripts do for a visitor is done from here, the same way: the phone's menu
// (lib/site_shell.ts MENU_JS), the photo viewer and the slideshow (lib/site_block_scripts.ts BLOCK_JS),
// and the line beside a press that has nothing behind it in a draft (lib/page_in_one.ts say). The words
// and the classes are theirs, so the page's own styles draw all of it. tests/e2e/draft-looks-879.spec.ts
// and draft-presses-918.spec.ts press the same things here as in Preview.
//
// presence-core.js fetches this with the first picture (picturePress there) and shares its one scope,
// as presence-edit.js does: frameJump is the core's.
//   ddsPicture.open(frame)       once a picture has loaded: the slideshow's buttons, and the keys
//   ddsPicture.press(frame, e)   a press in it; true when it was answered here
(function () {
  "use strict";
  const link = (a) => (a && a.getAttribute("href")) || "";
  const seen = (n) => !!n && n.offsetHeight > 0;

  // ── the menu ──
  function menuOf(doc) {
    const head = doc.querySelector("header.site"), button = head && head.querySelector(".menu-btn"), sheet = head && head.querySelector(".site-menu");
    return button && sheet ? { head, button, sheet, folded: seen(button), open: sheet.classList.contains("open") } : null;
  }
  // as tall as there's room for, above a phone's Call bar
  function fit(doc, m) {
    const bar = doc.querySelector(".dds-phonebar");
    m.sheet.style.maxHeight = Math.max(120, doc.defaultView.innerHeight - m.sheet.getBoundingClientRect().top - (bar ? bar.offsetHeight : 0)) + "px";
  }
  function setMenu(doc, m, on) {
    m.sheet.classList.toggle("open", on); m.button.setAttribute("aria-expanded", String(on));
    if (on) fit(doc, m);
  }
  function setList(li, on) { li.classList.toggle("open", on); li.firstElementChild.setAttribute("aria-expanded", String(on)); }
  function shutLists(m, but) { m.sheet.querySelectorAll("li.open").forEach((li) => { if (!but || !li.contains(but)) setList(li, false); }); }

  // ── the line that says why ── under what was pressed, or over it when there's no room, and gone at
  // the next press or after a few seconds
  let note = null, timer = 0;
  function hush() { clearTimeout(timer); if (note) note.remove(); note = null; }
  function say(doc, t) {
    hush();
    const win = doc.defaultView, at = t.getBoundingClientRect(), wide = doc.documentElement.clientWidth, bar = doc.getElementById("presence-preview-badge");
    const end = seen(bar) ? bar.getBoundingClientRect().top : win.innerHeight;
    let stays = "absolute"; for (let x = t; x; x = x.parentElement) if (/fixed|sticky/.test(win.getComputedStyle(x).position)) stays = "fixed";
    note = doc.createElement("div"); note.setAttribute("role", "alert");
    note.textContent = doc.querySelector("script[data-live]") ? "This works once it’s on your live site." : "This works once your site is live.";
    note.style.cssText = "position:" + stays + ";left:0;top:0;z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(320px,calc(100vw - 24px));margin:0;padding:9px 14px;border:1px solid rgba(255,255,255,.5);border-radius:8px;background:#3a2470;color:#fff;font:600 14px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;text-align:left";
    (t.closest("dialog[open]") || doc.body).appendChild(note);
    const own = note.getBoundingClientRect();
    let y = at.bottom + 8; if (y + own.height + 8 > end) y = at.top - 8 - own.height;
    note.style.left = Math.max(12, Math.min(at.left, wide - 12 - own.width)) - own.left + "px";
    note.style.top = Math.max(8, Math.min(y, end - 8 - own.height)) - own.top + "px";
    timer = setTimeout(hush, 8000);
  }

  // ── a press ──
  function press(frame, e) {
    const doc = frame.contentDocument, t = e.target; hush();
    if (!doc || !t || !t.closest) return false;
    const done = () => { e.preventDefault(); e.stopImmediatePropagation(); return true; };
    const m = menuOf(doc);
    if (m) {
      if (t.closest(".menu-btn")) { setMenu(doc, m, !m.open); return done(); }
      // on the page beside an open menu, which is dimmed: the menu shuts, and the press goes no further
      if (m.folded && m.open && !m.head.contains(t)) { setMenu(doc, m, false); if (!t.closest(".dds-phonebar")) return done(); }
      if (!m.folded) shutLists(m, t);
      // a page's name with a list under it: the first press opens the list, the next follows the name
      const name = t.closest(".site-menu li.has-sub>a"), li = name && name.parentNode;
      if (li && (m.folded || !doc.defaultView.matchMedia("(hover:hover)").matches)) {
        const open = li.classList.contains("open");
        if (name.getAttribute("role") === "button" || !open) { if (!m.folded) shutLists(m, li); setList(li, !open); return done(); }
      }
      if (m.folded && m.open && t.closest(".site-menu a")) setMenu(doc, m, false);
    }
    // what has nothing behind it here: a form, the search box, a file with no address of its own yet
    const c = t.closest("a[href],button,input"), form = c && c.form;
    if (form) {
      if (c.type !== "submit" && c.type !== "image") return false;
      if (form.getAttribute("method") === "dialog") form.closest("dialog").close(); else say(doc, c);
      return done();
    }
    const h = link(c);
    // the server gives the draft's own photo or document an address that opens for ten minutes (builder item 1118): it
    // opens beside the app, as it does in Preview. One it could give no address to says why, below
    if (c && c.hasAttribute("download") && /^https:\/\//i.test(h)) { window.open(h, "_blank", "noopener"); return done(); }
    if (/^\/(?!\/)[^?#]*\./.test(h)) { say(doc, c); return done(); }
    if (h.indexOf("#form-") === 0) {   // a form in a box of its own, over the page
      const box = doc.getElementById(h.slice(1)), inPage = doc.getElementById("presence-" + h.slice(1));
      if (box || inPage) { if (!box) inPage.scrollIntoView(); else if (!box.open) box.showModal(); return done(); }
    }
    return false;
  }

  // ── the keys, and what the page draws for itself ──
  function open(frame) {
    const doc = frame.contentDocument;
    if (!doc || !doc.body || doc.ddsPicture) return;   // once a page
    doc.ddsPicture = true;
    const win = doc.defaultView, viewer = () => doc.querySelector(".lb:target");
    doc.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || e.isComposing) return;
      const m = menuOf(doc), lb = viewer(), t = e.target;
      if (e.key === "Escape" && lb) { e.preventDefault(); frameJump(frame, link(lb.querySelector(".lb-close"))); }
      else if (e.key === "Escape" && m && m.folded && m.open) { setMenu(doc, m, false); m.button.focus(); }
      else if (lb && /^Arrow(Left|Right)$/.test(e.key)) {
        const to = lb.querySelector(e.key === "ArrowLeft" ? ".lb-prev" : ".lb-next");
        if (to) { e.preventDefault(); frameJump(frame, link(to)); }
      } else if (lb && e.key === "Tab") {   // round inside the open photo
        const all = [...lb.querySelectorAll('a[href]:not([tabindex="-1"])')], i = all.indexOf(doc.activeElement);
        if (all.length) { e.preventDefault(); all[e.shiftKey ? (i > 0 ? i : all.length) - 1 : (i + 1) % all.length].focus(); }
      } else if ((e.key === "Enter" || e.key === " ") && t.matches && t.matches("li.has-sub>a[role=button]")) { e.preventDefault(); t.click(); }
      else if (e.key === "Enter" && t.tagName === "INPUT" && t.form && !/^(submit|button|reset|image|file|checkbox|radio)$/.test(t.type)) { e.preventDefault(); say(doc, t); }
    });
    // the viewer's Close takes the focus as a photo opens, and the photo has it back
    let last = null;
    const sync = () => {
      const lb = viewer(), to = lb ? lb !== last && lb.querySelector(".lb-close") : last && doc.querySelector('a.ga-zoom[href="#' + last.id + '"]');
      last = lb; if (to) to.focus();
    };
    win.addEventListener("hashchange", sync);
    win.addEventListener("resize", () => { const m = menuOf(doc); if (!m) return; if (m.folded) { if (m.open) fit(doc, m); } else { setMenu(doc, m, false); shutLists(m); } });
    doc.querySelectorAll(".block-carousel .carousel").forEach(slideshow);
  }
  function slideshow(box) {
    const doc = box.ownerDocument, track = box.querySelector(".cr-track"), slides = track ? [...track.querySelectorAll(".cr-slide")] : [], n = slides.length;
    if (n < 2) return;
    const make = (tag, cls, label, words) => { const b = doc.createElement(tag); b.className = cls; if (tag === "button") b.type = "button"; if (label) b.setAttribute("aria-label", label); b.textContent = words || ""; return b; };
    const at = () => Math.min(n - 1, Math.max(0, Math.round(track.scrollLeft / (slides[0].offsetWidth + 12))));
    const to = (i) => track.scrollTo({ left: slides[(i + n) % n].offsetLeft - slides[0].offsetLeft, behavior: "smooth" });
    const nav = make("div", "cr-nav"), prev = make("button", "cr-prev", "Previous slide", "‹"), next = make("button", "cr-next", "Next slide", "›"), dots = make("div", "cr-dots", "Slides");
    dots.setAttribute("role", "group");
    slides.forEach((_, i) => { const d = make("button", "cr-dot", "Slide " + (i + 1) + " of " + n); d.addEventListener("click", () => to(i)); dots.appendChild(d); });
    const mark = () => { const i = at(); [...dots.children].forEach((d, j) => d.setAttribute("aria-current", String(j === i))); };
    prev.addEventListener("click", () => to(at() - 1)); next.addEventListener("click", () => to(at() + 1));
    track.addEventListener("scroll", () => requestAnimationFrame(mark), { passive: true }); mark();
    nav.append(prev, dots, next); box.appendChild(nav);
    const hint = box.parentNode.querySelector(".cr-hint"); if (hint) hint.hidden = true;
  }

  window.ddsPicture = { open, press };
})();

// this part is in: ddsPart("picture") in presence-core.js answers from here on
(window.__ddsParts || (window.__ddsParts = {}))["picture"] = true;
