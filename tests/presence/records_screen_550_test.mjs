// ── Builder item 550: the records screen, for a domain whose records the studio runs ──
//   deno run --allow-read --allow-env --allow-net tests/presence/records_screen_550_test.mjs
// Drives routes/dns_records.ts against a stand-in for Route 53 and for the database. Off until the
// studio's records service is on; a domain kept at its own domain company keeps today's words; on a
// domain the studio runs every record is listed, added, changed and removed. Email records and the
// website's own ask first, the zone's own nameservers are never shown or touched, a change that
// can't finish puts the old record back, and each change is written down.
Deno.env.set('SUPABASE_URL', 'http://stub.local');
Deno.env.set('SERVICE_ROLE_KEY', 'service-key');
Deno.env.delete('AWS_ACCESS_KEY_ID');
Deno.env.delete('AWS_SECRET_ACCESS_KEY');
const R = await import('../../supabase/functions/presence/routes/dns_records.ts');
const r53 = await import('../../supabase/functions/presence/lib/route53.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const D = 'bistro.example', ZID = 'Z1ZONE';
const world = { zones: new Map(), writes: [], aws: 0, failWrite: 0, wanted: [], wantedRead: 'ok', wantedSave: 'ok' };
function reset() {
  world.zones = new Map([[ZID, { id: ZID, name: D, rrsets: [
    { name: D + '.', type: 'NS', ttl: 172800, values: ['ns-1.awsdns-01.com.', 'ns-2.awsdns-02.net.'] },
    { name: D + '.', type: 'SOA', ttl: 900, values: ['ns-1.awsdns-01.com. awsdns-hostmaster.amazon.com. 1 7200 900 1209600 86400'] },
    { name: D + '.', type: 'A', ttl: 3600, values: ['75.2.60.5'] },
    { name: `www.${D}.`, type: 'CNAME', ttl: 3600, values: ['presence-site1.sites.studio.example.'] },
    { name: D + '.', type: 'MX', ttl: 3600, values: ['10 mx1.mail.example.'] },
  ] }]]);
  world.writes = []; world.aws = 0; world.failWrite = 0;
  world.wanted = []; world.wantedRead = 'ok'; world.wantedSave = 'ok';
}
const xml = (status, body) => new Response(body, { status, headers: { 'Content-Type': 'text/xml' } });
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function aws(method, u, body) {
  world.aws++;
  if (u.pathname === '/2013-04-01/hostedzonesbyname') {
    const hits = [...world.zones.values()].filter((z) => z.name === u.searchParams.get('dnsname'));
    return xml(200, `<ListHostedZonesByNameResponse><HostedZones>${hits.map((z) => `<HostedZone><Id>/hostedzone/${z.id}</Id><Name>${z.name}.</Name><ResourceRecordSetCount>${z.rrsets.length}</ResourceRecordSetCount></HostedZone>`).join('')}</HostedZones><IsTruncated>false</IsTruncated></ListHostedZonesByNameResponse>`);
  }
  const m = u.pathname.match(/^\/2013-04-01\/hostedzone\/([^/]+)\/rrset$/);
  const z = m && world.zones.get(m[1]);
  if (m && !z) return xml(404, '<ErrorResponse><Error><Code>NoSuchHostedZone</Code></Error></ErrorResponse>');
  if (m && method === 'GET') {
    return xml(200, `<ListResourceRecordSetsResponse><ResourceRecordSets>${z.rrsets.map((s) => `<ResourceRecordSet><Name>${s.name}</Name><Type>${s.type}</Type><TTL>${s.ttl}</TTL><ResourceRecords>${s.values.map((v) => `<ResourceRecord><Value>${r53.xmlEscape(v)}</Value></ResourceRecord>`).join('')}</ResourceRecords></ResourceRecordSet>`).join('')}</ResourceRecordSets><IsTruncated>false</IsTruncated></ListResourceRecordSetsResponse>`);
  }
  if (m && method === 'POST') {
    if (world.failWrite > 0) { world.failWrite--; return xml(400, '<ErrorResponse><Error><Code>InvalidChangeBatch</Code><Message>no</Message></Error></ErrorResponse>'); }
    for (const chg of body.match(/<Change>[\s\S]*?<\/Change>/g) || []) {
      const action = /<Action>([^<]+)</.exec(chg)?.[1], name = /<Name>([^<]+)</.exec(chg)?.[1], type = /<Type>([^<]+)</.exec(chg)?.[1];
      const ttl = Number(/<TTL>(\d+)</.exec(chg)?.[1] || 300);
      const values = (chg.match(/<Value>[\s\S]*?<\/Value>/g) || []).map((v) => r53.xmlUnescape(v.slice(7, -8)));
      z.rrsets = z.rrsets.filter((s) => !(s.name === name && s.type === type));
      if (action === 'UPSERT') z.rrsets.push({ name, type, ttl, values });
    }
    return xml(200, '<ChangeResourceRecordSetsResponse><ChangeInfo><Id>/change/C1</Id><Status>PENDING</Status></ChangeInfo></ChangeResourceRecordSetsResponse>');
  }
  return xml(400, '<ErrorResponse><Error><Code>Unhandled</Code></Error></ErrorResponse>');
}
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  const body = typeof init.body === 'string' ? init.body : '';
  if (u.hostname === 'route53.amazonaws.com') return aws(method, u, body);
  if (u.hostname === 'stub.local') {
    const table = u.pathname.replace('/rest/v1/', '');
    if (method !== 'GET') world.writes.push({ table, method, body: body ? JSON.parse(body) : null });
    if (table === 'presence_dns_zones') {
      if (method === 'GET') {
        if (world.wantedRead === 'no answer') throw new DOMException('The operation timed out.', 'TimeoutError');
        if (world.wantedRead === 'refused') return jres(500, { message: 'the database is restarting' });
        if (world.wantedRead === 'not a list') return jres(200, { message: 'an answer that is no list' });
        return jres(200, world.wanted.length ? [{ records: world.wanted }] : []);
      }
      if (world.wantedSave === 'refused') return jres(500, { message: 'the database is restarting' });
      world.wanted = JSON.parse(body).records;
    }
    return jres(method === 'POST' ? 201 : 200, []);
  }
  return jres(500, { error: 'escaped the stand-in' });
};

const site = (custom_domain) => ({ id: '11111111-1111-4111-8111-111111111111', client_id: 'c1', status: 'live', edition: 'presence', custom_domain, netlify_site_id: 'nf1' });
const who = { kind: 'client', userId: 'u1', email: 'owner@bistro.example', requestId: 't' };
const get = async (s) => (await (await R.handleRecordsGet(s, {})).json()).data;
const post = async (s, b) => { const r = await R.handleRecordsWrite(new Request('https://x/foundations/records', { method: 'POST', body: JSON.stringify(b) }), s, who, {}); return { status: r.status, body: await r.json() }; };
const zone = () => world.zones.get(ZID).rrsets;
const has = (name, type, value) => zone().some((s) => s.name === name && s.type === type && s.values.includes(value));

// ═══ a record as typed in the screen ═══
{
  const f = (r) => R.recordFromForm(r, D);
  ok('"@" or a blank name is the domain itself; a short name sits under it; a full one is kept', f({ type: 'TXT', name: '@', value: 'x' }).name === D && f({ type: 'TXT', name: '', value: 'x' }).name === D && f({ type: 'CNAME', name: 'shop', value: 'Shops.Example.' }).name === `shop.${D}` && f({ type: 'A', name: `api.${D}`, value: '203.0.113.9' }).name === `api.${D}`);
  ok('a pointer’s value is a plain name; mail has its order, 10 when none is given', f({ type: 'CNAME', name: 'shop', value: 'Shops.Example.' }).value === 'shops.example' && f({ type: 'MX', name: '@', value: 'mx2.mail.example', priority: 20 }).priority === 20 && f({ type: 'MX', name: '@', value: 'mx2.mail.example' }).priority === 10);
  ok('a time to keep is a minute to a day, an hour when none is given', f({ type: 'TXT', name: '@', value: 'x', ttl: 5 }).ttl === 60 && f({ type: 'TXT', name: '@', value: 'x', ttl: 999999 }).ttl === 86400 && f({ type: 'TXT', name: '@', value: 'x' }).ttl === 3600);
  ok('nameserver records, unknown kinds and empty values are never made here', f({ type: 'NS', name: 'sub', value: 'ns.example' }) === null && f({ type: 'XYZ', name: '@', value: 'x' }) === null && f({ type: 'TXT', name: '@', value: ' ' }) === null && f(null) === null);
}

// ═══ off until the studio's records service is on ═══
reset();
{
  const g = await get(site(D));
  ok('off: the screen says the records aren’t run here, and Route 53 is never asked', g.runs === false && g.why === 'off' && g.domain === D && world.aws === 0, JSON.stringify(g));
  const p = await post(site(D), { action: 'add', record: { type: 'TXT', name: '@', value: 'x' } });
  ok('off: a change is refused in plain words, nothing written', p.status === 409 && p.body.error === 'not_run_here' && /own domain company/.test(p.body.message) && !world.writes.length);
  ok('no domain yet: said so', (await get(site(null))).why === 'no_domain');
}
Deno.env.set('AWS_ACCESS_KEY_ID', 'AKIDTEST');
Deno.env.set('AWS_SECRET_ACCESS_KEY', 'secret');
Deno.env.set('AWS_REGION', 'us-east-1');

// ═══ a domain kept at its own domain company ═══
reset();
{
  const g = await get(site('elsewhere.example'));
  ok('a domain the studio doesn’t run: today’s read-only words stay', g.runs === false && g.why === 'not_here');
  const p = await post(site('elsewhere.example'), { action: 'remove', record: { type: 'A', name: '@', value: '75.2.60.5' } });
  ok('…and a change there is refused, nothing written', p.status === 409 && p.body.error === 'not_run_here' && !world.writes.length);
}

// ═══ a domain the studio runs ═══
reset();
{
  const g = await get(site('www.' + D));
  const kinds = (g.records || []).map((r) => `${r.type} ${r.name}`).sort();
  ok('every record is listed, by the bare domain, and the zone’s own nameservers and SOA never are', g.runs === true && g.domain === D && JSON.stringify(kinds) === JSON.stringify([`A ${D}`, `CNAME www.${D}`, `MX ${D}`]), JSON.stringify(kinds));
  ok('each says what it does, and the website’s and email’s own are marked', g.records.every((r) => r.plain) && g.records.find((r) => r.type === 'MX').guarded === 'mx' && g.records.find((r) => r.type === 'A').guarded === 'site' && g.records.find((r) => r.type === 'CNAME').guarded === 'site');

  const add = await post(site(D), { action: 'add', record: { type: 'TXT', name: '@', value: 'google-site-verification=abc123' } });
  ok('add: a record goes in', add.status === 200 && has(D + '.', 'TXT', '"google-site-verification=abc123"'), JSON.stringify(add.body));
  const desired = world.writes.filter((w) => w.table.startsWith('presence_dns_zones'));
  const hist = world.writes.filter((w) => w.table === 'presence_dns_zone_history');
  const said = world.writes.filter((w) => w.table === 'presence_change_events');
  ok('add: it is written to the domain’s desired records and their history, and to the site’s own history', desired.length === 1 && desired[0].body.records.some((r) => r.type === 'TXT' && r.source === 'studio') && hist.length === 1 && said.length === 1 && /Added the TXT record for bistro\.example/.test(JSON.stringify(said[0].body)), JSON.stringify(world.writes.map((w) => w.table)));

  const mxNo = await post(site(D), { action: 'remove', record: { type: 'MX', name: '@', value: 'mx1.mail.example', priority: 10 } });
  ok('remove: an email record asks first, saying what stops, and nothing changes yet', mxNo.status === 409 && mxNo.body.error === 'confirm' && mxNo.body.guarded === 'mx' && /email stops arriving/.test(mxNo.body.message) && has(D + '.', 'MX', '10 mx1.mail.example.'));
  const mxYes = await post(site(D), { action: 'remove', record: { type: 'MX', name: '@', value: 'mx1.mail.example', priority: 10 }, confirm: true });
  ok('remove: once confirmed it goes', mxYes.status === 200 && !zone().some((s) => s.type === 'MX'));
  const gone = await post(site(D), { action: 'remove', record: { type: 'TXT', name: 'nothing', value: 'here' } });
  ok('remove: a record that isn’t there says so', gone.status === 404 && gone.body.error === 'not_found');

  const chNo = await post(site(D), { action: 'change', was: { type: 'CNAME', name: 'www', value: 'presence-site1.sites.studio.example' }, record: { type: 'CNAME', name: 'www', value: 'other.host.example' } });
  ok('change: the website’s own record asks first', chNo.status === 409 && chNo.body.guarded === 'site' && /site goes offline/.test(chNo.body.message));
  const ch = await post(site(D), { action: 'change', was: { type: 'CNAME', name: 'www', value: 'presence-site1.sites.studio.example' }, record: { type: 'CNAME', name: 'www', value: 'other.host.example' }, confirm: true });
  ok('change: once confirmed the old value goes and the new one is in', ch.status === 200 && has(`www.${D}.`, 'CNAME', 'other.host.example.') && !has(`www.${D}.`, 'CNAME', 'presence-site1.sites.studio.example.'));

  world.failWrite = 1;   // the removal goes through, the new value is refused
  const half = await post(site(D), { action: 'change', was: { type: 'A', name: '@', value: '75.2.60.5' }, record: { type: 'A', name: '@', value: '203.0.113.7' }, confirm: true });
  ok('change: when the new value can’t go in, the old one is put back and it says nothing changed', half.status === 502 && /nothing changed/.test(half.body.message) && has(D + '.', 'A', '75.2.60.5') && !has(D + '.', 'A', '203.0.113.7'), JSON.stringify(zone().filter((s) => s.type === 'A')));

  const bad = await post(site(D), { action: 'add', record: { type: 'A', name: 'api', value: 'not-an-address' } });
  ok('a value that isn’t one is refused in plain words', bad.status === 422 && bad.body.error === 'validation' && !has(`api.${D}.`, 'A', 'not-an-address'));
  const ns = await post(site(D), { action: 'add', record: { type: 'NS', name: '@', value: 'ns.evil.example' } });
  ok('the domain’s own nameservers can’t be changed here', ns.status === 422 && zone().filter((s) => s.type === 'NS').length === 1 && zone().find((s) => s.type === 'NS').values.length === 2);
  const what = await post(site(D), { action: 'rename', record: { type: 'TXT', name: '@', value: 'x' } });
  ok('an action that isn’t add, change or remove is refused', what.status === 422);
}

// ═══ the list of records the domain should have can't be read, or can't be saved (builder item 677, finding F22) ═══
// The list is saved whole. A read that failed was taken for an empty list, so one change replaced
// every record on it with the one just made, and nobody was told.
{
  const KEPT = () => [
    { type: 'A', name: D, value: '75.2.60.5', ttl: 3600, source: 'import' },
    { type: 'CNAME', name: `www.${D}`, value: 'presence-site1.sites.studio.example', ttl: 3600, source: 'import' },
    { type: 'MX', name: D, value: 'mx1.mail.example', priority: 10, ttl: 3600, source: 'import' },
  ];
  const listWrites = () => world.writes.filter((w) => w.table.startsWith('presence_dns_zone'));
  const said = () => world.writes.filter((w) => w.table === 'presence_change_events').length;
  const TXT = { type: 'TXT', name: '@', value: 'google-site-verification=abc123' };

  reset(); world.wanted = KEPT();
  const good = await post(site(D), { action: 'add', record: TXT });
  ok('read and saved: the new record joins the ones already on the list, and nothing more is said', good.status === 200 && world.wanted.length === 4 && KEPT().every((k) => world.wanted.some((w) => w.type === k.type && w.name === k.name)) && good.body.data.noted !== false && !good.body.data.message, JSON.stringify([world.wanted.length, good.body]));

  for (const how of ['refused', 'no answer', 'not a list']) {
    reset(); world.wanted = KEPT(); world.wantedRead = how;
    const add = await post(site(D), { action: 'add', record: TXT });
    ok(`the read ${how === 'no answer' ? 'never answers' : how === 'refused' ? 'is refused' : 'answers with no list'}: the record goes in, and the list and its history stay as they were`, add.status === 200 && has(D + '.', 'TXT', '"google-site-verification=abc123"') && listWrites().length === 0 && JSON.stringify(world.wanted) === JSON.stringify(KEPT()), JSON.stringify(listWrites()));
    ok('…and the answer says it is live but isn’t on the list; the site’s own history still has it', add.body.data?.ok === true && add.body.data.noted === false && /live/.test(add.body.data.message || '') && /list/.test(add.body.data.message || '') && said() === 1, JSON.stringify(add.body));
  }
  for (const [action, b] of [['remove', { record: { type: 'MX', name: '@', value: 'mx1.mail.example', priority: 10 } }], ['change', { was: { type: 'CNAME', name: 'www', value: 'presence-site1.sites.studio.example' }, record: { type: 'CNAME', name: 'www', value: 'other.host.example' } }]]) {
    reset(); world.wanted = KEPT(); world.wantedRead = 'refused';
    const r = await post(site(D), { action, ...b, confirm: true });
    ok(`${action}: the same, nothing on the list is replaced and it says so`, r.status === 200 && r.body.data.noted === false && listWrites().length === 0 && world.wanted.length === 3, JSON.stringify([r.body, listWrites()]));
  }
  reset(); world.wanted = KEPT(); world.wantedSave = 'refused';
  const unsaved = await post(site(D), { action: 'add', record: TXT });
  ok('the save is refused: it says so too, and no version of a list that was never saved goes in its history', unsaved.status === 200 && unsaved.body.data.noted === false && !world.writes.some((w) => w.table === 'presence_dns_zone_history'), JSON.stringify([unsaved.body, listWrites().map((w) => w.table)]));

  world.wantedSave = 'ok';
  const again = await post(site(D), { action: 'add', record: TXT });
  ok('added once more, it goes on the list beside the others', again.status === 200 && again.body.data.noted !== false && world.wanted.length === 4 && zone().filter((s) => s.type === 'TXT').length === 1, JSON.stringify([again.body, world.wanted.length]));
}

console.log(`\n════ RECORDS SCREEN (builder item 550): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
