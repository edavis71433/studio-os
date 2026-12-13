// ── Round eight: the free tools and the old lead form count the address the host saw ──
//   deno run --allow-read --allow-env --allow-net tests/presence/caller_address_dec13_test.mjs
// The sixth full review (Dec 13 2026), report 22 finding 9: item 639 moved the main server off the
// first entry of x-forwarded-for, a line the caller's own software can write; the free tools
// (_shared/tools/guard.ts) and the old server's lead form (clever-api) still took it, so their
// limits (3 scans an hour, 15 a day, 12 unlocks a day, 12 lead forms a minute) could be dodged by
// sending a new address each time. Drives the real clientIp of both.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const req = (h) => new Request('https://fn.test/x', { headers: h });

// the old server starts listening when it loads: hand std's serve() a listener that never answers
Deno.listen = () => ({ addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => new Promise(() => {}), close() {}, [Symbol.asyncIterator]() { return { next: () => new Promise(() => {}) }; } });
Deno.serveHttp = () => ({ nextRequest: () => new Promise(() => {}), close() {} });
Deno.env.set('SUPABASE_URL', 'https://db.test'); Deno.env.set('SERVICE_ROLE_KEY', 'k'); Deno.env.set('SUPABASE_ANON_KEY', 'a');
const tools = await import('../../supabase/functions/_shared/tools/guard.ts');
const lead = await import('../../supabase/functions/clever-api/index.ts');

for (const [name, clientIp] of [['the free tools', tools.clientIp], ['the old lead form', lead.clientIp]]) {
  ok(`${name}: a caller's own x-forwarded-for is never their address`, clientIp(req({ 'x-forwarded-for': '1.2.3.4' })) === 'unknown');
  ok(`${name}: the address Cloudflare saw decides, whatever x-forwarded-for says`, clientIp(req({ 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '1.2.3.4, 198.51.100.7' })) === '198.51.100.7');
  const spoofs = ['10.0.0.1', '10.0.0.2', '10.0.0.3'].map((x) => clientIp(req({ 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': x })));
  ok(`${name}: three sends with three made-up addresses count as one caller`, new Set(spoofs).size === 1 && spoofs[0] === '198.51.100.7', JSON.stringify(spoofs));
  ok(`${name}: the platform's x-real-ip when Cloudflare's is missing; never a list`, clientIp(req({ 'x-real-ip': '203.0.113.9' })) === '203.0.113.9' && clientIp(req({ 'cf-connecting-ip': '1.1.1.1, 2.2.2.2' })) === 'unknown');
}

const passed = results.filter(Boolean).length;
console.log(`\n════ CALLER ADDRESS (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
