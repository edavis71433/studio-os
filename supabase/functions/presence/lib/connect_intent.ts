// ── The connect-on-signup marker (builder item 505) ─────────────────────────────
// Moved out of routes/sales.ts so the Customers record (routes/crm.ts), which loads at every
// wake, needn't load the whole sales code for one string. routes/sales.ts re-exports it.

/** Kept in a contact's notes while their studio waits to connect with them on signup. */
export const CONNECT_INTENT_TAG = '[[connect-on-signup]]';
