// ── Back in a screen laid over the page (builder item 920) ──
// Preview and the client portal's full-screen draft cover the page they were opened on. The browser's Back knew
// nothing of them: it did nothing, or left the workspace or the portal altogether. With this, each page such a screen
// shows is one step of the browser's history: Back turns to the page before it, Forward to the next, and Back from
// the first page closes the screen. Closed by its own button or by Escape, the screen takes its steps with it.
// Loaded by presence.html and client.html with ?v=920.
//   var steps = window.ddsSteps(show, close)
//     show(at)     Back or Forward came to the page `at`: draw it
//     close()      Back went past the first page: close the screen
//   steps.to(at)   the screen shows the page `at` now (the page it shows already is no new step)
//   steps.end()    the screen was closed
//   window.ddsSteps.after(fn)   for what writes the page's own address: runs fn now, or once a screen just closed has
//     taken its steps away, which the browser does a moment later
(function () {
  if (window.ddsSteps) return;
  var open = null, count = 0, leaving = 0, waiting = [];
  function after(fn) { if (leaving) waiting.push(fn); else fn(); }
  function landed() { clearTimeout(leaving); leaving = 0; waiting.splice(0).forEach(function (fn) { fn(); }); }
  // Down `n` steps, to the page underneath. popstate says when the browser is there; the timer is for one that never says.
  function under(n) { clearTimeout(leaving); leaving = setTimeout(landed, 1000); history.go(-n); }
  window.addEventListener('popstate', function (e) {
    var step = e.state && e.state.ddsStep, was = leaving ? null : open;   // on its way down, the browser answers under(), not a press
    if (was && step && step.id === was.id) { was.n = step.n; was.at = step.at; was.show(step.at); }
    else {
      if (was) { open = null; was.close(); }
      if (step) { under(step.n); return; }   // Forward, to a step of a screen that is closed: back past it
    }
    landed();
  });
  window.ddsSteps = function (show, close) {
    var me = open = { id: Date.now() + '-' + (++count), n: 0, at: null, show: show, close: close };
    return {
      to: function (at) {
        after(function () {
          if (open !== me || (me.n && me.at === at)) return;
          try { history.pushState({ ddsStep: { id: me.id, n: me.n + 1, at: at } }, ''); } catch (_) { return; }   // Safari allows so many in a while
          me.n += 1; me.at = at;
        });
      },
      end: function () { if (open !== me) return; open = null; if (me.n) under(me.n); }
    };
  };
  window.ddsSteps.after = after;
  // loaded again with a screen open: the screen is gone, so its steps go too
  var here = history.state && history.state.ddsStep;
  if (here) under(here.n);
})();
