/* ── Studio OS — an amount or a date typed by hand (builder item 996, sales item 442, Dec 2026) ─────────
   The one reading of a box for money, a percent or a date. The eight pages that have such boxes load it right after
   shell-kit.js, whose ddsMoney writes the amounts; shell.js loads it before + Create on every other page. */
(function () {
  'use strict';
  if (window.ddsAmount) return;
  var money = window.ddsMoney;
  // parseFloat read "1,200" as $1 and "$60" as nothing; keeping only the digits read "60 to 80" as $6,080 and "5k" as $5,
  // and each was saved under a Saved. So every box for money or a percent is read here,
  // and tests/presence/typed_money_996_test.mjs refuses a page that reads one by itself.
  //   ddsAmount.cents('$1,200.50') → 120050 · '5k' → 500000 · '' → null · not one amount → undefined
  //   ddsAmount.percent('7.25%') → 7.25 · '' → null · not one percent from 0 to 100 → undefined
  //   ddsAmount.either('10%', 'fixed') → { mode: 'percent', value: 10 } · ('$60', 'percent') → { mode: 'fixed', value: 6000 };
  //     a bare number is the kind the page is set to
  //   ddsAmount.read(box, how) → the same from a box; what is wrong is said beside it, until it is typed in again, and the
  //     keyboard goes back there. how.none: an empty box means none, or what the words given here say ('to bill what’s left') ·
  //     how.need: what an empty box says · how.least, how.most: the least and the most it takes, in cents (without none, an
  //     empty box is under the least) · how.minus: a minus is an amount too · how.percent, how.either: the kind ·
  //     how.within: the row its words go in, under the line the box stands on · how.still: said, the keyboard stays · how.quiet: read, nothing said
  //   ddsAmount.read(box, { date: true }) → the day, '2027-01-15', or null when it is empty. The browser says "no date" until
  //     the year is whole, so a date left half typed is said too; a box that isn't shown is not asked
  //   ddsAmount.all([[box, how], …]) → what each says, or null when one is wrong: each is said, the keyboard goes to the first
  //   ddsAmount.soFar(box, how) → for a total that follows the typing: a half-typed "1,2" keeps the last amount it read; no box, null
  //   ddsAmount.lines(boxes, how, more) → the prices of an invoice's lines, read as all() does. With more than one line (`more`: one
  //     rides along without a box) an empty price is asked for: the line went out as $0.00
  //   ddsAmount.beside(box, 'Words', within) says something else there (the server's own no); '' takes it away
  //   ddsAmount.words({ mode, value }) → "10%" or "$60"
  var whyN = 0;
  function typed(text) { return String(text == null ? '' : text).trim(); }
  function typedCents(text, minus) {
    var s = typed(text), m = /^([-−]?)\s*\$?\s*([-−]?)\s*(\d{1,3}(?:,\d{3})+|\d*)(\.\d{0,2})?\s*(k?)$/i.exec(s), less = m && (m[1] || m[2]);
    if (!s) return null;
    if (!m || !/\d/.test(s) || (less && !minus)) return undefined;
    return Math.round((m[3].replace(/,/g, '') + (m[4] || '')) * (m[5] ? 100000 : 100)) * (less ? -1 : 1);
  }
  function typedPercent(text) {
    var s = typed(text), m = /^(\d{1,3}(?:\.\d{0,4})?|\.\d{1,4})\s*%?$/.exec(s);
    return !s ? null : m && +m[1] <= 100 ? +m[1] : undefined;
  }
  function isPercent(text, set) { var s = typed(text); return /%$/.test(s) || (set === 'percent' && !/^\$|k$/i.test(s)); }
  function typedEither(text, set) { return readAmount({ value: text }, { either: set, none: true, quiet: true }); }
  function readAmount(box, how) {
    how = how || {};
    var none = how.none, pct = how.percent || (how.either && isPercent(box.value, how.either)), v = how.date ? box.value || null : pct ? typedPercent(box.value) : typedCents(box.value, how.minus), size = Math.abs(v || 0);
    var over = !pct && size > how.most, under = !pct && size < how.least && v !== undefined && !(v === null && none);
    // ddsHalf: a year of three digits, which its box took back as it was left (shell-kit.js). It is said once
    var why = how.date && box.offsetWidth && (box.validity.badInput || box.ddsHalf === box.value) ? 'Type the whole date, with the year.' : v === null && (how.need || !under) ? how.need || '' : v !== undefined && !over && !under ? ''
      : (pct ? 'Write one percent from 0 to 100, like 10 or 7.25' : 'Write one amount' + (over ? ' up to ' + money(how.most) : under ? ' of at least ' + money(how.least) : '') + ', like 60 or ' + (how.most < 120000 ? '12.50' : '1,200')) + (none ? ', or leave it empty ' + (none === true ? 'for none' : none) : '') + '.';
    if (!how.quiet) { sayBeside(box, why, how.within); if (why && !how.still) backTo(box); }
    box.ddsHalf = null;
    return why ? undefined : how.either && v !== null ? { mode: pct ? 'percent' : 'fixed', value: v } : v;
  }
  function readAll(list) {
    var out = list.map((x) => readAmount(x[0], { ...x[1], still: true })), i = out.indexOf(undefined);
    if (i < 0) return out;
    backTo(list[i][0]); return null;
  }
  function lines(boxes, how, more) {
    if (boxes.length > 1 || more) how = { need: 'Write this line’s price, or 0 if it has none.', ...how };
    return readAll([...boxes].map((x) => [x, how]));
  }
  // the keyboard on the box, and its words on the screen: on a phone the bar at the foot may be over them
  function backTo(box) { box.focus(); document.getElementById(box.getAttribute('data-why')).scrollIntoView({ block: 'nearest' }); }
  function soFar(box, how) {
    if (!box) return null;
    how = { ...how, quiet: true };
    var v = readAmount(box, how);
    if (v === undefined) v = box.ddsLast;
    if (v === undefined) v = readAmount({ value: box.defaultValue }, how);   // never read yet: the amount the box was drawn with
    return (box.ddsLast = v === undefined ? null : v);
  }
  // under the box, outside its label (whose words are its name)
  function sayBeside(box, why, within) {
    var n = document.getElementById(box.getAttribute('data-why'));
    if (!n) {
      if (!why) return;
      n = document.createElement('div'); n.className = 'dds-why'; n.id = 'dds-why-' + (++whyN); n.setAttribute('role', 'alert');
      var at = box.closest('label') || box, row = within && box.closest(within), next;
      if (row) {   // after the last of the row that stands on the box's own line: on a phone a row takes two
        if (at.contains(row)) at = box;
        while (at.parentNode !== row) at = at.parentNode;
        while ((next = at.nextElementSibling) && next.getBoundingClientRect().top < box.getBoundingClientRect().bottom - 4) at = next;
      }
      at.after(n);
      box.setAttribute('data-why', n.id);
      box.setAttribute('aria-describedby', (box.getAttribute('aria-describedby') || '') + ' ' + n.id);
      box.addEventListener('input', function () { sayBeside(box, ''); });
    }
    n.textContent = why; n.hidden = !why;
    if (why) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
  }
  window.ddsAmount = { cents: typedCents, percent: typedPercent, either: typedEither, read: readAmount, all: readAll, lines: lines, soFar: soFar, beside: sayBeside, words: function (v) { return !v ? '' : v.mode === 'percent' ? v.value + '%' : money(v.value); } };
})();
