// ── A site's own built-in page addresses: the one list (builder item 680, review L15 19j) ─────
// Every site here has these pages, whatever its owner adds. A forward from one of these addresses
// would hide the page, so the forwards' rules (routes/search.ts) and the old-site import's forwards
// (routes/site_import.ts) both refuse one. Until Dec 13 the import kept its own copy with six of
// the thirteen, so an imported page whose old address was /faq could get a forward from a built-in
// page's address. tests/presence/one_live_rule_680_test.mjs holds both to this list.
export const SITE_OWN_PAGES: readonly string[] = ['/', '/about/', '/faq/', '/contact/', '/updates/', '/privacy/', '/accessibility/', '/thanks/', '/menu/', '/services/', '/products/', '/classes/', '/programs/'];
