// ── A client's list of changes and a questionnaire's answer are kept whole, or refused in a sentence (builder item 1323) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/whole_words_1323_test.mjs
// The portal's Request changes box takes any length, and the server kept the first 1,000 letters and said it went
// through; an answer in the questionnaire lost everything after 2,000. Past the deal's last round the cut list became
// the Extra work estimate, so the price was for part of the work. The real routes run on the made-up studio.
import { db, net, CD, ok, done, quiet, call, as, req, cors, world, BAD, DEAL_BAD, OK_LATE, OK_DRAFT, SITE_A, T1, mod } from './harbor_world.mjs';
const PD = await mod('routes/project_delivery.ts'), SI = await mod('routes/service_intake.ts'), I = await mod('lib/intake.ts');

// fourteen changes, written as a client writes them: about 1,300 letters
const PAGES = ['home', 'about', 'services', 'menu', 'contact', 'booking', 'gallery', 'team', 'story', 'news', 'prices', 'hours', 'footer', 'top of every'];
const LIST = PAGES.map((p, i) => `${i + 1}. On the ${p} page, please change the big photo to the one I sent on Monday, and write our name whole.`).join('\n');
const LONG = 'a'.repeat(5_312), ESSAY = 'We bake bread. '.repeat(400).trim();   // 5,999 letters
const FORM = 'f5000000-0000-4000-8000-000000000001';
const start = (rounds = 1, used = 0) => {
  db.reset(world()); net.emails.length = 0;
  Object.assign(db.tables.presence_deals.find((d) => d.id === DEAL_BAD), { revision_rounds: rounds });
  for (let i = 0; i < used; i++) db.tables.presence_approvals.push({ ...db.tables.presence_approvals[0], id: `f6000000-0000-4000-8000-00000000000${i}`, status: 'changes_requested', decided_at: T1 });
  db.tables.presence_surveys = [{ id: FORM, site_id: SITE_A, project_id: BAD, title: 'New website questionnaire', questions: [{ key: 'about', label: 'Tell us about your business', type: 'text' }, { key: 'like', label: 'Websites you like', type: 'text' }], status: 'active', client_visible: true, created_at: T1, updated_at: T1, deleted_at: null }];
};
const approval = (id) => db.tables.presence_approvals.find((a) => a.id === id);
const me = () => as('jwt-cust');
const ask = (note, id = OK_LATE) => quiet(() => call(CD.handleClientApprovalDecide(req('POST', `/client/approvals/${id}/decide`, { decision: 'changes_requested', presented_hash: 'h', note }), me().site, me().principal, id, cors)));
const answer = (answers) => quiet(() => call(CD.handleClientSurveyRespond(req('POST', `/client/surveys/${FORM}/respond`, { answers }), me().site, me().principal, FORM, cors)));

ok('the made-up list is longer than what was kept', LIST.length > 1_200 && LIST.length < 5_000, LIST.length);
start();
{
  const r = await ask(LIST);
  ok('a list of fourteen changes is kept to its last word', r.status === 200 && approval(OK_LATE).decision_note === LIST, approval(OK_LATE).decision_note.slice(-80));
  const mail = net.emails.map((e) => String(e.html || e.text || '')).join('\n');
  ok('…and the studio’s email shows its first part and “…”, so nobody takes it for all of it', /On the home page/.test(mail) && mail.includes('…</blockquote>') && !/On the footer page/.test(mail), mail.slice(0, 600));
}
start(1, 1);
{
  const r = await ask(LIST), e = (db.tables.presence_estimates || [])[0];
  ok('past the last round, the Extra work estimate holds the whole list', r.body?.data?.round?.extra === true && e?.terms === `What they asked for: ${LIST}`, JSON.stringify([r.body, e?.terms?.slice(-60)]));
  ok('…and its line, which has room for 200 letters, ends at a word with “…”', e?.line_items?.[0]?.label?.length <= 200 && /\w…$/.test(e.line_items[0].label), e?.line_items?.[0]?.label);
}
start();
{
  const r = await ask(LONG);
  ok('one longer still is refused, and says how much is over and what to do', r.status === 422 && r.body.error === 'too_long' && r.body.message === 'This list is 312 characters too long. One can hold 5,000, about 800 words. It’s still here. Send the rest as a message.' && r.body.message.length < 160, r.text);
  ok('…nothing is kept of it, nobody is emailed, and they can still answer', approval(OK_LATE).status === 'pending' && approval(OK_LATE).decision_note === '' && net.emails.length === 0);
  ok('…and exactly 5,000 goes, in the estimate’s notes too', (await ask('b'.repeat(5_000))).status === 200 && approval(OK_LATE).decision_note.length === 5_000);
}
start(1, 1);
{
  await ask('b'.repeat(5_000));
  ok('the longest list fits the estimate’s notes, which hold 5,000', db.tables.presence_estimates?.[0]?.terms === 'b'.repeat(5_000), db.tables.presence_estimates?.[0]?.terms?.length);
}
start();
{
  const s = as('jwt-a'), decide = (note) => quiet(() => call(PD.handleApprovalDecide(req('POST', `/approvals/${OK_DRAFT}/decide`, { decision: 'changes_requested', note }), 'jwt-a', s.site, s.principal, OK_DRAFT, cors)));
  const no = await decide(LONG), yes = await decide(LIST);
  ok('the studio’s own answer for a client goes by the same rule', no.status === 422 && yes.status === 200 && approval(OK_DRAFT).decision_note === LIST, JSON.stringify([no.text, yes.text]));
}
start();
{
  const r = await answer({ about: ESSAY, like: 'https://www.example.com' });
  ok('a long answer in the questionnaire is kept whole', r.status === 201 && db.tables.presence_survey_responses[0].answers.about === ESSAY, JSON.stringify(r.body));
  start();
  const no = await answer({ about: 'c'.repeat(10_001), like: 'x' });
  ok('one longer still is refused with its question’s name, and nothing is sent', no.status === 422 && no.body.field === 'about' && no.body.message === 'Your answer to “Tell us about your business” is 1 character too long. One can hold 10,000. It’s still here.' && db.tables.presence_survey_responses.length === 0, no.text);
  const q = I.normalizeAnswers({ k: 'd'.repeat(20_000) }, [{ key: 'k', label: 'What would you like people to feel when they open your website for the very first time?', type: 'text' }]);
  ok('a long question’s name is cut at a word, so the sentence shows whole', !q.ok && q.error.length < 160 && /when they open…”/.test(q.error), q.error);
  const blank = I.normalizeAnswers({ k: `${' '.repeat(3_000_000)}We bake bread.\u0000${'\u0007'.repeat(50_000)}\n` }, [{ key: 'k', label: 'Your business', type: 'text' }]);
  ok('millions of blanks or hidden characters around an answer aren’t kept with it', blank.ok && blank.answers.k === 'We bake bread.', blank.answers?.k?.length);
  ok('the studio’s own side reads the same rule', typeof SI.handleSurveyRespond === 'function' && (await (async () => { const s = as('jwt-a'); return quiet(() => call(SI.handleSurveyRespond(req('POST', `/surveys/${FORM}/respond`, { answers: { about: 'c'.repeat(10_001) } }), 'jwt-a', s.site, s.principal, FORM, cors))); })()).status === 422);
}
done('WHOLE WORDS (1323)');
