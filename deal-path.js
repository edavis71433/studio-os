// ── The deal stage bar: one copy (builder item 102) ────────────────────────────
// A deal's stages (New lead · Qualified · Proposal sent · Agreement out) and the "What
// to do now" note under them (sales item 124) show on a customer's record (crm.html) and
// in the Pipeline's deal drawer (pipeline.html). Each page kept its own copy of the
// markup, the rules for which step can be pressed, and the look, "kept in sync by hand".
// They live here now; each page still decides what the button beside the bar does
// (Move to …, Convert) and how a note is saved, because those differ.
//
//   ddsDealPath.steps({ stage, next, label, guideOpen })   → the four step buttons (HTML)
//   ddsDealPath.noteHtml({ stage, label, text, mine, editing, fact, buttons }) → the note (HTML)
//   ddsDealPath.wireNote({ stage, repaint, save })          → its Edit, Cancel, Save and keys
//   ddsDealPath.center(barElement)                          → on a phone, keeps the current step in view
//   ddsDealPath.journey({ next })                           → round ten: the client's whole path and ONE next step (HTML)
//   ddsDealPath.after({ next })                             → round ten: "What happens after" (HTML, '' when nothing follows)
//
// Only two steps can be pressed: the current one (shows or hides the note) and the ONE
// legal step back (next[stage] lists it). Everything else is out of the tab order.
(function () {
  'use strict';
  if (window.ddsDealPath) return;
  var STEPS = ['lead', 'qualified', 'proposal', 'contract'];

  var CSS = [
    '.pathcard{margin-top:var(--dds-s4,16px);background:var(--dds-card,#fff);border:1px solid var(--dds-line,#eee9e0);border-radius:var(--dds-r-lg,10px);padding:var(--dds-s3,12px) var(--dds-s4,16px)}',
    '.pathrow{display:flex;gap:var(--dds-s3,12px);align-items:center;flex-wrap:wrap}',
    '.path{display:flex;gap:6px;flex:1 1 520px;min-width:0}',
    // the bar is a row of top-ruled steps: green when done, the accent on the current one
    '.path .pstep,.path button.pstep{flex:1;min-width:0;border:none;border-top:5px solid #e1e1e8;border-radius:3px 3px 0 0;background:transparent;color:var(--dds-faint,#746b8a);font-family:inherit;font-size:12px;font-weight:500;padding:var(--dds-s2,8px) var(--dds-s1,4px) 0;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:default;line-height:1.3}',
    '.path .pstep.done,.path button.pstep.done{border-top-color:var(--dds-good,#33664b);color:var(--dds-soft,#6b6478)}',
    '.path .pstep .pck{font-weight:700}',
    '.path .pstep.current,.path button.pstep.current{border-top-color:var(--dds-p,#5b3fa0);color:var(--dds-p,#5b3fa0);font-weight:600;cursor:pointer}',
    '.path button.pstep.current:hover{color:var(--dds-p-deep,var(--dds-p,#5b3fa0))}',
    '.path button.pstep.canback{cursor:pointer}',
    '.path button.pstep.canback:hover{color:var(--dds-ink,#1b1525)}',
    '.path .pstep.lost-terminal,.path button.pstep.lost-terminal{border-top-color:var(--dds-warn,#775d31);color:var(--dds-warn,#775d31)}',
    // item 57: on a phone the strip scrolls sideways (the page opens it on the current stage)
    '@media (max-width:640px){.path{overflow-x:auto;-webkit-overflow-scrolling:touch;padding-bottom:2px}.path .pstep,.path button.pstep{flex:0 0 auto;min-width:96px}}',
    '.path-side{display:flex;align-items:center;gap:10px;flex:0 0 auto}',
    '.path-guide{margin-top:10px;font-size:13px;color:var(--dds-soft,#6b6478)}',
    '.path-guide b{color:var(--dds-ink,#1b1525);font-weight:600}',
    '.path-confirm{margin-top:10px;display:flex;gap:var(--dds-s2,8px);align-items:center;font-size:13.5px;flex-wrap:wrap}',
    '.terminal-chip{font-size:12px;font-weight:600;border-radius:999px;padding:var(--dds-s1,4px) 10px}',
    '.terminal-chip.won{background:var(--dds-good-soft,#e7f1ea);color:var(--dds-good,#33664b)}',
    '.terminal-chip.lost{background:var(--dds-warn-soft,#f3ead9);color:var(--dds-warn,#775d31)}',
    // sales item 124: what to do now, under the stage bar
    '.stage-note{display:flex;gap:18px;align-items:flex-start;margin-top:12px;padding:18px 22px 18px 24px;border-radius:16px;background:var(--dds-p-soft,#efeafa);border-left:5px solid var(--dds-p,#5b3fa0);box-shadow:0 6px 18px -6px rgba(27,21,37,.08)}',
    '.stage-note .sn-ic{flex:0 0 auto;width:44px;height:44px;border-radius:12px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,#7a5bd6,var(--dds-p,#5b3fa0))}',
    '.stage-note .sn-body{flex:1;min-width:0}',
    '.stage-note .sn-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
    ".stage-note h3{font-family:'Fraunces','Iowan Old Style',Georgia,serif;font-weight:600;font-size:19px;line-height:1.25;margin:0;color:var(--dds-ink,#1b1525)}",
    '.stage-note .sn-chip{font-size:12px;font-weight:600;color:var(--dds-p,#5b3fa0);background:var(--dds-card,#fff);border-radius:999px;padding:3px 10px}',
    '.stage-note .sn-fact{margin:10px 0 0;padding:9px 12px;border-radius:10px;background:var(--dds-good-soft,#e7f1ea);color:var(--dds-good,#33664b);font-size:14px}',
    '.stage-note .sn-fact b{font-weight:600}',
    '.stage-note .sn-steps{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}',
    '.stage-note .sn-steps li{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;line-height:1.45;color:var(--dds-ink,#1b1525)}',
    '.stage-note .sn-ck{flex:0 0 auto;margin-top:1px;color:var(--dds-p,#5b3fa0)}',
    '.stage-note .sn-foot{margin:10px 0 0;font-size:12.5px;color:var(--dds-faint,#746b8a)}',
    '.stage-note .sn-edit{flex:0 0 auto;font:inherit;font-size:13px;font-weight:600;border:1px solid var(--dds-line-strong,#d6d4e2);background:var(--dds-card,#fff);color:var(--dds-ink,#1b1525);border-radius:999px;padding:7px 14px;min-height:36px;cursor:pointer}',
    '.stage-note .sn-edit:hover{background:var(--dds-card,#fff);border-color:var(--dds-p,#5b3fa0)}',
    '.stage-note .sn-text{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:14.5px;line-height:1.6;padding:12px 14px;margin-top:10px;border:2px solid color-mix(in srgb,var(--dds-p,#5b3fa0) 45%,transparent);border-radius:10px;background:var(--dds-card,#fff);color:var(--dds-ink,#1b1525);resize:vertical}',
    '.stage-note .sn-text:focus{outline:2px solid var(--dds-p,#5b3fa0);outline-offset:1px}',
    '.stage-note .sn-help{font-size:12.5px;color:var(--dds-soft,#6b6478);margin:8px 0 0}',
    '.stage-note .sn-acts{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px}',
    '.stage-note .sn-reset{margin-left:auto;font:inherit;font-size:13px;font-weight:600;color:var(--dds-p,#5b3fa0);background:none;border:none;padding:6px 0;cursor:pointer}',
    '@media (max-width:640px){.stage-note{flex-wrap:wrap;gap:12px;padding:16px}.stage-note .sn-ic{width:36px;height:36px}.stage-note .sn-edit{width:100%;min-height:44px}.stage-note .sn-reset{margin-left:0}}',
    // sales item 178: Start a proposal, from one of the saved designs
    'dialog.pp-start{border:0;border-radius:20px;padding:0;margin:auto;width:min(760px,calc(100% - 32px));box-shadow:0 24px 64px rgba(23,21,34,.3);background:var(--dds-card,#fff);color:var(--dds-ink,#171522)}',
    'dialog.pp-start::backdrop{background:rgba(13,11,20,.5)}',
    '.pp-start-in{padding:24px}',
    '.pp-start h2{font-size:22px;margin:0 0 6px}',
    '.pp-designs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;border:0;padding:0;margin:16px 0}',
    '.pp-design{position:relative;display:flex;flex-direction:column;gap:6px;border:1.5px solid var(--dds-line,#e7e6ef);border-radius:16px;padding:10px;cursor:pointer;font-size:13.5px;color:var(--dds-soft,#55526a)}',
    '.pp-design b{font-size:15px;color:var(--dds-ink,#171522)}',
    '.pp-design:has(input:checked){border:2.5px solid var(--dds-p,#6d3fd4)}',
    '.pp-design:focus-within{outline:3px solid var(--dds-p,#6d3fd4);outline-offset:2px}',
    '.pp-design input{position:absolute;opacity:0;width:1px;height:1px}',
    '.pp-design-look{display:block;height:96px;border-radius:10px}',
    '.pp-look-photo{background:linear-gradient(180deg,#8a7a66,#2b2433)}',
    '.pp-look-colour{background:#22306B}',
    '.pp-look-letter{background:#f7f5f1;border:1px solid #e7e6ef}',
    '.pp-ai{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;margin-top:6px;min-height:44px;cursor:pointer}',
    '.pp-ai input{width:20px;height:20px;margin-top:2px;flex:none}',
    '.pp-ai:has(input:disabled){cursor:default;color:var(--dds-soft,#55526a)}',
    '.pp-ai-why{font-size:13px;margin:2px 0 0 30px}',
    // sales item 275: what the price starts from
    '.pp-from{border:0;padding:0;margin:4px 0 12px;display:grid;gap:6px}',
    '.pp-from legend{font-size:14px;font-weight:600;margin-bottom:6px;padding:0}',
    '.pp-from label{display:flex;gap:10px;align-items:center;min-height:44px;font-size:14.5px;cursor:pointer}',
    '.pp-from input{width:20px;height:20px;flex:none;margin:0}',
    '.pp-svcs{display:grid;gap:2px;margin:0 0 4px 30px;max-height:220px;overflow:auto}',
    '.pp-svcs[hidden]{display:none}',
    '.pp-svcs label{min-height:40px}',
    '.pp-svcs .pr{color:var(--dds-soft,#55526a);margin-left:auto;font-variant-numeric:tabular-nums}',
    '@media (max-width:640px){.pp-designs{grid-template-columns:minmax(0,1fr)}.pp-design-look{height:56px}}',
    // round ten: on a page that has no buttons of this kind (the client's page), the box brings its own
    '.pp-start.own .mut{color:var(--dds-soft,#55526a);font-size:13.5px;margin:0}',
    '.pp-start.own .row2{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.pp-start.own .btn{display:inline-flex;align-items:center;justify-content:center;font:inherit;font-size:14px;font-weight:600;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid var(--dds-p,#6d3fd4);background:var(--dds-p,#6d3fd4);color:var(--dds-on-p,#fff);cursor:pointer}',
    '.pp-start.own .btn.ghost{background:var(--dds-card,#fff);color:var(--dds-ink,#171522);border-color:var(--dds-line,#e7e6ef)}',
    '.pp-start.own .btn:disabled{opacity:.6;cursor:progress}',
    '.pp-start.own .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    // round ten (builder item 807, Figma 2:2 and 2:466): the whole path, Enquiry to Look after, and one next step
    '.jcard{margin-top:var(--dds-s4,16px);background:var(--dds-card,#fff);border:1px solid var(--dds-line,#e7e6ef);border-radius:20px;padding:24px 28px 28px}',
    '.jstep-of{display:none;margin:0 0 10px;font-size:14px;font-weight:600;color:var(--dds-p,#6d3fd4)}',
    '.jpath{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}',
    '.jpath .jp{min-width:0}',
    '.jpath .jp-bar{display:block;height:5px;border-radius:999px;background:var(--dds-line,#e7e6ef)}',
    '.jpath .jp-t{display:block;margin-top:8px;font-size:13.5px;line-height:1.3;color:var(--dds-faint,#69667d);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.jpath .jp.done .jp-bar{background:var(--dds-good,#11744a)}',
    '.jpath .jp.done .jp-t{color:var(--dds-good,#11744a);font-weight:500}',
    '.jpath .jp.current .jp-bar{background:var(--dds-p,#6d3fd4)}',
    '.jpath .jp.current .jp-t{color:var(--dds-p,#6d3fd4);font-weight:600}',
    '.jcard.closed .jpath .jp-bar{background:var(--dds-line,#e7e6ef)}',
    // sales item 401: a step behind them that never happened, in the same quiet grey as the ones to come: under its name, and on a phone (no names) one line below
    '.jpath .jp-no{display:block;margin-top:2px;font-size:12.5px;font-weight:400;white-space:normal}',
    '.jpath-no{display:none;margin:10px 0 0;font-size:13.5px;line-height:1.45;color:var(--dds-soft,#55526a)}',
    '.nx{display:flex;align-items:center;gap:24px;margin-top:22px;padding:24px 28px;border-radius:16px;background:var(--dds-p-soft,#f0ebfd)}',
    '.nx-words{flex:1;min-width:0}',
    '.nx-k{margin:0 0 4px;font-size:13.5px;font-weight:600;color:var(--dds-p,#6d3fd4)}',
    ".nx-t{margin:0;font-family:'Fraunces','Iowan Old Style',Georgia,serif;font-weight:600;font-size:26px;line-height:1.2;color:var(--dds-ink,#171522);overflow-wrap:anywhere}",
    '.nx-p{margin:6px 0 0;font-size:15px;line-height:1.5;color:var(--dds-soft,#55526a)}',
    '.nx-mine{margin:10px 0 0;font-size:13.5px;color:var(--dds-soft,#55526a)}',
    '.nx-mine b{color:var(--dds-ink,#171522);font-weight:600}',
    '.nx-go{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;font:inherit;font-size:16px;font-weight:600;border:0;border-radius:999px;padding:14px 26px;min-height:48px;cursor:pointer;background:var(--dds-p,#6d3fd4);color:var(--dds-on-p,#fff);text-decoration:none}',
    '.jcard.nopath{padding:0;border:0;background:none}',
    '.jcard.nopath .nx{margin-top:0}',
    '.nx-go:hover{filter:brightness(1.06)}',
    '.nx-go:focus-visible{outline:3px solid var(--dds-ink,#171522);outline-offset:3px}',
    '.nx-go[disabled]{opacity:.6;cursor:progress}',
    '.jrow{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--dds-s4,16px);margin-top:var(--dds-s4,16px)}',
    '.jafter{background:var(--dds-card,#fff);border:1px solid var(--dds-line,#e7e6ef);border-radius:20px;padding:20px 24px}',
    ".jafter h2{margin:0 0 10px;font-size:17px;font-weight:600;color:var(--dds-ink,#171522)}",
    '.jafter ul{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px}',
    '.jafter li{font-size:14.5px;line-height:1.5;color:var(--dds-soft,#55526a)}',
    '.jtips{background:var(--dds-card,#fff);border:1px solid var(--dds-line,#e7e6ef);border-radius:20px;padding:14px 20px}',
    '.jtips summary{cursor:pointer;font-size:14.5px;font-weight:600;color:var(--dds-ink,#171522);min-height:28px;line-height:28px}',
    '.jtips .stage-note.bare{display:block;margin-top:10px;padding:0;background:none;border-left:0;box-shadow:none}',
    '.jtips .sn-edit{margin-top:10px}',
    '@media (min-width:900px){.jrow.two{grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)}}',
    '@media (max-width:640px){.jcard{padding:18px 16px 18px;border-radius:16px}.jstep-of,.jpath-no{display:block}.jpath{gap:5px}.jpath .jp-t{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.nx{flex-direction:column;align-items:stretch;gap:16px;margin-top:16px;padding:20px}.nx-t{font-size:22px}.nx-go{width:100%}}',
  ].join('\n');

  var FLAG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/></svg>';
  var CK = '<svg class="sn-ck" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function css() {
    if (typeof document === 'undefined' || document.getElementById('dds-deal-path-css')) return;
    var st = document.createElement('style'); st.id = 'dds-deal-path-css'; st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  // The four step buttons for a deal at `stage` ('won' and 'lost' too: won shows every step
  // done, lost shows them as a closed road). next: the board's legal moves from each stage.
  function steps(o) {
    css();
    var stage = String(o.stage || ''), next = o.next || {}, label = o.label || function (s) { return s; };
    var terminal = stage === 'won' || stage === 'lost', cur = STEPS.indexOf(stage);
    return STEPS.map(function (s, i) {
      var done = stage === 'won' || (cur > -1 && i < cur);
      var current = s === stage;
      var canBack = !terminal && (next[stage] || []).indexOf(s) >= 0 && done;
      var cls = (done ? 'done' : current ? 'current' : (stage === 'lost' ? 'lost-terminal' : '')) + (canBack ? ' canback' : '');
      var state = done ? 'complete' : current ? 'current stage' : 'upcoming';
      var attrs = canBack ? '' : current ? ' aria-expanded="' + (o.guideOpen ? 'true' : 'false') + '"' : ' tabindex="-1" aria-disabled="true"';
      var hint = canBack ? '. Activate to move the deal back here.' : current ? '. Activate to show or hide the stage guidance.' : '';
      return '<button type="button" class="pstep ' + cls + '" data-pstep="' + s + '"' + attrs + ' aria-label="' + esc(label(s)) + ' — ' + state + hint + '">'
        + (done ? '<span class="pck" aria-hidden="true">✓ </span>' : '') + esc(label(s)) + '</button>';
    }).join('');
  }

  // The studio's note for the stage (a starter note until it writes one), with the one line
  // the deal itself knows above it. fact: {tip, action, html?}: html is the page's own action
  // (Pipeline's "Convert them ↓" link), already escaped. buttons: the page's classes for
  // {save, cancel}. Editing changes the note for every deal at that stage (data-needs="configure").
  function noteHtml(o) {
    css();
    var text = o.text || '', fact = o.fact || null, label = o.label || '', b = o.buttons || {};
    if (!text && !fact) return '';   // the deal's own fact shows even when the notes couldn't be read
    if (o.bare && !text) return '';
    var body = !text ? '' : o.editing
      ? '<label class="sr-only" for="snText">What to do now at ' + esc(label) + ', one step a line</label><textarea id="snText" class="sn-text" rows="' + Math.min(9, Math.max(3, text.split('\n').length + 1)) + '">' + esc(text) + '</textarea>'
        + '<p class="sn-help">One step a line, up to eight. Everyone on your team sees this on every deal at ' + esc(label) + '.</p>'
        + '<div class="sn-acts"><button type="button" class="' + esc(b.save || '') + '" id="snSave">Save for every deal</button><button type="button" class="' + esc(b.cancel || '') + '" id="snCancel">Cancel</button>'
        + (o.mine ? '<button type="button" class="sn-reset" id="snReset">Put back the starter note</button>' : '') + '</div>'
      : '<ul class="sn-steps">' + text.split('\n').map(function (l) { return '<li>' + CK + '<span>' + esc(l) + '</span></li>'; }).join('') + '</ul>'
        + '<p class="sn-foot">' + (o.mine ? 'Your studio’s note' : 'A starter note') + ' for every deal at ' + esc(label) + '.' + (o.bare ? '' : ' Tap ' + esc(label) + ' on the bar to hide it.') + '</p>';
    // round ten: the tips under a client's next step, folded (no flag, no heading of their own)
    if (o.bare) return '<div class="stage-note bare">' + body + (o.editing ? '' : '<button type="button" class="sn-edit" id="snEdit" data-needs="configure">Edit these tips</button>') + '</div>';
    return '<section class="stage-note" aria-labelledby="snHead"><span class="sn-ic">' + FLAG + '</span><div class="sn-body"><div class="sn-head"><h3 id="snHead">What to do now</h3><span class="sn-chip">' + esc(label) + '</span></div>'
      + (fact ? '<p class="sn-fact"><b>' + esc(fact.tip) + '</b> ' + (fact.html != null ? fact.html : esc(fact.action)) + '</p>' : '')
      + body + '</div>' + (o.editing || !text ? '' : '<button type="button" class="sn-edit" id="snEdit" data-needs="configure">Edit note</button>') + '</section>';
  }

  // Edit opens the note for typing, Cancel and Escape close it, Save (or ⌘/Ctrl+Enter) and
  // "Put back the starter note" hand the text to the page's save(stage, text, button).
  // setEditing(bool) is the page's own flag; repaint() draws the bar and the note again.
  function wireNote(o) {
    var $ = function (id) { return document.getElementById(id); };
    var ed = $('snEdit');
    if (ed) ed.onclick = function () { o.setEditing(true); o.repaint(); var t = $('snText'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } };
    var cancel = function () { o.setEditing(false); o.repaint(); var e = $('snEdit'); if (e) e.focus(); };
    var cn = $('snCancel'); if (cn) cn.onclick = cancel;
    var sv = $('snSave'); if (sv) sv.onclick = function () { o.save(o.stage, $('snText').value, sv); };
    var rs = $('snReset'); if (rs) rs.onclick = function () { o.save(o.stage, '', rs); };
    var tx = $('snText');
    if (tx) tx.onkeydown = function (e) { if (e.key === 'Escape') { e.preventDefault(); cancel(); } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (sv) sv.click(); } };
  }

  // On a phone the bar scrolls sideways and opens on the deal's own stage, in the middle where
  // it can. Sales item 308: the two pages scrolled once, as the bar was drawn, and the brand
  // font often lands a moment later. The labels change width and the scroll no longer fits:
  // on CI's Linux "✓ Proposal sent" grew 4 points and cut off the current stage at the edge.
  // So it stays on the current stage whenever the bar or a step changes size, from a late font
  // or a turned phone, until the person touches or scrolls the bar.
  function center(bar) {
    if (!bar || !bar.querySelector) return;
    var go = function () {
      var cur = bar.querySelector('.pstep.current');
      if (!cur || !bar.isConnected || bar.scrollWidth <= bar.clientWidth) return;
      var dx = cur.getBoundingClientRect().left - bar.getBoundingClientRect().left;
      bar.scrollLeft = Math.max(0, bar.scrollLeft + dx - (bar.clientWidth - cur.offsetWidth) / 2);
    };
    go();
    if (typeof ResizeObserver !== 'function') { if (document.fonts && document.fonts.ready) document.fonts.ready.then(go); return; }
    var watch = new ResizeObserver(function () { if (bar.isConnected) go(); else watch.disconnect(); });
    watch.observe(bar);
    for (var i = 0; i < bar.children.length; i++) watch.observe(bar.children[i]);
    var stop = function () { watch.disconnect(); };
    ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach(function (t) { bar.addEventListener(t, stop, { passive: true, once: true }); });
  }

  // ── Round ten (builder item 807): the client's whole path and their one next step ─────
  // `next` is the server's next_job (lib/next_step.ts, on the deal read and the customer read): one
  // rule, so the client's page, Pipeline's deal and Home never disagree. The path is a mirror of
  // lib/next_step.ts PATH and PATH_LABEL (tests/presence/next_step_807_test.mjs runs both).
  var PATH = ['enquiry', 'proposal', 'agreement', 'deposit', 'build', 'golive', 'lookafter'];
  var PATH_LABEL = { enquiry: 'Enquiry', proposal: 'Proposal', agreement: 'Agreement', deposit: 'Deposit', build: 'Build', golive: 'Go live', lookafter: 'Look after' };
  var KICKER = { todo: 'Next step', waiting: 'Waiting on them', done: 'All done for now', closed: 'Closed' };
  // o: { next, mine: { text, when } (the deal's own next step, typed by someone), id }
  function journey(o) {
    css();
    var n = (o && o.next) || null;
    if (!n || !n.step) return '';
    var closed = n.state === 'closed', done = Array.isArray(n.done) ? n.done : [], skipped = (!closed && n.skipped) || {};
    var at = PATH.indexOf(n.step);
    var whole = n.state === 'done' && done.length >= PATH.length;
    var items = PATH.map(function (p, i) {
      var isDone = !closed && (done.indexOf(p) >= 0 || whole);
      var isCur = !closed && !isDone && p === n.step;
      var state = isDone ? 'done' : isCur ? 'now' : !closed && i < at ? 'not used' : 'to come';   // sales item 379: a step behind them that never happened
      return '<li class="jp' + (isDone ? ' done' : isCur ? ' current' : '') + '"' + (isCur ? ' aria-current="step"' : '') + '><span class="jp-bar" aria-hidden="true"></span>'
        + '<span class="jp-t">' + (isDone ? '<span aria-hidden="true">✓ </span>' : '') + esc(PATH_LABEL[p]) + (skipped[p] ? '<span class="sr-only">: </span><span class="jp-no">' + esc(skipped[p]) + '</span>' : '<span class="sr-only">, ' + state + '</span>') + '</span></li>';
    }).join('');
    // the same words for a phone, the steps that went alike together: "Agreement and Deposit: not used."
    var alike = PATH.reduce(function (list, p) { var w = skipped[p], had = w && list.filter(function (x) { return x.w === w; })[0]; if (had) had.of.push(PATH_LABEL[p]); else if (w) list.push({ w: w, of: [PATH_LABEL[p]] }); return list; }, []);
    var not = alike.map(function (x) { var last = x.of.pop(); return (x.of.length ? x.of.join(', ') + ' and ' : '') + last + ': ' + x.w.charAt(0).toLowerCase() + x.w.slice(1) + '.'; }).join(' ');
    var of = closed ? 'Closed' : 'Step ' + (at + 1) + ' of ' + PATH.length + ': ' + PATH_LABEL[n.step];
    var b = n.button && n.button.label ? n.button : null;
    var mine = o && o.mine && o.mine.text ? '<p class="nx-mine" id="nxMine">You noted: <b>' + esc(o.mine.text) + '</b>' + (o.mine.when ? ' · ' + esc(o.mine.when) : '') + '</p>' : '';
    return '<section class="jcard' + (closed ? ' closed' : '') + (o && o.noPath ? ' nopath' : '') + '" id="' + esc((o && o.id) || 'jcard') + '" aria-labelledby="nxTitle" data-step="' + esc(n.step) + '" data-state="' + esc(n.state) + '">'
      // o.noPath: the Pipeline's deal has its own stage bar right above, so there the card stands alone
      + (o && o.noPath ? '' : '<p class="jstep-of" aria-hidden="true">' + esc(of) + '</p>'
      + '<ol class="jpath" aria-label="' + esc(closed ? 'Their path, closed' : 'Their path, ' + of) + '">' + items + '</ol>' + (not ? '<p class="jpath-no" aria-hidden="true">' + esc(not) + '</p>' : ''))
      + '<div class="nx nx-' + esc(n.state) + '"><div class="nx-words"><p class="nx-k">' + esc(KICKER[n.state] || 'Next step') + '</p><h2 class="nx-t" id="nxTitle">' + esc(n.title) + '</h2>'
      + (n.words ? '<p class="nx-p">' + esc(n.words) + '</p>' : '') + mine + '</div>'
      + (b ? '<button type="button" class="nx-go" id="nxGo" data-act="' + esc(b.act) + '"' + (b.id ? ' data-id="' + esc(b.id) + '"' : '') + '>' + esc(b.label) + '</button>' : '')
      + '</div></section>';
  }
  // What happens after, in order: what runs by itself once this job is done (Figma 2:2)
  function after(o) {
    css();
    var n = (o && o.next) || null;
    var list = n && Array.isArray(n.after) ? n.after.filter(Boolean) : [];
    if (!list.length) return '';
    return '<section class="jafter" aria-labelledby="jaTitle"><h2 id="jaTitle">What happens after</h2><ul>' + list.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></section>';
  }

  // ── Start a proposal (sales items 178, 275, 276, 334), one box for the Pipeline and the client's page ──
  // Round ten (builder item 807): moved here from pipeline.html so the client's page's "Write the proposal"
  // opens the very same box. o: { dealId, value (cents), services: [{ name, price_cents }],
  // request(method, path, body) → { ok, status, body }, toast(msg, bad), fallback() (the plain price list),
  // editorUrl(proposalId, ai) (the proposal editor's address), own (the box brings its own buttons' look) }.
  var PAGE_DESIGNS = [['photo', 'Photo cover', 'Their business in a big photo, editorial words, numbered sections.'], ['colour', 'Studio color', 'Your color across the top, big type, bold cards.'], ['letter', 'Simple letter', 'A short letter from you, then the price. Calm and quick.']];
  // sales item 378: an extra proposal (work is already agreed on the deal) starts at nothing: the deal's value counts that work.
  // The server decides the same for the page it makes (routes/proposal_pages.ts)
  function workAgreed(x) {
    return ((x && x.proposals) || []).some(function (p) { return p && p.status === 'accepted'; }) || ((x && x.contracts) || []).some(function (c) { return c && c.status === 'signed'; });
  }
  function startProposal(o) {
    css();
    o = o || {};
    var $ = function (id) { return document.getElementById(id); };
    var money = function (c) { return c ? (window.ddsMoney ? window.ddsMoney(c) : '$' + (c / 100).toLocaleString('en-US')) : ''; };
    var toast = function (m, bad) { try { if (o.toast) o.toast(m, bad); } catch (_) { /* a toast is never worth an error */ } };
    var dealId = o.dealId, fallback = o.fallback || function () {};
    var value = o.extra ? 0 : Math.max(0, Math.trunc(Number(o.value)) || 0);
    var svcs = (o.services || []).filter(function (s) { return s && String(s.name || '').trim(); });
    var fromHtml = '<fieldset class="pp-from"><legend>It starts with</legend><label><input type="radio" name="ppFrom" value="deal" checked><span>' + (value ? 'One package at the deal’s value, ' + esc(money(value)) : 'One package, priced on the page' + (o.extra ? '. The work they already agreed to isn’t in it.' : '')) + '</span></label>'
      + (svcs.length ? '<label><input type="radio" name="ppFrom" value="services"><span>Packages from your services</span></label><div class="pp-svcs" id="ppSvcs" role="group" aria-label="Services that become packages, up to four" hidden>' + svcs.map(function (s, i) { return '<label><input type="checkbox" name="ppSvc" value="' + i + '"><span>' + esc(s.name) + '</span><span class="pr">' + esc(money(s.price_cents) || '$0') + '</span></label>'; }).join('') + '</div>' : '') + '</fieldset>';
    var d = document.createElement('dialog'); d.className = 'pp-start' + (o.own ? ' own' : ''); d.setAttribute('aria-labelledby', 'ppStartT');
    d.innerHTML = '<form method="dialog" class="pp-start-in"><h2 id="ppStartT">Start a proposal</h2><p class="mut">Pick a design. You change the words, the prices and the design on the page afterwards.</p><fieldset class="pp-designs"><legend class="sr-only">Design</legend>'
      + PAGE_DESIGNS.map(function (x, i) { return '<label class="pp-design"><input type="radio" name="ppDesign" value="' + x[0] + '"' + (i === 0 ? ' checked' : '') + '><span class="pp-design-look pp-look-' + x[0] + '" aria-hidden="true"></span><b>' + esc(x[1]) + '</b><span>' + esc(x[2]) + '</span></label>'; }).join('')
      + '</fieldset>' + fromHtml + '<label class="pp-ai"><input type="checkbox" id="ppAi" disabled><span>Write the first draft of the words from their enquiry, your call notes and the packages on the page. About 1 cent. You read it before anything is sent.</span></label><p class="mut pp-ai-why" id="ppAiWhy" role="status">Checking AI help…</p>'
      + '<div class="row2" style="margin-top:14px"><button type="button" class="btn ghost" id="ppPlain">A plain price list instead</button><span style="flex:1"></span><button type="button" class="btn ghost" id="ppStartCancel">Cancel</button><button type="submit" class="btn" id="ppStartGo">Start</button></div></form>';
    var plain = false;   // the price list as before opens once the dialog is gone, so focus lands in it
    document.body.appendChild(d); d.addEventListener('close', function () { d.remove(); if (plain) fallback(); }); d.showModal();
    $('ppStartCancel').onclick = function () { d.close(); };
    $('ppPlain').onclick = function () { plain = true; d.close(); };   // the price list as before (the estimate editor's)
    // the services to tick show when that start is picked; four at most (a page holds four packages)
    d.querySelectorAll('input[name="ppFrom"]').forEach(function (r) { r.addEventListener('change', function () { var box = $('ppSvcs'); if (box) box.hidden = d.querySelector('input[name="ppFrom"]:checked').value !== 'services'; }); });
    d.addEventListener('change', function (e) { if (e.target && e.target.name === 'ppSvc') { var on = d.querySelectorAll('input[name="ppSvc"]:checked').length; d.querySelectorAll('input[name="ppSvc"]').forEach(function (x) { x.disabled = !x.checked && on >= 4; }); } });
    // sales item 276: ticked only while AI help is on; off, it says why and where to switch it on.
    // Sales item 334: the box is the person's own tick; this read never ticks it.
    Promise.resolve().then(function () { return o.request('GET', '/sales/goal-ai'); }).then(function (r) {
      if (!r || !r.ok) throw new Error('unread');
      var ai = $('ppAi'), why = $('ppAiWhy'); if (!ai || !why) return; var g = (r.body && r.body.data) || {};
      if (g.ai_on && g.ready !== false) { ai.disabled = false; why.hidden = true; why.textContent = ''; }
      else if (g.ai_on) why.textContent = 'AI help isn’t ready just now, so the words start empty.';
      else why.innerHTML = g.can_switch === false ? 'AI help is off, so the words start empty. The studio’s owner can switch it on.' : 'AI help is off, so the words start empty. <a href="/settings.html#goal" data-noscope>Switch it on in Settings</a>, under Goal and AI help.';
    }).catch(function () { var ai = $('ppAi'), why = $('ppAiWhy'); if (ai) ai.disabled = false; if (why) { why.hidden = true; why.textContent = ''; } });
    d.querySelector('form').onsubmit = function (e) {
      e.preventDefault(); var go = $('ppStartGo');
      var design = d.querySelector('input[name="ppDesign"]:checked').value, ai = $('ppAi').checked && !$('ppAi').disabled;
      var from = (d.querySelector('input[name="ppFrom"]:checked') || {}).value || 'deal';
      var picked = Array.prototype.map.call(d.querySelectorAll('input[name="ppSvc"]:checked'), function (x) { return svcs[+x.value] && svcs[+x.value].name; }).filter(Boolean);
      if (from === 'services' && !picked.length) { toast('Tick the services that become packages, or start with one package.', true); var f = d.querySelector('input[name="ppSvc"]'); if (f) f.focus(); return; }
      go.disabled = true;
      Promise.resolve().then(function () { return o.request('POST', '/sales/deals/' + dealId + '/proposals/page', from === 'services' ? { design: design, packages: picked } : { design: design, start: 'deal' }); }).then(function (r) {
        if (r && r.ok && r.body && r.body.data && r.body.data.id) { d.close(); location.assign(o.editorUrl(r.body.data.id, ai)); return; }
        go.disabled = false;
        if (r && r.body && r.body.error === 'needs_update') { toast('Proposal pages need a quick database update first, so this one opens the simple way.', true); plain = true; d.close(); return; }
        toast((r && r.body && r.body.message) || 'That didn’t go through. Try again.', true);
      }, function () { go.disabled = false; toast('That didn’t go through. Try again.', true); });
    };
    return d;
  }

  window.ddsDealPath = { STEPS: STEPS.slice(), steps: steps, noteHtml: noteHtml, wireNote: wireNote, center: center, css: css, PATH: PATH.slice(), PATH_LABEL: PATH_LABEL, journey: journey, after: after, startProposal: startProposal, workAgreed: workAgreed };
  // Sales item 398: an open invoice of the same kind is on the deal. Pipeline and the customer's record ask the same
  // thing: send that one again, put the new one in its place (the old one is voided with its link), or send another.
  //   ddsOpenInvoice(host, { res, body, cls, go, ids: [resend, another], resend(invoice), again(body) })
  // `res` is the server's 409. Every button goes quiet while one works; the page wakes them (or draws again) after.
  function openInvoiceAsk(host, o) {
    var r = o.res, save = o.body.send === false, kind = o.body.purpose === 'deposit' ? 'deposit request' : 'invoice', e = document.createElement('i');
    var esc = function (s) { e.textContent = String(s); return e.innerHTML; };
    var list = r.open_invoices && r.open_invoices.length ? r.open_invoices : [r.open_invoice || {}], want = Number(r.amount_cents) || o.body.amount_cents || 0;
    var btn = function (id, cls, words) { return '<button type="button" class="' + cls + '"' + id + '>' + esc(words) + '</button>'; };
    host.innerHTML = '<div class="' + (o.box || '') + '" role="alert"><p style="font-size:13.5px;margin:10px 0">' + esc(r.message || 'An open one is already on this deal.') + '</p><div style="display:flex;flex-wrap:wrap;gap:8px">' +
      list.map(function (v, i) {
        var sum = window.ddsMoney(v.amount_cents || 0);
        return btn(i ? ' data-oa-resend="' + i + '"' : ' id="' + o.ids[0] + '" data-oa-resend="0"', o.cls, (v.not_sent ? 'Send' : 'Resend') + ' the ' + sum + ' ' + kind) +
          // replacing voids: the same right as Void, never for a repeating invoice or a plan's part (the server refuses both),
          // and with several open the page doesn't lean toward one of them
          (save || v.can_replace === false ? '' : btn(' data-needs="delete" data-oa-replace="' + i + '"', list.length > 1 ? o.cls : o.go, v.name ? 'Replace ' + v.name : list.length > 1 ? 'Replace the ' + sum + ' one' : 'Replace it'));
      }).join('') + btn(' id="' + o.ids[1] + '"', o.cls, save ? 'Save another' : 'Send another' + (r.error === 'already_open' ? '' : want ? ' for ' + window.ddsMoney(want) : ' for the new amount')) + '</div></div>';
    var on = function (b, fn) { b.onclick = function () { host.querySelectorAll('button').forEach(function (x) { x.disabled = true; }); fn(); }; };
    host.querySelectorAll('[data-oa-resend]').forEach(function (b) { on(b, function () { o.resend(list[b.dataset.oaResend]); }); });
    // no number goes with the first press: the server says what will happen, with both numbers, and that is the yes
    host.querySelectorAll('[data-oa-replace]').forEach(function (b) { on(b, function () { o.again(Object.assign({}, o.body, { replace_id: list[b.dataset.oaReplace].id, newest_id: r.newest_id || undefined, expect_cents: undefined })); }); });
    // sales item 380: the same form again and the number shown, never that number as an amount
    on(document.getElementById(o.ids[1]), function () { o.again(Object.assign({}, o.body, want ? { expect_cents: want } : {}, { force: true, replace_id: undefined, newest_id: r.newest_id || undefined })); });
    document.getElementById(o.ids[0]).focus();
  }
  window.ddsOpenInvoice = openInvoiceAsk;
  window.ddsReplaceAsk = function (r) { return window.ddsConfirm({ title: 'Replace the open one?', text: r.message || '', yes: 'Replace it', no: 'Not now' }); };
  window.ddsReplacedSay = function (r) { return r && r.replaced && r.replaced.link_live ? 'The old one is voided, but its payment link may still work. Open it in Stripe and switch the link off there.' : ''; };
})();
