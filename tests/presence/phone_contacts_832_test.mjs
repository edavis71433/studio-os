// ── Builder 832: a visitor who leaves only a phone number becomes a contact ──
//   deno run --allow-read --allow-env tests/presence/phone_contacts_832_test.mjs
// People were matched and made by email alone, so a phone-only booking or enquiry never made one.
// Now one is made from the phone, matched by all its digits (a +1 in front set aside) and the name: a different
// name on the same number (a household's shared phone) is another person, never joined. Fake names and 555-01xx numbers only.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
const results = [];
const ok = (n, p, note = '') => { results.push(p); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
let T = { presence_contacts: [] };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  const rows = T.presence_contacts;
  if (method === 'POST') { const b = JSON.parse(init.body); const row = { id: `c${rows.length + 1}`, deleted_at: null, ...b }; rows.push(row); return new Response(JSON.stringify([row]), { status: 201 }); }
  const want = (u.searchParams.get('phone') || '').replace(/^ilike\.\*|\*$/g, '');
  return new Response(JSON.stringify(rows.filter((r) => !want || String(r.phone || '').replace(/\D/g, '').includes(want))), { status: 200 });
};
const { ensurePhoneContact } = await import('../../supabase/functions/presence/lib/lead_contact.ts');
const a = await ensurePhoneContact('S', '(555) 010-4410', 'Pat Lee');
ok('a phone-only visitor becomes a contact, with the phone as they typed it', !!a && T.presence_contacts.length === 1 && T.presence_contacts[0].phone === '(555) 010-4410' && T.presence_contacts[0].name === 'Pat Lee' && T.presence_contacts[0].email === '');
const b = await ensurePhoneContact('S', '555-010-4410', ' pat lee ');
ok('the same name on the same number, written another way, is the same person', b === a && T.presence_contacts.length === 1);
const c = await ensurePhoneContact('S', '5550104410', 'Jo Lee');
ok('another name on the same number is another person: a shared household phone is never joined', !!c && c !== a && T.presence_contacts.length === 2);
// Phones often fill in the +1: an 11-digit number whose first digit is 1 is the same number without it, on both sides
const d = await ensurePhoneContact('S', '1 555 010 4410', 'Pat Lee');
ok('a 1 in front of an 11-digit number is the same number: the same name is the same person', d === a && T.presence_contacts.length === 2, JSON.stringify(T.presence_contacts.map((r) => [r.name, r.phone])));
const e = await ensurePhoneContact('S', '+1 (818) 555-0188', 'Sam Ortiz');
const f = await ensurePhoneContact('S', '(818) 555-0188', 'Sam Ortiz');
ok('kept with the +1, then typed without it: the same person', !!e && f === e && T.presence_contacts.length === 3, JSON.stringify(T.presence_contacts.map((r) => [r.name, r.phone])));
const g = await ensurePhoneContact('S', '(818) 555-0177', 'Ana Ruiz');
const h = await ensurePhoneContact('S', '+1 818-555-0177', 'Ana Ruiz');
ok('kept without the +1, then typed with it: the same person', !!g && h === g && T.presence_contacts.length === 4, JSON.stringify(T.presence_contacts.map((r) => [r.name, r.phone])));
const i = await ensurePhoneContact('S', '+1 (818) 555-0188', 'Lee Ortiz');
ok('the name rule is unchanged: another name on that number, +1 or not, is another person', !!i && i !== e && T.presence_contacts.length === 5);
const j = await ensurePhoneContact('S', '2 818 555 0177', 'Ana Ruiz');
ok('only a 1 comes off, and only from 11 digits: any other first digit stays part of the number', !!j && j !== g && T.presence_contacts.length === 6);
ok('too few digits to be a phone: nothing is made', (await ensurePhoneContact('S', '12-34', 'Pat')) === null && T.presence_contacts.length === 6);
const n = results.filter(Boolean).length;
console.log(`\n════ PHONE CONTACTS (builder 832): ${n}/${results.length} ${n === results.length ? 'PASSED' : 'FAILED'} ════`);
if (n !== results.length) Deno.exit(1);
