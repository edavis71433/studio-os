// ── Round eight: the other safety findings in this session's files ─────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/safety_sweep_dec13_test.mjs
// From the sixth full review (Dec 13 2026), beyond the ten named in the brief:
//   06 #10   attaching a domain didn't check the site remembered it: the host served the domain and
//            every clean-up believed nothing pointed here (the gap builder item 534 closed)
//   L09 #15  words in an attribute (alt="Buy one = get one") read as an inline handler and turned the
//            whole site's script rule loose, with no word
//   L04 #10  an organisation roll-out merged its patch into a config read that failed, and saved it
//            over the real one, answering "done" whatever happened
//   L08 #14  a domain owner's country typed as a word was cut to two letters: "United States" → "UN"
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.delete('RESEND_API_KEY'); Deno.env.delete('HOSTING_DOMAIN');
const db = installFakePostgrest();
const NF = { custom: null, patches: [] };
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  const reply = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.netlify.com') {
    let body = null; try { body = init.body ? JSON.parse(String(init.body)) : null; } catch { /* */ }
    if (method === 'PATCH' && body && 'custom_domain' in body) { NF.custom = body.custom_domain; NF.patches.push(body.custom_domain); }
    if (u.pathname.endsWith('/ssl')) return reply({});
    return reply({ id: 'nf1', name: 'presence-site', default_domain: 'presence-site.netlify.app', custom_domain: NF.custom, domain_aliases: [], state: 'current' });
  }
  if (u.hostname === 'dns.google' || u.hostname === 'cloudflare-dns.com') return reply({ Status: 0, Answer: [] });
  if (u.hostname === 'rdap.org' || u.hostname.endsWith('rdap.verisign.com')) return reply({}, 404);
  if (u.hostname !== 'db.test') return reply({});
  return inner(url, init);
};
const SITE = '5e000000-0000-4000-8000-000000000001';

// ═══ 1. 06 #10: a domain the site didn't remember isn't left on the host ═══
{
  const { handleDomain } = await import('../../supabase/functions/presence/routes/admin.ts');
  db.reset({ presence_sites: [{ id: SITE, client_id: 'c1', status: 'live', custom_domain: null, netlify_site_id: 'nf1' }], presence_change_events: [], presence_sales_templates: [] });
  db.failMethod.set('presence_sites', 'PATCH');
  const r = await handleDomain(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ domain: 'www.bakery.example' }) }), 'POST', { id: SITE, client_id: 'c1', status: 'live', custom_domain: null, netlify_site_id: 'nf1' }, { kind: 'client', userId: 'u', email: 'owner@bakery.example', requestId: 't' }, {});
  db.failMethod.delete('presence_sites');
  const j = await r.json();
  ok('the site couldn\'t save its domain: refused, said so', r.status === 502 && j.error === 'not_saved', JSON.stringify(j));
  ok('…and the host lets the domain go again, so no clean-up deletes the hosting under it', JSON.stringify(NF.patches) === JSON.stringify(['www.bakery.example', null]) && NF.custom === null, JSON.stringify(NF.patches));
}

// ═══ 2. L09 #15: an attribute's words never loosen the site's script rule ═══
{
  const { publishedCspFor, cspIsLoose, hasInlineHandler } = await import('../../supabase/functions/presence/lib/site_csp.ts');
  const page = (body) => ({ 'index.html': `<!doctype html><html><head></head><body>${body}<script>console.log("ours")</script></body></html>` });
  const words = await publishedCspFor([page('<img src="/a.jpg" alt="Buy one = get one free"><p title=\'Try one =\'>Hi</p>')], 'https://fn.test');
  ok('alt="Buy one = get one free" keeps the tight rule', !cspIsLoose(words) && /script-src 'self' 'sha256-/.test(words), words.slice(0, 80));
  const handler = await publishedCspFor([page('<button onclick="go()">Go</button>')], 'https://fn.test');
  ok('…a real onclick still needs the loose rule, and it can be told', cspIsLoose(handler) && hasInlineHandler('<a href="#" onmouseover=\'x()\'>x</a>') && !hasInlineHandler('<a href="#" data-on="1">x</a>'));
}

// ═══ 3. L04 #10: a roll-out never saves over a config it couldn't read ═══
{
  const E = await import('../../supabase/functions/presence/enterprise/store.ts');
  const ORG = '0a000000-0000-4000-8000-000000000001';
  db.reset({ presence_org_config: [{ org_id: ORG, level: 'org', ref_id: ORG, config: { hours: '9-5', brand: 'blue' } }] });
  db.failMethod.set('presence_org_config', 'GET');
  const r = await E.applyOrgOperation(ORG, { brand: 'red' });
  db.failMethod.delete('presence_org_config');
  ok('the config can\'t be read: not done, and the saved config is untouched', r.ok === false && JSON.stringify(db.tables.presence_org_config[0].config) === JSON.stringify({ hours: '9-5', brand: 'blue' }), JSON.stringify({ r, c: db.tables.presence_org_config[0].config }));
  db.failMethod.set('presence_org_config', 'POST');
  const s = await E.applyOrgOperation(ORG, { brand: 'red' });
  db.failMethod.delete('presence_org_config');
  ok('the save doesn\'t go: not done', s.ok === false);
  const t = await E.applyOrgOperation(ORG, { brand: 'red' });
  ok('both go: done, and only the patch changed', t.ok === true && db.tables.presence_org_config[0].config.hours === '9-5' && db.tables.presence_org_config[0].config.brand === 'red', JSON.stringify(db.tables.presence_org_config[0]?.config));
}

// ═══ 4. L08 #14: a country typed as a word is asked for, not cut short ═══
{
  const { ownerContact } = await import('../../supabase/functions/presence/lib/registrar_namecom.ts');
  const base = { firstName: 'Pat', lastName: 'Lee', address1: '1 Main St', city: 'Town', state: 'CA', zip: '90001', email: 'pat@example.com', phone: '5551234567' };
  const word = ownerContact({ ...base, country: 'United States' });
  ok('"United States" is not "UN": the country is asked for', word.missing.includes('country') && word.contact.country === '', JSON.stringify(word));
  ok('"us" and an empty box are still the United States', ownerContact({ ...base, country: 'us' }).contact.country === 'US' && ownerContact(base).contact.country === 'US');
}

const passed = results.filter(Boolean).length;
console.log(`\n════ SAFETY SWEEP (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
