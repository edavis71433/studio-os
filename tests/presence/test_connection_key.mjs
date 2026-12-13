// ── A throwaway connection key for the suites, set before the code under test loads ──────────
// Not a test itself (the sweep runs *_test.mjs only). connected/crypto.ts reads CONNECTION_ENC_KEY
// once, when it loads, and without one the code takes its dev path: OAuth state unsigned, tokens
// unsealed. So the strict checks in connected_validation_test.mjs never ran on a pull request; the
// suite counted them as passed with a placeholder (builder item 753, Dec 13). A suite imports this
// FIRST, so the key is in place before crypto.ts reads it. It is made up here and opens nothing.
if (!Deno.env.get('CONNECTION_ENC_KEY')) Deno.env.set('CONNECTION_ENC_KEY', 'suite-only-key-opens-nothing-0123456789');
