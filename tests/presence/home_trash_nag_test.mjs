// ── Home stops nagging about a website in the Trash (Dec 21 live check) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/home_trash_nag_test.mjs
// Home's list and the bell's count are kept for speed (agency/routes.ts); a write this worker answers forgot the
// kept list but not the kept count, which the bell showed for up to 30 minutes, so a website moved to the Trash
// still had "changes are sitting unpublished" counted. Now a write forgets the kept count too.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY' })) Deno.env.set(k, v);
const R = await import('../../supabase/functions/presence/agency/routes.ts');
const results = [];
const ok = (n, p) => { results.push(p); if (!p) console.log(`FAIL  ${n}`); };
R.keepNeedsTotal('agency-1', 'owner', 'u1', 3);
ok('a kept count is there for the next page', R.keptStudioNeedsTotal('agency-1', 'owner', 'u1')?.total === 3);
R.forgetKeptNeeds();
ok('a write (trashing a site among them) forgets the kept count with the kept list', R.keptStudioNeedsTotal('agency-1', 'owner', 'u1') === null);
const n = results.filter(Boolean).length;
console.log(`\n════ HOME TRASH NAG: ${n}/${results.length} ${n === results.length ? 'PASSED' : 'FAILED'} ════`);
if (n !== results.length) Deno.exit(1);
