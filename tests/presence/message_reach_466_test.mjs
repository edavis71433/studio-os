// ── Sales item 466: a message nobody can get isn't "Sent." (Dec 27 2026) ──
// On a customer who was never invited, Message and Send on their record answered "Sent.": no email went and there is
// no portal to read it in. The server says what became of a message now, and their record what they can get.
// Runs the real doors on a made-up studio (harbor_world.mjs). Made-up names.
import { A, C, CU, CUST, H, PERSON, RUN, as, call, cors, db, done, fresh, net, ok, quiet, req, rid, row, uuid } from './harbor_world.mjs';

const them = () => row('clients', CUST);
const invited = () => { them().contact_id = rid('c', 9); db.tables.contacts.push({ id: rid('c', 9), auth_user_id: uuid('6'), created_at: '2026-12-01T18:00:00Z' }); };
const say = (body = 'The new photos are in.', audience = 'client') => quiet(() => H.say(A(), RUN, { body, audience }));
const theirs = async () => (await quiet(() => call(CU.handleCustomerRead(A().site, A().principal, CUST, cors)))).body?.data?.portal || {};

fresh(); them().email = null;
let r = await say();
ok('never invited and no email: the message is kept, and the answer is that nobody can get it', r.status === 201 && r.body.reached === 'nobody' && r.body.data?.body === 'The new photos are in.' && net.emails.length === 0, r.text);
ok('…and their record says no email about it reaches them', (await theirs()).gets_email === false && (await theirs()).state === 'none', JSON.stringify(await theirs()));

fresh(); them().email = null; row('presence_contacts', PERSON).client_id = CUST;
r = await say();
ok('an address on their contact alone isn’t one these emails go to: still nobody', r.body.reached === 'nobody' && net.emails.length === 0, r.text);
const p = await theirs();
ok('…their record knows the address, and that nothing goes to it yet', p.email === 'nora@pine.example' && p.gets_email === false, JSON.stringify(p));

fresh(); invited();
r = await say();
ok('someone with a sign-in and an email: an email went, and the answer says so', r.body.reached === 'email' && net.emails.map((e) => e.to).join() === 'ivy@harbor.example', r.text + JSON.stringify(net.emails));
ok('…and their record says emails reach them', (await theirs()).gets_email === true);

// builder item 1446: a longer message reached the client cut in the middle of a word, as one block, and said nothing of the rest
{
  const list = 'Three things to send me:\n- your logo\n- the opening hours\n- two photos of the shop <front & back>';
  fresh(); invited(); await say(list);
  const short = net.emails[0];
  ok('a message’s lines stay lines in the email, and a short one is whole', short.html.includes('Three things to send me:<br>- your logo<br>- the opening hours<br>- two photos of the shop &lt;front &amp; back&gt;</blockquote>') && !/Read the rest/.test(short.html) && /send me:\n- your logo\n- the opening hours\n/.test(short.text), short.html + short.text);
  const long = 'The pages are ready for you to look at, one after the other. '.repeat(8) + 'Please do NOT pay the second invoice yet, it has a mistake.';
  fresh(); invited(); await say(long);
  const html = net.emails[0].html, quoted = /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/.exec(html)?.[1] || '', words = quoted.replace(/…$/, '');
  ok('a long one stops at the end of a word with “…”, and says to read the rest in their portal', long.length > 500 && quoted.endsWith('…') && long.startsWith(words) && /^\s/.test(long.slice(words.length)) && words.length > 400 && html.includes('Read the rest in your client portal.') && /client\.html\?project=/.test(html), quoted);
}

fresh(); invited(); them().email = null;
r = await say();
ok('a sign-in and no email on file: it is in their portal', r.body.reached === 'portal' && net.emails.length === 0, r.text);

fresh(); invited(); net.failWhen = (_m, u) => /api\.resend\.com/.test(u);
r = await say();
ok('an email that didn’t go isn’t said to have gone: it is in their portal', r.status === 201 && r.body.reached === 'portal', r.text);

fresh(); them().email = null; net.failWhen = (m, u) => m === 'GET' && /\/clients\?/.test(u);
r = await say();
ok('when who they are can’t be read, nobody is told that no one can get it', r.status === 201 && r.body.reached === '', r.text);

fresh(); them().email = null;
r = await say('Ask about the photos', 'internal');
ok('a note for the team says nothing about the client', r.status === 201 && !('reached' in r.body), r.text);
const w = as('jwt-rev');
r = await quiet(() => call(C.handleMessages(req('POST', `/projects/${RUN}/messages`, { body: 'Hello' }), w.jwt, w.site, w.principal, RUN, cors)));
ok('a client’s own message isn’t told about reaching them', r.status === 201 && !('reached' in r.body), r.text);

done('A MESSAGE NOBODY CAN GET (sales 466)');
