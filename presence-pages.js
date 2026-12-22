// ── The website editor's Pages card: what its lower rows open ─────────────────────
// On every page, Header and footer, Not found page, Privacy and accessibility, Search appearance, and the Page menu.
// A part of its own (builder item 979): few visits open one, so Edit mode doesn't carry them. presence-edit.js loads it
// as the Pages card opens, and reaches it only through window.ddsPageBoxes. It uses Edit mode's functions and the core's,
// which are both in by then.
(function () {
  const pcDone = (close) => { const f = el("div", "pg-foot"); const d = el("button", "dc-modal-cancel pg-done", "Done"); d.type = "button"; d.addEventListener("click", () => close()); f.appendChild(d); return f; };
  // Item 158 (review file 03, finding 14): each line says whether it's on (presence-edit.js pcEveryState), and leads to where it's changed.
  function pcEvery() {
    const { box, close } = pcPane("pcEveryPane", "On every page");
    const paint = () => {
      box.textContent = "";
      const x = pcEveryState();
      box.appendChild(el("h3", "dc-modal-h", "On every page"));
      box.appendChild(el("p", "dc-modal-sub", "What sits on top of every page of your website, in one place. Changes go live when you publish."));
      const line = (id, title, state, says, go, goLabel) => {
        const r = el("div", "pc-every"); r.id = id;
        const h = el("div", "pc-every-h"); h.append(el("b", null, title), el("span", "pc-every-st" + (state === "On" ? " on" : ""), state)); r.appendChild(h);
        if (says) r.appendChild(el("p", "pc-note", says));
        if (go) { const b = el("button", "dc-modal-cancel", goLabel || "Change it"); b.type = "button"; b.addEventListener("click", go); const a = el("div", "pc-acts"); a.appendChild(b); r.appendChild(a); }
        box.appendChild(r);
        return r;
      };
      const toUpdates = (cardId) => () => { pcLeaveTo("updates"); setTimeout(() => { const c = $(cardId); if (c) { c.scrollIntoView({ block: "start", behavior: "smooth" }); const f = c.querySelector("input,button,textarea,select"); if (f) try { f.focus({ preventScroll: true }); } catch (_) {} } }, 350); };
      line("pcEveryAnn", "Announcement bar", x.annOn ? "On" : "Off", x.annOn ? "“" + x.ann + "”" : "One short notice across the top of every page, like a holiday closure.", toUpdates("annCard"), x.annOn ? "Change it" : "Add one");
      line("pcEveryPop", "Pop-up", x.popOn ? "On" : "Off", x.popOn ? "Shows to visitors by the rules you set." : "One calm pop-up with timing rules: a welcome offer or a sign-up box.", toUpdates("popCard"), x.popOn ? "Change it" : "Set one up");
      const pbBox = line("pcEveryPb", "Phone bar", x.pb ? "On" : "Off", "", null);
      pbPart(pbBox);
      pbBox.addEventListener("click", (e) => { if (e.target.closest("#pbSeg button")) setTimeout(() => { pcEverySub(); if (PC_PANE && PC_PANE.box === box) paint(); }, 50); });
      if (x.tags) line("pcEveryCookie", "Cookie notice", "On", "Your ad tags ask visitors first; the notice shows until they answer.", () => { closePagesCard(false); location.assign("/connections.html" + (location.search || "")); }, "Open ad tags");
      line("pcEveryHF", "Header and footer", "On", "Your name or logo and the menu on top; your details at the foot.", () => pcHeadFoot(), "Open");
      line("pcEveryNF", "Not found page", "On", "What someone sees after a broken or old link.", () => pcNotFound(), "Open");
      box.appendChild(pcDone(close));
    };
    paint();
  }
  // Header and footer: the same on every page. The header's arrangement is chosen here; the
  // logo is in Styles and the footer's words are the business details.
  function pcHeadFoot() {
    const { box, close } = pcPane("pcHeadFootPane", "Header and footer");
    const paint = () => {
      box.textContent = "";
      box.appendChild(el("h3", "dc-modal-h", "Header and footer"));
      box.appendChild(el("p", "dc-modal-sub", "The same on every page. Changes go live when you publish."));
      box.appendChild(el("h4", "pg-h", "Header"));
      box.appendChild(el("p", "pc-note", "Your name or logo, then the menu from this card."));
      const look = el("div"); look.dataset.needs = "configure"; navStyleRow(look, () => { if (PC_PANE && PC_PANE.box === box) paint(); }, "How it’s arranged"); box.appendChild(look);
      const logo = el("button", "dc-modal-cancel", "Change the logo"); logo.type = "button"; logo.dataset.needs = "configure";
      logo.addEventListener("click", () => { closePagesCard(false); openSettingsPanel("styles"); stylesTab("colours"); });
      const a1 = el("div", "pc-acts"); a1.style.marginTop = "12px"; a1.appendChild(logo); box.appendChild(a1);
      box.appendChild(el("h4", "pg-h", "Footer"));
      box.appendChild(el("p", "pc-note", "Your address, phone, email, opening hours and social links, from your business details, with links to your privacy and accessibility pages."));
      const biz = el("button", "dc-modal-cancel", "Change the business details"); biz.type = "button"; biz.addEventListener("click", () => pcLeaveTo("business"));
      const a2 = el("div", "pc-acts"); a2.appendChild(biz); box.appendChild(a2);
      // builder item 529: a line of the owner's own and up to three links beside Privacy and Accessibility, in Business details
      if (S.settings && "footer_line" in S.settings) box.appendChild(el("p", "pc-note", "A line of your own, like a licence number, and up to three links beside Privacy and Accessibility are in Business details, under Footer and privacy."));
      // builder item 622: the footer's own columns of links, once the database keeps them (0401)
      if (S.settings && "footer_columns" in S.settings) {
        box.appendChild(el("h4", "pg-h", "Columns of links"));
        box.appendChild(el("p", "pc-note", "Up to three, each with a title and its links, under your details in every page’s footer."));
        box.appendChild(footColsEditor());
      }
      box.appendChild(pcDone(close));
    };
    paint();
    pgFocusFirst(box);
  }
  // Builder item 622: up to three titled columns of links, each link one of the site's pages or another
  // website, an email or a phone number. Nothing is saved until Save the columns; the server keeps what
  // it can draw (lib/footer_columns.ts) and the footer shows them once published.
  const FC_COLS = 3, FC_LINKS = 8;
  function footColsTargets() {
    const out = [["/", "Home"]];
    (typeof hbStandardPages === "function" ? hbStandardPages() : []).forEach((p) => { if (p.key !== "home") out.push([p.path, p.title]); });
    dcPagesArr().forEach((p) => { if (p && p.slug && !p.access && !dcCompanionKey(p.slug)) out.push(["/" + p.slug + "/", p.title || p.slug]); });
    return out;
  }
  function footColsEditor() {
    const wrap = el("div", "fc-editor"); wrap.id = "fcEditor";
    const saved = Array.isArray(S.settings && S.settings.footer_columns) ? S.settings.footer_columns : [];
    let cols = saved.map((c) => ({ title: String(c.title || ""), links: (Array.isArray(c.links) ? c.links : []).map((l) => ({ label: String(l.label || ""), href: String(l.href || "") })) }));
    const targets = footColsTargets(), own = new Set(targets.map((t) => t[0]));
    const paint = () => {
      wrap.textContent = "";
      cols.forEach((c, ci) => {
        const col = el("div", "fc-col"); col.dataset.col = String(ci);
        const tl = el("label", "pg-fld"); tl.appendChild(el("span", null, "Column " + (ci + 1) + " title"));
        const ti = el("input", "fc-title"); ti.type = "text"; ti.maxLength = 40; ti.value = c.title; ti.placeholder = "e.g. Services";
        ti.addEventListener("input", () => { c.title = ti.value; });
        tl.appendChild(ti); col.appendChild(tl);
        c.links.forEach((l, li) => {
          const row = el("div", "fc-link");
          const lab = el("input", "fc-label"); lab.type = "text"; lab.maxLength = 40; lab.value = l.label; lab.placeholder = "Words on the link"; lab.setAttribute("aria-label", "Link " + (li + 1) + " words, column " + (ci + 1));
          lab.addEventListener("input", () => { l.label = lab.value; });
          const sel = el("select", "fc-page"); sel.setAttribute("aria-label", "Link " + (li + 1) + " goes to, column " + (ci + 1));
          targets.forEach(([href, name]) => { const o = el("option", null, name); o.value = href; sel.appendChild(o); });
          const other = el("option", null, "Another website, email or phone…"); other.value = ""; sel.appendChild(other);
          const url = el("input", "fc-url"); url.type = "text"; url.maxLength = 500; url.placeholder = "https://…, mailto:… or tel:…"; url.setAttribute("aria-label", "Link " + (li + 1) + " address, column " + (ci + 1));
          const isOwn = own.has(l.href) || !l.href;
          sel.value = isOwn ? (l.href || "/") : ""; if (isOwn && !l.href) l.href = "/";
          url.value = isOwn ? "" : l.href; url.hidden = isOwn;
          sel.addEventListener("change", () => { if (sel.value) { l.href = sel.value; url.hidden = true; } else { url.hidden = false; l.href = url.value.trim(); url.focus(); } });
          url.addEventListener("input", () => { l.href = url.value.trim(); });
          const rm = el("button", "dc-modal-cancel fc-rmlink", "Remove"); rm.type = "button"; rm.setAttribute("aria-label", "Remove link " + (li + 1) + " from column " + (ci + 1));
          rm.addEventListener("click", () => { c.links.splice(li, 1); paint(); });
          row.append(lab, sel, url, rm); col.appendChild(row);
        });
        const acts = el("div", "pc-acts");
        if (c.links.length < FC_LINKS) { const add = el("button", "dc-modal-cancel fc-addlink", "Add a link"); add.type = "button"; add.addEventListener("click", () => { c.links.push({ label: "", href: "/" }); paint(); const n = wrap.querySelectorAll(".fc-col")[ci].querySelectorAll(".fc-label"); if (n.length) n[n.length - 1].focus(); }); acts.appendChild(add); }
        const rmc = el("button", "dc-modal-cancel fc-rmcol", "Remove this column"); rmc.type = "button"; rmc.addEventListener("click", () => { cols.splice(ci, 1); paint(); });
        acts.appendChild(rmc); col.appendChild(acts);
        wrap.appendChild(col);
      });
      const foot = el("div", "pc-acts");
      if (cols.length < FC_COLS) { const addc = el("button", "dc-modal-cancel", "Add a column"); addc.type = "button"; addc.id = "fcAddCol"; addc.addEventListener("click", () => { cols.push({ title: "", links: [{ label: "", href: "/" }] }); paint(); const t = wrap.querySelectorAll(".fc-title"); if (t.length) t[t.length - 1].focus(); }); foot.appendChild(addc); }
      const save = el("button", "pillbtn sm inked", "Save the columns"); save.type = "button"; save.id = "fcSave";
      save.addEventListener("click", async () => {
        const clean = cols.map((c) => ({ title: c.title.trim(), links: c.links.map((l) => ({ label: l.label.trim(), href: l.href.trim() })).filter((l) => l.label && l.href) })).filter((c) => c.links.length);
        save.disabled = true;
        try { await settingsPut({ footer_columns: clean.length ? clean : null }); cols = clean; paint(); toast(clean.length ? "Your footer’s links are saved. Publish to apply." : "Your footer has no columns of links now. Publish to apply."); scheduleChangesRefresh(); refreshDesignPreview(); }
        catch (err) { toast(nice(err), true); save.disabled = false; }
      });
      foot.appendChild(save); wrap.appendChild(foot);
    };
    paint();
    return wrap;
  }
  // The not-found page: what a visitor sees after an old or broken link, and the forwards that
  // send old addresses to the right page (the Search card's own tool).
  function pcNotFound() {
    const { box, close } = pcPane("pcNotFoundPane", "Not found page");
    box.appendChild(el("h3", "dc-modal-h", "Not found page"));
    box.appendChild(el("p", "dc-modal-sub", "What someone sees after following a broken or old link."));
    // item 121: the ready-made page, or one of the owner's own (open to everyone: a password or
    // private page never answers a broken link)
    const pick = el("div", "pc-nf"); box.appendChild(pick);
    const paint = () => {
      pick.textContent = "";
      const own = dcPagesArr().filter((p) => p && p.slug && !p.access), cur = (own.find((p) => p.notFound) || {}).slug || "";
      const seg = el("div", "dc-seg pc-nf-seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Not found page");
      [["", "Ready-made"], ["own", "One of my pages"]].forEach(([v, name]) => {
        const b = el("button", null, name); b.type = "button"; b.dataset.v = v || "ready"; b.setAttribute("aria-pressed", String((cur ? "own" : "") === v));
        if (v && !own.length) { b.disabled = true; b.title = "Add a page of your own first"; }
        b.addEventListener("click", async () => { if ((cur ? "own" : "") === v) return; if (await pgSetNotFound(v ? own[0].slug : "")) paint(); });
        seg.appendChild(b);
      });
      pick.appendChild(seg);
      if (!cur) { pick.appendChild(el("p", "pc-note", own.length ? "Your site shows a short “That page isn’t here” page with a way back to Home." : "Your site shows a short “That page isn’t here” page with a way back to Home. Add a page of your own to use it instead.")); return; }
      const sel = el("select"); sel.id = "pcNotFoundPick";
      own.forEach((p) => { const o = el("option", null, p.title || p.slug); o.value = p.slug; o.selected = p.slug === cur; sel.appendChild(o); });
      sel.addEventListener("change", async () => { if (await pgSetNotFound(sel.value)) paint(); });
      pick.appendChild(pgField("Show this page", sel, "Its own address still works. The copy that answers broken links is kept out of Google."));
    };
    paint();
    box.appendChild(el("h4", "pg-h", "Forward old addresses"));
    box.appendChild(el("p", "pc-note", "Moved from an old website, or changed a page’s address? Send the old address to the page it lives on now."));
    box.appendChild(redirectsManager());
    box.appendChild(pcDone(close));
    pgFocusFirst(box);
  }
  // Builder item 623: the privacy and accessibility pages. Studio OS writes both from what the site
  // really does; a studio can put its own words on either, from one of its own pages (open to
  // everyone: a password or private page never stands in). The page shows at /privacy/ or
  // /accessibility/, where the footer's links go; its own address still works.
  function pcLegal() {
    const { box, close } = pcPane("pcLegalPane", "Privacy and accessibility");
    box.appendChild(el("h3", "dc-modal-h", "Privacy and accessibility"));
    box.appendChild(el("p", "dc-modal-sub", "Every page’s footer links to these two. We write both for you from what your site really does, or one of your own pages can take a page’s place."));
    const pick = el("div", "pc-nf pc-legal"); box.appendChild(pick);
    const paint = () => {
      pick.textContent = "";
      const own = dcPagesArr().filter((p) => p && p.slug && !p.access);
      [["privacy", "Privacy page", "/privacy/"], ["accessibility", "Accessibility page", "/accessibility/"]].forEach(([kind, title, at]) => {
        // builder item 529: an own privacy page on another website, set in Business details, wins over both
        const away = kind === "privacy" ? String((S.settings && S.settings.privacy_url) || "") : "";
        const cur = away ? "" : (own.find((p) => p.serves === kind) || {}).slug || "";
        const free = own.filter((p) => !p.serves || p.serves === kind);   // a page stands in for one of the two, never both
        pick.appendChild(el("h4", "pg-h", title));
        const seg = el("div", "dc-seg pc-nf-seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", title); seg.id = "pcLegalSeg-" + kind;
        [["", "Written for you"], ["own", "One of my pages"]].forEach(([v, name]) => {
          const b = el("button", null, name); b.type = "button"; b.dataset.v = v || "written"; b.setAttribute("aria-pressed", String(!away && (cur ? "own" : "") === v));
          if (v && !free.length) { b.disabled = true; b.title = "Add a page of your own first"; }
          b.addEventListener("click", async () => { if (!away && (cur ? "own" : "") === v) return; if (await pgSetLegal(kind, v ? free[0].slug : "")) paint(); });
          seg.appendChild(b);
        });
        pick.appendChild(seg);
        if (away) {
          pick.appendChild(el("p", "pc-note", "Your footer’s Privacy link opens your own page on another website, " + away + ", and we don’t publish ours. Change it in Business details, under Footer and privacy."));
          return;
        }
        if (!cur) {
          pick.appendChild(el("p", "pc-note", kind === "privacy"
            ? "Ours says what your site collects and why: the messages people send, the visit counter, and anything you add, like booking, a mailing list or ad tags. It changes by itself when your site does." + (S.settings && "privacy_words" in S.settings ? " You can add your own words under it in Business details, under Footer and privacy." : "")
            : "Ours says how your site is built to work for everyone, and how someone can tell you about a problem."));
          return;
        }
        const sel = el("select"); sel.id = "pcLegalPick-" + kind;
        free.forEach((p) => { const o = el("option", null, p.title || p.slug); o.value = p.slug; o.selected = p.slug === cur; sel.appendChild(o); });
        sel.addEventListener("change", async () => { if (await pgSetLegal(kind, sel.value)) paint(); });
        pick.appendChild(pgField("Show this page at " + at, sel, "Its own address still works."));
        if (kind === "privacy") pick.appendChild(Object.assign(el("p", "pc-note pc-legal-warn", "Have a lawyer read your privacy page before you publish. It has to say what your site collects and why, and it doesn’t change by itself when you add a form, booking or ad tags."), { id: "pcLegalLawyer" }));
      });
    };
    paint();
    box.appendChild(pcDone(close));
    pgFocusFirst(box);
  }
  // Search appearance: how every page reads on Google, one row each; a row opens that page's
  // settings, where its headline and description are changed.
  function pcSearchLook() {
    const { box, close } = pcPane("pcSearchPane", "Search appearance");
    box.appendChild(el("h3", "dc-modal-h", "Search appearance"));
    box.appendChild(el("p", "dc-modal-sub", "How each page shows on Google. Pick one to change its headline and description."));
    const list = el("div", "pc-seo");
    const hidden = new Set((S.settings && S.settings.pages_noindex) || []), seo = (S.settings && S.settings.page_seo) || {}, w = seoHomeWords();
    hbPageRows().forEach((pg) => {
      const key = pg.key === "home" ? null : pg.slug ? "page:" + pg.slug : PG_SEO_KEY[pg.key];
      let line;
      if (!key) line = w.title;
      else if (hidden.has(key)) line = "Hidden from Google";
      else line = (seo[key] && seo[key].title) || seoPageDefault(key, { name: w.name, siteDescription: w.description, offeringLabel: VOCAB.label, pageTitle: pg.title }).title;
      const b = el("button", "pc-mrow"); b.type = "button";
      const ic = el("span", "ic"); ic.innerHTML = HB_ICON[pg.icon] || HB_ICON.page; b.appendChild(ic);
      const t = el("span", "t"); t.appendChild(el("b", null, pg.title)); t.appendChild(el("span", null, line || "")); b.appendChild(t);
      b.insertAdjacentHTML("beforeend", '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>');
      b.addEventListener("click", () => pgOpenSettings({ href: pg.path }));
      list.appendChild(b);
    });
    box.appendChild(list);
    box.appendChild(pcDone(close));
    pgFocusFirst(box);
  }
  // The Page menu: what is open, and its closing, are presence-edit.js's (PI_OPEN, closePageInfoMenu).
  function dcRelTime(iso) {
    const t = Date.parse(iso || ""); if (!Number.isFinite(t)) return "";
    // floor, not round: "1 hour ago" must not become "2 hours ago" at 90 minutes,
    // and an edit made this morning must not read "yesterday" at 23.5 hours.
    const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    const days = Math.floor(hrs / 24);
    return days === 1 ? "yesterday" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  function pageInfoMenu() {
    const btn = $("btnPageInfo"); if (!btn) return;
    const m = el("div", "pp-pop pi-pop"); m.id = "pageInfoMenu"; m.setAttribute("role", "menu"); m.setAttribute("aria-label", "Page information");
    // 1. passive provenance — only when the data exists (it rides 409s; the guard
    //    itself stays optimistic_lock — this SHOWS who moved the draft, no lock UI)
    const lc = S.lastChange || null;
    if (lc && (lc.actor_kind || lc.at)) {
      const when = lc.at ? dcRelTime(lc.at) : "";
      const provText = "Last edit: " + lcWho(lc) + (when ? " · " + when : "");
      // a role=menu may only contain menuitems — the passive line rides the menu's
      // accessible NAME instead, and the visual div is hidden from the tree.
      m.setAttribute("aria-label", "Page information — " + provText);
      const prov = el("div", "pi-prov", provText); prov.setAttribute("aria-hidden", "true");
      m.appendChild(prov);
    }
    const mi = (label, fn, opts) => {
      const b = el("button", "pp-pop-item" + (opts && opts.danger ? " danger" : ""), label);
      b.type = "button"; b.setAttribute("role", "menuitem");
      if (opts && opts.id) b.id = opts.id;
      if (opts && opts.title) b.title = opts.title;
      b.addEventListener("click", () => { closePageInfoMenu(); fn(); });
      m.appendChild(b); return b;
    };
    mi("Publish now…", () => openRitual(), { id: "piPublishNow", title: "Review every change, then put it live — the same door as the Publish button" });
    mi("Publish later / scheduled changes…", () => openRitual({ schedule: true }), { id: "piPublishLater", title: "Pick a time — your changes go live on their own; see or cancel anything already scheduled" });
    mi("Share a draft link…", () => shareDraftLink(), { id: "piShareDraft", title: "Copy a private, expiring link to this draft — no sign-in needed to view" });
    mi(onAPhone() ? "Open in my browser…" : "Open on my phone…", () => openOnPhone(), { id: "piOnPhone", title: "See this draft on your phone, the way a visitor would: a code its camera opens, for the same private link" });
    // Take offline / bring back (G10) — state from the SAME /preview/status
    // History uses, cached in S.previewStatus so reopens paint instantly, then
    // revalidated in the background. A fetch failure must NOT hide the item —
    // after the hard move this menu is the action's ONLY home; it degrades to a
    // disabled, honest label instead. Never-published sites hide it (nothing to
    // take offline), and revalidation can bring it back.
    let offAction = null;
    const offBtn = mi("Take offline / bring back…", () => { if (offAction) offAction(); }, { id: "piOffline" });
    offBtn.dataset.needs = "configure";
    offBtn.disabled = true;
    const setOffState = (live) => {
      if (!PI_OPEN || PI_OPEN.menu !== m) return;
      if (!live || !live.published) { offBtn.hidden = true; return; }
      offBtn.hidden = false; offBtn.disabled = false;
      if (live.offline_since) { offBtn.textContent = "Bring back online"; offBtn.classList.remove("danger"); offAction = siteBringOnline; }
      else { offBtn.textContent = "Take site offline…"; offBtn.classList.add("danger"); offAction = siteTakeOffline; }
    };
    if (S.previewStatus) setOffState(S.previewStatus.live);
    api("GET", "/preview/status")
      .then((r) => { S.previewStatus = r.data || null; setOffState(r.data && r.data.live); })
      .catch(() => { if (PI_OPEN && PI_OPEN.menu === m && offBtn.disabled && !offBtn.hidden) offBtn.textContent = "Offline controls — couldn’t check just now"; });
    // Page properties — the SAME items (and functions) the ⋯ menus offer, for the
    // page open on the canvas. The ⋯ on pills/tree rows stays (it acts on ANY page).
    const propLabel = () => "Page properties: " + dcPageTitle(DC_PAGE) + " ";
    const propBtn = el("button", "pp-pop-item", propLabel() + "▸");
    propBtn.type = "button"; propBtn.id = "piPageProps"; propBtn.setAttribute("role", "menuitem"); propBtn.setAttribute("aria-expanded", "false");
    const grp = el("div", "pi-grp"); grp.hidden = true;
    dcPageMenuItems(DC_PAGE, () => closePageInfoMenu()).forEach((b2) => { b2.setAttribute("role", "menuitem"); grp.appendChild(b2); });
    propBtn.addEventListener("click", () => {
      grp.hidden = !grp.hidden;
      propBtn.setAttribute("aria-expanded", String(!grp.hidden));
      propBtn.textContent = propLabel() + (grp.hidden ? "▸" : "▾");
    });
    m.appendChild(propBtn); m.appendChild(grp);
    mi("Page settings…", () => pgOpenSettings({ href: dcPagePath() }), { id: "piSearchShare", title: "This page’s name, address, place in the menu and how it shows on Google" });
    mi("Usable by everyone…", () => openUsable(), { id: "piUsable", title: "Check the draft for photos without a description, faint words and buttons that only say “Click here”" });
    document.body.appendChild(m);
    // ≤760px: the bottom-sheet presentation the slide-over panels already use
    if (window.matchMedia && window.matchMedia("(max-width:760px)").matches) {
      m.classList.add("sheet");
    } else {
      const r = btn.getBoundingClientRect(), mh = m.offsetHeight || 0;
      m.style.top = (r.bottom + 6 + mh > window.innerHeight - 8 ? Math.max(8, r.top - 6 - mh) : r.bottom + 6) + "px";   // the button sits low in the Pages card: open upward
      m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 12)) + "px";
    }
    btn.setAttribute("aria-expanded", "true");
    const onDown = (e) => { if (!m.contains(e.target) && !btn.contains(e.target)) closePageInfoMenu(false); };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closePageInfoMenu(); return; }
      if (e.key === "Tab") { closePageInfoMenu(false); return; }   // menu convention: Tab leaves — close, let focus move on
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        const items = Array.from(m.querySelectorAll('[role="menuitem"]')).filter((it) => !it.disabled && !it.hidden && it.offsetParent !== null);
        if (!items.length) return;
        e.preventDefault();
        const i = items.indexOf(document.activeElement);
        const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1
          : e.key === "ArrowDown" ? (i < 0 ? 0 : (i + 1) % items.length)
          : (i <= 0 ? items.length - 1 : i - 1);
        items[next].focus();
      }
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    PI_OPEN = { menu: m, onDown, onKey };
    setTimeout(() => { try { const f = m.querySelector(".pp-pop-item:not(:disabled)"); if (f) f.focus(); } catch (_) {} }, 20);
  }
  window.ddsPageBoxes = { pcEvery, pcHeadFoot, pcNotFound, pcLegal, pcSearchLook, pageInfoMenu };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["pages"] = true;
