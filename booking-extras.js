// ── Builder list item 149: two cards in the Bookings view, under "Your hours" ──
// "Your own calendar": the owner pastes their Google, Outlook or Apple calendar's private
// address and the times it shows them busy are kept off their booking page (the server
// reads the address before it keeps it, and says plainly when it can't). "Changes and
// cancellations": whether customers may move or cancel a booking themselves from their
// emails, up to the notice a new booking needs; on unless switched off. Both save through
// the Bookings view's own PUT /bookings/settings, with a body of just what changed.
// Builder item 312: a third card, "Deposits": a service can ask for a deposit when someone
// books, paid straight into the business's own Stripe account. The card says why deposits
// aren't available yet (Stripe Connect not switched on, or the business's Stripe not connected
// or not finished), or connects it (Stripe's own pages, then back here), or shows the account.
// Builder item 893: "Past appointments", each with They came and No-show (past()).
// Builder items 544 and 969: a booking added or moved by hand, and each press on Bookings changing
// its own row (put, at the end).
// Loaded on first use by presence.html (loadBookingExtras); bump its ?v= there when this
// file changes.
(function () {
  const SAY_ERROR = {
    gone: 'We can’t read your calendar any more: its address may have been reset. Paste the new one.',
    unreachable: 'Your calendar didn’t answer when we last tried. Times aren’t checked against it until it does.',
    not_calendar: 'That address opens a web page, not a calendar. Paste the private address in iCal format.',
    too_big: 'Your calendar takes too long to read. A calendar with just your appointments works best.',
  };
  function ago(iso) {
    const ms = Date.now() - Date.parse(iso || '');
    if (!Number.isFinite(ms)) return '';
    const min = Math.round(ms / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24);
    return `${d} day${d === 1 ? '' : 's'} ago`;
  }
  /** One line on how the calendar stands. */
  function calendarLine(c) {
    if (!c || !c.on) return 'Not connected. Bookings only avoid each other and your hours.';
    if (c.ok === false) return SAY_ERROR[c.error] || SAY_ERROR.unreachable;
    const n = Number(c.busy) || 0;
    return `Connected to ${c.host || 'your calendar'}. ${n ? `${n} busy time${n === 1 ? '' : 's'} ahead ${n === 1 ? 'is' : 'are'} kept off your booking page.` : 'Nothing ahead is marked busy.'}${c.read_at ? ` Checked ${ago(c.read_at)}.` : ''}`;
  }
  function noticeWords(hours) {
    const h = Number(hours) || 0;
    if (!h) return 'Up until the time of the booking.';
    return `Up to ${h} hour${h === 1 ? '' : 's'} before, the same notice a new booking needs (your “Least notice”).`;
  }

  /** Builder item 312: one line on where deposits stand. */
  function depositsLine(d) {
    if (!d) return '';
    if (!d.on) return d.say || 'Deposits aren’t available yet.';
    const a = d.account || {};
    return `Connected${a.business_name ? ` to ${a.business_name}` : ''}. A deposit goes straight to your own Stripe account, and Stripe pays it out to your bank.${a.payouts_enabled === false ? ' Stripe hasn’t switched on payouts to your bank yet: look in your Stripe for what it needs.' : ''}${a.test ? ' This is a Stripe test account: no real money moves.' : ''}`;
  }

  /** The "Deposits" card (builder item 312). o.call(method, path, body) → Promise is the page's api(). */
  function depositsCard(o, start) {
    let d = start;
    const c = o.card('Deposits', 'Ask for a deposit when someone books a service. It’s paid straight into your business’s own Stripe account: Studio OS never holds it. Set the amount on each service below.');
    c.id = 'bkDeposits';
    const body = document.createElement('div');
    body.innerHTML = `<p class="hint" id="bkDepSay" role="status" style="margin:0 0 10px"></p>
<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
  <button type="button" id="bkDepGo" style="padding:8px 16px;border:none;border-radius:999px;background:var(--plum,#5b3fa0);color:var(--fill-ink,#fff);font:inherit;cursor:pointer"></button>
  <button type="button" id="bkDepCheck" style="padding:7px 14px;border:1px solid var(--line,#ddd);border-radius:999px;background:var(--sheet,#fff);font:inherit;font-size:13px;cursor:pointer">Check again</button>
  <a id="bkDepOpen" href="https://dashboard.stripe.com/" target="_blank" rel="noopener" style="font-size:13px;font-weight:600">Open your Stripe</a>
  <button type="button" id="bkDepOff" style="padding:7px 14px;border:1px solid var(--line,#ddd);border-radius:999px;background:var(--sheet,#fff);font:inherit;font-size:13px;cursor:pointer">Disconnect</button>
</div>`;
    c.appendChild(body);
    const say = body.querySelector('#bkDepSay'), go = body.querySelector('#bkDepGo'), check = body.querySelector('#bkDepCheck'), open = body.querySelector('#bkDepOpen'), off = body.querySelector('#bkDepOff');
    const paint = () => {
      say.textContent = depositsLine(d);
      const why = d && !d.on ? d.why : null;
      go.hidden = !(why === 'not_connected' || why === 'unfinished' || why === 'disconnected');
      go.textContent = why === 'unfinished' ? 'Finish with Stripe' : 'Connect your Stripe';
      check.hidden = why !== 'unfinished';
      open.hidden = !(d && d.on);
      off.hidden = !(d && d.account && !d.account.disconnected && (d.on || why === 'unfinished'));
    };
    paint();
    const busy = (b) => { go.disabled = check.disabled = off.disabled = b; };
    go.addEventListener('click', async () => {
      busy(true); const was = go.textContent; go.textContent = 'Opening Stripe…';
      try {
        const r = await o.call('POST', '/bookings/stripe/connect');
        const url = r && r.data && r.data.url;
        if (!/^https:\/\//.test(String(url || ''))) throw new Error('Stripe didn’t answer just now, so nothing was changed. Please try again in a minute.');
        location.assign(url);
      } catch (err) { busy(false); go.textContent = was; say.textContent = o.nice(err); }
    });
    const refresh = async () => {
      busy(true);
      try { const r = await o.call('POST', '/bookings/stripe/refresh'); d = (r && r.data) || d; o.changed(d); }
      catch (err) { o.toast(o.nice(err), true); }
      busy(false); paint();
    };
    check.addEventListener('click', refresh);
    off.addEventListener('click', async () => {
      if (!(await o.ask('Stop taking deposits with this Stripe account? Your Stripe account stays yours, as it is, and deposits already paid stay paid. New bookings come in without a deposit.', { ok: 'Disconnect', danger: true }))) return;
      busy(true);
      try { const r = await o.call('POST', '/bookings/stripe/disconnect'); d = (r && r.data) || d; o.changed(d); o.toast('Disconnected. New bookings come in without a deposit.'); }
      catch (err) { o.toast(o.nice(err), true); }
      busy(false); paint();
    });
    // back from Stripe's own pages: read the account again, and take the mark off the address
    const q = new URLSearchParams(location.search);
    const back = q.get('stripe');
    if (back) {
      q.delete('stripe');
      try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch (_) { /* the page still works */ }
      if (back === 'again') say.textContent = 'Stripe’s page timed out before you finished. Press the button to carry on where you left off.';
      else refresh();
    }
    return c;
  }

  /** Draw the cards after `after` (the "Your hours" card) and return them.
   *  o: { settings, save(body) → Promise, card(title, sub) → element, toast(msg, bad), nice(err),
   *       call(method, path, body) → Promise, ask(question, opts) → Promise<boolean>, changed(deposits) } */
  function mount(after, o) {
    if (!after || !after.parentNode) return [];
    const s = o.settings || {};
    let cal = s.calendar || { on: false };

    // ── your own calendar ──
    const c1 = o.card('Your own calendar', 'Keep the times you’re busy in Google, Outlook or Apple Calendar off your booking page. We only read when you’re busy, never what the event is.');
    c1.id = 'bkCalendar';
    const body = document.createElement('div');
    body.innerHTML = `<p class="hint" id="bkCalSay" role="status" style="margin:0 0 10px"></p>
<label for="bkCalUrl" style="display:block;font-size:13px;font-weight:600;margin-bottom:4px">Your calendar’s private address</label>
<input type="url" id="bkCalUrl" autocomplete="off" spellcheck="false" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" style="width:100%;padding:8px 10px;border:1px solid var(--line,#ddd);border-radius:8px;font:inherit;box-sizing:border-box">
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
  <button type="button" id="bkCalSave" style="padding:8px 16px;border:none;border-radius:999px;background:var(--plum,#5b3fa0);color:var(--fill-ink,#fff);font:inherit;cursor:pointer">Connect</button>
  <button type="button" id="bkCalOff" style="padding:7px 14px;border:1px solid var(--line,#ddd);border-radius:999px;background:var(--sheet,#fff);font:inherit;font-size:13px;cursor:pointer">Disconnect</button>
</div>
<details style="margin-top:12px"><summary style="cursor:pointer;font-size:13px;font-weight:600">Where do I find it?</summary>
<ul style="margin:8px 0 0;padding-left:18px;font-size:13px;display:grid;gap:6px">
  <li><b>Google Calendar</b> (on a computer): Settings, then your calendar under “Settings for my calendars”, then Integrate calendar. Copy “Secret address in iCal format”.</li>
  <li><b>Outlook</b>: Settings, Calendar, Shared calendars, Publish a calendar. Pick your calendar and “Can view when I’m busy”, press Publish, and copy the ICS link.</li>
  <li><b>Apple (iCloud)</b>: on icloud.com, open Calendar, press the share button beside your calendar, turn on Public Calendar and copy the link. Anyone with that link can see the calendar, so keep it to yourself.</li>
</ul></details>`;
    c1.appendChild(body);
    const say = body.querySelector('#bkCalSay'), url = body.querySelector('#bkCalUrl'), connect = body.querySelector('#bkCalSave'), off = body.querySelector('#bkCalOff');
    const paint = () => {
      say.textContent = calendarLine(cal);
      say.style.color = cal && cal.on && cal.ok === false ? 'var(--clay,#b42318)' : '';
      off.hidden = !(cal && cal.on);
      connect.textContent = cal && cal.on ? 'Use this address instead' : 'Connect';
      url.placeholder = cal && cal.on ? 'Paste a new address to change it' : 'https://calendar.google.com/calendar/ical/…/basic.ics';
    };
    paint();
    const saveCalendar = async (value) => {
      connect.disabled = off.disabled = true;
      const was = connect.textContent;
      if (value) { connect.textContent = 'Reading your calendar…'; say.textContent = ''; }
      try {
        const r = await o.save({ calendar_url: value });
        cal = (r && r.data && r.data.calendar) || { on: !!value };
        url.value = '';
        o.toast(value ? 'Your calendar is connected.' : 'Your calendar is disconnected.');
      } catch (err) {
        say.textContent = o.nice(err);
        say.style.color = 'var(--clay,#b42318)';
        connect.disabled = off.disabled = false;
        connect.textContent = was;
        return;
      }
      connect.disabled = off.disabled = false;
      paint();
    };
    connect.addEventListener('click', () => {
      const v = url.value.trim();
      if (!v) { say.textContent = 'Paste your calendar’s private address first.'; url.focus(); return; }
      saveCalendar(v);
    });
    url.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); connect.click(); } });
    off.addEventListener('click', () => saveCalendar(''));

    // ── changes and cancellations ──
    const c2 = o.card('Changes and cancellations', '');
    c2.id = 'bkChanges';
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600';
    // builder item 648: a switch, as item 371's on/off settings above it are (presence-core.js bk-switch)
    row.innerHTML = '<input type="checkbox" id="bkSelfManage" class="bk-switch" role="switch"> <span>Let customers pick another time or cancel from their booking emails</span>';
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.style.margin = '8px 0 0';
    hint.textContent = `${noticeWords(s.lead_time_hours)} You’re told straight away, and a canceled time is free for others again.`;
    c2.append(row, hint);
    const box = row.querySelector('input');
    box.checked = s.self_manage !== false;
    box.addEventListener('change', async () => {
      const want = box.checked;
      try {
        await o.save({ self_manage: want });
        o.toast(want ? 'Customers can change or cancel from their emails.' : 'Customers will reply to their email to change a booking.');
      } catch (err) { box.checked = !want; o.toast(o.nice(err), true); }
    });

    // builder item 494: ask for a review the day after a booking, with one reminder, email only
    const c4 = o.card('Reviews after a booking', '');
    c4.id = 'bkReviewAsksCard';
    const rrow = document.createElement('label');
    rrow.style.cssText = row.style.cssText;
    rrow.innerHTML = '<input type="checkbox" id="bkReviewAsks" class="bk-switch" role="switch"> <span>Ask for a review the day after a booking</span>';   // item 648
    const rhint = document.createElement('p');
    rhint.className = 'hint';
    rhint.style.margin = '8px 0 0';
    // builder item 893: a booking nobody marked is asked too, as item 730 decided; most owners won't mark every visit
    rhint.textContent = 'One email the day after each confirmed booking, even when you haven’t said how it went, and one reminder three days later if they haven’t opened it. No-show stops both. Each customer is asked once a month at most. Email only.';
    c4.append(rrow, rhint);
    const rbox = rrow.querySelector('input');
    rbox.checked = s.review_asks === true;
    rbox.addEventListener('change', async () => {
      const want = rbox.checked;
      try {
        await o.save({ review_asks: want });
        const line = document.getElementById('bkPastAsks'); if (line) line.hidden = !want;   // builder item 893: Past appointments says so too
        o.toast(want ? 'Customers will be asked for a review the day after their booking.' : 'No more review emails after bookings.');
      } catch (err) { rbox.checked = !want; o.toast(o.nice(err), true); }
    });

    // builder item 312: deposits (an older page that passes no call() gets the first two cards only)
    const c3 = s.deposits && typeof o.call === 'function' ? depositsCard(o, s.deposits) : null;
    after.after(...[c1, c2, c4, c3].filter(Boolean));
    return [c1, c2, c4, c3].filter(Boolean);
  }

  // ── Builder item 893: Past appointments, and how each one went ──
  // The server has kept "they came" and "no-show" since bookings began, and no page had a button for either, so a
  // booking that had been stayed Confirmed for good. Here is the list, newest first, a page at a time. Both answers
  // stay on the row, the one that was said pressed in, so a press moves nothing: not the list, not the keyboard. The
  // other one can be pressed at any time. The customer hears nothing; the toast is what a screen reader reads out.
  const PAST_CSS = '#bkPast:focus{outline:none}#bkPast ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}'
    + '#bkPast li{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 14px;border:1px solid var(--line,#eee);border-radius:10px}'
    + '#bkPast li:focus-visible{outline:2px solid var(--plum,#5b3fa0);outline-offset:2px}'
    + '#bkPast .bk-went{display:flex;gap:8px;flex-wrap:wrap}'
    + '#bkPast .bk-went button{min-height:44px;min-width:128px;padding:7px 14px;border:1px solid var(--line,#ddd);border-radius:999px;background:var(--sheet,#fff);color:inherit;font:inherit;font-size:13px;cursor:pointer}'
    + '#bkPast .bk-went button[aria-pressed=true]{font-weight:600;border-color:currentColor;background:var(--sage-soft,#dcfce7);color:var(--sage,#166534)}'
    + '#bkPast .bk-went button[data-how=no_show][aria-pressed=true]{background:var(--dds-warn-soft,#fef3c7);color:var(--dds-warn,#92400e)}'
    + "#bkPast .bk-went button[aria-pressed=true]::before{content:'✓ '}"
    + '#bkPast .bk-went button[aria-disabled=true]{opacity:.6;cursor:progress}'
    + '#bkPast .bk-pill:empty{display:none}#bkPast .bk-pill{font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;background:color-mix(in srgb,var(--ink,#1b1525) 8%,transparent);color:var(--soft,#555)}'
    + '#bkPast .bk-more{min-height:44px;margin-top:10px;padding:7px 16px;border:1px solid var(--line,#ddd);border-radius:999px;background:var(--sheet,#fff);color:inherit;font:inherit;font-size:13px;cursor:pointer}';
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const HOW = [['complete', 'completed', 'They came'], ['no_show', 'no_show', 'No-show']];

  /** One past booking. o.info(a) draws who and what, as the list above does; o.when(slot) says the day. */
  function pastRow(first, o) {
    let a = first, busy = false, info = mk('div');
    const li = mk('li'), went = mk('div', 'bk-went'), pill = mk('span', 'bk-pill');
    li.tabIndex = -1;
    li.append(info, pill, went);
    const buttons = HOW.map(([how, status, words]) => {
      const b = mk('button', '', words); b.type = 'button'; b.dataset.how = how;
      b.setAttribute('aria-label', `${words}: ${a.customer_name || 'this customer'}, ${a.type_name}, ${o.when(a.slot_start_local)}`);
      b.addEventListener('click', () => press(how, status));
      return b;
    });
    went.append(...buttons);
    const paint = () => {   // the two buttons are never drawn again, so the one that was pressed keeps the keyboard
      const fresh = o.info(a); info.replaceWith(fresh); info = fresh;
      pill.textContent = a.status === 'pending' ? 'Never confirmed' : a.status === 'canceled' ? 'Canceled' : '';
      pill.hidden = !pill.textContent;
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(a.status === HOW[i][1])));
      if (a.status !== 'canceled') return;
      const at = document.activeElement, mine = !!at && (at.contains(went) || went.contains(at));   // a tap in Safari leaves the focus on what is around the row
      went.remove(); if (mine) li.focus({ preventScroll: true });   // nothing to say of a canceled one
    };
    const send = (how) => o.call('POST', `/bookings/appointments/${a.id}/${how}`, { was: a.status });
    async function press(how, status) {
      if (busy || a.status === status) return;   // a second press, or what it says already
      busy = true; buttons.forEach((b) => b.setAttribute('aria-disabled', 'true'));
      try {
        // no answer at all: the press may have landed, and sent again it does the same, so the row ends up saying what is true
        const r = await send(how).catch((err) => { if (err && err.dropped) return send(how); throw err; });
        const d = (r && r.data) || {};
        a = d.appointment || { ...a, status };
        o.toast(d.message || 'Saved.');
      } catch (err) {
        const now = err && err.body && err.body.data && err.body.data.appointment;   // someone else said it meanwhile: the row shows it
        if (now) a = now;
        o.toast(err && err.dropped ? 'We couldn’t tell whether that saved. Check your connection and press it again.' : o.nice(err), true);
      }
      busy = false; buttons.forEach((b) => b.removeAttribute('aria-disabled'));
      paint();
    }
    paint();
    return li;
  }

  /** Fill the "Past appointments" card, hidden until its list is in. o: { call(method, path, body), info(a) → element,
   *  when(slot) → words, toast(msg, bad), nice(err), asks: whether customers are asked for a review the day after }. */
  function past(card, o) {
    if (!document.getElementById('bkPastCss')) { const st = document.createElement('style'); st.id = 'bkPastCss'; st.textContent = PAST_CSS; document.head.appendChild(st); }
    const asks = mk('p', 'hint', 'Reviews after a booking is on: each customer is asked for a review the day after, unless you press No-show first.');
    asks.id = 'bkPastAsks'; asks.style.margin = '0 0 12px'; asks.hidden = !o.asks;
    const list = mk('ul'), say = mk('p', 'hint', ''), more = mk('button', 'bk-more', 'Show older');
    list.setAttribute('role', 'list'); say.style.margin = '0'; say.setAttribute('role', 'status'); more.type = 'button'; more.hidden = true;
    card.append(asks, list, say, more);
    let next = '', reading = false;
    const read = async (pressed) => {
      if (reading) return;
      reading = true; if (pressed) say.textContent = 'Loading…';
      try {
        const r = await o.call('GET', '/bookings/appointments?scope=past' + (next ? '&from=' + encodeURIComponent(next) : ''));
        const d = (r && r.data) || {};
        if (d.scope !== 'past' || !Array.isArray(d.appointments)) throw new Error('We couldn’t read your past appointments just now. Try again in a moment.');
        const rows = d.appointments.map((a) => pastRow(a, o));
        list.append(...rows);
        next = d.next || ''; more.textContent = 'Show older'; more.hidden = !next;
        say.textContent = list.firstChild ? '' : 'None yet. Once a booking’s time has come, say here how it went.';
        if (pressed) (rows[0] || card).focus({ preventScroll: true });   // the keyboard goes on from the first one just added
      } catch (err) { say.textContent = o.nice(err); more.textContent = 'Try again'; more.hidden = false; }
      reading = false; card.hidden = false;
    };
    more.addEventListener('click', () => read(true));
    return read(false);
  }

  // ── Builder item 544: the owner adds a booking (one taken by phone) and moves one ──
  // The diary offered times already taken by phone, and moving a booking meant cancelling it and
  // asking the customer to book again. Any time may be chosen, inside the online hours or not; the
  // server refuses one on top of another booking or a busy time on the owner's calendar. The looks
  // are the #bookingsWrap .bk-* classes in presence.css. (Here since item 969, not in presence-core.js: only Bookings needs them.)
  function dayTime(slot) {
    const box = el("div", "bk-when");
    const d = el("input", "bk-fld bk-day"); d.type = "date"; d.setAttribute("aria-label", "Day");
    const t = el("input", "bk-fld bk-time"); t.type = "time"; t.step = "300"; t.setAttribute("aria-label", "Time");
    if (slot) { d.value = String(slot).slice(0, 10); t.value = String(slot).slice(11, 16); }
    box.append(d, t);
    return { box, value: () => (d.value && t.value ? d.value + "T" + t.value : ""), focus: () => d.focus() };
  }
  // The services to pick from, the one that was picked kept
  function pickFrom(pick) {
    const was = pick.value;
    pick.replaceChildren(...BK.types.map((t) => { const o = el("option", null, t.name + " · " + (t.duration_min || 30) + " min"); o.value = t.id; o.selected = t.id === was; return o; }));
    return pick;
  }
  const clock = () => (BK.settings && BK.settings.clock) || {};   // builder item 998: the business's, as Business details has it
  function addBox() {
    const add = el("button", "bk-add-booking", "＋ Add a booking"); add.type = "button"; add.setAttribute("aria-expanded", "false");
    const holder = el("div");
    const close = () => { holder.innerHTML = ""; add.textContent = "＋ Add a booking"; add.setAttribute("aria-expanded", "false"); };
    add.addEventListener("click", () => {
      if (holder.firstChild) { close(); return; }
      add.textContent = "Close"; add.setAttribute("aria-expanded", "true");
      const f = el("form", "bk-new-booking"); f.noValidate = true;
      const lab = (words, input) => { const l = el("label", "bk-lab"); l.append(el("span", null, words), input); return l; };
      const type = pickFrom(el("select", "bk-fld bk-type"));
      const when = dayTime("");
      const name = el("input", "bk-fld bk-name"); name.autocomplete = "off"; name.maxLength = 120;
      const email = el("input", "bk-fld bk-email"); email.type = "email"; email.maxLength = 254;
      const phone = el("input", "bk-fld bk-phone"); phone.type = "tel"; phone.maxLength = 40;
      const note = el("input", "bk-fld bk-new-note"); note.maxLength = 1000;
      const tellRow = el("label", "bk-tellrow");
      const tell = el("input", "bk-tell"); tell.type = "checkbox"; tell.checked = true;
      tellRow.append(tell, el("span", null, "Email them a confirmation, when there is an email"));
      const say = el("p", "hint bk-say"); say.setAttribute("role", "status");
      const save = el("button", "bk-btn bk-btn-go", "Add booking"); save.type = "submit";
      const whenLab = el("div", "bk-lab"); whenLab.append(el("span", null, "Day and time" + (clock().words ? ", " + clock().words : "")), when.box);
      // builder item 828: a health practice's bookings keep no note (item 555), so its form asks for none
      const health = !!(BK.settings && BK.settings.health_practice);
      f.append(lab("Service", type), whenLab, lab("Customer’s name", name), lab("Email (optional)", email), lab("Phone (optional)", phone), ...(health ? [] : [lab("Note (optional)", note)]), tellRow, say, save);
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const slot = when.value();
        if (!slot) { say.textContent = "Choose a day and a time."; when.focus(); return; }
        if (!name.value.trim()) { say.textContent = "Add the customer’s name."; name.focus(); return; }
        save.disabled = true; say.textContent = "";
        try {
          const r = await api("POST", "/bookings/appointments", { type_id: type.value, slot, clock: clock().zone, name: name.value.trim(), email: email.value.trim(), phone: phone.value.trim(), ...(health ? {} : { note: note.value.trim() }), tell: tell.checked });
          toast(r && r.data && r.data.told ? "Booking added. They’ve been emailed a confirmation." : "Booking added. The time is no longer offered online.");
          close(); bkLand(add); bkPut("appt", bkGiven(r));
        } catch (err) { say.textContent = nice(err); save.disabled = false; }
      });
      holder.appendChild(f); type.focus();
    });
    const box = el("div"); box.id = "bkAddBox"; box.append(add, holder); return box;
  }
  function moveForm(a, row) {
    const f = el("form", "bk-move"); f.noValidate = true;
    // builder item 998: the business's clock, said beside the time. A booking made on another one shows its same moment on this one, and how it was booked
    const c = clock(), odd = a.clock && c.words && a.clock !== c.words, was = a.slot_start_local || a.when;
    const when = dayTime(odd ? new Date(a.slot_start).toLocaleString("sv", { timeZone: c.zone }).replace(" ", "T") : was);
    const hasMail = !!String(a.customer_email || "").trim();
    const tellRow = el("label", "bk-tellrow");
    const tell = el("input", "bk-tell"); tell.type = "checkbox"; tell.checked = hasMail; tell.disabled = !hasMail;
    tellRow.append(tell, el("span", null, hasMail ? "Email them the new time" : "They left no email, so let them know yourself"));
    const say = el("p", "hint bk-say"); say.setAttribute("role", "status");
    const acts = el("div", "bk-acts");
    const save = el("button", "bk-btn bk-btn-go", "Move booking"); save.type = "submit";
    const keep = el("button", "bk-btn bk-btn-tap", "Keep the time"); keep.type = "button";
    acts.append(save, keep);
    f.append(when.box, ...(c.words ? [el("p", "hint bk-whose", c.words + "." + (odd ? " It was booked as " + bkWhenLabel(was) + " " + a.clock + "." : ""))] : []), tellRow, say, acts);
    keep.addEventListener("click", () => { f.remove(); const b = row.querySelector(".bk-move-btn"); if (b) b.focus(); });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const slot = when.value();
      if (!slot) { say.textContent = "Choose a day and a time."; when.focus(); return; }
      save.disabled = true; say.textContent = "";
      try {
        const r = await api("POST", "/bookings/appointments/" + a.id + "/move", { slot, clock: clock().zone, tell: tell.checked });
        toast("Moved to " + bkWhenLabel(slot) + (r && r.data && r.data.told ? ". They’ve been emailed the new time." : "."));
        bkPut("appt", bkGiven(r), row);
      } catch (err) { if (bkTold(err, row)) return; say.textContent = nice(err); save.disabled = false; }
    });
    return { f, focus: () => when.focus() };
  }

  // ── Builder item 969 (F837): a press on Bookings changes its own row ──
  // Every Confirm, Cancel, Move, Save, Add and Remove drew the page again from "Loading bookings…": it went back to the
  // top, a form open elsewhere lost what was typed in it, and the keyboard was nowhere. Each answer says how the booking
  // or the service stands now, so its row is drawn from that, where it is, and the keyboard goes on from it. When an
  // answer doesn't say (an older server's), the lists are read again and the page stays up meanwhile. The rows are
  // presence-core.js's own (bkApptRow, bkServiceRow), and so is BK, what the page knows.
  const byId = (id) => document.getElementById(id);
  const land = (row) => bkLand(row.querySelector(':scope > button, :scope > div > button, input') || row);   // its Edit or first button, never a link among its words
  const later = (x, t) => ((x.sort_order || 0) - (t.sort_order || 0) || String(x.name).localeCompare(String(t.name))) > 0;   // the server's order for services
  /** What hangs on which services there are: both empty lines, the site's own list, and adding a booking by hand. */
  function follow() {
    const list = byId('bkTypes'), upcoming = byId('bkUpcoming'), none = list.querySelector('.bk-none'), some = BK.types.length > 0;
    if (some && none) none.remove(); else if (!some && !none) list.append(bkNone());
    const was = byId('bkFromSite'), now = bkFromSite();
    // one of the site's own that is half filled in stays as it is
    if (was) was.querySelectorAll('.bk-sform').forEach((f) => { const row = now[0] && now[0].querySelector(`.bk-from[data-of="${CSS.escape(f.dataset.of)}"]`); if (row) row.replaceWith(f); });
    if (was) was.replaceWith(...now); else list.after(...now);
    const empty = upcoming.querySelector('.bk-none'); if (empty) empty.replaceWith(bkNone(true));
    put.adding(upcoming);
  }
  const put = {
    /** ＋ Add a booking stands above the upcoming ones while there is a service to book. */
    adding(list) {
      const add = byId('bkAddBox'), pick = add && add.querySelector('.bk-type'), some = BK.types.length > 0;
      if (some && !add) list.before(addBox()); else if (!some && add) add.remove(); else if (pick) pickFrom(pick);
    },
    /** Move, pressed: its form under the booking, or away again. */
    move(a, row) {
      const open = row.querySelector('.bk-move'); if (open) { open.remove(); return; }
      const m = moveForm(a, row); row.append(m.f); m.focus();
    },
    /** A booking as it stands now: over its old row, or by its day and time when it has moved or is new. */
    appt(a, old) {
      if (!a.id || !a.slot_start_local || (old && !old.isConnected)) return loadBookings(true);
      const list = byId('bkUpcoming'), row = bkApptRow(a), none = list.querySelector('.bk-none');
      if (none) none.remove();
      if (old && old.bk.slot_start_local === a.slot_start_local) old.replaceWith(row);
      else { if (old) old.remove(); list.insertBefore(row, [...list.children].find((r) => !r.bk || r.bk.slot_start_local > a.slot_start_local) || null); }
      if (old) land(row);
    },
    /** Services saved or added: over an Edit's form or the old row, a new one where the server lists it. */
    types(all, form) {
      // an answer that leaves out something this page knew of a service doesn't say how it stands: the next Edit compared an
      // emptied pay link with nothing, and never sent it
      const whole = (t) => t && t.id && Object.keys(BK.types.find((x) => x.id === t.id) || {}).every((k) => k in t);
      if (!all.every(whole) || (form && !form.isConnected)) return loadBookings(true);
      const list = byId('bkTypes'), none = list.querySelector('.bk-none');
      if (none) none.remove();   // standing first, it put every row one place off; follow() brings it back when there is still none
      const rows = all.map((t) => {
        const i = BK.types.findIndex((x) => x.id === t.id), at = BK.types.findIndex((x) => later(x, t)), row = bkServiceRow(t);
        if (i >= 0) { list.children[i].replaceWith(row); BK.types[i] = t; }
        else { list.insertBefore(row, at < 0 ? null : list.children[at]); BK.types.splice(at < 0 ? BK.types.length : at, 0, t); }
        return row;
      });
      follow();
      if (form) land(rows[0] || byId('bkFromSite'));
    },
    /** A service taken away: the keyboard goes on to the next one, or to where one is added. */
    gone(t, row) {
      const next = row.nextElementSibling || row.previousElementSibling || byId('bkTypes').parentNode.lastElementChild;
      BK.types = BK.types.filter((x) => x.id !== t.id);
      row.remove(); follow(); land(next);
    },
  };

  window.DDSBookingExtras = { mount, past, put, calendarLine, noticeWords, depositsLine };
})();
