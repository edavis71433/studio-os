// ── Builder item 564: which version of the server this is ───────────────────────
// The release (.github/workflows/deploy.yml, "Stamp the server with this commit") writes this
// file again with the first eight characters of the commit it deploys, just before it deploys
// the presence function, so each crash the server records says which version had it, and the
// health check counts repeated crashes only for the version running now. Here, in tests and in a
// deploy that didn't stamp it, it says 'dev', and every crash counts as before.
export const BUILD = 'dev';
