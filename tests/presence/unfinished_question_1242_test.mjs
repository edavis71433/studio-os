// ── Builder item 1242: a question that isn't finished waits by itself, never the whole form ──
//   deno run --allow-read --allow-env --allow-net tests/presence/unfinished_question_1242_test.mjs
// "+ Add field" saves a question with no words at once, and a list question is saved before its choices
// are typed. The form's check refused the whole form for either, so the form was gone from the page and
// from the next publish, and nothing said so. Now that one question waits, the form stays, and the publish
// list names the question with its place, so its Fix opens it. Every name is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-27T18:00:00Z');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const SID = '12420000-0000-4000-8000-000000000001', CID = '12420000-0000-4000-8000-0000000000c1';
const db = installFakePostgrest();
const fake = globalThis.fetch;
const after = [];
globalThis.EdgeRuntime = { waitUntil: (p) => { after.push(p); } };
const settled = async () => { while (after.length) await Promise.allSettled(after.splice(0)); };
Deno.env.set('RESEND_KEY', 'test-resend-key');
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return fake(url, init);
};
const P = '../../supabase/functions/presence';
const { normalizeFormDefinition } = await import(`${P}/lib/forms.ts`);
const { composeBlocks } = await import(`${P}/lib/serializer.ts`);
const { validateSnapshot } = await import(`${P}/lib/manifest_validate.ts`);
const { getTemplate } = await import(`${P}/lib/render.ts`);
const { validateLibraryBlock } = await import(`${P}/lib/content_library.ts`);
const { formsWithoutContact } = await import(`${P}/lib/forms_contact.ts`);
const { handleFormSubmit } = await import(`${P}/routes/commercial.ts`);
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');
const { fullFixture } = await import('./full_fixture.mjs');

const form = (fields, more = {}) => ({ type: 'form', id: 'ask', title: 'Ask us', kind: 'contact', fields, ...more });
const NAME = { key: 'name', label: 'Your name', type: 'text', required: true };
const EMAIL = { key: 'email', label: 'Email', type: 'email', required: true };
const NEW = { key: 'field_3', label: '', type: 'text' };                        // what "+ Add field" saves
const LIST = { key: 'field_4', label: 'How did you find us?', type: 'select' };   // a list before its choices are typed
const read = (f) => normalizeFormDefinition(f);
const labels = (r) => (r.ok ? r.form.fields.map((f) => f.label).join('|') : `refused: ${r.error}`);

// ═══ A · the form's own check ═══
{
  ok('a question with no words is left out and the form stays', labels(read(form([NAME, EMAIL, NEW]))) === 'Your name|Email', labels(read(form([NAME, EMAIL, NEW]))));
  ok('a list with no choices is left out and the form stays', labels(read(form([NAME, LIST, EMAIL]))) === 'Your name|Email', labels(read(form([NAME, LIST, EMAIL]))));
  for (const type of ['select', 'radio', 'checkbox']) for (const choices of [undefined, [], ['', '  ']])
    ok(`…so is a ${type} with ${JSON.stringify(choices)}`, labels(read(form([NAME, EMAIL, { ...LIST, type, choices }]))) === 'Your name|Email');
  ok('words made only of spaces are no words', labels(read(form([NAME, EMAIL, { ...NEW, label: '   ' }]))) === 'Your name|Email');
  ok('once it has its words it is drawn like the rest', labels(read(form([NAME, EMAIL, { ...NEW, label: 'Which lamp?' }]))) === 'Your name|Email|Which lamp?');
  ok('a form with nothing finished in it is still no form', !read(form([NEW])).ok && !read(form([LIST])).ok && !read(form([])).ok);
  ok('a kind of question that doesn’t exist still refuses the form, with words or without', !read(form([NAME, { label: 'X', type: 'script' }])).ok && !read(form([NAME, { label: '', type: 'script' }])).ok);
  const thirty = Array.from({ length: 30 }, (_, i) => ({ key: `q${i}`, label: `Question ${i}`, type: 'text' }));
  ok('thirty finished questions and one being written are thirty', read(form([...thirty, NEW])).ok && !read(form([...thirty, { ...NEW, label: 'One more' }])).ok);

  // what is kept of the others is exactly what a form without the unfinished one keeps
  const twin = [{ key: 'k', label: 'One', type: 'text' }, { key: 'k', label: '', type: 'text' }, { key: 'k', label: 'Three', type: 'text' }];
  ok('the other questions keep the names their answers are kept under', read(form(twin)).ok && JSON.stringify(read(form(twin)).form.fields.map((f) => f.key)) === JSON.stringify(read(form(twin.map((f) => ({ ...f, label: f.label || 'Two' })))).form.fields.map((f) => f.key).filter((_, i) => i !== 1)));
  const rules = [{ when: { field: 'field_4', op: 'equals', value: 'a' }, then: { action: 'require', target: 'name' } }, { when: { field: 'name', op: 'notEmpty' }, then: { action: 'show', target: 'field_3' } }, { when: { field: 'name', op: 'notEmpty' }, then: { action: 'require', target: 'email' } }];
  const r = read(form([NAME, EMAIL, NEW, LIST], { rules }));
  ok('a rule about a question that waits, waits with it; the others stay', r.ok && r.form.rules.length === 1 && r.form.rules[0].then.target === 'email', JSON.stringify(r.ok && r.form.rules));
  const steps = read(form([{ ...NAME, step: 1 }, { ...NEW, step: 2 }, { ...EMAIL, step: 3 }], { step_titles: ['Who', 'What', 'How'] }));
  ok('a step with only that question in it isn’t an empty step', steps.ok && steps.form.fields.map((f) => f.step).join() === '1,2');
  ok('…and the other steps keep their own headings', steps.ok && JSON.stringify(steps.form.step_titles) === '["Who","How"]', JSON.stringify(steps.ok && steps.form.step_titles));
}

// ═══ B · the page, and the publish list ═══
const none = () => null;
const check = (blocks, pages = []) => {
  const fx = structuredClone(fullFixture('aurora')), home = composeBlocks(blocks, none, none);
  const put = (c) => ({ blocks: c.blocks, blocks_src: c.src, ...(c.cut.length ? { blocks_cut: c.cut } : {}), ...(c.off.length ? { blocks_off: c.off } : {}), ...(c.held?.length ? { blocks_held: c.held } : {}) });
  Object.assign(fx.content.settings, put(home), pages.length ? { pages: pages.map((p) => ({ slug: p.slug, title: p.title, ...put(composeBlocks(p.blocks, none, none)) })) } : {});
  const v = validateSnapshot(fx, getTemplate('aurora', '1.0.0').manifest);
  return { home, list: v.warnings.filter((w) => w.held), stops: v.blockers };
};
{
  const text = { type: 'richtext', title: 'Hello', body: 'We mend lamps.' };
  const one = check([text, form([NAME, EMAIL, NEW])]);
  ok('the form is on the page', one.home.blocks.some((b) => b.type === 'form' && b.fields.length === 2));
  ok('the publish list names the question, its form and its page', one.list.length === 1 && one.list[0].message === 'Question 3 in “Ask us” on your home page has no words yet, so visitors don’t see it. Write it, or remove it.', JSON.stringify(one.list));
  ok('…with its place, so Fix opens it', one.list[0]?.field === 'blocks.1' && one.list[0]?.at?.page === '' && one.list[0]?.at?.index === 1 && one.list[0]?.at?.q === 2, JSON.stringify(one.list[0]));
  const two = check([], [{ slug: 'visit', title: 'Visit us', blocks: [form([LIST, NAME, EMAIL])] }]);
  ok('a list with no choices is named by its words, on the page it is on', two.list.length === 1 && two.list[0].message === '“How did you find us?” in “Ask us” on the Visit us page has no choices yet, so visitors don’t see it. Add the choices, or remove it.' && two.list[0].field === 'page:visit.blocks.0' && two.list[0].at.q === 0, JSON.stringify(two.list));
  const both = check([form([NAME, EMAIL, NEW, LIST])]);
  ok('two such questions are two lines', both.list.length === 2 && both.list[1].at.q === 3);
  ok('none of this stops a publish', !both.stops.some((b) => /question/i.test(b.message)));
  const gone = check([form([NEW, LIST])]);
  ok('a form with nothing finished in it is named as a whole, once', gone.home.blocks.length === 0 && gone.list.length === 1 && gone.list[0].message === '“Ask us” on your home page has no finished question yet, so visitors don’t see the form. Finish a question, or remove the form.' && gone.list[0].field === 'blocks.0', JSON.stringify(gone.list));
  const lost = check([form([NAME, { ...EMAIL, label: '' }])]);
  ok('when the one that waits is the only way to answer them, the line says nobody can send it', lost.list.length === 1 && lost.list[0].message === 'Question 2 in “Ask us” on your home page has no words yet, so visitors don’t see it, and without it nobody can send the form. Write it, or remove it.', JSON.stringify(lost.list));
  const stack = check([{ type: 'stack', title: 'Mixed', items: [{ kind: 'text', body: 'Hello' }, { kind: 'form', form: form([NAME, EMAIL, NEW]) }] }]);
  ok('a form in a Blocks section stays too', stack.home.blocks[0]?.items?.some((it) => it.kind === 'form' && it.form?.fields?.length === 2), JSON.stringify(stack.home.blocks).slice(0, 300));
  ok('…and its question is named, with the section it is in', stack.list.length === 1 && stack.list[0].field === 'blocks.0', JSON.stringify(stack.list));
  const fine = check([form([NAME, EMAIL])]);
  ok('a finished form has no line, and its version is as it always was', !fine.list.length && !('held' in fine.home && fine.home.held.length));
}

// ═══ C · a form sent while a question waits ═══
{
  db.reset({
    presence_sites: [{ id: SID, client_id: CID, custom_domain: 'shop.example' }],
    presence_settings: [{ site_id: SID, blocks: [form([NAME, EMAIL, { key: 'message', label: 'Message', type: 'textarea' }, NEW])], pages: [] }],
    presence_identity: [{ site_id: SID, business_name: 'Example Lamps', email: 'front@shop.example' }],
  });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_kind: 'contact', source_page: '/', _hp: '', form_id: 'ask', name: 'Sam Lee', email: 'sam@visitor.example', message: 'Hello', field_3: 'smuggled' })) fd.append(k, v);
  const r = await handleFormSubmit(new Request(`https://db.test/functions/v1/presence/forms/${SID}/submit`, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), SID, visitorCors());
  await settled();
  const row = db.tables.presence_form_submissions?.[0];
  ok('a message sent with the form is taken', r.status === 200 && row?.name === 'Sam Lee', String(r.status));
  ok('…and nothing can be sent for the question that isn’t there', !JSON.stringify(row || {}).includes('smuggled'));
}

// ═══ D · copies, and the save itself ═══
{
  const saved = validateLibraryBlock(form([NAME, NEW, EMAIL, LIST]));
  ok('a section kept for later keeps the unfinished question, in its place', saved?.fields?.map((f) => f.key).join() === 'name,field_3,email,field_4', JSON.stringify(saved));
  ok('…and one whose questions are all unfinished can be kept as well', validateLibraryBlock(form([NEW]))?.fields?.length === 1);
  const st = validateLibraryBlock({ type: 'stack', items: [{ kind: 'form', form: form([NAME, NEW, EMAIL]) }] });
  ok('…a Blocks section too', st?.items?.[0]?.form?.fields?.length === 3, JSON.stringify(st));
  ok('a finished form is kept as before', JSON.stringify(validateLibraryBlock(form([NAME, EMAIL]))) === JSON.stringify(composeBlocks([form([NAME, EMAIL])], none, none).blocks[0]));
  ok('a save isn’t refused for having no way to answer while that question waits for its words', formsWithoutContact({ blocks: [form([NAME, { ...EMAIL, label: '' }])] }).length === 0);
  ok('…and still is when no such question is there at all', formsWithoutContact({ blocks: [form([NAME])] }).length === 1 && formsWithoutContact({ blocks: [form([NAME, NEW])] }).length === 1);
}

const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
if (bad) Deno.exit(1);
