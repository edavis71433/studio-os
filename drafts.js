// ── Drafts for your OK (sales item 210, Dec 2026) ─────────────────────────────────────
// Home's row opens this: every follow-up that is written and ready, each with who it goes to,
// why it is here today and the whole message. Send, Edit and Skip work on the one message they
// sit under; nothing here sends more than one.
//   window.ddsDrafts.open({ req(method, path, body), toast(message, bad), done(changed) })
// GET /sales/drafts lists them. POST /sales/drafts/send checks the record again, then sends one
// (routes/drafts.ts). Skip is Home's Snooze on that draft's key, so it is the studio's own.
// Write it warmer is sales-ai.js's control on the words in the box, and only on a press.
//
// What was sent or skipped keeps its place, with what happened where its buttons were. If the
// next one moved up, a second click would land on its Send. For the same reason the page never
// puts the focus on a Send.
(function () {
  if (window.ddsDrafts) return;
  // the chip, its colour, the link to the record, and the kind as a list names it
  const KIND = {
    proposal: ['Proposal running out', 'warn', 'See the proposal', 'proposals about to run out'],
    invoice: ['Overdue invoice', 'bad', 'See the invoice', 'overdue invoices'],
    enquiry: ['Quiet enquiry', 'violet', 'See the enquiry', 'quiet enquiries'],
  };
  // Words changed and not sent yet, by draft and by who it is to. Closing the list, or leaving Home, loses nothing in
  // this tab (sessionStorage, as the Inbox keeps its boxes); with storage off they last while Home is open.
  const EDITS = new Map(), KEPT = 'dds-draft-words:', editKey = (v) => `${v.key} ${v.to.email}`;
  const keep = (v, text) => { const k = editKey(v), on = text !== v.body; if (on) EDITS.set(k, text); else EDITS.delete(k); try { if (on) sessionStorage.setItem(KEPT + k, text); else sessionStorage.removeItem(KEPT + k); } catch (_) { /* still in EDITS */ } };
  const kept = (v) => { const k = editKey(v); if (EDITS.has(k)) return EDITS.get(k); try { const t = sessionStorage.getItem(KEPT + k); return t == null ? v.body : t; } catch (_) { return v.body; } };
  const X = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => (Array.from(w)[0] || '').toUpperCase()).join('') || '?';
  const and = (l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || '');
  const dayWords = (iso) => { const t = new Date(iso); return isNaN(t) ? 'later' : 'on ' + t.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };

  let styled = false;
  function style() {
    if (styled) return; styled = true;
    const st = document.createElement('style');
    st.textContent = `
#draftsDlg{width:min(720px,calc(100% - 32px));max-width:none;max-height:calc(100dvh - 48px);margin:auto;padding:0;border:0;border-radius:var(--dds-r-xl,20px);background:var(--dds-card,#fff);color:var(--dds-ink,#171522);box-shadow:var(--dds-shadow-pop,0 20px 48px -12px rgba(23,21,34,.24));overflow:hidden}
#draftsDlg[open]{display:flex;flex-direction:column}
#draftsDlg::backdrop{background:rgba(23,21,34,.42)}
#draftsDlg [hidden]{display:none!important}
#draftsDlg p{margin:0}
#draftsDlg .btn{min-height:44px;text-decoration:none}
#draftsDlg .btn:disabled{opacity:.6;cursor:default}
.dr-top{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;padding:20px 14px 14px 24px;border-bottom:1px solid var(--dds-line,#e7e6ef)}
.dr-top h2{font-family:var(--dds-serif,Georgia,serif);font-weight:600;font-size:22px;line-height:1.25;margin:0}
.dr-top h2:focus,.dr-card h3:focus,.dr-done:focus,.dr-news:focus,.dr-err:focus{outline:none}
.dr-news{display:grid;gap:8px}
.dr-sub{font-size:13.5px;line-height:1.5;color:var(--dds-soft,#55526a);padding-top:4px}
.dr-x{flex:0 0 auto;width:44px;height:44px;border:0;border-radius:999px;background:none;color:var(--dds-soft,#55526a);display:grid;place-items:center;cursor:pointer}
.dr-x:hover{background:var(--dds-up,#f7f6fb)}
/* Safari puts its place in a list right late, at the next press, which then lands on something else: so it isn't asked to */
.dr-in{flex:1 1 auto;min-height:0;overflow:auto;overflow-anchor:none;overscroll-behavior:contain;padding:16px 24px 24px;display:grid;gap:16px;align-content:start}
.dr-card{min-width:0;border:1px solid var(--dds-line-strong,#d6d4e2);border-radius:var(--dds-r-lg,16px);padding:16px 18px;display:grid;gap:12px;align-content:start;overflow-wrap:anywhere}
.dr-who{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px}
.dr-who>div{flex:1 1 180px;min-width:0}
.dr-who h3{font-size:16px;font-weight:650;line-height:1.3;margin:0}
.dr-who p{font-size:13.5px;color:var(--dds-soft,#55526a)}
.dr-av{flex:0 0 auto;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:var(--dds-grad-brand,#6d3fd4);color:#fff;font-size:14px;font-weight:700}
.dr-why{font-size:14px;line-height:1.5}
.dr-msg{background:var(--dds-up,#f7f6fb);border-radius:var(--dds-r,12px);padding:14px 16px;display:grid;gap:10px;font-size:14.5px;line-height:1.55}
.dr-subj{font-weight:600;padding-bottom:10px;border-bottom:1px solid var(--dds-line,#e7e6ef)}
.dr-subj span,.dr-edit label{font-weight:600;font-size:12.5px;color:var(--dds-soft,#55526a)}
.dr-from{font-weight:400}
.dr-body{white-space:pre-wrap}
.dr-edit{display:grid;gap:8px}
.dr-edit textarea{width:100%;box-sizing:border-box;min-height:180px;max-height:55vh;resize:vertical;font:inherit;font-size:16px;line-height:1.5;border:1px solid var(--dds-line-strong,#d6d4e2);border-radius:var(--dds-r,12px);padding:10px 12px;background:var(--dds-card,#fff);color:var(--dds-ink,#171522)}
.dr-ai{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px}
.dr-small{font-size:13px;line-height:1.5;color:var(--dds-soft,#55526a)}
.dr-msg blockquote{margin:6px 0 0;padding:0 0 0 12px;border-left:3px solid var(--dds-line-strong,#d6d4e2);white-space:pre-wrap;font-size:13.5px;color:var(--dds-soft,#55526a)}
.dr-link{font:inherit;font-size:13.5px;font-weight:600;color:var(--dds-p,#6d3fd4);background:none;border:0;padding:0;cursor:pointer;text-decoration:none}
.dr-link:hover{text-decoration:underline}
.dr-one{display:flex;flex-wrap:wrap;align-items:center;gap:12px 8px}
.dr-one>.dr-msg{flex:1 1 100%;min-width:0;box-sizing:border-box}
.dr-acts{display:flex;align-items:center;flex-wrap:wrap;gap:8px;box-sizing:border-box}
.dr-one>.dr-acts{flex:1 1 auto}
.dr-rec{display:inline-flex;align-items:center;min-height:44px}
.dr-err{flex:1 1 100%;font-size:14px;line-height:1.5;color:var(--dds-bad,#bf3535)}
.dr-done{flex:1 1 100%;align-self:stretch;border-radius:var(--dds-r,12px);box-sizing:border-box;padding:11px 14px;font-size:14px;line-height:1.5;background:var(--dds-up,#f7f6fb);display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center}
.dr-done.good{background:var(--dds-good-soft,#e2f4ea);color:var(--dds-good,#11744a);font-weight:600}
.dr-done.warn,.dr-note{background:var(--dds-warn-soft,#fcefdb)}
.dr-note{border-radius:var(--dds-r,12px);padding:12px 14px;display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;font-size:14px;line-height:1.5}
.dr-note p{flex:1 1 240px}
.dr-none{font-size:15px;line-height:1.5}
.dr-left{border-top:1px solid var(--dds-line,#e7e6ef);padding-top:8px}
.dr-left summary,.dr-msg summary{cursor:pointer;font-size:13.5px;font-weight:600;color:var(--dds-soft,#55526a);min-height:44px;display:list-item;line-height:44px}
.dr-left ul{list-style:none;margin:0;padding:0}
.dr-left li{padding:10px 0;border-top:1px solid var(--dds-line,#e7e6ef);font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.dr-left li .dr-acts{gap:0 18px}
.dr-left li .dr-link{display:inline-flex;align-items:center;min-height:44px}
.dr-foot{display:flex;justify-content:flex-end}
/* a phone, held up or on its side: the list fills it, and a message's own buttons stay at the foot of it while that
   message is being read. They sit in .dr-one, under who it is to, so they are never over the name on the way down */
@media (max-width:640px),(max-height:500px){
#draftsDlg{box-sizing:border-box;width:100%;height:100dvh;max-height:none;margin:0;border-radius:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)}
.dr-top{padding:12px 8px 10px 16px}
.dr-in{padding:14px 12px 0}
.dr-card{padding:14px}
.dr-one>.dr-acts{flex:1 1 100%;position:sticky;bottom:0;z-index:1;padding:8px 0;background:var(--dds-card,#fff)}
.dr-acts .dr-send{flex:1 1 auto}
.dr-one .dr-rec{margin:0 auto}
.dr-edit textarea{scroll-margin:12px 0 80px}
.dr-foot{padding-bottom:16px}
.dr-foot .btn{flex:1}
}
/* the phone's or the tablet's own keyboard is up (fit, below): the list is the part of the screen that is seen */
#draftsDlg.dr-kb{top:var(--kb-t);bottom:auto;margin:0 auto;height:var(--kb-h);max-height:none;padding-bottom:0}
@media (max-width:640px),(max-height:500px){#draftsDlg.dr-kb::backdrop{background:var(--dds-card,#fff)}}
/* a phone on its side leaves a line or two, and the words have it */
@media (max-height:500px){
#draftsDlg.dr-kb .dr-top{display:none}
#draftsDlg.dr-kb .dr-one>.dr-acts{position:static}
#draftsDlg.dr-kb textarea{scroll-margin:4px 0}
}`;
    document.head.appendChild(st);
  }

  // the AI control, loaded when someone first opens a box to change its words
  let AI = null;
  function aiKit() {
    if (window.ddsSalesAi) return Promise.resolve(window.ddsSalesAi);
    if (!AI) AI = new Promise((yes, no) => {
      const s = document.createElement('script'); s.src = '/sales-ai.js'; s.async = true;
      const bad = () => { AI = null; s.remove(); no(new Error('ai')); };
      s.onload = () => (window.ddsSalesAi ? yes(window.ddsSalesAi) : bad()); s.onerror = bad;
      document.head.appendChild(s);
    });
    return AI;
  }

  function open(o) {
    if (document.getElementById('draftsDlg')) return;
    style();
    const d = document.createElement('dialog'); d.id = 'draftsDlg'; d.setAttribute('aria-labelledby', 'drH');
    d.innerHTML = `<div class="dr-top"><div><h2 id="drH" tabindex="-1">Drafts for your OK</h2><p class="dr-sub" aria-live="polite"></p></div><button type="button" class="dr-x" aria-label="Close">${X}</button></div><div class="dr-in"></div>`;
    document.body.appendChild(d);
    const sub = d.querySelector('.dr-sub'), box = d.querySelector('.dr-in');
    let cards = [], failed = [], limits = { days: 14, max: 4000, from: '' }, changed = false, reads = 0, closed = false;
    // what is still on its way, how it went if the list was read again under it, and words written for one that changed, by its record
    const out = new Set(), told = [], theirs = new Map(), track = (p) => { out.add(p); p.finally(() => out.delete(p)); };

    // A call never throws here: no answer is { ok: false, status: 0 }. The server's own host, or a hotel's Wi-Fi, can answer in
    // the app's place, and its words are never shown: the app names each refusal (error), and a sign-in that ran out says so
    const ask = (method, path, body) => Promise.resolve().then(() => o.req(method, path, body)).catch(() => null).then((r) => { const b = (r && r.body) || {}; return { ok: !!(r && r.ok), status: (r && r.status) || 0, body: b, own: !!(b.error || (r && r.signedOut)) }; });
    const said = (r, or) => (r.own && r.body.message) || or;
    const shut = () => d.close();
    // The keyboard covers the foot of the screen, and Safari doesn't bring a list like this one out from under it: the
    // cursor and Send sat behind it. While it is up, the list is exactly what is seen of the screen, and the box fits it.
    // Once Safari's address slides under the keyboard it says 100 points more, but its own bar with the tick lies over
    // the foot of those, so the least it said is what counts, until it moves by more than that
    const vv = window.visualViewport, root = document.documentElement;
    let least = 0, was = 'x' + root.clientWidth;
    const fit = () => {
      const up = vv.scale < 1.1 && root.clientHeight - vv.height > 120;
      least = up && d.classList.contains('dr-kb') && vv.height - least < 120 ? Math.min(least, vv.height) : vv.height;
      d.style.setProperty('--kb-h', Math.round(least) + 'px'); d.style.setProperty('--kb-t', Math.round(vv.offsetTop) + 'px');
      d.classList.toggle('dr-kb', up);
      const now = (up ? Math.round(least) : '') + 'x' + root.clientWidth;
      if (now === was) return;
      was = now;
      cards.forEach((c) => { if (c.editing && !c.over) tall(c); });
    };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    d.addEventListener('close', () => { closed = true; if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); } d.remove(); o.done(changed); });
    d.querySelector('.dr-x').onclick = shut;

    function count(did) {
      const n = cards.filter((c) => !c.over).length;
      sub.textContent = n ? `${n === 1 ? '1 message, written from your record. It goes' : n + ' messages, written from your records. Each one goes'} only when you press its Send.`
        : !did ? '' : failed.length ? 'That’s all of the ones we could read.' : 'That’s all of them. Nothing else is waiting for your OK.';
    }

    // ── the list ──
    // Every card is drawn again, so it waits for what is still on its way, and says how that went. The old cards go at once:
    // a list that moved under a press could put another one's Send there
    async function read() {
      const turn = ++reads;
      top(); box.innerHTML = '';
      if (out.size) sub.textContent = 'A message is still going out. The list is read again right after.';
      while (out.size) await Promise.allSettled([...out]);
      if (closed || turn !== reads) return;
      sub.textContent = 'Reading your records…';
      const r = await ask('GET', '/sales/drafts'), x = r.ok && r.body.data;
      if (closed || turn !== reads) return;
      const news = told.length ? `<div class="dr-news" role="status" tabindex="-1">${told.splice(0).map(([tone, text]) => `<p class="dr-done ${tone}">${esc(text)}</p>`).join('')}</div>` : '';
      const tell = () => { if (news && document.activeElement === d.querySelector('#drH')) box.querySelector('.dr-news').focus({ preventScroll: true }); };   // read out
      if (!x || !Array.isArray(x.drafts)) {   // never shown as "nothing to send"
        sub.textContent = '';
        box.innerHTML = news + `<div class="dr-note" role="alert"><p>${esc(said(r, 'Your drafts couldn’t be read just now. That doesn’t mean there are none.'))}</p>${r.status === 403 ? '' : '<button type="button" class="btn ghost" data-dr="again">Try again</button>'}</div>`;
        wire(); tell(); return;
      }
      limits = { days: x.skip_days || 14, max: x.body_max || 4000, from: x.from || '' };
      failed = (x.failed || []).map((k) => (KIND[k] || [])[3] || 'others');
      cards = x.drafts.map((v) => ({ d: v, text: kept(v) }));
      const left = x.left_out || [];
      box.innerHTML = news + (failed.length ? `<div class="dr-note" role="alert"><p>Your ${esc(and(failed))} couldn’t be read just now, so there may be more than you see here.</p><button type="button" class="btn ghost" data-dr="again">Try again</button></div>` : '')
        + (cards.length ? '' : `<p class="dr-none">${failed.length ? 'None of the ones we could read is waiting for your OK.' : 'Nothing is waiting for your OK.'}</p>`)
        + cards.map((c, i) => `<article class="dr-card" data-card="${i}" aria-labelledby="dr${i}h"></article>`).join('')
        + (left.length ? `<details class="dr-left"><summary>${left.length} left out today, and why</summary><ul>${left.map((l) => `<li><b>${esc(l.who)}</b> · ${esc(l.what)}<br>${esc(l.why)}<div class="dr-acts"><a class="dr-link" href="${esc(l.href)}" data-noscope="1" aria-label="${esc(((KIND[l.kind] || [])[2] || 'See the record') + ': ' + l.who)}">${esc((KIND[l.kind] || [])[2] || 'See the record')}</a>${l.key ? `<button type="button" class="dr-link" data-back="${esc(l.key)}" aria-label="${esc('Bring it back: ' + l.who)}">Bring it back</button>` : ''}</div></li>`).join('')}</ul></details>` : '')
        + '<div class="dr-foot"><button type="button" class="btn ghost" data-dr="close">Close</button></div>';
      cards.forEach((c, i) => { c.el = box.querySelector(`[data-card="${i}"]`); c.i = i; paint(c); });
      count(false); wire(); tell();
    }
    function wire() {
      box.querySelectorAll('[data-dr="again"]').forEach((b) => { b.onclick = read; });
      box.querySelectorAll('[data-dr="close"]').forEach((b) => { b.onclick = shut; });
      box.querySelectorAll('[data-back]').forEach((b) => { b.onclick = async () => {
        b.disabled = true;
        const r = await ask('POST', '/agency/needs-you/wake', { key: b.getAttribute('data-back') });
        if (closed) return;
        if (!(r.ok && r.body.data)) { b.disabled = false; b.textContent = 'That didn’t save. Try again'; return; }
        changed = true; read();
      }; });
    }
    const top = () => { const h = d.querySelector('#drH'); h.focus({ preventScroll: true }); box.scrollTop = 0; };

    // ── one message ──
    function paint(c) {
      c.el.style.minHeight = '';
      const v = c.d, k = KIND[v.kind] || ['', '', 'See the record'], chip = v.undated ? ['Unpaid invoice', 'warn'] : k, who = v.to.name || v.to.email, q = v.quote ? `<blockquote>${esc(v.quote)}</blockquote>` : '', old = theirs.get(v.id);
      c.el.innerHTML = `<div class="dr-who"><span class="dr-av" aria-hidden="true">${esc(initials(who))}</span><div><h3 id="dr${c.i}h" tabindex="-1">${esc(who)}</h3>${who === v.to.email ? '' : `<p>${esc(v.to.email)}</p>`}</div><span class="kchip ${chip[1]}">${esc(chip[0])}</span></div>
<p class="dr-why">${esc(v.why)}</p>
<div class="dr-one"><div class="dr-msg"><div class="dr-subj">${limits.from ? `<p class="dr-from"><span>From</span> ${esc(limits.from)}</p>` : ''}<p><span>Subject</span> ${esc(v.subject)}</p></div>
<div class="dr-body"></div>
<div class="dr-edit" hidden><label for="dr${c.i}t">The words</label><textarea id="dr${c.i}t" aria-label="${esc('The words to ' + who)}" maxlength="${limits.max}"></textarea><p class="dr-small dr-room" hidden></p><div class="dr-ai"></div></div>
<p class="dr-small dr-mine" hidden>You changed the words. <button type="button" class="dr-link">Put the first draft back</button></p>
${v.button ? `<p class="dr-small">With it goes a “${esc(v.button)}” button with their own link${v.link ? `, and “${esc(v.link)}” under it` : ''}.</p>` : ''}
${q ? (v.quote.length > 500 ? `<details><summary>What they wrote goes under it</summary>${q}</details>` : `<div class="dr-small">What they wrote goes under it:${q}</div>`) : ''}${old ? `<div class="dr-small">What you had written, to copy from:<blockquote>${esc(old)}</blockquote></div>` : ''}</div>
<div class="dr-acts"><p class="dr-err" role="alert" tabindex="-1" hidden></p><button type="button" class="btn dr-send" aria-label="${esc('Send this message to ' + who)}">Send</button><button type="button" class="btn ghost dr-ed" aria-label="${esc('Edit the message to ' + who)}">Edit</button><button type="button" class="btn ghost dr-skip" aria-label="${esc('Skip the message to ' + who)}">Skip</button></div><a class="dr-link dr-rec" href="${esc(v.href)}" data-noscope="1" aria-label="${esc(k[2] + ': ' + who)}">${esc(k[2])}</a></div>`;
      const $ = (s) => c.el.querySelector(s), ta = $('textarea');
      c.$ = $; c.send = $('.dr-send'); c.ed = $('.dr-ed'); c.skip = $('.dr-skip'); c.who = who; c.ai = false;
      ta.value = c.text;
      ta.oninput = () => { c.text = ta.value; c.at = 0; keep(c.d, c.text); err(c, ''); words(c); };
      ta.onclick = (e) => { c.at = e.clientY - ta.getBoundingClientRect().top + ta.scrollTop; };   // the line they tapped (tall)
      $('.dr-mine button').onclick = () => { ta.value = c.d.body; ta.oninput(); (c.editing ? ta : c.ed).focus(); };
      c.send.onclick = () => track(send(c)); c.skip.onclick = () => track(skip(c)); c.ed.onclick = () => edit(c, !c.editing);
      if (c.editing) edit(c, true, true); else words(c);
    }
    function words(c) {
      const left = limits.max - c.text.length, room = c.$('.dr-room');
      c.$('.dr-body').textContent = c.text; c.$('.dr-mine').hidden = c.text === c.d.body || !!c.over;
      room.hidden = left > 400; room.textContent = left > 0 ? `Room for ${left} more character${left === 1 ? '' : 's'}.` : 'That’s as long as it can be.';
    }
    function edit(c, on, still) {
      c.editing = on; c.$('.dr-edit').hidden = !on; c.$('.dr-body').hidden = on; words(c);
      c.ed.textContent = on ? 'Done editing' : 'Edit'; c.ed.setAttribute('aria-label', (on ? 'Done editing the message to ' : 'Edit the message to ') + c.who);
      if (!on) { if (!still) c.ed.focus(); return; }
      const ta = c.$('textarea');
      c.at = 0; tall(c);
      if (!still) { ta.setSelectionRange(0, 0); ta.focus({ preventScroll: true }); ta.scrollIntoView({ block: 'nearest' }); }   // from the middle of a long message, the box comes to them, at its first words
      if (!c.ai) warmer(c);
    }
    // The box is as high as its words, and never higher than there is room for: with the keyboard up, that is over the
    // buttons. The line they tapped to bring the keyboard up is then still in sight
    function tall(c) {
      const ta = c.$('textarea'), h = box.clientHeight;
      const room = d.classList.contains('dr-kb') ? Math.max(40, h - 24 - (h > 160 ? c.$('.dr-acts').offsetHeight : 0)) : Math.round(root.clientHeight * .55);
      ta.style.height = ''; ta.style.height = Math.min(ta.scrollHeight + 4, room) + 'px';
      if (document.activeElement !== ta) return;
      if (c.at > ta.scrollTop + ta.clientHeight - 30) ta.scrollTop = c.at - ta.clientHeight / 2;
      ta.scrollIntoView({ block: 'nearest' });
    }
    function warmer(c) {
      const row = c.$('.dr-ai'); c.ai = true;
      aiKit().then((kit) => {
        if (!row.isConnected) return;
        row.innerHTML = '';
        // Send, Done editing and Skip wait while it writes; it goes into the box, and only Send sends it
        kit.pill(row, { req: (path, method, body) => ask(method, path, body), ta: c.$('textarea'), go: [c.send, c.ed, c.skip], after: row, label: 'Write it warmer', hint: 'AI help · about 1¢',
          payload: () => ({ kind: 'warmer', draft: c.d.kind }), writing: () => 'Writing it warmer, from the words in the box…' });
      }, () => {
        if (!row.isConnected) return;
        row.innerHTML = '<span class="dr-small">Write it warmer didn’t load.</span> <button type="button" class="dr-link">Try again</button>';
        row.querySelector('button').onclick = () => warmer(c);
      });
    }
    /** Is the focus this card's to move? Not when they have gone on to another one while it worked. */
    const mine = (c) => { const a = document.activeElement; return !a || a === document.body || a === d || c.el.contains(a); };
    function err(c, text) { const e = c.$('.dr-err'); e.textContent = text; e.hidden = !text; }
    function busy(c, on, label) { [c.send, c.ed, c.skip, c.$('textarea')].forEach((b) => { b.disabled = on; }); c.busy = on; if (label) c.send.textContent = on ? label : 'Send'; }
    /** It's dealt with: what happened takes the buttons' place, and the words stay as they were. */
    function over(c, tone, text, undo) {
      const here = mine(c), row = c.$('.dr-acts');
      c.el.style.minHeight = c.el.offsetHeight + 'px'; row.style.minHeight = row.offsetHeight + 'px';   // the card keeps its height, whatever leaves it
      c.over = true; if (c.editing) edit(c, false, true); words(c);
      row.innerHTML = `<div class="dr-done ${tone}" tabindex="-1"><span>${esc(text)}</span>${undo ? '<button type="button" class="dr-link">Undo</button>' : ''}</div>`; c.$('.dr-rec').remove();
      const now = c.$('.dr-done');
      if (undo) now.querySelector('button').onclick = (e) => track(undo(e.currentTarget));
      if (here) now.focus({ preventScroll: true });   // read out, and never the next one's Send
      count(true);
    }
    async function send(c) {
      if (c.busy || c.over) return;
      const body = c.text.trim();
      if (!body) { err(c, 'The message is empty. Write something first, or press Skip.'); return; }
      busy(c, true, 'Sending…'); err(c, '');
      const r = await ask('POST', '/sales/drafts/send', { key: c.d.key, body, to: c.d.to.email, subject: c.d.subject }), b = r.body, code = String(b.error || ''), sent = r.ok && !!(b.data && b.data.sent);
      // No answer, or one that isn't the app's own, can come after the email went. Only the app says "sent" or "not sent"
      const lost = !r.status || (r.ok ? !sent : r.status >= 500 && (!code || code === 'server_error'));
      const settled = sent || code === 'stopped' || code === 'already_sent' || code === 'may_have_gone', away = closed || !c.el.isConnected;
      if (settled) keep(c.d, c.d.body);
      if (settled || lost) changed = true;
      const text = lost ? `We didn’t hear back, so we can’t tell if it went. ${away ? 'If it’s still in the list, press Send again: it won’t go twice.' : 'Press Send again: if it did go, it won’t go twice.'}`
        : sent ? (b.data.saved ? `Sent to ${b.data.to}. It’s on their record.` : b.message || 'Sent.') : said(r, 'That didn’t go out. Try again in a moment.');
      if (closed) { o.toast(`${c.who}: ${text}`, !sent); if (settled || lost) o.done(true); return; }   // they closed the list while it went
      const tone = sent ? 'good' : settled && code !== 'may_have_gone' ? '' : 'warn', moved = code === 'changed' && b.draft;
      if (moved && c.text !== c.d.body) theirs.set(moved.id, c.text);
      if (away) { if (moved) keep(c.d, c.d.body); told.push([tone, `${c.who}: ${text}`]); return; }   // or had it read again
      busy(c, false, 'Sending…');
      if (settled) over(c, tone, text);
      else if (moved) fresh(c, moved, text);
      else { err(c, text); if (mine(c)) c.$('.dr-err').focus({ preventScroll: true }); }
    }
    /** The record moved on: the new words, and what they had written beside them (theirs), since that may hold the old amount. */
    function fresh(c, now, text) {
      keep(c.d, c.d.body); c.d = now; c.text = now.body; c.editing = false; paint(c); err(c, text);
      c.$('h3').focus({ preventScroll: true });
    }
    async function skip(c) {
      if (c.busy || c.over) return;
      const wake = async (b) => {
        b.disabled = true;
        const r = await ask('POST', '/agency/needs-you/wake', { key: c.d.key });
        if (closed || !c.el.isConnected) return;
        if (!(r.ok && r.body.data)) { b.disabled = false; b.textContent = 'That didn’t save. Try again'; return; }
        c.over = false; paint(c); count(true); c.$('h3').focus({ preventScroll: true });
      };
      busy(c, true); err(c, '');
      const r = await ask('POST', '/agency/needs-you/snooze', { key: c.d.key, days: limits.days });
      const until = r.ok && r.body.data && r.body.data.until;
      if (until) changed = true;
      if (closed) { if (until) o.done(true); else o.toast(`${c.who}: that didn’t save, so it’s still here.`, true); return; }
      if (!c.el.isConnected) { if (!until) told.push(['warn', `${c.who}: that didn’t save, so it’s still here.`]); return; }
      busy(c, false);
      if (!until) { err(c, said(r, 'That didn’t save, so it’s still here. Try again in a moment.')); return; }
      over(c, '', `Skipped. It comes back ${dayWords(until)}, or sooner if something changes.`, wake);
    }

    d.showModal(); read();
  }
  window.ddsDrafts = { open };
})();
