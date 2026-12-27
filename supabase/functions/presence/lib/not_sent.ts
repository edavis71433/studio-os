// Why a message didn't send, as the "didn't send" page names it (item 62). Apart from lib/legal_pages.ts (which passes them
// on), so a message sent from a site doesn't load the writing of every legal page to pick one word. Pure; imports nothing.
export const NOT_SENT_REASONS = ['need_contact', 'empty', 'bad_email', 'try_again'] as const;
/** The page's line for a failed submission's error code; anything else gets the general line. */
export function notSentReason(error: string): string {
  return (NOT_SENT_REASONS as readonly string[]).includes(error) ? error : 'check';
}
