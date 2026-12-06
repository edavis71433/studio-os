// ── Sales item 296 (Nov 30 test): estimate and invoice papers ──────────────────
//   deno run --allow-read --allow-env tests/presence/numbers_at_send_296_test.mjs
// The estimate's printable had no date, no number and no "good for 30 days", and read
// "Burbank, Ca" with the studio's phone as ten digits run together; a draft invoice took the next real
// number (#0011), so deleting it left a gap. The papers are driven through the real code.
// The numbering is the database's (migration 0421): there the SQL is the contract, so its
// checks read the migration and its APPLY pack (tests/presence/text_checks_allowed.json).
// Made-up names only.
import { renderDocument, estimateDetails, partyLines, phoneWords } from '../../supabase/functions/presence/lib/documents.ts';
import { estimatePdf } from '../../supabase/functions/presence/lib/doc_pdf.ts';
import { addressOf, addressText, stateWords } from '../../supabase/functions/presence/lib/doc_context.ts';
import { SENT_INVOICE_FILTER } from '../../supabase/functions/presence/lib/money_state.ts';

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
const brand = { name: 'Brightline Studio', accent: '#22306B', accentDark: '#151d45' };
const LINES = [{ label: 'Website design', qty: 1, unit_cents: 120000 }, { label: 'Extra pages', qty: 2.5, unit_cents: 15000 }];
const TZ = 'America/Los_Angeles';

// ═══ the estimate says its number, its date and how long it's good for ═══
eq('a draft: the day it was written, and good for 30 days once it goes', estimateDetails({ status: 'draft', created_at: '2026-11-30T14:38:00Z' }, TZ), ['Written Nov 30, 2026', 'Good for 30 days from when it’s sent']);
eq('a sent one: its number, the day it went, and good until a day in words', estimateDetails({ status: 'sent', number: 4, created_at: '2026-11-29T18:00:00Z', sent_at: '2026-11-30T17:00:00Z', expires_at: '2026-12-30T17:00:00Z' }, TZ), ['Estimate no. #0004', 'Sent Nov 30, 2026', 'Good until Dec 30, 2026']);
eq('an approved one: no term left to keep', estimateDetails({ status: 'approved', number: 4, sent_at: '2026-11-30T17:00:00Z', expires_at: '2026-12-30T17:00:00Z' }, TZ), ['Estimate no. #0004', 'Sent Nov 30, 2026']);
{
  const ctx = { tz: TZ, studio: { name: 'Brightline Studio', address: addressOf({ address_line1: '120 Main St', city: 'Burbank', region: 'Ca', postal_code: '91502' }), phone: '8185550199', email: 'hello@brightline.example' }, billTo: { name: 'Riley Park', company: 'Blue Finch Café' } };
  const doc = renderDocument('estimate', { title: 'Phone lead website', line_items: LINES, currency: 'usd', status: 'sent', number: 4, sent_at: '2026-11-30T17:00:00Z', expires_at: '2026-12-30T17:00:00Z' }, brand, ctx);
  ok('the printable leads with the estimate’s number', /<div class="doclabel">Estimate #0004<\/div>/.test(doc), (doc.match(/doclabel">[^<]*/) || [])[0]);
  ok('…with a Details box: number, date, good until', /<div class="k">Details<\/div>/.test(doc) && doc.includes('Estimate no. #0004') && doc.includes('Sent Nov 30, 2026') && doc.includes('Good until Dec 30, 2026'));
  ok('the studio’s town reads Burbank, CA', doc.includes('Burbank, CA 91502') && !doc.includes('Burbank, Ca'));
  ok('the studio’s phone reads (818) 555-0199', doc.includes('(818) 555-0199') && !doc.includes('8185550199'));
  const draft = renderDocument('estimate', { title: 'Phone lead website', line_items: LINES, currency: 'usd', status: 'draft', created_at: '2026-11-30T14:38:00Z' }, brand, ctx);
  ok('a draft has no number yet, and says so by leaving it off', /<div class="doclabel">Estimate<\/div>/.test(draft) && !/Estimate no\./.test(draft) && draft.includes('Good for 30 days from when it’s sent'));
  const pdf = new TextDecoder().decode(estimatePdf({ title: 'Phone lead website', line_items: LINES, status: 'sent', number: 4, sent_at: '2026-11-30T17:00:00Z', expires_at: '2026-12-30T17:00:00Z' }, brand, ctx));
  ok('the PDF says the same: its number, and good until', pdf.includes('Estimate #0004') && pdf.includes('Good until Dec 30, 2026'));
}

// ═══ the town and the phone, wherever a paper prints them ═══
eq('a two-letter state reads as its code; a longer one as written', ['Ca', 'ca', 'CA', 'California', ' tx '].map(stateWords), ['CA', 'CA', 'CA', 'California', 'TX']);
eq('a person’s address the same way', addressText({ street: '12 Elm St', city: 'Burbank', state: 'ca', zip: '91502' }), '12 Elm St\nBurbank, CA 91502');
eq('a phone: ten digits read the one way; the rest as typed', ['8185550199', '+1 818 555 0142', '(818)555-0142', '555-0100', '+44 20 7946 0958', '818-555-0142 ext 12', ''].map(phoneWords), ['(818) 555-0199', '(818) 555-0142', '(818) 555-0142', '555-0100', '+44 20 7946 0958', '818-555-0142 ext 12', '']);
eq('a party’s lines carry the phone that way', partyLines({ name: 'Riley Park', phone: '8185550181' }), ['Riley Park', '(818) 555-0181']);

// ═══ 0421: the numbers come from the first send (the SQL is the contract) ═══
{
  const mig = Deno.readTextFileSync(new URL('../../supabase/migrations/0421_numbers_at_send.sql', import.meta.url));
  const pack = Deno.readTextFileSync(new URL('../../docs/presence/APPLY-0421-prod.sql', import.meta.url));
  const sentFields = [...SENT_INVOICE_FILTER.matchAll(/(\w+)\.(?:not\.is\.null|gt\.0)/g)].map((m) => m[1]).sort();
  const inv = (mig.match(/function public\.presence_invoice_number\(\)[\s\S]*?end \$\$;/) || [''])[0];
  ok('0421: an invoice takes its number only once it has gone out, by the pages’ own sent rule, or once paid',
    sentFields.join() === 'first_sent_at,link_gen,processing_since,stripe_url' && sentFields.every((f) => inv.includes(`new.${f}`)) && /new\.status = 'paid'/.test(inv) && /new\.number is null and new\.payment_for is null/.test(inv), sentFields.join());
  ok('0421: both numbers are given before insert or update, so a later send numbers a saved draft',
    /create trigger presence_invoices_number before insert or update on public\.presence_invoices/.test(mig) && /create trigger presence_estimates_number before insert or update on public\.presence_estimates/.test(mig));
  ok('0421: estimates get a number of their own per studio, and the ones already sent are numbered oldest first',
    /add column if not exists number integer/.test(mig) && /unique index if not exists presence_estimates_site_number_uq on public\.presence_estimates \(site_id, number\) where number is not null/.test(mig) && /row_number\(\) over \(partition by site_id order by coalesce\(sent_at, created_at\)/.test(mig));
  const body = (s) => s.slice(s.indexOf('create or replace function public.presence_invoice_number()'), s.indexOf('comment on column public.presence_estimates.number'));
  ok('APPLY-0421 holds the same change and notes it in the ledger', body(pack) === body(mig) && /select public\.presence_ledger_note\(421, 'numbers_at_send'\);\s*$/.test(pack));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
