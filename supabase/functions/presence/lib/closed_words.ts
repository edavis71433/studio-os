// ── "Temporarily closed right now", in the business's words (builder item 1092) ──
// Every page of the site carries the notice, and the booking form says the same words in place of times, so they are made
// here once: for lib/template_kit.ts, which draws the notice, and for routes/booking.ts. Pure.
/** What a business that is closed for now says: its own note, or these words without one. '' when it isn't closed. */
export const closedWords = (place: { temporarily_closed?: unknown; temporarily_closed_note?: unknown } | null | undefined): string =>
  place?.temporarily_closed ? String(place.temporarily_closed_note || 'We are temporarily closed. See you soon.') : '';
