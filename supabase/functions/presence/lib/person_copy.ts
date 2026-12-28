// ── Builder item 794: what a business keeps about one person, as a file a person can read ──────
// A client's customer asks the business what it keeps about them (reports/data-requests-2026-12-19.md,
// option A). "Download what we keep" gathers it on one business (routes/erase_person.ts gatherPerson)
// and this writes it as one zip: READ-ME.txt in plain words, a spreadsheet for each kind of thing, and
// everything.json with all of it. Also here: the keyed fingerprints an erase keeps so "Erase again"
// can find the person after a restore brings their rows back, and the words for the list of erases.
// Pure, apart from reading the server's key for the fingerprints.
import { toCsv, zipStore } from './zip_csv.ts';
import { dialNumber, ownDots } from './phone_bar.ts';
import { filesOf } from './form_files.ts';
import { maybeArrived } from './email_log.ts';
import { dayIn, clockIn, zoneWords } from './day_in.ts';
import { healthWord } from './first_email.ts';
import { surveyCells, type SurveyAnswer } from './survey_answers.ts';
import { replySide } from './message_side.ts';
import { bookingStands } from './booking_past.ts';   // builder item 893: "No-show", not no_show
import { linkKey, linkRoots, deriveLinkKey, hmacSha256 } from '../../_shared/link_keys.ts';

/** An email address as the forms keep it: trimmed, lower case; '' when it isn't one. */
export function cleanEmail(v: unknown): string {
  const e = String(v ?? '').trim().toLowerCase();
  return e.length <= 320 && /^[^\s@,;()<>"]+@[^\s@,;()<>"]+\.[^\s@,;()<>"]+$/.test(e) ? e : '';
}

// ── the fingerprints ──────────────────────────────────────────────────────────
// An erase keeps no detail of the person. To erase them again after a restore, it keeps their
// addresses and phone as HMAC-SHA256 fingerprints under a key the database never holds (the server's
// link root, as its own kind, _shared/link_keys.ts), so a copy of the database alone can't tell who
// was erased, while this server can still recognise them when their rows come back. Review of 794a
// (L4): the business is part of each fingerprint, so one person erased by two businesses can't be
// linked across them either.
const utf8 = (s: string) => new TextEncoder().encode(s);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
// A US number, whatever stands between its parts (818 • 555-0142, 818 / 555-0142, (818): 555-0142): its last seven digits
// alone are other people's too, and an erase can't be undone. An extension is no area code (x212, 555-0199), and neither is
// the end of a longer number (+61 412 345 678, 555-0199).
const US_NUMBER = /(?<![\d+]|(?<![a-z])(?:ext(?:n|ension)?|x)\.?\s?)(?:\+?1|\+)?\(?([2-9]\d\d)\)?[\s\u00b7\u2022:\/,;|#.\u2010-\u2015-]*([2-9]\d\d)[\s\u00b7\u2022:\/.\u2010-\u2015-]*(\d{4})(?!\d)/gi;
/** The numbers in a phone box, as a person is matched by them: each by its last ten digits, so a leading 1 or +1 drops.
 *  Builder item 1026: every digit typed was counted, an extension's too, so "Nothing is kept" was said of a record with
 *  (818) 555-0142 ext. 5. Now it is what a Call link would dial (lib/phone_bar.ts: an extension, "(cell)" and other words
 *  left out), and every number when the box holds two. A row of digits alone is read whole as well: a country code may
 *  stand there without its "+". A label ends at its colon ("Cell 1:"), and a dot parts two numbers as a comma does. A box
 *  where no part holds a number is read for a US number in it (#2 818-555-0142 ext 55), and else as it was before 1026:
 *  the last ten of every digit typed. Pure. */
export const phoneTails = (p: unknown): string[] => {
  const box = String(p ?? '').slice(0, 200), typed = box.replace(/\D/g, ''), us: string[] = [];
  let end = 0;
  const whole = box.replace(US_NUMBER, (m, a, b, c, at) => {
    // the three digits end a number from abroad when the digits in front, since the last US number, make one with them (9 to 13)
    const before = (box.slice(end, at).match(/\d[\d\s().\u00b7\u2022-]*$/)?.[0] || '').replace(/\D/g, '').length + 3;
    if (/[\u00b7\u2022:\/,;|#\n]/.test(m) && before > 8 && before < 14) return m;
    end = at + m.length;
    us.push(a + b + c); return `${a}-${b}-${c}`;
  });
  const each = ownDots(whole).split(/\s(?:or|and|&)\s|\s\/|\/\s|[,;|#:\u00b7\u2022\n]/i).flatMap((one) => {
    const dial = dialNumber(one).replace(/\D/g, ''), all = /[a-z]/i.test(one) ? '' : one.replace(/\D/g, '');
    return (all.length > 11 && all.length < 16 ? [all, dial] : [dial, all]).filter((d) => d.length >= 7).map((d) => d.slice(-10));
  });
  return [...new Set(each.length || us.length || typed.length < 7 ? [...each, ...us] : [typed.slice(-10)])];   // 818-555-0142 cell 747-555-0133: both
};
/** The first of them; '' for none. Pure. */
export const phoneTail = (p: unknown): string => phoneTails(p)[0] || '';
export const markOf = (key: string, siteId: string, value: string) => hex(hmacSha256(utf8(key), utf8(`studio-os/erase-mark/v1/${siteId}/${value}`))).slice(0, 40);
/** The fingerprints for one person: each address, and their phone's digits. Empty when the server holds no key. */
export function eraseMarks(siteId: string, emails: string[], phone: string, key = linkKey('erase_mark')): string[] {
  if (!key || !siteId) return [];
  const vals = [...new Set(emails.map(cleanEmail).filter(Boolean).map((e) => `e:${e}`).concat(phoneTail(phone) ? [`p:${phoneTail(phone)}`] : []))];
  return vals.map((v) => markOf(key, siteId, v));
}
/** Every key a fingerprint may have been made with: the one used now, then the same kind from the
 *  server's other roots, so setting LINK_SECRET later still finds people erased before. */
export function markKeys(): string[] {
  return [...new Set([linkKey('erase_mark'), ...linkRoots().map((r) => deriveLinkKey(r, 'erase_mark'))].filter(Boolean))];
}
/** Pure: which of these values (`e:<email>` or `p:<digits>`) carry one of the marks, under any key. */
export function marked(siteId: string, values: string[], marks: string[], keys: string[] = markKeys()): string[] {
  const want = new Set(marks);
  return [...new Set(values)].filter((v) => keys.some((k) => want.has(markOf(k, siteId, v))));
}
export const emailValue = (e: string) => `e:${cleanEmail(e)}`;
export const phoneValues = (p: unknown): string[] => phoneTails(p).map((d) => `p:${d}`);
/** How a number was read before builder item 1026: the last ten of every digit typed. An erase from then keeps its fingerprint that way. */
export const phoneValueWas = (p: unknown): string => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 7 ? `p:${d.slice(-10)}` : ''; };

// ── the words for the list of erases (Settings) ──────────────────────────────
const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
const ERASED_WORDS: Array<[string, string, string]> = [
  ['enquiries', 'message', 'messages'], ['bookings', 'booking', 'bookings'], ['reviews', 'review', 'reviews'],
  ['sent_emails', 'email sent to them', 'emails sent to them'], ['held_emails', 'email from them', 'emails from them'],
  ['newsletters', 'newsletter sent to them', 'newsletters sent to them'], ['threads', 'conversation', 'conversations'],
  ['outbox', 'waiting email', 'waiting emails'], ['timeline', 'note or call on their timeline', 'notes and calls on their timeline'],
  ['deal_notes', 'note on a deal', 'notes on deals'], ['time_notes', 'note on time logged', 'notes on time logged'], ['todos', 'to-do', 'to-dos'], ['other_addresses', 'other address', 'other addresses'],
  ['merged', 'older record', 'older records'], ['testimonials', 'testimonial', 'testimonials'], ['google_reviews', 'Google review copy', 'Google review copies'],
  ['ai_summaries', 'AI summary', 'AI summaries'], ['deleted_customers', 'line on the list of deleted customers', 'lines on the list of deleted customers'],
  ['survey_answers', 'project survey answer', 'project survey answers'],   // builder item 863
  ['prospects', 'business on your Prospects list', 'businesses on your Prospects list'],   // builder item 871
  ['pitch_packs', 'pitch pack for another business', 'pitch packs for other businesses'],
  ['review_asks', 'address on your note of asking them for a review', 'addresses on your notes of asking them for a review'],   // builder item 883
  ['other_records', 'other record of theirs', 'other records of theirs'],
];
/** Pure: one erase in a line of counts, never who it was. "Their record, 2 messages and 1 booking." */
export function erasureWords(counts: Record<string, unknown> | null | undefined): string {
  const c = counts && typeof counts === 'object' ? counts : {};
  const num = (k: string) => Math.max(0, Math.floor(Number((c as Record<string, unknown>)[k]) || 0));
  const parts = ERASED_WORDS.filter(([k]) => num(k) > 0).map(([k, one, many]) => n(num(k), one, many));
  const rec = (c as Record<string, unknown>).record;   // 0: found by an email alone, with no record; absent on the erases before builder item 794, which all had one
  const head = rec === 0 || rec === false ? [] : Number(rec) > 1 ? [`${Math.floor(Number(rec))} people’s records`] : ['their record'];   // Erase again may take several people (re-review of 794a, 5)
  const all = [...head, ...parts];
  // review of 794a (L1): a run that stopped part way says so, and Erase this person again finishes it
  const stopped = (c as Record<string, unknown>).partial ? ' It stopped part way: erase them again to finish.' : '';
  if (!all.length) return 'Nothing was left to erase.' + stopped;
  const line = all.length === 1 ? all[0] : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
  return line.charAt(0).toUpperCase() + line.slice(1) + '.' + stopped;
}

// ── the copy ──────────────────────────────────────────────────────────────────
/** What gatherPerson read, plus what only the copy needs. Rows are as the database keeps them. */
export interface PersonCopy {
  business: string; made: string; /** the business's own zone: every time in the copy is on its clock (builder item 735) */ zone?: string;
  name: string; email: string; emails: string[]; phone: string;
  contact: Record<string, any> | null; merged: Array<Record<string, any>>;
  enquiries: any[]; deletedEnquiries: any[]; bookings: any[]; reviews: any[];
  sentEmails: any[]; heldEmails: any[]; newsletters: Array<Record<string, any>>; threads: Array<Record<string, any>>; outbox: any[];
  timeline: any[]; todos: any[]; deals: any[]; dealNotes: any[]; timeNotes?: any[]; /** how many notes on time logged aren't in it: they may be about them, or whoever downloads may not read them */ timeLeft?: { maybe: number; hidden: number }; invoices: any[]; agreements: any[]; signing: any[];
  /** builder item 863: their answers to "How did it go?", and each project's name */
  surveys: Array<SurveyAnswer & { project: string }>;
  /** builder item 871: the businesses on the Prospects list that are theirs, each with its pitch pack, and the call-backs about them */
  prospects?: any[];
  /** builder item 883: each time a review was asked for at their address */
  reviewAsks: Array<{ at: string; project: string }>;
  doNotEmail: { reason: string; since: string } | null;
  more: boolean;
  /** builder item 867: they are known here by their number, so what was left with it and no email is in the copy */
  byNumber?: boolean;
  /** a number of theirs somebody else here has too: what was left with it is not in the copy, and the copy, which goes to
   *  the person who asked, doesn't say that somebody else has it */
  numberLeftOut?: boolean;
  /** builder item 1026: a booking or review with an address of theirs that hangs on somebody else's record is not in the copy */
  addressLeftOut?: boolean;
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const money = (cents: unknown) => (Number.isFinite(Number(cents)) && cents !== null && cents !== '' ? (Number(cents) / 100).toFixed(2) : '');
/** The answers a form kept beside name, email, phone and message, without the business's own keys. */
function otherAnswers(fields: unknown): string {
  if (!fields || typeof fields !== 'object') return '';
  return Object.entries(fields as Record<string, unknown>).filter(([k, v]) => !k.startsWith('__') && v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `${k}: ${s(v)}`).join('; ');
}
const repliesOf = (fields: any): Array<{ body: string; at: string; unsure: boolean }> => Array.isArray(fields?.__studio_replies) ? fields.__studio_replies.filter((r: any) => r && typeof r.body === 'string').map((r: any) => ({ body: String(r.body), at: s(r.at), unsure: r.unsure === true })) : [];   // unsure: sales item 422
const noteOf = (fields: any): string => (fields?.__studio_note && typeof fields.__studio_note.body === 'string' ? String(fields.__studio_note.body) : '');
const enquiryFields = (e: any) => (e && typeof e.fields === 'object' && e.fields ? e.fields : {});
const ACTIVITY = (d: any) => s(d?.activity_kind || d?.kind || 'note');

/** Pure: the person's copy as the files that go in the zip. */
export function copyFiles(c: PersonCopy): Array<{ name: string; data: Uint8Array }> {
  const day = (iso: unknown) => dayIn(iso, c.zone), when = (iso: unknown) => clockIn(iso, c.zone);
  const enc = new TextEncoder();
  const msgs = [...c.enquiries.map((e) => ({ e, gone: false })), ...c.deletedEnquiries.map((g) => ({ e: g.row || {}, gone: true }))];
  const messages = msgs.map(({ e, gone }) => {
    const f = enquiryFields(e);
    return [when(e.created_at), s(e.name), s(e.email), s(e.phone), s(e.message), otherAnswers(f),
      filesOf(f).map((x) => `${x.name} (${Math.max(1, Math.round(x.size / 1024))} KB)`).join('; '),
      repliesOf(f).map((r) => `${when(r.at)}: ${maybeArrived(r.body, r.unsure)}`).join('\n\n'), gone ? 'Deleted lately' : s(e.status), noteOf(f)];
  });
  const bookings = c.bookings.map((b) => [s(b.slot_start_local).replace('T', ' ') || when(b.slot_start), s(b.type_name), bookingStands(b.status), s(b.customer_name), s(b.customer_email), s(b.customer_phone), s(b.note), money(b.price_cents), when(b.created_at)]);
  const reviews = c.reviews.map((r) => [when(r.created_at), s(r.rating), s(r.body), r.status === 'approved' ? 'Yes' : 'No', s(r.owner_reply)]);
  const emails: unknown[][] = [
    ...c.sentEmails.map((m) => [when(m.sent_at || m.created_at), 'To them', s(m.subject), '', m.opened_at ? `Opened ${when(m.opened_at)}` : '']),
    ...msgs.flatMap(({ e }) => repliesOf(enquiryFields(e)).map((r) => [when(r.at), 'To them, a reply to their message', '', r.body, r.unsure ? 'May not have arrived' : ''])),
    ...c.heldEmails.map((m) => [when(m.created_at), 'From them, held back', s(m.subject), s(m.body), m.status === 'let_in' ? 'Let in' : 'Held']),
    ...c.newsletters.map((m) => [when(m.created_at), 'To them, a newsletter', s(m.subject), '', m.status === 'sent' ? 'Sent' : 'Not sent']),
    ...c.threads.flatMap((t) => [[when(t.created_at), 'From them, a conversation', s(t.subject), s(t.body), s(t.status)],
      ...(Array.isArray(t.messages) ? t.messages : []).map((m: any) => [when(m.created_at), replySide(m, t.requester) === 'client' ? 'From them' : 'To them', s(t.subject), s(m.body), ''])]),
    ...c.outbox.map((m) => [when(m.created_at), 'To them, waiting to go', s(m.subject), '', s(m.status)]),
  ];
  const history: unknown[][] = [
    ...c.timeline.map((x) => [when(x.occurred_at || x.created_at), s(x.kind), s(x.subject), s(x.body)]),
    ...c.dealNotes.map((x) => [when(x.created_at), `${ACTIVITY(x.detail)} on a deal`, s(x.detail?.subject), s(x.detail?.body ?? x.detail?.note ?? x.detail?.text)]),
    ...(c.timeNotes || []).map((x) => [day(x.day), 'time logged', `${s(x.minutes)} minutes`, s(x.note)]),   // sales item 199
    ...c.todos.map((x) => [day(x.due_date) || when(x.created_at), 'to-do', s(x.title), s(x.status)]),
    ...c.reviewAsks.map((a) => [when(a.at), 'Asked for a review', a.project, '']),
  ];
  const records: unknown[][] = [
    ...c.deals.map((d) => ['Deal', s(d.title), money(d.expected_value_cents), s(d.stage), when(d.created_at), '']),
    ...c.invoices.map((i) => ['Invoice', s(i.title), money(i.amount_cents), s(i.status), day(i.paid_at) || day(i.due_date), '']),
    ...c.agreements.map((k) => ['Agreement', s(k.title), '', s(k.status), when(k.signed_at || k.sent_at || k.created_at), [s(k.signer_name), s(k.signer_email)].filter(Boolean).join(', ')]),
    ...c.signing.map((g) => ['Signing record', s(g.doc_kind), '', 'Signed', when(g.created_at), [s(g.signer_name), g.ip ? `from ${s(g.ip)}` : ''].filter(Boolean).join(' ')]),
  ];
  const surveys = c.surveys.map((a) => { const w = surveyCells(a.message); return [when(a.at), a.project, w.rating, w.words]; });
  const prospects = (c.prospects || []).map((p) => [s(p.business_name), s(p.phone), s(p.website), s(p.address), s(p.industry), healthWord(p.site_health, p.site_reason), day(p.site_checked_at), s(p.status), s(p.notes), p.pitch_pack ? `Made ${day(p.pitch_pack.built_at || p.pitch_pack.created_at)}` : '', day(p.created_at), p.deleted_at ? 'Taken off the list' : '']);
  const counted = (k: number, one: string, many: string) => (k ? [`  ${n(k, one, many)}`] : []);
  const who = c.name && c.name !== c.email ? `${c.name}${c.email ? ` (${c.email})` : ''}` : c.email || c.name || 'this person';
  const readme = [
    `What ${c.business || 'this business'} keeps about ${who}.`,
    `Made ${when(c.made)}, ${zoneWords(c.zone)}. Every time in these files is on that clock.`,
    '',
    'In this copy:',
    ...(c.contact ? ['  their record: name, addresses, phone and the details typed about them'] : ['  no record of them, only what they sent or what was sent to them']),
    ...counted(msgs.length, 'message they sent through the website', 'messages they sent through the website'),
    ...counted(c.bookings.length, 'booking', 'bookings'),
    ...counted(c.reviews.length, 'review', 'reviews'),
    ...counted(emails.length, 'email to or from them', 'emails to or from them'),
    ...counted(history.length, 'call, note or to-do about them', 'calls, notes and to-dos about them'),
    ...counted(surveys.length, 'answer to your project survey', 'answers to your project survey'),
    ...counted(prospects.length, 'business of theirs on the Prospects list', 'businesses of theirs on the Prospects list'),
    ...counted(records.length, 'deal, invoice or agreement', 'deals, invoices and agreements'),
    ...(c.doNotEmail ? [`  they are on the do-not-email list since ${day(c.doNotEmail.since)}`] : []),
    // re-review of 794a (6): the look-up counts these and the copy doesn't (M4), so it says so
    c.byNumber ? `Messages and bookings left with ${c.numberLeftOut ? 'one of their phone numbers' : 'their phone number'} and no email are in it. Check they are theirs: people can share a number.${c.numberLeftOut ? ' What was left with another number of theirs is left out: it may be someone else’s.' : ''}`
      : 'A message or booking that shares only their phone number, with no email, is left out: it may be someone else’s.',
    ...(c.addressLeftOut ? ['A booking or review with an address of theirs that is on another record here is left out: it may be someone else’s.'] : []),
    // sales item 199
    ...(c.timeLeft?.maybe ? [`${n(c.timeLeft.maybe, 'note on time logged may be about them and is left out', 'notes on time logged may be about them and are left out')}. Erase this person shows ${c.timeLeft.maybe === 1 ? 'it' : 'them'}.`] : []),
    ...(c.timeLeft?.hidden ? [`${n(c.timeLeft.hidden, 'note on time logged is about them, or may be, and is left out', 'notes on time logged are about them, or may be, and are left out')}: only the studio’s own team can read ${c.timeLeft.hidden === 1 ? 'it' : 'them'}. Ask someone on it to download this copy.`] : []),
    '',
    'The files:',
    '  messages.csv, bookings.csv, reviews.csv, emails.csv, history.csv, survey-answers.csv and records.csv open in Excel, Numbers or Google Sheets.',
    ...(prospects.length ? ['  prospects.csv opens the same way: what you kept about their business before you worked together.'] : []),
    '  everything.json holds all of it in one file, for a computer to read.',
    '  Files they sent with a message are named in messages.csv. They are kept with the message in your Inbox.',
    '',
    'Before you send this to them, read it through: it includes notes your team wrote about them.',
    'Invoices and signed agreements are kept even when someone asks to be erased, because they are the business’s own records.',
    'Copies in the daily backups go by themselves within 35 days.',
    ...(c.more ? ['', 'They have a great deal kept here, so this copy leaves some of it out. Download again after erasing to see what is left, or ask for help.'] : []),
  ].join('\r\n') + '\r\n';
  // the site's own keys, hashes, a stored file's path and a waiting email's inner payload stay out, at any depth
  const strip = (row: any): any => {
    if (Array.isArray(row)) return row.map(strip);
    if (!row || typeof row !== 'object') return row ?? null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) if (!/^(site_id|ip_hash|.*_token|.*secret.*|payload|path|token)$/.test(k)) out[k] = strip(v);
    return out;
  };
  const everything = {
    made: c.made, business: c.business, person: { name: c.name, email: c.email, other_emails: c.emails.filter((e) => e !== c.email), phone: c.phone },
    record: strip(c.contact), older_records: c.merged.map(strip),
    messages: c.enquiries.map(strip), messages_deleted_lately: c.deletedEnquiries.map((g) => strip(g.row || {})),
    bookings: c.bookings.map(strip), reviews: c.reviews.map(strip),
    emails_sent_to_them: c.sentEmails.map(strip), emails_from_them_held: c.heldEmails.map(strip), newsletters: c.newsletters.map(strip),
    conversations: c.threads.map(strip), emails_waiting: c.outbox.map(strip),
    timeline: c.timeline.map(strip), to_dos: c.todos.map(strip), deals: c.deals.map(strip), notes_on_deals: c.dealNotes.map(strip), notes_on_time_logged: (c.timeNotes || []).map(strip),
    invoices: c.invoices.map(strip), agreements: c.agreements.map(strip), signing_records: c.signing.map(strip),
    project_survey_answers: c.surveys.map(strip), asked_for_a_review: c.reviewAsks.map(strip),
    prospects: (c.prospects || []).map(strip),
    do_not_email: c.doNotEmail,
  };
  return [
    { name: 'READ-ME.txt', data: enc.encode(readme) },
    { name: 'messages.csv', data: enc.encode(toCsv(['Sent', 'Name', 'Email', 'Phone', 'Message', 'Other answers', 'Files', 'Your replies', 'Status', 'Your team’s note'], messages)) },
    { name: 'bookings.csv', data: enc.encode(toCsv(['When', 'Service', 'Status', 'Name', 'Email', 'Phone', 'Note', 'Price', 'Booked on'], bookings)) },
    { name: 'reviews.csv', data: enc.encode(toCsv(['Written', 'Stars', 'Words', 'Shown on the website', 'Your reply'], reviews)) },
    { name: 'emails.csv', data: enc.encode(toCsv(['When', 'Which way', 'Subject', 'Words', 'Status'], emails)) },
    { name: 'history.csv', data: enc.encode(toCsv(['When', 'What', 'Subject', 'Words'], history)) },
    { name: 'survey-answers.csv', data: enc.encode(toCsv(['Answered', 'Project', 'Rating', 'What they wrote'], surveys)) },
    ...(prospects.length ? [{ name: 'prospects.csv', data: enc.encode(toCsv(['Business', 'Phone', 'Website', 'Address', 'Kind', 'What a look at their website found', 'Checked on', 'Status', 'Your notes', 'Pitch pack', 'Added', 'On the list'], prospects)) }] : []),   // only a studio with a Prospects list has one
    { name: 'records.csv', data: enc.encode(toCsv(['Kind', 'Title', 'Amount', 'Status', 'Date', 'Signed by'], records)) },
    { name: 'everything.json', data: enc.encode(JSON.stringify(everything, null, 2)) },
  ];
}

/** Pure: the zip and its file name, from the person's name or address and the day. */
export function copyZip(c: PersonCopy, now = new Date()): { name: string; bytes: Uint8Array } {
  const slug = (c.name || c.email || 'person').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'person';
  return { name: `what-we-keep-${slug}-${dayIn(now.toISOString(), c.zone)}.zip`, bytes: zipStore(copyFiles(c), now) };
}
