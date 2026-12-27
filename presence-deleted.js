// ── Versions' list of deleted pages and posts (builder list items 154 and 921) ────────────────
// A part of its own: a first visit to the builder doesn't open Versions, so presence-core.js loads this the first time the
// tab is opened (loadHistory there) and reaches it only through window.ddsDeleted. It uses the core's functions, which are
// in by then, and of Edit mode's only the core's stand-ins (tests/presence/deleted_part_921_test.mjs holds both).
// Restoring a version or a checkpoint never brings a page back (the draft writer
// leaves pages alone), so every deleted page is kept 30 days on the server, exactly
// as it was. Put back adds that one page to the draft; nothing else changes, and the
// live site waits for a publish. Shown only when there is something to put back.
// A removed blog post waits the same 30 days, in the same list.
(function () {
let SEQ = 0;
async function show() {
  // its own box, just above "More tools", so it never touches the view's static markup
  let box = $("deletedPagesBox");
  if (!box) {
    const more = $("versionMore"); if (!more || !more.parentNode) return;
    box = document.createElement("div"); box.id = "deletedPagesBox";
    more.parentNode.insertBefore(box, more);
  }
  // each is read by itself, and one that couldn't be read says so: never "nothing was deleted". A plan or a role without it has none
  const seq = ++SEQ, read = (route) => api("GET", route).then((r) => (Array.isArray(r.data) ? r.data : []), (e) => (e && [402, 403, 404].includes(e.status) ? [] : null));
  const [pages, posts] = await Promise.all([read("/pages/deleted"), read("/posts/deleted")]);
  if (seq !== SEQ) return;   // a newer read is on its way
  const rows = [...(pages || []), ...(posts || []).map((p) => ({ ...p, post: true }))].sort((a, b) => Date.parse(b.deleted_at) - Date.parse(a.deleted_at));
  const missed = [pages ? "" : "pages", posts ? "" : "posts"].filter(Boolean).join(" and ");
  box.innerHTML = "";
  if (!rows.length && !missed) return;
  const card = el("div", "field"); card.style.margin = "18px 0";
  const some = (post) => rows.some((p) => !!p.post === post);
  card.appendChild(el("label", null, "Recently deleted" + (some(true) && some(false) ? " pages and posts" : some(true) ? " posts" : some(false) ? " pages" : "")));
  if (rows.length) card.appendChild(el("div", "hint", "Kept for 30 days. Putting one back brings it back as it was; nothing else changes, and your live site waits until you publish."));
  if (missed) card.appendChild(el("div", "hint", "Deleted " + missed + " couldn’t load just now. Open Versions again in a moment."));
  rows.forEach((p, i) => {
    const row = el("div"); row.dataset.gone = p.id; row.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-top:1px solid var(--line,#e5e5e5);padding:10px 0;margin-top:8px";
    const words = el("div"); words.style.cssText = "flex:1;min-width:0";
    words.appendChild(Object.assign(el("strong", null, p.title || p.slug), { style: "display:block;font-size:13.5px" }));
    const d = new Date(p.deleted_at);
    const left = p.days_left === 1 ? "1 day left" : (p.days_left || 0) + " days left";
    const what = p.post ? "blog post" : p.sections === 1 ? "1 section" : (p.sections || 0) + " sections";
    words.appendChild(Object.assign(el("span", null, "Deleted " + d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " · " + what + " · " + left + (p.on_live ? " · on your site until you publish" : "")), { style: "font-size:12px;color:var(--soft,#666)" }));
    row.appendChild(words);
    const back = el("button", null, "Put back"); back.type = "button";
    back.setAttribute("aria-label", "Put back the " + (p.post ? "post " : "page ") + (p.title || p.slug));
    back.style.cssText = "font:inherit;font-size:12px;padding:6px 14px;border-radius:999px;border:1px solid var(--line,#ddd);background:transparent;cursor:pointer;min-height:36px";
    const next = async () => { await refreshAll(); await show(); rowFocus("gone", rows.slice(i + 1).map((x) => x.id)); };   // the keyboard goes on to the one after it
    back.addEventListener("click", async () => {
      if (back.disabled) return;
      back.disabled = true; back.textContent = "Putting back…";
      try {
        // Item 197 (review finding 40): it ran beside the editor's saves, so it could cross one still
        // waiting. It goes after them now, in the same line, and says when the menu doesn't show it.
        if (!(await dcSavePendingEdits())) { back.disabled = false; back.textContent = "Put back"; return; }
        if (p.post) {
          toast(postBackSays((await api("POST", `/posts/${p.id}/restore`, {})).data || p));
          DC_UNDO = DC_UNDO.filter((r) => !(r.kind === "remove" && r.col === "posts" && r.id === p.id)); updateUndoButtons();   // it's back: Undo has nothing left to do for it
          await next(); return;
        }
        const r = (await settingsTurn(() => api("POST", `/pages/deleted/${p.id}/restore`, {}))).data || {};
        const href = "/" + (r.slug || p.slug) + "/", nav = (S.settings && S.settings.nav) || [];
        const listed = !pgHasCustomNav() || nav.some((it) => it && (it.href === href || (it.children || []).some((k) => k && k.href === href)));
        toast("“" + (r.title || p.title) + "” is back in your pages" + (r.moved ? " as /" + r.slug + "/" : "") + (listed ? "" : ". It isn’t in your menu yet: add it from Pages."));
        await next();
      } catch (err) { toast(nice(err), true); back.disabled = false; back.textContent = "Put back"; rowFocus("gone", [p.id]); }
    });
    row.appendChild(back);
    card.appendChild(row);
  });
  box.appendChild(card);
}
window.ddsDeleted = { show };
})();

// this part is in (presence-core.js, ddsPart)
(window.__ddsParts || (window.__ddsParts = {}))["deleted"] = true;
