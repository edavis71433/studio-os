// ── Builder item 550: the hosting name is held before it answers, and answers only while held ──
//   deno run --allow-read --allow-env --allow-net tests/presence/hosting_name_550_test.mjs
// The coordinator's check, Dec 6: a host such as Netlify gives a name nobody holds to whichever
// account attaches it first, so a wildcard pointing at the host would let a stranger serve a page
// under the studio's name. lib/hosting_name.ts writes one record per site instead, in the studio's
// own zone (Route 53), and only after the site's own Netlify site holds the name; it lets go in the
// opposite order. Drives the real functions against stand-ins for Netlify, Route 53 and the
// database, recording the order of every outside call.
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.delete('HOSTING_DOMAIN'); Deno.env.delete('AWS_ACCESS_KEY_ID'); Deno.env.delete('AWS_SECRET_ACCESS_KEY');
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({});
const r53x = await import('../../supabase/functions/presence/lib/route53.ts');

const ZONE = 'sites.studio.example', ZID = 'ZHOST1';
const SITE = { id: '55000000-0000-4000-8000-000000000001', netlify_site_id: 'nf1' };
const NAME = 'presence-550000000000.sites.studio.example', HOST = 'presence-site.netlify.app';
const W = { calls: [], aliases: [], zoneThere: true, rrsets: [], failRecord: false, failRemove: false, failAlias: false };
const xml = (s, b) => new Response(b, { status: s, headers: { 'Content-Type': 'text/xml' } });
const ok = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase(), body = typeof init.body === 'string' ? init.body : '';
  if (u.hostname === 'api.netlify.com') {
    if (method === 'DELETE') { W.calls.push('netlify:delete'); return new Response(null, { status: 204 }); }
    if (method === 'PATCH') {
      const b = JSON.parse(body);
      if (W.failAlias) return ok({ message: 'no' }, 422);
      W.calls.push(`netlify:aliases=${(b.domain_aliases || []).join(',')}`); W.aliases = b.domain_aliases || [];
    } else W.calls.push('netlify:get');
    return ok({ id: 'nf1', name: 'presence-site', default_domain: HOST, domain_aliases: W.aliases });
  }
  if (u.hostname === 'route53.amazonaws.com') {
    if (u.pathname === '/2013-04-01/hostedzonesbyname') { W.calls.push('r53:findzone'); return xml(200, `<ListHostedZonesByNameResponse><HostedZones>${W.zoneThere && u.searchParams.get('dnsname') === ZONE ? `<HostedZone><Id>/hostedzone/${ZID}</Id><Name>${ZONE}.</Name><ResourceRecordSetCount>2</ResourceRecordSetCount></HostedZone>` : ''}</HostedZones><IsTruncated>false</IsTruncated></ListHostedZonesByNameResponse>`); }
    if (u.pathname === `/2013-04-01/hostedzone/${ZID}/rrset` && method === 'GET') return xml(200, `<ListResourceRecordSetsResponse><ResourceRecordSets>${W.rrsets.map((s) => `<ResourceRecordSet><Name>${s.name}</Name><Type>${s.type}</Type><TTL>${s.ttl}</TTL><ResourceRecords>${s.values.map((v) => `<ResourceRecord><Value>${r53x.xmlEscape(v)}</Value></ResourceRecord>`).join('')}</ResourceRecords></ResourceRecordSet>`).join('')}</ResourceRecordSets><IsTruncated>false</IsTruncated></ListResourceRecordSetsResponse>`);
    if (u.pathname === `/2013-04-01/hostedzone/${ZID}/rrset` && method === 'POST') {
      const action = /<Action>([^<]+)</.exec(body)?.[1], name = /<Name>([^<]+)</.exec(body)?.[1], type = /<Type>([^<]+)</.exec(body)?.[1];
      if ((action === 'UPSERT' && W.failRecord) || (action === 'DELETE' && W.failRemove)) return xml(400, '<ErrorResponse><Error><Code>InvalidChangeBatch</Code><Message>no</Message></Error></ErrorResponse>');
      W.calls.push(`r53:${action}:${type}:${name}`);
      const values = (body.match(/<Value>[\s\S]*?<\/Value>/g) || []).map((v) => r53x.xmlUnescape(v.slice(7, -8)));
      W.rrsets = W.rrsets.filter((s) => !(s.name === name && s.type === type));
      if (action === 'UPSERT') W.rrsets.push({ name, type, ttl: 300, values });
      return xml(200, '<ChangeResourceRecordSetsResponse><ChangeInfo><Id>/change/C1</Id><Status>PENDING</Status></ChangeInfo></ChangeResourceRecordSetsResponse>');
    }
    return xml(400, '<ErrorResponse><Error><Code>Unhandled</Code></Error></ErrorResponse>');
  }
  return inner(url, init);
};
const HN = await import('../../supabase/functions/presence/lib/hosting_name.ts');
let pass = 0, fail = 0;
const check = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const fresh = () => { db.reset({ presence_sales_templates: [] }); W.calls = []; W.aliases = []; W.rrsets = []; W.zoneThere = true; W.failRecord = W.failRemove = W.failAlias = false; };
const stateRow = () => (db.tables.presence_sales_templates || []).find((r) => r.name === '__hosting_name__');
const state = () => { const r = stateRow(); return r ? JSON.parse(r.body) : null; };

// ═══ off ═══
fresh();
{
  check('off without HOSTING_DOMAIN: nothing is claimed and nothing is asked', await HN.claimHostingName(SITE, HOST) === '' && !W.calls.length && await HN.hostingNameReady(SITE.id) === '');
  Deno.env.set('HOSTING_DOMAIN', ZONE);
  check('off without the studio’s records service: nothing is claimed and nothing is asked', await HN.claimHostingName(SITE, HOST) === '' && !W.calls.length);
  Deno.env.set('AWS_ACCESS_KEY_ID', 'AKIDTEST'); Deno.env.set('AWS_SECRET_ACCESS_KEY', 'secret'); Deno.env.set('AWS_REGION', 'us-east-1');
  W.zoneThere = false;
  check('the zone not handed to the records service yet: nothing is held, nothing written', await HN.claimHostingName(SITE, HOST) === '' && !W.calls.some((c) => c.startsWith('netlify:aliases') || c.startsWith('r53:UPSERT')));
}

// ═══ claim: held first, then its one record ═══
fresh();
{
  const got = await HN.claimHostingName(SITE, HOST);
  const held = W.calls.findIndex((c) => c === `netlify:aliases=${NAME}`), rec = W.calls.findIndex((c) => c === `r53:UPSERT:CNAME:${NAME}.`);
  check('claim: the site’s own Netlify site holds the name BEFORE its record is written', got === NAME && held >= 0 && rec > held, W.calls.join(' > '));
  check('claim: one record, for this name, pointing at the site’s own host name', W.rrsets.length === 1 && W.rrsets[0].name === NAME + '.' && W.rrsets[0].type === 'CNAME' && W.rrsets[0].values[0] === HOST + '.');
  check('claim: no wildcard is ever written', !W.rrsets.some((s) => s.name.includes('*') || s.name.includes('\\052')) && !W.calls.some((c) => c.includes('*')));
  check('claim: the site remembers it, and the name reads as ready', state()?.name === NAME && state()?.target === HOST && await HN.hostingNameReady(SITE.id) === NAME);
  const before = W.calls.length;
  check('claim again: already held and written, so nothing is written again', await HN.claimHostingName(SITE, HOST) === NAME && !W.calls.slice(before).some((c) => c.startsWith('netlify:aliases') || c.startsWith('r53:UPSERT')), W.calls.slice(before).join(' > '));
}
fresh();
{
  // a site's rows brought back from a daily copy (item 614) can bring back a name it let go since
  const RS = await import('../../supabase/functions/presence/lib/reserved_store.ts');
  await RS.writeReservedJson(SITE.id, RS.RESERVED_NAMES.hostingName, { name: NAME, target: HOST, at: '2026-12-01T00:00:00Z' }, 'restore');
  const stale = await HN.hostingNameReady(SITE.id) === NAME && !W.aliases.length && !W.rrsets.length;
  const got = await HN.claimHostingName(SITE, HOST);
  const held = W.calls.findIndex((c) => c === `netlify:aliases=${NAME}`), rec = W.calls.findIndex((c) => c === `r53:UPSERT:CNAME:${NAME}.`);
  check('a remembered name whose hold and record are gone is held and written again on the next connect, hold first', stale && got === NAME && held >= 0 && rec > held && W.rrsets.length === 1 && W.aliases.includes(NAME), W.calls.join(' > '));
}
fresh();
{
  W.failRecord = true;
  const got = await HN.claimHostingName(SITE, HOST);
  check('claim: when the record can’t be written, the hold is taken back and the site keeps today’s records', got === '' && W.aliases.length === 0 && !state() && await HN.hostingNameReady(SITE.id) === '', W.calls.join(' > '));
  W.failRecord = false; W.failAlias = true; W.calls = [];
  check('claim: when the host won’t hold the name, no record is written at all', await HN.claimHostingName(SITE, HOST) === '' && !W.calls.some((c) => c.startsWith('r53:UPSERT')));
}

// ═══ release: its record first, then the hold ═══
fresh();
{
  await HN.claimHostingName(SITE, HOST); W.calls = [];
  W.failRemove = true;
  const stuck = await HN.releaseHostingName(SITE);
  check('release: when its record can’t go, the hold stays too, and the answer says not yet', stuck === false && W.aliases.includes(NAME) && W.rrsets.length === 1 && state()?.name === NAME);
  W.failRemove = false; W.calls = [];
  const gone = await HN.releaseHostingName(SITE);
  const rec = W.calls.findIndex((c) => c === `r53:DELETE:CNAME:${NAME}.`), held = W.calls.findIndex((c) => c === 'netlify:aliases=');
  check('release: the record goes BEFORE the hold, so the name never answers with nobody holding it', gone === true && rec >= 0 && held > rec && W.rrsets.length === 0 && !W.aliases.includes(NAME), W.calls.join(' > '));
  check('release: the site forgets it, and a second release has nothing to do', !state() && await HN.releaseHostingName(SITE) === true);
  // the record gone but the hold can't be lifted: nothing points at the name, and it stays ours
  await HN.claimHostingName(SITE, HOST); W.failAlias = true; W.calls = [];
  const half = await HN.releaseHostingName(SITE);
  check('release: when the hold can’t be lifted after the record went, no record points at the name and it stays held by the site', half === true && W.rrsets.length === 0 && W.aliases.includes(NAME), W.calls.join(' > '));
  W.failAlias = false;
}

// ═══ a hosting takedown waits for its name to go ═══
fresh();
{
  await HN.claimHostingName(SITE, HOST);
  W.failRemove = true;
  const { windDownHosting } = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
  const r = await windDownHosting({ id: SITE.id, netlify_site_id: 'nf1', custom_domain: null });
  check('a lapsed site’s hosting isn’t deleted while its name can’t be let go; the next sweep tries again', r === 'failed' && !W.calls.some((c) => c === 'netlify:delete') && W.aliases.includes(NAME));
  W.failRemove = false; W.calls = [];
  const r2 = await windDownHosting({ id: SITE.id, netlify_site_id: 'nf1', custom_domain: null });
  const rec = W.calls.findIndex((c) => c === `r53:DELETE:CNAME:${NAME}.`), del = W.calls.indexOf('netlify:delete');
  check('…and once it can, the name goes first and the hosting after', r2 === 'gone' && rec >= 0 && del > rec, W.calls.join(' > '));
}

Deno.env.delete('HOSTING_DOMAIN'); Deno.env.delete('AWS_ACCESS_KEY_ID'); Deno.env.delete('AWS_SECRET_ACCESS_KEY');
console.log(`\n════ HOSTING NAME (builder item 550): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
