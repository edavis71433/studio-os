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
    rhint.textContent = 'One email the day after each confirmed booking, and one reminder three days later if they haven’t opened it. Each customer is asked once a month at most. Email only.';
    c4.append(rrow, rhint);
    const rbox = rrow.querySelector('input');
    rbox.checked = s.review_asks === true;
    rbox.addEventListener('change', async () => {
      const want = rbox.checked;
      try {
        await o.save({ review_asks: want });
        o.toast(want ? 'Customers will be asked for a review the day after their booking.' : 'No more review emails after bookings.');
      } catch (err) { rbox.checked = !want; o.toast(o.nice(err), true); }
    });

    // builder item 312: deposits (an older page that passes no call() gets the first two cards only)
    const c3 = s.deposits && typeof o.call === 'function' ? depositsCard(o, s.deposits) : null;
    after.after(...[c1, c2, c4, c3].filter(Boolean));
    return [c1, c2, c4, c3].filter(Boolean);
  }

  window.DDSBookingExtras = { mount, calendarLine, noticeWords, depositsLine };
})();
