// ── "Social links" in Business details (builder item 1191) ──────────────────────────────────
// The footer's social links, the words for Google (sameAs) and the Follow button of "From our Instagram" read
// identity.social, and no page wrote it. One box for each network the server takes (lib/validate.ts). presence-core.js
// loads this file the first time Business details opens (socialCard), so that the script every visit waits for stays
// light. S, $, el, api, whisper, debounce and the rest are presence-core.js's; it hands out window.ddsSocial, which
// fills the boxes with what is saved.
(() => {
  // each network: its name, where "@name" goes ("": it has no such names), the hosts it lives on, and an example
  const NETS = {
    instagram: ["Instagram", "www.instagram.com/", /(^|\.)(instagram\.com|instagr\.am)$/, "instagram.com/yourname"],
    facebook: ["Facebook", "www.facebook.com/", /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch)$/, "facebook.com/yourpage"],
    linkedin: ["LinkedIn", "", /(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin.com/company/yourname"],
    x: ["X", "x.com/", /(^|\.)(x\.com|twitter\.com)$/, "x.com/yourname"],
    youtube: ["YouTube", "www.youtube.com/@", /(^|\.)(youtube\.com|youtu\.be)$/, "youtube.com/@yourname"],
    tiktok: ["TikTok", "www.tiktok.com/@", /(^|\.)tiktok\.com$/, "tiktok.com/@yourname"],
    yelp: ["Yelp", "", /(^|\.)(yelp\.[a-z.]{2,6}|yelp\.to)$/, "yelp.com/biz/yourname"],
    google_maps: ["Google Maps", "", /(^|\.)(google\.[a-z.]{2,6}|goo\.gl|g\.page|g\.co)$/, "Your place’s Share link"],
  };
  const KEY = "identity:social", KEYS = Object.keys(NETS), box = (k) => $("soc-" + k);
  const saved = () => { const s = S.identity && S.identity.social; return s && typeof s === "object" ? s : {}; };
  // what was typed, as the link it means: "@bella" and "instagram.com/bella" are links too
  const linkOf = (k, typed) => {
    const t = String(typed || "").trim();
    return NETS[k][1] && /^@[\w.-]{1,60}$/.test(t) ? "https://" + NETS[k][1] + t.slice(1) : fpGuess(t.replace(/^http:\/\//i, "https://").replace(/'/g, "%27"));   // Google Maps puts a shop's apostrophe in its links
  };
  const say = (k, words, bad) => {
    const n = $("err-soc-" + k), b = box(k);
    n.textContent = words; n.hidden = !words;
    if (bad) b.setAttribute("aria-invalid", "true"); else b.removeAttribute("aria-invalid");
  };
  // under a box: why it isn't an address yet, or that it goes somewhere its name doesn't say
  function check(k) {
    const [name, at, own] = NETS[k], link = linkOf(k, box(k).value);
    if (!link) { say(k, ""); return; }
    if (!fpHttps(link)) { say(k, at ? "Type your name on " + name + ", like @yourname, or the page’s whole address, like https://" + at + "yourname." : "Use the page’s whole address. It starts with https://.", true); return; }
    const host = new URL(link).hostname.toLowerCase();
    say(k, own.test(host) ? "" : "This goes to " + host.replace(/^www\./, "") + ", and your footer will call it " + name + ".");
  }
  // every link that can be saved: a box that isn't an address yet keeps what was saved for it
  const next = () => {
    const was = saved(), out = {};
    KEYS.forEach((k) => { const link = linkOf(k, box(k).value), v = link && !fpHttps(link) ? was[k] : link; if (v) out[k] = v; });
    return out;
  };
  const half = () => KEYS.some((k) => { const l = linkOf(k, box(k).value); return l && !fpHttps(l); });
  const both = (state) => { whisper("save-social", state); whisper("topWhisper", state); };
  let turn = Promise.resolve();   // one save at a time: each sends all of them
  // builder item 1171: what waits goes by the same names as every other box's (track, asSaved, fnFailed)
  const same = () => { const now = next(), was = saved(); return KEYS.every((k) => (now[k] || "") === (was[k] || "")); };
  const save = () => (turn = stepQueued(next, (as) => turn.then(async () => {
    if (asSaved(KEY, same())) { whisper("save-social", half() ? "unsaved" : ""); return; }
    const social = next();
    both("saving");
    try {
      await track(KEY, asStep(as(), () => api("PUT", "/identity", { social })));
      S.identity = { ...(S.identity || {}), social }; DRAWN = social;
      both("saved"); scheduleChangesRefresh();
      if (half()) whisper("save-social", "unsaved");
    } catch (err) {
      const no = err && err.status === 422 && err.body && Array.isArray(err.body.fields) ? err.body.fields : [];
      no.forEach((f) => { const k = String((f && f.field) || "").replace("social.", ""); if (NETS[k]) say(k, f.message, true); });
      both(no.length ? "notsent" : "failed"); toast(nice(err), true);
      if (!no.length) fnFailed(KEY, save, err);   // sent again by Try again, the connection coming back or the next save
      return false;
    }
  })));
  save.wid = "save-social"; save.same = same;
  // drawn again, a box keeps what was typed in it since, unless its own link was saved, undone or changed by somebody else meanwhile
  let DRAWN = {};
  window.ddsSocial = () => {
    const was = saved(), shut = !identityLoaded("social");
    $("socialHint").textContent = shut ? notLoadedWords() : S.settings && S.settings.footer_social === false
      ? "Your footer’s social links are switched off in Edit mode, so for now these only tell Google which pages are yours."
      : "Each one you fill in shows at the foot of every page, and tells Google that page is yours.";
    KEYS.forEach((k) => {
      const b = box(k); b.disabled = shut;
      if ((was[k] || "") === (DRAWN[k] || "") || (newer(KEY) && linkOf(k, b.value) !== (DRAWN[k] || ""))) return;   // …or typed in while the Undo was on its way
      b.value = was[k] || ""; check(k);
    });
    DRAWN = was;
  };
  KEYS.forEach((k) => {
    const row = el("div", "field"), lab = el("label", null, NETS[k][0]), b = el("input"), why = el("div", "field-err");
    b.id = lab.htmlFor = "soc-" + k; why.id = "err-soc-" + k; why.hidden = true;
    b.type = "text"; b.inputMode = "url"; b.maxLength = 500; b.autocomplete = "off"; b.placeholder = NETS[k][3]; b.setAttribute("aria-describedby", why.id);
    row.append(lab, b, why); $("socialRows").appendChild(row);
    b.addEventListener("input", () => { say(k, ""); whisper("save-social", "saving"); debounce(KEY, save, 800); });
    b.addEventListener("change", () => { const l = linkOf(k, b.value); if (fpHttps(l)) b.value = l; check(k); debounce(KEY, save, 0); });
  });
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["social"] = true;
