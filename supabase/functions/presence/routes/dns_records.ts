// ── The records screen: a domain whose records the studio runs (builder item 550) ──
// Eric asked in July for a one stop shop. The part that runs a domain's records from the studio's
// side (platform/managed_dns.ts: Route 53 behind the studio's own nameservers) was written and left
// with no screen. For a domain whose records the studio runs, the Domain sheet now lists every
// record and adds, changes and removes them; it is how far builder item 519's bought domains go too.
// The rules managed_dns.ts keeps still hold: email records and the ones that keep the website
// answering ask first (protectedClass), two SPF records are merged, never stacked, and the zone's
// own plumbing (its NS and SOA) is never shown or touched. Each change is written to the domain's
// desired records and their history (the drift watch reads them) and to the site's own history.
// A domain the studio doesn't run keeps today's read-only words, and nothing here is on until the
// studio's records service is (dnsWriteActive).
//   GET  /foundations/records   → { runs: true, domain, records } or { runs: false, why, domain }
//   POST /foundations/records   { action: 'add' | 'change' | 'remove', record, was?, confirm? }
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { findHostedZone, listRrsets } from '../lib/route53.ts';
import { bareDomain, explainRecord, validateRecord } from '../platform/dns.ts';
import type { DnsRecord, RecordType } from '../platform/dns.ts';
import { applyRecords, removeRecord, dnsWriteActive, rrsetsToRecords, protectedClass, mergeDesired, sameRecord } from '../platform/managed_dns.ts';
import type { ProtectedClass } from '../platform/managed_dns.ts';
import { nc, namecomConfigured } from '../lib/registrar_namecom.ts';   // builder item 519
import type { NcRecord } from '../lib/registrar_namecom.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const TYPES: RecordType[] = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA'];
// builder item 519: a domain kept at Name.com can point its root at a name (ANAME) and has no CAA there
const NAMECOM_TYPES = ['A', 'AAAA', 'ANAME', 'CNAME', 'MX', 'TXT', 'SRV'];
const plain = (h: unknown): string => String(h ?? '').trim().toLowerCase().replace(/\.$/, '');

/** What a guarded record keeps working, said before it is changed. */
export const GUARD_WORDS: Record<ProtectedClass, string> = {
  mx: 'This record delivers the domain’s email. Changed wrongly, email stops arriving.',
  spf: 'This record says who may send email as the domain. Changed wrongly, its email goes to spam.',
  dkim: 'This record signs the domain’s email. Changed wrongly, its email goes to spam.',
  dmarc: 'This record tells inboxes what to do with fakes of the domain’s email.',
  site: 'This record keeps the website answering at its address. Changed wrongly, the site goes offline.',
};

/** Pure: a record as typed in the screen, made whole for this domain. "@" or a blank name is the
 *  domain itself, a short name ("www") sits under it, and a full name must be in it. A time to
 *  keep is 1 minute to a day (an hour when none is given). Null when it can't be one. */
export function recordFromForm(raw: unknown, domain: string, at: 'route53' | 'namecom' = 'route53'): DnsRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type = String(r.type || '').trim().toUpperCase() as RecordType;
  if (!(at === 'namecom' ? NAMECOM_TYPES : TYPES).includes(type)) return null;
  const typed = plain(r.name);
  const name = !typed || typed === '@' ? domain : typed === domain || typed.endsWith('.' + domain) ? typed : `${typed}.${domain}`;
  const value = String(r.value ?? '').trim();
  if (!value || value.length > 2048) return null;
  const ttlIn = Number(r.ttl);
  const ttl = Number.isFinite(ttlIn) && ttlIn > 0 ? Math.min(86400, Math.max(at === 'namecom' ? 300 : 60, Math.round(ttlIn))) : 3600;   // Name.com keeps 5 minutes at least
  const out: DnsRecord = { type, name, value: type === 'CNAME' || (type as string) === 'ANAME' ? plain(value) : value, ttl };
  if (type === 'MX') { const p = Number(r.priority); out.priority = Number.isFinite(p) && p >= 0 && p <= 65535 ? Math.round(p) : 10; out.value = plain(value); }
  return out;
}

/** Does the studio run this site's domain's records? Off, not here, or the zone to use. */
type Run = { runs: true; domain: string; at: 'route53'; zoneId: string } | { runs: true; domain: string; at: 'namecom' } | { runs: false; why: 'no_domain' | 'off' | 'not_here' | 'unchecked'; domain: string | null };
async function recordsRun(site: SiteRow): Promise<Run> {
  // builder item 519: a domain bought or moved in here keeps its records at Name.com, while its
  // nameservers are still Name.com's (moved to another company's, its records are kept there)
  const { registrationOf } = await import('./domain_shop.ts');
  const reg = await registrationOf(site.id).catch(() => null);
  if (reg && reg.status === 'active' && namecomConfigured()) {
    const d = await nc.get(reg.domain);
    if (!d.ok) return { runs: false, why: 'unchecked', domain: reg.domain };
    const ns = (d.data?.nameservers || []).map((n) => plain(n));
    if (!ns.length || ns.every((n) => n.endsWith('.name.com'))) return { runs: true, domain: reg.domain, at: 'namecom' };
    return { runs: false, why: 'not_here', domain: reg.domain };
  }
  let custom = site.custom_domain || null;
  if (!custom) {
    const c = await svc(`presence_monitor_connections?site_id=eq.${site.id}&status=eq.verified&select=domain&limit=1`).catch(() => null);
    custom = (c && Array.isArray(c.json) && c.json[0]?.domain) || null;
  }
  const domain = custom ? bareDomain(String(custom)) : null;
  if (!domain) return { runs: false, why: 'no_domain', domain: null };
  if (!dnsWriteActive()) return { runs: false, why: 'off', domain };
  const z = await findHostedZone(domain).catch(() => ({ ok: false, zone: null }));
  if (!z.ok) return { runs: false, why: 'unchecked', domain };
  if (!z.zone) return { runs: false, why: 'not_here', domain };
  return { runs: true, domain, at: 'route53', zoneId: z.zone.id };
}

/* ── builder item 519: the same records at Name.com ── */
const hostOf = (name: string, domain: string) => (name === domain ? '' : name.slice(0, -(domain.length + 1)));
// Name.com keeps an SRV's priority in its own field and the rest, "weight port target", as its
// answer; the screen reads and types all four together, "priority weight port target"
const fromNamecom = (r: NcRecord, domain: string): DnsRecord & { id?: number } => {
  const type = String(r.type).toUpperCase() as RecordType, answer = String(r.answer || '').replace(/\.$/, '');
  return { id: r.id, type, name: r.host ? `${plain(r.host)}.${domain}` : domain, value: type === 'SRV' ? `${r.priority ?? 0} ${answer}` : answer, ttl: r.ttl, ...(r.priority !== undefined && type !== 'SRV' ? { priority: r.priority } : {}) };
};
const toNamecom = (r: DnsRecord, domain: string): Omit<NcRecord, 'id'> => {
  const base = { host: hostOf(r.name, domain), type: r.type as string, ttl: Math.max(300, r.ttl || 3600) };
  if (r.type === 'SRV') { const [p, ...rest] = r.value.trim().split(/\s+/); return { ...base, answer: rest.join(' '), priority: Number(p) || 0 }; }
  return { ...base, answer: r.value, ...(r.type === 'MX' ? { priority: r.priority ?? 10 } : {}) };
};
const sameAt = (a: DnsRecord, b: DnsRecord) => a.type === b.type && plain(a.name) === plain(b.name) && plain(a.value) === plain(b.value) && (a.type !== 'MX' || (a.priority ?? 10) === (b.priority ?? 10));
/** The website's own records ask first wherever they are kept: a root ANAME is one of them. */
const guardOf = (r: DnsRecord, domain: string) => protectedClass((r.type as string) === 'ANAME' ? { ...r, type: 'A' } : r, domain);

/** Pure: the zone's own plumbing, which the screen never shows or touches. */
const plumbing = (r: DnsRecord, domain: string): boolean => r.type === 'NS' && plain(r.name) === domain;

export async function handleRecordsGet(site: SiteRow, cors: Record<string, string>): Promise<Response> {
  const r = await recordsRun(site);
  if (!r.runs) return json({ data: { runs: false, why: r.why, domain: r.domain } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  if (r.at === 'namecom') {
    const got = await nc.records(r.domain);
    if (!got.ok) return json({ data: { runs: true, at: 'namecom', domain: r.domain, records: null, message: 'We couldn’t read the records just now. Please try again in a moment.' } }, 200, { ...cors, 'Cache-Control': 'no-store' });
    const records = (got.data?.records || []).map((x) => fromNamecom(x, r.domain)).filter((x) => !plumbing(x, r.domain))
      .map((x) => ({ type: x.type, name: x.name, value: x.value, ttl: x.ttl, ...(x.priority !== undefined ? { priority: x.priority } : {}), plain: (x.type as string) === 'ANAME' ? `Points ${x.name} at ${x.value}, the way a CNAME does for other names.` : explainRecord(x), guarded: guardOf(x, r.domain) }));
    return json({ data: { runs: true, at: 'namecom', domain: r.domain, records } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  const live = await listRrsets(r.zoneId);
  if (!live.ok) return json({ data: { runs: true, domain: r.domain, records: null, message: 'We couldn’t read the records just now. Please try again in a moment.' } }, 200, { ...cors, 'Cache-Control': 'no-store' });
  const records = rrsetsToRecords(live.rrsets)
    .filter((x) => !plumbing(x, r.domain))
    .map((x) => ({ ...x, name: plain(x.name), plain: explainRecord(x), guarded: protectedClass(x, r.domain) }));
  return json({ data: { runs: true, domain: r.domain, records } }, 200, { ...cors, 'Cache-Control': 'no-store' });
}

const refuse = (status: number, error: string, message: string, cors: Record<string, string>, more: Record<string, unknown> = {}) => json({ error, message, ...more }, status, cors);

export async function handleRecordsWrite(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { return refuse(400, 'bad_json', 'That didn’t read right, so nothing was changed.', cors); }
  const action = String(b.action || '');
  if (!['add', 'change', 'remove'].includes(action)) return refuse(422, 'validation', 'Say whether to add, change or remove a record.', cors);
  const run = await recordsRun(site);
  if (!run.runs) {
    return refuse(409, 'not_run_here', run.why === 'off' || run.why === 'not_here'
      ? 'This domain’s records are kept at its own domain company, so they are changed there.'
      : run.why === 'unchecked' ? 'We couldn’t check where this domain’s records are kept just now, so nothing was changed. Please try again.'
      : 'Connect a domain first.', cors);
  }
  const { domain } = run;
  const rec = recordFromForm(b.record, domain, run.at);
  const was = action === 'change' ? recordFromForm(b.was, domain, run.at) : null;
  if (!rec || (action === 'change' && !was)) return refuse(422, 'validation', 'Fill in the record’s type, name and value.', cors);
  for (const x of [rec, ...(was ? [was] : [])]) {
    if (!(x.name === domain || x.name.endsWith('.' + domain))) return refuse(422, 'validation', `A record here has to be on ${domain}.`, cors);
    if (plumbing(x, domain)) return refuse(422, 'validation', 'The domain’s own nameserver records are kept by Studio OS.', cors);
    if (action !== 'remove') {
      const v = (x.type as string) === 'ANAME' ? { ok: /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(x.value), problem: 'An ANAME record points at a name, like site.example.com.' } : validateRecord(x);
      if (!v.ok) return refuse(422, 'validation', v.problem || 'That record isn’t one that can be saved.', cors);
    }
  }
  // friction in proportion to what breaks: email and the website's own records ask first
  const guarded = guardOf(rec, domain) || (was ? guardOf(was, domain) : null);
  if (guarded && b.confirm !== true) return refuse(409, 'confirm', GUARD_WORDS[guarded], cors, { guarded });
  const comment = `Studio OS records screen: ${action} ${rec.type} ${rec.name}`.slice(0, 120);
  const said = action === 'add' ? 'Added' : action === 'change' ? 'Changed' : 'Removed';
  if (run.at === 'namecom') {
    // builder item 519: Name.com keeps each record by its number; the one meant is found by what it says
    const list = await nc.records(domain);
    if (!list.ok) return refuse(502, 'write_failed', 'The records couldn’t be read just now, so nothing changed. Please try again.', cors);
    const live = (list.data?.records || []).map((x) => fromNamecom(x, domain));
    const target = action === 'remove' ? rec : was;
    const found = target ? live.find((x) => sameAt(x, target)) : null;
    if (target && !found?.id) return refuse(404, 'not_found', 'That record isn’t there any more.', cors);
    const w = action === 'remove' ? await nc.dropRecord(domain, found!.id!) : action === 'change' ? await nc.putRecord(domain, found!.id!, toNamecom(rec, domain)) : await nc.addRecord(domain, toNamecom(rec, domain));
    if (!w.ok) return refuse(502, 'write_failed', 'The record couldn’t be saved just now, so nothing changed. Please try again.', cors);
    await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'update', summary: `${said} the ${rec.type} record for ${rec.name}`, principal, provenance: 'human', fields: ['dns_records'] }).catch(() => {});
    return json({ data: { ok: true, action, record: rec } }, 200, cors);
  }
  const zoneId = run.zoneId;
  let applied: DnsRecord[] = [], removed: DnsRecord[] = [];
  if (action === 'remove') {
    const r = await removeRecord(zoneId, rec, comment);
    if (!r.ok) return refuse(502, 'write_failed', 'The record couldn’t be removed just now, so nothing changed. Please try again.', cors);
    if (!r.removed) return refuse(404, 'not_found', 'That record isn’t there any more.', cors);
    removed = [rec];
  } else {
    if (was) {
      const r = await removeRecord(zoneId, was, comment);
      if (!r.ok) return refuse(502, 'write_failed', 'The record couldn’t be changed just now, so nothing changed. Please try again.', cors);
      if (r.removed) removed = [was];
    }
    const a = await applyRecords(zoneId, [rec], comment);
    if (!a.ok) {
      // a change whose new value didn't go in puts the old one back, so the domain is never left without it
      if (removed.length) await applyRecords(zoneId, removed, `${comment} (put back)`).catch(() => null);
      return refuse(502, 'write_failed', 'The record couldn’t be saved just now, so nothing changed. Please try again.', cors);
    }
    applied = [rec];
  }
  // write-through: the desired records (the drift watch reads them), their history, and the site's own
  const zQ = await svc(`presence_dns_zones?site_id=eq.${site.id}&select=records&limit=1`).catch(() => null);
  const before = (zQ && Array.isArray(zQ.json) && zQ.json[0]?.records) || [];
  const kept = (before as Array<DnsRecord & { source?: string }>).filter((x) => !removed.some((r) => sameRecord(x, r)));
  const desired = applied.length ? mergeDesired(kept, applied, 'studio') : kept;
  await svc('presence_dns_zones?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: site.id, domain, records: desired }) }).catch(() => null);
  await svc('presence_dns_zone_history', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ site_id: site.id, records: desired, note: comment }) }).catch(() => null);
  await writeChangeEvent({ siteId: site.id, entityType: 'domain', entityId: null, action: 'update', summary: `${said} the ${rec.type} record for ${rec.name}`, principal, provenance: 'human', fields: ['dns_records'] }).catch(() => {});
  return json({ data: { ok: true, action, record: rec } }, 200, cors);
}
