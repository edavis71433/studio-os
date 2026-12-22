// ── The routes a visitor's browser calls from a published site (item 131) ───────────
// A file of its own (builder item 761): presence/index.ts asks this of every call, and lib/site_send.ts, which writes
// the page's sender, brings the form's styles and the phone bar with it.

/** The routes a client's site calls from its visitors' browsers: the form send,
 *  booking, and (item 140) the time ticket for either. index.ts answers them with
 *  visitorCors (the site has its own address). */
export const VISITOR_ROUTE = /^\/(?:forms\/[0-9a-f-]{36}\/(?:submit|ticket)|book\/[0-9a-f-]{36}(?:\/types|\/slots|\/days|\/ticket)?)$/;
