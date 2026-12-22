// ── The website editor's Reviews page ─────────────────────────────────────────────────────
// A part of its own: a first visit to the builder doesn't open it, so presence-core.js loads this the first time the page
// is opened (loadReviews there) and reaches it only through window.ddsReviews. It uses the core's functions, which are in by
// then, and of Edit mode's only the core's stand-ins (tests/presence/editor_parts_test.mjs holds both).
(function () {
/* ── Reviews (Phase RV): the owner's reputation desk — ask for reviews, approve /
 *    hide / reply. Propose-then-approve: nothing shows on the site until approved,
 *    then it appears where a page has a Reviews wall, on the next publish. Reuses the same api()/toast()/nice() spine
 *    as every other view; all safety + honest schema live server-side. ── */
const RV_ICSS = "width:100%;padding:9px 11px;border:1px solid var(--line,#ddd);border-radius:9px;font:inherit;box-sizing:border-box";
const RV_PLUM = BK_BTN + ";border-color:var(--plum,#5b3fa0);color:var(--plum,#5b3fa0)";
// Builder item 916: each press drew the whole page again, so a reply half typed under another review was gone, and the
// page started at its top. It is drawn once now. A press, or a later visit, changes only what is different: a review
// keeps its one row, with whatever is open in it, from card to card.
let RV = null;   // the page as drawn: { site, el, take(data, still) }
async function load(still) {   // still: read again under the person's eyes, so Google's own list isn't
  const wrap = $("reviewsWrap"); if (!wrap) return;
  const site = (S.site && S.site.id) || "", drawn = () => !!RV && RV.site === site && RV.el.isConnected;
  if (!drawn()) { RV = null; wrap.innerHTML = '<div class="loadline"><div class="lq">Loading reviews…</div><div class="shimmer"></div></div>'; }
  try {
    let d, answered;
    // a wall just added in Edit goes in first, and a press answered while this is out reads it again
    do { await dcSavePendingEdits(true).catch(() => {}); answered = WRITES_ANSWERED; d = (await api("GET", "/reviews")).data || {}; } while (answered !== WRITES_ANSWERED);
    if (drawn()) RV.take(d, still); else { wrap.innerHTML = ""; renderReviews(wrap, d); }
  } catch (err) {
    if (drawn()) { toast(nice(err), true); return; }
    wrap.innerHTML = "";
    const box = el("div", "card"); box.style.cssText = "padding:18px;border:1px solid var(--line,#eee);border-radius:12px";
    box.appendChild(el("p", null, err.status === 503
      ? "Reviews aren’t switched on yet. Your studio turns them on once — then this page comes to life."
      : nice(err)));
    wrap.appendChild(box);
  }
}
function rvCard(title, sub) {
  const c = el("div", "card"); c.style.cssText = "padding:18px 20px;border:1px solid var(--line,#eee);border-radius:12px;margin-bottom:18px";
  if (title) c.appendChild(el("h3", null, title)).style.cssText = "margin:0 0 4px;font-size:16px";
  if (sub) c.appendChild(el("p", "hint", sub)).style.margin = "0 0 12px";
  return c;
}
function rvStars(n) {
  const full = Math.max(0, Math.min(5, Math.round(+n || 0)));
  const s = el("span", null, "★".repeat(full) + "☆".repeat(5 - full));
  s.style.cssText = "color:var(--plum,#5b3fa0);letter-spacing:2px;font-size:15px"; s.setAttribute("aria-label", (full) + " out of 5"); return s;
}
// Builder item 915: "Showing on your site" stood over every approved review, also when no page had a Reviews wall, or it
// was approved a moment ago. The server says which pages have the wall, in the draft (`on`) and on the live site
// (`live_on`), and which reviews a visitor reads there (`on_site`, with the reply under it). These words claim no more.
function rvPages(names) { return "your " + (names.length < 2 ? names[0] + " page" : names.slice(0, -1).join(", ") + " and " + names[names.length - 1] + " pages"); }
// where they show, over the approved ones; `n`: how many there are
function rvWhere(w, n) {
  if (S.site && S.site.edition === "monitor") return "Your website is hosted somewhere else, so they stay here.";
  if (!w) return "They show where a page has a Reviews wall, once you publish.";
  const on = w.on, live = w.live_on, cap = on.length && n > w.max ? " The wall shows the newest " + w.max + "." : "";
  if (!on.length && !live.length) return "On no page yet. They show once a page has a Reviews wall.";
  if (!on.length) return "On " + rvPages(live) + " until your next publish. The Reviews wall has been taken off " + (live.length > 1 ? "them." : "it.");
  if (!w.published) return "On " + rvPages(on) + " once your site is published." + cap;
  if (!live.length) return "On " + rvPages(on) + " after your next publish." + cap;
  return (on.join("|") === live.join("|") ? "On " + rvPages(on) + "." : "On " + rvPages(live) + " now, and on " + rvPages(on) + " after your next publish.") + cap;
}
// what one review says for itself, where that differs from the line over them; `place`: 0 for the newest approved
function rvMark(r, w, place) {
  if (!w || !w.published || r.status === "pending") return "";
  if (r.status === "hidden") return r.on_site ? "On your site until your next publish" : "";
  if (!w.on.length) return "";
  if (!r.on_site) return w.live_on.length && place < w.max ? "After your next publish" : "";
  if (place >= w.max) return "On your site until your next publish";
  if ((r.owner_reply || "") === (r.site_reply || "")) return "";
  return r.owner_reply ? "Your reply shows after your next publish" : "Your reply comes off with your next publish";
}
// What each press says it did, by the same facts.
function rvSaid(did, r, w) {
  const next = w && w.on.length ? (w.published ? " It shows after your next publish." : " It shows once your site is published.") : "";
  if (did === "approve") return "Approved." + (!w ? "" : !next ? " It shows once a page has a Reviews wall." : r.on_site ? " It stays on your site." : next);
  if (did === "hide") return "Hidden." + (r.on_site ? " It comes off your site with your next publish." : " It won’t show on your site.");
  return r.owner_reply ? "Reply saved." + (r.status === "approved" && !(r.on_site && r.owner_reply === r.site_reply) ? next : "") : "Reply removed." + (r.site_reply ? " It comes off your site with your next publish." : "");
}
// The wall goes to the foot of Home in the editor, where it can be seen, moved and undone.
async function rvAddWall() {
  go("design");
  if (!(await dcSwitchPage("").catch(() => false))) return;   // the editor didn't load, or a save before this one was refused: both say so
  if (!BLOCKS_WORK) BLOCKS_WORK = currentBlocks();   // Edit opened just now: its list, as the section card would load it
  if (BLOCKS_WORK.some((b) => b && b.type === "reviews_wall")) { toast("Your Home page has a Reviews wall already. It goes live when you publish."); return; }
  dcAddAt("reviews_wall", BLOCKS_WORK.length);
  toast("A Reviews wall is at the end of your Home page. It goes live when you publish.");
}
function renderReviews(wrap, data) {
  // Is the person still here, not typing somewhere else by now? Safari gives the focus of a pressed button to what holds it.
  const stillAt = (n) => { const at = document.activeElement || document.body; return n.contains(at) || at.contains(n); };

  // ── 1. Ask for a review (item 115: it can point at the Google review box) ───
  const c1 = rvCard("Ask for a review", "Send a happy customer a friendly, branded link to leave a review. They write it — nothing is posted on their behalf.");

  // Where the request sends them: your site's review page, or the Google review box.
  const destWrap = el("div"); destWrap.style.cssText = "display:flex;gap:16px;flex-wrap:wrap;margin:0 0 12px";
  const mkDest = (value, label, disabled) => {
    const lab = el("label"); lab.style.cssText = "display:flex;align-items:center;gap:6px;font-size:13.5px" + (disabled ? ";color:var(--soft,#888)" : "");
    const rb = el("input"); rb.type = "radio"; rb.name = "rv-dest"; rb.value = value; rb.disabled = !!disabled; if (value === "site") rb.checked = true;
    lab.append(rb, el("span", null, label)); return lab;
  };
  destWrap.appendChild(el("span", null, "Send them to:")).style.cssText = "font-size:13px;font-weight:600";
  destWrap.appendChild(mkDest("site", "Your website’s review page", false));
  const toGoogle = destWrap.appendChild(mkDest("google", "Your Google review box", true));
  c1.appendChild(destWrap);
  const rvDest = () => { const r = wrap.querySelector('input[name="rv-dest"]:checked'); return r && r.value === "google" ? "google" : "site"; };

  const rowA = el("div"); rowA.style.cssText = "display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end;flex-wrap:wrap";
  const em = el("input"); em.type = "email"; em.placeholder = "Customer email"; em.style.cssText = RV_ICSS;
  const nm = el("input"); nm.type = "text"; nm.placeholder = "Their name (optional)"; nm.style.cssText = RV_ICSS;
  const ask = el("button", "pillbtn", "Send request"); ask.style.cssText = "height:38px;padding:0 16px;font-size:14px";   // outlined: Publish is the page's one filled button (experience review #38)
  ask.addEventListener("click", async () => {
    const email = em.value.trim(); if (!email) { toast("Add the customer's email", true); return; }
    ask.disabled = true;
    try {
      const r = await api("POST", "/reviews/request", { email, name: nm.value.trim(), destination: rvDest() });
      toast(r.data && r.data.sent === false ? "That address has opted out — nothing sent." : "Review request sent");
      em.value = ""; nm.value = "";
    } catch (err) { toast(nice(err), true); } finally { ask.disabled = false; }
  });
  const fA = (label, node) => { const w = el("label"); w.style.cssText = "display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600"; w.appendChild(el("span", null, label)); w.appendChild(node); return w; };
  rowA.append(fA("Email", em), fA("Name", nm), ask);
  c1.appendChild(rowA);

  // The Google link's state, in plain words — and the paste-once place id. Drawn again only when that changed.
  const gState = el("div"); gState.style.cssText = "margin-top:12px;padding:10px 12px;border:1px dashed var(--line,#ddd);border-radius:10px;font-size:13px";
  let linkDrawn = "";
  const drawLink = () => {
    const g = data.google || {}, facts = JSON.stringify([g.link, g.source, g.connected, g.place_id, g.can_save_place_id]);
    if (facts === linkDrawn) return;
    linkDrawn = facts; gState.innerHTML = "";
    const rb = toGoogle.querySelector("input"); rb.disabled = !g.link; toGoogle.style.color = g.link ? "" : "var(--soft,#888)";
    if (!g.link && rb.checked) destWrap.querySelector('input[value="site"]').checked = true;
    if (g.link && g.source === "google") { gState.appendChild(el("p", null, "Google requests use the review link from your Google listing.")).style.margin = "0"; return; }
    if (g.link) gState.appendChild(el("p", null, "Google requests use the review link you pasted.")).style.cssText = "margin:0 0 8px";
    else if (g.connected) gState.appendChild(el("p", null, "Your Google listing is connected, but Google hasn’t approved the listing connection yet, so it hasn’t handed back your review link. Paste your Google review link below to send Google requests now.")).style.cssText = "margin:0 0 8px";
    // builder item 371: the link people know, not a "place id"
    else gState.appendChild(el("p", null, "To send people to your Google review box, paste your Google review link. In your Google Business Profile, press Ask for reviews, then Copy link.")).style.cssText = "margin:0 0 8px";
    if (g.can_save_place_id === false) { gState.appendChild(el("p", "hint", "Saving a place id needs a one-time database update by your studio first.")).style.margin = "0"; return; }
    const rowG = el("div"); rowG.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
    const pid = el("input"); pid.type = "text"; pid.placeholder = "Your Google review link"; pid.setAttribute("aria-label", "Your Google review link"); pid.value = g.place_id || ""; pid.style.cssText = RV_ICSS + ";flex:1;min-width:220px";
    const sv = el("button", null, "Save Google link"); sv.dataset.needs = "configure"; sv.style.cssText = RV_PLUM;
    sv.addEventListener("click", async () => {
      sv.disabled = true;
      try {
        const d = (await api("POST", "/reviews/google-link", { place_id: pid.value.trim() })).data || {};
        toast(d.link ? "Saved — Google requests are ready" : "Cleared — requests use your website’s page");
        const mine = stillAt(gState);
        data.google = { ...data.google, link: d.link || null, place_id: d.place_id || null, source: d.link ? "pasted" : null };
        drawLink();
        sv.disabled = false; pid.value = d.place_id || "";   // the same link saved again: nothing was drawn
        if (mine) { const b = gState.querySelector("button"); if (b) b.focus({ preventScroll: true }); }
      } catch (err) { toast(nice(err), true); sv.disabled = false; }
    });
    rowG.append(pid, sv); gState.appendChild(rowG);
  };
  c1.appendChild(gState);
  c1.appendChild(el("div", "hint", "Tip: the best time to ask is right after a completed job, appointment, or sale.")).style.cssText = "margin-top:10px;font-size:12.5px";
  wrap.appendChild(c1);

  // the next two cards: what is ticked in one, or open in the other, stays
  const paidBox = wrap.appendChild(el("div")), googleBox = wrap.appendChild(el("div"));
  let paidDrawn = "";
  const drawBetween = (still) => {
    const paid = data.recently_paid || [], facts = JSON.stringify(paid);
    if (facts !== paidDrawn) {
      const ticked = [...paidBox.querySelectorAll("input:checked")].map((b) => b.value);
      paidDrawn = facts; paidBox.innerHTML = ""; rvPaidCard(paidBox, paid, rvDest);
      paidBox.querySelectorAll("input").forEach((b) => { b.checked = ticked.includes(b.value); });
    }
    if (still || googleBox.querySelector(".grv-box")) return;
    googleBox.innerHTML = ""; rvGoogleCard(googleBox, data.google || {}, () => data.wall || null);
  };

  // ── 2 to 4. Waiting for you, approved (and where they show, builder item 915), hidden: each review in its card ──
  const waits = rvCard("Waiting for you", "New reviews from your website. Approve the ones you're happy to show, reply if you like, or hide any you'd rather not display. Nothing here is public yet.");
  const none = el("p", "hint", "Nothing waiting. When a customer leaves a review, it appears here for your OK.");
  const shown = rvCard("Approved"), facts = shown.appendChild(el("div"));
  const away = rvCard("Hidden", "Kept, and not shown. You can approve any of these later.");
  const lists = { pending: waits.appendChild(el("div")), approved: shown.appendChild(el("div")), hidden: away.appendChild(el("div")) };
  const older = shown.appendChild(el("p", "hint"));
  wrap.append(waits, shown);
  const rows = new Map();   // a review's id → its row
  const put = (list, reviews, words) => {
    const els = reviews.map((r) => { let row = rows.get(r.id); if (!row) rows.set(r.id, row = rvRow(r, press)); row.show(r, words(r)); return row.el; });
    [...list.children].forEach((n) => { if (!els.includes(n)) n.remove(); });   // first what has left, so no other row moves
    els.forEach((n, i) => { if (list.children[i] !== n) list.insertBefore(n, list.children[i] || null); });
  };
  const draw = () => {
    const wall = data.wall || null, agg = data.aggregate || { count: 0, average: 0 }, of = (st) => (data.reviews || []).filter((r) => r.status === st);
    const pending = of("pending"), approved = of("approved"), hidden = of("hidden"), day = (r) => String(r.approved_at || r.created_at || "");
    const newest = approved.slice().sort((a, b) => day(b).localeCompare(day(a)));   // the order the wall takes them in
    const mark = (r) => rvMark(r, wall, newest.indexOf(r));
    waits.querySelector("h3").textContent = "Waiting for you" + (pending.length ? " (" + pending.length + ")" : "");
    if (pending.length) none.remove(); else waits.insertBefore(none, lists.pending);
    put(lists.pending, pending, () => "");
    shown.querySelector("h3").textContent = "Approved" + (agg.count ? " · " + (agg.average % 1 === 0 ? agg.average : agg.average.toFixed(1)) + "★ from " + agg.count : "");
    facts.innerHTML = "";
    if (!approved.length) facts.appendChild(el("p", "hint", "No approved reviews yet. Approve one above and it’s listed here."));
    else {
      const where = el("div", "rv-where"); where.style.cssText = "display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;margin:6px 0 8px";
      where.appendChild(el("p", null, rvWhere(wall, agg.count || approved.length))).style.cssText = "margin:0;font-weight:600;font-size:14px";
      if (wall && !wall.on.length) {
        const add = el("button", null, wall.live_on.length ? "Put it back on your Home page" : "Add one to your Home page"); add.type = "button"; add.style.cssText = RV_PLUM;
        add.addEventListener("click", rvAddWall); where.appendChild(add);
      }
      facts.appendChild(where);
      facts.appendChild(el("p", "hint", "Google shows no stars in its results for reviews you collect on your own site.")).style.margin = "0 0 12px";
    }
    put(lists.approved, approved, mark);
    // builder item 745 (PR 702 review S2): the list shows the newest 300; say how many older ones it leaves out
    const more = Number(data.more) || 0;
    older.hidden = more <= 0; older.textContent = "And " + more + " older review" + (more === 1 ? "" : "s") + " not listed here. The count and the stars above include them.";
    away.querySelector("h3").textContent = "Hidden (" + hidden.length + ")";
    if (!hidden.length) away.remove(); else if (!away.isConnected) wrap.appendChild(away);
    put(lists.hidden, hidden, mark);
  };
  // the stars after a press: the list's, or past its newest 300 the server's count moved by this one review
  const count = (r, was) => {
    const a = data.aggregate || { count: 0, average: 0 }, up = (data.reviews || []).filter((x) => x.status === "approved"), by = (r.status === "approved") - was;
    const n = data.more ? a.count + by : up.length, sum = data.more ? a.count * a.average + by * r.rating : up.reduce((t, x) => t + (+x.rating || 0), 0);
    data.aggregate = { count: n, average: n > 0 ? Math.round(sum / n * 10) / 10 : 0 };
  };
  // One press. Its row changes, and may go to another card; the one after it then stands where it stood, on the screen
  // and for the keyboard. With its own reply still open, or its card gone, the page stays with the row itself; and with
  // the person scrolled on by the time it is answered, with whatever is on their screen.
  async function press(row, btn, did, sent) {
    btn.disabled = true;
    let d;
    try { d = (await api("POST", "/reviews/" + row.r.id + "/" + did, sent)).data || {}; } catch (err) { toast(nice(err), true); btn.disabled = false; return; }
    btn.disabled = false;
    const r = row.r, was = r.status === "approved", at = document.activeElement, mine = stillAt(row.el);
    const y = (n) => n.getBoundingClientRect().top, seen = (n) => n.getBoundingClientRect().bottom > 0 && y(n) < innerHeight;
    if (did === "reply") {
      r.owner_reply = typeof d.owner_reply === "string" ? d.owner_reply : sent.reply;
      const box = row.el.querySelector(".rv-replybox"); if (box && box.querySelector("textarea").value.trim() === sent.reply) box.remove();   // typed on since: it stays open
    } else { r.status = did === "approve" ? "approved" : "hidden"; if (did === "approve") r.approved_at = new Date().toISOString(); count(r, was); }
    toast(rvSaid(did, r, data.wall || null));
    if (!row.el.isConnected) { draw(); return; }
    const own = did === "reply" || row.el.querySelector(".rv-replybox"), next = row.el.nextElementSibling;
    const then = own ? row.el : next || row.el.previousElementSibling || row.el.closest(".card").querySelector("h3");
    const stay = seen(row.el) ? then : [...wrap.querySelectorAll(".rv-row"), ...wrap.querySelectorAll(".card")].find(seen) || then;
    const rowAt = y(row.el), stood = seen(row.el) && stay === next ? rowAt : y(stay);
    draw();
    const kept = stay.isConnected ? stay : row.el, to = then.isConnected ? then : row.el;
    window.scrollBy({ top: y(kept) - (kept === stay ? stood : rowAt), behavior: "instant" });
    if (!mine) return;   // typing somewhere else by now: left alone
    const f = did === "reply" ? row.rep : own && at && at.tagName === "TEXTAREA" ? at : to;
    if (f === to) f.tabIndex = -1;
    f.focus({ preventScroll: true });
  }
  RV = { site: (S.site && S.site.id) || "", el: c1, take(d, still) {
    data = d;
    const ids = new Set((d.reviews || []).map((r) => r.id)); [...rows.keys()].forEach((id) => { if (!ids.has(id)) rows.delete(id); });
    drawLink(); drawBetween(still); draw();
  } };
  RV.take(data);
}
// ── 1b. Just paid you (item 115): the ticked list — an offer, never automatic ─
function rvPaidCard(host, paid, rvDest) {
  if (paid.length) {
    const cp = rvCard("Just paid you", "Customers whose invoice was paid recently — the best moment to ask. Tick who to ask; each person is asked at most once a month.");
    const boxes = [];
    paid.forEach((p) => {
      const row = el("label"); row.style.cssText = "display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--line,#eee);border-radius:10px;margin-bottom:6px;font-size:13.5px;cursor:pointer";
      const cb = el("input"); cb.type = "checkbox"; cb.value = p.contact_id; boxes.push(cb);
      const who = el("span", null, p.name || p.email); who.style.fontWeight = "600";
      const what = el("span", "hint", (p.purpose === "deposit" ? "Deposit" : "Paid") + (p.title ? " — " + p.title : "") + (p.paid_at ? " · " + bkWhenLabel(String(p.paid_at).slice(0, 10)) : ""));
      what.style.cssText = "font-size:12.5px";
      row.append(cb, who, what); cp.appendChild(row);
    });
    const go = el("button", "pillbtn", "Ask the ticked customers"); go.style.cssText = "height:36px;padding:0 16px;font-size:13.5px;margin-top:6px";
    go.addEventListener("click", async () => {
      const ids = boxes.filter((b) => b.checked).map((b) => b.value);
      if (!ids.length) { toast("Tick at least one customer", true); return; }
      go.disabled = true;
      try {
        const r = await api("POST", "/reviews/request", { contact_ids: ids, destination: rvDest() });
        const d = (r && r.data) || {};
        const skipped = (d.skipped || []).length;
        toast("Asked " + (d.sent || 0) + (skipped ? " — " + skipped + " skipped (asked recently, opted out, or no email)" : ""));
      } catch (err) { toast(nice(err), true); } finally { go.disabled = false; }
    });
    cp.appendChild(go);
    host.appendChild(cp);
  }
}
// ── 1c. Your Google reviews (item 115): pulled in once Google approves ──────
function rvGoogleCard(host, g, wall) {
  const cg = rvCard("Your Google reviews", null);
  if (g.listing && (g.listing.rating || g.listing.review_count)) {
    const line = el("div"); line.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap";
    line.appendChild(rvStars(g.listing.rating));
    line.appendChild(el("span", null, (g.listing.rating || "—") + " from " + (g.listing.review_count || 0) + " Google reviews")).style.fontWeight = "600";
    cg.appendChild(line);
    const bits = [];
    if (g.listing.new_reviews) bits.push(g.listing.new_reviews + " new in the last month");
    if (g.listing.unreplied) bits.push(g.listing.unreplied + " without a reply");
    if (bits.length) cg.appendChild(el("p", "hint", bits.join(" · "))).style.cssText = "margin:8px 0 0;font-size:12.5px";
    if (g.listing.maps_uri) {
      const a = el("a", null, "Open your listing on Google →"); a.href = g.listing.maps_uri; a.target = "_blank"; a.rel = "noopener";
      a.style.cssText = "display:inline-block;margin-top:10px;font-size:13px"; cg.appendChild(a);
    }
    // builder items 545 and 378: the reviews themselves, to show on the site's wall and to answer on Google
    rvGoogleList(cg.appendChild(el("div", "grv")), wall);
  } else {
    cg.appendChild(el("p", "hint", g.connected
      ? "Google hasn’t approved the listing connection yet. Your Google reviews will show here once it does — nothing for you to do."
      : "Not connected. Once Google approves the listing connection, connect your Google Business Profile and your Google reviews will show here."));
  }
  host.appendChild(cg);
}
// Builder items 545 and 378: a connected listing's Google reviews, each with a tick that shows it on
// the site's reviews wall and a Reply box that sends only when Send is pressed (google-reviews.js,
// loaded the first time the card draws, so the editor's own script stays as it was).
let RV_GOOGLE = null;
function rvGoogleList(host, wall) {
  if (!RV_GOOGLE) RV_GOOGLE = new Promise((res, rej) => {
    const sc = document.createElement("script"); sc.src = "/google-reviews.js?v=2";
    sc.onload = () => res(); sc.onerror = () => { RV_GOOGLE = null; sc.remove(); rej(new Error("not loaded")); };
    document.head.appendChild(sc);
  });
  RV_GOOGLE.then(() => window.ddsGoogleReviews.mount(host, { api, toast, nice, get wall() { return wall(); } })).catch(() => { host.textContent = "Your Google reviews couldn’t load just now. Open Reviews again in a moment."; });
}
// One review's row, made once (builder item 916); `show` changes its words and buttons, never what is open in it.
function rvRow(r, press) {
  const row = el("div", "rv-row"); row.style.cssText = "padding:12px 14px;border:1px solid var(--line,#eee);border-radius:10px;margin-bottom:8px";
  row.setAttribute("role", "group"); row.setAttribute("aria-label", "Review from " + (r.reviewer_name || "a customer"));
  const head = el("div"); head.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap";
  head.appendChild(rvStars(r.rating));
  const who = el("span", null, r.reviewer_name || "A customer"); who.style.cssText = "font-weight:600";
  head.appendChild(who);
  if (r.created_at) { const d = el("span", "hint", bkWhenLabel(String(r.created_at).slice(0, 10))); d.style.cssText = "font-size:12px;color:var(--soft,#888)"; head.appendChild(d); }
  row.appendChild(head);
  const mark = el("span", "rv-mark"); mark.style.cssText = "font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;background:var(--dds-warn-soft,#fef3c7);color:var(--dds-warn,#92400e)";   // builder item 915
  if (r.body) { const q = el("p", null, "“" + r.body + "”"); q.style.cssText = "margin:8px 0 0;color:var(--ink,#3d3646);font-size:14px;line-height:1.5"; row.appendChild(q); }
  const said = el("p"); said.style.cssText = "margin:6px 0 0;padding:6px 10px;border-left:3px solid var(--plum,#5b3fa0);color:var(--soft,#6b6478);font-size:13px;background:var(--bg,#faf9fc)";
  const acts = el("div"); acts.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px";
  const button = (words, css, fn) => { const b = el("button", null, words); b.style.cssText = css; b.addEventListener("click", () => fn(b)); acts.appendChild(b); return b; };
  const ap = button("Approve", RV_PLUM, (b) => press(it, b, "approve")), hd = button("Hide", BK_BTN, (b) => press(it, b, "hide"));
  const rep = button("Reply", BK_BTN, () => {
    if (row.querySelector(".rv-replybox")) { row.querySelector(".rv-replybox").remove(); return; }
    const box = el("div", "rv-replybox"); box.style.cssText = "margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start";
    const ta = el("textarea"); ta.value = it.r.owner_reply || ""; ta.placeholder = "A short public reply (optional)"; ta.maxLength = 1000; ta.style.cssText = RV_ICSS + ";min-height:60px;flex:1;min-width:220px";
    const sv = el("button", null, "Save reply"); sv.style.cssText = RV_PLUM;
    sv.addEventListener("click", () => press(it, sv, "reply", { reply: ta.value.trim() }));
    box.append(ta, sv); row.appendChild(box);
  });
  row.appendChild(acts);
  const it = { el: row, r, rep, show(now, words) {
    it.r = now;
    mark.textContent = words; if (words) head.appendChild(mark); else mark.remove();
    said.textContent = "You replied: " + now.owner_reply; if (now.owner_reply) row.insertBefore(said, acts); else said.remove();
    ap.hidden = now.status === "approved"; hd.hidden = now.status === "hidden"; rep.textContent = now.owner_reply ? "Edit reply" : "Reply";
  } };
  return it;
}
window.ddsReviews = { load };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["reviews"] = true;
