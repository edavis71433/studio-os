// ── The website editor's sheet for a Coming soon page (builder list item 158) ──
// Out of presence-core.js with builder item 1171: it is for a site that was never published, and opened once or twice. The core loads
// it as the sheet opens, and reaches it only through window.ddsComingSoon. Its styles are in presence.css.
(function () {
  // Builder list item 158: a Coming soon page, before the first publish. The sheet holds one line,
  // the phone and email from Business details (each with its switch) and an optional list box;
  // Put it up puts the page at the site's address (the draft is untouched), and the first
  // publish replaces it. While it's up, the same sheet changes it.
  async function open() {
    if (document.querySelector("dialog.cs-sheet")) return;
    let cur = null;
    try { cur = (await api("GET", "/site/coming-soon")).data || null; } catch (err) { toast(nice(err), true); return; }
    const cs = (cur && cur.coming_soon) || {}, contact = (cur && cur.contact) || {}, up = !!cs.up_at;
    const back = document.activeElement;
    const dlg = el("dialog", "op-sheet cs-sheet"); dlg.setAttribute("aria-labelledby", "csTitle");
    const form = el("form"); form.noValidate = true;
    const h = el("h2", null, "A Coming soon page"); h.id = "csTitle";
    const head = el("div", "op-head"), hx = el("div"); hx.append(h, el("p", null, "Visitors to your address see this until you publish your site.")); head.appendChild(hx);
    const lab = el("label", "cs-lbl", "One line"); lab.htmlFor = "csLine";
    const line = el("input", "cs-in"); line.id = "csLine"; line.type = "text"; line.maxLength = 140; line.value = cs.line || ""; line.placeholder = "Opening December 1 on Main Street.";
    const err = el("p", "op-err cs-err"); err.id = "csLineErr"; err.hidden = true; line.setAttribute("aria-describedby", err.id);
    form.append(head, lab, line, err);
    const sw = (id, label, sub, on, off) => {
      const row = el("label", "cs-row"); row.htmlFor = id;
      const t = el("span", "cs-row-t"); t.append(el("b", null, label), el("span", null, sub));
      const box = el("input", "cs-sw"); box.type = "checkbox"; box.id = id; box.setAttribute("role", "switch"); box.checked = !!on && !off; box.disabled = !!off;
      row.append(t, box); form.appendChild(row); return box;
    };
    const ph = sw("csPhone", "Show the phone number", contact.phone ? `${contact.phone}, from Business details` : "Add a phone number in Business details first", cs.phone !== false, !contact.phone);
    const em = sw("csEmail", "Show the email address", contact.email || "Add an email address in Business details first", cs.email !== false, !contact.email);
    const li = sw("csList", "Let people join your list", "They hear first when you open", cs.list === true, false);
    form.appendChild(el("p", "op-note", "Search engines are told it’s temporary, so they don’t list it. Your real site replaces it the moment you publish; nothing in your draft changes."));
    const acts = el("div", "op-acts");
    const go = el("button", "op-done", up ? "Save the page" : "Put it up"); go.type = "submit"; go.dataset.needs = "configure";
    const cancel = el("button", "op-copy", "Cancel"); cancel.type = "button";
    acts.append(go, cancel); form.appendChild(acts);
    dlg.appendChild(form); document.body.appendChild(dlg);
    let shut = false;
    const close = () => { if (shut) return; shut = true; try { dlg.close(); } catch (_) {} dlg.remove(); if (back && back.isConnected) { try { back.focus({ preventScroll: true }); } catch (_) {} } };
    cancel.addEventListener("click", close);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!line.value.trim()) { err.textContent = "Write one line first, like when you open."; err.hidden = false; line.setAttribute("aria-invalid", "true"); line.focus(); return; }
      err.hidden = true; line.removeAttribute("aria-invalid");
      go.disabled = true; go.textContent = up ? "Saving…" : "Putting it up…";
      try {
        const r = await api("POST", "/site/coming-soon", { line: line.value.trim(), phone: ph.checked, email: em.checked, list: li.checked });
        toast((r.data && r.data.message) || "Your Coming soon page is up.");
        close(); refreshSiteStatus(true);
      } catch (e2) { toast(nice(e2), true); go.disabled = false; go.textContent = up ? "Save the page" : "Put it up"; }
    });
    dlg.showModal(); line.focus();
  }
  window.ddsComingSoon = { open };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["soon"] = true;
