// ── A big photo made smaller on the person's own device (builder items 317, 480, 1404, 1398) ─────
// A phone photo is often 12 MB and 4,000 px across; a website never shows more than about 2,400 px. The editor has
// redrawn a photo past that, or past 3 MB, since item 317, while Files and the content form refused the same photo as
// too big. This is the editor's own step in a file of its own, loaded where a photo needs it. The server never does
// this: one big photo would take all the memory it has.
(function () {
  "use strict";
  const MAX_PX = 2400, SHRINK_FROM = 3 * 1024 * 1024, MAX_BYTES = 10 * 1024 * 1024;
  const KINDS = /^image\/(jpeg|png|webp)$/, HEIC = /^image\/hei[cf](-sequence)?$/i;
  // an iPhone's own kind. A Mac may give no kind at all for a .heic file, so its name decides then
  const isHeic = (f) => HEIC.test(f.type || "") || (!f.type && /\.hei[cf]$/i.test(f.name || ""));
  const blobOf = (c, mime) => new Promise((res) => c.toBlob(res, mime, 0.86));
  // does any part of the picture let the page show through? Read in strips, so a big one doesn't take the phone's memory
  function seeThrough(c) {
    const g = c.getContext("2d");
    for (let y = 0; y < c.height; y += 128) {
      const d = g.getImageData(0, y, c.width, Math.min(128, c.height - y)).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
    }
    return false;
  }
  // The photo as it should go up: { blob, mime, width, height, shrunk, converted, flat }. Null: this browser can't open
  // it, and it can't go as it is (an iPhone's HEIC). opts.jpeg: redraw it as a JPEG whatever its size.
  // Item 1398: a JPEG has no see-through, and the clear parts of a logo came out black. A see-through WebP becomes a
  // PNG, and what must be a JPEG has white painted under it; `flat` says a picture lost its clear parts that way.
  async function shrink(file, opts) {
    const must = !!(opts && opts.jpeg);
    const asIs = { blob: file, mime: file.type, width: undefined, height: undefined, shrunk: false };
    let src = null, url = "";
    try { if (window.createImageBitmap) src = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (_) { src = null; }
    if (!src) src = await new Promise((res) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null); url = URL.createObjectURL(file); img.src = url; });
    try {
      if (!src) return must ? null : asIs;
      const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight, big = Math.max(w, h);
      if (!big) return must ? null : asIs;
      if (!must && big <= MAX_PX && file.size <= SHRINK_FROM) return { ...asIs, width: w, height: h };
      const k = Math.min(1, MAX_PX / big), nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
      const c = document.createElement("canvas"); c.width = nw; c.height = nh;
      const g = c.getContext("2d"); g.drawImage(src, 0, 0, nw, nh);
      const clear = file.type !== "image/jpeg" && seeThrough(c), png = !must && (file.type === "image/png" || clear);
      let mime = png ? "image/png" : "image/jpeg", blob = null, flat = false;
      if (png) { blob = await blobOf(c, mime); if (blob && blob.size > MAX_BYTES) blob = null; }
      if (!blob) {
        mime = "image/jpeg"; flat = clear;
        if (clear) { g.globalCompositeOperation = "destination-over"; g.fillStyle = "#fff"; g.fillRect(0, 0, nw, nh); }
        blob = await blobOf(c, mime);
      }
      if (!blob) return must ? null : { ...asIs, width: w, height: h };
      return { blob, mime, width: nw, height: nh, shrunk: nw < w, converted: must, flat };
    } catch (_) { return must ? null : asIs; }
    finally { if (url) URL.revokeObjectURL(url); if (src && typeof src.close === "function") src.close(); }
  }
  // For a page that sends photos as they are up to a limit: { file, made } to send, or { say } when it can't go.
  async function ready(file, limit) {
    const heic = isHeic(file);
    if (!heic && !(KINDS.test(file.type) && file.size > limit)) return { file, made: "" };
    const out = await shrink(file, heic ? { jpeg: true } : null);
    if (!out) return { say: `“${file.name}” is an iPhone photo this browser can’t open. Add it from your iPhone, or save it as a JPEG first.` };
    if (out.blob.size > limit) return { say: `“${file.name}” is too big, and this browser couldn’t make it smaller. Open it, take a screenshot, and add that.` };
    const name = String(file.name || "photo").replace(/\.[a-z0-9]+$/i, "") + (out.mime === "image/png" ? ".png" : ".jpg");
    return { file: new File([out.blob], name, { type: out.mime }), made: heic ? "jpeg" : "smaller", flat: !!out.flat };
  }
  window.ddsPhoto = { shrink, ready };
})();
