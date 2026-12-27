// ── Builder list item 148: the pop-up's card, under the announcement bar's ────
// (and builder item 514's "Message us" button card, under the pop-up's: mountBubble below)
// One calm pop-up per site, off until switched on: a heading, a few words, the "Join
// our list" box or one or two buttons; when it shows (after some seconds, or a scroll);
// where (every page, the home page, or the pages picked); how long it stays away once
// closed; phones yes or no; optional dates. Every change saves itself through the
// editor's own settingsPut (PUT /settings { popup }), and shows on the site at the next
// publish. The server makes it safe again at publish (lib/popup.ts normalizePopup).
// Loaded on first use by presence.html (loadPopupCard); bump its ?v= there when this
// file changes.
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DEFAULT = { on: false, heading: '', text: '', action: 'signup', buttons: [{ label: '', url: '' }, { label: '', url: '' }], after: 'seconds', seconds: 8, scroll: 50, pages: 'all', picked: [], again: 'week', phones: true, from: '', until: '' };
  const BUILT_IN = [['home', 'Home'], ['offerings', 'Your offerings page'], ['about', 'About'], ['faq', 'Questions'], ['contact', 'Contact'], ['updates', 'Updates']];

  /** Draw the card into `host` and keep the saved setting in step with it.
   *  o: { popup, pages: [{slug,title}], offeringLabel, save(popup) → Promise, whisper(state), toast(msg,bad), changed(),
   *       day(box, save) → () => its day (presence-core.js cardDay: half a date is said, and the day it had stays) } */
  function mount(host, o) {
    if (!host || document.getElementById('popCard')) return null;
    const st = { ...DEFAULT, ...(o.popup && typeof o.popup === 'object' ? o.popup : {}) };
    st.buttons = [0, 1].map((i) => ({ label: (st.buttons && st.buttons[i] && st.buttons[i].label) || '', url: (st.buttons && st.buttons[i] && st.buttons[i].url) || '' }));
    st.picked = Array.isArray(st.picked) ? st.picked.slice() : [];
    const own = (o.pages || []).filter((p) => p && p.slug).map((p) => [`page:${p.slug}`, p.title || p.slug]);
    const builtIn = BUILT_IN.map(([k, l]) => [k, k === 'offerings' && o.offeringLabel ? `${o.offeringLabel} page` : l]);
    const card = document.createElement('div');
    card.id = 'popCard';
    card.style.marginTop = '22px';
    card.innerHTML = `<h5 class="rune">Pop-up</h5>
<div class="field">
  <label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="pop-on" style="width:auto;margin:0"> Show a pop-up on your website</label>
  <div class="hint">One calm card that shows once a visitor has been on the page a little while. It’s off until you switch it on.</div>
  <div id="pop-body">
    <label for="pop-heading" style="margin-top:12px">Heading</label>
    <input type="text" id="pop-heading" maxlength="80" placeholder="e.g. 10% off your first visit">
    <label for="pop-text" style="margin-top:10px">A few words (optional)</label>
    <textarea id="pop-text" maxlength="240" rows="2" placeholder="e.g. Join our list and we’ll send the code."></textarea>
    <fieldset style="border:0;padding:0;margin:12px 0 0"><legend style="font-weight:600;font-size:13px">In it</legend>
      <label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="radio" name="pop-action" value="signup" style="width:auto;margin:0"> The “Join our list” box</label>
      <label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="radio" name="pop-action" value="buttons" style="width:auto;margin:0"> One or two buttons</label>
    </fieldset>
    <div id="pop-buttons" style="margin-top:6px">${[0, 1].map((i) => `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
      <input type="text" id="pop-b${i}-label" maxlength="40" aria-label="Button ${i + 1} words" placeholder="Button ${i + 1}${i ? ' (optional)' : ''}, e.g. ${i ? 'Call us' : 'Book now'}" style="flex:1;min-width:140px">
      <input type="text" id="pop-b${i}-url" maxlength="300" aria-label="Button ${i + 1} link" placeholder="${i ? 'tel:5551234567' : '/contact/ or #form-quote'}" style="flex:1;min-width:160px"></div>`).join('')}
      <div class="hint">A link can be one of your pages (/contact/), a web address, a phone (tel:…), an email (mailto:…), or one of your forms: #form- and its name, as the Forms card shows it.</div>
    </div>
    <fieldset style="border:0;padding:0;margin:12px 0 0"><legend style="font-weight:600;font-size:13px">When it shows</legend>
      <label style="display:flex;gap:8px;align-items:center;font-weight:400;flex-wrap:wrap"><input type="radio" name="pop-after" value="seconds" style="width:auto;margin:0"> After <input type="number" id="pop-seconds" min="3" max="60" style="width:70px" aria-label="Seconds"> seconds on a page</label>
      <label style="display:flex;gap:8px;align-items:center;font-weight:400;flex-wrap:wrap"><input type="radio" name="pop-after" value="scroll" style="width:auto;margin:0"> Once they’ve scrolled <input type="number" id="pop-scroll" min="10" max="90" step="5" style="width:70px" aria-label="Percent of the page"> % down a page</label>
    </fieldset>
    <label for="pop-pages" style="margin-top:12px">Where</label>
    <select id="pop-pages"><option value="all">Every page</option><option value="home">The home page only</option><option value="pick">These pages…</option></select>
    <div id="pop-picked" style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px 14px">${[...builtIn, ...own].map(([k, l]) => `<label style="display:inline-flex;gap:6px;align-items:center;font-weight:400;font-size:13px"><input type="checkbox" value="${esc(k)}" style="width:auto;margin:0"> ${esc(l)}</label>`).join('')}</div>
    <label for="pop-again" style="margin-top:12px">Once someone closes it, not again for</label>
    <select id="pop-again"><option value="day">a day</option><option value="week">a week</option><option value="two_weeks">two weeks</option><option value="month">a month</option></select>
    <label style="display:flex;align-items:center;gap:8px;font-weight:400;margin-top:12px"><input type="checkbox" id="pop-phones" style="width:auto;margin:0"> Show it on phones too</label>
    <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap;align-items:center">
      <label for="pop-from" style="margin:0;font-size:12px">From</label><input type="date" id="pop-from">
      <label for="pop-until" style="margin:0;font-size:12px">Until</label><input type="date" id="pop-until">
    </div>
    <div class="hint">Dates are optional. It shows from your next publish; someone who joins your list never sees it again.</div>
  </div>
</div>`;
    host.appendChild(card);
    if (!host.ddsCaret) { host.ddsCaret = true; ['focusin', 'change'].forEach((e) => host.addEventListener(e, entered)); }
    const $ = (id) => card.querySelector('#' + id);
    const radios = (n) => [...card.querySelectorAll(`input[name="${n}"]`)];
    // fill
    $('pop-on').checked = !!st.on;
    $('pop-heading').value = st.heading || '';
    $('pop-text').value = st.text || '';
    radios('pop-action').forEach((r) => { r.checked = r.value === st.action; });
    [0, 1].forEach((i) => { $(`pop-b${i}-label`).value = st.buttons[i].label; $(`pop-b${i}-url`).value = st.buttons[i].url; });
    radios('pop-after').forEach((r) => { r.checked = r.value === st.after; });
    $('pop-seconds').value = st.seconds; $('pop-scroll').value = st.scroll;
    $('pop-pages').value = st.pages;
    card.querySelectorAll('#pop-picked input').forEach((c) => { c.checked = st.picked.includes(c.value); });
    $('pop-again').value = st.again;
    $('pop-phones').checked = st.phones !== false;
    $('pop-from').value = st.from || ''; $('pop-until').value = st.until || '';
    const [from, until] = ['pop-from', 'pop-until'].map((id) => (o.day ? o.day($(id), () => save()) : () => $(id).value));
    const read = () => ({
      on: $('pop-on').checked,
      heading: $('pop-heading').value.trim(),
      text: $('pop-text').value.trim(),
      action: (radios('pop-action').find((r) => r.checked) || {}).value || 'signup',
      buttons: [0, 1].map((i) => ({ label: $(`pop-b${i}-label`).value.trim(), url: $(`pop-b${i}-url`).value.trim() })).filter((b) => b.label || b.url),
      after: (radios('pop-after').find((r) => r.checked) || {}).value || 'seconds',
      seconds: Number($('pop-seconds').value) || 8,
      scroll: Number($('pop-scroll').value) || 50,
      pages: $('pop-pages').value,
      picked: [...card.querySelectorAll('#pop-picked input:checked')].map((c) => c.value),
      again: $('pop-again').value,
      phones: $('pop-phones').checked,
      from: from(),
      until: until(),
    });
    const show = () => {
      const v = read();
      $('pop-body').hidden = !v.on;
      $('pop-buttons').hidden = v.action !== 'buttons';
      $('pop-picked').hidden = v.pages !== 'pick';
    };
    // what an "on" pop-up still needs before it can show, said once, under the switch
    const missing = (v) => (!v.on ? '' : !v.heading ? 'Add a heading and it can show.' : v.action === 'buttons' && !v.buttons.some((b) => b.label && b.url) ? 'Give a button its words and a link and it can show.' : v.pages === 'pick' && !v.picked.length ? 'Pick at least one page, or it shows on every page.' : '');
    const say = document.createElement('div'); say.className = 'hint'; say.setAttribute('role', 'status'); say.id = 'pop-say';
    $('pop-body').before(say);
    let saved = JSON.stringify(read());
    const save = async () => {
      show();
      const v = read();
      say.textContent = missing(v);
      const sig = JSON.stringify(v);
      if (sig === saved) return;
      o.whisper && o.whisper('saving');
      try { await o.save(v); saved = sig; o.whisper && o.whisper('saved'); o.changed && o.changed(); }
      catch (err) { o.whisper && o.whisper('failed'); o.toast && o.toast((err && err.message) || 'That didn’t save. Try again in a moment.', true); }
    };
    card.addEventListener('change', save);
    show();
    say.textContent = missing(read());
    return card;
  }

  // ── Builder item 514: the "Message us" button's card, under the pop-up's ──
  // A round button at the bottom corner of every page that opens a short form; what's sent
  // lands in the Inbox. Off until switched on, and never a live chat. On a health practice's
  // site (item 555) the form asks for a call back instead. Saves itself through the editor's
  // settingsPut (PUT /settings { message_bubble }); lib/message_bubble.ts makes it safe at publish.
  const BUBBLE_LABELS = ['Message us', 'Ask a question', 'Get in touch'];   // lib/message_bubble.ts, the same three
  /** o: { bubble, health, save(bubble) → Promise, whisper(state), toast(msg,bad), changed() } */
  function mountBubble(host, o) {
    if (!host || document.getElementById('muCard')) return null;
    const st = o.bubble && typeof o.bubble === 'object' ? o.bubble : {};
    const card = document.createElement('div');
    card.id = 'muCard';
    card.style.marginTop = '22px';
    card.innerHTML = `<h5 class="rune">“Message us” button</h5>
<div class="field">
  <label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="mu-on" style="width:auto;margin:0"> Show a “Message us” button on your website</label>
  <div class="hint" id="mu-says"></div>
  <div id="mu-body">
    <label for="mu-label" style="margin-top:12px">The button says</label>
    <select id="mu-label">${BUBBLE_LABELS.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}</select>
    <div class="hint">It sits at the bottom corner of every page but Contact, which has its form already. It shows from your next publish.</div>
  </div>
</div>`;
    host.appendChild(card);
    const $ = (id) => card.querySelector('#' + id);
    $('mu-says').textContent = o.health
      ? 'A small button that opens a short form asking for a call back: a name, a phone and the best time to call. As your site is a health practice’s, it asks for no medical details. What’s sent lands in your Inbox. It’s not a live chat.'
      : 'A small button that opens a short form: a name, an email or phone, and a message. What’s sent lands in your Inbox, and you reply when you can. It’s not a live chat.';
    $('mu-on').checked = st.on === true;
    $('mu-label').value = BUBBLE_LABELS.includes(st.label) ? st.label : BUBBLE_LABELS[0];
    const read = () => ($('mu-on').checked ? { on: true, label: $('mu-label').value } : null);
    const show = () => { $('mu-body').hidden = !$('mu-on').checked; };
    let saved = JSON.stringify(read());
    const save = async () => {
      show();
      const v = read(), sig = JSON.stringify(v);
      if (sig === saved) return;
      o.whisper && o.whisper('saving');
      try { await o.save(v); saved = sig; o.whisper && o.whisper('saved'); o.changed && o.changed(); }
      catch (err) { o.whisper && o.whisper('failed'); o.toast && o.toast((err && err.message) || 'That didn’t save. Try again in a moment.', true); }
    };
    card.addEventListener('change', save);
    show();
    return card;
  }

  // ── Builder item 1033: these cards and the announcement bar's are drawn again as an Undo lands, or a save from before it ──
  // The keyboard can be in one of them by then. Its box in the new card gets the keyboard back, and what was typed there since
  // it was entered or last changed; that is saved as the box is left, like the rest. Called before, answers what to do after.
  const BOXES = 'input,select,textarea', TYPED = /^(text|url|number|textarea)$/;   // a day saves itself as it is typed
  function caret(host) {
    const at = document.activeElement, card = at && host && host.contains(at) && at.closest('#annCard,#popCard,#muCard');
    if (!card || !at.matches(BOXES)) return () => {};
    const id = card.id, i = [...card.querySelectorAll(BOXES)].indexOf(at), words = at.value;
    const typed = TYPED.test(at.type) && at.ddsWas !== undefined && words !== at.ddsWas;
    let a = null, b = null; try { a = at.selectionStart; b = at.selectionEnd; } catch (_) { /* a kind of box without a caret to read */ }
    if (typed) at.value = at.ddsWas;   // taken off the page with words in it, a box tells its card to save them, and the rest of that card
    return () => {
      const now = document.getElementById(id), n = now && now.querySelectorAll(BOXES)[i]; if (!n) return;
      n.focus({ preventScroll: true });
      if (typed) {
        n.ddsWas = n.value; n.value = words;
        // a script put them there, so with nothing more typed the browser says nothing as the box is left
        n.addEventListener('blur', () => { if (n.value !== n.ddsWas) n.dispatchEvent(new Event('change', { bubbles: true })); }, { once: true });
      }
      if (a !== null) try { n.setSelectionRange(a, b); } catch (_) { /* as above */ }
    };
  }
  const entered = (e) => { if (e.target.matches && e.target.matches(BOXES)) e.target.ddsWas = e.target.value; };

  window.DDSPopupCard = { mount, mountBubble, caret };
})();
