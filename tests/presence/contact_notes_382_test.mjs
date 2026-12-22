// ── Sales 382: a note kept about a person can be read and changed ─────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/contact_notes_382_test.mjs
// The server's part: the note comes back without the old sign-up marker, and what somebody said in New enquiry is kept
// when their email is already on file (it was dropped without a word). The pages are tests/e2e/contact-notes-382.spec.ts.
import { installFakePostgrest } from './fake_pgrst.mjs';
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ': ' + note : ''}`); };
const db = installFakePostgrest();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const STUDIO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', P1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const site = { id: STUDIO, client_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }, who = { kind: 'client', userId: 'u', email: 'o@example.com', jwt: '' };
const seed = (notes) => db.reset({ presence_contacts: [{ id: P1, site_id: STUDIO, name: 'Rosa Marsh', email: 'rosa@example.com', phone: '', company: '', notes, custom: {}, deleted_at: null }], presence_deals: [], presence_sales_templates: [], presence_person_emails: [] });
const row = () => db.tables.presence_contacts[0];
const post = async (body) => { const r = await S.handleSalesContacts(new Request('https://fn.test/sales/contacts', { method: 'POST', body: JSON.stringify(body) }), site, who, {}); return { status: r.status, ...(await r.json()) }; };
const one = async () => (await (await S.handleSalesContact(new Request('https://fn.test/sales/contacts/' + P1), site, who, P1, {})).json()).data?.contact;

seed('[[connect-on-signup]] Gate code is with the office.\nLikes mornings.');
ok('1: the note is given back as written, without the old marker', (await one())?.notes === 'Gate code is with the office.\nLikes mornings.', JSON.stringify((await one())?.notes));
seed('Likes mornings.');
let r = await post({ email: 'Rosa@example.com', name: 'Rosa', notes: 'Enquiry: wants a new menu', keep_note: true });
ok('2: someone already here: what they said goes under their note, and nothing else changes', r.data?.id === P1 && r.note_kept === true && row().notes === 'Likes mornings.\n\nEnquiry: wants a new menu' && row().name === 'Rosa Marsh', JSON.stringify({ r, row: row() }));
await post({ email: 'rosa@example.com', notes: 'Enquiry: wants a new menu', keep_note: true });
ok('3: the same words twice are kept once', row().notes === 'Likes mornings.\n\nEnquiry: wants a new menu', row().notes);
r = await post({ email: 'rosa@example.com', notes: 'From an old spreadsheet' });
ok('4: nobody else’s add writes over or into a note', !('note_kept' in r) && !row().notes.includes('spreadsheet'));
seed('x'.repeat(1990));
r = await post({ email: 'rosa@example.com', notes: 'Enquiry: wants a new menu', keep_note: true });
ok('5: no room left: the old note stays whole, and the answer says the words weren’t kept', r.note_kept === false && row().notes === 'x'.repeat(1990));
seed('Likes mornings.'); db.failMethod.set('presence_contacts', 'PATCH');
r = await post({ email: 'rosa@example.com', notes: 'Enquiry: wants a new menu', keep_note: true });
ok('6: a save that didn’t go through is said too', r.data?.id === P1 && r.note_kept === false, JSON.stringify(r));

const save = async (notes) => { const r = await S.handleSalesContact(new Request('https://fn.test/sales/contacts/' + P1, { method: 'PATCH', body: JSON.stringify({ notes }) }), site, who, P1, {}); return { status: r.status, ...(await r.json()) }; };
db.failMethod.clear(); seed('x'.repeat(3037)); r = await save('y'.repeat(3000));
ok('7: a note over 2,000 letters is said to be too long, never cut', r.status === 422 && /too long/.test(r.message || '') && row().notes === 'x'.repeat(3037), JSON.stringify([r, row().notes.length]));
r = await save('y'.repeat(2000));
ok('8: one of exactly 2,000 is kept whole', r.status === 200 && row().notes === 'y'.repeat(2000), JSON.stringify(r));

const passed = results.filter(Boolean).length;
console.log(`\n════ A PERSON'S NOTES (sales 382): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
