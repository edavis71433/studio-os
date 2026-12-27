// ── Log time on a customer (sales item 199, the light version) ──────────────────
// The "Time" card on a customer's page (crm.html): the month's total, its entries, Log time, and the
// tick that puts the total in their monthly report. crm.html loads this file once a customer's page is
// drawn. A read that failed says so; it never reads as "no time logged".
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const at = (ymd) => new Date(ymd + 'T12:00:00');
  const dayWords = (ymd) => at(ymd).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const monthWords = (m) => at(m + '-01').toLocaleDateString([], { month: 'long', year: 'numeric' });
  const step = (m, by) => { const [y, k] = m.split('-').map(Number), n = y * 12 + k - 1 + by; return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0'); };
  const SHOWN = 5;
  function css() {
    if (document.getElementById('ct-css')) return;
    const s = document.createElement('style'); s.id = 'ct-css';
    s.textContent = '.ct-total{font-size:20px;font-weight:700;letter-spacing:-.01em;margin:2px 0 0}.ct-nav{display:flex;align-items:center;gap:4px;font-size:13px;color:var(--soft)}.ct-nav button,.ct-e button,.ct-more{font:inherit;font-size:12.5px;color:var(--p);background:none;border:0;padding:4px 6px;cursor:pointer;border-radius:6px}.ct-nav button:disabled{opacity:.4;cursor:default}'
      + '.ct-list{list-style:none;margin:8px 0 0;padding:0}.ct-e{padding:8px 0;border-top:1px solid var(--line);font-size:13px}.ct-e p{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}.ct-top{display:flex;justify-content:space-between;gap:8px}.ct-by{color:var(--faint);font-size:12.5px;overflow-wrap:anywhere}.ct-acts{margin-left:-6px}'
      + '.ct-f{border-top:1px solid var(--line);margin-top:10px;padding-top:10px;display:grid;gap:10px}.ct-f label{display:grid;gap:4px;font-size:12.5px;font-weight:600;color:var(--faint)}.ct-f input,.ct-f textarea{font:inherit;font-weight:400;font-size:14px;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px;width:100%;min-width:0;box-sizing:border-box}.ct-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ct-err{color:var(--bad,#b3261e);font-size:13px;margin:0}.ct-err:empty{display:none}.ct-b{display:flex;gap:8px;justify-content:flex-end}'
      + '.ct-tick{display:flex;gap:8px;align-items:flex-start;border-top:1px solid var(--line);margin-top:10px;padding-top:10px;font-size:13px;cursor:pointer}.ct-tick input{margin:2px 0 0;flex:none;width:18px;height:18px}.ct-tick span span{display:block;color:var(--faint);font-size:12.5px}'
      + '@media (max-width:760px){.ct-nav button,.ct-e button,.ct-more,.ct-b button,#timecard .sc-link{min-height:44px;min-width:44px}.ct-f input,.ct-f textarea{font-size:16px;min-height:44px}.ct-tick{min-height:44px}}';
    document.head.appendChild(s);
  }
  /** o: { req(path, method, body), clientId, toast(words, kind) }. Answers { open() }, which opens the form. */
  function draw(host, o) {
    css();
    let D = null, month = '', all = false, form = null, turn = 0, wantForm = false;   // form: null | {id, minutes, day, note}
    const $ = (sel) => host.querySelector(sel);
    const card = (body, head) => { host.innerHTML = `<section class="card sc" aria-labelledby="ct-h"><div class="sc-h"><h2 id="ct-h" tabindex="-1">Time</h2>${head || ''}</div>${body}</section>`; };
    async function load(focus) {
      const mine = ++turn;
      let r; try { r = await o.req('/sales/time?client_id=' + encodeURIComponent(o.clientId) + (month ? '&month=' + month : '')); } catch (_) { r = { ok: false, status: 0 }; }
      if (mine !== turn || !host.isConnected) return;
      const d = r.ok && r.body && r.body.data;
      if (!d) {
        if (r.status === 503 && r.body && r.body.error === 'unavailable') { D = null; card('<p class="muted sc-none">Logging time arrives with the next update.</p>'); return; }
        card('<p class="muted sc-none" role="status">Couldn’t load the time just now. <button type="button" class="sc-link" data-again>Try again</button></p>');
        $('[data-again]').addEventListener('click', () => load('h2'));
        return;
      }
      D = d; month = d.month;
      if (wantForm && !form) form = { id: '', minutes: '', day: '', note: '' };
      paint();
      if (wantForm) { wantForm = false; focusForm(); } else if (focus && $(focus)) $(focus).focus();
    }
    const focusForm = () => { const m = $('#ct-min'); if (m) { host.scrollIntoView({ block: 'center' }); m.focus({ preventScroll: true }); } };
    const keep = () => { if (form && $('#ct-min')) { form.minutes = $('#ct-min').value; form.day = $('#ct-day').value; form.note = $('#ct-note').value; } };
    function formHtml() {
      return `<form class="ct-f" novalidate aria-label="${form.id ? 'Change this time' : 'Log time'}"><div class="ct-two"><label>Minutes<input id="ct-min" type="number" inputmode="numeric" min="1" max="1440" step="1" value="${esc(form.minutes)}"></label><label>Day<input id="ct-day" type="date" max="${esc(D.today)}" value="${esc(form.day || D.today)}"></label></div>`
        + `<label>Note (optional)<textarea id="ct-note" rows="2" maxlength="${D.note_max || 500}" placeholder="What you worked on">${esc(form.note)}</textarea></label><p class="ct-err" role="alert"></p><div class="ct-b"><button type="button" class="rbtn" data-cancel>Cancel</button><button type="submit" class="primary" data-save>${form.id ? 'Save' : 'Log time'}</button></div></form>`;
    }
    function paint() {
      const list = all ? D.entries : D.entries.slice(0, SHOWN), now = D.today.slice(0, 7);
      const adding = form && !form.id;
      card(`<div class="ct-nav"><button type="button" data-go="-1" aria-label="Month before">←</button><span aria-live="polite">${esc(monthWords(month))}</span><button type="button" data-go="1" aria-label="Month after"${month >= now ? ' disabled' : ''}>→</button></div>`
        + (D.entries.length ? `<p class="ct-total">${esc(D.total_words)}</p>` : '<p class="muted sc-none">No time logged this month.</p>')
        + (adding ? formHtml() : '')
        + (list.length ? `<ul class="ct-list">${list.map((e) => `<li class="ct-e">${form && form.id === e.id ? formHtml() : `<div class="ct-top"><b>${esc(e.words)}</b><span class="ct-by">${esc(dayWords(e.day))}</span></div>${e.note ? `<p>${esc(e.note)}</p>` : ''}<span class="ct-by">${esc(e.by)}</span>${e.can_change ? `<div class="ct-acts"><button type="button" data-edit="${esc(e.id)}" aria-label="Change ${esc(e.words)} on ${esc(dayWords(e.day))}">Change</button><button type="button" data-del="${esc(e.id)}" aria-label="Remove ${esc(e.words)} on ${esc(dayWords(e.day))}">Remove</button></div>` : ''}`}</li>`).join('')}</ul>` : '')
        + (D.entries.length > SHOWN ? `<button type="button" class="ct-more" data-all aria-expanded="${all}">${all ? 'Show fewer' : 'Show all ' + D.entries.length}</button>` : '')
        + (D.has_report ? (D.show_in_report === null ? '<p class="muted sc-none">Couldn’t read whether their report shows the time.</p>'
          : `<label class="ct-tick" data-needs="configure"><input type="checkbox" data-tick${D.show_in_report ? ' checked' : ''}><span>Show the month’s time in their report<span>They see the total only, never your notes.${D.report_on ? '' : ' Their monthly report is off now.'}</span></span></label>`) : ''),
      adding ? '' : '<button type="button" class="sc-link" data-log>Log time</button>');
      wire();
    }
    function wire() {
      const on = (sel, ev, fn) => host.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, (e) => fn(el, e)));
      on('[data-log]', 'click', () => { form = { id: '', minutes: '', day: '', note: '' }; paint(); focusForm(); });
      on('[data-go]', 'click', (b) => { const by = Number(b.getAttribute('data-go')); if (form && form.id) form = null; else keep(); month = step(month, by); all = false; load(`[data-go="${by}"]:not(:disabled)`); });
      on('[data-all]', 'click', () => { keep(); all = !all; paint(); $('[data-all]').focus(); });
      on('[data-cancel]', 'click', () => { const id = form && form.id; form = null; paint(); const b = $(id ? `[data-edit="${id}"]` : '[data-log]'); if (b) b.focus(); });
      on('[data-edit]', 'click', (b) => { const e = D.entries.find((x) => x.id === b.getAttribute('data-edit')); form = { id: e.id, minutes: String(e.minutes), day: e.day, note: e.note }; paint(); focusForm(); });
      on('[data-del]', 'click', async (b) => {
        const k = window.ddsListKit, q = 'Remove this time? It can’t be undone.';
        if (k && k.confirmIn ? !(await k.confirmIn(b, { text: q, yes: 'Yes, remove it' })) : !(await window.ddsConfirm(q, null, 'Yes, remove it', { danger: true }))) return;
        b.disabled = true;
        const r = await o.req('/sales/time/' + b.getAttribute('data-del'), 'DELETE').catch(() => ({ ok: false }));
        if (r.ok) { o.toast('Removed.'); keep(); load('h2'); } else { o.toast((r.body && r.body.message) || 'That didn’t save. Try again.', 'err'); b.disabled = false; }
      });
      on('[data-tick]', 'change', async (c) => {
        c.disabled = true; const show = c.checked;
        const r = await o.req('/sales/time/report', 'PUT', { client_id: o.clientId, show }).catch(() => ({ ok: false }));
        c.disabled = false;
        if (r.ok) { D.show_in_report = show; o.toast(show ? 'Their monthly report will show the total.' : 'Off. Their report won’t mention time.'); }
        else { c.checked = !show; o.toast((r.body && r.body.message) || 'That didn’t save. Try again.', 'err'); }
        c.focus();
      });
      on('form', 'submit', async (f, e) => {
        e.preventDefault(); keep();
        const err = $('.ct-err'), go = $('[data-save]'), min = $('#ct-min'); if (go.disabled) return;
        const say = (words, el) => { err.textContent = words; go.disabled = false; if (el) el.focus(); };
        err.textContent = '';
        const n = Number(form.minutes);
        if (!/^\d+$/.test(form.minutes.trim()) || n < 1) return say('Enter the minutes as a whole number, 1 or more.', min);
        const day = window.ddsAmount.read($('#ct-day'), { date: true }); if (day === undefined) return;   // without its year it was logged as today (sales item 433)
        go.disabled = true;
        const b = { minutes: n, day: day || D.today, note: form.note };
        const r = await o.req('/sales/time' + (form.id ? '/' + form.id : ''), form.id ? 'PATCH' : 'POST', form.id ? b : Object.assign({ client_id: o.clientId }, b)).catch(() => ({ ok: false }));
        if (!host.isConnected) return;
        if (!r.ok) return say((r.body && r.body.message) || 'That didn’t save. Try again.');
        o.toast((r.body && r.body.data && r.body.data.message) || 'Saved.');
        form = null; month = b.day.slice(0, 7); all = false; load('[data-log]');
      });
    }
    card('<div class="spin" role="status" aria-label="Loading"></div>');
    load();
    return { open() { if (!D) { wantForm = true; load(); return; } if (!form) { form = { id: '', minutes: '', day: '', note: '' }; paint(); } focusForm(); } };
  }
  window.ddsCustomerTime = { draw };
})();
