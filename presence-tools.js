// ── The website editor: an Outside tool section's own options ──────────────────────
// Builder items 554 and 290. The owner pastes a Calendly, OpenTable or Google Maps link, or picks one of the tools the
// studio names for this site (Settings saves the list as outside_tools; only the studio may change it, and each named
// tool's address joins the site's safety rule at publish). The section copies the tool's name and address, so it draws as
// it was picked; the server draws it only while the studio still names that tool. The studio sees the list here too, to add
// or remove a tool.
// A part of its own: few pages have such a section, so Edit mode doesn't carry this. presence-edit.js loads it as it draws the
// card of a page's sections (renderBlocksCard) with one of these on it, and reaches it only through window.ddsToolOptions. It
// uses Edit mode's functions and the core's, which are both in by then: a pasted link is read there (pastedLink, webLink), as a
// video's is.
(function () {
  // The three tools an owner adds by pasting a link, and the heading and button words each has when the owner wrote none
  const TOOL_WORDS = { Calendly: ["Book a time", "See open times"], OpenTable: ["Reserve a table", "Find a table"], "Google Maps": ["Find us", "Show the map"] };
  // The one a link belongs to: its name, the one address that is kept, and whether a press opens it on the page (here). null for any other.
  function toolLink(raw) {
    const u = webLink(pastedLink(raw)); if (!u) return null;
    const host = u.hostname.toLowerCase(), path = u.pathname.split("/").filter(Boolean), q = u.searchParams;
    if (/^(?:www\.)?calendly\.com$/.test(host)) return path[0] && !/^(?:app|login|signup|event_types|users|organization|integrations|scheduled_events|admin|oauth|help|pricing|blog|legal)$/i.test(path[0]) ? { name: "Calendly", url: "https://calendly.com" + u.pathname + u.search, here: true } : null;
    const land = (/^(?:www\.)?opentable\.(com|co\.uk|ca|com\.au|com\.mx|de|es|ie|it|nl|jp|hk|sg|ae)$/.exec(host) || [])[1];
    if (land) {
      const at = "https://www.opentable." + land, rid = (/^\d{1,9}$/.exec(q.get("rid") || q.get("restref") || "") || [])[0], lang = (/^[a-z]{2}-[a-z]{2}$/i.exec(q.get("lang") || "") || [])[0] || "en-US";
      // no restaurant number in the link: OpenTable shows that page only on its own site
      return rid ? { name: "OpenTable", url: at + "/restref/client/?rid=" + rid + "&restref=" + rid + "&lang=" + lang, here: true } : path.length ? { name: "OpenTable", url: at + u.pathname, here: false } : null;
    }
    if (!/^(?:www\.|maps\.)?google\.com$/.test(host) || !/^\/maps\/embed\/?$/.test(u.pathname)) return null;
    const pb = q.get("pb") || "", url = "https://www.google.com/maps/embed?pb=" + encodeURIComponent(pb);
    return /^!1m\d+!/.test(pb) && /!2d-?\d{1,3}(?:\.\d+)?!/.test(pb) && /!3d-?\d{1,2}(?:\.\d+)?!/.test(pb) && url.length < 2000 ? { name: "Google Maps", url, here: true } : null;
  }
  const linkSite = (u) => { try { return new URL(u).origin; } catch (_) { return ""; } };
  // The one a section shows, or null when it shows one the studio named (this very link, or one with a name of its own) or none
  function toolPasted(b, tools) {
    const t = toolLink(b.url);
    return t && tools.some((x) => x.url === b.url || (b.name && b.name !== t.name && linkSite(x.url) === linkSite(b.url))) ? null : t;
  }
  function toolYes(t) {
    return "That’s your " + (t.name === "Google Maps" ? "Google map" : t.name + " link") + ". " + (t.here ? "It opens right on your page when a visitor presses the button." : "The button opens it on " + t.name + "’s own website. To show it on your page, paste the code " + t.name + " gives you instead.");
  }
  function toolNo(raw, tools, studio) {   // why what was pasted can't go here, and what to do about it
    const t = String(raw || "").trim(), at = pastedLink(t), u = webLink(at), host = u ? u.hostname.toLowerCase().replace(/^www\./, "") : "";
    const own = tools.find((x) => linkSite(x.url) === linkSite(at)), embed = "choose Share, then Embed a map, and paste the code here.";
    if (own) return own.name + " is already here to choose, below.";
    if (/^(?:[\w-]+\.)*google\.[a-z.]{2,6}$/.test(host) && /^\/maps\/embed/.test(u.pathname)) return "That map can’t go on a page. In Google Maps, find just your address, " + embed;
    if (/^(?:maps\.app\.goo\.gl|goo\.gl|g\.page|(?:maps\.)?google\.[a-z.]{2,6})$/.test(host)) return "That link opens Google Maps, but a page can’t show it. On a computer, find your address in Google Maps, " + embed;
    if (/(?:^|\.)calendly\.com$/.test(host)) return "That’s one of Calendly’s own pages. In Calendly, copy the link people book you with, and paste it here.";
    if (/^opentable\.com$/.test(host)) return "That’s OpenTable’s front page. Find your restaurant there, copy its link, and paste it here.";
    if (videoKey(at)) return "That’s a video. Add a Video section, and paste it there.";
    if (host) return "That’s from " + host + ". Only Calendly, OpenTable and Google Maps go here. " + (studio ? "Name any other tool for this site below." : "For any other tool, ask your studio.");
    return PASTED_CODE.test(t) ? NO_LINK_IN_CODE : "That isn’t a link. Paste your Calendly, OpenTable or Google Maps link, or the code they give you.";
  }
  window.ddsToolOptions = function (blk, idx, sub, ti) {   // ti: the section’s heading box, above them
    const tools = Array.isArray(S.settings && S.settings.outside_tools) ? S.settings.outside_tools : [];
    const commit = (over) => { const b = BLOCKS_WORK[idx] || {}; BLOCKS_WORK[idx] = wLook(idx, { type: "tool", title: ti.value.trim(), name: b.name || "", url: b.url || "", ...(b.intro ? { intro: b.intro } : {}), ...(b.button ? { button: b.button } : {}), ...(b.height ? { height: b.height } : {}), ...over }); };
    const said = () => toolPasted(BLOCKS_WORK[idx] || {}, tools), was = said();
    const link = stkField(sub, "Your Calendly, OpenTable or Google Maps link", stkInput(was ? was.url : "", 0, "Paste the link, or the code they give you")), says = saysUnder(link);
    link.readOnly = lockedForMe(blk);   // as the list under it: which tool shows is the studio's, in a section it locked
    let pick = null;
    if (tools.length) {
      pick = el("select", "f554-in"); stkField(sub, S.isStudio ? "Or a tool you named for this site" : "Or a tool your studio added", pick);
      const none = el("option", null, "Choose one"); none.value = ""; pick.appendChild(none);
      tools.forEach((t) => { const o = el("option", null, t.name); o.value = t.id; if (blk.url === t.url) o.selected = true; pick.appendChild(o); });
      pick.addEventListener("change", () => { const t = tools.find((x) => x.id === pick.value); commit(t ? { name: t.name, url: t.url } : { name: "", url: "" }); link.value = ""; says(""); words(null); });
    } else {
      sub.appendChild(el("div", "hint", S.isStudio ? "For any other tool, name it for this site below, then choose it here." : "For any other tool, ask your studio. Once they add it, you choose it here."));
    }
    if (blk.url && !was && !tools.some((t) => linkSite(t.url) === linkSite(blk.url))) sub.appendChild(el("div", "hint", "The studio no longer names " + (blk.name || "this tool") + " for this site, so this section doesn’t show. Choose another."));
    const intro = stkField(sub, "A short line (optional)", stkInput(blk.intro, 300, "Shows above the button"));
    intro.addEventListener("change", () => commit({ intro: intro.value.trim() || undefined }));
    const btn = stkField(sub, "Words on the button (optional)", stkInput(blk.button, 40));
    btn.addEventListener("change", () => commit({ button: btn.value.trim() || undefined }));
    capOn("tool", { intro, button: btn });
    // left empty, the heading and the button say what the page says: shown in the boxes in gray
    const words = (t) => { const w = t ? TOOL_WORDS[t.name] : null; ti.placeholder = w ? w[0] : "Section heading (optional)"; btn.placeholder = w ? w[1] : "“Open” and the tool’s name"; };
    words(was); says(was ? toolYes(was) : "");
    pasteWhole(link, (at) => (toolLink(at) || {}).url);
    link.addEventListener("change", () => {
      const v = link.value.trim(), t = toolLink(v);
      if (t) { if (link.value !== t.url) link.value = t.url; commit({ name: (tools.find((x) => x.url === t.url) || {}).name || "", url: t.url }); if (pick) pick.value = ""; words(said()); }   // the very link the studio named keeps the studio's name for it
      else if (!v && said()) { commit({ name: "", url: "" }); words(null); }
      says(t ? toolYes(t) : v ? toolNo(v, tools, S.isStudio) + ((BLOCKS_WORK[idx] || {}).url ? " Nothing was changed." : "") : "", !t && !!v, true);
    });
    pillRow(sub, "Height once open", [["Short", "s"], ["Medium", ""], ["Tall", "l"]], (o) => String((BLOCKS_WORK[idx] || {}).height || "") === o[1], (o) => { commit({ height: o[1] || undefined }); renderBlocksCard(); });
    sub.appendChild(el("div", "hint", "Visitors see a button first. Nothing from the tool loads until they press it, and your privacy page names it. In Preview, the button opens it in a new tab."));
    if (!S.isStudio) return;
    // the studio's list: name a tool for this site, or take one away
    const box = el("div", "tool-studio f554-box");
    box.appendChild(el("div", "ins-lbl", "Tools this site may show (only the studio sees this)"));
    const save = async (list) => { try { await settingsPut({ outside_tools: list }); toast("Saved. Each tool’s address joins this site’s safety rule when you publish."); scheduleChangesRefresh(); renderBlocksCard(); } catch (err) { toast(nice(err), true); } };
    tools.forEach((t) => {
      const row = el("div", "f554-row");
      row.appendChild(el("span", null, t.name + " · " + t.url.replace(/^https:\/\//, "").slice(0, 48)));
      const rm = el("button", "f554-btn", "Remove"); rm.type = "button"; rm.setAttribute("aria-label", "Remove " + t.name);
      rm.addEventListener("click", () => save(tools.filter((x) => x.id !== t.id)));
      row.appendChild(rm); box.appendChild(row);
    });
    if (tools.length < 6) {
      const nm = el("input"); nm.type = "text"; nm.maxLength = 40; nm.placeholder = "Its name, e.g. Resy"; nm.className = "f554-in"; nm.setAttribute("aria-label", "The tool’s name");
      const ad = el("input"); ad.type = "url"; ad.maxLength = 500; ad.placeholder = "The address its maker gives for showing it on a page (https://…)"; ad.className = "f554-in"; ad.setAttribute("aria-label", "The tool’s address");
      const add = el("button", "f554-btn", "Add this tool"); add.type = "button";
      add.addEventListener("click", () => {
        const name = nm.value.trim(), url = ad.value.trim();
        if (!name || !/^https:\/\/[^\s/]+\.[^\s]+/i.test(url)) { toast("Give the tool a name and its https:// address.", true); return; }
        save([...tools, { name, url }]);
      });
      box.append(nm, ad, add);
    }
    sub.appendChild(box);
  };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["tools"] = true;
