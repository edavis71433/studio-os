// ── Builder item 797: Ask for help answers everyday words (Dec 2026) ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/help_ask_797_test.mjs
// The Dec 15 review (reports/ease-of-use-2026-12-15/REVIEW.md) put 25 everyday questions to the
// studio's help box: about 7 got the right answer, 5 a wrong one and 13 nothing. These are those
// 25, asked of the real route (POST /help/ask) with no AI key, so the written help alone answers.
// REVIEW.md prints four of them ("put my website live", "who owes me money", "how do I change my
// password", "cancel an invoice"); the other 21 are reconstructed from the review's tally in the
// item's brief. At least 22 must get the right answer and none a wrong one. "Not sure" is not
// wrong: it offers Send my question. On main (0b479c62) this suite failed: 7 right, 5 wrong, 13 none.
//
// Then: 25 other wordings of the same jobs, and questions it must decline, so the 25 aren't
// answered by learning them by heart; each written answer's own question answered, so "Did you
// mean" always works; the steps for each kind of asker; and the AI step, with a stand-in for the
// model and the database: it runs only when the words weren't sure and the person pressed Ask,
// it may only pick a written answer, and the daily limit and the spend cap hold.
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };
for (const k of ['ANTHROPIC_KEY', 'ANTHROPIC_API_KEY', 'HELP_POLISH']) Deno.env.delete(k);
Deno.env.set('SUPABASE_URL', 'https://db.test'); Deno.env.set('SERVICE_ROLE_KEY', 'svc'); Deno.env.set('SUPABASE_ANON_KEY', 'anon');

// a stand-in for the database and the model: every call is remembered. The database keeps the
// presses' rows, so the count sees a press's own row as soon as it is written.
const calls = [];
let ai = { reply: '{"id":"none"}', status: 200 };
let db = { used: 0, all: 0, countOk: true, writeOk: true, spent: 0, rows: [] };
let seq = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = init.method || 'GET';
  calls.push({ u, method, body: init.body ? String(init.body) : '' });
  if (u.startsWith('https://api.anthropic.com/')) {
    const b = JSON.parse(String(init.body));
    await new Promise((r) => setTimeout(r, 5));
    return new Response(JSON.stringify({ model: b.model, content: [{ type: 'text', text: ai.reply }], usage: { input_tokens: 1500, output_tokens: 20 } }), { status: ai.status, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.includes('/rest/v1/presence_help_asks')) {
    await new Promise((r) => setTimeout(r, 1));
    if (method === 'HEAD') return db.countOk ? new Response(null, { status: 200, headers: { 'content-range': `*/${u.includes('via=eq.ai') ? db.used : db.all}` } }) : new Response(null, { status: 404 });
    if (method === 'POST') {
      if (!db.writeOk) return new Response('{"message":"no"}', { status: 500 });
      const row = { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, ...JSON.parse(String(init.body)) };
      db.rows.push(row); db.all++; if (row.via === 'ai') db.used++;
      return new Response(JSON.stringify([row]), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    const id = (/id=eq\.([0-9a-f-]{36})/.exec(u) || [])[1];
    const row = db.rows.find((r) => r.id === id);
    if (method === 'DELETE' && row) { db.rows = db.rows.filter((r) => r !== row); db.all--; if (row.via === 'ai') db.used--; }
    if (method === 'PATCH' && row) Object.assign(row, JSON.parse(String(init.body)));
    return new Response(null, { status: 204 });
  }
  if (u.includes('/rest/v1/rpc/tool_spend_today')) return new Response(JSON.stringify(db.spent), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (method === 'POST') return new Response('[{}]', { status: 201, headers: { 'Content-Type': 'application/json' } });
  return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const aiCalls = () => calls.filter((c) => c.u.startsWith('https://api.anthropic.com/'));
const kept = () => db.rows;
const fresh = (over = {}) => { calls.length = 0; db = { used: 0, all: 0, countOk: true, writeOk: true, spent: 0, rows: [], ...over }; };

const { handleHelpAsk } = await import('../../supabase/functions/presence/routes/help.ts');
const H = await import('../../supabase/functions/presence/lib/help_assistant.ts');
const U = await import('../../supabase/functions/presence/lib/help_understand.ts');
const { HOWTOS } = await import('../../supabase/functions/presence/lib/howtos.ts');
const { SMALL_MODEL } = await import('../../supabase/functions/_shared/ai_model.ts');
const ME = { kind: 'client', userId: '11111111-2222-4333-8444-555555555555', email: 'owner@example.test' };
const ask = async (q, extra = {}, who = ME) => (await (await handleHelpAsk(new Request('https://fn.test/help/ask', { method: 'POST', body: JSON.stringify({ question: q, ...extra }) }), {}, who)).json()).data;
/** An answer was given when it matched and didn't say it was unsure. */
const given = (d) => !!d && d.matched === true && d.sure !== false;

// Each question, and the answers that are right for it (a written topic, or a how-to as "howto:<id>").
const EVERYDAY = [
  ['change my opening hours', ['hours']],
  ['how do I add a photo', ['photos', 'howto:change-photo']],
  ['swap the picture on my homepage', ['howto:change-photo']],
  ['send someone a bill', ['invoice_send']],
  ['how do I get paid', ['get_paid', 'invoices']],
  ['who owes me money', ['owed', 'invoices']],
  ['add my employee so she can log in', ['team']],
  ['give my assistant access', ['team']],
  ['someone filled out my contact form where is it', ['enquiries']],
  ['how do I reply to a customer', ['reply']],
  ['make a new page', ['howto:add-page']],
  ['my site looks wrong how do I undo', ['howto:undo']],
  ['put my website live', ['publish', 'howto:publish']],
  ['connect my domain', ['domain']],
  ['how many people visited my site', ['analytics']],
  ['change my logo', ['howto:logo']],
  ['send a proposal', ['proposal']],
  ['where are my contracts', ['documents']],
  ['delete a customer', ['customer_delete']],
  ['cancel an invoice', ['invoice_void']],
  ['how do I change my password', ['password']],
  ['email all my customers', ['broadcast']],
  ['add a testimonial', ['reviews']],
  ['when is my site going to be ready', ['projects']],
  ['turn off emails', ['emails_off']],
];
// the same jobs, worded another way
const OTHER_WORDS = [
  ['what time do we open, i need to update it', ['hours']],
  ['upload a new image', ['photos', 'howto:change-photo']],
  ['replace the hero image', ['howto:change-photo']],
  ['bill a client', ['invoice_send']],
  ['invoice someone', ['invoice_send']],
  ['how do customers pay me', ['get_paid', 'invoices']],
  ['unpaid invoices', ['owed', 'invoices']],
  ['let my bookkeeper sign in', ['team']],
  ['new team member', ['team']],
  ['where do website messages go', ['enquiries']],
  ['answer an email from a client', ['reply']],
  ['add another page to my site', ['howto:add-page']],
  ['revert to yesterday’s version', ['howto:undo']],
  ['make my changes public', ['publish', 'howto:publish']],
  ['use my own web address', ['domain']],
  ['website traffic', ['analytics']],
  ['update the logo', ['howto:logo']],
  ['send a quote', ['proposal']],
  ['find the signed agreement', ['documents']],
  ['remove a client', ['customer_delete']],
  ['void a bill', ['invoice_void']],
  ['reset my password', ['password']],
  ['newsletter to everyone', ['broadcast']],
  ['show reviews on my site', ['reviews']],
  ['turn off notifications', ['emails_off']],
];
// builder item 860: bringing in a list. Contacts, Customers and Pipeline all did it, and Help had no word about it
const IMPORT_WORDS = ['import my contacts', 'how do I import a spreadsheet', 'upload my customer list', 'add customers from excel', 'import a csv', 'import my clients from another tool', 'bring my customers over from another tool', 'import deals',
  'bring in my mailing list', 'how do I add a list of people', 'import from google contacts', 'can I upload a csv of leads', 'add all my customers at once', 'transfer my customer list', 'where do I import contacts', 'import all my contacts',
  'how do I undo an import', 'bring in a list', 'import customers', 'upload a contact list', 'transfer my customers from squarespace', 'how do I transfer my contacts'];
// …and words close to those that mean something else, or could: never answered with it as if sure
const NOT_IMPORT = ['export my customer list', 'download a spreadsheet of my customers', 'import photos', 'import my website', 'import my blog posts', 'import my old invoices', 'import my calendar', 'bring back a customer I deleted', 'where is my customer list',
  'how do I bring in more customers', 'attach an excel file to an email', 'upload a spreadsheet', 'add someone to my mailing list', 'email my customer list', 'delete my contact list', 'put a price list on my site', 'turn a contact into a customer', 'add a customer', 'import',
  'transfer my customer to another studio', 'transfer my contacts out', 'transfer my clients to another company', 'how do I transfer my contacts to a new phone'];
// nothing in Studio OS's help answers these: it must say it isn't sure, never guess
const NOT_OURS = ['what is the weather today', 'how do I bake bread', 'send a text message to all my customers', 'can you build me an app', 'asdf qwer', 'tell me a joke', 'who won the game last night', 'help', 'what is the capital of France'];

async function grade(list, extra = {}) {
  const out = { right: [], wrong: [], none: [] };
  for (const [q, want] of list) {
    const d = await ask(q, extra);
    if (!given(d)) out.none.push(q);
    else if (want.includes(d.id)) out.right.push(q);
    else out.wrong.push(`${q} → ${d.id}`);
  }
  return out;
}
const say = (g) => `${g.right.length} right, ${g.wrong.length} wrong, ${g.none.length} none`;

// ═══ 1. the 25 from the Dec 15 review ═══
{
  ok('exactly the 25 questions', EVERYDAY.length === 25 && new Set(EVERYDAY.map(([q]) => q)).size === 25);
  const g = await grade(EVERYDAY);
  console.log(`   the 25: ${say(g)}`);
  if (g.wrong.length) console.log(`   wrong: ${g.wrong.join(' | ')}`);
  if (g.none.length) console.log(`   none: ${g.none.join(' | ')}`);
  ok('the 25 everyday questions: at least 22 get the right answer', g.right.length >= 22, say(g));
  ok('…and none gets a wrong one', g.wrong.length === 0, g.wrong.join(' | '));
  ok('…from the written help alone: no AI was asked, and nothing was kept while no one pressed Ask', aiCalls().length === 0 && kept().length === 0);
  const g2 = await grade(EVERYDAY, { where: 'site' });
  ok('…and the same for a business with its own website', g2.right.length >= 22 && g2.wrong.length === 0, say(g2));
}

// ═══ 2. other words, and questions that aren't ours ═══
{
  const g = await grade(OTHER_WORDS);
  console.log(`   other words: ${say(g)}`);
  if (g.wrong.length) console.log(`   wrong: ${g.wrong.join(' | ')}`);
  if (g.none.length) console.log(`   none: ${g.none.join(' | ')}`);
  ok('25 other wordings of the same jobs: at least 20 right', g.right.length >= 20, say(g));
  ok('…and none wrong', g.wrong.length === 0, g.wrong.join(' | '));
  const im = await grade(IMPORT_WORDS.map((q) => [q, ['import_list']]));
  console.log(`   bringing in a list: ${say(im)}${im.none.length ? `; none: ${im.none.join(' | ')}` : ''}`);
  ok('860: ways to ask about bringing in a list: all but two right, and none wrong', im.right.length >= IMPORT_WORDS.length - 2 && im.wrong.length === 0, `${say(im)} ${im.wrong.join(' | ')}`);
  const taken = [];
  for (const q of NOT_IMPORT) { const d = await ask(q); if (given(d) && d.id === 'import_list') taken.push(q); }
  ok('…and words close to it that mean something else are never answered with it', taken.length === 0, taken.join(' | '));
  const bare = await ask('upload a spreadsheet');
  ok('…“upload a spreadsheet” could be for Files too, so it is offered, not given', !given(bare) && (bare.near || []).some((n) => n.id === 'import_list'), JSON.stringify(bare.near));
  const guessed = [];
  for (const q of NOT_OURS) { const d = await ask(q); if (given(d)) guessed.push(`${q} → ${d.id}`); }
  ok('questions Studio OS’s help doesn’t cover get "not sure", never a guess', guessed.length === 0, guessed.join(' | '));
  const d = await ask('asdf qwer');
  ok('…saying so, with no steps and nowhere to go', d.sure === false && d.matched === false && !d.steps.length && d.go === null && /person/.test(d.answer));
}

// ═══ 3. every written answer answers its own question, so "Did you mean" always works ═══
{
  const own = [...H.HELP_TOPICS.map((t) => [t.q, t.id, t.howto ? 'howto:' + t.howto : null]), ...HOWTOS.map((h) => [h.title, 'howto:' + h.id, null])];
  const miss = [];
  for (const [q, id, fam] of own) {
    const a = H.answerHelp(q, 'studio');
    const famTopic = H.HELP_TOPICS.find((t) => t.howto && 'howto:' + t.howto === id);
    if (!(a.sure && (a.id === id || (famTopic && a.id === famTopic.id) || a.id === fam))) miss.push(`${q} → ${a.sure ? a.id : 'not sure'}`);
  }
  ok('each written answer’s own question gets it, surely', miss.length === 0, miss.join(' | '));
  for (const chip of ['Change opening hours', 'Send an invoice', 'Invite a teammate', 'Change a photo']) {
    const c = await ask(chip);
    ok(`the panel’s starter question "${chip}" is answered surely`, given(c), JSON.stringify({ id: c.id, sure: c.sure }));
  }
  const who = await ask('invite someone');
  ok('"invite someone" is Create\'s Invite someone, which asks who (PR 715)', given(who) && who.id === 'invite' && who.steps.some((s) => (s.marks || []).some((m) => m.target.includes('[data-kind="invite"]'))) && who.go.href === '/agency.html#create:invite', JSON.stringify({ id: who.id }));
  ok('…"invite a client" is the portal invite, "invite my bookkeeper" a teammate', (await ask('invite a client')).id === 'invite_client' && (await ask('invite my bookkeeper')).id === 'team');
  const d = await ask('photo');
  ok('a passing word is "not sure", with the closest answers to offer', d.sure === false && d.near.length >= 1 && d.near.every((n) => n.id && n.q), JSON.stringify(d.near));
  const pick = await ask('', { id: d.near[0].id });
  ok('…and choosing one gives that answer, whole', given(pick) && pick.id === d.near[0].id && pick.answer.length > 20);
  const bad = await ask('', { id: 'made_up_answer' });
  ok('…an id that isn’t one of ours gives no answer', !given(bad));
}

// ═══ 4. steps for who asks, Show me's presses, Take me there ═══
{
  const st = H.answerHelp('change my opening hours', 'studio'), cl = H.answerHelp('change my opening hours', 'client'), si = H.answerHelp('change my opening hours', 'site');
  ok('a studio opens the client’s website from Sites first', /^Open the client’s website/.test(st.steps[0].text) && st.steps[0].marks[0].target.includes('/sites.html') && st.go.href === '/sites.html');
  ok('…a studio inside a client, or a business, starts at Website, and Take me there opens the hours there', /^Press Website/.test(cl.steps[0].text) && cl.go.href === '/presence.html#hours' && cl.go.scoped === true && si.go.href === '/presence.html#hours');
  ok('…then Business details, the Hours card and Publish, as the drawing has it', st.steps.map((s) => s.text).slice(1).join(' / ') === 'Press Business details / Set the times in the Hours card / Press Publish');
  ok('…and the step that names the client has words for when the question names one', /\{name\}/.test(st.steps[0].named || ''));
  // builder item 774: Ask once matched pieces of words ("steam" found "team", "postcode" found "post")
  const pieces = ['design', 'signal', 'steam', 'postcode', 'facebook', 'planet', 'explain', 'homework'].map((q) => [q, H.answerHelp(q, 'studio')]).filter(([, a]) => a.sure || a.near.length);
  ok('"team" and "post" are answered, but a word that only holds a piece of one of ours finds nothing', H.answerHelp('team', 'studio').sure && H.answerHelp('post', 'studio').sure && pieces.length === 0, pieces.map(([q, a]) => `${q}: ${a.id}`).join(' | '));
  const team = H.answerHelp('give my assistant access', 'studio'), teamSite = H.answerHelp('give my assistant access', 'site');
  ok('a teammate: a studio’s Team in Settings, a business’s Team & access', team.steps.some((s) => /Team$/.test(s.text)) && teamSite.steps.some((s) => /Team & access/.test(s.text)) && teamSite.go.href === '/sharing.html');
  // builder item 860: what the answer says is what the sheet does (import-sheet.js, contacts.html openImport)
  const list = H.helpAnswerFor('import_list', 'studio');
  ok('860: bringing in a list: where, which files, that nothing is saved or sent first, and Undo', !!list && ['Contacts', 'Customers', 'Pipeline', 'Excel', 'CSV', 'before anything is saved', 'Nobody is emailed', '500', 'undone for a day'].every((w) => list.answer.includes(w)) && list.go.href === '/contacts.html', list?.answer);
  ok('…500 rows a time and a day to undo are what the code does', /var IMPORT_MAX = 500;/.test(Deno.readTextFileSync(new URL('../../import-sheet.js', import.meta.url))) && /undone for a day/.test(Deno.readTextFileSync(new URL('../../contacts.html', import.meta.url))));
  const howto = H.answerHelp('make a new page', 'site');
  ok('a how-to keeps its four steps, after the step that opens the website', howto.steps.length === 5 && howto.steps.slice(1).map((s) => s.text).join('|') === HOWTOS.find((h) => h.id === 'add-page').steps.join('|') && /^1\. /.test(howto.answer));
  // the words people read: plain, short, and every press names a page and a thing to press
  const all = [];
  for (const w of H.HELP_WHERE) for (const c of H.helpChoices()) { const a = H.helpAnswerFor(c.id, w); if (a) all.push(...a.steps.map((s) => ({ id: c.id, w, s }))); }
  const loud = all.filter(({ s }) => [s.text, ...(s.marks || []).flatMap((m) => [m.title, m.tip || ''])].some((t) => /[—()]|\s-\s|→/.test(t)));
  ok('plain words: no dashes between words, brackets or arrows in any step or tip', loud.length === 0, loud.slice(0, 3).map((x) => `${x.id}: ${x.s.text}`).join(' | '));
  const badMark = all.flatMap(({ id, s }) => (s.marks || []).filter((m) => !(m.page === '*' || /^\/[a-z-]+\.html$/.test(m.page)) || !m.target || !m.title || m.title.length > 48).map((m) => `${id}: ${m.title}`));
  ok('every press names its page, what to ring, and a short title', badMark.length === 0, badMark.slice(0, 3).join(' | '));
  const longStep = all.filter(({ s }) => s.text.length > 110);
  ok('no step is longer than a line or two', longStep.length === 0, longStep.slice(0, 2).map((x) => x.s.text).join(' | '));
  const goes = H.helpChoices().flatMap((c) => H.HELP_WHERE.map((w) => H.helpAnswerFor(c.id, w)?.go)).filter(Boolean);
  ok('Take me there always opens one of our own pages', goes.every((g) => /^\/[a-z-]+\.html(#[a-zA-Z:-]+)?$/.test(g.href) && g.label));
}

// ═══ 5. the AI step: only when the words weren't sure and the person pressed Ask ═══
Deno.env.set('ANTHROPIC_KEY', 'sk-test');
const UNCLEAR = 'my clients keep asking where they stand';
{
  fresh();
  await ask('change my opening hours', { ask: 'press', page: '/agency.html' });
  ok('words that settle it never ask AI, even on a press, and a sure answer keeps nothing', aiCalls().length === 0 && kept().length === 0);
  fresh();
  const typed = await ask(UNCLEAR);
  ok('typing (no press) never asks AI and keeps nothing, however unclear', aiCalls().length === 0 && kept().length === 0 && typed.sure === false);

  fresh({ used: 3 }); ai = { reply: '{"id":"projects"}', status: 200 };
  const picked = await ask(UNCLEAR, { ask: 'press', page: '/inbox.html' });
  const req = aiCalls()[0] ? JSON.parse(aiCalls()[0].body) : {};
  const order = calls.map((c) => (c.u.startsWith('https://api.anthropic.com/') ? 'ai' : c.method === 'POST' && c.u.includes('presence_help_asks') ? 'row' : '')).filter(Boolean);
  ok('unclear words and a press: AI picks one written answer, and that answer is given whole', aiCalls().length === 1 && given(picked) && picked.id === 'projects' && picked.via === 'ai' && picked.answer === H.HELP_TOPICS.find((t) => t.id === 'projects').a, JSON.stringify({ id: picked.id, via: picked.via }));
  ok('…on the small model at low effort, asked for an id only, with the question as data', req.model === SMALL_MODEL && req.output_config?.effort === 'low' && req.max_tokens === U.PICK_TOKENS && /<<<QUESTION\nmy clients keep asking where they stand\nQUESTION>>>/.test(req.messages?.[0]?.content || '') && H.helpChoices().every((c) => req.messages[0].content.includes(`${c.id}: `)));
  ok('…its row is written before the call, then given the answer and the cost', order.join(',') === 'row,ai' && kept().length === 1 && kept()[0].via === 'ai' && kept()[0].answer_id === 'projects' && kept()[0].outcome === 'answered' && kept()[0].cost_cents > 0 && kept()[0].page === '/inbox.html' && kept()[0].asked_by === ME.userId, JSON.stringify(kept()[0]));
  ok('…the day’s count says what is left, and the cost goes to the tools’ spend log', picked.ai.left_today === U.HELP_AI_DAY - 4 && calls.some((c) => c.u.includes('/rest/v1/tool_usage_log')));

  for (const [reply, why] of [['{"id":"sms_blast"}', 'an id that isn’t written'], ['You should text them from the Inbox.', 'a sentence'], ['{"id":"hours"} and also try Settings', 'an id with words around it'], ['{"id":"none"}', 'none']]) {
    fresh(); ai = { reply, status: 200 };
    const d = await ask(UNCLEAR, { ask: 'press' });
    ok(`AI’s reply is ${why}: no answer, it says it isn’t sure, and its row says so`, !given(d) && d.sure === false && kept().length === 1 && kept()[0].via === 'ai' && kept()[0].outcome === 'unsure', JSON.stringify({ id: d.id, rows: kept().length }));
  }
  fresh(); ai = { reply: '{"id":"projects"}', status: 500 };
  const failed = await ask(UNCLEAR, { ask: 'press' });
  ok('a failed AI call: not sure, its row kept as failed, and it counts (a call was made)', !given(failed) && kept().length === 1 && kept()[0].outcome === 'failed' && kept()[0].via === 'ai');

  ai = { reply: '{"id":"projects"}', status: 200 };
  fresh({ used: U.HELP_AI_DAY, all: U.HELP_AI_DAY });
  const limited = await ask(UNCLEAR, { ask: 'press' });
  ok(`the daily limit: after ${U.HELP_AI_DAY} calls in 24 hours, AI isn’t asked and the answer says why`, aiCalls().length === 0 && !given(limited) && limited.ai.state === 'limit' && limited.ai.left_today === 0 && /today/.test(limited.ai.words));
  ok('…and a press past the limit writes no row at all', kept().length === 0);

  // PR 717 review, must fix 2: a spend-cap pause made no call, so it must not use up the day
  fresh({ spent: 1e9 });
  for (let i = 0; i < U.HELP_AI_DAY; i++) await ask(UNCLEAR, { ask: 'press' });
  ok(`while the spend cap rests AI, ${U.HELP_AI_DAY} presses call nothing and use none of the day`, aiCalls().length === 0 && db.used === 0 && kept().every((r) => r.via === 'words' && r.outcome === 'unsure'), `${aiCalls().length} calls, ${db.used} counted`);
  db.spent = 0;
  const after = await ask(UNCLEAR, { ask: 'press' });
  ok('…so once it lifts, AI answers that person at once', aiCalls().length === 1 && given(after) && after.ai.left_today === U.HELP_AI_DAY - 1);

  // PR 717 review, should fix 3: presses sent at the same moment can't all pass the count
  fresh({ used: U.HELP_AI_DAY - 2, all: U.HELP_AI_DAY - 2 });
  await Promise.all(Array.from({ length: 6 }, () => ask(UNCLEAR, { ask: 'press' })));
  ok(`six presses at once with two left: at most two calls, and never more than ${U.HELP_AI_DAY} counted`, aiCalls().length <= 2 && db.used <= U.HELP_AI_DAY, `${aiCalls().length} calls, ${db.used} counted`);
  fresh({ writeOk: false });
  const unwritten = await ask(UNCLEAR, { ask: 'press' });
  ok('a press whose row can’t be written calls nothing', aiCalls().length === 0 && !given(unwritten) && unwritten.ai.state === 'off');
  fresh({ countOk: false });
  const unread = await ask(UNCLEAR, { ask: 'press' });
  ok('a count that can’t be read (no table yet, a failed read) never calls AI', aiCalls().length === 0 && !given(unread) && unread.ai.state === 'off');

  // PR 717 review, should fix 4: what is kept, and how much
  Deno.env.delete('ANTHROPIC_KEY');
  fresh();
  await ask(UNCLEAR, { ask: 'press', page: '/today.html' });
  ok('with no AI, a "not sure" press is kept, by words, so the missing answer can be written', kept().length === 1 && kept()[0].via === 'words' && kept()[0].outcome === 'unsure' && kept()[0].answer_id === null && kept()[0].page === '/today.html');
  fresh({ all: U.HELP_KEEP_DAY });
  await ask(UNCLEAR, { ask: 'press' });
  ok(`…but no more than ${U.HELP_KEEP_DAY} rows for one person in a day`, kept().length === 0);
  Deno.env.set('ANTHROPIC_KEY', 'sk-test');
  fresh();
  await ask(UNCLEAR, { ask: 'press' }, { kind: 'client', userId: null, email: null });
  ok('no one signed in to count against: no AI and nothing kept', aiCalls().length === 0 && kept().length === 0);
  fresh();
  await ask(UNCLEAR, { ask: 'press', page: 'https://elsewhere.example/x?client=abc' });
  ok('a page that isn’t one of our paths is kept as none', kept()[0] && kept()[0].page === null);
}

// ═══ 6. AI's reply, read strictly; what a pick costs ═══
{
  const ids = new Set(['hours', 'howto:logo']);
  ok('readPick: the JSON id, or the bare id', U.readPick('{"id":"hours"}', ids) === 'hours' && U.readPick(' {"id": "howto:logo"} ', ids) === 'howto:logo' && U.readPick('hours', ids) === 'hours');
  ok('readPick: none, an unknown id, prose or two things is nothing', [ '{"id":"none"}', '{"id":"other"}', 'It is hours', '{"id":"hours"} {"id":"howto:logo"}', '', '{"id":5}' ].every((t) => U.readPick(t, ids) === null));
  const c = U.pickCents({ input_tokens: 1500, output_tokens: 20 });
  ok('a pick costs about a fiftieth of a cent at the small model’s price', c > 0.01 && c < 0.03 && Math.abs(c - U.HELP_AI_CENTS_SAID) < 0.01, String(c));
}

// ═══ 7. nothing rewords an answer (the old HELP_POLISH reword is gone, PR 717 review) ═══
{
  Deno.env.set('HELP_POLISH', 'on');
  fresh();
  const d = await ask('change my opening hours');
  const p = await ask('change my opening hours', { ask: 'press' });
  ok('a written answer goes out as written, with no AI call, whatever HELP_POLISH says', d.answer === H.HELP_TOPICS.find((t) => t.id === 'hours').a && p.answer === d.answer && aiCalls().length === 0);
  Deno.env.delete('HELP_POLISH');
}

// ═══ 8. the portal's Ask: its own help, and the page a question came from ═══
{
  const L = await import('../../supabase/functions/presence/lib/portal_ask.ts');
  const facts = (off) => L.factsFrom({ todayYmd: '2026-12-19', tzo: null, studio: 'Studio', off, projects: [], bundles: {}, billing: { invoices: [] }, documents: [], reports: [] });
  const m = L.askMessages(facts([]), 'how do I pay my invoice?');
  ok('the portal’s AI is given the portal’s own help, as data, so "how do I pay?" has an answer', /<<<HELP\n[\s\S]*How do I pay an invoice\? Open Documents[\s\S]*HELP>>>/.test(m.user) && /portal help/.test(m.system) && m.user.indexOf('<<<HELP') < m.user.indexOf('<<<QUESTION'));
  const offM = L.askMessages(facts(['invoices', 'messages']), 'how do I pay?');
  ok('…but never help about a part the studio turned off for them', !/pay an invoice/.test(offM.user) && !/book a call/.test(offM.user) && /change my password/.test(offM.user));
  const helpOf = (msg) => (/<<<HELP\n([\s\S]*?)\nHELP>>>/.exec(msg.user) || [])[1] || '';
  const noPw = L.askMessages({ ...facts([]), password_way: false }, 'how do I sign in?');
  ok('…and no password answer where the portal offers no password (PR 717 review), in PR 718\'s words', !/password/i.test(helpOf(noPw)) && /Open Account, press Change password/.test(helpOf(m)) && /Request changes/.test(helpOf(m)) && /On Home, press Ask for a change/.test(helpOf(m)));
  ok('Send carries the portal page it came from, when the portal says it', L.sendWords({ question: 'Q?', answer: null, outcome: 'unknown' }, 'Documents').body.endsWith('Sent from Ask a question in my portal, on the Documents page.') && L.sendWords({ question: 'Q?', answer: null, outcome: 'unknown' }).body.endsWith('in my portal.'));
  ok('…as a plain page name, never anything else', L.cleanPortalPage('Documents') === 'Documents' && L.cleanPortalPage('Your account') === 'Your account' && [null, '', '<b>x</b>', 'https://x.test', 'A'.repeat(60), 7].every((v) => L.cleanPortalPage(v) === null));
}

// ═══ 9. the browser gets the current show-me.js, ask-help.js, excel-reader.js and import-sheet.js ═══
{
  const S = await import('../../scripts/ask-help/stamp.ts');
  const behind = await S.behind();
  ok('every page that loads show-me.js, ask-help.js, excel-reader.js or import-sheet.js asks for its current version (scripts/ask-help/stamp.ts)', behind.length === 0, behind.join(' | '));
  ok('…show-me.js from ask-help.js and from shell.js, where a walk carries on; ask-help.js from Help', S.loads('show-me.js') >= 2 && S.loads('ask-help.js') >= 1);
  ok('…the import sheet (builder item 1048) from shell.js, and excel-reader.js (item 795) from the sheet', S.loads('import-sheet.js') >= 1 && S.loads('excel-reader.js') >= 1);
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ ASK FOR HELP, ITEM 797: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
