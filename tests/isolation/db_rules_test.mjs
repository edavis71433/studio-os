// ── Two database rules, on a real database (Dec 13 review, report 23 findings 1 and 2) ─────────
// Run by scripts/isolation-scratch.sh after the seed, never against a real project:
//   SCRATCH_API=… SCRATCH_SERVICE_KEY=… deno run --allow-net --allow-env tests/isolation/db_rules_test.mjs
// Finding 1: the files table allowed five kinds (0065), so a Word file, spreadsheet, zip, video,
// GIF or iPhone photo sent to the studio was refused when its row was saved. Migration 0545 allows
// every kind the server takes, and still refuses any other.
// Finding 2: the change log's no-change trigger fired on the cascade when a site was deleted, so a
// site, or a customer record that owns one, could never be deleted. Migration 0546 lets a site's
// log go with it, and still refuses an update or delete aimed at the log itself.
// Builder item 693 (round nine): the old portal tables refuse a browser's writes (0575), tried with a
// real sign-in from the seed. Builder item 759: ids that point at something go with it (0577).
// The pretend database in tests/presence holds no rules, so only a real one can show these.

const API = Deno.env.get('SCRATCH_API');
const SR = Deno.env.get('SCRATCH_SERVICE_KEY');
if (!API || !SR) { console.error('need SCRATCH_API and SCRATCH_SERVICE_KEY'); Deno.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(API)) { console.error(`refusing to run against ${API}: this only runs against a scratch database on this machine`); Deno.exit(2); }

const TENANT = '00000000-0000-0000-0000-000000000001';   // the seed's DDS tenant
const RUN = Date.now().toString(36);
const svcH = { apikey: SR, Authorization: `Bearer ${SR}`, 'Content-Type': 'application/json' };
async function rest(path, method = 'GET', body, prefer = 'return=representation') {
  const r = await fetch(`${API}/rest/v1/${path}`, { method, headers: { ...svcH, Prefer: prefer }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: r.ok, status: r.status, json, text };
}
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
async function made(path, body, what) {
  const r = await rest(path, 'POST', body);
  const row = Array.isArray(r.json) ? r.json[0] : null;
  if (!r.ok || !row) { console.log(`FAIL  setup: ${what} (${r.status}) ${r.text.slice(0, 300)}`); Deno.exit(1); }
  return row;
}
/** A customer record with a website, set up as a real one is: its plan, its business details, a
 *  line in its change log, a saved version that is live, a launch and a preview link on it. */
async function siteWithLog(n) {
  const email = `rules-${n}-${RUN}@isolation.test`;
  const client = await made('clients', { name: `Rules check ${n}`, email, contact_email: email, tenant_id: TENANT }, `customer record ${n}`);
  await made('presence_entitlements', { client_id: client.id, product: 'presence', status: 'active' }, `plan ${n}`);
  const site = await made('presence_sites', { client_id: client.id, status: 'ready' }, `website ${n}`);
  await made('presence_identity', { site_id: site.id, business_name: `Rules check ${n}` }, `business details ${n}`);
  const event = await made('presence_change_events', { site_id: site.id, entity_type: 'settings', action: 'create', summary: 'Made the site' }, `change log line ${n}`);
  const snap = await made('presence_snapshots', { site_id: site.id, content: {}, template_slug: 'atelier', template_version: '1' }, `saved version ${n}`);
  await made('presence_publishes', { site_id: site.id, snapshot_id: snap.id, status: 'live' }, `publish ${n}`);
  await made('presence_launches', { site_id: site.id, name: 'Launch', snapshot_id: snap.id, prev_snapshot_id: snap.id }, `launch ${n}`);
  await made('presence_site_preview', { site_id: site.id, snapshot_id: snap.id, token: `rules-${n}-${RUN}` }, `preview link ${n}`);
  return { client, site, event };
}
const count = async (table, filter) => { const r = await rest(`${table}?${filter}&select=*`); return Array.isArray(r.json) ? r.json.length : -1; };

// ═══ 1. the files table: every kind the studio takes ═══
const one = await siteWithLog(1);
for (const [kind, name] of [
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'brief.docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'prices.xlsx'],
  ['image/heic', 'shopfront.heic'],
  ['application/zip', 'logos.zip'],
  ['video/mp4', 'tour.mp4'],
  ['image/gif', 'sign.gif'],
]) {
  const r = await rest('presence_media', 'POST', { site_id: one.site.id, storage_path: `${one.site.id}/${RUN}-${name}`, alt_text: `File ${name}`, mime: kind });
  ok(`files: a ${name.split('.')[1]} file's row is saved (was: refused by the five-kind rule)`, r.ok, `${r.status} ${r.text.slice(0, 200)}`);
}
{
  const r = await rest('presence_media', 'POST', { site_id: one.site.id, storage_path: `${one.site.id}/${RUN}-run.exe`, alt_text: 'A program', mime: 'application/x-msdownload' });
  ok('files: a kind the server doesn\'t take is still refused', !r.ok && /presence_media_mime_check|23514/.test(r.text), `${r.status} ${r.text.slice(0, 200)}`);
}

// ═══ 2. the change log: refused when aimed at directly, gone with its site ═══
{
  const del = await rest(`presence_change_events?id=eq.${one.event.id}`, 'DELETE');
  ok('change log: deleting a line directly is still refused', !del.ok && /immutable/.test(del.text), `${del.status} ${del.text.slice(0, 200)}`);
  const upd = await rest(`presence_change_events?id=eq.${one.event.id}`, 'PATCH', { summary: 'Edited by hand' });
  ok('change log: editing a line directly is still refused', !upd.ok && /immutable/.test(upd.text), `${upd.status} ${upd.text.slice(0, 200)}`);
  ok('change log: …and the line is as it was', (await rest(`presence_change_events?id=eq.${one.event.id}&select=summary`)).json?.[0]?.summary === 'Made the site');
}
{
  // the undo after "+ New site" or Create website: the customer record goes, and its site with it
  const gone = await rest(`clients?id=eq.${one.client.id}`, 'DELETE');
  ok('a customer record that owns a website can be deleted (was: refused by the change log)', gone.ok, `${gone.status} ${gone.text.slice(0, 200)}`);
  ok('…its website, change log, versions and files go with it', await count('presence_sites', `id=eq.${one.site.id}`) === 0 && await count('presence_change_events', `site_id=eq.${one.site.id}`) === 0 && await count('presence_snapshots', `site_id=eq.${one.site.id}`) === 0 && await count('presence_media', `site_id=eq.${one.site.id}`) === 0);
  ok('…and its plan', await count('presence_entitlements', `client_id=eq.${one.client.id}`) === 0);
}
{
  const two = await siteWithLog(2);
  const gone = await rest(`presence_sites?id=eq.${two.site.id}`, 'DELETE');
  ok('a website can be deleted on its own, its change log with it (was: refused)', gone.ok && await count('presence_change_events', `site_id=eq.${two.site.id}`) === 0, `${gone.status} ${gone.text.slice(0, 200)}`);
  ok('…and the customer record stays', await count('clients', `id=eq.${two.client.id}`) === 1);
  await rest(`clients?id=eq.${two.client.id}`, 'DELETE');
}

// ═══ builder item 978: the live site's hours and kind of business, asked for in one joined question ═══
// What a visitor is offered goes by the live site's copy too (lib/live_hours.ts): the newest live publish, joined to its
// saved version by the rule's own name (0016), with a few parts taken out of the version. The pretend database acts that out.
// Items 1094 and 1095: with the business's name, phone and email in it, and which host the site is on, by a second rule's name.
// The website is this block's own, with nothing on it but the versions made here: no launch or preview link holds on to one.
{
  Deno.env.set('SUPABASE_URL', API); Deno.env.set('SERVICE_ROLE_KEY', SR);
  const { liveCopy } = await import('../../supabase/functions/presence/lib/live_hours.ts');
  const email = `rules-live-${RUN}@isolation.test`, real = globalThis.fetch;
  const client = await made('clients', { name: 'Rules check, live copy', email, contact_email: email, tenant_id: TENANT }, 'customer record for the live copy');
  const site_id = (await made('presence_sites', { client_id: client.id, status: 'ready' }, 'website for the live copy')).id;
  const version = async (status, hours_mode, industry) => {
    const snap = await made('presence_snapshots', { site_id, content: { identity: { business_name: 'Example Cuts', phone: '(555) 010-0147', email: 'hi@cuts.example' }, locations: [{ hours_mode }, { hours_mode: 'the second place' }], settings: { industry } }, template_slug: 'atelier', template_version: '1' }, `a version, ${status}`);
    await made('presence_publishes', { site_id, snapshot_id: snap.id, status }, `its publish, ${status}`);
    return snap.id;
  };
  const read = async () => {
    let asks = 0; globalThis.fetch = (...a) => { asks++; return real(...a); };
    try { const c = await liveCopy(site_id); return `${asks} asked: ${c ? [c.place?.hours_mode, c.kind, ...Object.values(c.who)].join(', ') : 'none'}`; } catch (e) { return `${asks} asked: ${e}`; } finally { globalThis.fetch = real; }
  };
  await version('live', 'hours', 'florist');   // an older one, which must not answer for the newest, nor for a newest that was cleared
  const up = await version('live', 'always', 'dental'); await version('queued', 'appointment', 'salon');
  const said = await read();
  ok('booking: the newest live version’s main location, kind of business, name, phone and email come back in one question, one still going up aside', said === '1 asked: always, dental, Example Cuts, (555) 010-0147, hi@cuts.example', said);
  const elsewhere = await rest(`presence_sites?id=eq.${site_id}`, 'PATCH', { edition: 'monitor' }), hosted = await read();
  await rest(`presence_sites?id=eq.${site_id}`, 'PATCH', { edition: 'presence' });
  ok('booking: a site hosted elsewhere since has no live version here, told in the same one question', elsewhere.ok && hosted === '1 asked: none', `${elsewhere.status} ${hosted}`);
  const copyGone = await rest(`presence_snapshots?id=eq.${up}`, 'DELETE'), cleared = await read();
  ok('booking: a live version whose copy was cleared reads as none, not as a failed read, nor as the version before it', copyGone.ok && copyGone.json?.length === 1 && cleared === '1 asked: none', `${copyGone.status} ${copyGone.text.slice(0, 120)} ${cleared}`);
  await rest(`clients?id=eq.${client.id}`, 'DELETE');
}

// ═══ 3. builder item 693 (0575): the old portal tables take no writes from a browser ═══
// A studio owner's own sign-in (the seed's studio one) asks the database directly, as a page or a
// script in a browser could. Every write is refused for want of a grant (42501), and their own
// reads still answer as before. Signed out, the same.
{
  const JWT = Deno.env.get('SALES_E2E_JWT'), ANON = Deno.env.get('SALES_E2E_ANON');
  if (!JWT || !ANON) ok('old tables: the seed gave a studio owner\'s sign-in to try them with', false, 'no SALES_E2E_JWT / SALES_E2E_ANON');
  else {
    const as = async (token, path, method = 'GET', body) => {
      const r = await fetch(`${API}/rest/v1/${path}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      return { status: r.status, text };
    };
    const refused = (r) => (r.status === 401 || r.status === 403) && /42501|permission denied/.test(r.text);
    const tries = [
      ['clients', 'POST', {}],
      ['files', 'POST', {}],
      ['messages', 'POST', {}],   // no columns (a column the table lacks answers "no such column" first): the grant is checked before any default is filled
      ['notifications', 'POST', {}],
      ['dp_events', 'POST', {}],
      ['dp_feedback', 'POST', {}],
      ['growth_tasks', 'POST', {}],
      ['recommendations', 'PATCH', { title: 'old door' }, 'title=eq.nothing-here'],
      ['approvals', 'PATCH', { status: 'approved' }, 'status=eq.nothing-here'],
    ];
    const open = [];
    for (const [table, method, body, filter] of tries) {
      for (const [who, token] of [['signed in', JWT], ['signed out', ANON]]) {
        const r = await as(token, `${table}${filter ? '?' + filter : ''}`, method, body);
        if (!refused(r)) open.push(`${who} ${method} ${table}: ${r.status} ${r.text.slice(0, 80)}`);
      }
    }
    // the tables 0576 drops are gone by now, so these are the ones that stay (0575 locked all sixteen)
    ok('old tables: every browser write to the old portal tables that stay is refused, signed in or out (was: allowed)', open.length === 0, open.slice(0, 6).join(' | '));
    const own = await as(JWT, 'clients?select=id&limit=1');
    ok('old tables: …and a signed-in read still answers as before (the read rules stay)', own.status === 200 && /^\[/.test(own.text), `${own.status} ${own.text.slice(0, 120)}`);
  }
}

// ═══ 4. builder item 759 (0577): ids that point at something go with it, or are emptied ═══
{
  const three = await siteWithLog(3);
  const site = three.site.id;
  const contact = await made('presence_contacts', { site_id: site, name: 'Linked person', email: `linked-${RUN}@isolation.test` }, 'a contact');
  const deal = await made('presence_deals', { site_id: site, title: 'Linked deal', contact_id: contact.id }, 'a deal');
  await made('presence_deal_tasks', { site_id: site, deal_id: deal.id, title: 'Call them back' }, "the deal's to-do");
  const sent = await made('presence_sent_emails', { site_id: site, contact_id: contact.id, deal_id: deal.id, to_email: `linked-${RUN}@isolation.test`, subject: 'Your quote' }, 'an email sent from the record, about the deal');
  await made('presence_person_emails', { site_id: site, contact_id: contact.id, email: `other-${RUN}@isolation.test` }, 'their other address');
  const prospect = await made('presence_prospects', { site_id: site, business_name: 'Linked prospect', deal_id: deal.id }, 'a prospect made into the deal');
  const dealGone = await rest(`presence_deals?id=eq.${deal.id}`, 'DELETE');
  ok("links: a deal deleted for good takes its to-dos with it (was: left behind)", dealGone.ok && await count('presence_deal_tasks', `deal_id=eq.${deal.id}`) === 0, `${dealGone.status} ${dealGone.text.slice(0, 200)}`);
  ok('links: …and its prospect no longer says it was made into a deal', (await rest(`presence_prospects?id=eq.${prospect.id}&select=deal_id`)).json?.[0]?.deal_id === null);
  // the coordinator's review of PR 701: what was sent to a person outlives the deal; only its deal link empties
  const kept = (await rest(`presence_sent_emails?id=eq.${sent.id}&select=deal_id,contact_id`)).json?.[0];
  ok('links: …while the email sent about it stays with the person, its deal link emptied', !!kept && kept.deal_id === null && kept.contact_id === contact.id, JSON.stringify(kept));
  const contactGone = await rest(`presence_contacts?id=eq.${contact.id}`, 'DELETE');
  ok('links: a contact deleted for good takes the emails sent to them and their other addresses (was: left behind)', contactGone.ok && await count('presence_sent_emails', `contact_id=eq.${contact.id}`) === 0 && await count('presence_person_emails', `contact_id=eq.${contact.id}`) === 0, `${contactGone.status} ${contactGone.text.slice(0, 200)}`);
  const stray = await rest('presence_deal_tasks', 'POST', { site_id: site, deal_id: '00000000-0000-4000-8000-0000000000ee', title: 'Nowhere' });
  ok('links: a to-do for a deal that isn\'t there is refused', !stray.ok && /23503|foreign key/.test(stray.text), `${stray.status} ${stray.text.slice(0, 160)}`);
  await rest(`clients?id=eq.${three.client.id}`, 'DELETE');
}

// ═══ builder 783b (review of PR 711, M2): a studio's home is never on a studio's client list, its own included ═══
{
  const bare = async (n) => {
    const email = `home-${n}-${RUN}@isolation.test`;
    const client = await made('clients', { name: `Home check ${n}`, email, contact_email: email, tenant_id: TENANT }, `home customer ${n}`);
    return made('presence_sites', { client_id: client.id, status: 'ready' }, `home website ${n}`);
  };
  const [homeA, homeB, listed, ownListed] = [await bare('a'), await bare('b'), await bare('c'), await bare('d')];
  const A = await made('presence_agencies', { name: `Home A ${RUN}` }, 'studio A');
  const B = await made('presence_agencies', { name: `Home B ${RUN}` }, 'studio B');
  const setHome = (ag, siteId) => rest(`presence_agencies?id=eq.${ag.id}`, 'PATCH', { home_site_id: siteId });
  const link = (ag, siteId) => rest('presence_agency_clients', 'POST', { site_id: siteId, agency_id: ag.id, status: 'active' });
  const first = await setHome(A, homeA.id);
  ok('home: a studio names its home', first.ok, `${first.status} ${first.text.slice(0, 200)}`);
  const other = await link(B, homeA.id);
  ok('home: another studio can’t put that home on its client list (wall 1)', !other.ok && /presence_home_not_a_client|23514/.test(other.text), `${other.status} ${other.text.slice(0, 200)}`);
  const own = await link(A, homeA.id);
  ok('home: …nor can its own studio', !own.ok && /presence_home_not_a_client|23514/.test(own.text), `${own.status} ${own.text.slice(0, 200)}`);
  await link(B, listed.id);
  const theirs = await setHome(A, listed.id);
  ok('home: a site on another studio’s client list can’t become a home (wall 2)', !theirs.ok && /presence_client_not_a_home|23514/.test(theirs.text), `${theirs.status} ${theirs.text.slice(0, 200)}`);
  await link(B, ownListed.id);
  const ownList = await setHome(B, ownListed.id);
  ok('home: …nor can a site on the studio’s own client list (M2)', !ownList.ok && /presence_client_not_a_home|23514/.test(ownList.text), `${ownList.status} ${ownList.text.slice(0, 200)}`);
  const shared = await setHome(B, homeA.id);
  ok('home: two studios never share one home', !shared.ok && /23505|duplicate|unique/.test(shared.text), `${shared.status} ${shared.text.slice(0, 200)}`);
  await rest(`presence_agency_clients?agency_id=in.(${A.id},${B.id})`, 'DELETE');
  await rest(`presence_agencies?id=in.(${A.id},${B.id})`, 'DELETE');
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
