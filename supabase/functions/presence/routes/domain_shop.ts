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
import { readReservedJson, writeReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { getSite } from '../lib/netlify.ts';
import { NETLIFY_APEX_IP } from '../platform/dns.ts';
import { connectTarget, hostingNameReady } from '../lib/hosting_name.ts';
import { nc, namecomConfigured, namecomSandbox, centsOf, domainName, ownerContact } from '../lib/registrar_namecom.ts';
import type { NcRecord } from '../lib/registrar_namecom.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

export interface Registration { registrar: 'namecom'; domain: string; status: 'active' | 'transfer_in'; bought_at: string; years?: number; cost_cents?: number; price_cents?: number; order?: number | null; sandbox?: boolean; moved_in?: boolean }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nowIso = () => new Date().toISOString();
const say = (status: number, error: string, message: string, cors: Record<string, string>, more: Record<string, unknown> = {}) => json({ error, message, ...more }, status, cors);
const NOT_SET_UP = 'Buying and keeping domains here needs the studio’s Name.com account first. Your studio sets it up once.';
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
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
/** The studio's own price on top of a domain's cost, a year, in cents. */
export async function markupOf(studioSiteId: string): Promise<number> {
  const p = await readReservedJson(studioSiteId, RESERVED_NAMES.domainPrices).catch(() => null) as { markup_cents?: number } | null;
  const m = Number(p?.markup_cents);
  return Number.isFinite(m) && m > 0 ? Math.min(100000, Math.round(m)) : 0;
}
/** The studio sees what Name.com charges; a client sees the studio's price alone. */
const studioCaller = (site: SiteRow, principal: Principal, studio: string) => studio === site.id || principal.scope?.site_id === site.id;

/* ═══ search ═══ */
export async function handleShopSearch(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const q = String(new URL(req.url).searchParams.get('q') || '').trim().toLowerCase().slice(0, 63);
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
export async function handleShopBuy(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const b = await bodyOf(req);
  const domain = domainName(b.domain);
  if (!domain) return say(422, 'validation', 'That isn’t a domain name. Pick one from the list.', cors);
  const years = Math.min(10, Math.max(1, Math.round(Number(b.years) || 1)));
  const { contact, missing } = ownerContact(b.owner);
  if (missing.length) return say(422, 'owner_missing', `The domain is registered to its owner. Fill in their ${listWords(missing)}.`, cors, { missing });
  const had = await registrationOf(site.id);
  if (had) return say(409, 'has_domain', `This site already has a domain kept here: ${had.domain}.`, cors);
  // the price as it stands now: nothing is bought at a price that wasn't the one shown
  const [ck, own] = await Promise.all([nc.check([domain]), studioOf(site)]);
  const row = (ck.data?.results || []).find((r) => String(r.domainName || '').toLowerCase() === domain);
  if (!ck.ok) return say(502, 'unread', 'We couldn’t check the price just now, so nothing was bought. Please try again.', cors);
  if (!row || !row.purchasable) return say(409, 'taken', `${domain} isn’t available to buy.`, cors);
  if (row.premium) return say(409, 'premium', `${domain} is a premium name, with its own price. It isn’t offered here.`, cors);
  const cost = centsOf(row.purchasePrice) ?? 0, markup = await markupOf(own);
  if (b.expect_cents !== undefined && Number(b.expect_cents) !== cost + markup) {
    return say(409, 'price_changed', `The price changed since you looked: it is ${money(cost + markup)} a year now. Look again before buying.`, cors, { price_cents: cost + markup });
  }
  const bought = await nc.buy({ domain, years, privacy: b.privacy !== false, registrant: contact, idempotencyKey: `${site.id}:${domain}` });
  if (!bought.ok) {
    return bought.status === 402
      ? say(402, 'payment', 'The studio’s Name.com account couldn’t pay for it, so nothing was bought.', cors)
      : say(502, 'not_bought', `${domain} wasn’t bought: ${bought.error || 'Name.com said no'}. Nothing was charged.`, cors);
  }
  const at = nowIso(), expires = bought.data?.domain?.expireDate || null;
  const paid = centsOf(bought.data?.totalPaid);
  const reg: Registration = { registrar: 'namecom', domain, status: 'active', bought_at: at, years, cost_cents: paid ?? cost * years, price_cents: (cost + markup) * years, order: bought.data?.order ?? null, sandbox: namecomSandbox() };
  await writeReservedJson(site.id, RESERVED_NAMES.domainRegistration, reg, principal.email || 'studio');
  await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ domain_registrar: 'Name.com', domain_expires_at: expires, domain_renews: 'yes', domain_dns_host: 'Name.com' }) }).catch(() => null);
  await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'create', summary: `Bought ${domain} at Name.com for ${years} year${years === 1 ? '' : 's'}${reg.sandbox ? ' (sandbox, nothing charged)' : ''}`, principal, provenance: 'human' }).catch(() => {});
  const connected = b.connect === false ? null : await connectBought(site, domain, principal, cors);
  return json({ data: { domain, bought: true, years, expires_at: expires, price_cents: reg.price_cents, sandbox: reg.sandbox, connected } }, 200, cors);
}

/** A bought domain is attached the way the Domain sheet attaches one, which also holds the site's
 *  name on the studio's domain (builder item 550), and says nothing about records to add. Then its
 *  own records point at the site: the root and www, at that name once it is ready, else at the host. */
export async function connectBought(site: SiteRow, domain: string, principal: Principal, cors: Record<string, string>): Promise<{ ok: boolean; why?: string }> {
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
export async function handleShopMine(site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await registrationOf(site.id);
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
  if (arrived) await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ domain_registrar: 'Name.com', ...(d.ok && d.data ? { domain_expires_at: d.data.expireDate || null, domain_renews: d.data.autorenewEnabled ? 'yes' : 'no' } : {}) }) }).catch(() => null);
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
  if (patch.autorenewEnabled !== undefined) await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ domain_renews: patch.autorenewEnabled ? 'yes' : 'no' }) }).catch(() => null);
  const words = [patch.autorenewEnabled !== undefined ? `auto-renew ${patch.autorenewEnabled ? 'on' : 'off'}` : '', patch.privacyEnabled !== undefined ? `privacy ${patch.privacyEnabled ? 'on' : 'off'}` : '', patch.locked !== undefined ? `transfer lock ${patch.locked ? 'on' : 'off'}` : ''].filter(Boolean);
  await said(site, principal, `Turned ${listWords(words)} for ${reg.domain}`);
  return json({ data: { ok: true, autorenew: !!r.data?.autorenewEnabled, privacy: !!r.data?.privacyEnabled, locked: !!r.data?.locked } }, 200, cors);
}

export async function handleShopRenew(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const reg = await mineOrSay(site, cors); if (reg instanceof Response) return reg;
  const years = Math.min(10, Math.max(1, Math.round(Number((await bodyOf(req)).years) || 1)));
  const r = await nc.renew(reg.domain, years);
  if (!r.ok) return r.status === 402 ? say(402, 'payment', 'The studio’s Name.com account couldn’t pay for the renewal, so nothing changed.', cors) : say(502, 'not_renewed', `It wasn’t renewed: ${r.error || 'Name.com said no'}.`, cors);
  const expires = r.data?.domain?.expireDate || null;
  if (expires) await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ domain_expires_at: expires }) }).catch(() => null);
  await said(site, principal, `Renewed ${reg.domain} for ${years} year${years === 1 ? '' : 's'}`);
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
export async function handleShopTransfer(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!namecomConfigured()) return say(503, 'not_set_up', NOT_SET_UP, cors);
  const b = await bodyOf(req);
  const domain = domainName(b.domain), code = String(b.auth_code || '').trim();
  if (!domain) return say(422, 'validation', 'Type the domain to move here, like yourbusiness.com.', cors);
  if (!code || code.length > 64) return say(422, 'validation', 'Type the code the company it is leaving gave you.', cors);
  const had = await registrationOf(site.id);
  if (had) return say(409, 'has_domain', `This site already has a domain kept here: ${had.domain}.`, cors);
  const r = await nc.transferIn({ domain, authCode: code, privacy: b.privacy !== false });
  if (!r.ok) return r.status === 402 ? say(402, 'payment', 'The studio’s Name.com account couldn’t pay for the move, so nothing started.', cors) : say(502, 'not_started', `The move didn’t start: ${r.error || 'Name.com said no'}.`, cors);
  await writeReservedJson(site.id, RESERVED_NAMES.domainRegistration, { registrar: 'namecom', domain, status: 'transfer_in', bought_at: nowIso(), cost_cents: centsOf(r.data?.totalPaid) ?? undefined, order: r.data?.order ?? null, sandbox: namecomSandbox(), moved_in: true } as Registration, principal.email || 'studio');
  await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'create', summary: `Started moving ${domain} here from its old company`, principal, provenance: 'human' }).catch(() => {});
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
    // at Name.com to stop: the site lets go of it, so the move can start again
    const t = await nc.transfer(reg.domain);
    if (!t.ok || !MOVE_OVER.has(String(t.data?.status || ''))) return say(409, 'not_stopped', 'The move can’t be stopped now. It may already be finishing.', cors);
  }
  await writeReservedJson(site.id, RESERVED_NAMES.domainRegistration, null, principal.email || 'studio');
  await said(site, principal, r.ok ? `Stopped moving ${reg.domain} here` : `Cleared the move of ${reg.domain}, which ended without arriving`);
  return json({ data: { ok: true } }, 200, cors);
}

/* ═══ the studio's own price on top ═══ */
export async function handleShopPrice(req: Request, method: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const studio = await studioOf(site);
  if (method === 'GET') return json({ data: { markup_cents: await markupOf(studio), set_up: namecomConfigured(), sandbox: namecomSandbox() } }, 200, cors);
  if (!studioCaller(site, principal, studio)) return say(403, 'studio_only', 'Only the studio sets its own price.', cors);
  const m = Math.round(Number((await bodyOf(req)).markup_cents));
  if (!Number.isFinite(m) || m < 0 || m > 100000) return say(422, 'validation', 'Your price on top is from $0 to $1,000 a year.', cors);
  await writeReservedJson(studio, RESERVED_NAMES.domainPrices, { markup_cents: m }, principal.email || 'studio');
  return json({ data: { markup_cents: m } }, 200, cors);
}
