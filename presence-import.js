// ── The website editor's box for bringing in an old website ─────────────────────
// Opened from the Pages panel. It is a part of its own (builder item 878): few open it, and once a site at most, so
// the editor's first visit doesn't carry it. presence-core.js loads it the first time it is opened, and reaches it only
// through window.ddsSiteImport. It uses the core's own api, el, svDialog, toast and loadLatest.
// ── builder item 535 (Nov 30 2026): bring in an old website ──
// Read the old site's page list (POST /import/old-site/plan), tick what to bring, and it comes in a
// few at a time (POST /import/old-site/bring): each page a draft page hidden from the menu, with its
// Google headline and description; each post with its own date, its old address forwarding to it;
// the photos into Files. Nothing goes live until the next publish. The editor then loads the latest,
// so its next save builds on the new pages instead of writing over them.
// Item 617 (Dec 2026): nothing starts ticked (a first press brought in all 20 pages), with Tick all
// for a whole site; the old home page is offered first, as the home page; the box says when a
// page's parts didn't all fit.
// Item 878 (Dec 21 2026): an old site with no page list couldn't be brought in at all, though the line
// said its pages can be added by address. Its home page's links are the list then (from_home), and a
// page's address can be typed: under the list, or by itself when there is none. What came in says
// Already in, what didn't can be pressed again, and one press after another is fine. One thing at a time:
// no other website is read while pages come in, and a list goes as the next website is read. An address with a folder in it
// (homepages.example/~smith) lists only what is under it, and a page that leads somewhere else is left out and says where to.
(function () {
  function openSiteImport() {
    const d = svDialog("Bring in an old website", "Its pages come in as draft pages, hidden from the menu, with their Google headline and description. Posts keep their dates, and their old addresses forward by themselves. Photos go into Files. Nothing goes live until you publish.");
    const box = el("div", "si"), row = el("div", "si-row");
    const inp = el("input"); inp.type = "text"; inp.placeholder = "oldsite.com"; inp.setAttribute("aria-label", "The old website’s address");
    const read = el("button", "pillbtn sm inked", "Read its pages"); read.type = "button"; read.dataset.needs = "edit";
    row.append(inp, read);
    const out = el("div", "si-out"); out.setAttribute("role", "status");
    box.append(row, out); d.body.appendChild(box);
    setTimeout(() => inp.focus(), 30);
    let PLAN = null;
    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
    read.addEventListener("click", async () => {
      const v = inp.value.trim(); if (!v) { inp.focus(); return; }
      read.disabled = true; read.textContent = "Reading…"; out.innerHTML = "";
      try { PLAN = (await api("POST", "/import/old-site/plan", { from: v })).data; paint(); }
      catch (err) {
        const b = (err && err.body) || {};
        if (b.error === "no_sitemap" && b.host) { PLAN = { ...b, items: [] }; paint(); }
        else out.appendChild(el("p", "hint", nice(err)));
      }
      read.disabled = false; read.textContent = "Read its pages";
    });
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); read.click(); } });
    function paint() {
      out.innerHTML = "";
      const items = PLAN.items || [], home = items.filter((i) => i.kind === "home"), pages = items.filter((i) => i.kind === "page"), posts = items.filter((i) => i.kind === "post"), r = PLAN.room || {};
      const has = PLAN.under ? "" : !PLAN.from_home ? `has ${home.length ? `its home page, ${n(pages.length, "other page", "other pages")}` : n(pages.length, "page", "pages")} and ${n(posts.length, "post", "posts")}`
        : pages.length || posts.length ? `has no list of its pages. Its home page links to ${n(pages.length, "other page", "other pages")} and ${n(posts.length, "post", "posts")}` : "has no list of its pages, and its home page links to no others";
      const listed = PLAN.under ? `Only what is under ${PLAN.under} is listed: ${n(pages.length, "page", "pages")} and ${n(posts.length, "post", "posts")}. For the rest of ${PLAN.host}, type ${PLAN.host} alone` : `${PLAN.host} ${has}`;
      out.appendChild(el("p", "si-sum", PLAN.message || `${listed}${PLAN.left_out ? `. ${n(PLAN.left_out, "other address is", "other addresses are")} left out: archives, tags and files` : ""}. Room here for ${n(r.pages || 0, "more page", "more pages")}, ${n(r.posts || 0, "more post", "more posts")} and ${n(r.files || 0, "more photo", "more photos")}.`));
      const list = el("ul", "si-list"), rows = new Map();   // each row by its address: its tick, and the words beside it
      const addRow = (it, word, ticked) => {
        const li = el("li", "si-item"), lab = el("label"), cb = el("input"), k = el("span", "si-k", it.done ? "Already in" : word);
        cb.type = "checkbox"; cb.value = it.url; cb.checked = !!ticked; cb.disabled = !!it.done;   // item 617: nothing starts ticked
        lab.append(cb, el("code", null, it.path), k); li.appendChild(lab); list.appendChild(li); rows.set(it.url, { li, cb, k });
        return rows.get(it.url);
      };
      [["home", home, "Home page"], ["page", pages, "Pages"], ["post", posts, "Posts"]].forEach(([kind, arr, head]) => {
        if (!arr.length) return;
        list.appendChild(el("li", "si-group", head));
        arr.forEach((it) => addRow(it, kind === "home" ? "Home page" : kind === "page" ? "Page" : "Post"));
      });
      const open = () => [...list.querySelectorAll("input:not(:disabled)")];
      const all = el("button", "linkbtn si-all", "Tick all"); all.type = "button";
      all.addEventListener("click", () => { const on = !open().every((c) => c.checked); open().forEach((c) => { c.checked = on; }); label(); });
      // item 878: one page by its address, "/about", "about.html" or the whole address, on this old website only
      const add = el("div", "si-add"), addLab = el("label", null, "Add a page by its address"), addTo = el("div", "si-row"), addr = el("input"), addGo = el("button", "pillbtn sm", "Add"), said = el("p", "hint");
      addr.type = "text"; addr.id = "siAddr"; addLab.htmlFor = "siAddr"; addr.placeholder = `${PLAN.host}/about`; addr.inputMode = "url"; addr.autocomplete = "off"; addr.autocapitalize = "off"; addr.spellcheck = false;
      said.id = "siAddrSaid"; said.setAttribute("role", "status"); addr.setAttribute("aria-describedby", said.id); addGo.type = "button"; addGo.dataset.needs = "edit";
      addTo.append(addr, addGo); add.append(addLab, addTo, said);
      out.append(all, list, add);
      const bare = (h) => String(h || "").toLowerCase().replace(/^www\./, ""), sameKey = (u) => u.pathname.replace(/\/+$/, "").toLowerCase() + u.search;
      const pageAt = (typed) => {
        const first = typed.split(/[/?#]/)[0], named = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(first) && !/\.(html?|php|aspx?|cfm|jsp)$/i.test(first), base = PLAN.origin || `https://${PLAN.host}`;
        try {
          const u = new URL(/^https?:/i.test(typed) ? typed : named ? `${base.split("//")[0]}//${typed}` : typed, base + "/"); u.hash = "";
          return /^https?:$/.test(u.protocol) && bare(u.hostname) === bare(PLAN.host) ? u : null;
        } catch (_) { return null; }
      };
      const addPage = () => {
        const typed = addr.value.trim(), u = typed ? pageAt(typed) : null;
        if (!u) { said.textContent = typed ? `That isn’t a page of ${PLAN.host}. Type one like ${PLAN.host}/about.` : `Type a page’s address, like ${PLAN.host}/about.`; addr.setAttribute("aria-invalid", "true"); addr.focus(); said.scrollIntoView({ block: "nearest" }); return; }
        addr.removeAttribute("aria-invalid");
        let r = [...rows].find(([url]) => sameKey(new URL(url)) === sameKey(u)); r = r && r[1];
        if (r) { said.textContent = r.cb.disabled ? "That page is already in." : "It’s in the list, and ticked now."; if (!r.cb.disabled) r.cb.checked = true; }
        else {
          if (items.length && !list.querySelector(".si-added")) list.appendChild(el("li", "si-group si-added", "Added by address"));
          const path = u.pathname + u.search, top = path === "/"; r = addRow({ url: u.href, path }, top ? "Home page" : "Page", true); said.textContent = top ? "Added its home page." : `Added ${path}.`;
        }
        addr.value = ""; label(); addr.focus(); r.li.scrollIntoView({ block: "nearest" }); go.scrollIntoView({ block: "nearest" });   // the row in its list, then the button that brings it in
      };
      addGo.addEventListener("click", addPage);
      addr.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addPage(); } });
      const go = el("button", "pillbtn inked si-go", ""); go.type = "button"; go.dataset.needs = "edit";
      const picked = () => [...list.querySelectorAll("input:checked")].map((c) => c.value);
      const label = () => { const k = picked().length, free = open(); go.textContent = k ? `Bring in ${k}` : "Tick what to bring in"; go.disabled = !k; all.textContent = free.length && free.every((c) => c.checked) ? "Untick all" : "Tick all"; all.hidden = free.length < 2; list.hidden = go.hidden = !rows.size; };
      list.addEventListener("change", label); label();
      const prog = el("p", "si-prog"); prog.setAttribute("role", "status");
      out.append(go, prog);
      go.addEventListener("click", async () => {
        const urls = picked(), step = PLAN.batch || 3;
        const busy = [go, all, addr, addGo, inp, read, ...open()]; busy.forEach((x) => { x.disabled = true; }); said.textContent = "";
        const t = { page: 0, home: 0, post: 0, photos: 0, forwards: 0, full: 0, failed: 0, leftOut: 0, cut: 0, already: 0 }, gone = [], away = [], unnoted = [];
        for (let i = 0; i < urls.length; i += step) {
          prog.textContent = `Bringing in ${Math.min(i + step, urls.length)} of ${urls.length}…`;
          try {
            const res = (await api("POST", "/import/old-site/bring", { from: PLAN.host, urls: urls.slice(i, i + step) })).data || {};
            (res.results || []).forEach((x) => { if (x.state === "in") { t[x.kind]++; t.photos += x.photos_new ?? x.photos ?? 0; t.leftOut += x.left_out || 0; if (x.cut) t.cut++; } else if (x.state === "full") t.full++; else if (x.state === "already") t.already++; else if (x.why) away.push(`${x.path} ${x.why}`); else if (x.gone) gone.push(x.path); else t.failed++;
              const r = rows.get(x.url); if (!r) return;
              if (x.state === "in" || x.state === "already") { r.done = true; r.k.textContent = "Already in"; } else if (x.gone) r.k.textContent = x.why ? "Left out" : "No page there";
              if (r.done || x.gone || x.state === "full") r.cb.checked = false; });
            t.forwards += res.forwards || 0;
            if (res.unnoted) unnoted.push(...(res.results || []).filter((x) => x.state === "in").map((x) => x.path));
          } catch (err) { toast(nice(err), true); break; }
        }
        // builder item 645: where each kind went, said only for the kinds that came in (it promised posts when none did)
        const wentWhere = (x) => { const w = [x.page ? (x.page === 1 ? "the page waits under Not in the menu" : "the pages wait under Not in the menu") : "", x.home ? "the old home page’s words are under Old home page, for Home" : "", x.post ? (x.post === 1 ? "the post goes up with your next publish" : "the posts go up with your next publish") : ""].filter(Boolean).join("; "); return w ? w.charAt(0).toUpperCase() + w.slice(1) + "." : ""; };
        const came = [t.home ? "the home page" : "", t.page || !t.home ? n(t.page, t.home ? "other page" : "page", t.home ? "other pages" : "pages") : "", t.post || !(t.home || t.page) ? n(t.post, "post", "posts") : ""].filter(Boolean);
        const some = t.page || t.home || t.post, few = (a, word) => (a.length > 3 ? `${a.slice(0, 3).join(", ")} and ${a.length - 3} more` : a.join(word)), spots = few(gone, " or ");
        prog.textContent = (`${some ? `Brought in ${came.length > 1 ? `${came.slice(0, -1).join(", ")} and ${came[came.length - 1]}` : came[0]}, with ${n(t.photos, "photo", "photos")} in Files${t.forwards ? ` and ${n(t.forwards, "forward", "forwards")} from old addresses` : ""}.` : ""}${t.already ? ` ${n(t.already, "page was", "pages were")} in already.` : ""}${t.full ? ` ${n(t.full, "didn’t fit", "didn’t fit")}: the site is full.` : ""}${t.failed ? ` ${n(t.failed, "didn’t come in", "didn’t come in")}; try ${t.failed === 1 ? "it" : "them"} again.` : ""}${gone.length ? ` There is no page at ${spots}.` : ""}${away.length ? ` ${few(away, " and ")}, so ${away.length === 1 ? "it was" : "they were"} left out.` : ""}${t.leftOut ? ` ${n(t.leftOut, "part of a page", "parts of pages")} didn’t fit on ${t.leftOut === 1 ? "its page" : "their pages"}.` : ""}${t.cut ? ` ${n(t.cut, "long post", "long posts")} came in cut at 19,000 characters; add the rest by hand.` : ""}${unnoted.length ? ` We couldn’t note that ${few(unnoted, " and ")} ${unnoted.length === 1 ? "is in, so don’t bring it" : "are in, so don’t bring them"} in again if this list offers ${unnoted.length === 1 ? "it" : "them"} later.` : ""} ${wentWhere(t)}`).trim() || "Nothing came in.";
        busy.forEach((x) => { x.disabled = false; }); rows.forEach((r) => { if (r.done) r.cb.disabled = true; }); label(); prog.scrollIntoView({ block: "nearest" });
        if (some) { scheduleChangesRefresh(); try { await loadLatest(); } catch (_) { /* the editor's own toast says so */ } }
      });
    }
  }
  window.ddsSiteImport = { open: openSiteImport };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["import"] = true;
