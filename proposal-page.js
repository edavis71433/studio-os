/* ── The proposal as a page (sales item 178) ────────────────────────────────────────────
   One script draws the page for the client (sign.html) and for the studio's editor
   (proposal.html, with places to type), so the studio edits exactly what the client sees.
   Drawn in Figma (file HSP7ScFSz2mg1xGzHRrEZi, page 471:2): direction A, one long page,
   with C's live "Your project" card beside the choices.
   The choice and total rules mirror lib/proposal_page.ts and lib/sales_lifecycle.ts
   (tests/presence/proposal_page_test.mjs runs both on the same pages); the server checks
   the client's choice again when they accept and writes the chosen lines itself. */
(function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // whole amounts read "$4,800", the rest "$4,800.50" (the client's page's own rule)
  const money = (c) => { const v = (Number(c) || 0) / 100; return '$' + v.toLocaleString('en-US', Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ── the rules (mirrors: lib/sales_lifecycle.ts readQty, lineCents, computeProposalTotals;
  //    lib/proposal_page.ts defaultChoice, checkChoice, choiceLines, fromCents, choiceWords;
  //    lib/proposal_schedule.ts scheduleAmounts, partWhen) ──
  const qtyR = (v) => { const n = Number(v); return isFinite(n) ? Math.max(0, Math.round(n * 4) / 4) : 0; };
  const lineCents = (q, u) => Math.max(0, Math.round(qtyR(q) * Math.max(0, Math.trunc(Number(u)) || 0)));
  function splitLI(raw) { const a = Array.isArray(raw) ? raw : []; const M = '__meta__'; const items = a.filter((el) => !(el && typeof el === 'object' && M in el)); const me = a.find((el) => el && typeof el === 'object' && M in el); return { items, meta: (me && me[M]) || {} }; }
  function totals(items, meta) {
    const m = meta || {};
    const sub = (items || []).reduce((n, i) => n + lineCents(i.qty, i.unit_cents), 0);
    let disc = 0;
    if (m.discount) disc = m.discount.mode === 'percent' ? Math.round(sub * Math.min(100, Math.max(0, m.discount.value)) / 100) : Math.trunc(m.discount.value);
    disc = Math.max(0, Math.min(disc, sub));
    const post = sub - disc;
    const tp = (m.tax_pct != null && isFinite(+m.tax_pct)) ? Math.min(100, Math.max(0, +m.tax_pct)) : 0;
    const tax = Math.round(post * tp / 100);
    return { subtotal: sub, discount: disc, tax, total: Math.max(0, post + tax) };
  }
  const pkgsOf = (page) => (page && page.price && Array.isArray(page.price.packages)) ? page.price.packages : [];
  const addsOf = (page) => (page && page.price && Array.isArray(page.price.addons)) ? page.price.addons : [];
  const linesOf = (page) => (page && page.price && Array.isArray(page.price.lines)) ? page.price.lines : [];
  function defaultChoice(page) {
    const pk = pkgsOf(page).find((x) => x.starts) || pkgsOf(page)[0] || null;
    const id = pk ? pk.id : null;
    return { package: id, addons: addsOf(page).filter((a) => a.starts && !(id && (a.in || []).includes(id))).map((a) => a.id) };
  }
  /** The choice as the page keeps it: a package that is on the page (else the starting one),
   *  add-ons that are on the page, in the page's order, less any the package includes. */
  function cleanChoice(page, c) {
    const pkgs = pkgsOf(page), adds = addsOf(page);
    let pkg = c && typeof c.package === 'string' && pkgs.some((x) => x.id === c.package) ? c.package : null;
    if (!pkg && pkgs.length) pkg = defaultChoice(page).package;
    const want = new Set((c && Array.isArray(c.addons) ? c.addons : []).map(String));
    return { package: pkg, addons: adds.filter((a) => want.has(a.id) && !(pkg && (a.in || []).includes(pkg))).map((a) => a.id) };
  }
  // sales item 291: how often a package is paid (lib/proposal_page.ts everyOf); a monthly or yearly one
  // follows the total, never a line of it
  const everyOf = (v) => (v === 'month' || v === 'year' ? v : 'once');
  const PER = { once: 'one time', month: 'a month', year: 'a year' };
  function choiceLines(page, choice) {
    const out = linesOf(page).map((l) => ({ label: l.label, qty: qtyR(l.qty), unit_cents: Math.max(0, Math.trunc(Number(l.unit_cents)) || 0) }));
    const pk = choice && choice.package ? pkgsOf(page).find((x) => x.id === choice.package) : null;
    if (pk && everyOf(pk.every) === 'once') out.push({ label: pk.name, qty: 1, unit_cents: pk.cents });
    for (const id of (choice && choice.addons) || []) { const a = addsOf(page).find((x) => x.id === id); if (a && !(pk && (a.in || []).includes(pk.id))) out.push({ label: a.name, qty: 1, unit_cents: a.cents }); }
    return out;
  }
  // sales item 292: the cheapest full total, after the discount and the tax ("From $2,550" read beside a $2,530.24 total);
  // sales item 291: among the one-time packages, or when every one is monthly or yearly, the cheapest of those and how often
  function fromPrice(page, meta) {
    const p = pkgsOf(page), once = p.filter((x) => everyOf(x.every) === 'once'); const tot = (id) => totals(choiceLines(page, { package: id, addons: [] }), meta).total;
    if (!p.length) return { cents: tot(null), every: 'once' };
    if (once.length) return { cents: Math.min(...once.map((x) => tot(x.id))), every: 'once' };
    const low = p.reduce((a, b) => (b.cents < a.cents ? b : a)); return { cents: low.cents, every: everyOf(low.every) };
  }
  function fromCents(page, meta) { return fromPrice(page, meta).cents; }
  function fromWords(page, meta) { const f = fromPrice(page, meta); return 'From ' + money(f.cents) + (f.every === 'once' ? '' : ' ' + PER[f.every]); }
  /** The chosen package when it is paid each month or year: { label, cents, every }, else null. */
  function choiceRecurring(page, choice) {
    const pk = choice && choice.package ? pkgsOf(page).find((x) => x.id === choice.package) : null;
    const every = pk ? everyOf(pk.every) : 'once';
    return pk && every !== 'once' ? { label: pk.name, cents: pk.cents, every } : null;
  }
  /** What the Accept button says: the total, then what follows each month or year ("$2,400, then $150 a month"). */
  function acceptWords(page, choice, total) {
    const r = choiceRecurring(page, choice);
    if (!r) return money(total);
    return (total > 0 ? money(total) + ', then ' : '') + money(r.cents) + ' ' + PER[r.every];
  }
  function choiceWords(page, choice) {
    const names = [...(choice && choice.package ? [(pkgsOf(page).find((x) => x.id === choice.package) || {}).name || ''] : []), ...((choice && choice.addons) || []).map((id) => (addsOf(page).find((a) => a.id === id) || {}).name || '')].filter(Boolean);
    return names.length < 2 ? (names[0] || '') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }
  /** Can the client change the price? Two or more packages, or any add-on. */
  const hasChoices = (page) => pkgsOf(page).length > 1 || addsOf(page).length > 0;
  function scheduleAmounts(parts, total) { const t = Math.max(0, Math.trunc(Number(total)) || 0); const out = parts.map((p) => Math.floor(t * p.pct / 100)); if (out.length) out[out.length - 1] = t - out.slice(0, -1).reduce((n, x) => n + x, 0); return out; }
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayWords = (ymd) => { const [y, m, d] = String(ymd).split('-').map(Number); return MONTHS[(m || 1) - 1] + ' ' + d + ', ' + y; };
  function partWhen(p) { if (p.when === 'sign') return 'When you sign the agreement'; if (p.when === 'date' && p.date) return 'Due ' + dayWords(p.date); if (p.when === 'days' && p.days) return 'Due ' + p.days + ' day' + (p.days === 1 ? '' : 's') + ' after you sign'; return 'Due when the work is done'; }
  function partsFor(meta, total) { const s = meta && Array.isArray(meta.schedule) && meta.schedule.length >= 2 ? meta.schedule : null; if (!s || !(Number(total) > 0)) return null;   /* sales item 317: nothing to pay now, no parts of $0 */ const a = scheduleAmounts(s, total); return s.map((p, i) => ({ n: i + 1, of: s.length, amount_cents: a[i], when: p.when, words: partWhen(p) })); }

  // ── drawing ──
  // a piece of words: plain on the client's page; a place to type on the studio's
  function W(o, path, value, ph, tag, cls, extra, name) {
    const v = value == null ? '' : String(value);
    if (!o.edit) return v ? `<${tag}${cls ? ` class="${cls}"` : ''}${extra || ''}>${esc(v)}</${tag}>` : '';
    return `<${tag}${cls ? ` class="${cls}"` : ''}${extra || ''} data-path="${esc(path)}" data-ph="${esc(ph || '')}" contenteditable="plaintext-only" spellcheck="true" role="textbox" aria-label="${esc(name || ph || 'Text')}">${esc(v)}</${tag}>`;
  }
  const moneyIn = (path, cents, cls, label) => `<input class="pp-money${cls ? ' ' + cls : ''}" data-path="${esc(path)}" data-money="1" inputmode="decimal" aria-label="${esc(label || 'Price')}" value="${esc(((Number(cents) || 0) / 100).toString())}">`;
  const filled = (s) => !!String(s || '').trim();
  /** Does a section show? On the client's page an empty one never does; the studio sees all. */
  function shows(s, o) {
    if (o.edit) return true;
    if (s.kind === 'asked') return filled(s.body);
    if (s.kind === 'do' || s.kind === 'work' || s.kind === 'questions' || s.kind === 'quotes') return (s.items || []).some((i) => filled(i.title) || filled(i.text));
    if (s.kind === 'when') return (s.items || []).some((i) => filled(i.text) || filled(i.date));
    if (s.kind === 'letter' || s.kind === 'about') return filled(s.body);
    return true;
  }
  const LABEL = { asked: 'What you asked for', do: 'What I’ll do', when: 'When', price: 'Your choice', letter: '', about: 'About me', work: 'Work I’ve done', quotes: 'Kind words', questions: 'Questions' };
  function whenHeading(s) { const it = s.items || []; return it.length && it.every((i) => /^week \d+$/i.test(String(i.title || '').trim())) ? `Live in ${WORDS[it.length] || it.length} weeks.` : 'How it will go.'; }
  function liveBy(page) { const w = (page.sections || []).find((s) => s.kind === 'when'); return w && filled(w.live_by) ? w.live_by : ''; }
  function label(n, word) { return word ? `<p class="pp-label"><span class="num">${String(n).padStart(2, '0')}</span><span class="dash" aria-hidden="true"></span><span class="w">${esc(word)}</span></p>` : ''; }
  function itemsPath(i, k, f) { return `sections.${i}.items.${k}.${f}`; }
  function sectionHtml(s, i, n, alt, o, ctx) {
    const cls = `pp-sec pp-${s.kind}${alt ? ' alt' : ''}`;
    const attrs = ` id="pp-${esc(s.id)}" data-sec="${i}" data-kind="${s.kind}"`;
    const P = (f) => `sections.${i}.${f}`;
    if (s.kind === 'asked') {
      const who = String(s.who || '').trim(); const ini = who.split(',')[0].split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase();   // sales item 298: "Eric, on our call" is E, not EO
      return `<section class="${cls}"${attrs}><div class="pp-in pp-asked-in"><div>${label(n, LABEL.asked)}</div><div>${W(o, P('body'), s.body ? (o.edit ? s.body : `“${s.body.replace(/^[“"]+|[”"]+$/g, '')}”`) : '', 'What they asked for, in their own words', 'p', 'pp-quote')}${(who || o.edit) ? `<p class="pp-said">${ini ? `<span class="pp-ini" aria-hidden="true">${esc(ini)}</span>` : ''}${W(o, P('who'), s.who, 'Who said it, and where', 'span', '')}</p>` : ''}</div></div></section>`;
    }
    if (s.kind === 'do' || s.kind === 'work') {
      const items = (s.items || []).map((it, k) => ({ it, k })).filter(({ it }) => o.edit || filled(it.title) || filled(it.text));
      const head = W(o, P('title'), s.title || (o.edit ? '' : (s.kind === 'do' ? 'Here’s what I’ll do.' : 'Work I’ve done.')), s.kind === 'do' ? 'Here’s what I’ll do.' : 'Work I’ve done.', 'h2', 'pp-h');
      return `<section class="${cls}"${attrs}><div class="pp-in">${label(n, LABEL[s.kind])}${head}<div class="pp-cards">${items.map(({ it, k }, j) => `<div class="pp-card" data-item="${k}">${s.kind === 'do' ? `<span class="no" aria-hidden="true">${j + 1}</span>` : ''}${W(o, itemsPath(i, k, 'title'), it.title, s.kind === 'do' ? 'What you’ll do' : 'The project', 'h3', '')}${W(o, itemsPath(i, k, 'text'), it.text, s.kind === 'do' ? 'In a sentence, what it means for them' : 'What it was', 'p', '')}</div>`).join('')}</div>${o.edit ? `<p><button type="button" class="pp-btn ghost pp-sm" data-act="add-item" data-in-sec="${i}">Add a point</button></p>` : ''}</div></section>`;
    }
    if (s.kind === 'when') {
      const items = (s.items || []).map((it, k) => ({ it, k })).filter(({ it }) => o.edit || filled(it.text) || filled(it.date));
      const lb = W(o, P('live_by'), s.live_by, 'a date, like January 8', 'span', '', '', 'Live by a date, like January 8');   // sales item 507: the pill says Live by itself
      return `<section class="${cls}"${attrs}><div class="pp-in">${label(n, LABEL.when)}<div class="pp-when-head">${W(o, P('title'), s.title || (o.edit ? '' : whenHeading(s)), whenHeading(s), 'h2', 'pp-h')}${(filled(s.live_by) || o.edit) ? `<span class="pp-pill">${o.edit ? 'Live by ' : ''}${o.edit ? lb : esc('Live by ' + s.live_by)}</span>` : ''}</div><ol class="pp-track">${items.map(({ it, k }) => `<li data-item="${k}">${W(o, itemsPath(i, k, 'title'), it.title, 'Week 1', 'p', 'wk')}${W(o, itemsPath(i, k, 'date'), it.date, 'A date, like Dec 7', 'p', 'dt')}${W(o, itemsPath(i, k, 'text'), it.text, 'What happens', 'p', 'tx')}</li>`).join('')}</ol>${o.edit ? `<p><button type="button" class="pp-btn ghost pp-sm" data-act="add-item" data-in-sec="${i}">Add a step</button></p>` : ''}</div></section>`;
    }
    if (s.kind === 'letter') {
      return `<section class="${cls}"${attrs}><div class="pp-in pp-letter">${W(o, P('title'), s.title, 'Dear Sam,', 'p', 'hi')}${W(o, P('body'), s.body, 'A few lines in your own words: what they asked for, what you’ll do, and when.', 'p', 'body')}${W(o, P('who'), s.who, 'Your name', 'p', 'by')}</div></section>`;
    }
    if (s.kind === 'about') {
      return `<section class="${cls}"${attrs}><div class="pp-in">${label(n, LABEL.about)}${W(o, P('title'), s.title || (o.edit ? '' : 'About me'), 'About me', 'h2', 'pp-h')}${W(o, P('body'), s.body, 'A few lines about you and how you work', 'p', 'pp-prose')}</div></section>`;
    }
    if (s.kind === 'quotes' || s.kind === 'questions') {
      const q = s.kind === 'questions';
      const items = (s.items || []).map((it, k) => ({ it, k })).filter(({ it }) => o.edit || filled(it.title) || filled(it.text));
      return `<section class="${cls}"${attrs}><div class="pp-in">${label(n, LABEL[s.kind])}${W(o, P('title'), s.title || (o.edit ? '' : (q ? 'Questions people ask' : 'What clients say')), q ? 'Questions people ask' : 'What clients say', 'h2', 'pp-h')}<div class="${q ? 'pp-qs' : 'pp-cards'}">${items.map(({ it, k }) => q ? `<div data-item="${k}">${W(o, itemsPath(i, k, 'title'), it.title, 'A question', 'p', 'q')}${W(o, itemsPath(i, k, 'text'), it.text, 'The answer', 'p', 'a')}</div>` : `<div class="pp-card" data-item="${k}">${W(o, itemsPath(i, k, 'text'), it.text, 'What they said', 'p', '')}${W(o, itemsPath(i, k, 'title'), it.title, 'Who said it', 'h3', '')}</div>`).join('')}</div>${o.edit ? `<p><button type="button" class="pp-btn ghost pp-sm" data-act="add-item" data-in-sec="${i}">${q ? 'Add a question' : 'Add a quote'}</button></p>` : ''}</div></section>`;
    }
    if (s.kind === 'price') return priceHtml(s, i, n, alt, o, ctx);
    return '';
  }
  function pkgHtml(pk, j, o, chosen) {
    const P = (f) => `price.packages.${j}.${f}`;
    const pts = (pk.points || []).map((t, k) => `<li>${W(o, `${P('points')}.${k}`, t, 'What’s in it', 'span', '')}</li>`).join('') + (o.edit && (pk.points || []).length < 6 ? `<li class="add"><button type="button" class="pp-btn ghost pp-sm" data-act="add-point" data-pkg="${j}">Add a point</button></li>` : '');
    const inner = `<span class="pp-pkg-top">${W(o, P('name'), pk.name, 'Package name', 'span', 'pp-pkg-name')}${(pk.badge || o.edit) ? `<span class="pp-badge"${pk.badge ? '' : ' hidden'}>${esc(pk.badge || 'Most chosen')}</span>` : ''}</span>${(filled(pk.blurb) || o.edit) ? W(o, P('blurb'), pk.blurb, 'Who it’s for, in a line', 'span', 'pp-blurb', ' style="display:block"') : ''}<span class="pp-amt">${o.edit ? moneyIn(P('cents'), pk.cents, '', `${pk.name || 'Package'} price`) : `<b>${money(pk.cents)}</b>`}${o.edit ? `<select class="pp-every" data-act="every" data-pkg="${j}" aria-label="${esc(`How often ${pk.name || 'this package'} is paid`)}">${['once', 'month', 'year'].map((k) => `<option value="${k}"${everyOf(pk.every) === k ? ' selected' : ''}>${PER[k]}</option>`).join('')}</select>` : `<span>${PER[everyOf(pk.every)]}</span>`}</span>${(pts) ? `<ul class="pp-pts">${pts}</ul>` : ''}`;
    if (o.edit) return `<div class="pp-pkg" data-pkg="${j}"${chosen ? ' data-starts="1"' : ''}>${inner}<span class="pp-pkg-tools"><button type="button" class="pp-btn ghost pp-sm" data-act="starts" data-pkg="${j}" aria-pressed="${pk.starts ? 'true' : 'false'}">${pk.starts ? 'Starts chosen' : 'Start on this'}</button><button type="button" class="pp-btn ghost pp-sm" data-act="badge" data-pkg="${j}" aria-pressed="${pk.badge ? 'true' : 'false'}">Most chosen</button><button type="button" class="pp-btn ghost pp-sm pp-bin" data-act="remove-pkg" data-pkg="${j}" aria-label="Remove ${esc(pk.name || 'this package')}" title="Remove"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button></span></div>`;
    return `<label class="pp-pkg"><input type="radio" class="pp-sr" name="pp-pkg" value="${esc(pk.id)}"${chosen ? ' checked' : ''}${o.locked ? ' disabled' : ''}>${inner}<span class="pp-pick" aria-hidden="true"><span class="on">Chosen</span><span class="off">Choose ${esc(pk.name)}</span></span></label>`;
  }
  function addHtml(a, j, o, choice, page) {
    const P = (f) => `price.addons.${j}.${f}`;
    const incIn = choice.package && (a.in || []).includes(choice.package);
    const pkName = incIn ? ((pkgsOf(page).find((x) => x.id === choice.package) || {}).name || '') : '';
    const words = `<span class="w">${W(o, P('name'), a.name, 'What it is', 'span', 'nm', ' style="display:block"')}${(filled(a.detail) || o.edit) ? W(o, P('detail'), a.detail, 'In a line, what they get', 'span', 'dt', ' style="display:block"') : ''}</span>`;
    if (o.edit) {
      const inList = pkgsOf(page).map((pk) => `<button type="button" class="pp-btn ghost pp-sm" data-act="in-pkg" data-add="${j}" data-pkg="${esc(pk.id)}" aria-pressed="${(a.in || []).includes(pk.id) ? 'true' : 'false'}">In ${esc(pk.name || 'package')}</button>`).join('');
      return `<div class="pp-add" data-add="${j}"${a.starts ? ' data-starts="1"' : ''}><span class="pp-switch" aria-hidden="true"></span>${words}<span class="pr">+${moneyIn(P('cents'), a.cents, 'pp-sm', `${a.name || 'Add-on'} price`)}</span><span class="pp-add-tools"><button type="button" class="pp-btn ghost pp-sm" data-act="add-starts" data-add="${j}" aria-pressed="${a.starts ? 'true' : 'false'}">${a.starts ? 'Starts ticked' : 'Starts unticked'}</button>${inList}<button type="button" class="pp-btn ghost pp-sm pp-bin" data-act="remove-add" data-add="${j}" aria-label="Remove ${esc(a.name || 'this add-on')}" title="Remove"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button></span></div>`;
    }
    if (incIn) return `<div class="pp-add inc"><span class="pp-switch" aria-hidden="true"></span>${words}<span class="pr">Included in ${esc(pkName)}</span></div>`;
    const on = choice.addons.includes(a.id);
    return `<label class="pp-add"><input type="checkbox" class="pp-sr" name="pp-add" value="${esc(a.id)}"${on ? ' checked' : ''}${o.locked ? ' disabled' : ''}><span class="pp-switch" aria-hidden="true"></span>${words}<span class="pr">+${money(a.cents)}</span></label>`;
  }
  function addsHtml(page, o, choice) {
    const adds = addsOf(page);
    if (!adds.length && !o.edit) return '';
    return `<fieldset class="pp-adds" data-pp-adds><legend class="pp-legend">${pkgsOf(page).length ? 'Add what you need' : 'Add what you need'}</legend>${adds.map((a, j) => addHtml(a, j, o, choice, page)).join('')}${o.edit && adds.length < 8 ? `<p><button type="button" class="pp-btn ghost pp-sm" data-act="add-addon">Add an add-on</button></p>` : ''}</fieldset>`;
  }
  /** The live card's lines, total and first part: redrawn as the client chooses. */
  function cardInner(page, meta, choice, o) {
    const lines = choiceLines(page, choice);
    const T = totals(lines, meta);
    const dL = meta && meta.discount && meta.discount.mode === 'percent' ? `Discount (${+meta.discount.value}%)` : 'Discount';
    const tL = meta && meta.tax_pct != null ? `Tax (${+meta.tax_pct}%)` : 'Tax';
    const rows = lines.map((l) => `<li><span>${esc(l.label)}${qtyR(l.qty) !== 1 ? ` × ${qtyR(l.qty)}` : ''}</span><b>${money(lineCents(l.qty, l.unit_cents))}</b></li>`).join('')
      + (T.discount > 0 ? `<li class="sub"><span>${esc(dL)}</span><b>−${money(T.discount)}</b></li>` : '') + (T.tax > 0 ? `<li class="sub"><span>${esc(tL)}</span><b>+${money(T.tax)}</b></li>` : '');
    const parts = partsFor(meta, T.total);
    const first = parts && parts[0];
    const partNote = first ? `<p class="pp-note" data-pp-part>${esc(first.when === 'sign' ? `Part 1 of ${first.of}, ${money(first.amount_cents)}, when you sign the agreement` : `Paid in ${first.of} parts. The first, ${money(first.amount_cents)}, ${first.words.toLowerCase()}`)}</p>` : (o.dep && o.dep.amount_cents && o.dep.status !== 'paid' ? `<p class="pp-note" data-pp-part>${esc(`A ${money(o.dep.amount_cents)} deposit is due when you sign the agreement`)}</p>` : '');   // sales item 371: never one already paid
    const lb = liveBy(page);
    // sales item 317: a monthly or yearly pick is a choice too; with nothing to pay now it leads the card
    const rec = choiceRecurring(page, choice), recOnly = !!rec && !rows && !(T.total > 0);
    const recRow = rec ? `<li><span>${esc(rec.label)}</span><b>${money(rec.cents)} ${PER[rec.every]}</b></li>` : '';
    return `<ul class="pp-proj-lines" data-pp-lines>${recOnly ? recRow : (rows || '<li class="sub"><span>Nothing chosen yet</span><b>$0</b></li>')}</ul>${recOnly ? '' : `<div class="pp-proj-total"><span>Total</span><b data-pp-total>${money(T.total)}</b></div>`}${rec && !recOnly ? `<p class="pp-note pp-recur" data-pp-recur>${esc(`Then ${money(rec.cents)} ${PER[rec.every]} for ${rec.label}.`)}</p>` : ''}${partNote}${lb ? `<p class="pp-note pp-live" style="background:var(--pp-paper);color:var(--pp-ink)">${esc('Live by ' + lb)}</p>` : ''}<p class="pp-sr" aria-live="polite" data-pp-say></p>`;
  }
  function partsHtml(meta, total) {
    const parts = partsFor(meta, total);
    if (!parts) return '';
    return `<div class="pp-pay"><p class="pp-kick">How you’ll pay</p><ol class="pp-parts" data-pp-parts>${parts.map((r) => `<li><span class="pn" aria-hidden="true">${r.n}</span><div><p class="pt">Part ${r.n} of ${r.of}</p><p class="ps">${esc(r.words)}${r.when === 'sign' ? '. Paid on this page, right after you sign.' : '. It comes with its own invoice.'}</p></div><span class="pa">${money(r.amount_cents)}</span></li>`).join('')}</ol></div>`;
  }
  function priceHtml(s, i, n, alt, o, ctx) {
    const { page, meta, choice } = ctx;
    const pk = pkgsOf(page), lines = linesOf(page);
    const T = totals(choiceLines(page, choice), meta);
    const head = s.title || (o.edit ? '' : (pk.length > 1 ? 'Choose your package' : pk.length === 1 ? 'Your package' : 'Your price'));
    const sub = pk.length > 1 ? 'Pick one. Add what you need below. Your total updates as you go.' : (addsOf(page).length ? 'Add what you need. Your total updates as you go.' : '');
    const linesHtml = lines.length || o.edit ? `<div class="pp-lines-wrap"><p class="pp-kick">${pk.length || addsOf(page).length ? 'Always included' : 'What’s included'}</p><ul class="pp-always">${lines.map((l, k) => `<li data-line="${k}">${W(o, `price.lines.${k}.label`, l.label, 'What it is', 'span', '')}${o.edit ? `<span>${moneyIn(`price.lines.${k}.unit_cents`, l.unit_cents, 'pp-sm', `${l.label || 'Line'} price`)} <button type="button" class="pp-btn ghost pp-sm" data-act="remove-line" data-line="${k}" aria-label="Remove ${esc(l.label || 'this line')}">Remove</button></span>` : `<b>${qtyR(l.qty) !== 1 ? `${qtyR(l.qty)} × ${money(l.unit_cents)} · ` : ''}${money(lineCents(l.qty, l.unit_cents))}</b>`}</li>`).join('')}</ul>${o.edit ? `<p><button type="button" class="pp-btn ghost pp-sm" data-act="add-line">Add a line that’s always in</button></p>` : ''}</div>` : '';
    const pkgs = pk.length || o.edit ? `<fieldset class="pp-pkgs" data-pp-pkgs><legend class="pp-sr">Packages, pick one</legend>${pk.map((p, j) => pkgHtml(p, j, o, choice.package === p.id)).join('')}${o.edit && pk.length < 4 ? `<div class="pp-pkg pp-pkg-add"><button type="button" class="pp-btn ghost" data-act="add-pkg">Add a package</button></div>` : ''}</fieldset>` : '';
    const know = filled(ctx.terms) ? `<div><p class="pp-kick">Good to know</p><p class="pp-know">${esc(ctx.terms)}</p></div>` : '';
    const answer = o.answer != null ? o.answer : `<div class="pp-answer" aria-hidden="true"><label>Type your full name to accept</label><input disabled placeholder="Their full name" tabindex="-1"><button type="button" class="pp-btn go" disabled tabindex="-1">Accept · <span data-pp-accept-total>${acceptWords(page, choice, T.total)}</span></button></div>`;
    return `<section class="pp-sec pp-price${alt ? ' alt' : ''}" id="pp-price" data-sec="${i}" data-kind="price"><div class="pp-in pp-price-in"><div class="pp-choices">${label(n, LABEL.price)}${W(o, `sections.${i}.title`, head, 'Choose your package', 'h2', 'pp-h')}${sub ? `<p class="pp-subh">${esc(sub)}</p>` : ''}${pkgs}${addsHtml(page, o, choice)}${linesHtml}${partsHtml(meta, T.total)}${know}</div><aside class="pp-project" aria-labelledby="ppProjT"><div class="pp-proj-head"><h2 id="ppProjT">Your project</h2>${hasChoices(page) && !o.locked ? '<span class="pp-live-tag">Updates as you choose</span>' : ''}</div><div data-pp-card>${cardInner(page, meta, choice, o)}</div>${answer}</aside></div></section>`;
  }
  /** The cover card's figure: with two or more packages where the price starts, else what is paid ("$1 a month").
   *  Sales item 329, live check Dec 20: the page load drew it one way and the editor's redraw another ("$0" for one
   *  monthly package until a reload), so both call this. */
  function glanceWords(page, meta, choice, total) {
    return pkgsOf(page).length > 1 ? fromWords(page, meta) : acceptWords(page, choice || defaultChoice(page), total);
  }
  function coverHtml(page, o, T, meta, choice) {
    const c = page.cover || {};
    const photo = page.design === 'photo' && /^https:\/\//.test(String(c.photo_url || '')) ? ` style="--pp-photo:url('${esc(String(c.photo_url).replace(/'/g, '%27'))}')"` : '';
    const pk = pkgsOf(page);
    const k = pk.length > 1 ? `${cap(WORDS[pk.length] || String(pk.length))} packages` : 'Your total';
    const v = glanceWords(page, meta, choice, T.total);   // sales item 291: "From $150 a month" when every package is monthly; 329: one monthly package reads "$1 a month", not $0
    const lb = liveBy(page);
    return `<section class="pp-cover${photo ? ' has-photo' : ''}"${photo}><div class="pp-in pp-cover-in"><div>${W(o, 'cover.eyebrow', c.eyebrow, 'A proposal for their business', 'p', 'pp-eyebrow')}${W(o, 'cover.title', c.title, 'The headline, like A new website for Corner Café', 'h1', 'pp-title')}${W(o, 'cover.sub', c.sub, 'Prepared for them by you, and the date', 'p', 'pp-sub')}</div><div class="pp-glance"><p class="k">${esc(k)}</p><p class="v" data-pp-glance>${esc(v)}</p>${lb ? `<p class="live">${esc('Live by ' + lb)}</p>` : ''}</div></div></section>`;
  }
  function topHtml(o, T, page, choice) {
    const steps = Array.isArray(o.steps) ? o.steps : null;
    const now = steps ? steps.findIndex((s) => s.state === 'now') : -1;
    const mk = o.studio ? `<p class="pp-who"><span class="pp-mk" aria-hidden="true">${esc(String(o.studio).trim().charAt(0).toUpperCase())}</span><span>${esc(o.studio)}</span></p>` : '<p class="pp-who"></p>';
    const st = steps ? `<ol class="pp-steps" aria-label="Your steps">${steps.map((s, i) => `<li class="${s.state}"${s.state === 'now' ? ' aria-current="step"' : ''}><span class="n" aria-hidden="true">${s.state === 'done' ? '✓' : i + 1}</span><span>${esc(s.state === 'done' ? (s.done || s.label) : s.label)}</span></li>`).join('')}</ol><span class="pp-top-step">Step ${now + 1 || 1} of ${steps.length}</span>` : '<span style="margin-left:auto"></span>';
    const cta = o.locked ? '' : `<span class="pp-top-total" aria-hidden="true"><span>Your total</span><b data-pp-all>${esc(acceptWords(page, choice, T.total))}</b></span><a class="pp-btn pp-sm" href="#pp-price" data-pp-go>Review and accept</a>`;
    return `<header class="pp-top"><div class="pp-in pp-top-in">${mk}${st}${cta}</div></header>`;
  }
  /** The whole page. p: the proposal as the server sends it (page, line_items, terms...).
   *  o: { studio, steps, edit, locked, choice, answer (the Accept area's HTML), dep, foot } */
  function render(p, o) {
    o = o || {};
    const page = p.page;
    const meta = splitLI(p.line_items).meta;
    const choice = cleanChoice(page, o.choice || (page.chosen && page.chosen.at ? page.chosen : defaultChoice(page)));
    const T = totals(choiceLines(page, choice), meta);
    const ctx = { page, meta, choice, terms: p.terms || '' };
    let n = 0, alt = false;
    const body = (page.sections || []).map((s, i) => { if (!shows(s, o)) return ''; if (s.kind !== 'letter') n++; alt = !alt; return sectionHtml(s, i, n, alt, o, ctx); }).join('');
    const bar = o.locked || o.edit ? '' : `<div class="pp-bar" role="region" aria-label="Your total"><span class="t"><b data-pp-all>${esc(acceptWords(page, choice, T.total))}</b><span data-pp-words>${esc(choiceWords(page, choice) || 'Your total')}</span></span><a class="pp-btn pp-sm" href="#pp-answer" data-pp-go>Review</a></div>`;
    return `<div class="pp${o.edit ? ' edit' : ''}" data-design="${esc(page.design || 'photo')}">${topHtml(o, T, page, choice)}${coverHtml(page, o, T, meta, choice)}${body}<footer class="pp-foot">${esc(o.foot || (o.studio ? `Prepared by ${o.studio}. This link is just for you.` : 'This link is just for you.'))}</footer>${bar}</div>`;
  }
  /** Make the client's choices live: picking a package or ticking an add-on redraws the
   *  card, the totals, the parts and the bars. Returns { choice() }. */
  function wire(el, p, o) {
    o = o || {};
    const page = p.page;
    const meta = splitLI(p.line_items).meta;
    let choice = cleanChoice(page, o.choice || defaultChoice(page));
    const q = (s) => el.querySelectorAll(s);
    const read = () => {
      const pk = el.querySelector('input[name="pp-pkg"]:checked');
      return cleanChoice(page, { package: pk ? pk.value : null, addons: [...q('input[name="pp-add"]:checked')].map((x) => x.value) });
    };
    const redraw = (fromPkg) => {
      choice = read();
      const T = totals(choiceLines(page, choice), meta);
      const card = el.querySelector('[data-pp-card]'); if (card) card.innerHTML = cardInner(page, meta, choice, o);
      if (fromPkg) { const fs = el.querySelector('[data-pp-adds]'); if (fs) { fs.outerHTML = addsHtml(page, o, choice); } }
      q('[data-pp-total]').forEach((x) => { x.textContent = money(T.total); });
      q('[data-pp-all]').forEach((x) => { x.textContent = acceptWords(page, choice, T.total); });   // sales item 329: the bars say what is paid, monthly too
      q('[data-pp-words]').forEach((x) => { x.textContent = choiceWords(page, choice) || 'Your total'; });
      q('[data-pp-glance]').forEach((x) => { x.textContent = glanceWords(page, meta, choice, T.total); });   // sales item 329: the cover's figure follows too
      const parts = partsFor(meta, T.total); const pl = el.querySelector('[data-pp-parts]');
      if (parts && pl) pl.querySelectorAll('.pa').forEach((x, i) => { if (parts[i]) x.textContent = money(parts[i].amount_cents); });
      q('.pp-answer [data-pp-accept-total]').forEach((x) => { x.textContent = acceptWords(page, choice, T.total); });   // sales item 291: and what follows each month
      const say = el.querySelector('[data-pp-say]'); if (say) say.textContent = `Your total is now ${acceptWords(page, choice, T.total)}.`;
      if (typeof o.onChange === 'function') o.onChange(choice, T);
    };
    el.addEventListener('change', (e) => { const t = e.target; if (t && t.name === 'pp-pkg') redraw(true); else if (t && t.name === 'pp-add') redraw(false); });
    el.querySelectorAll('[data-pp-go]').forEach((a) => a.addEventListener('click', (e) => {
      const to = el.querySelector(a.getAttribute('href') === '#pp-answer' ? '.pp-answer' : '#pp-price');
      if (!to) return; e.preventDefault(); to.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      const nm = to.querySelector('input:not([disabled])') || el.querySelector('.pp-answer input:not([disabled])'); if (nm) setTimeout(() => nm.focus({ preventScroll: true }), 350);
    }));
    document.body.classList.toggle('has-pp-bar', !!el.querySelector('.pp-bar'));
    return { choice: () => choice, totals: () => totals(choiceLines(page, choice), meta) };
  }
  root.ProposalPage = { render, wire, cardInner, money, esc, totals, splitLI, defaultChoice, cleanChoice, choiceLines, fromCents, fromPrice, fromWords, glanceWords, choiceRecurring, acceptWords, everyOf, choiceWords, hasChoices, scheduleAmounts, partWhen, partsFor, qtyR, lineCents };
})(typeof window !== 'undefined' ? window : globalThis);
