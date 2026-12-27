// ── The boxes of the map rank grid (builder list item 185) ───────────────────────────────────────
// A part of its own: only a studio opens these, each with a press, so presence-core.js loads this file at the first of them
// and reaches it only through window.ddsRank. The card itself, its map, its numbers and Scan now stay in the core and never
// wait for it. It uses the core's functions and its state for the card (RG, RG_PICK, RG_SHOW, RG_NAMES), which are in by
// then, and nothing of Edit mode's (tests/presence/rank_part_185_test.mjs holds both).
(function () {
function rgOpenSpot(scan, i) {
  const v = scan.ranks[i], ids = (scan.tops && scan.tops[i]) || [];
  const d = svDialog(rgSpotWords(i, scan.size, scan.spacing), `Searching “${scan.phrase}” here, ${rgName()} is ${v === 0 ? "not in the top 20" : v == null ? "unknown: Google didn’t answer here" : rgOrd(v)}.`);
  const ul = el("ul", "rg-spot"); d.body.appendChild(el("b", "hint", "The top 3 from here")); d.body.appendChild(ul);
  const paint = () => {
    ul.innerHTML = "";
    if (!ids.length) ul.appendChild(el("li", null, "Google didn’t answer for this spot."));
    ids.slice(0, 3).forEach((id, k) => {
      const li = el("li"); li.appendChild(el("span", "rg-dot top3", String(k + 1)));
      li.appendChild(el("span", "t", id === scan.place_id ? `${rgName()} (this business)` : rgNameOf(id)));
      const a = el("a", "rg-maps", "Maps ↗"); a.href = rgMapsOf(id); a.target = "_blank"; a.rel = "noopener"; a.setAttribute("aria-label", `${id === scan.place_id ? rgName() : rgNameOf(id)} on Google Maps`); li.appendChild(a);
      ul.appendChild(li);
    });
  };
  paint(); rgNames(ids.filter((id) => id !== scan.place_id)).then(paint);
  if (scan.center) {
    const at = rgSpotAt(scan.center, i, scan.size, scan.spacing);
    const a = el("a", "pillbtn sm", "Open this spot in Google Maps ↗"); a.href = `https://www.google.com/maps/search/${encodeURIComponent(scan.phrase)}/@${at.lat},${at.lng},14z`; a.target = "_blank"; a.rel = "noopener";
    const acts = el("div", "acts"); acts.appendChild(a); d.body.appendChild(acts);
  }
  d.body.appendChild(el("p", "hint", "Names from Google Maps, as you open this. A real phone here can differ a little: Google also weighs the person’s own searches."));
}
function rgOpenHistory() {
  const g = RG || {}, rows = g.history || [];
  const d = svDialog(`Every scan · ${rgName()}`, "Kept for good. Spot locations are cleared after 30 days, as Google asks.");
  const t = el("table", "rg-table");
  t.innerHTML = `<caption class="sr-only">Every scan of the map rank grid</caption><thead><tr><th scope="col">When</th><th scope="col">Search</th><th scope="col">How</th><th scope="col">Top 3</th><th scope="col">Average</th><th scope="col">Cost</th></tr></thead><tbody>${rows.map((h, i) => `<tr><td><button type="button" data-h="${i}">${esc(svWhen(h.scanned_at))}</button></td><td>${esc(h.phrase)}</td><td>${h.kind === "now" ? "Scan now" : "Monthly"}</td><td>${h.top3} of ${h.total}</td><td>${h.avg == null ? "–" : esc(String(h.avg))}</td><td>${esc(h.cost_words || "")}</td></tr>`).join("")}</tbody>`;
  d.body.appendChild(t);
  t.querySelectorAll("[data-h]").forEach((b) => b.addEventListener("click", () => {
    const h = rows[Number(b.dataset.h)]; RG_PICK = h.phrase;
    const latest = g.latest && g.latest[h.phrase];
    RG_SHOW = latest && latest.id === h.id ? null : { ...h, spacing: h.spacing || g.spacing, read: h.ranks.filter((v) => v != null).length, out: h.ranks.filter((v) => v === 0).length, change: null };
    d.close(); renderRankGrid();
  }));
  const month = new Date().toISOString().slice(0, 7), mine = rows.filter((h) => String(h.scanned_at).slice(0, 7) === month);
  d.body.appendChild(el("p", "hint", `This month: ${mine.length} scan${mine.length === 1 ? "" : "s"}, ${rgCost(mine.reduce((a, h) => a + (h.cost_usd || 0), 0))} at Google’s prices. Pick a date to show that scan on the card.`));
}
function rgBizBox(host, g, onChange) {
  host.innerHTML = "";
  const src = { listing: "From their Google listing", pasted: "From the place id pasted for reviews", search: "Found by name and address" };
  const box = el("div", "rg-biz"); host.appendChild(box);
  const show = (id) => { const n = RG_NAMES.get(id); box.querySelector("b").textContent = (n && n.name) || "A business on Google"; box.querySelector(".addr").textContent = (n && n.address) || ""; };
  if (g.place || g.suggested) {
    const p = g.place || g.suggested;
    box.appendChild(el("b", null, "…")); box.appendChild(el("span", "addr", "")); box.appendChild(el("span", "hint", "From Google Maps"));
    const row = el("div", "row"); box.appendChild(row);
    row.appendChild(el("span", "rg-src", (g.place ? "✓ " : "") + (src[p.source] || "On Google")));
    const a = el("a", "rg-maps", "Google Maps ↗"); a.href = p.maps; a.target = "_blank"; a.rel = "noopener"; row.appendChild(a);
    if (g.place) { const nb = el("button", "sv-linkbtn", "Not this one?"); nb.type = "button"; nb.addEventListener("click", () => rgOpenFind(onChange)); row.appendChild(nb); }
    else {
      const yes = el("button", "pillbtn sm inked", "Yes, that’s them"); yes.type = "button";
      yes.addEventListener("click", async () => { yes.disabled = true; try { await api("PUT", "/visibility/maps/place", { place_id: p.id, source: p.source }); toast("Matched on Google."); onChange(); } catch (err) { yes.disabled = false; toast(nice(err), true); } });
      const other = el("button", "sv-linkbtn", "Find it another way"); other.type = "button"; other.addEventListener("click", () => rgOpenFind(onChange));
      row.appendChild(yes); row.appendChild(other);
    }
    if (g.place && RG_HIDDEN()) box.appendChild(el("span", "hint", "Google hides this business’s address, so the grid centres on the address in its business details."));
    rgNames([p.id]).then(() => show(p.id));
  } else {
    box.appendChild(el("span", null, "Not matched yet. Find the business on Google by its name and address, once."));
    const f = el("button", "pillbtn sm inked", "Find the business on Google"); f.type = "button"; f.addEventListener("click", () => rgOpenFind(onChange));
    const row = el("div", "row"); row.appendChild(f); box.appendChild(row);
  }
}
function rgOpenSettings() {
  const g = RG || {};
  if (!g.studio) return;
  const draft = { enabled: !!g.enabled, phrases: (g.phrases || []).slice(), size: g.size || 7, spacing: g.spacing || 1 };
  const d = svDialog(`Map rank grid · ${rgName()}`, "Only the studio sees and changes this. The client sees the grid, never the cost.", () => loadRankGrid());
  const sw = el("label", "sv-switch"); const cb = el("input"); cb.type = "checkbox"; cb.id = "rgSwitch"; cb.checked = draft.enabled;
  const swt = el("span"); swt.appendChild(el("b", null, "Scan every month")); swt.appendChild(el("span", "hint", ` On the 1st, every search below. Off: nothing runs and nothing is spent.`));
  sw.append(cb, swt); d.body.appendChild(sw);
  cb.addEventListener("change", () => { draft.enabled = cb.checked; });
  const bizSec = el("div", "rg-dlg-sec"); bizSec.appendChild(el("b", null, "The business on Google"));
  const bizHost = el("div"); bizSec.appendChild(bizHost); d.body.appendChild(bizSec);
  const refreshBiz = async () => { try { RG = (await api("GET", "/visibility/maps")).data; } catch (_) {} rgBizBox(bizHost, RG || {}, refreshBiz); };
  rgBizBox(bizHost, g, refreshBiz);
  const phSec = el("div", "rg-dlg-sec"); d.body.appendChild(phSec);
  const phHead = el("b"); phSec.appendChild(phHead);
  const chips = el("div", "rg-chips"); phSec.appendChild(chips);
  const add = el("div", "rg-add"); const inp = el("input"); inp.type = "text"; inp.maxLength = 60; inp.placeholder = "plumber"; inp.setAttribute("aria-label", "A search to scan, the way a customer would type it");
  const addB = el("button", "pillbtn sm", "Add"); addB.type = "button"; add.append(inp, addB); phSec.appendChild(add);
  phSec.appendChild(el("p", "hint", "The way a customer would type it. A town in the search pins it to that town, as it would for them."));
  const paintPh = () => {
    phHead.textContent = `Searches to scan · ${draft.phrases.length} of 3`;
    chips.innerHTML = "";
    draft.phrases.forEach((p, i) => { const c = el("span", "rg-chip", p); const x = el("button", null, "✕"); x.type = "button"; x.setAttribute("aria-label", `Take “${p}” off`); x.addEventListener("click", () => { draft.phrases.splice(i, 1); paintPh(); paintCost(); }); c.appendChild(x); chips.appendChild(c); });
    add.hidden = draft.phrases.length >= 3;
  };
  const addIt = () => { const v = inp.value.replace(/\s+/g, " ").trim(); if (v.length < 2) { inp.focus(); return; } if (!draft.phrases.some((p) => p.toLowerCase() === v.toLowerCase())) draft.phrases.push(v); inp.value = ""; paintPh(); paintCost(); inp.focus(); };
  addB.addEventListener("click", addIt); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addIt(); } });
  const gridSec = el("div", "rg-dlg-sec"); gridSec.appendChild(el("b", null, "The grid")); d.body.appendChild(gridSec);
  const seg = (label, opts, key) => {
    const row = el("div", "rg-segrow"); if (label) row.appendChild(el("span", null, label));
    const s = el("div", "rg-seg"); s.setAttribute("role", "group"); s.setAttribute("aria-label", label || "Grid size");
    opts.forEach(([v, w]) => { const b = el("button", null, w); b.type = "button"; b.dataset.v = String(v); b.setAttribute("aria-pressed", draft[key] === v ? "true" : "false"); b.addEventListener("click", () => { draft[key] = v; s.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === String(v) ? "true" : "false")); paintCost(); }); s.appendChild(b); });
    row.appendChild(s); return row;
  };
  gridSec.appendChild(seg("", [[5, "5 × 5 · 25 spots"], [7, "7 × 7 · 49 spots"]], "size"));
  gridSec.appendChild(seg("Between spots", [[0.5, "½ mile"], [1, "1 mile"], [2, "2 miles"]], "spacing"));
  const across = el("p", "hint"); gridSec.appendChild(across);
  const costBox = el("div", "rg-costbox"); d.body.appendChild(costBox);
  const paintCost = () => {
    across.textContent = `Covers ${(draft.size - 1) * draft.spacing} miles across, centred on the business.`;
    const one = g.prices ? g.prices.scan_usd : 0.005, n = Math.max(1, draft.phrases.length);
    const hiddenUsd = g.prices && typeof g.prices.hidden_usd === "number" ? g.prices.hidden_usd : null;
    const each = RG_HIDDEN() && hiddenUsd != null ? hiddenUsd : one;
    costBox.innerHTML = `<b>What it costs</b>Each scan: ${draft.size * draft.size} searches that only list places, free, and one look-up of where the business is, ${esc(rgCost(one))}${hiddenUsd != null ? `, or ${esc(rgCost(hiddenUsd))} for a business that hides its address on Google` : ""}. ${n === 1 ? "One search" : n + " searches"} a month: ${esc(rgCost(each * n))}. Google’s price list, read ${esc(g.prices ? svWhen(g.prices.as_of + "T12:00:00Z") : "Nov 12, 2026")}.`;
  };
  paintPh(); paintCost();
  if (!g.key) d.body.appendChild(el("p", "sv-problem", "Google isn’t connected for the platform yet: the Places key is needed before anything can scan."));
  const acts = el("div", "acts"); const save = el("button", "pillbtn sm inked", "Save"); save.type = "button"; const cancel = el("button", "pillbtn sm", "Cancel"); cancel.type = "button";
  acts.append(save, cancel); d.body.appendChild(acts);
  cancel.addEventListener("click", () => d.close());
  save.addEventListener("click", async () => {
    save.disabled = true;
    try { await api("PUT", "/visibility/maps", draft); toast(draft.enabled && !g.enabled ? "Saved. The grid is on; its first scan usually runs within 15 minutes." : "Saved."); d.close(); }
    catch (err) { save.disabled = false; toast(nice(err), true); }
  });
}
function rgOpenFind(onDone) {
  const d = svDialog(`Which one is ${rgName()}?`, "We search Google for the name and address. Pick the business; we keep only Google’s id for it.");
  const row = el("div", "rg-add"); const inp = el("input"); inp.type = "text"; inp.maxLength = 160; inp.placeholder = "Business name, street, town"; inp.setAttribute("aria-label", "The business’s name and address");
  const go2 = el("button", "pillbtn sm", "Search"); go2.type = "button"; row.append(inp, go2); d.body.appendChild(row);
  const list = el("div", "rg-dlg-sec"); list.setAttribute("role", "group"); list.setAttribute("aria-label", "What Google found"); d.body.appendChild(list);
  const note = el("p", "hint"); note.setAttribute("role", "status"); d.body.appendChild(note);
  const acts = el("div", "acts"); const use = el("button", "pillbtn sm inked", "Use this one"); use.type = "button"; use.disabled = true;
  const none = el("button", "pillbtn sm", "None of these"); none.type = "button"; acts.append(use, none); d.body.appendChild(acts);
  const paste = el("details"); paste.appendChild(el("summary", "hint", "Have a place id from Google? Paste it instead"));
  const pin = el("input"); pin.type = "text"; pin.maxLength = 600; pin.placeholder = "ChIJ…"; pin.setAttribute("aria-label", "A Google place id");
  const pgo = el("button", "pillbtn sm", "Use this id"); pgo.type = "button"; const prow = el("div", "rg-add"); prow.append(pin, pgo); paste.appendChild(prow); d.body.appendChild(paste);
  let picked = null;
  const usePlace = async (place_id, source, btn) => {
    btn.disabled = true;
    try { await api("PUT", "/visibility/maps/place", { place_id, source }); toast("Matched on Google."); d.close(); if (onDone) onDone(); }
    catch (err) { btn.disabled = false; toast(nice(err), true); }
  };
  const search = async () => {
    go2.disabled = true; note.textContent = "Searching Google…"; list.innerHTML = ""; picked = null; use.disabled = true;
    try {
      const r = (await api("POST", "/visibility/maps/find", { query: inp.value.trim() })).data;
      if (!inp.value.trim()) inp.value = r.query;
      (r.found || []).forEach((f) => {
        f.address && RG_NAMES.set(f.id, { id: f.id, name: f.name, address: f.address, maps: f.maps });
        const b = el("button", "rg-cand"); b.type = "button"; b.setAttribute("aria-pressed", "false");
        const t = el("span", "t"); t.appendChild(el("b", null, f.name)); t.appendChild(el("span", null, [f.address, f.kind].filter(Boolean).join(" · "))); b.appendChild(t);
        b.addEventListener("click", () => { picked = f.id; list.querySelectorAll(".rg-cand").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false")); use.disabled = false; });
        const a = el("a", "rg-maps", "Maps ↗"); a.href = f.maps; a.target = "_blank"; a.rel = "noopener"; a.setAttribute("aria-label", `${f.name} on Google Maps`); a.addEventListener("click", (e) => e.stopPropagation());
        const line = el("div", "rg-segrow"); line.append(b, a); list.appendChild(line);
      });
      note.textContent = (r.found || []).length ? `From Google Maps. This search cost about ${r.cost_words} at Google’s prices.` : "Google found nothing for that. Try the name and the town only.";
    } catch (err) { note.textContent = ""; toast(nice(err), true); }
    go2.disabled = false;
  };
  go2.addEventListener("click", search); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(); } });
  use.addEventListener("click", () => { if (picked) usePlace(picked, "search", use); });
  none.addEventListener("click", () => d.close());
  pgo.addEventListener("click", () => { const v = pin.value.trim(); if (v) usePlace(v, "pasted", pgo); else pin.focus(); });
  search();
}
window.ddsRank = { spot: rgOpenSpot, history: rgOpenHistory, settings: rgOpenSettings };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["rank"] = true;
