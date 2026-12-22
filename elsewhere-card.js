// ── "Your website", the card for a website hosted somewhere else (builder item 947) ──────────
// Its address, whether it is watched, and the tag that shows it is theirs. The card stands on the
// Business tab (#monitorCard in presence.html). presence-core.js decides whether it shows and loads
// this file the first time it does (renderMonitorCard), so that the script every visit waits for
// stays light. The two share the page's one scope, as presence-edit.js does: S, $, el, api, toast,
// nice and inlineAdd are presence-core.js's, and it marks itself in with its last line.
async function elsewhereCard() {
  const monitorEdition = S.site?.edition === "monitor";
  const btn = $("btnMonitorConnect"); btn.textContent = "Add the website’s address";
  const wrap = $("monitorStatus"); wrap.innerHTML = "";
  try {
    const r = await api("GET", "/monitor/connection");
    const c = r.data;
    // builder item 947: one whose address is on its card on Sites is watched already, so the address isn't asked for again
    const known = !c && monitorEdition && S.site.custom_domain;
    btn.hidden = !!c;
    if (known) btn.textContent = "Show that it’s yours";
    if (!c && !known) return;
    const card = el("div", "deskopt");
    card.appendChild(el("div", "dol", monitorEdition || c.status === "verified" ? "watching over it" : "waiting on verification"));   // one on its own host is watched, tag or no tag
    card.appendChild(el("div", "dop", c ? c.url : known));
    if (!c || c.status !== "verified") {
      // What the tag does and doesn't start, in plain words. Builder item 947: it said it unlocks the up/down checks,
      // which run from the address alone (monitor/watched_uptime.ts), as the search numbers do. It starts the daily look
      // at the pages and Google's speed test; for a website being replaced here, only the look at how ready it is to move.
      // That it is checked every 15 minutes, tag or no tag, stands in the line above (presence.html).
      const why = el("p", "aihint", "Its Google search numbers come once Search Console is connected, and don’t wait for this. A tag on the website shows that it is yours, or that your client agreed. With one in place "
        + (monitorEdition ? "we also look at its pages once a day, and Google’s speed test runs each week." : "your studio can also see how ready the website is to move."));
      why.style.marginTop = "6px";
      card.appendChild(why);
      if (!c) { wrap.appendChild(card); return; }   // its tag comes with the button below
      const how = el("p", "aihint", c.instructions);
      how.style.marginTop = "6px";
      card.appendChild(how);
      if (c.last_check_note) card.appendChild(el("p", "aihint", "Last check: " + c.last_check_note));
    } else {
      card.appendChild(el("p", "aihint", `Verified ${new Date(c.verified_at).toLocaleDateString()} · looks like ${c.platform === "custom" ? "a custom site" : c.platform}`));
    }
    if (monitorEdition) card.appendChild(el("p", "aihint", "Disconnect ends the check every 15 minutes and any reminders before its domain runs out."));
    const acts = el("div", "doa");
    if (c.status !== "verified") {
      const v = el("button", "textact", "I’ve placed it, check now");
      v.addEventListener("click", async () => {
        try {
          const res = await api("POST", "/monitor/verify");
          toast(res.data.verified ? "Found it." : res.data.note, !res.data.verified);
          elsewhereCard();
        } catch (err) { toast(nice(err), true); }
      });
      acts.appendChild(v);
    }
    const d = el("button", "quietact", "Disconnect");
    d.addEventListener("click", async () => {
      try { await api("DELETE", "/monitor/connection"); if (monitorEdition) S.site.custom_domain = null; toast("Disconnected."); elsewhereCard(); }   // one address: it goes from its card on Sites too
      catch (err) { toast(nice(err), true); }
    });
    acts.appendChild(d);
    card.appendChild(acts);
    wrap.appendChild(card);
  } catch { /* quiet */ }
}
$("btnMonitorConnect").addEventListener("click", async (e) => {
  const btn = e.currentTarget, known = S.site?.edition === "monitor" && S.site.custom_domain;
  const save = async (b, done) => {
    if (!b.url) { toast("The website address is needed.", true); return; }
    try {
      await api("POST", "/monitor/connect", { url: b.url, method: "meta" });
      done(); await elsewhereCard();
      toast("Saved.");
    } catch (err) { toast(nice(err), true); }
  };
  if (!known) return inlineAdd("monitorAddWrap", [["url", "Your website’s address", "text", 200, "https://yourbusiness.com"]], save, "Connect it");
  btn.disabled = true; await save({ url: "https://" + known }, () => {}); btn.disabled = false;
});

// this part is in: ddsPart("elsewhere") in presence-core.js answers from here on
(window.__ddsParts || (window.__ddsParts = {}))["elsewhere"] = true;
