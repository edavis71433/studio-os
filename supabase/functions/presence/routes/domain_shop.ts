// ── Find and buy a domain, and everything after it (builder item 519) ───────────────────────
// Eric, Nov 29 and 30: "Yes, add it", and "i want them to buy domains, look at records
// ect....everything you can do in namescheap." On a site's Domain card a studio, or its client,
// searches a name, sees the price a year, buys it and connects it to the site in the same step.
// After that, for a domain bought or moved in here, they can:
//   · renew it, and switch auto-renew, privacy and the transfer lock;
//   · change the owner's details and the nameservers;
//   · set up forwarding, and get the code to move it away;
//   · see and change its records, through item 550's records screen, run at Name.com.
// The seller is Name.com (lib/registrar_namecom.ts). The domain is bought on the studio's account,
// with the client's business as its registered owner, so it is theirs and can go with them any
// time. The price is Name.com's price a year plus the studio's own on top, a setting on the
// studio's site. The studio pays Name.com and bills its client as usual. Nothing here works until
// the studio's Name.com account is set up (Eric's step), and it starts in Name.com's sandbox,
// which buys nothing.
//   GET  /domains/shop?q=                 names like it, available or not, and the price a year
//   POST /domains/shop/buy                { domain, years?, privacy?, connect?, owner, expect_cents? }
//   GET  /domains/shop/mine               this site's domain at Name.com, as it stands now
//   POST /domains/shop/settings           { autorenew?, privacy?, locked? }
//   POST /domains/shop/renew              { years }
//   POST /domains/shop/owner              { owner }
//   POST /domains/shop/nameservers        { nameservers }
//   POST /domains/shop/auth-code          the code another company asks for to move it away
//   POST /domains/shop/forwarding         { host, to, kind }   DELETE { id }
//   POST /domains/shop/transfer           { domain, auth_code, privacy? }   move a domain in
//   POST /domains/shop/transfer/cancel
//   GET  /domains/shop/price, PUT { markup_cents }   the studio's own price on top
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { readReservedJson, writeReservedJson, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { saveDomainNotes } from '../lib/domain_notes.ts';   // builder item 822
import { getSite } from '../lib/netlify.ts';
import { NETLIFY_APEX_IP } from '../platform/dns.ts';
import { connectTarget, hostingNameReady } from '../lib/hosting_name.ts';
import { nc, namecomConfigured, namecomSandbox, centsOf, domainName, ownerContact, ncRefused } from '../lib/registrar_namecom.ts';
import { amountSays, centsSent } from '../lib/amount.ts';   // builder item 996
import { formatMoney } from '../lib/doc_placeholders.ts';
import { raiseNotice } from '../lib/notice.ts';
import { todayIn } from '../lib/special_dates.ts';
import { studioDay, studioZone } from '../lib/studio_clock.ts';
import { seatFilter } from '../lib/workspace.ts';
import type { NcRecord } from '../lib/registrar_namecom.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { plainLetters } from '../../_shared/letters.ts';

// 'ordering' (round eight, review 06 #9 and L13 #2): written BEFORE Name.com is asked to buy, so a paid
// order always leaves a record here, even when the save after it fails or the answer never comes.
// The Domain card settles it by asking Name.com (handleShopMine). `renewing` is the claim one renewal
// holds while it runs, so two presses can't both pay.
export interface Registration { registrar: 'namecom'; domain: string; status: 'active' | 'transfer_in' | 'ordering'; bought_at: string; years?: number; cost_cents?: number; price_cents?: number; order?: number | null; sandbox?: boolean; moved_in?: boolean; renewing?: { key: string; at: string; unsure?: boolean } | null;
  /** who placed an order, whether that was the studio, whether to connect it, and whose account paid:
   *  an order Name.com answered late is settled from these (settleOrder) */
  ordered_by?: string; by_studio?: boolean; connect?: boolean; studio?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nowIso = () => new Date().toISOString();
const say = (status: number, error: string, message: string, cors: Record<string, string>, more: Record<string, unknown> = {}) => json({ error, message, ...more }, status, cors);
const NOT_SET_UP = 'Buying and keeping domains here needs the studio’s Name.com account first. Your studio sets it up once.';
const money = (c: number) => formatMoney(c, true);   // always with its cents, as on the Domain card
const listWords = (xs: string[]) => xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
async function bodyOf(req: Request): Promise<Record<string, unknown>> { try { const b = await req.json(); return b && typeof b === 'object' ? b : {}; } catch { return {}; } }

/** This site's domain at Name.com, if one was bought or moved in here. */
export async function registrationOf(siteId: string): Promise<Registration | null> {
  const r = await readReservedJson(siteId, RESERVED_NAMES.domainRegistration).catch(() => null) as Registration | null;
  return r && r.registrar === 'namecom' && domainName(r.domain) ? r : null;
}
/** The studio that looks after this site (its link), or the site itself for a studio on its own. */
async function studioOf(site: SiteRow): Promise<string> {
  const q = await svc(`presence_service_links?customer_site_id=eq.${site.id}&status=eq.active&select=agency_site_id&order=created_at.desc&limit=1`).catch(() => null);
  const id = q && Array.isArray(q.json) && q.json[0]?.agency_site_id ? String(q.json[0].agency_site_id) : '';
  return UUID.test(id) ? id : site.id;
}
type Prices = { markup_cents?: number; client_limit_cents?: number };
const pricesOf = async (studioSiteId: string) => await readReservedJson(studioSiteId, RESERVED_NAMES.domainPrices).catch(() => null) as Prices | null;
/** The studio's own price on top of a domain's cost, a year, in cents. */
export async function markupOf(studioSiteId: string): Promise<number> {
  const m = Number((await pricesOf(studioSiteId))?.markup_cents);
  return Number.isFinite(m) && m > 0 ? Math.min(100000, Math.round(m)) : 0;
}
/** Round eight, review 06 #9: the most a client may spend in one order on the studio's Name.com
 *  account (buy, renew or move in) without the studio: $60 unless the studio sets its own. Above it,
 *  they ask the studio. The studio itself has no limit here. */
export const CLIENT_LIMIT_CENTS = 6000;
export async function clientLimitOf(studioSiteId: string): Promise<number> {
  const raw = (await pricesOf(studioSiteId))?.client_limit_cents;
  const m = Number(raw);
  return raw !== undefined && raw !== null && Number.isFinite(m) && m >= 0 ? Math.min(100000, Math.round(m)) : CLIENT_LIMIT_CENTS;
}
/** The studio sees what Name.com charges; a client sees the studio's price alone. */
const studioCaller = (site: SiteRow, principal: Principal, studio: string) => studio === site.id || principal.scope?.site_id === site.id;
const overLimit = (total: number, limit: number, what: string, cors: Record<string, string>) =>
  say(403, 'ask_studio', `${what} costs ${money(total)}, more than your studio lets you spend here on your own (${money(limit)}). Nothing was charged. Ask your studio to do it.`, cors, { price_cents: total, limit_cents: limit });

/** Round eight (the coordinator's review of PR 697): whose Name.com account pays, and whether the
 *  caller is that studio. A site no studio looks after (a former client, a business with no studio)
 *  may spend only when the caller is on a studio's own team (the studio's own site) or is platform
 *  staff: nobody would bill anyone else, and nothing limited them. null: refuse; 'unread': try again. */
async function spendSide(site: SiteRow, principal: Principal): Promise<{ studio: string; isStudio: boolean } | null | 'unread'> {
  const q = await svc(`presence_service_links?customer_site_id=eq.${site.id}&status=eq.active&select=agency_site_id&order=created_at.desc&limit=1`).catch(() => null);
  if (!q || !q.ok || !Array.isArray(q.json)) return 'unread';
  const linked = String(q.json[0]?.agency_site_id || '');
  if (UUID.test(linked)) return { studio: linked, isStudio: principal.scope?.site_id === site.id };
  if (principal.kind === 'staff') return { studio: site.id, isStudio: true };
  const by = seatFilter({ userId: principal.userId, email: principal.email });
  if (!by) return null;
  const m = await svc(`presence_agency_members?status=eq.active&${by}&select=id&limit=1`).catch(() => null);
  if (!m || !m.ok || !Array.isArray(m.json)) return 'unread';
  return m.json.length ? { studio: site.id, isStudio: true } : null;
}
const NO_STUDIO = 'No studio looks after this website, so a domain can’t be bought or kept on a studio’s Name.com account here. Buy it at a domain company, then connect it on the Domain card.';
const sideSays = (side: 'unread' | null, cors: Record<string, string>) => side === 'unread'
  ? say(503, 'unread', 'We couldn’t check who looks after this website just now, so nothing was charged. Please try again.', cors)
  : say(403, 'no_studio', NO_STUDIO, cors);
const shortHash = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');

/** Keep the registration, trying three times: after Name.com took the money, a save that fails
 *  once must not leave the domain unknown here (review 06 #9, L13 #2). */
async function keepRegistration(siteId: string, reg: Registration | null, by: string): Promise<boolean> {
  for (let i = 0; i < 3; i++) if (await writeReservedJson(siteId, RESERVED_NAMES.domainRegistration, reg, by)) return true;
  return false;
}

/** Builder item 683 (F57): one order at a time, whoever presses. The order is written down only while the site keeps no
 *  domain and none is on its way, so of two presses in the same moment one goes to Name.com and the other hears what is
 *  here. Null when it couldn't be written down: then nothing is asked for. */
async function takeTurn(siteId: string, placed: Registration, by: string): Promise<{ mine: true } | { mine: false; has: Registration } | null> {
  let has: Registration | null = null;
  const held = await updateReservedJson<unknown>(siteId, RESERVED_NAMES.domainRegistration, (cur) => {
    const c = cur as Registration | null;
    has = c && c.registrar === 'namecom' && domainName(c.domain) ? c : null;
    return has ? cur : placed;
  }, by);
  return held === null ? null : has ? { mine: false, has } : { mine: true };
}
const hasDomain = (r: Registration, cors: Record<string, string>) => say(409, 'has_domain', r.status === 'ordering' ? `An order for ${r.domain} is still being checked at Name.com. Look again in a few minutes.`
  : r.status === 'transfer_in' ? `${r.domain} is already on its way here. Look at the Domain card to see how it stands.` : `This site already has a domain kept here: ${r.domain}.`, cors);

/** Round eight, review 07 #1 and L13 #2: money spent on the studio's Name.com account is the
 *  studio's to know. A client's purchase, renewal or move-in puts a line on the studio's Needs you;
 *  a real one (not the sandbox) is also kept as a cost paid for that customer, to bill. Best-effort:
 *  the order itself already stands, and the site's history names it either way. */
async function tellStudio(site: SiteRow, buyer: { isStudio: boolean; who: string }, studio: string, o: { kind: 'buy' | 'renew' | 'move'; domain: string; years: number; costCents: number | null; at: string; sandbox: boolean }): Promise<void> {
  const byStudio = buyer.isStudio;
  const what = o.kind === 'buy' ? `bought ${o.domain}` : o.kind === 'renew' ? `renewed ${o.domain}` : `started moving ${o.domain} here`;
  if (!byStudio && studio !== site.id) {
    // on the studio's own site, so it is a row on the studio's Needs you and never in the client's portal
    const who = String(buyer.who || 'Your client');
    const own = await svc(`presence_sites?id=eq.${studio}&select=client_id&limit=1`).then((r) => (Array.isArray(r.json) && r.json[0]?.client_id) || null).catch(() => null);
    if (own) await raiseNotice({
      siteId: studio, clientId: String(own), kind: 'domain_spend', period: `${o.kind}:${site.id}:${o.domain}:${o.at}`,
      headline: `${who} ${what} on your Name.com account`,
      body: `${o.kind === 'move' ? 'The move' : `${o.years} year${o.years === 1 ? '' : 's'}`}${o.costCents !== null ? `, ${money(o.costCents)} from your Name.com account` : ''}${o.sandbox ? ' (the sandbox: nothing was charged)' : ''}. Bill them as you usually do.`,
    }).catch(() => false);
  }
  if (o.sandbox || o.costCents === null || o.costCents < 1 || studio === site.id || !UUID.test(String(site.client_id || ''))) return;
  await svc('presence_customer_costs', { method: 'POST', body: JSON.stringify({
    site_id: studio, customer_client_id: site.client_id,
    label: `${o.kind === 'buy' ? 'Domain' : o.kind === 'renew' ? 'Domain renewal' : 'Domain move'}: ${o.domain}${o.kind === 'move' ? '' : `, ${o.years} year${o.years === 1 ? '' : 's'}`}`.slice(0, 200),
    amount_cents: o.costCents, spent_on: await studioDay(studio), bill: true, note: `Name.com, ${byStudio ? 'by the studio' : `by ${String(buyer.who || 'the client')}`}`.slice(0, 300), created_by: 'domain-shop',
  }) }).catch(() => null);
}

/* ═══ search ═══ */
export async function handleShopSearch(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const q = plainLetters(new URL(req.url).searchParams.get('q')).trim().toLowerCase().slice(0, 63);   // "Café Niños" is cafeninos (builder item 970)
  if (q.length < 2) return say(422, 'validation', 'Type a name to look for, like yourbusiness.', cors);
  const exact = domainName(q);
  const [found, own] = await Promise.all([exact ? nc.check([exact]) : nc.search(q.replace(/[^a-z0-9-]/g, '')), studioOf(site)]);
  if (!found.ok) return say(502, 'unread', 'We couldn’t look just now. Please try again in a moment.', cors);
  const markup = await markupOf(own), studio = studioCaller(site, principal, own);
  const results = (found.data?.results || []).slice(0, 20).map((r) => {
    const cost = centsOf(r.purchasePrice), renew = centsOf(r.renewalPrice);
    const available = !!r.purchasable && !r.premium && cost !== null;
    return {
      domain: String(r.domainName || '').toLowerCase(), available, premium: !!r.premium,
      price_cents: available ? cost! + markup : null, renewal_cents: available && renew !== null ? renew + markup : null,
      ...(studio && available ? { cost_cents: cost, markup_cents: markup } : {}),
      why: available ? null : r.premium ? 'A premium name, with its own price. It isn’t offered here.' : 'Taken.',
    };
  });
  return json({ data: { results, sandbox: namecomSandbox() } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/* ═══ buy, and connect it in the same step ═══ */
// Round eight (reviews 06 #9, 07 #1, L13 #2): nothing is bought at a price nobody saw, or one that
// couldn't be read; a client spends no more than the studio lets them (CLIENT_LIMIT_CENTS); the
// order is written down before Name.com is asked, so a paid domain is never unknown here; and an
// answer that never came says so instead of "not bought".
export async function handleShopBuy(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const b = await bodyOf(req);
  const domain = domainName(b.domain);
  if (!domain) return say(422, 'validation', 'That isn’t a domain name. Pick one from the list.', cors);
  const years = Math.min(10, Math.max(1, Math.round(Number(b.years) || 1)));
  const { contact, missing } = ownerContact(b.owner);
  if (missing.length) return say(422, 'owner_missing', `The domain is registered to its owner. Fill in their ${listWords(missing)}.`, cors, { missing });
  if (b.expect_cents === undefined || b.expect_cents === null || !Number.isFinite(Number(b.expect_cents))) return say(422, 'price_needed', 'Look the name up first, so the price is the one you saw. Nothing was bought.', cors);
  const had = await registrationOf(site.id);
  if (had) return hasDomain(had, cors);
  // the price as it stands now: nothing is bought at a price that wasn't the one shown
  const [ck, side] = await Promise.all([nc.check([domain]), spendSide(site, principal)]);
  if (side === null || side === 'unread') return sideSays(side, cors);
  const own = side.studio;
  const row = (ck.data?.results || []).find((r) => String(r.domainName || '').toLowerCase() === domain);
  if (!ck.ok) return say(502, 'unread', 'We couldn’t check the price just now, so nothing was bought. Please try again.', cors);
  if (!row || !row.purchasable) return say(409, 'taken', `${domain} isn’t available to buy.`, cors);
  if (row.premium) return say(409, 'premium', `${domain} is a premium name, with its own price. It isn’t offered here.`, cors);
  const cost = centsOf(row.purchasePrice);
  if (cost === null) return say(502, 'unread', 'We couldn’t read the price just now, so nothing was bought. Please try again.', cors);
  const markup = await markupOf(own);
  if (Number(b.expect_cents) !== cost + markup) {
    return say(409, 'price_changed', `The price changed since you looked: it is ${money(cost + markup)} a year now. Look again before buying.`, cors, { price_cents: cost + markup });
  }
  if (!side.isStudio) {
    const limit = await clientLimitOf(own);
    if ((cost + markup) * years > limit) return overLimit((cost + markup) * years, limit, `${domain} for ${years} year${years === 1 ? '' : 's'}`, cors);
  }
  const by = principal.email || 'studio', at = nowIso(), sandbox = namecomSandbox();
  // written before the money moves: if this can't be saved, nothing is bought
  const placed: Registration = { registrar: 'namecom', domain, status: 'ordering', bought_at: at, years, price_cents: (cost + markup) * years, cost_cents: cost * years, sandbox,
    ordered_by: String(principal.email || ''), by_studio: side.isStudio, connect: b.connect !== false, studio: own };
  const turn = await takeTurn(site.id, placed, by);
  if (!turn) return say(503, 'not_started', 'We couldn’t start the order just now, so nothing was bought. Please try again.', cors);
  if (!turn.mine) return hasDomain(turn.has, cors);
  const bought = await nc.buy({ domain, years, privacy: b.privacy !== false, registrant: contact, idempotencyKey: `${site.id}:${domain}` });
  if (!bought.ok) {
    if (!ncRefused(bought)) {
      // no answer, or Name.com's own fault: it may have gone through. The order stays written down,
      // and the Domain card asks Name.com which it was (handleShopMine). Nothing more is bought meanwhile.
      return say(502, 'unsure', `We couldn’t tell whether ${domain} was bought: Name.com didn’t answer in time. Don’t buy it again. Look at the Domain card in a few minutes, where it will say.`, cors);
    }
    await keepRegistration(site.id, null, by);
    return bought.status === 402
      ? say(402, 'payment', 'The studio’s Name.com account couldn’t pay for it, so nothing was bought.', cors)
      : say(502, 'not_bought', `${domain} wasn’t bought: ${bought.error || 'Name.com said no'}. Nothing was charged.`, cors);
  }
  const expires = bought.data?.domain?.expireDate || null;
  const paid = centsOf(bought.data?.totalPaid);
  const reg: Registration = { ...placed, status: 'active', cost_cents: paid ?? cost * years, order: bought.data?.order ?? null };
  const kept = await keepRegistration(site.id, reg, by);
  if (!kept) {
    // the order is still written down as 'ordering', so the Domain card settles it from Name.com; the platform hears now
    const { tellPlatform } = await import('../ops/hosting_watch.ts');
    await tellPlatform(`A bought domain wasn’t saved: ${domain}`, `<p>Name.com sold <b>${domain}</b> (order ${bought.data?.order ?? 'unknown'}) for site ${site.id}, and saving it here failed three times. The site still holds the order as “being checked”, and its Domain card settles it from Name.com when it is opened.</p>`).catch(() => false);
  }
  await keepDomainFacts(site, { domain_registrar: 'Name.com', domain_expires_at: expires, domain_dns_host: 'Name.com' }, true, by);
  await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'create', summary: `Bought ${domain} at Name.com for ${years} year${years === 1 ? '' : 's'}${reg.sandbox ? ' (sandbox, nothing charged)' : ''}`, principal, provenance: 'human' }).catch(() => {});
  await tellStudio(site, { isStudio: side.isStudio, who: String(principal.email || '') }, own, { kind: 'buy', domain, years, costCents: reg.cost_cents ?? null, at, sandbox });
  const connected = b.connect === false ? null : await connectBought(site, domain, principal, cors);
  return json({ data: { domain, bought: true, years, expires_at: expires, price_cents: reg.price_cents, sandbox: reg.sandbox, connected, recorded: kept } }, 200, cors);
}

/** A bought domain is attached the way the Domain sheet attaches one, which also holds the site's
 *  name on the studio's domain (builder item 550), and says nothing about records to add. Then its
 *  own records point at the site: the root and www, at that name once it is ready, else at the host. */
export async function connectBought(site: SiteRow, domain: string, principal: Principal, cors: Record<string, string>): Promise<{ ok: boolean; why?: string }> {
  if (site.edition === 'monitor') return { ok: false, why: 'It’s kept on your studio’s Name.com account. There’s no website here to connect it to.' };   // builder item 944
  if (!site.netlify_site_id) return { ok: false, why: 'Publish the site first, then connect the domain from its Domain card.' };
  const nf = await getSite(site.netlify_site_id).catch(() => null);
  const hostName = nf && nf.ok && nf.site ? nf.site.default_domain : null;
  if (!hostName) return { ok: false, why: 'The site’s host couldn’t be reached, so the domain isn’t connected yet. Connect it from its Domain card.' };
  const { handleDomain } = await import('./admin.ts');
  const res = await handleDomain(new Request('https://studio.local/foundations/domain', { method: 'POST', body: JSON.stringify({ domain, bought: true }) }), 'POST', site, principal, cors);
  if (!res || res.status !== 200) return { ok: false, why: 'The domain is bought, but connecting it to the site didn’t finish. Connect it from its Domain card.' };
  // builder item 550: the root follows the site's hosting name too (Name.com has ANAME), else the host's address
  const ready = await hostingNameReady(site.id);
  const want: NcRecord[] = [
    ready ? { host: '', type: 'ANAME', answer: ready, ttl: 300 } : { host: '', type: 'A', answer: NETLIFY_APEX_IP, ttl: 300 },
    { host: 'www', type: 'CNAME', answer: connectTarget(ready, hostName)!, ttl: 300 },
  ];
  // a new domain comes with a parking page's records at the root and www; they go first
  const now = await nc.records(domain);
  for (const r of now.data?.records || []) {
    if (['', '@', 'www'].includes(String(r.host || '')) && ['A', 'AAAA', 'ANAME', 'CNAME'].includes(String(r.type)) && r.id) await nc.dropRecord(domain, r.id);
  }
  for (const r of want) { const a = await nc.addRecord(domain, r); if (!a.ok) return { ok: false, why: `It is connected, but its records couldn’t be set: ${a.error || 'Name.com said no'}. Set them on its records list.` }; }
  return { ok: true };
}

/* ═══ the domain as it stands, and each change to it ═══ */
const TRANSFER_WORDS: Record<string, string> = {
  pending: 'Waiting for the company it is leaving to let it go. That takes up to 5 days.', pending_transfer: 'On its way. That takes up to 5 days.',
  pending_insert: 'On its way.', submitting_transfer: 'On its way.', pending_unlock: 'Waiting: the domain is locked at the company it is leaving. Unlock it there.',
  pending_registry_unlock: 'Waiting for the registry to unlock it.', pending_new_auth_code: 'The code was wrong. Get a new one from the company it is leaving and start again.',
  rejected: 'The company it is leaving said no. Ask them why, then start again.', failed: 'The move didn’t go through. Start again.',
  canceled: 'Stopped.', canceled_pending_refund: 'Stopped. The money goes back.', completed: 'Moved here.',
};
/** A move that ended without arriving: nothing is left at Name.com to stop, and it can start again. */
const MOVE_OVER = new Set(['rejected', 'failed', 'canceled', 'canceled_pending_refund']);
/** Builder item 822: what a site keeps about a domain held here once Name.com has said it: its company, the day it runs
 *  out and its DNS host on the website's row, and whether it renews by itself in the domain's notes, as the domain sheet
 *  saves it, with who and when (null: Name.com didn't say, so the notes keep what they had). The row was sent
 *  "domain_renews" too, a column it never had, so the database refused the whole save and none of the four was kept.
 *  Two saves, each on its own: one that fails never stops the other, is written to the log, and changes nothing about
 *  the domain being kept here, which is written down before this (keepRegistration). */
async function keepDomainFacts(site: SiteRow, row: Record<string, unknown> | null, renews: boolean | null, by: string): Promise<void> {
  const now = new Date().toISOString();
  const saveRow = async () => { const r = row ? await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify(row) }) : null; if (r && !r.ok) throw new Error(`the website's row answered ${r.status}`); };
  const saveNotes = async () => {
    if (renews === null) return;
    const zone = await studioOf(site).then((s) => studioZone(s)).catch(() => undefined);   // the day it was confirmed is the studio's own
    if (!await saveDomainNotes(site.id, { renews: renews ? 'yes' : 'no', renews_confirmed_at: todayIn(now, zone) }, by, now, by)) throw new Error('the notes didn’t save');
  };
  const done = await Promise.allSettled([saveRow(), saveNotes()]);
  for (const d of done) if (d.status === 'rejected') console.error(`[domain-shop] ${site.id}: ${String((d.reason as Error)?.message || 'a save failed').slice(0, 160)}`);
}

/** Round eight: an order written down before Name.com was asked, settled by asking Name.com. On the
 *  account: it was bought, and is kept as bought. Not there half an hour later: it wasn't, and the
 *  site lets go of it. Otherwise it is still being checked. */
export const ORDER_SETTLES_MS = 30 * 60 * 1000;
async function settleOrder(site: SiteRow, reg: Registration, principal: Principal, cors: Record<string, string>): Promise<Registration | null | 'checking'> {
  const d = await nc.get(reg.domain);
  if (d.ok && d.data) {
    // review of PR 697: two Domain cards opened at once both saw "ordering"; only the one that moves the
    // record as saved from ordering to active does what the buy would have done, so it is billed once
    let mine = false;
    const done = await updateReservedJson<Registration | null>(site.id, RESERVED_NAMES.domainRegistration, (cur) => {
      const c = cur as Registration | null;
      mine = !!c && c.domain === reg.domain && c.status === 'ordering';
      return mine ? { ...c!, status: 'active' } : c;
    }, 'studio');
    if (!done) return 'checking';
    if (!mine) return done;
    await keepDomainFacts(site, { domain_registrar: 'Name.com', domain_expires_at: d.data.expireDate || null, domain_dns_host: 'Name.com' }, !!d.data.autorenewEnabled, String(done.ordered_by || '') || 'studio');
    // round eight (the coordinator's review of PR 697): what the buy would have done had Name.com answered in time
    const years = done.years || 1;
    await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'create', summary: `Bought ${done.domain} at Name.com for ${years} year${years === 1 ? '' : 's'}${done.sandbox ? ' (sandbox, nothing charged)' : ''}, settled when Name.com answered`, principal, provenance: 'human' }).catch(() => {});
    await tellStudio(site, { isStudio: done.by_studio !== false, who: String(done.ordered_by || '') }, done.studio || site.id, { kind: 'buy', domain: done.domain, years, costCents: done.cost_cents ?? null, at: done.bought_at, sandbox: !!done.sandbox });
    if (done.connect !== false) await connectBought(site, done.domain, principal, cors).catch(() => null);
    return done;
  }
  const age = Date.now() - Date.parse(String(reg.bought_at || ''));
  if (d.status === 404 && Number.isFinite(age) && age > ORDER_SETTLES_MS) return await keepRegistration(site.id, null, 'studio') ? null : 'checking';
  return 'checking';
}

export async function handleShopMine(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let reg = await registrationOf(site.id);
  if (reg && reg.status === 'ordering' && namecomConfigured()) {
    const settled = await settleOrder(site, reg, principal, cors);
    if (settled === 'checking') return json({ data: { registered: true, domain: reg.domain, status: 'ordering', unread: true, message: `The order for ${reg.domain} is still being checked at Name.com. Look again in a few minutes; if it stays like this for an hour, the studio should look at its Name.com account.` } }, 200, { ...cors, 'Cache-Control': 'no-store' });
    reg = settled;
  }
  if (!reg) return json({ data: { registered: false, set_up: namecomConfigured(), sandbox: namecomSandbox() } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  if (!namecomConfigured()) return json({ data: { registered: true, domain: reg.domain, unread: true, message: NOT_SET_UP } }, 200, cors);
  let status = reg.status, arrived = false;
  let transfer: { status: string; words: string; over: boolean } | null = null;
  if (status === 'transfer_in') {
    const t = await nc.transfer(reg.domain);
    const st = String(t.data?.status || '');
    transfer = st ? { status: st, words: TRANSFER_WORDS[st] || 'On its way.', over: MOVE_OVER.has(st) } : null;
    if (st === 'completed') { status = 'active'; arrived = true; await writeReservedJson(site.id, RESERVED_NAMES.domainRegistration, { ...reg, status: 'active' }, 'studio').catch(() => false); }
    if (status === 'transfer_in') return json({ data: { registered: true, domain: reg.domain, status, transfer, sandbox: !!reg.sandbox } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  const [d, fw, own] = await Promise.all([nc.get(reg.domain), nc.forwards(reg.domain), studioOf(site)]);
  // a domain that just arrived: the site's record names its new company, and its date and renewal from there
  if (arrived) await keepDomainFacts(site, { domain_registrar: 'Name.com', ...(d.ok && d.data ? { domain_expires_at: d.data.expireDate || null } : {}) }, d.ok && d.data ? !!d.data.autorenewEnabled : null, principal.email || 'studio');
  if (!d.ok || !d.data) return json({ data: { registered: true, domain: reg.domain, status, unread: true, message: 'We couldn’t read the domain at Name.com just now.' } }, 200, cors);
  const markup = await markupOf(own), renew = centsOf(d.data.renewalPrice);
  const owner = d.data.contacts?.registrant || null;
  const forwards = (fw.data?.urlForwarding || fw.data?.urlforwarding || []).map((f) => ({ id: f.id, host: f.host || '', to: f.forwardsTo, kind: f.type }));
  return json({ data: {
    registered: true, domain: reg.domain, status, transfer, sandbox: !!reg.sandbox,
    expires_at: d.data.expireDate || null, autorenew: !!d.data.autorenewEnabled, privacy: !!d.data.privacyEnabled, locked: !!d.data.locked,
    nameservers: d.data.nameservers || [], renewal_cents: renew === null ? null : renew + markup,
    ...(studioCaller(site, principal, own) && renew !== null ? { renewal_cost_cents: renew } : {}),
    owner: owner ? { firstName: owner.firstName || '', lastName: owner.lastName || '', companyName: owner.companyName || '', email: owner.email || '' } : null,
    forwards,
  } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

/** The site's own domain kept here, or a refusal in plain words. */
async function mineOrSay(site: SiteRow, cors: Record<string, string>): Promise<Registration | Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const reg = await registrationOf(site.id);
  if (!reg) return say(404, 'not_here', 'This site’s domain isn’t kept here, so it is changed at its own domain company.', cors);
  if (reg.status === 'ordering') return say(409, 'ordering', 'This domain’s order is still being checked at Name.com. It can be changed once the Domain card says it is bought.', cors);
  if (reg.status !== 'active') return say(409, 'moving', 'This domain is still moving here. It can be changed once it has arrived.', cors);
  return reg;
}
const said = (site: SiteRow, principal: Principal, summary: string) => writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'update', summary, principal, provenance: 'human' }).catch(() => {});

export async function handleShopSettings(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await mineOrSay(site, cors); if (reg instanceof Response) return reg;
  const b = await bodyOf(req);
  const patch: { autorenewEnabled?: boolean; privacyEnabled?: boolean; locked?: boolean } = {};
  if (typeof b.autorenew === 'boolean') patch.autorenewEnabled = b.autorenew;
  if (typeof b.privacy === 'boolean') patch.privacyEnabled = b.privacy;
  if (typeof b.locked === 'boolean') patch.locked = b.locked;
  if (!Object.keys(patch).length) return say(422, 'validation', 'Say what to switch: auto-renew, privacy or the transfer lock.', cors);
  const r = await nc.update(reg.domain, patch);
  if (!r.ok) return say(r.status === 403 ? 409 : 502, 'not_changed', r.status === 403 ? 'The domain has run out, so it can’t be changed until it is renewed.' : 'That didn’t change just now. Please try again.', cors);
  if (patch.autorenewEnabled !== undefined) await keepDomainFacts(site, null, patch.autorenewEnabled, principal.email || 'studio');
  const words = [patch.autorenewEnabled !== undefined ? `auto-renew ${patch.autorenewEnabled ? 'on' : 'off'}` : '', patch.privacyEnabled !== undefined ? `privacy ${patch.privacyEnabled ? 'on' : 'off'}` : '', patch.locked !== undefined ? `transfer lock ${patch.locked ? 'on' : 'off'}` : ''].filter(Boolean);
  await said(site, principal, `Turned ${listWords(words)} for ${reg.domain}`);
  return json({ data: { ok: true, autorenew: !!r.data?.autorenewEnabled, privacy: !!r.data?.privacyEnabled, locked: !!r.data?.locked } }, 200, cors);
}

// Round eight (L13 #2, L08 #4): one press is one renewal. The page sends the date the domain runs
// out as it showed it, and the price a year it showed; a renewal that already happened (the date moved
// on), a price that changed, or one that can't be read stops it. While one runs, a second press is
// refused (the `renewing` claim, taken with the row's own version so two can't both take it), and
// Name.com is sent an "only once" key made of the site, the domain and that date.
const RENEW_CLAIM_MS = 2 * 60 * 1000, RENEW_UNSURE_MS = 15 * 60 * 1000;
const dayOf = (iso: unknown) => { const t = Date.parse(String(iso || '')); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ''; };
const longDay = (iso: unknown) => { const t = Date.parse(String(iso || '')); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'a later date'; };
export async function handleShopRenew(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await mineOrSay(site, cors); if (reg instanceof Response) return reg;
  const b = await bodyOf(req);
  const years = Math.min(10, Math.max(1, Math.round(Number(b.years) || 1)));
  const seen = dayOf(b.expect_expires_at);
  if (!seen || b.expect_cents === undefined || b.expect_cents === null || !Number.isFinite(Number(b.expect_cents))) return say(422, 'look_again', 'Open the domain again, so the renewal date and price are the ones you see now. Nothing was renewed.', cors);
  const [d, side] = await Promise.all([nc.get(reg.domain), spendSide(site, principal)]);
  if (side === null || side === 'unread') return sideSays(side, cors);
  const own = side.studio;
  if (!d.ok || !d.data) return say(502, 'unread', 'We couldn’t check the domain at Name.com just now, so nothing was renewed. Please try again.', cors);
  if (dayOf(d.data.expireDate) !== seen) return say(409, 'already_renewed', `It was renewed already: it now runs to ${longDay(d.data.expireDate)}. Nothing more was charged.`, cors, { expires_at: d.data.expireDate || null });
  const renew = centsOf(d.data.renewalPrice);
  if (renew === null) return say(502, 'unread', 'We couldn’t read the renewal price just now, so nothing was renewed. Please try again.', cors);
  const markup = await markupOf(own), each = renew + markup;
  if (Number(b.expect_cents) !== each) return say(409, 'price_changed', `The renewal price changed: it is ${money(each)} a year now. Look again before renewing.`, cors, { renewal_cents: each });
  if (!side.isStudio) {
    const limit = await clientLimitOf(own);
    if (each * years > limit) return overLimit(each * years, limit, `Renewing ${reg.domain} for ${years} year${years === 1 ? '' : 's'}`, cors);
  }
  const key = `renew:${site.id}:${reg.domain}:${seen}`, by = principal.email || 'studio';
  let claimed = false, busy = false;
  const held = await updateReservedJson<Registration | null>(site.id, RESERVED_NAMES.domainRegistration, (cur) => {
    claimed = false; busy = false;
    const c = cur as Registration | null;
    if (!c || c.domain !== reg.domain || c.status !== 'active') return c;
    const r = c.renewing, age = r ? Date.now() - Date.parse(String(r.at || '')) : Infinity;
    if (r && Number.isFinite(age) && age < (r.unsure ? RENEW_UNSURE_MS : RENEW_CLAIM_MS)) { busy = true; return c; }
    claimed = true;
    return { ...c, renewing: { key, at: nowIso() } };
  }, by);
  // a claim that wasn't saved holds nothing: a second press could take it too (review of PR 697)
  if (held === null) return say(503, 'not_started', 'We couldn’t start the renewal just now, so nothing was renewed. Please try again.', cors);
  if (!claimed) return say(409, busy ? 'renewing' : 'not_here', busy ? 'A renewal of this domain is already on its way. Look again in a few minutes.' : 'This domain changed meanwhile. Open it again.', cors);
  const letGo = (unsure = false) => updateReservedJson<Registration | null>(site.id, RESERVED_NAMES.domainRegistration, (cur) => {
    const c = cur as Registration | null;
    if (!c || c.renewing?.key !== key) return c;
    return unsure ? { ...c, renewing: { key, at: nowIso(), unsure: true } } : { ...c, renewing: null };
  }, by);
  const r = await nc.renew(reg.domain, years, key);
  if (!r.ok) {
    if (!ncRefused(r)) { await letGo(true); return say(502, 'unsure', `We couldn’t tell whether ${reg.domain} was renewed: Name.com didn’t answer in time. Don’t press Renew again yet. Look at its renewal date in a few minutes.`, cors); }
    await letGo();
    return r.status === 402 ? say(402, 'payment', 'The studio’s Name.com account couldn’t pay for the renewal, so nothing changed.', cors) : say(502, 'not_renewed', `It wasn’t renewed: ${r.error || 'Name.com said no'}. Nothing was charged.`, cors);
  }
  await letGo();
  const expires = r.data?.domain?.expireDate || null, at = nowIso();
  if (expires) await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ domain_expires_at: expires }) }).catch(() => null);
  await said(site, principal, `Renewed ${reg.domain} for ${years} year${years === 1 ? '' : 's'}`);
  await tellStudio(site, { isStudio: side.isStudio, who: String(principal.email || '') }, own, { kind: 'renew', domain: reg.domain, years, costCents: centsOf(r.data?.totalPaid) ?? renew * years, at, sandbox: !!reg.sandbox || namecomSandbox() });
  return json({ data: { ok: true, years, expires_at: expires } }, 200, cors);
}

export async function handleShopOwner(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await mineOrSay(site, cors); if (reg instanceof Response) return reg;
  const { contact, missing } = ownerContact((await bodyOf(req)).owner);
  if (missing.length) return say(422, 'owner_missing', `Fill in the owner’s ${listWords(missing)}.`, cors, { missing });
  const r = await nc.setContacts(reg.domain, contact);
  if (!r.ok) return say(502, 'not_changed', 'The owner’s details didn’t change just now. Please try again.', cors);
  await said(site, principal, `Changed the owner’s details for ${reg.domain}`);
  return json({ data: { ok: true } }, 200, cors);
}

const NS_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export async function handleShopNameservers(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await mineOrSay(site, cors); if (reg instanceof Response) return reg;
  const raw = (await bodyOf(req)).nameservers;
  const list = [...new Set((Array.isArray(raw) ? raw : []).map((n) => String(n || '').trim().toLowerCase().replace(/\.$/, '')).filter(Boolean))];
  if (list.length < 2 || list.length > 13 || list.some((n) => !NS_RE.test(n))) return say(422, 'validation', 'Give two or more nameservers, each a name like ns1.example.com.', cors);
  const r = await nc.setNameservers(reg.domain, list);
  if (!r.ok) return say(502, 'not_changed', 'The nameservers didn’t change just now. Please try again.', cors);
  await said(site, principal, `Changed the nameservers of ${reg.domain} to ${list.join(', ')}`);
  return json({ data: { ok: true, nameservers: r.data?.nameservers || list } }, 200, cors);
}

export async function handleShopAuthCode(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await mineOrSay(site, cors); if (reg instanceof Response) return reg;
  const r = await nc.authCode(reg.domain);
  if (!r.ok || !r.data?.authCode) return say(r.status === 406 ? 409 : 502, 'no_code', r.status === 406 ? 'Name.com has no code for this domain right now. Its support can give one.' : 'The code couldn’t be read just now. Please try again.', cors);
  await said(site, principal, `Asked for the code to move ${reg.domain} to another company`);
  return json({ data: { auth_code: r.data.authCode, words: 'Give this code to the company the domain is moving to. Turn the transfer lock off first.' } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

export async function handleShopForwarding(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await mineOrSay(site, cors); if (reg instanceof Response) return reg;
  const b = await bodyOf(req);
  if (method === 'DELETE') {
    const id = Math.round(Number(b.id));
    if (!(id > 0)) return say(422, 'validation', 'Say which forwarding to stop.', cors);
    const r = await nc.dropForward(reg.domain, id);
    if (!r.ok) return say(r.status === 404 ? 404 : 502, 'not_changed', r.status === 404 ? 'That forwarding isn’t there any more.' : 'It didn’t stop just now. Please try again.', cors);
    await said(site, principal, `Stopped a forwarding on ${reg.domain}`);
    return json({ data: { ok: true } }, 200, cors);
  }
  const host = String(b.host ?? '').trim().toLowerCase().replace(/^@$/, '');
  if (host && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) return say(422, 'validation', 'The name to forward is one word, like shop, or empty for the domain itself.', cors);
  let to = '';
  try { const u = new URL(String(b.to || '').trim()); if (u.protocol === 'https:' || u.protocol === 'http:') to = u.toString(); } catch { to = ''; }
  if (!to) return say(422, 'validation', 'Give the full address to send visitors to, starting with https://.', cors);
  const kind = b.kind === '302' ? '302' : 'redirect';
  const r = await nc.addForward(reg.domain, { host, forwardsTo: to, type: kind });
  if (!r.ok) return say(r.status === 409 ? 409 : 502, 'not_changed', r.status === 409 ? `${host ? host + '.' : ''}${reg.domain} already forwards somewhere. Stop that one first.` : 'The forwarding wasn’t set just now. Please try again.', cors);
  await said(site, principal, `Forwarded ${host ? host + '.' : ''}${reg.domain} to ${to}`);
  return json({ data: { ok: true, id: r.data?.id ?? null } }, 200, cors);
}

/* ═══ move a domain in ═══ */
// Round eight (L13 #2, L08 #4, 07 #1): a move-in is paid for when it starts. Its price is read first
// (none read, nothing starts), a client stays under the studio's limit, the move is written down
// before Name.com is asked, and Name.com gets an "only once" key, so a paid move is never forgotten
// and a retry is never a second payment.
export async function handleShopTransfer(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const b = await bodyOf(req);
  const domain = domainName(b.domain), code = String(b.auth_code || '').trim();
  if (!domain) return say(422, 'validation', 'Type the domain to move here, like yourbusiness.com.', cors);
  if (!code || code.length > 64) return say(422, 'validation', 'Type the code the company it is leaving gave you.', cors);
  const had = await registrationOf(site.id);
  if (had) return hasDomain(had, cors);
  const [pr, side] = await Promise.all([nc.pricing(domain, 1), spendSide(site, principal)]);
  if (side === null || side === 'unread') return sideSays(side, cors);
  const own = side.studio;
  const price = pr.ok ? centsOf(pr.data?.transferPrice) : null;
  if (price === null) return say(502, 'unread', 'We couldn’t read what the move costs just now, so nothing started. Please try again.', cors);
  if (pr.data?.premium) return say(409, 'premium', `${domain} is a premium name, with its own price. It can’t be moved here.`, cors);
  if (!side.isStudio) {
    const limit = await clientLimitOf(own), each = price + await markupOf(own);
    if (each > limit) return overLimit(each, limit, `Moving ${domain} here`, cors);
  }
  const by = principal.email || 'studio', at = nowIso(), sandbox = namecomSandbox();
  const placed: Registration = { registrar: 'namecom', domain, status: 'transfer_in', bought_at: at, sandbox, moved_in: true };
  const turn = await takeTurn(site.id, placed, by);
  if (!turn) return say(503, 'not_started', 'We couldn’t start the move just now, so nothing started. Please try again.', cors);
  if (!turn.mine) return hasDomain(turn.has, cors);
  // the key names this start: the code's fingerprint and when, so a move started again with a new code starts (the coordinator's review of PR 697)
  const r = await nc.transferIn({ domain, authCode: code, privacy: b.privacy !== false, idempotencyKey: `transfer:${site.id}:${domain}:${await shortHash(code)}:${at}` });
  if (!r.ok) {
    // no answer: it may have started. It stays written down; the Domain card asks Name.com how it stands.
    if (!ncRefused(r)) return say(502, 'unsure', `We couldn’t tell whether the move of ${domain} started: Name.com didn’t answer in time. Don’t start it again. Look at the Domain card in a few minutes.`, cors);
    await keepRegistration(site.id, null, by);
    return r.status === 402 ? say(402, 'payment', 'The studio’s Name.com account couldn’t pay for the move, so nothing started.', cors) : say(502, 'not_started', `The move didn’t start: ${r.error || 'Name.com said no'}.`, cors);
  }
  const cost = centsOf(r.data?.totalPaid) ?? price;
  if (!await keepRegistration(site.id, { ...placed, cost_cents: cost, order: r.data?.order ?? null }, by)) {
    const { tellPlatform } = await import('../ops/hosting_watch.ts');
    await tellPlatform(`A paid domain move wasn’t saved in full: ${domain}`, `<p>Name.com started moving <b>${domain}</b> in (order ${r.data?.order ?? 'unknown'}) for site ${site.id}. The site holds the move, but its order and cost couldn’t be added after three tries.</p>`).catch(() => false);
  }
  await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'create', summary: `Started moving ${domain} here from its old company`, principal, provenance: 'human' }).catch(() => {});
  await tellStudio(site, { isStudio: side.isStudio, who: String(principal.email || '') }, own, { kind: 'move', domain, years: 1, costCents: cost, at, sandbox });
  const st = String(r.data?.transfer?.status || 'pending');
  return json({ data: { ok: true, domain, status: st, words: TRANSFER_WORDS[st] || 'On its way.' } }, 200, cors);
}
export async function handleShopTransferCancel(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const reg = await registrationOf(site.id);
  if (!reg || reg.status !== 'transfer_in') return say(404, 'not_moving', 'No domain is moving here for this site.', cors);
  const r = await nc.cancelTransfer(reg.domain);
  if (!r.ok) {
    // a move the old company refused, or one that failed or was stopped elsewhere, has nothing left
    // at Name.com to stop: the site lets go of it, so the move can start again. Round eight: so does
    // one Name.com has never heard of (written down here before an answer that never came)
    const t = await nc.transfer(reg.domain);
    const gone = t.status === 404 && Date.now() - Date.parse(String(reg.bought_at || '')) > ORDER_SETTLES_MS;
    if (!gone && (!t.ok || !MOVE_OVER.has(String(t.data?.status || '')))) return say(409, 'not_stopped', 'The move can’t be stopped now. It may already be finishing.', cors);
  }
  await writeReservedJson(site.id, RESERVED_NAMES.domainRegistration, null, principal.email || 'studio');
  await said(site, principal, r.ok ? `Stopped moving ${reg.domain} here` : `Cleared the move of ${reg.domain}, which ended without arriving`);
  return json({ data: { ok: true } }, 200, cors);
}

/* ═══ the studio's own price on top ═══ */
// Round eight, L13 #2: the price on top is the studio's own business. A client asking is told only
// whether the shop is set up. The studio also sets the most a client may spend in one order on its
// account without it (CLIENT_LIMIT_CENTS until it does).
export async function handleShopPrice(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const studio = await studioOf(site);
  const mine = studioCaller(site, principal, studio);
  if (method === 'GET') return json({ data: { set_up: namecomConfigured(), sandbox: namecomSandbox(), ...(mine ? { markup_cents: await markupOf(studio), client_limit_cents: await clientLimitOf(studio) } : {}) } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  if (!mine) return say(403, 'studio_only', 'Only the studio sets its own price.', cors);
  const b = await bodyOf(req);
  const cur = await pricesOf(studio) || {};
  // builder item 996: read as every other amount is, and said in the same words; none is $0
  const m = b.markup_cents === undefined ? Number(cur.markup_cents ?? 0) : centsSent(b.markup_cents, 100000);
  if (m === undefined) return say(422, 'validation', amountSays(100000), cors);
  const lim = b.client_limit_cents === undefined ? await clientLimitOf(studio) : centsSent(b.client_limit_cents, 100000);
  if (lim === undefined) return say(422, 'validation', 'The most a client may spend on their own is from $0 to $1,000 an order.', cors);
  if (!await writeReservedJson(studio, RESERVED_NAMES.domainPrices, { markup_cents: m || 0, client_limit_cents: lim || 0 }, principal.email || 'studio')) return say(503, 'not_saved', 'That didn’t save just now. Please try again.', cors);
  return json({ data: { markup_cents: m || 0, client_limit_cents: lim || 0 } }, 200, cors);
}
