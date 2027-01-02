// ── A client's list of changes and a questionnaire's answer are kept whole, or refused in a sentence (builder item 1323) ──
// The boxes take any length. The server kept the first 1,000 letters of a list of changes and the first 2,000 of an answer
// and said it went through, so the studio read a list that stopped mid-sentence, and priced the extra work on part of it.
// Now there is room for more, and one that is longer still is refused with how much is over; the page keeps what was typed.
// The portal shows no sentence of 160 letters or more, so these stay short.
import { json } from '../../_shared/http.ts';
import { CHANGES_MAX, count, lengthOf, over } from './intake.ts';   // the lengths, and an answer's own rule, are with the survey's

/** What to say about a list of changes that is too long, or '' when it fits. Pure. */
export function changesTooLong(note: unknown): string {
  const long = lengthOf(note) - CHANGES_MAX;
  return long > 0 ? `This list is ${over(long)}. One can hold ${count(CHANGES_MAX)}, about 800 words. It’s still here. Send the rest as a message.` : '';
}
/** The answer that refuses it, or null when it fits. */
export function refuseLongChanges(note: unknown, cors: Record<string, string>): Response | null {
  const message = changesTooLong(note);
  return message ? json({ error: 'too_long', message }, 422, cors) : null;
}
