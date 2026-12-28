// ── Builder item 1277: every answer a form got, in the message it leaves ──
// A form with a box for a longer text left that text alone as its message, so Messages, the alert
// email, a deal's notes and every list of enquiries said nothing of the service, the budget, the date
// or a tick; only the form's own table of answers had them. The message is now the visitor's own
// words and, under them, every other question they answered, each with its label (lib/forms.ts
// validateFormValues). What goes back to a visitor quotes their own words alone (ownWords), as before,
// and a message kept before this is completed where it is listed (lib/whole_messages.ts); nothing stored changes.
// Pure, and imports nothing: a form's drawing uses it, and so do the browser tests.

type Bag = Record<string, unknown>;
export const bagOf = (x: unknown): Bag => (x && typeof x === 'object' && !Array.isArray(x) ? x as Bag : {});

/** One answered question, as a line: "Rough budget: $1,000–$5,000", "How many lamps? 7". Pure. */
export function answerLine(label: string, value: string): string {
  const l = label.trim(), v = value.trim();
  return `${l}${/[?!.:…]$/.test(l) ? '' : ':'}${v.includes('\n') ? '\n' : ' '}${v}`;
}
/** The visitor's own words, and under them the other answers, a line each. Pure. */
export const withAnswers = (words: string, lines: string[]): string => [words, lines.join('\n')].filter(Boolean).join('\n\n');

/** What a form kept as answers: its own bag, without the business's own keys ("__…"). */
export const answersIn = (fields: unknown): Array<[string, string]> => Object.entries(bagOf(fields)).filter((e): e is [string, string] => !e[0].startsWith('__') && typeof e[1] === 'string' && e[1].trim() !== '');

/** The visitor's own words in a stored message, without the answers under them: what an automatic reply, a follow-up and
 *  the quote under a reply send back. A message that is only a list of answers comes back whole, as it always did. Pure. */
export function ownWords(message: unknown, fields: unknown): string {
  const m = String(message ?? '');
  return answersIn(fields).map(([, v]) => v).filter((v) => v === m || m.startsWith(`${v}\n\n`)).sort((a, b) => b.length - a.length)[0] ?? m;
}
