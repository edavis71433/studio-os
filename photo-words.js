/* ── Builder item 776: descriptions for the photos on a site, drafted from the pictures ──
   One screen over the page that opens it (Files, and the editor's Search tab). It lists the photos
   whose description is missing, a file's name, a placeholder or a stock photographer's caption.
   "Write descriptions" has the AI draft one for each; a person checks, changes or skips each one;
   one Save keeps them. Nothing is saved without that press, and words a person wrote are written
   over only when they ask for that one photo again.

     ddsPhotoWords.open({ send, scope, button, onSaved })
       send(method, path, body)   resolves to { ok, status, body }; left out, ddsApi with `scope`
       button      where the focus goes back to: an element, or a function that finds it
       onSaved(n, posts)  after each Save that kept something, so the page can read its photos again; `posts`
                          is the new text of each blog post that changed with them: [{ id, body_md }]. Once more,
                          with 0, when it closes on a Save nobody answered: that may have kept something

   GET /assets/words, POST /assets/words and POST /media/words (routes/photo_words.ts). Loaded on the
   first press; _headers has browsers ask for a new copy each time, so it takes no ?v=. */
(function () {
  'use strict';
  if (window.ddsPhotoWords) return;

  var OPEN = false;    // one screen at a time
  var READS_WELL = 125, MOST = 500;   // lib/photo_words.ts PHOTO_WORDS_MAX; as long as Files' own details allow
  var CHECK = 'Drafted by AI. Check it against the photo.';
  var KEEPS = ['guess', 'stock', 'place'];   // words that may be right as they are

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function button(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function clean(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
  function count(n, one, more) { return n === 1 ? one : more.replace('{n}', String(n)); }
  // a press on a button that is resting does nothing, and the focus stays on it (a disabled one drops it)
  function rest(b, on) { if (on) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
  function resting(b) { return b.getAttribute('aria-disabled') === 'true'; }

  function css() {
    if (document.getElementById('dds-phw-css')) return;
    var st = el('style'); st.id = 'dds-phw-css';
    st.textContent =
      'dialog.phw{margin:auto;border:0;padding:0;width:min(860px,calc(100% - 32px));max-width:none;height:auto;max-height:calc(100% - 48px);border-radius:var(--dds-r-xl);background:var(--dds-card);color:var(--dds-ink);font-family:var(--dds-sans);font-size:14px;line-height:1.5;box-shadow:var(--dds-shadow-pop);overflow:hidden}' +
      'dialog.phw[open]{display:flex;flex-direction:column}dialog.phw::backdrop{background:rgba(23,21,34,.45)}' +
      '.phw *{box-sizing:border-box}.phw p,.phw ul,.phw h2{margin:0;padding:0}.phw ul{list-style:none}.phw [hidden]{display:none!important}' +
      '.phw-head{display:flex;gap:12px;align-items:flex-start;padding:20px 22px 14px;border-bottom:1px solid var(--dds-line)}.phw-head>div{flex:1;min-width:0}' +
      '.phw h2{font-family:var(--dds-sans);font-size:19px;font-weight:700;line-height:1.3;letter-spacing:-.01em;color:var(--dds-ink)}.phw-head p{margin-top:4px;color:var(--dds-soft)}' +
      '.phw-x{flex:none;width:44px;height:44px;margin:-8px -10px 0 0;border:0;border-radius:999px;background:none;color:var(--dds-soft);font-size:18px;cursor:pointer}' +
      '.phw-body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:16px 22px 22px}' +
      '.phw-count{font-size:16px;font-weight:600;outline:none}.phw-count span{display:block;font-size:14px;font-weight:400;color:var(--dds-soft)}.phw-ai{display:flex;gap:14px;align-items:center;margin-top:12px;padding:14px;border-radius:var(--dds-r);background:var(--dds-up);color:var(--dds-soft)}.phw-ai p{flex:1;min-width:0}' +
      '.phw-btn{flex:none;min-height:44px;padding:10px 16px;border:1px solid var(--dds-line-strong);border-radius:999px;background:var(--dds-card);color:var(--dds-ink);font:600 14px/1.2 var(--dds-sans);cursor:pointer;white-space:nowrap}' +
      '.phw-btn:hover{border-color:var(--dds-p)}.phw-btn.go{border-color:transparent;background:var(--dds-grad-btn);color:var(--dds-on-p)}.phw-btn[aria-disabled=true]{opacity:.6;cursor:default}' +
      '.phw button:focus-visible,.phw summary:focus-visible,.phw-box:focus-visible{outline:2px solid var(--dds-p);outline-offset:2px}' +
      '.phw-row{display:grid;grid-template-columns:168px minmax(0,1fr);gap:6px 18px;padding:18px 0;border-bottom:1px solid var(--dds-line)}.phw-row:last-child{border-bottom:0}' +
      '.phw-pic{grid-row:1/span 2;align-self:start;display:flex;align-items:center;justify-content:center;aspect-ratio:4/3;overflow:hidden;border-radius:var(--dds-r);background:var(--dds-up);color:var(--dds-faint);font-size:12px;text-align:center}.phw-pic img{display:block;width:100%;height:100%;object-fit:contain}' +
      '.phw-where{font-weight:600;overflow-wrap:anywhere}.phw-now{color:var(--dds-soft);overflow-wrap:anywhere}' +
      '.phw-lab{display:block;margin:4px 0 4px;font-size:13px;font-weight:600;color:var(--dds-soft)}' +
      '.phw-box{display:block;width:100%;min-height:68px;padding:10px 12px;border:1px solid var(--dds-line-strong);border-radius:var(--dds-r-sm);background:var(--dds-card);color:var(--dds-ink);font:400 16px/1.45 var(--dds-sans);resize:vertical}.phw-box::placeholder{color:var(--dds-faint);opacity:1}' +
      '.phw-note{margin-top:6px!important;font-size:13px;color:var(--dds-soft)}.phw-note:empty{display:none}.phw-note.bad{color:var(--dds-bad)}' +
      '.phw-acts{display:flex;flex-wrap:wrap;gap:0 16px;margin-top:2px}.phw-link{min-width:44px;min-height:44px;padding:0;text-align:left;border:0;background:none;color:var(--dds-p);font:600 14px/1.2 var(--dds-sans);cursor:pointer}.phw-link:hover{text-decoration:underline}.phw-link[aria-disabled=true]{color:var(--dds-faint);cursor:default;text-decoration:none}' +
      '.phw-row.skipped .phw-pic{opacity:.55}' +
      '.phw-fold{margin-top:16px;border:1px solid var(--dds-line);border-radius:var(--dds-r)}.phw-fold summary{min-height:48px;padding:13px 16px;font-weight:600;cursor:pointer}.phw-fold ul{padding:0 16px}' +
      '.phw-foot{display:flex;gap:10px;align-items:center;padding:12px 22px;padding-bottom:max(12px,env(safe-area-inset-bottom));border-top:1px solid var(--dds-line);background:var(--dds-card)}.phw-say{flex:1;min-width:0;color:var(--dds-soft)}.phw-say.bad{color:var(--dds-bad)}' +
      '.phw .phw-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}' +
      '@media (max-width:640px){dialog.phw{width:100%;height:100%;height:100dvh;max-height:none;border-radius:0}.phw-head{padding:16px 16px 12px}.phw-body{padding:14px 16px 20px}.phw-foot{flex-wrap:wrap;padding:10px 16px;padding-bottom:max(10px,env(safe-area-inset-bottom))}.phw-say{flex:1 0 100%}.phw-say:empty{display:none}.phw-foot .phw-btn{flex:1}' +
      '.phw-ai{flex-direction:column;align-items:stretch}.phw-row{grid-template-columns:120px minmax(0,1fr);gap:8px 14px}.phw-pic{grid-row:auto}.phw-edit{grid-column:1/-1}}';
    document.head.appendChild(st);
  }

  function open(o) {
    o = o || {};
    if (OPEN) return;
    OPEN = true; css();
    var send = o.send || function (method, path, body) { return window.ddsApi(path, { method: method, body: body, scope: o.scope }); };
    // every answer comes back, a dropped connection too: { ok, status, body }
    function ask(method, path, body) {
      return Promise.resolve().then(function () { return send(method, path, body); }).then(function (r) { return r || { ok: false, status: 0, body: {} }; }, function (e) { return { ok: false, status: 0, body: { message: e && e.message } }; });
    }
    var said = function (r, fallback) { var m = r.body && r.body.message; return typeof m === 'string' && m.trim() ? m : fallback; };

    // ── the frame ──
    var d = el('dialog', 'phw'); d.setAttribute('aria-labelledby', 'phwT'); d.setAttribute('aria-describedby', 'phwS');
    var head = el('div', 'phw-head'), title = el('div'), x = button('phw-x', '✕'); x.setAttribute('aria-label', 'Close');
    var h = el('h2', '', 'Photo descriptions'); h.id = 'phwT';
    var sub = el('p', '', 'A description is read aloud to people who can’t see the photo, and it tells Google what the photo shows.'); sub.id = 'phwS';
    title.append(h, sub); head.append(title, x);
    var body = el('div', 'phw-body');
    var line = el('p', 'phw-count', 'Looking at the photos on this site…'); line.tabIndex = -1; line.setAttribute('role', 'status');
    var ai = el('div', 'phw-ai'), write = button('phw-btn go', 'Write descriptions'), aiSays = el('p'); ai.append(write, aiSays); ai.hidden = true;
    var list = el('ul'); list.setAttribute('aria-label', 'Photos that need a description');
    var again = button('phw-btn', 'Try again'); again.hidden = true; again.style.marginTop = '14px';
    body.append(line, ai, again, list);
    var foot = el('div', 'phw-foot'), say = el('p', 'phw-say'), shut = button('phw-btn', 'Close'), keep = button('phw-btn', 'Save'); say.setAttribute('role', 'status'); keep.hidden = true;
    foot.append(say, shut, keep); d.append(head, body, foot); document.body.appendChild(d);

    var rows = [], able = { ready: false }, atOnce = 8, perSave = 25, doneFold = null;
    var writing = false, stop = false, startedAt = 0, saving = false, asking = false, closed = false, made = 0;
    /** `whole`: the text says how a Save went, for every photo in it. */
    var tell = function (text, bad, whole) { say.textContent = [text, whole ? '' : unanswered(), owed()].filter(Boolean).join(' '); say.classList.toggle('bad', !!bad); };
    /** Words nobody knows are saved or not, said under every other message until a Save is answered. */
    function unanswered() { return saving || !unsaved().some(function (r) { return r.sent.length; }) ? '' : 'The last Save may not have gone through. Press Save again.'; }
    /** The blog posts that still have a photo's old words, said under every message for as long as that is true. */
    function owed() {
      var names = [], maybe = false;
      rows.forEach(function (r) { r.owes.forEach(function (title) { var name = '“' + title + '”'; if (names.indexOf(name) < 0) names.push(name); }); maybe = maybe || r.maybe; });
      if (!names.length) return '';
      if (names.length > 4) names.splice(3, names.length, names.length - 3 + ' more posts');
      var one = names.length === 1;
      return (one ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]) + (maybe ? ' may still have' : one ? ' still has' : ' still have') + ' the old words in the ' + (one ? 'post itself. ' : 'posts themselves. ') + (maybe ? 'Check' : 'Change') + (one && maybe ? ' it' : ' them') + ' there.';
    }
    var typed = function (r) { return r.box ? clean(r.box.value) : ''; };
    /** Is it a person's own words that wait to be put back, not a draft? Then those are the ones to give back, however many
        drafts come after them, or somebody else's words. */
    var ownWait = function (r) { return !!r.before && r.drafts.indexOf(r.before) < 0; };
    /** What Save would send: words for a photo that needs them, or changed words for one that has some. After a Save
        nobody answered (`sent`), the words it had are a change too: the ones sent may be on the site by now. */
    var unsaved = function () { return rows.filter(function (r) { var t = typed(r); return !r.skip && !r.shut && t && (r.p.needs || r.sent.length || t !== clean(r.p.words)); }); };
    var waiting = function () { return rows.filter(function (r) { return r.p.needs && !r.skip && !r.busy && !typed(r); }); };

    // ── one photo ──
    function place(p) {
      var u = Array.isArray(p.uses) ? p.uses : [], t = u.length === 2 ? u[0] + ' and ' + u[1] : u.length > 2 ? u[0] + ' and ' + (u.length - 1) + ' other places' : u[0] || 'On this site';
      return t.charAt(0).toUpperCase() + t.slice(1);
    }
    function picture(p) {
      var box = el('span', 'phw-pic');
      if (!p.thumb) { box.textContent = 'No preview'; return box; }
      var img = el('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.onerror = function () { box.textContent = 'No preview'; };
      img.src = p.thumb; box.appendChild(img); return box;
    }
    function makeRow(p) {
      // sent: words from Saves nobody answered. had: words a blog post may still have. owes: those posts' titles
      var r = { p: p, skip: false, busy: false, turn: 0, drafts: [], sent: [], had: [], owes: [], maybe: false, before: '', box: null }, nth = ++made, id = 'phw' + nth;
      var li = r.li = el('li', 'phw-row'), top = el('div'), edit = r.edit = el('div', 'phw-edit');
      r.where = el('p', 'phw-where'); r.where.append(el('span', 'phw-sr', 'Photo ' + nth + ': '), place(p)); r.now = el('p', 'phw-now'); r.now.id = id + 'n';
      top.append(r.where, r.now); li.append(picture(p), top, edit);
      if (p.kind === 'stand_in') { r.now.textContent = p.why || ''; return r; }
      var lab = r.lab = el('label', 'phw-lab', 'Description'), box = r.box = el('textarea', 'phw-box'); box.id = lab.htmlFor = id + 't'; box.rows = 2; box.maxLength = MOST;
      lab.appendChild(el('span', 'phw-sr', ' for photo ' + nth));
      r.note = el('p', 'phw-note'); r.note.id = id + 'm'; box.setAttribute('aria-describedby', r.now.id + ' ' + r.note.id);
      var acts = el('div', 'phw-acts'), b = r.b = {};
      [['change', 'Change'], ['ai', 'Write this one'], ['back', 'Put my words back'], ['keep', 'Keep these words'], ['skip', 'Skip'], ['undo', 'Undo']].forEach(function (k) {
        var one = b[k[0]] = button('phw-link', k[1]); one.appendChild(el('span', 'phw-sr', ' photo ' + nth)); acts.appendChild(one);
      });
      edit.append(lab, box, r.note, acts);
      r.shut = !p.needs;   // one that has a description opens when it is asked for
      if (r.shut) box.value = clean(p.words);
      box.addEventListener('input', function () { r.said = ''; paintRow(r); paint(); });
      var on = function (k, fn) { b[k].onclick = function () { if (!resting(b[k])) fn(); }; };   // while a Save is on its way they all rest: the words in the box are the ones it holds
      on('change', function () { r.shut = false; paintRow(r); box.focus(); });
      on('ai', function () { writeOne(r); });
      var asItWas = function () { r.said = r.sent.length && typed(r) === clean(r.p.words) ? 'The last Save may have changed this one. Press Save to put these words back.' : ''; r.bad = false; };
      on('back', function () { box.value = r.before; r.before = ''; asItWas(); r.shut = false; paintRow(r); paint(); box.focus(); });
      on('keep', function () { box.value = clean(p.words); asItWas(); r.said = r.said || 'These words stay as they are once you press Save.'; paintRow(r); paint(); box.focus(); });
      on('skip', function () {
        letGo(r);
        if (!r.p.needs) { box.value = clean(r.p.words); r.before = ''; asItWas(); r.shut = !r.said; paintRow(r); if (!r.shut) { paint(); box.focus(); } else if (r.li.parentNode === list) { putAway(r); paint(); line.focus(); } else { paint(); b.change.focus(); } return; }
        r.skip = true; paintRow(r); paint(); b.undo.focus();
      });
      on('undo', function () { r.skip = false; paintRow(r); paint(); b.skip.focus(); });
      paintRow(r); return r;
    }
    function label(b, text) { b.firstChild.nodeValue = text; }
    function paintRow(r) {
      if (!r.box) return;
      var p = r.p, b = r.b, t = typed(r), byAi = r.drafts.indexOf(t) >= 0, on = !r.skip && !r.shut, words = clean(p.words), now = r.sent.length ? 'Before the last Save: “' : 'Now: “';
      r.now.textContent = r.skip ? 'Skipped for now. ' + (r.sent.length ? 'The last Save may have changed it already.' : 'It stays on this list.') : !p.needs ? (r.shut ? '“' + words + '”' : now + words + '”') : (p.kind === 'empty' || p.kind === 'placeholder' || !words ? (!r.sent.length ? p.why || '' : words ? now + words + '”.' : 'Before the last Save it had no description.') : now + words + '”. ' + (p.why || ''));
      r.li.classList.toggle('skipped', r.skip); r.lab.hidden = r.box.hidden = !on;
      r.box.placeholder = r.busy ? 'Writing…' : 'Say what the photo shows';
      if (r.busy) r.li.setAttribute('aria-busy', 'true'); else r.li.removeAttribute('aria-busy');
      Object.keys(b).forEach(function (k) { rest(b[k], saving || (k === 'ai' && r.busy)); });
      b.change.hidden = !r.shut; b.undo.hidden = !r.skip; b.skip.hidden = !on; label(b.skip, p.needs ? 'Skip' : 'Leave it as it was');
      b.ai.hidden = r.skip || !able.ready; label(b.ai, r.busy ? 'Writing…' : t || !p.needs ? 'Write again' : 'Write this one');
      b.back.hidden = r.skip || !r.before || r.before === t; label(b.back, r.drafts.indexOf(r.before) >= 0 ? 'Put the last draft back' : 'Put my words back'); b.keep.hidden = !on || !p.needs || !!t || KEEPS.indexOf(p.kind) < 0;
      var note = r.said || (t && byAi ? CHECK : ''), long = t.length > READS_WELL ? 'That is ' + t.length + ' characters. About ' + READS_WELL + ' reads best.' : '';
      r.note.textContent = on ? [note, long].filter(Boolean).join(' ') : r.shut && !r.skip && r.said || ''; r.note.classList.toggle('bad', !!(!r.skip && r.said && r.bad));   // one shut by someone else's words says so
    }

    // ── the whole list ──
    function paint() {
      var need = 0, stand = 0, has = 0, left = waiting().length, n = unsaved().length;
      rows.forEach(function (r) { if (r.p.kind === 'stand_in') stand++; else if (r.p.needs) need++; else has++; });
      var stands = stand ? count(stand, 'One is a stand-in picture to swap for a photo of the business.', '{n} are stand-in pictures to swap for photos of the business.') : '', total = need + stand + has;
      var text = !total ? 'There are no photos on this site yet. Once there are, the ones that need a description show here.'
        : need ? (total === 1 ? 'The one photo on this site needs a description.' : need + ' of the ' + total + ' photos on this site ' + (need === 1 ? 'needs' : 'need') + ' a description.')
        : (stand && has ? 'Every photo of the business has a description.' : has ? count(has, 'The one photo on this site has a description.', 'All {n} photos on this site have a description.') : 'This site has only stand-in pictures so far.');
      if (stand && !need && !has) stands = 'Swap them for photos of the business, then describe those.';
      if (line.textContent !== text + stands) { line.textContent = text; if (stands) line.appendChild(el('span', '', stands)); }
      list.hidden = !list.firstChild;
      var offer = writing || (able.ready && left > 0), wasOn = document.activeElement === write;
      ai.hidden = !need || (able.ready && !offer);
      write.hidden = !offer; write.textContent = writing ? 'Stop' : 'Write descriptions'; write.classList.toggle('go', !writing && !n); rest(write, saving || (writing && stop));
      if (wasOn && (write.hidden || ai.hidden)) line.focus();
      aiSays.textContent = able.ready ? 'A small copy of each photo goes to the AI, which drafts a description for you to check. Nothing is saved until you press Save.' : able.message || '';
      keep.hidden = !rows.some(function (r) { return !!r.box; }); keep.textContent = saving ? 'Saving…' : n ? count(n, 'Save 1 description', 'Save {n} descriptions') : 'Save'; keep.classList.toggle('go', n > 0); rest(keep, saving || !n);
      if (doneFold) { doneFold.hidden = !has; doneFold.firstChild.textContent = count(has, 'One photo already has a description', '{n} photos already have a description'); }
    }
    function fold(text, mine) {
      var f = el('details', 'phw-fold'), ul = el('ul'); f.append(el('summary', '', text), ul);
      // a fold's rows are drawn when it opens: a site may have hundreds of photos
      f.addEventListener('toggle', function () { if (f.open) rows.forEach(function (r) { if (mine(r) && r.li.parentNode !== list) ul.appendChild(r.li); }); });
      body.appendChild(f); return f;
    }
    /** A photo that has its description now: off the list, and in with the others. */
    function putAway(r) { r.li.remove(); if (doneFold.open) doneFold.lastChild.appendChild(r.li); }
    async function load() {
      again.hidden = true;
      var r = await ask('GET', '/assets/words'), v = r.ok && r.body && r.body.data;
      if (closed) return;
      if (!v || !Array.isArray(v.photos)) {
        line.textContent = r.status === 403 ? said(r, 'You can’t see this site’s photos.') : r.status === 0 || r.status === 401 ? said(r, 'We couldn’t reach Studio OS. Check your connection and try again.') : 'We couldn’t read this site’s photos just now. Nothing was changed. Try again in a moment.';
        again.hidden = r.status === 403; return;
      }
      able = v.ai || { ready: false }; atOnce = Number(v.draft_max) || atOnce; perSave = Number(v.save_max) || perSave;
      rows = v.photos.map(makeRow);
      rows.forEach(function (row) { if (row.p.needs) list.appendChild(row.li); });
      var stand = rows.filter(function (row) { return row.p.kind === 'stand_in'; }).length;
      if (stand) fold(count(stand, 'One stand-in picture to swap', '{n} stand-in pictures to swap'), function (row) { return row.p.kind === 'stand_in'; });
      doneFold = fold('', function (row) { return row.box && !row.p.needs; });
      paint();
    }

    // ── drafts ──
    /** Skipped, left as it was, or sent in a Save: a draft still on its way for it is dropped when it comes. */
    function letGo(r) { r.turn++; r.busy = false; }
    /** Ask for these photos' drafts: which have one to check now (took), and how many got none (none).
        What someone typed while a draft was on its way is kept, and counts as neither. */
    async function draft(some, over) {
      var turns = some.map(function (r) { r.busy = true; r.said = ''; r.at = r.box.value; paintRow(r); return ++r.turn; });
      var res = await ask('POST', '/assets/words', over ? { ids: [some[0].p.id], again: true } : { ids: some.map(function (r) { return r.p.id; }) });
      if (closed) return null;
      var v = (res.ok && res.body && res.body.data) || {}, got = new Map(), miss = new Map();
      (v.drafts || []).forEach(function (one) { got.set(one.id, clean(one.words)); }); (v.missed || []).forEach(function (one) { miss.set(one.id, one); });
      var took = [], none = 0;
      some.forEach(function (r, i) {
        if (r.turn !== turns[i]) return;
        var words = got.get(r.p.id), was = clean(r.at); r.busy = false; r.bad = false;
        if (words && r.box.value !== r.at) { r.drafts.push(words); r.said = 'You were typing, so your words stayed.'; }
        else if (words) {
          if (!ownWait(r) || (was && r.drafts.indexOf(was) < 0 && was !== clean(r.p.words))) r.before = was;
          took.push(r); r.drafts.push(words); r.box.value = words;
        } else if (res.ok) {
          var no = miss.get(r.p.id) || {}; none++; r.bad = true;
          r.said = no.reason === 'has_words' && r.sent.length ? 'This photo has a description now, maybe from your last Save. For a new draft, press Write this one.' : no.message || 'No draft came back for this one. Try again, or type a description yourself.';
        }
        paintRow(r);
      });
      if (!res.ok) {
        var code = res.body && res.body.error;
        if (code === 'suggest_unavailable' || code === 'ai_cost_ceiling') { able = { ready: false, message: said(res, 'AI descriptions aren’t available right now. You can type each description yourself.') }; rows.forEach(paintRow); }
        return { bad: said(res, 'The drafts didn’t come back. Nothing was changed. Try again in a minute, or type each description yourself.'), took: took, none: 0 };
      }
      return { took: took, none: none };
    }
    async function writeAll() {
      if (writing || saving) return;
      var todo = waiting(), of = todo.length, done = 0, took = [], none = 0, bad = '';
      if (!of) return;
      // the ones still to check, not the ones written: some may be saved, or skipped, while the rest are on their way
      var ready = function () { var u = unsaved(); return took.filter(function (r) { return u.indexOf(r) >= 0; }).length; };
      writing = true; stop = false; startedAt = Date.now();
      while (done < of && !stop && !closed && !bad) {
        // skipped, or described by hand, since the press: left out
        var some = todo.slice(done, done + atOnce).filter(function (r) { return !r.skip && !r.busy && !typed(r); }); done += atOnce;
        if (!some.length) continue;
        tell(of === 1 ? 'Writing the description…' : 'Writing ' + of + ' descriptions. ' + (!took.length ? 'The first ones take a few seconds.' : ready() ? ready() + ' ready to check so far.' : 'The rest take a few seconds.')); paint();
        var got = await draft(some); if (!got) return;
        took = took.concat(got.took); none += got.none; bad = got.bad || '';
      }
      var halted = stop; writing = stop = false;
      if (closed) return;
      paint();
      var left = ready(), check = left ? count(left, 'One is ready to check.', '{n} are ready to check.') : '';
      tell(bad ? (check && check + ' ') + bad
        : halted ? 'Stopped.' + (check && ' ' + check)
        : !took.length ? (none ? 'No drafts this time. Each photo says why.' : '')
        : (check && check + ' Change any that are off, then press Save.') + (none > 0 ? count(none, ' One has no draft, and says why.', ' {n} have no draft, and each says why.') : ''), !!bad);
    }
    async function writeOne(r) {
      if (r.busy || saving) return;
      r.shut = false; tell('');
      var got = await draft([r], !r.p.needs || r.sent.length > 0); if (!got) return;   // words of theirs from a Save nobody answered may be on it by now
      if (got.bad) tell(got.bad, true); else if (got.took.length) tell(r.box.value !== r.at ? 'A new draft is ready to check.' : 'The new draft came out the same.');
      paint();
    }

    // ── the one Save ──
    /** What a Save that failed says. `rest`: how many are left when some of it was kept, else 0. No answer
        may still have saved, so nobody is told that it didn't. */
    function unsaid(res, rest) {
      var why = said(res, ''), v = (res.body && res.body.data) || {}, others = count(rest, 'The other one ', 'The other {n} ');
      var silent = !res.status || !why, next = res.status ? 'Press Save again in a minute.' : 'Check your connection, then press Save again.';
      if (!rest) return silent ? 'No answer came, so those descriptions may not have saved. ' + next : why;
      if (silent || (v.left || []).some(function (one) { return one.reason === 'no_answer'; })) return others + 'may not have saved: no answer came. ' + next;
      return others + 'didn’t save. ' + (res.body.error === 'save_failed' ? 'Press Save again.' : why);
    }
    async function save() {
      var todo = unsaved(); if (saving || !todo.length) return;
      saving = true; tell('Saving…'); todo.forEach(function (r) { letGo(r); r.box.readOnly = true; }); rows.forEach(paintRow); paint();
      var kept = 0, fresh = 0, left = 0, maybe = false, fail = null, texts = [];
      for (var i = 0; i < todo.length && !fail; i += perSave) {
        var some = todo.slice(i, i + perSave), by = new Map(some.map(function (r) { return [r.p.id, r]; }));
        var items = some.map(function (r) {
          var t = typed(r), one = { id: r.p.id, words: t, was: r.p.words || '', by: r.drafts.indexOf(t) >= 0 ? 'ai' : 'person' };
          if (!r.p.needs && one.by === 'ai') one.again = true;   // asked for on this photo, over words it had
          // sent before, and never answered: found on the photo now, those words are this person's, not someone else's
          var sent = r.sent.filter(function (x) { return x !== t; }); if (sent.length) one.sent = sent;
          if (r.had.length) one.had = r.had;   // and the words a blog post kept, so that it follows this time
          return one;
        });
        var res = await ask('POST', '/media/words', { items: items }), v = (res.body && res.body.data) || {}, unsure = new Map(items.map(function (one) { return [one.id, one.words]; })), asked = new Map(items.map(function (one) { return [one.id, one]; }));
        texts = texts.concat(v.posts || []);
        (v.saved || []).forEach(function (one) {
          var r = by.get(one.id); if (!r) return;
          kept++; unsure.delete(one.id); r.sent = [];
          var it = asked.get(one.id); r.owes = one.posts_left || []; r.maybe = !!(r.owes.length && v.posts_unsure);
          r.had = r.owes.length ? (it.had || []).concat(clean(it.was), it.sent || []).filter(function (x, i, all) { return x && all.indexOf(x) === i; }).slice(-5) : [];
          if (clean(one.words) !== clean(r.p.words)) fresh++;
          r.p.words = one.words; r.p.needs = false; r.p.kind = 'described'; r.box.value = clean(one.words); r.said = r.before = ''; r.skip = false; r.shut = true; putAway(r);
        });
        (v.left || []).forEach(function (one) {
          var r = by.get(one.id); if (!r) return;
          left++; maybe = maybe || one.reason === 'no_answer'; if (one.reason !== 'no_answer') unsure.delete(one.id); r.said = one.message || 'This one didn’t save. Press Save again.'; r.bad = true;
          if (one.reason === 'not_here') { rows = rows.filter(function (other) { return other !== r; }); r.edit.hidden = true; r.now.textContent = r.said; }
          // someone else wrote words for it: theirs stay however often Save is pressed, and what was in the box is a press away
          if (one.words) { r.sent = []; if (!ownWait(r) || r.drafts.indexOf(typed(r)) < 0) r.before = typed(r); r.p.words = one.words; r.p.needs = false; r.p.kind = 'described'; r.p.why = ''; r.box.value = clean(one.words); r.shut = true; }
        });
        // turned away at the door (signed out, the site moved on): nothing was saved, and nobody need wonder
        if (!(res.status >= 400 && res.status < 500)) unsure.forEach(function (words, id) { var r = by.get(id); r.sent = r.sent.concat(words).slice(-5); r.maybe = r.owes.length > 0; });
        // an answer that can't be read, or leaves a photo out, is no answer
        if (!res.ok || (v.saved || []).length + (v.left || []).length < items.length) fail = res;
      }
      saving = false; if (closed) return;
      todo.forEach(function (r) { r.box.readOnly = false; }); rows.forEach(paintRow); paint();
      var ok = kept ? count(kept, 'Saved.', 'Saved {n} descriptions.') + (fresh ? count(fresh, ' It goes live', ' They go live') + ' the next time this site is published.' : '') : '';
      var open = unsaved(), rest = todo.filter(function (r) { return open.indexOf(r) >= 0; }).length, others = kept && fail ? todo.length - kept - rest : 0;   // others: someone else described them, or they are gone
      tell([ok, others ? count(others, 'One was left alone, and says why.', '{n} were left alone, and each says why.') : '', fail ? unsaid(fail, kept ? rest : 0) : left ? count(left, maybe ? 'One may not have saved, and says why.' : 'One didn’t save, and says why.', maybe ? '{n} may not have saved, and each says why.' : '{n} didn’t save, and each says why.') : ''].filter(Boolean).join(' '), !!fail || left > 0, true);
      if (kept && o.onSaved) o.onSaved(kept, texts);
    }

    // ── closing ──
    function guard(e) { if (unsaved().length) { e.preventDefault(); e.returnValue = ''; } }
    async function close() {
      if (asking || closed) return;
      if (saving) { tell('Saving. One moment.'); return; }
      var u = unsaved(), n = u.length, maybe = u.some(function (r) { return r.sent.length; });
      if (n) {
        asking = true;
        var go = await window.ddsConfirm({ title: 'Close without saving?', text: maybe ? count(n, 'One description may not be saved yet.', '{n} descriptions may not be saved yet.') : count(n, 'One description isn’t saved yet.', '{n} descriptions aren’t saved yet.'), yes: 'Close without saving', no: 'Keep going', danger: true });
        asking = false; if (!go) return;
      }
      finish();
    }
    function finish() {
      if (closed) return;
      closed = stop = true; OPEN = false; window.removeEventListener('beforeunload', guard);
      try { d.close(); } catch (_) { /* closed already */ } d.remove();
      var b = typeof o.button === 'function' ? o.button() : o.button; if (b && b.isConnected) b.focus();
      if (o.onSaved && rows.some(function (r) { return r.sent.length; })) o.onSaved(0, []);
    }
    x.onclick = shut.onclick = close;
    write.onclick = function () { if (resting(write)) return; if (!writing) return writeAll(); if (Date.now() - startedAt > 700) { stop = true; tell('Stopping after these.'); paint(); } };   // a double press starts it once
    keep.onclick = function () { if (!saving && !unsaved().length) tell('There is nothing to save yet.'); else if (!resting(keep)) save(); };
    again.onclick = function () { line.textContent = 'Looking at the photos on this site…'; line.focus(); load(); };
    d.addEventListener('cancel', function (e) { if (e.target === d) { e.preventDefault(); close(); } });
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(); } });
    d.addEventListener('close', function (e) { if (e.target === d) finish(); });
    window.addEventListener('beforeunload', guard);
    d.showModal(); line.focus(); load();
  }

  window.ddsPhotoWords = { open: open };
})();
