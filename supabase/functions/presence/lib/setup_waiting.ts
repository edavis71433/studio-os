// ── What a template's set-up leaves waiting, in words (builder items 512 and 761) ──────
// In a file of its own because a client's Do next list (lib/do_next.ts) asks only this, and lib/kit_setup.ts, which still
// hands it out, brings 150 kB with it: the 15-minute job loaded that for the monthly report's list.

// ── the switches and the words around them (presence_settings, migrations 0134, 0137, 0175) ──
export const SETUP_SWITCHES = ['auto_ack_enquiries', 'enquiry_followups', 'invoice_reminders', 'invoice_overdue_repeat', 'quote_expiry_reminders', 'review_requests', 'deal_nudges'] as const;
export type SetupSwitch = typeof SETUP_SWITCHES[number];
/** What waits to be turned on: a switch, or online booking. */
export type Waiting = SetupSwitch | 'booking';
/** The two a studio turns on inside a client (their website's replies; the rest are the office's). */
export const WEBSITE_SWITCHES: readonly SetupSwitch[] = ['auto_ack_enquiries', 'enquiry_followups'];
/** Each one in the words the New site sheet and the client's Do next list use. */
export const WAITING_WORDS: Record<Waiting, string> = {
  auto_ack_enquiries: 'the reply to each new enquiry',
  enquiry_followups: 'follow-ups to quiet enquiries',
  invoice_reminders: 'reminders for unpaid invoices',
  invoice_overdue_repeat: 'one more invoice reminder a week later',
  quote_expiry_reminders: 'the note a week before a quote runs out',
  review_requests: 'the review ask when a project is done',
  deal_nudges: 'the nudge when a deal goes quiet',
  booking: 'online booking',
};

/** "a, b and c". Pure. */
export function listWords(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}
