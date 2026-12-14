// ── Home's question box knows your money and your sales (sales item 249, Dec 2026) ─────────
// "Have a question?" on Home knew only the website: "Who owes me?" or "Which proposals are still
// out?" got "I don't have anything measured on that yet" (the Nov 29 review, file 09, finding 3;
// Salesforce Starter and free HubSpot now lead with this). A money or sales question is answered
// here from the reads Home, Documents and Invoices already make: who owes you (/sales/receivables),
// what is out with clients and what they said yes to (/sales/documents), your open deals, what you
// won and what came in this month (/sales/summary, /sales/deals), and your customers (Home's own
// count and list). Each answer names its rows, each a link to that row, and says what it drew on.
// It only reads: GETs through Home's own helper at the studio's own level (Home is never inside a
// client), so a team member is answered from exactly what their role reads anyway, and a read their
// role can't make is said so, never guessed around. Every other question goes to the website's
// helper as before. agency.html loads this file on the first ask, so Home's first visit is as light.
(function () {
  if (window.ddsHomeAsk) return;

  /* home-ask-pure:start — no DOM; tests/presence/home_ask_249_test.mjs runs this exact text */
  const HA_OPEN = ['lead', 'qualified', 'proposal', 'contract'];
  const HA_STAGE = { lead: 'New lead', qualified: 'Qualified', proposal: 'Proposal sent', contract: 'Agreement out' };
  const HA_DOC = { proposal: ['proposal', 'proposals', 'Proposal'], estimate: ['estimate', 'estimates', 'Estimate'], contract: ['agreement', 'agreements', 'Agreement'] };
  const HA_SHOW = 6;   // rows an answer lists; the rest are a link away
  // the shell's one money format (shell-kit.js ddsMoney): whole dollars, or with cents
  function haMoney(c) {
    const n = Math.round(Number(c) || 0), a = Math.abs(n), w = Math.floor(a / 100), p = a % 100;
    return (n < 0 ? '-' : '') + '$' + String(w).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (p ? '.' + (p < 10 ? '0' : '') + p : '');
  }
  const haCount = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
  const haIs = (n) => (n === 1 ? 'is' : 'are');
  const haNo = (n) => { const v = Math.trunc(Number(n)); return v > 0 ? '#' + String(v).padStart(4, '0') : ''; };
  const haYmd = (s) => /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  const haDay = (ymd) => { const m = haYmd(ymd); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''; };
  const haDays = (from, to) => { const a = haYmd(from), b = haYmd(to); return a && b ? Math.round((Date.UTC(+b[1], +b[2] - 1, +b[3]) - Date.UTC(+a[1], +a[2] - 1, +a[3])) / 86400000) : null; };
  const haMonth = (ymd) => { const m = haYmd(ymd); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, 15)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }) : ''; };
  const haDeal = (id) => '/pipeline.html?deal=' + encodeURIComponent(id);

  /** What a question asks about, or null when it isn't about money or sales (the website's helper
   *  answers those). { kind: owed | out | yes | deals | won | paid | customers, late?, only? } */
  function haKind(question) {
    const t = ' ' + String(question || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9'$ ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    const has = (re) => re.test(t);
    // sales item 359 (review Dec 13, 03 #7): a question about the website is the website helper's, however
    // it is put ("How do I win more customers from Google?", "Is my site closed on Sundays?", "Is my
    // pipeline page slow?" all got a money answer)
    if (has(/ (site|sites|website|websites|webpage|page|pages|google|seo|visit|visits|visited|visitors?|traffic|hours|domain|online) /)) return null;
    const late = has(/ (overdue|past due|late) /);
    if (has(/ (owe|owes|owed|owing|unpaid|outstanding|receivables?|overdue|past due) /)
      || has(/ (hasn'?t|haven'?t|has not|have not|not|never|yet to|still to) (yet )?(been )?(paid|pay) (?!attention)/)   // "not paid attention" is no money question
      || (has(/ invoices? /) && has(/ (open|due|waiting|unpaid|late|out|sent|chase|left) /))) return { kind: 'owed', late };
    const only = Object.keys(HA_DOC).filter((k) => has(new RegExp(' (' + HA_DOC[k][0] + 's?' + (k === 'estimate' ? '|quotes?' : k === 'contract' ? '|contracts?' : '') + ') ')));
    if (only.length) {
      const yes = has(/ (signed|accepted|approved|said yes|agreed|yeses) /) && !has(/ (out|waiting|pending|still|unsigned|open|outstanding|haven'?t|hasn'?t|not) /);
      return { kind: yes ? 'yes' : 'out', only: only.length === 1 ? only[0] : '' };
    }
    const won = has(/ (won|win|wins|winning|closed|sold|sell|sales) /);
    if (has(/ (deals?|pipeline|opportunity|opportunities) /)) return { kind: won ? 'won' : 'deals' };
    if (won) return { kind: 'won' };
    // enquiries, leads and photos come in too: "came in", "come in", "coming in" and "received" are
    // money only beside a money word, or as "how much came in" (the PR 693 review)
    const arrived = has(/ (came|come|coming) in /) || has(/ received /);
    if (has(/ (paid me|paid us|got paid|been paid|money in|payments?|income|revenue|earned|earnings|takings) /)
      || (arrived && (has(/ (money|paid|payments?|dollars?|invoices?|income|revenue) /) || has(/ how much (has |have )?(came|come|coming) in /)))
      || (has(/ how much /) && has(/ (make|made|earn|bring|brought|billed) /))) return { kind: 'paid' };
    // customers who visit the site, or see a page, are the website helper's to answer
    if (has(/ (customers?|clients?) /) && has(/ (how many|number of|count|list|who are|which|all my|do i have|have i got) /)
      && !has(/ (visit|visits|visited|visiting|visitors?|site|sites|website|websites|page|pages|traffic) /)) return { kind: 'customers' };
    return null;
  }

  // ── each answer: { say, rows: [{ label, sub, href, late }], more: { label, href } | null, from: [what it read] } ──
  // x: { today: 'YYYY-MM-DD' (the studio's day), dayOf(iso) → its day on the studio's calendar }

  /** Who owes you: the open invoices that went out (a payment on its way through Stripe isn't owed). */
  function haOwed(d, k, x) {
    const open = (Array.isArray(d && d.items) ? d.items : []).filter((i) => i && !(i.state === 'processing' || i.processing_since));
    const isLate = (i) => i.state === 'overdue' || i.overdue === true;
    const list = (k.late ? open.filter(isLate) : open).slice().sort((a, b) => (isLate(b) - isLate(a)) || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')));
    const sum = (l) => l.reduce((n, i) => n + (Number(i.amount_cents) || 0), 0);
    const total = sum(list), late = sum(list.filter(isLate)), coming = Number(d && d.processing_cents) || 0;
    let say;
    if (!list.length) say = k.late ? (open.length ? `Nothing is overdue. ${haCount(open.length, 'invoice')} ${haIs(open.length)} waiting, none of them late.` : 'Nothing is overdue, and nobody owes you anything right now.') : 'Nobody owes you anything right now.';
    else if (k.late) say = `${haCount(list.length, 'invoice')} ${haIs(list.length)} overdue, ${haMoney(total)} in all.`;
    else say = `${haCount(list.length, 'invoice')} ${haIs(list.length)} waiting on payment, ${haMoney(total)} in all.${late ? ` ${haMoney(late)} of it is overdue.` : ''}`;
    if (coming > 0 && !k.late) say += ` ${haMoney(coming)} is on its way to you through Stripe.`;
    const rows = list.slice(0, HA_SHOW).map((i) => {
      const gone = i.due_date ? haDays(i.due_date, x.today) : null;
      const when = !i.due_date ? 'due on receipt' : isLate(i) ? (gone > 0 ? `${haCount(gone, 'day')} late` : 'due today') : gone === 0 ? 'due today' : `due ${haDay(i.due_date)}`;
      return { label: String(i.customer || i.deal || i.title || 'An invoice'), sub: [haNo(i.number), haMoney(i.amount_cents), when].filter(Boolean).join(' · '), href: i.deal_id ? haDeal(i.deal_id) + '&dtab=billing' : '/invoices.html', late: isLate(i) };
    });
    return { say, rows, more: { label: list.length > rows.length ? `See all ${list.length} on Invoices` : 'Open Invoices', href: '/invoices.html' }, from: ['Who owes you'] };
  }

  // a document's name, as the Documents page gives it: a bare "Proposal" reads as its deal's title
  const haDocName = (s) => (/^(proposal|estimate|agreement|service agreement|contract)$/i.test(String(s.title || '').trim()) && s.deal_title ? s.deal_title : (s.title || (HA_DOC[s.kind] || HA_DOC.proposal)[2]));
  const haDocRow = (s, x, when) => ({ label: String(haDocName(s)), sub: [(HA_DOC[s.kind] || HA_DOC.proposal)[2], s.business || s.person || '', haMoney(s.amount_cents), when].filter(Boolean).join(' · '), href: s.deal_id ? haDeal(s.deal_id) + '&dtab=billing' : '/documents.html', late: false });

  /** What is out with clients: sent and not answered yet (Documents' own Out), the longest waiting first. */
  function haOut(d, k, x) {
    const all = Array.isArray(d && d.items) ? d.items : [];
    const out = all.filter((s) => s && (s.state === 'out' || s.state === 'opened'));
    const list = (k.only ? out.filter((s) => s.kind === k.only) : out).slice().sort((a, b) => String(a.sent_at || '').localeCompare(String(b.sent_at || '')));
    const words = k.only ? HA_DOC[k.only] : ['document', 'documents'];
    const others = out.length - list.length, opened = list.filter((s) => s.state === 'opened').length;
    const seen = list.length === 1 ? (opened ? 'It has been opened.' : 'It hasn’t been opened yet.')
      : opened === list.length ? 'All of them have been opened.' : opened ? `${opened} ${opened === 1 ? 'has' : 'have'} been opened.` : 'None has been opened yet.';
    let say = list.length
      ? `${haCount(list.length, words[0], words[1])} ${haIs(list.length)} out with clients, worth ${haMoney(list.reduce((n, s) => n + (Number(s.amount_cents) || 0), 0))}. ${seen}`
      : `No ${words[1]} are out with clients right now.`;
    if (others > 0) say += ` ${haCount(others, 'other document')} ${haIs(others)} out too.`;
    if (d && d.partial) say += ' Only your newest documents were read, so this may be short.';
    const rows = list.slice(0, HA_SHOW).map((s) => {
      const sent = s.sent_at ? x.dayOf(s.sent_at) : '', waited = sent ? haDays(sent, x.today) : null;
      return haDocRow(s, x, [sent ? (waited > 0 ? `sent ${haCount(waited, 'day')} ago` : 'sent today') : '', s.state === 'opened' ? 'opened' : 'not opened yet'].filter(Boolean).join(', '));
    });
    return { say, rows, more: { label: list.length > rows.length ? `See all ${list.length} on Documents` : 'Open Documents', href: '/documents.html' }, from: ['Documents'] };
  }

  /** What clients said yes to this month: accepted or signed on a day in this month, as Documents' "Yes this month". */
  function haYes(d, k, x) {
    const month = String(x.today).slice(0, 7);
    const list = (Array.isArray(d && d.items) ? d.items : []).filter((s) => s && (s.state === 'accepted' || s.state === 'signed') && s.decided_at && x.dayOf(s.decided_at).slice(0, 7) === month && (!k.only || s.kind === k.only))
      .sort((a, b) => String(b.decided_at).localeCompare(String(a.decided_at)));
    const cents = list.filter((s) => s.kind !== 'contract').reduce((n, s) => n + (Number(s.amount_cents) || 0), 0);
    const say = list.length ? `${haCount(list.length, 'yes', 'yeses')} this month${cents ? `, ${haMoney(cents)} in proposals and estimates` : ''}.` : 'Nothing has been accepted or signed yet this month.';
    const rows = list.slice(0, HA_SHOW).map((s) => haDocRow(s, x, `${s.state === 'signed' ? 'signed' : 'accepted'} ${haDay(x.dayOf(s.decided_at))}`));
    return { say, rows, more: { label: 'Open Documents', href: '/documents.html' }, from: ['Documents'] };
  }

  const haWonDeal = (deal) => !!(deal && (deal.converted_client_id || deal.converted_at || deal.stage === 'won' || deal.stage === 'converted'));
  const haStageWords = (summary) => { const o = Object.assign({}, HA_STAGE); for (const s of (summary && Array.isArray(summary.by_stage) ? summary.by_stage : [])) if (s && s.stage && s.label) o[s.stage] = String(s.label); return o; };

  /** Your open deals: the count and value Home's Numbers show, the biggest first. */
  function haDeals(deals, summary, k, x) {
    const names = haStageWords(summary);
    const open = (Array.isArray(deals) ? deals : []).filter((deal) => deal && deal.id && HA_OPEN.indexOf(deal.stage) >= 0 && !haWonDeal(deal))
      .sort((a, b) => (Number(b.expected_value_cents) || 0) - (Number(a.expected_value_cents) || 0));
    const sum = summary && summary.open && typeof summary.open.count === 'number' ? summary.open : { count: open.length, value_cents: open.reduce((n, deal) => n + (Number(deal.expected_value_cents) || 0), 0) };
    const say = sum.count ? `You have ${haCount(sum.count, 'open deal')}, ${haMoney(sum.value_cents)} in play.${sum.count > open.length ? ` These are the biggest of your newest ${open.length}.` : ''}` : 'You have no open deals right now.';
    const rows = open.slice(0, HA_SHOW).map((deal) => {
      const due = deal.next_step && deal.next_step_at ? haDays(x.today, deal.next_step_at) : null;
      return { label: String(deal.title || 'A deal'), sub: [names[deal.stage] || deal.stage, Number(deal.expected_value_cents) ? haMoney(deal.expected_value_cents) : 'no value yet', deal.next_step ? `next: ${String(deal.next_step).trim()}${due != null && due < 0 ? ', overdue' : ''}` : ''].filter(Boolean).join(' · '), href: haDeal(deal.id), late: due != null && due < 0 };
    });
    return { say, rows, more: { label: 'Open Pipeline', href: '/pipeline.html' }, from: ['Pipeline'] };
  }

  /** What you won this month: Home's own Won this month, and the deals behind it. */
  function haWon(deals, summary, k, x) {
    const month = String(x.today).slice(0, 7), wm = summary && summary.won_month;
    const list = (Array.isArray(deals) ? deals : []).filter((deal) => haWonDeal(deal) && x.dayOf(deal.converted_at || deal.updated_at).slice(0, 7) === month)
      .sort((a, b) => String(b.converted_at || b.updated_at || '').localeCompare(String(a.converted_at || a.updated_at || '')));
    const n = wm && typeof wm.count === 'number' ? wm.count : list.length, cents = wm && typeof wm.value_cents === 'number' ? wm.value_cents : list.reduce((s, deal) => s + (Number(deal.expected_value_cents) || 0), 0);
    const say = n ? `You won ${haCount(n, 'deal')} this month, ${haMoney(cents)} in all.` : 'Nothing won yet this month.';
    const rows = list.slice(0, HA_SHOW).map((deal) => ({ label: String(deal.title || 'A deal'), sub: [Number(deal.expected_value_cents) ? haMoney(deal.expected_value_cents) : '', `won ${haDay(x.dayOf(deal.converted_at || deal.updated_at))}`].filter(Boolean).join(' · '), href: haDeal(deal.id), late: false }));
    return { say, rows, more: { label: 'Open Pipeline', href: '/pipeline.html' }, from: ['Won this month'] };
  }

  /** What came in this month: Home's own Money in (Analytics' figure), and the invoices paid this month. */
  function haPaid(summary, recv, k, x) {
    const month = String(x.today).slice(0, 7), mi = summary && summary.money_in;
    const paid = (Array.isArray(recv && recv.paid) ? recv.paid : []).filter((i) => i && i.paid_at && x.dayOf(i.paid_at).slice(0, 7) === month)
      .sort((a, b) => String(b.paid_at).localeCompare(String(a.paid_at)));
    const kept = (i) => Math.max(0, (Number(i.amount_cents) || 0) - (Number(i.refunded_cents) || 0));
    let say;
    if (mi && typeof mi.cents === 'number') {
      const last = Number(mi.last_cents) || 0, lastMonth = String(mi.last_label || '').split(' ')[0];
      say = (mi.cents ? `${haMoney(mi.cents)} came in this month` : 'Nothing has come in yet this month') + (lastMonth ? `, against ${haMoney(last)} in ${lastMonth}.` : '.');
    } else say = paid.length ? `Invoices paid this month come to ${haMoney(paid.reduce((n, i) => n + kept(i), 0))}.` : 'No invoice has been paid yet this month.';
    if (paid.length) say += ` ${haCount(paid.length, 'invoice')} ${paid.length === 1 ? 'was' : 'were'} paid.`;
    const rows = paid.slice(0, HA_SHOW).map((i) => ({ label: String(i.deal || i.title || 'An invoice'), sub: [haMoney(kept(i)), `paid ${haDay(x.dayOf(i.paid_at))}`].join(' · '), href: i.deal_id ? haDeal(i.deal_id) + '&dtab=billing' : '/invoices.html', late: false }));
    return { say, rows, more: { label: 'Open Invoices', href: '/invoices.html' }, from: ['Money in', 'Invoices'] };
  }

  /** Your customers: Home's own count (the Customers page's), and their records by name. */
  function haCustomers(count, list) {
    const seen = new Set(), people = [];
    for (const c of Array.isArray(list) ? list : []) { if (!c || !c.client_id || seen.has(String(c.client_id))) continue; seen.add(String(c.client_id)); people.push(c); }
    people.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const n = typeof count === 'number' ? count : people.length;
    const say = n ? `You have ${haCount(n, 'customer')}.` : 'You have no customers yet.';
    const rows = people.slice(0, HA_SHOW).map((c) => ({ label: String(c.name || c.email || 'A customer'), sub: c.email && c.name ? String(c.email) : '', href: c.customer_site_id ? '/crm.html?client=' + encodeURIComponent(c.customer_site_id) : '/crm.html?client_id=' + encodeURIComponent(c.client_id), late: false }));
    return { say, rows, more: { label: n > rows.length ? `See all ${n} on Customers` : 'Open Customers', href: '/customers.html' }, from: ['Customers'] };
  }
  /* home-ask-pure:end */

  // ── the reads, all GETs, through Home's own helper ──────────────────────────────────────
  // o: { get(path) → { ok, status, body }, recvPath, summaryPath, today, dayOf(iso), customers() → { count, list } | null }
  const WHAT = { recv: 'who owes you', docs: 'your documents', deals: 'your deals', summary: 'your numbers', customers: 'your customers' };
  const NEEDS = { owed: ['recv'], out: ['docs'], yes: ['docs'], deals: ['deals', 'summary'], won: ['deals', 'summary'], paid: ['summary', 'recv'], customers: [] };
  async function answer(question, o) {
    const k = haKind(question);
    if (!k) return null;
    const path = { recv: o.recvPath, docs: '/sales/documents?today=' + encodeURIComponent(o.today), deals: '/sales/deals?limit=100&with=names', summary: o.summaryPath, customers: '/studio/customers' };
    const kept = k.kind === 'customers' && o.customers ? o.customers() : null;
    const want = NEEDS[k.kind].concat(k.kind === 'customers' && !kept ? ['customers'] : []);
    const got = {};
    const said = await Promise.all(want.map(async (w) => {
      let r; try { r = await o.get(path[w]); } catch (_) { r = { ok: false, status: 0 }; }
      if (r && r.ok && r.body) { got[w] = r.body.data; return null; }
      // a team member's role decides what they read; the answer says so rather than guess around it
      if (r && (r.status === 401 || r.status === 403)) return { say: `Your role here doesn’t include ${WHAT[w]}, so I can’t answer that. The studio’s owner can.`, rows: [], more: null, from: [] };
      return { say: `I couldn’t read ${WHAT[w]} just now. Nothing’s wrong; try again in a moment.`, rows: [], more: null, from: [] };
    }));
    const stop = said.find(Boolean);
    if (stop) return stop;
    const x = { today: o.today, dayOf: o.dayOf };
    if (k.kind === 'owed') return haOwed(got.recv, k, x);
    if (k.kind === 'out') return haOut(got.docs, k, x);
    if (k.kind === 'yes') return haYes(got.docs, k, x);
    if (k.kind === 'deals') return haDeals(got.deals, got.summary, k, x);
    if (k.kind === 'won') return haWon(got.deals, got.summary, k, x);
    if (k.kind === 'paid') return haPaid(got.summary, got.recv, k, x);
    const c = kept || { count: null, list: got.customers };
    return haCustomers(c.count, Array.isArray(c.list) ? c.list : (c.list && Array.isArray(c.list.customers) ? c.list.customers : []));
  }

  // ── the answer in Home's box: the words, the rows (each a link to its row), where to see all, what it read ──
  let styled = false;
  function paint(box, a) {
    if (!styled) { styled = true; const st = document.createElement('style'); st.textContent = '.answer .ha-rows,.answer .ha-more{white-space:normal}.answer .ha-rows{margin-top:8px}'
      // a narrow screen: the name keeps its room and the line under it wraps below, never squeezing the name to a letter
      + '.answer .ha-rows a{flex-wrap:wrap;row-gap:2px}.answer .ha-rows a>span:first-child{flex:1 1 12em;min-width:0}.answer .ha-rows .rn{white-space:normal;flex:0 1 auto;min-width:0}'; document.head.appendChild(st); }
    box.textContent = a.say;
    if (a.rows && a.rows.length) {
      const wrap = document.createElement('div'); wrap.className = 'rrows ha-rows';
      for (const r of a.rows) {
        const link = document.createElement('a'); link.href = r.href; link.setAttribute('data-noscope', '1');
        const name = document.createElement('span'); name.textContent = r.label; if (r.late) name.className = 'late';
        const sub = document.createElement('span'); sub.className = 'rn' + (r.late ? ' due' : ''); sub.textContent = r.sub;
        link.append(name, sub); wrap.appendChild(link);
      }
      box.appendChild(wrap);
    }
    if (a.more) {
      const p = document.createElement('div'); p.className = 'rfoot ha-more';
      const m = document.createElement('a'); m.href = a.more.href; m.setAttribute('data-noscope', '1'); m.textContent = a.more.label + ' →';
      p.appendChild(m); box.appendChild(p);
    }
    if (a.from && a.from.length) {
      const s = document.createElement('div'); s.className = 'srcs';
      const l = document.createElement('span'); l.className = 'lbl'; l.textContent = 'Drew on:'; s.appendChild(l);
      for (const f of a.from) { const c = document.createElement('span'); c.className = 'src'; c.textContent = f; s.appendChild(c); }
      box.appendChild(s);
    }
  }

  window.ddsHomeAsk = { kind: haKind, answer, paint };
})();
