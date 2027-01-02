// Sales item 631: what a kept email's row (email_outbox, lib/email_outbox.ts) says about whether the client has it. Two words
// for whoever asks, apart from the sending itself, so asking loads nothing else.
/** Why a waiting email was dropped when another about the same invoice went. */
export const WENT_INSTEAD = 'Not sent: another email about the same invoice went first.';
/** Did this row's email go, is it about to, or did another about the same invoice go in its place? Pure. */
export const wentOut = (row: { status?: unknown; last_error?: unknown } | null | undefined): boolean => row?.status === 'sent' || row?.status === 'queued' || (row?.status === 'dropped' && row.last_error === WENT_INSTEAD);
