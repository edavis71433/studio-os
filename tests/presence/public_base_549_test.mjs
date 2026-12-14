// ── Builder item 549: one public address for the server ─────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/public_base_549_test.mjs
// Published sites and email links named the server by the database project's own address, so a lost
// project would have meant publishing every site again and broken links in emails already sent. They
// now take it from _shared/public_base.ts: PUBLIC_API_BASE when it is an https address the studio
// owns, else SUPABASE_URL as before. This drives the rule, and the builders that take it.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
Deno.env.set('SUPABASE_URL', 'https://projectref.supabase.co');
Deno.env.set('SERVICE_ROLE_KEY', 'SERVICE-KEY');
Deno.env.set('SUPABASE_ANON_KEY', 'ANON-KEY');
const { publicBase } = await import('../../supabase/functions/_shared/public_base.ts');
const set = (v) => { if (v === null) Deno.env.delete('PUBLIC_API_BASE'); else Deno.env.set('PUBLIC_API_BASE', v); };

// ═══ 1. the rule ═══
set(null);
ok('unset: the project\'s own address, as before', publicBase() === 'https://projectref.supabase.co');
set('https://api.davisdigitalstudio.com/');
ok('set to an address the studio owns: that, with no slash at the end', publicBase() === 'https://api.davisdigitalstudio.com');
for (const bad of ['http://api.davisdigitalstudio.com', 'https://api.davisdigitalstudio.com/functions/v1', 'api.davisdigitalstudio.com', 'https://', 'https://localhost', 'javascript:alert(1)', ' ']) {
  set(bad);
  ok(`anything else falls back to the project's own address: ${JSON.stringify(bad)}`, publicBase() === 'https://projectref.supabase.co');
}

// ═══ 2. the builders take it ═══
set('https://api.davisdigitalstudio.com');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
ok('a document\'s links (sales fnBase) take the public address', S.fnBase() === 'https://api.davisdigitalstudio.com');
const EI = await import('../../supabase/functions/_shared/email_infra.ts');
// Builder item 753: this ran only if a function of that name happened to be exported. It is the
// email helper's own, so a rename fails here instead of quietly skipping the check.
ok('the email helper exports unsubscribeUrl', typeof EI.unsubscribeUrl === 'function');
{
  const url = typeof EI.unsubscribeUrl === 'function' ? String(await EI.unsubscribeUrl('person@example.com', '11111111-1111-4111-8111-111111111111')) : '';
  ok('an email\'s unsubscribe link starts with the public address', url.startsWith('https://api.davisdigitalstudio.com/functions/v1/presence/unsubscribe?'), url.slice(0, 120));
}
set(null);
ok('…and with it unset, the project\'s own, as before', S.fnBase() === 'https://projectref.supabase.co');

const passed = results.filter(Boolean).length;
console.log(`\n════ ONE PUBLIC ADDRESS, ITEM 549: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
