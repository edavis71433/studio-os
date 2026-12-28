// ── The website editor's search setup sheet: three questions, and the search result they become ──
// Out of presence-core.js with builder item 1171: few visits open it. The core loads it as the sheet opens, and reaches it only
// through window.ddsSearchSetup. The sheet itself is in presence.html; the page's own search preview, and its counters, stay in the core.
(function () {
  // "Burbank, Glendale; Pasadena" → ["Burbank", "Glendale", "Pasadena"] (deduped, case-insensitive)
  function seoSplit(s) {
    return String(s || "").split(/[,;\n]+/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)
      .filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  }
  // The three questions → a headline, a description and a "where you work" line.
  // Headline shapes, longest first; the first that fits Google's 60 wins:
  //   "Name — word in Place" · "Name — word" · "Name — Place" · "Name"
  // Description: "Name: word, word and word in Place and Place." + the tagline when
  // there is one, + a plain closing line only when it would otherwise read short.
  function seoSuggest(a) {
    const name = String((a && a.name) || "").replace(/\s+/g, " ").trim();
    const places = seoSplit(a && a.places).slice(0, 3);
    const words = seoSplit(a && a.words).slice(0, 3);
    const tagline = String((a && a.tagline) || "").replace(/\s+/g, " ").trim();
    const w1 = words[0] || "", p1 = places[0] || "";
    const shapes = [];
    if (name && w1 && p1) shapes.push(name + " — " + w1 + " in " + p1);
    if (name && w1) shapes.push(name + " — " + w1);
    if (name && p1) shapes.push(name + " — " + p1);
    if (name) shapes.push(name);
    const title = shapes.find((t) => t.length <= SEO_TITLE_MAX) || seoCut(name, SEO_TITLE_MAX);
    let description = "";
    if (name && words.length && places.length) description = name + ": " + seoList(words) + " in " + seoList(places) + ".";
    else if (name && words.length) description = name + ": " + seoList(words) + ".";
    else if (name && places.length) description = name + " serves " + seoList(places) + ".";
    else if (name) description = name + ".";
    if (description && tagline) description += " " + tagline.replace(/[.!?]*$/, ".");
    if (description && description.length < SEO_DESC_MIN) description += " Get in touch to find out more.";
    if (description.length > SEO_DESC_MAX) description = seoCut(description, SEO_DESC_MAX);
    const service_area = places.length ? "Serving " + seoList(places) : "";
    return { title, description, service_area, places, words };
  }
  function answers() {
    const val = (id) => { const n = $(id); return n ? n.value : ""; };
    return { name: val("sw-name"), places: val("sw-places"), words: val("sw-words"), tagline: val("f-tagline") };
  }
  function open() {
    const p = $("seoSetup"); if (!p) return;
    const i = S.identity || {}, loc = S.location || {};
    const val = (id) => { const n = $(id); return n ? String(n.value || "").trim() : ""; };
    $("sw-name").value = val("f-business_name") || i.business_name || "";
    const area = val("f-service_area").replace(/^serving\s+/i, "").replace(/\s+and\s+/gi, ", ");
    $("sw-places").value = area || loc.city || "";
    $("sw-words").value = ((SV && SV.phrases && SV.phrases.list) || []).map((x) => x.phrase).join(", ");   // item 160: the phrases kept
    const own = !!(val("f-seo_title") || val("f-seo_description"));
    $("swReplaceWrap").hidden = !own; $("swReplace").checked = false;
    p.hidden = false; paint();
    $("sw-name").focus();
  }
  // Builder item 1171: closed, its answers are let go of. The server may have those of a save that got no answer (WAS: the
  // fields as they were before it), so then they go back
  let WAS = null;
  function close() { const p = $("seoSetup"); if (p) p.hidden = true; const b = $("btnSeoSetup"); if (b) b.focus(); saveLanded("search-setup"); if (WAS) putBack(); }
  async function putBack() {
    UNDO_QUIET++; const put = api("PUT", "/identity", WAS); UNDO_QUIET--; whisper("topWhisper", "saving");
    try { await put; WAS = null; whisper("topWhisper", "saved"); } catch (err) { saveWaits("search-setup", putBack); whisper("topWhisper", "failed"); }
  }
  let SRP = null;
  // What Save will write, shown as the search result it becomes.
  function paint() {
    if (!$("swOut")) return;
    if (!SRP) SRP = { fav: $("swFav"), name: $("swName"), url: $("swUrl"), title: $("swTitle"), desc: $("swDesc") };
    const s = seoSuggest(answers());
    const val = (id) => { const n = $(id); return n ? String(n.value || "").trim() : ""; };
    const replace = $("swReplace").checked;
    const title = (val("f-seo_title") && !replace) ? val("f-seo_title") : s.title;
    const description = (val("f-seo_description") && !replace) ? val("f-seo_description") : s.description;
    srpFill(SRP, { name: val("sw-name") || s.title, host: srpHost(), hostMuted: !srpHostKnown(), title, description });
    const area = val("f-service_area");
    $("swArea").textContent = area ? "Where you work stays “" + area + "”." : s.service_area ? "Where you work becomes “" + s.service_area + "”." : "Add a place and your “Where you work” line is written too.";
  }
  async function save() {
    const btn = $("swSave"); const a = answers(); const s = seoSuggest(a);
    const name = String(a.name || "").replace(/\s+/g, " ").trim();
    if (!name) { toast("Give your business a name first.", true); $("sw-name").focus(); return "wait"; }
    const val = (id) => { const n = $(id); return n ? String(n.value || "").trim() : ""; };
    const replace = $("swReplace").checked;
    const i = S.identity || {};
    let body = { ...WAS };
    if (name !== String(i.business_name || "")) body.business_name = name;
    if ((replace || !val("f-seo_title")) && s.title) body.seo_title = s.title;
    if ((replace || !val("f-seo_description")) && s.description) body.seo_description = s.description;
    if (s.service_area && !val("f-service_area")) body.service_area = s.service_area;
    // item 160: the words are kept as what people type to find you, up to three
    const had = ((SV && SV.phrases && SV.phrases.list) || []).map((x) => x.phrase);
    const words = String(a.words || "").split(",").map((x) => x.replace(/\s+/g, " ").trim().toLowerCase()).filter(Boolean).filter((x, n, all) => all.indexOf(x) === n).slice(0, 3);
    const phrases = words.length && words.join("|") !== had.join("|") ? words : null;
    if (!Object.keys(body).length && !phrases) { toast("Nothing to change — your search setup already says this."); close(); return; }
    btn.disabled = true; btn.textContent = "Saving…"; whisper("save-identity", "saving"); whisper("topWhisper", "saving");
    try {
      const r = Object.keys(body).length ? await api("PUT", "/identity", body) : null;
      const saved = (r && r.data && typeof r.data.business_name === "string") ? r.data : {};
      S.identity = { ...i, ...body, ...saved };
      const ids = { business_name: "f-business_name", seo_title: "f-seo_title", seo_description: "f-seo_description", service_area: "f-service_area" };
      Object.keys(body).forEach((k) => { const n = $(ids[k]); if (n) n.value = S.identity[k] || body[k]; });
      if (body.business_name && $("siteTitle")) $("siteTitle").textContent = S.identity.business_name;
      body = {}; WAS = null;   // those are in; the words people type go after them
      if (phrases) svPhrasesTake((await api("PUT", "/visibility/phrases", { phrases })).data);
      saveLanded("search-setup"); whisper("save-identity", "saved"); whisper("topWhisper", "saved");
      toast("Saved — publish to apply"); scheduleChangesRefresh();
      close(); renderSearchPreview();
    } catch (err) {
      whisper("save-identity", ""); whisper("topWhisper", "failed"); toast(nice(err), true);
      // builder item 442: the sheet stays open with its answers; Try again saves them while it is
      if (unsure(err) && Object.keys(body).length) WAS = { ...Object.fromEntries(Object.keys(body).map((k) => [k, i[k] || ""])), ...WAS };
      saveWaits("search-setup", save);
    }
    btn.disabled = false; btn.textContent = "Save";
  }
  ["sw-name", "sw-places", "sw-words"].forEach((id) => $(id).addEventListener("input", paint));
  $("swReplace").addEventListener("change", paint);
  $("swSave").addEventListener("click", save);
  $("swCancel").addEventListener("click", close);
  window.ddsSearchSetup = { open, paint };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["setup"] = true;
