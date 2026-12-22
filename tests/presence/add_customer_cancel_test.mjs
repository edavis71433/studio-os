// Add a customer: Cancel while it says "Saving…" (second read of claude/small-faults-868, Dec 22 2026, findings 15 and 16).
//   deno run --allow-read tests/presence/add_customer_cancel_test.mjs
// The box asked the server "is this someone you already have?" and saved when the answer came, whatever had become of the
// box by then: closed with Cancel, they were saved and emailed an invitation all the same; opened for somebody else, that
// person was. This holds:
//   · an answer that comes after Cancel saves nobody, and leaves the box opened next alone;
//   · Cancel while the save itself is on its way: they are saved, the page says so, and nothing more is started or sent;
//   · a deal already on its way is made from their own enquiry, never from the one opened meanwhile;
//   · a question whose file never answers says so after ten seconds, and Save works again.
// The two real files run here on a stand-in page: the elements their own markup names, and a clock this file moves.
const read = (p) => Deno.readTextFileSync(new URL('../../' + p, import.meta.url));
let pass = 0; const fails = [];
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('ok    ' + name); } else { fails.push(name); console.log('FAIL  ' + name + (extra ? '\n        ' + extra : '')); } };
const same = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), 'got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want));
const tick = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** A page with the box on it. `answers` says what each request is answered with; one held back waits for let(at). */
function page({ askFile = 'comes' } = {}) {
  const ids = {}, sent = [], said = [], held = [], timers = [];
  let askFileIs = askFile;
  const make = (id = '') => {
    const e = { id, value: '', checked: false, hidden: false, disabled: false, style: {}, textContent: '', open: false, focus() {}, select() {}, addEventListener() {}, setAttribute() {}, contains: () => true, querySelectorAll: () => [], close() { e.open = false; }, showModal() { e.open = true; }, requestSubmit() { return e.onsubmit({ preventDefault() {} }); } };
    let html = '';
    Object.defineProperty(e, 'innerHTML', { get: () => html, set(v) { html = String(v); for (const m of html.matchAll(/ id="([^"]+)"/g)) ids[m[1]] = make(m[1]); } });
    Object.defineProperty(e, 'firstChild', { get: () => e });
    return e;
  };
  const document = {
    activeElement: null, body: make(), createElement: () => make(), getElementById: (id) => ids[id] || null, querySelector: () => make(),
    head: { appendChild(s) { if (!s.src) return; if (askFileIs === 'hangs') return; run('customer-ask.js'); s.onload(); } },
  };
  document.body.appendChild = () => {};
  const window = {};
  const clock = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  const run = (file) => new Function('window', 'document', 'setTimeout', read(file))(window, document, clock);
  run('customer-add.js');
  const request = (method, path, body) => new Promise((yes) => { sent.push({ at: method + ' ' + path.replace(/\?.*/, ''), path, body }); held.push({ at: path.replace(/\?.*/, ''), yes }); });
  const box = window.ddsAddCustomer.mount({ request, toast: (m, bad) => said.push((bad ? '! ' : '') + m), done() {} }) || window.ddsAddCustomer;
  return {
    $: (id) => ids[id], sent, said, open: (o) => (box.open || window.ddsAddCustomer.open)(o),
    /** answers the oldest waiting request to this path */
    async let(path, data, status = 200) { const i = held.findIndex((h) => h.at === path); if (i < 0) throw new Error('nothing waits at ' + path + ': ' + held.map((h) => h.at)); const [h] = held.splice(i, 1); h.yes({ ok: status < 300, status, body: status < 300 ? { data } : data }); await tick(); },
    async save() { ids.custForm.requestSubmit(); await tick(); },
    cancel() { ids['cu-cancel'].onclick(); },
    async wait(ms) { for (const t of timers.splice(0)) if (t.ms <= ms) t.fn(); else timers.push(t); await tick(); },
    askFile(now) { askFileIs = now; },
    writes: () => sent.filter((s) => s.at.startsWith('POST')).map((s) => s.at),
  };
}
const enquiry = (who) => ({ prefill: { name: who, email: who.toLowerCase() + '@made-up.example' }, enquiry: { id: 'lead-' + who, phone: '' } });
const CID = 'cccccccc-0000-4000-8000-000000000001', CHECK = '/sales/people/check', SAVE = '/sales/customers', INVITE = `/sales/customers/${CID}/invite`;
const saved = { saved: true, created: true, client_id: CID };

{ // as it always was: nobody cancels
  const p = page(), e = enquiry('Erin'); e.enquiry.found_via = 'google'; p.open(e); await p.save();
  await p.let(CHECK, { matches: [] }); await p.let(SAVE, saved); await p.let('/sales/contacts', { id: 'c1' }); await p.let('/sales/deals', { id: 'd1' }); await p.let(INVITE, { invited: true });
  same('A1 with no Cancel they are saved, with their deal and the invitation', p.writes(), ['POST ' + SAVE, 'POST /sales/contacts', 'POST /sales/deals', 'POST ' + INVITE]);
  ok('A2 …and the box says so', p.$('cust-done').innerHTML.includes('Saved to your customers'), p.$('cust-done').innerHTML);
  const by = (at) => p.sent.find((s) => s.at === 'POST ' + at).body;
  same('A3 …how she found you goes with her to the contact and the deal', [by('/sales/contacts').found_via, by('/sales/deals').found_via, by('/sales/deals').source_submission_id], ['google', 'google', 'lead-Erin']);
}
{ // Cancel while the check is out
  const p = page(); p.open(enquiry('Erin')); await p.save(); p.cancel();
  await p.let(CHECK, { matches: [] });
  same('B1 Cancel while it checks: nobody is saved, and nobody is emailed', p.writes(), []);
}
{ // Cancel, and the check fails
  const p = page(); p.open(enquiry('Erin')); await p.save(); p.cancel();
  await p.let(CHECK, { message: 'down' }, 502);
  same('B2 …the same when the check couldn’t be answered', p.writes(), []);
}
{ // Cancel, then the box for somebody else
  const p = page(); p.open(enquiry('Erin')); await p.save(); p.cancel(); p.open(enquiry('Bob'));
  await p.let(CHECK, { matches: [] });
  same('C1 the box opened for Bob meanwhile: nobody pressed Save, so nobody is saved', p.writes(), []);
  same('C2 …and Bob’s box is as it was opened', [p.$('cu-name').value, p.$('cu-submit').textContent, p.$('cu-submit').disabled], ['Bob', 'Save customer', false]);
}
{ // the check was quick, the save is slow
  const p = page(); let after = 0;
  p.open({ ...enquiry('Erin'), after: () => { after++; } }); await p.save(); await p.let(CHECK, { matches: [] });
  p.cancel(); p.open(enquiry('Bob')); p.$('cu-name').value = 'Bobby';
  await p.let(SAVE, saved);
  same('D1 Cancel while she is being saved: she is saved, and nothing more is started or sent', p.writes(), ['POST ' + SAVE]);
  same('D2 …the page says what there is', p.said, ['Erin had already been saved, so they’re on your Customers list. Nobody was emailed.']);
  same('D3 …Bob’s box keeps what was typed', [p.$('cu-name').value, p.$('cust-done').innerHTML], ['Bobby', '']);
  ok('D4 …and the page she was saved from is told', after === 1, String(after));
}
{ // Cancel while her deal is being made
  const p = page(); p.open(enquiry('Erin')); await p.save(); await p.let(CHECK, { matches: [] }); await p.let(SAVE, saved);
  p.cancel(); p.open(enquiry('Bob')); await p.let('/sales/contacts', { id: 'c1' }); await p.let('/sales/deals', { id: 'd1' });
  const deal = p.sent.find((s) => s.at === 'POST /sales/deals');
  same('D5 a deal already on its way is from her own enquiry, and no invitation follows', [deal.body.title, deal.body.source_submission_id, p.writes().includes('POST ' + INVITE)], ['Erin', 'lead-Erin', false]);
}
{ // Cancel while the invitation is on its way
  const p = page(); p.open(enquiry('Erin')); await p.save(); await p.let(CHECK, { matches: [] }); await p.let(SAVE, saved); await p.let('/sales/contacts', { id: 'c1' }); await p.let('/sales/deals', { id: 'd1' });
  p.cancel(); await p.let(INVITE, { invited: true });
  same('D6 an invitation already on its way is told, never “Nobody was emailed”', p.said, ['Erin had already been saved, so they’re on your Customers list. The invite went to erin@made-up.example.']);
}
{ // the save is refused after Cancel
  const p = page(); p.open(enquiry('Erin')); await p.save(); await p.let(CHECK, { matches: [] }); p.cancel(); p.open(enquiry('Bob'));
  await p.let(SAVE, { error: 'recently_deleted', message: 'Erin is in Recently deleted.', customer: { client_id: CID, name: 'Erin' } }, 409);
  same('E1 a save that was refused after Cancel asks nothing in Bob’s box, and says nothing', [p.$('cust-same').innerHTML, p.said], ['', []]);
}
{ // the questions' own file never answers
  const p = page({ askFile: 'hangs' }), twin = { id: 'x', name: 'Erin', email: 'erin@home.example', reasons: ['same name'], customer: true };
  p.open(enquiry('Erin')); await p.save(); await p.let(CHECK, { matches: [twin] });
  same('F1 while the question is on its way it says Saving…', [p.$('cu-submit').textContent, p.said], ['Saving…', []]);
  await p.wait(10000);
  same('F2 after ten seconds it says the question didn’t load, and nothing was saved', [p.said.length, /didn’t load\. Nothing was saved/.test(p.said[0] || ''), p.$('cu-submit').textContent, p.$('cu-submit').disabled, p.writes().length], [1, true, 'Save customer', false, 0]);
  p.askFile('comes'); await p.save(); await p.let(CHECK, { matches: [twin] });
  ok('F3 …and the next press asks it', p.$('cust-same').innerHTML.includes('Is this someone you already have?'), p.$('cust-same').innerHTML);
}
{ // …and the box was closed before the ten seconds
  const p = page({ askFile: 'hangs' });
  p.open(enquiry('Erin')); await p.save(); await p.let(CHECK, { matches: [{ id: 'x', name: 'Erin', reasons: ['same name'], customer: true }] }); p.cancel(); p.open(enquiry('Bob'));
  await p.wait(10000);
  same('F4 closed before then, no word about it lands on the next box', [p.said, p.$('cu-submit').textContent], [[], 'Save customer']);
}
console.log(`\nadd_customer_cancel: ${pass} passed, ${fails.length} failed`);
if (fails.length) Deno.exit(1);
