/* The pictures of a site's older photos (builder item 679).
 *
 * GET /media?thumbs=first lists every photo of a site, with a picture for each one at work on the site
 * and for the newest sixty. An older one says `thumb_later`. Its picture is asked for here when its tile
 * is seen, together with its neighbours', sixty at most to one ask, and put in the tile. The pictures
 * this page already has are kept when the list is read again.
 *
 * presence-core.js loads this with the first such photo, so a site with fewer never does. Bump the ?v=
 * there whenever this file changes: browsers keep a .js file for a day. */
window.DDSLaterPhotos = (function () {
  "use strict";
  var AT_ONCE = 60, LIVES = 50 * 60000;   // a picture's address is good for an hour
  var known = new Map(), tiles = [], eye = null, api = null;

  // its picture, when this page has one already
  function have(m) {
    var k = known.get(m.id);
    if (!m.thumb && k && Date.now() - k.at < LIVES) { m.thumb = k.url; delete m.thumb_later; }
    return !!m.thumb;
  }
  function put(box, m) {
    var img = document.createElement("img"); img.alt = m.alt_text || ""; img.loading = "lazy"; img.src = m.thumb;
    box.insertBefore(img, box.firstChild);
  }
  // One that doesn't come leaves its tile with its words, and is asked for again when it is next drawn.
  function ask(some) {
    for (var i = 0; i < some.length; i += AT_ONCE) askPart(some.slice(i, i + AT_ONCE));
  }
  function askPart(part) {
    api("GET", "/media?thumbs=" + part.map(function (t) { return t.m.id; }).join(",")).then(function (r) {
      var by = (r && r.data) || {};
      part.forEach(function (t) {
        if (by[t.m.id]) known.set(t.m.id, { url: by[t.m.id], at: Date.now() });
        if (have(t.m) && t.box) put(t.box, t.m);
      });
    }).catch(function () {});
  }
  function seen(entries) {
    tiles = tiles.filter(function (t) { if (t.box.isConnected) return true; eye.unobserve(t.box); return false; });
    entries.forEach(function (e) {
      var at = e.isIntersecting ? tiles.findIndex(function (t) { return t.box === e.target; }) : -1;
      if (at < 0) return;   // not in view, or asked for with a neighbour
      var some = tiles.splice(Math.max(0, at - AT_ONCE / 2), AT_ONCE);
      some.forEach(function (t) { eye.unobserve(t.box); });
      ask(some);
    });
  }

  return {
    // one photo's tile, just drawn
    tile: function (box, m, call) {
      api = call;
      if (have(m)) return put(box, m);
      eye = eye || new IntersectionObserver(seen, { rootMargin: "200px" });
      tiles.push({ box: box, m: m }); eye.observe(box);
    },
    // a list just read: the pictures already here, and those of any photo named in what the page shows (a post's words, an author)
    list: function (all, shown, call) {
      api = call;
      var ids = new Set((JSON.stringify(shown) || "").toLowerCase().match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) || []);
      ask(all.filter(function (m) { return m.thumb_later && !have(m) && ids.has(String(m.id).toLowerCase()); }).map(function (m) { return { m: m }; }));
    },
  };
})();
