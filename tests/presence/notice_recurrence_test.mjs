// ── Notice recurrence — the once-per-lifetime trap, closed for good ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/notice_recurrence_test.mjs
//
// clearNotice (lib/notice.ts) only ever PATCHes status='dismissed' — the row
// SURVIVES and holds the unique (client_id, kind, period) key forever. So any
// notice whose period is a static per-entity constant AND which has a
// clear/teardown path fires ONCE PER LIFETIME:
//   · site_down keyed `site:<id>`      → outage #2 of any site, silent forever
//   · connection_expired `conn:<key>`  → every re-expiry after one reconnect, silent
//   · deal_followup `deal:<id>`        → a re-stalled deal, silent
//
// PART A is THE INVARIANT: walk every raiseNotice call site in the shipped
// source; any kind that has a clearNotice/clearNoticePrefix (or raw
// PATCH-dismissed) teardown ANYWHERE must carry a time bucket in its period —
// or be explicitly justified below as a genuinely terminal per-EVENT id (an
// invoice pays once; a publish attempt fails once). This fails RED on the three
// defects above pre-fix, and on every future kind that repeats the mistake.
// PART B proves the bucket helpers actually bucket (a helper that returned a
// constant would satisfy Part A's text scan and reopen the hole).
// PART C drives the real code through a fetch fake: the second outage notifies,
// the second token expiry notifies, the re-stalled deal re-nudges, and every
// teardown clears by prefix + the pre-bucket legacy key.
import { pinClock } from './clock.mjs';
const ROOT = new URL('../../', import.meta.url);
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('PLATFORM_REPLY_TO', 'eric@davisdigitalstudio.com');
Deno.env.set('OPS_ALERT_EMAIL', 'ops@davisdigitalstudio.com');

// ═══════════════════════════════════════════════════════════════════════════
// PART A — THE INVARIANT (source scan, automatic discovery)
// ═══════════════════════════════════════════════════════════════════════════
function walkTs(dir, out = []) {
  for (const e of Deno.readDirSync(dir)) {
    const u = new URL(e.name + (e.isDirectory ? '/' : ''), dir);
    if (e.isDirectory) { if (e.name !== 'node_modules') walkTs(u, out); }
    else if (e.name.endsWith('.ts')) out.push(u);
  }
  return out;
}
const FILES = walkTs(new URL('supabase/functions/', ROOT)).map((u) => ({
  path: u.pathname.split('supabase/functions/')[1],
  src: (() => { try { return Deno.readTextFileSync(u); } catch { return ''; } })(),
}));
ok('A0: the scan reads the platform source (guard against an empty haystack)',
  FILES.length > 50 && FILES.reduce((a, f) => a + f.src.length, 0) > 200_000);

// 1) every raiseNotice/raiseNoticeDetailed/raiseNoticeAgain call site → (file, kind, period expr)
const raises = [];
for (const f of FILES) {
  const re = /raiseNotice(?:Detailed|Again)?\(\{/g;
  let m;
  while ((m = re.exec(f.src)) !== null) {
    const win = f.src.slice(m.index, m.index + 700);
    const kind = (win.match(/kind:\s*'([^']+)'/) || [])[1] || null;
    const period = (win.match(/period:\s*([^\n]+?),(?:\s*(?:headline|status|\n))/) || win.match(/period:\s*([^\n]+?),?\s*\n/) || [])[1] || '';
    raises.push({ file: f.path, kind, period: period.trim() });
  }
}
ok('A0: the raise-site scan finds the fleet (>= 20 sites)', raises.length >= 20, `found ${raises.length}`);
// non-literal kinds must be ONLY the service-bridge wrapper (its client_* kinds
// are silent throttle ledgers with no teardown) and the reviewer-decision helper.
const dynamicKinds = raises.filter((r) => !r.kind);
// service_bridge: the client_* throttle wrapper (silent ledger, no teardown).
// lib/notice: notifyOwnerOfReviewerDecision (approval_decided, no teardown).
// lifecycle: the LifecycleKind loop (`kind, period: dedupe` — trial/lapse/
// win-back comms; none of those kinds has a teardown anywhere).
// routes/drafts: Send's marks (sales item 210) are written on the automatic reminders' own keys, each justified in
// TERMINAL_OK below. drafts_210_test B28 presses Send for all three kinds and holds every key it writes to that list.
ok('A0: every dynamic-kind raise site is a known wrapper, not an escape hatch',
  dynamicKinds.every((r) => /service_bridge\.ts|lib\/notice\.ts|routes\/drafts\.ts/.test(r.file) || (/commerce\/lifecycle\.ts/.test(r.file) && r.period.includes('dedupe'))),
  dynamicKinds.map((r) => `${r.file} (${r.period})`).join(', '));

// 2) every kind that has a teardown anywhere (shared helpers or raw PATCH)
const ALL_SRC = FILES.map((f) => f.src).join('\n');
const clearedKinds = new Set();
for (const m of ALL_SRC.matchAll(/clearNotice(?:Prefix)?\([^,)]+,\s*'([^']+)'/g)) clearedKinds.add(m[1]);
for (const m of ALL_SRC.matchAll(/kind=eq\.([a-z_]+)[\s\S]{0,260}?PATCH[\s\S]{0,260}?status['":\s]+['"`]dismissed/g)) clearedKinds.add(m[1]);
ok('A0: the teardown scan sees the known clears', ['site_down', 'connection_expired', 'deal_followup', 'support_aging', 'publish_failed', 'retainer_status'].every((k) => clearedKinds.has(k)),
  [...clearedKinds].join(', '));

// 3) THE RULE. A cleared kind's period must carry a TIME BUCKET (a recurring
// condition can recur), unless the period is a justified per-EVENT id — an id
// minted once per occurrence, so a new occurrence gets a new key by itself.
const BUCKET_TOKENS = /supportAgingPeriod\(|dealFollowupPeriod\(|leadFollowupPeriod\(|connExpiredPeriod\(|siteDownPeriod\(|retainerNoticePeriod\(|dealTaskPeriod\(|nextStepPeriod\(|noticeWeekBucket\(|periodOf\(|todoMailPeriod\(/;
const TERMINAL_OK = [
  // marker in the period expr → why once-per-key is HONEST for it
  { kind: 'invoice_void_paid', marker: 'trashBillingPeriod(', why: 'trashbill:<client>:<day it went to the Trash> (Dec 13 2026 review, L07 #2) — one line per move to the Trash whose card Stripe kept charging; Stripe taking the pause, or Restore, takes it down, and a later move gets a new key' },
  { kind: 'pack_looked', marker: 'packLookedPeriod(', why: 'pack:<prospect> (sales item 253) — only the FIRST look asks for the studio, once per prospect by design; later looks are the count on the prospect’s own row, and it is cleared only when the prospect is taken off the list' },
  { kind: 'publish_failed', marker: 'pub:', why: 'each publish attempt has its own pubId — a new failure is a new event id' },
  { kind: 'update_held', marker: 'updateHeldPeriod(', why: 'update:<id>[:late] (builder item 905) — one line per update; one held again is told again on the same row (raiseNoticeAgain, below), and sending, canceling or deleting it, or an address for its foot, takes the line down' },
  { kind: 'site_published', marker: 'pub:', why: 'pub:<publish id> (builder item 459) — one report per publish; the next publish takes the older one down and has its own id' },
  { kind: 'publish_failed', marker: 'sched:', why: 'sched:<row id> (builder item 249) — one row per scheduled publish set aside because a newer version went live; the row is canceled, a terminal state, and scheduling again mints a new row id' },
  { kind: 'publish_failed', marker: 'postOnPeriod(', why: 'post-on:<post>:<the time it was set for> (builder item 701) — said once for a post whose time came, however many tries fail; set for another time it has a new key, a publish of anything else leaves it up (clearPublishFailed), and it comes down when the post is on the site or its schedule changes' },
  { kind: 'publish_failed', marker: 'postOffPeriod(', why: 'post-off:<post>:<day> (builder item 701) — said once a day for a post that couldn\'t be taken off, however often it is pressed; the next day is a new key, and it comes down when the post is off' },
  { kind: 'domain_expiry', marker: 'domainExpiryPeriod(', why: 'exp:<domain>:<expiry date>:<rung> (builder list item 133) — each rung of ONE expiry is said once; a renewal moves the date, so the next expiry gets new keys and the ladder starts again' },
  { kind: 'deal_followup', marker: 'retainerRenewalPeriod(', why: 'retainer:<deal>:renew:<period end> (sales item 163) — a silent ledger row: the week-before note for ONE yearly charge goes once; the next year has a new period end, so a new key' },
  { kind: 'deal_followup', marker: 'plan.period', why: 'Remind now (sales items 166, 425; reminderByHand): invremind:<id>:<leg>, in place of that day’s automatic reminder, once like it, or invremind:<id>:now:<day> on a day without one; the next day is a new key, and paying or voiding takes the prefix down' },
  { kind: 'deal_followup', marker: 'invoiceReminderPeriod(', why: 'invremind:<id>:<leg> — an invoice settles exactly once (paid or voided); each of the three legs (−7 · due · +N) sends once by design (Oct 2026 studio audit, change 10)' },
  // sales items 116 to 118 (Nov 12 2026 review)
  { kind: 'deal_followup', marker: 'draftNudgePeriod(', why: 'invremind:<id>:draft:<date> — one ask per unsent invoice per due date (sales item 141); sending or voiding the invoice takes the invremind prefix down, and a re-dated draft gets a fresh key' },
  { kind: 'deal_followup', marker: 'planPartStuckPeriod(', why: 'invremind:<id>:byitself (sales item 238) — one line per payment plan part that could not go by itself (no email, no Stripe, or its email failed); the part going out (it goes by itself at most once: its pay link is the claim) or being sent or voided takes it down, and a sent part never comes back to this path' },
  { kind: 'deal_followup', marker: 'invoiceReminderFailedPeriod(', why: 'invremind:<id>:<leg>:failed — one row per reminder leg whose email did not leave; the leg sending (or the invoice being paid or voided) takes it down, and a leg sends once' },
  { kind: 'deal_followup', marker: 'lateFeeNoticePeriod(', why: 'invremind:<id>:latefee (sales item 224) — a late fee is added to an invoice once (late_fee_cents guards it) and a waived one is never added again (late_fee_waived_at), so one line per invoice is the truth; paying, voiding or waiving takes it down' },
  { kind: 'retainer_status', marker: 'retainerTwicePeriod(', why: 'retainer:<deal>:twice:<subscription> — one row per extra Stripe subscription; another second approval is another subscription id' },
  { kind: 'retainer_status', marker: 'clientcancel:', why: 'retainer:<deal>:clientcancel:<day> — a client cancels a retainer once; one set up again and cancelled later is on a later day' },
  { kind: 'deal_followup', marker: 'recuremail:', why: 'one row per invoice DATE whose email failed; that invoice is resent by hand, and next month’s has a new date, so a new key' },
  { kind: 'deal_followup', marker: 'remind:', why: 'the unsigned-doc reminder is deliberately once-ever (a silent ledger row)' },
  { kind: 'deal_followup', marker: 'remindfail:', why: 'sales item 350: the one "Reminder didn\'t send" line for a document, raised once after three failed tries (the reminder itself is once-ever), cleared when the document is decided' },
  { kind: 'deal_followup', marker: 'declined:', why: 'a proposal is declined once; period is per-deal — see the adjacent-finding note' },
  { kind: 'deal_signed', marker: '${event}:', why: 'one row per deal, told again on the same row for a second proposal accepted or agreement signed (raiseNoticeAgain, sales item 371). It was called terminal per deal, and a second yes told nobody' },
  { kind: 'deletion_requested', marker: 'del:', why: 'a cancelled deletion request that is re-requested mints a NEW request id' },
  { kind: 'new_review', marker: 'review:', why: 'one row per review; moderating THAT review is terminal — a new review mints a new id' },
  { kind: 'new_booking', marker: 'appt:', why: 'one row per appointment; deciding THAT booking is terminal — a new booking mints a new id' },
  // builder list item 149: the owner hears when a customer moves or cancels
  { kind: 'new_booking', marker: 'moved:', why: 'moved:<appt>:<the moment it moved> — every move is its own row, so moving back and forth is told each time' },
  { kind: 'new_booking', marker: 'canceled:', why: 'canceled:<appt> — a booking is canceled once; a new booking mints a new id' },
  // builder item 516: a booking still waiting for a yes, reminded once the morning after
  // builder item 312: deposits at booking, each once per booking
  { kind: 'new_booking', marker: 'depositfail:', why: 'depositfail:<appt> — a canceled booking\'s deposit refund is asked of Stripe once (its own idempotency key); when Stripe refuses, the owner refunds it by hand, and a new booking mints a new id' },
  { kind: 'new_booking', marker: 'depositlate:', why: 'depositlate:<appt> — money landing after a hold was let go can happen at most once per booking (its one payment page is closed first) and is refunded at once' },
  { kind: 'new_booking', marker: 'depositunknown:', why: 'depositunknown:<appt> — a hold is given up on once, after six hours without an answer from Stripe; the booking is canceled then, a terminal state' },
  { kind: 'new_booking', marker: 'waiting:', why: 'waiting:<appt> — a booking waits for its first yes once and is reminded once, the morning after (a silent ledger row); confirming or declining it is terminal, and a new booking mints a new id' },
  { kind: 'approval_overdue', marker: 'approvalOverduePeriod(', why: 'one row per approval (audit change 8); deciding THAT approval is terminal — a re-request mints a new approval id' },
  // sales review item 47
  // builder item 1091: pictures AI can't make
  { kind: 'deal_followup', marker: 'pictures:once', why: 'pictures:once (a silent ledger row) — notes that the last picture failed; the next picture that works deletes the row, so it is there again for the next failure' },
  { kind: 'deal_followup', marker: 'pictures:off:', why: 'pictures:off:<when this run of failures began> — a run is told once, however often it is tried; a picture that works ends it, and the next run began at another time' },
  { kind: 'deal_followup', marker: 'pictures:trouble:', why: 'pictures:trouble:<when this run of failures began> — the same, for a service that is having trouble' },
  { kind: 'deal_followup', marker: 'offowner:', why: 'offowner:<hand-over id> (sales item 408) — a hand-over is accepted once; who came off the customer with it is said once, and another hand-over has its own id' },
  { kind: 'deal_followup', marker: 'peoplePeriod(', why: 'oldowner:<hand-over id>:<customer> (builder 907, sales item 421) — a hand-over is accepted once; when nothing says which person was the old owner, or they couldn\'t be taken off, the studio is asked once and answers on the customer\'s record; another hand-over has its own id' },
  { kind: 'deal_followup', marker: 'billsPeriod(', why: 'newowner:<hand-over id>:<customer> (sales item 421) — a hand-over is accepted once; who gets the invoices from now on is asked once and answered on the customer\'s record; another hand-over has its own id' },
  { kind: 'deal_signed', marker: 'estimate:', why: 'estimate:<deal>:<estimate> — an estimate is approved once; turning THAT estimate into a proposal or an invoice is terminal, and a new estimate mints a new id' },
  // sales item 179: an Extra work estimate to price (one per change request) and its approval (one per estimate)
  { kind: 'deal_followup', marker: 'extrawork:', why: 'extrawork:<approval> — a change request beyond the included rounds is answered once; a new request mints a new id' },
  { kind: 'deal_followup', marker: 'extradone:', why: 'extradone:<estimate> — an Extra work estimate is approved once; its to-do and draft invoice are made once' },
  { kind: 'deal_followup', marker: 'estdeclined:', why: 'estdeclined:<deal>:<estimate> — an estimate gets one answer; a fresh estimate mints a new id' },
  { kind: 'deal_followup', marker: 'linkPeriod(', why: 'recurlink:<deal>:<schedule>:<date> — one row per send date whose payment link could not be made; the invoice going out, or that date being skipped, changed, paused or stopped, removes it' },
  { kind: 'deal_followup', marker: 'pausePeriod(', why: 'recurpause:<deal>:<schedule>:<date> — one row per send date that could not go out; resuming clears it, and a later pause is on a later date' },
  // sales item 87: the recipes, each a silent ledger row that gates ONE email
  { kind: 'lead_followup', marker: 'enqfollow:', why: 'enqfollow:<enquiry>:<1|2|hand> — each of an enquiry\'s two follow-ups goes once, ever, by design, and so does one sent from Drafts for your OK (item 210); a new enquiry mints a new id' },
  { kind: 'deal_followup', marker: 'expiry:', why: 'expiry:<proposal or estimate> — one note a week before it runs out, once per document; a revised proposal is a new document with a new id' },
  { kind: 'deal_followup', marker: 'reviewAskPeriod(', why: 'reviewask:<project id> — list item 29 asks a finished project\'s client for a review once, ever, by design (a silent ledger row); a reopened and re-finished project is not asked twice' },
  // builder item 494: the review ask after a booking, its one reminder, and the note that its link was opened
  { kind: 'deal_followup', marker: 'askPeriod(', why: 'bookreview:<booking id> (builder item 494) — a customer is asked for a review once per booking, by design (a silent ledger row); the next booking has its own id' },
  { kind: 'deal_followup', marker: 'remindPeriod(', why: 'bookreview2:<booking id> (builder item 494) — the one reminder for one booking\'s ask, once by design' },
  { kind: 'deal_followup', marker: 'sentPeriod(', why: 'bookreview-sent:<booking id> (builder item 730) — notes that one booking\'s ask really went, the mark the one reminder is built from; once by design' },
  { kind: 'deal_followup', marker: 'openPeriod(', why: 'bookreview-open:<booking id> (builder item 494) — notes that one booking\'s review link was opened; once is all it says' },
  // sales items 116, 126, 127: the money lines, cleared once Stripe has done what they asked (commerce/charge_returns.ts)
  { kind: 'invoice_void_paid', marker: 'bouncedPeriod(', why: 'bounced:<invoice>:g<link number> (item 116) — every bounce moves the invoice to a new pay link number, so a second bounce is a new key' },
  { kind: 'invoice_void_paid', marker: "returnPeriod('refundfailed'", why: 'refundfailed:<deal>:<Stripe refund id> — a refund fails once; trying again in Stripe makes a new refund with a new id' },
  { kind: 'invoice_void_paid', marker: "returnPeriod('dispute'", why: 'dispute:<deal>:<Stripe dispute id> — a dispute opens once; one reopened on appeal is told under :again, so its line is never swallowed by the first' },
  { kind: 'invoice_void_paid', marker: "returnPeriod('disputelost'", why: 'disputelost:<deal>:<Stripe dispute id> — a dispute is lost once; turned round on appeal and lost again is told under :again' },
  // sales item 130: the daily check tells a payment whose message was lost the way the webhook tells it (item 116)
  { kind: 'domain_expiry', marker: 'gone:', why: 'gone:<the moment> (builder item 945) — one row for one press of Disconnect by the client: it says what happened then, and another press has its own moment' },
  { kind: 'invoice_void_paid', marker: 'payamount:', why: 'payamount:<invoice>:<Stripe payment id> — a payment is for one amount and is told once; another payment has its own id' },
  // round nine (sales items 342, 349)
  { kind: 'client_said_paid', marker: 'saidPaidPeriod(', why: 'saidpaid:<invoice>:<the moment they pressed> (sales items 226 and 458) — each claim is a line of its own, so a second one is never silent' },
  { kind: 'deal_followup', marker: 'onceKey', why: 'recemail:<hash of the words>:<five-minute bucket> (sales item 342) — a silent ledger row that lets one email from a record go once; the same words to the same person in a later bucket is a new key, and a send that fails deletes its row so a try again goes' },
  { kind: 'invoice_void_paid', marker: 'straysub:', why: 'straysub:<Stripe subscription or checkout id> (PR 704 review, S4) — a subscription paid with nothing to set up is raised once per Stripe id; another one has its own id' },
  { kind: 'invoice_void_paid', marker: 'plannotmade:', why: 'plannotmade:<deal>:<the proposal it planned> (sales item 349) — signing makes a plan\'s later parts once; when it makes none the studio is told once for that proposal, and a new proposal on the deal has its own key' },
  { kind: 'deal_followup', marker: ':renewfail:', why: 'retainer:<deal>:renewfail:<the charge’s day> (sales item 472) — one yearly charge whose note didn’t reach the client; the next charge has its own day' },
  { kind: 'deal_followup', marker: 'feeOldLinkPrefix(', why: 'invremind:<invoice>:latefee:was:<Stripe link> (sales item 479) — a silent mark that names the link a late fee puts out of use; an invoice gets one late fee, and each link has its own id' },
  { kind: 'invoice_void_paid', marker: 'nodeposit:', why: 'nodeposit:<deal>:<agreement> (sales item 456) — an agreement went out and the deposit it asks for couldn\'t be made; told again on the same row (raiseNoticeAgain, below), and a deposit that is there to pay, or taking the agreement back, takes it down' },
  { kind: 'invoice_void_paid', marker: 'paidtwice:', why: 'paidtwice:<invoice>:<Stripe payment id> — each extra payment on an invoice is told once; another extra payment has its own id' },
  // sales item 417 (lib/goes_by_itself.ts): what doesn't go by itself, and an email that went under a claim and was refused
  { kind: 'deal_followup', marker: 'removedPeriod(', why: 'removed:<deal>:<contact>:<the moment they were taken off> — "Reminders to … have stopped", once for each time somebody is taken off the contact list; brought back and taken off again is another moment, so a new key' },
  { kind: 'deal_followup', marker: 'goingPeriod(', why: 'invremind:<id>:byitself:going (sales item 460) — a silent mark on the ledger, never shown: this part\'s pay link was made by the job. A part goes by itself once, and a refused one gives the mark back' },
  { kind: 'deal_followup', marker: 'heldPartPeriod(', why: 'invremind:<id>:byitself:off — one line per payment part held back because its person is off the contact list; a part goes once, and going, being sent by hand or voided takes the line down' },
  { kind: 'deal_followup', marker: 'feeOffPeriod(', why: 'invremind:<id>:latefee:off (sales item 469) — an invoice’s late fee is left out once, because its customer was deleted, and never comes by itself after that; paying or voiding takes the line down' },
  { kind: 'lead_followup', marker: 'c.failed', why: 'lead:<enquiry>:followup<1|2>failed — each follow-up goes once; its one line comes down when it goes, or when the enquiry is answered or marked' },
  { kind: 'deal_followup', marker: 'c.failed', why: 'remindfail:<proposal or estimate> — the note that it has a week left goes once; its one line comes down when it goes, or when the document is decided or withdrawn' },
];
const clearedRaises = raises.filter((r) => r.kind && clearedKinds.has(r.kind));
ok('A0: cleared-kind raise sites exist to check (>= 8)', clearedRaises.length >= 8, `found ${clearedRaises.length}`);
for (const r of clearedRaises) {
  const bucketed = BUCKET_TOKENS.test(r.period);
  const terminal = TERMINAL_OK.find((t) => t.kind === r.kind && r.period.includes(t.marker));
  ok(`A1: [${r.file}] kind '${r.kind}' period ${r.period || '(?)'} is bucket-carrying or justified terminal`,
    bucketed || !!terminal,
    'this kind has a clearNotice teardown somewhere: a static per-entity period means ONCE PER LIFETIME — bucket it (see lib/notice.ts) or justify it in TERMINAL_OK');
}
// the allowlist must not go stale: every entry must still match a live site.
for (const t of TERMINAL_OK) {
  ok(`A2: TERMINAL_OK entry '${t.kind}' + '${t.marker}' still matches a real raise site`,
    clearedRaises.some((r) => r.kind === t.kind && r.period.includes(t.marker)),
    'remove or update the stale justification');
}

// sales item 371: raiseNoticeAgain tells every time it is called, so it may only be called where a guarded status flip
// lets one request through. A new call site needs that guard, and a line here saying which one it is.
const AGAIN_OK = [{ file: 'sales.ts', marker: '${event}:', why: 'raiseDealReady, reached only after the accept and the sign write status=eq.sent and get their row back, and for a signature only by the press that writes its line in the history (sales item 456)' },
  { file: 'sales.ts', marker: '`nodeposit:', why: 'ensureDepositForContractSend, a person\'s own press of Send or Copy link that couldn\'t make the deposit; two at once clash on the deposit\'s key' },   // sales item 456
  { file: 'broadcast.ts', marker: 'updateHeldPeriod(', why: 'holdBroadcast, only when the write from sending to draft returned the row' }];   // builder item 905
{
  const again = FILES.flatMap(({ path: file, src }) => [...src.matchAll(/raiseNoticeAgain\(\{/g)].map((m) => ({ file, call: src.slice(m.index, m.index + 300) })));
  ok('A3: every raiseNoticeAgain call site is one listed here with its guard', again.length === AGAIN_OK.length && again.every((c) => AGAIN_OK.some((a) => c.file.endsWith(a.file) && c.call.includes(a.marker))), JSON.stringify(again.map((c) => [c.file, c.call.slice(0, 80)])));
}

// 4) the documented pass: email_auth has NO clear path today, so its once-ever
// `emailauth:<site>` period is fine — and the invariant must SAY so, not trip.
ok('A3: email_auth is raised once-ever per site (emailauth:<siteId>)',
  raises.some((r) => r.kind === 'email_auth' && r.period.includes('emailauth:')));
ok('A3: …and has no teardown anywhere, so the invariant deliberately passes it',
  !clearedKinds.has('email_auth'));

// 5) the paired teardown rule: every bucketed cleared kind must be cleared by
// PREFIX (all buckets at once) somewhere, plus the pre-bucket legacy exact key.
for (const [kind, prefixHelper, legacyHelper] of [
  ['site_down', 'siteDownPeriodPrefix', 'siteDownLegacyPeriod'],
  ['connection_expired', 'connExpiredPeriodPrefix', 'connExpiredLegacyPeriod'],
  ['deal_followup', 'dealFollowupPeriodPrefix', 'dealFollowupLegacyPeriod'],
]) {
  ok(`A4: '${kind}' is cleared via ${prefixHelper} (every bucket at once)`,
    new RegExp(`clearNoticePrefix\\([^)]*'${kind}',\\s*${prefixHelper}\\(`).test(ALL_SRC));
  ok(`A4: '${kind}' also clears the pre-bucket legacy key (${legacyHelper})`,
    new RegExp(`clearNotice\\([^)]*'${kind}',\\s*${legacyHelper}\\(`).test(ALL_SRC));
}
ok(`A4: 'support_aging' keeps its prefix + legacy pair (the idiom this fix copies)`,
  /clearNoticePrefix\([^)]*'support_aging',\s*supportAgingPeriodPrefix\(/.test(ALL_SRC) &&
  /clearNotice\([^)]*'support_aging',\s*supportAgingLegacyPeriod\(/.test(ALL_SRC));
ok(`A4: 'retainer_status' recovery clears by its prefix`,
  /clearNoticePrefix\([^)]*'retainer_status',\s*retainerNoticePeriodPrefix\(/.test(ALL_SRC));

// ═══════════════════════════════════════════════════════════════════════════
// PART B — the bucket helpers actually bucket (pure)
// ═══════════════════════════════════════════════════════════════════════════
const N = await import('../../supabase/functions/presence/lib/notice.ts');
const WEEK = 7 * 86400_000;
const t0 = Date.parse('2026-07-20T12:00:00Z');
{
  const start = Math.floor(t0 / WEEK) * WEEK;
  for (const [name, fn, prefix] of [
    ['connExpiredPeriod', (t) => N.connExpiredPeriod('google_search_console', t), N.connExpiredPeriodPrefix('google_search_console')],
    ['dealFollowupPeriod', (t) => N.dealFollowupPeriod('d-1', t), N.dealFollowupPeriodPrefix('d-1')],
  ]) {
    ok(`B1 ${name}: stable across its whole 7-day slot`, fn(start) === fn(start + WEEK - 1));
    ok(`B1 ${name}: changes the instant the slot rolls`, fn(start + WEEK - 1) !== fn(start + WEEK));
    ok(`B1 ${name}: every bucket shares the prefix the teardown clears`, [t0, t0 + WEEK, t0 + 9 * WEEK].every((t) => fn(t).startsWith(prefix)));
    ok(`B1 ${name}: a non-finite clock degrades cleanly (never NaN in a dedupe key)`, !/NaN|undefined/.test(fn(NaN)));
  }
  // sales item 443: a message has two reminders, each once, keyed by its own day and not by the calendar's week
  {
    const came = '2026-12-21T20:21:00.000Z', one = N.leadFollowupPeriod('l-1', came, 1), two = N.leadFollowupPeriod('l-1', came, 2);
    ok('B1 leadFollowupPeriod: the day after the message, and the fourth, whenever the sweep runs', one === 'lead:l-1:2026-12-22' && two === 'lead:l-1:2026-12-25');
    ok('B1 leadFollowupPeriod: both share the prefix the teardown clears', [one, two].every((k) => k.startsWith(N.leadFollowupPeriodPrefix('l-1'))));
    ok('B1 leadFollowupPeriod: a message with no readable date degrades cleanly', !/NaN|undefined|Invalid/.test(N.leadFollowupPeriod('l-1', '', 1)));
  }
  // the legacy keys are EXCLUDED by the prefix's trailing colon (load-bearing:
  // LIKE 'deal:<id>:%' must not reach 'deal:<id>' — the legacy clear handles it)
  ok('B1: legacy keys do not match the bucket prefix (trailing colon is load-bearing)',
    !N.dealFollowupLegacyPeriod('d-1').startsWith(N.dealFollowupPeriodPrefix('d-1')) &&
    !N.connExpiredLegacyPeriod('gsc').startsWith(N.connExpiredPeriodPrefix('gsc')) &&
    !N.siteDownLegacyPeriod('s-1').startsWith(N.siteDownPeriodPrefix('s-1')));
  // …and one deal's prefix can never reach another deal's rows
  ok('B1: prefixes are id-terminated (deal d-1 never clears deal d-12)',
    !N.dealFollowupPeriod('d-12', t0).startsWith(N.dealFollowupPeriodPrefix('d-1')));
}
{
  // site_down buckets by UTC DAY: a new outage the next day alerts again; a
  // flapping site pages at most once per day.
  ok('B2 siteDownPeriod: same day, same key', N.siteDownPeriod('s-1', t0) === N.siteDownPeriod('s-1', t0 + 3600_000));
  ok('B2 siteDownPeriod: next day, new key', N.siteDownPeriod('s-1', t0) !== N.siteDownPeriod('s-1', t0 + 86400_000));
  ok('B2 siteDownPeriod: carries the day, human-readable', N.siteDownPeriod('s-1', t0) === 'site:s-1:2026-07-20');
  ok('B2 siteDownPeriod: non-finite clock degrades cleanly', !/NaN|undefined|Invalid/.test(N.siteDownPeriod('s-1', NaN)));
}
{
  const R = await import('../../supabase/functions/presence/commerce/retainers.ts');
  const start = Math.floor(t0 / WEEK) * WEEK;
  ok('B3 retainerNoticePeriod: weekly bucket per transition',
    R.retainerNoticePeriod('d-1', 'past_due', start) === R.retainerNoticePeriod('d-1', 'past_due', start + WEEK - 1) &&
    R.retainerNoticePeriod('d-1', 'past_due', start) !== R.retainerNoticePeriod('d-1', 'past_due', start + WEEK));
  ok('B3 retainerNoticePeriod: shares the prefix recovery clears',
    R.retainerNoticePeriod('d-1', 'canceled', t0).startsWith(R.retainerNoticePeriodPrefix('d-1')));
}

// ═══════════════════════════════════════════════════════════════════════════
// PART C — behavioral: the second event NOTIFIES (fetch fake)
// ═══════════════════════════════════════════════════════════════════════════
const realFetch = globalThis.fetch;
const jr = (data, status = 200) => new Response(data === null ? '' : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const SITE = '99999999-9999-4999-8999-999999999999';
const CLIENT = '22222222-2222-4222-8222-222222222222';

/** A tiny PostgREST fake with a REAL unique-key memory for plan_notices, so the
 *  dedupe/clear dance is observed as it would actually behave: an insert
 *  returns a row only for an UNSEEN (kind, period); a PATCH …status=dismissed
 *  keeps the key held (exactly the trap under test — dismissal never frees it). */
function installFake() {
  const held = new Set();      // keys ever inserted (never freed — like the DB)
  const calls = [];
  const sent = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || 'GET').toUpperCase();
    let body = null; try { body = init.body ? JSON.parse(init.body) : null; } catch { /* */ }
    calls.push({ url, method, body });
    if (url.includes('api.resend.com/emails')) { sent.push(body); return jr({ id: 're_1' }, 200); }
    if (url.includes('suppressed_emails')) return jr([]);
    if (url.includes('presence_plan_notices') && method === 'POST') {
      const key = `${body?.kind}|${body?.period}`;
      if (held.has(key)) return jr([], 201);          // conflict → ignore-duplicates → empty
      held.add(key);
      return jr([{ id: `n_${held.size}` }], 201);
    }
    if (url.includes('presence_plan_notices') && method === 'PATCH') return jr(null, 204);
    if (url.includes('presence_sites')) return jr([{ id: SITE, client_id: CLIENT }]);
    if (url.includes('clients?id=eq.')) return jr([{ email: 'owner@biz.test', name: 'Biz' }]);
    if (url.includes('presence_identity')) return jr([{ business_name: 'Biz', email: 'owner@biz.test' }]);
    if (url.includes('presence_brand_kits') || url.includes('brand_kit')) return jr([]);
    if (url.includes('presence_push_subscriptions')) return jr([]);
    if (url.includes('presence_settings')) return jr([]);
    return jr([]);
  };
  return { calls, sent, held };
}
const restore = () => { globalThis.fetch = realFetch; };

// C1 — SECOND OUTAGE NOTIFIES (monitor/heartbeat.ts)
{
  const { notifyConfirmedDown, notifySiteRecovered } = await import('../../supabase/functions/presence/monitor/heartbeat.ts');
  const { calls, sent } = installFake();
  const site = { id: SITE, client_id: CLIENT, custom_domain: 'biz.test' };
  const day1 = Date.parse('2026-07-20T09:00:00Z');
  const day2 = Date.parse('2026-07-21T09:00:00Z');

  await notifyConfirmedDown(site, 'https://biz.test', day1);
  // count only the DOWN alerts to the owner — recovery sends its own calm
  // "back online" note, which must not be mistaken for a page.
  const ownerMails = () => sent.filter((s) => s?.to === 'owner@biz.test' && /didn.t respond/i.test(String(s?.subject || '')));
  ok('C1: outage #1 raises site_down on the day-scoped key and emails the owner',
    calls.some((c) => c.method === 'POST' && c.url.includes('presence_plan_notices') && c.body?.kind === 'site_down' && c.body?.period === `site:${SITE}:2026-07-20`) &&
    ownerMails().length === 1);

  await notifySiteRecovered(site);
  const clears = calls.filter((c) => c.method === 'PATCH' && c.url.includes('presence_plan_notices') && c.url.includes('kind=eq.site_down'));
  ok('C1: recovery clears by prefix (LIKE site:<id>:*) AND the legacy exact key',
    clears.some((c) => c.url.includes(`period=like.${encodeURIComponent('site\\:' + SITE + '\\:').replace(/%5C/gi, '%5C')}`) || /period=like\./.test(c.url)) &&
    clears.some((c) => c.url.includes(`period=eq.${encodeURIComponent(`site:${SITE}`)}`)),
    clears.map((c) => c.url).join('\n'));

  await notifyConfirmedDown(site, 'https://biz.test', day2);
  ok('C1: OUTAGE #2 (next day) NOTIFIES — new key, new email (the fix)',
    calls.some((c) => c.method === 'POST' && c.body?.kind === 'site_down' && c.body?.period === `site:${SITE}:2026-07-21`) &&
    ownerMails().length === 2);

  await notifyConfirmedDown(site, 'https://biz.test', day2 + 3600_000);
  ok('C1: a same-day flap does NOT storm (dedupe holds inside the day)', ownerMails().length === 2);
  restore();
}

// C2 — SECOND TOKEN EXPIRY NOTIFIES (connected/store.ts markStatus)
{
  const { markStatus } = await import('../../supabase/functions/presence/connected/store.ts');
  const { calls } = installFake();
  const week1 = Date.parse('2026-07-02T09:00:00Z');
  const week2 = week1 + 8 * 86400_000;

  let unpin = pinClock(week1);
  await markStatus(SITE, 'google_search_console', 'expired', 'down', 'token revoked');
  const raisesOf = () => calls.filter((c) => c.method === 'POST' && c.url.includes('presence_plan_notices') && c.body?.kind === 'connection_expired');
  ok('C2: expiry #1 raises connection_expired on a week-bucketed per-provider key',
    raisesOf().length === 1 && raisesOf()[0].body.period.startsWith('conn:google_search_console:w'));

  unpin(); unpin = pinClock(week1 + 3600_000);
  await markStatus(SITE, 'google_search_console', 'expired', 'down', 'token revoked');
  ok('C2: a re-fire within the week re-raises NOTHING (send-once inside the bucket)',
    raisesOf().length === 2 && calls.filter((c) => c.method === 'POST' && c.body?.kind === 'connection_expired').length === 2,
    'markStatus fires per sync attempt; the second insert must hit the held key');
  // (two POST attempts, but the fake's unique memory returned a row only once)

  unpin(); unpin = pinClock(week1 + 2 * 3600_000);
  await markStatus(SITE, 'google_search_console', 'connected', 'ok');
  const clears = calls.filter((c) => c.method === 'PATCH' && c.url.includes('kind=eq.connection_expired'));
  ok('C2: reconnect clears by prefix AND the legacy exact key',
    clears.some((c) => /period=like\./.test(c.url)) && clears.some((c) => c.url.includes(`period=eq.${encodeURIComponent('conn:google_search_console')}`)),
    clears.map((c) => c.url).join('\n'));

  unpin(); unpin = pinClock(week2);
  await markStatus(SITE, 'google_search_console', 'expired', 'down', 'token revoked again');
  const periods = raisesOf().map((c) => c.body.period);
  ok('C2: EXPIRY #2 (a later week) NOTIFIES — new bucket, new row (the fix)',
    new Set(periods).size === 2, periods.join(', '));
  unpin();
  restore();
}

// C3 — RE-STALLED DEAL RE-NUDGES (commerce/lifecycle.runDealFollowups)
{
  const { runDealFollowups } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
  const DEAL = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const { calls, held } = installFake();
  // quiet since mid-June (dealNudgeDue reads updated_at); the site has the Oct 2026
  // "nudge me" switch ON (benchmark item 6 — default off, so the fixture opts in)
  const stale = { id: DEAL, site_id: SITE, title: 'Larkspur website', stage: 'proposal', updated_at: '2026-06-20T09:00:00Z', next_step_at: null };
  const orig = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('presence_settings?') && url.includes('deal_nudges')) return jr([{ site_id: SITE, deal_nudges: true, deal_nudge_days: 3 }]);   // sales item 351: the sweep reads the switched-on sites first
    if (url.includes('presence_deals?') && url.includes('stage=in.(qualified,proposal,contract)')) return jr([stale]);
    if (url.includes('presence_deal_tasks')) return jr([]);
    if (url.includes('presence_deals?') && url.includes('next_step_at')) return jr([]);
    return orig(input, init);
  };

  const week1 = Date.parse('2026-07-02T09:00:00Z');
  let unpin = pinClock(week1);
  await runDealFollowups(5);
  const nudges = () => calls.filter((c) => c.method === 'POST' && c.url.includes('presence_plan_notices') && c.body?.kind === 'deal_followup' && c.body?.period?.startsWith(`deal:${DEAL}:`));
  ok('C3: stall #1 nudges on the week-bucketed key', nudges().length === 1 && /w\d+$/.test(nudges()[0].body.period));

  await runDealFollowups(5);
  ok('C3: still-stalled within the week does not storm (key held)', nudges().length === 2 && held.size >= 1);

  // …the deal wakes (sales.ts clears by prefix — proven structurally in A4) and
  // stalls again a few weeks later:
  unpin(); unpin = pinClock(week1 + 3 * 7 * 86400_000);
  await runDealFollowups(5);
  const uniquePeriods = new Set(nudges().map((c) => c.body.period));
  ok('C3: STALL #2 (a later week) RE-NUDGES — a new bucket, a new row (the fix)', uniquePeriods.size === 2, [...uniquePeriods].join(', '));
  unpin();
  restore();
}

const passed = results.filter(Boolean).length;
console.log(`\n════ NOTICE RECURRENCE (invariant + buckets + behaviour): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
