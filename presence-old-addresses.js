// ── The website editor's sheet for the addresses of an old website (builder list item 524) ──
// Out of presence-core.js with builder item 1171: it is for a site that moves here from another one, and opened a few times in that
// site's life. The core loads it as the sheet opens, and reaches it only through window.ddsOldAddresses. Its styles are in presence.css.
(function () {
  // The Old addresses sheet: the old site's kept page list (each with where it goes now, and what
  // the newest live check found), Check every old address, the addresses people tried last week
  // that aren't here (each with Add a forward), then the forwards themselves.
  function open(opts) {
    const o = opts || {};
    const d = svDialog("Old page addresses", "When a page moves, or an old website used other addresses, send visitors and Google to the new place.", () => { loadSearch(); });
    const panel = el("div", "oa"); d.body.appendChild(panel);
    const mgr = redirectsManager(() => { loadOld(); loadTried(); });
    const kept = el("section", "oa-part"); kept.setAttribute("aria-labelledby", "oaKeptH");
    const tried = el("section", "oa-part"); tried.setAttribute("aria-labelledby", "oaTriedH");
    panel.append(kept, tried);
    const fwd = el("section", "oa-part"); const fh = el("h3", "oa-h", "Forwards"); fwd.append(fh, mgr); panel.appendChild(fwd);
    let OLD = null, filter = o.only === "none" ? "none" : "all", busy = false;
    const ago = (iso) => { const t = Date.parse(iso || ""); return isFinite(t) ? new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }) : ""; };
    const nowWords = { page: "A page here", forward: "Forwards", none: "Nowhere to go yet" };
    const checkWords = { page: "Lands on a page", forwards: "Forwards", missing: "Not found", error: "Didn’t answer" };
    // builder item 873: an address the live check missed may have a page or a forward waiting in the draft, so its line says
    // that, not "Not found". One whose forward was tried, and leads to a page that isn’t there, still needs something done.
    const bare = (u) => String(u || "").split(/[?#]/)[0].replace(/\/$/, "");
    function rowSays(p) {
      const goes = nowWords[p.now] + (p.to && p.now === "forward" ? " to " + p.to : "");
      if (!p.check) return goes;
      if (p.check !== "missing" || p.now === "none") return checkWords[p.check] + (p.lands_at && p.check === "forwards" ? " to " + p.lands_at : "");
      if (deadEnd(p)) return goes + ", which isn’t there";
      return goes + (S.site && Date.parse(S.site.last_published_at) > Date.parse(p.checked_at) ? ", not checked since you published" : " when you publish");
    }
    const deadEnd = (p) => p.check === "missing" && p.now === "forward" && !!p.lands_at && (/\/\*$/.test(p.to) ? p.lands_at.startsWith(p.to.slice(0, -1)) : bare(p.lands_at) === bare(p.to));
    async function loadOld() {
      let r = null; try { r = await api("GET", "/redirects/old"); } catch (err) { kept.innerHTML = ""; kept.appendChild(el("p", "hint", nice(err))); return; }
      OLD = (r && r.data) || null; paintOld();
    }
    function paintOld() {
      kept.innerHTML = "";
      const h = el("h3", "oa-h", "The old site’s pages"); h.id = "oaKeptH"; kept.appendChild(h);
      if (!OLD || OLD.ready === false) { kept.appendChild(el("p", "hint", "Keeping the old page list needs one database step first. Your forwards work as before.")); return; }
      if (!OLD.total) {
        kept.appendChild(el("p", "hint", MOVE && MOVE.switched ? MOVE.host + " points here now, so its old pages can’t be read any more. Bring in a list of the old addresses below instead: Google Search Console’s Pages report has them." : "Keep the old site’s page list while its address still shows the old site: after the switch it can’t be read. “Bring in a whole list…” below reads it and keeps it."));
        return;
      }
      const c = OLD.counts || {}, k = OLD.checked || {};
      kept.appendChild(el("p", "oa-sum", `${OLD.total} page address${OLD.total === 1 ? "" : "es"}${OLD.host ? " of " + OLD.host : ""}${OLD.read_at ? ", kept " + ago(OLD.read_at) : ""}. ${(c.page || 0) + (c.forward || 0)} land on a page or a forward${c.none ? `; ${c.none} ${c.none === 1 ? "has" : "have"} nowhere to go yet` : ""}.`));
      if (k.at) kept.appendChild(el("p", "oa-sum", `Checked on the live site ${ago(k.at)}: ${(k.page || 0) + (k.forwards || 0)} land somewhere${k.missing ? `, ${k.missing} not found` : ""}${k.error ? `, ${k.error} didn’t answer` : ""}.`));
      const bar = el("div", "oa-bar");
      const chips = [["all", "All " + OLD.total], ["none", "Nowhere to go " + (c.none || 0)], ...(k.missing ? [["missing", "Not found " + k.missing]] : [])];
      chips.forEach(([key, label]) => { const ch = el("button", "oa-chip" + (filter === key ? " on" : ""), label); ch.type = "button"; ch.setAttribute("aria-pressed", String(filter === key)); ch.addEventListener("click", () => { filter = key; paintOld(); }); bar.appendChild(ch); });
      const chk = el("button", "pillbtn sm inked oa-check", k.at ? "Check again" : "Check every old address"); chk.type = "button"; chk.dataset.needs = "edit"; chk.id = "oaCheck";
      chk.disabled = !OLD.live || busy; chk.addEventListener("click", checkAll); bar.appendChild(chk);
      kept.appendChild(bar);
      if (!OLD.live) kept.appendChild(el("p", "hint", "Publish first: the check asks the live site for each old address."));
      const prog = el("p", "oa-prog"); prog.id = "oaProg"; prog.setAttribute("role", "status"); kept.appendChild(prog);
      const rows = (OLD.pages || []).filter((p) => filter === "all" || (filter === "none" ? p.now === "none" : p.check === "missing"));
      const list = el("ul", "oa-list");
      rows.slice(0, 300).forEach((p) => {
        const li = el("li", "oa-row " + (p.now === "none" || deadEnd(p) ? "bad" : "ok"));
        li.appendChild(el("code", "oa-path", p.path));
        li.appendChild(el("span", "oa-what", rowSays(p)));
        if (p.now === "none") { const add = el("button", "oa-add", "Add a forward"); add.type = "button"; add.dataset.needs = "edit"; add.addEventListener("click", () => mgr.prefill(p.path, "")); li.appendChild(add); }
        list.appendChild(li);
      });
      if (rows.length > 300) list.appendChild(el("li", "oa-more", `And ${rows.length - 300} more.`));
      if (!rows.length) list.appendChild(el("li", "oa-more", filter === "none" ? "Every old address lands on a page or a forward." : "None."));
      kept.appendChild(list);
    }
    async function checkAll() {
      if (busy || !OLD) return; busy = true;
      const paths = (OLD.pages || []).map((p) => p.path), all = paths.length; let done = 0, missing = 0;
      const btn = $("oaCheck"); if (btn) btn.disabled = true;
      try {
        for (let i = 0; i < paths.length; i += 25) {
          const prog = $("oaProg"); if (prog) prog.textContent = `Checking ${Math.min(i + 25, all)} of ${all}…`;
          const r = await api("POST", "/redirects/old/check", { paths: paths.slice(i, i + 25) });
          const got = (r && r.data && r.data.checked) || [];
          done += got.length; missing += got.filter((x) => x.check === "missing").length;
        }
        toast(`Checked ${done} old address${done === 1 ? "" : "es"}${missing ? `: ${missing} not found` : ": each lands somewhere"}.`, !!missing);
      } catch (err) { toast(nice(err), true); }
      busy = false; await loadOld(); loadMoveCard();
    }
    async function loadTried() {
      tried.innerHTML = "";
      const h = el("h3", "oa-h", "Addresses people tried last week that aren’t here"); h.id = "oaTriedH"; tried.appendChild(h);
      let r = null; try { r = await api("GET", "/redirects/missed"); } catch (_) { tried.appendChild(el("p", "hint", "They couldn’t be read just now.")); return; }
      const rows = (r && r.data && r.data.rows) || [];
      if (!rows.length) { tried.appendChild(el("p", "hint", "None: nobody tried an address that isn’t here last week. Robots’ guesses are left out.")); return; }
      const list = el("ul", "oa-list");
      rows.forEach((m) => {
        const li = el("li", "oa-row bad");
        li.appendChild(el("code", "oa-path", m.path));
        li.appendChild(el("span", "oa-what", `${m.people} ${m.people === 1 ? "person" : "people"}, ${m.tries} ${m.tries === 1 ? "try" : "tries"}`));
        const add = el("button", "oa-add", "Add a forward"); add.type = "button"; add.dataset.needs = "edit"; add.addEventListener("click", () => mgr.prefill(m.path, m.suggest || "/")); li.appendChild(add);
        list.appendChild(li);
      });
      tried.appendChild(list);
    }
    loadOld().then(() => { if (o.check && OLD && OLD.live && OLD.total) checkAll(); if (o.keep) { const open = d.body.querySelector(".rdx-open"); if (open && open.getAttribute("aria-expanded") !== "true") open.click(); const rd = d.body.querySelector(".rdx .rdx-b"); if (rd) rd.focus(); } });
    loadTried();
    if (o.only === "tried") setTimeout(() => tried.scrollIntoView({ block: "start" }), 50);
  }
  window.ddsOldAddresses = { open };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["old"] = true;
