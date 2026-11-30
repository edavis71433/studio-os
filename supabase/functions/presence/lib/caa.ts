// ── Builder item 553: why a padlock is stuck, when the domain itself says ─────────────────
// A padlock stuck for a day was flagged with no reason (whole-product check of Nov 29 2026,
// going-live gap 8). One known cause can be read from the domain: a "who may issue
// certificates" record (CAA) left by the old host that doesn't name the host's issuer, Let's
// Encrypt, so it can never issue the padlock. The record applies at the name or, when the name
// has none, at the nearest parent that has one (the climb RFC 8659 sets out). The code used to
// note only when no such record exists (optimization/providers.ts) and never read what one says.

/** The issuers the `issue` records allow, from the resolver's answer data: `0 issue "letsencrypt.org"`.
 *  Wildcard (`issuewild`) and report (`iodef`) records don't decide a padlock for one name. Pure. */
export function caaIssuers(records: readonly string[]): string[] {
  const out: string[] = [];
  for (const r of records || []) {
    const m = /^\s*\d+\s+issue\s+"?([^"]*)"?\s*$/i.exec(String(r || ''));
    if (m) out.push(m[1].split(';')[0].trim().toLowerCase());
  }
  return out;
}

/** Pure: do these records keep Let's Encrypt from issuing? Only when there is at least one `issue`
 *  record and none names it. An empty `issue ";"` record forbids every issuer. */
export function caaBlocksLetsEncrypt(records: readonly string[]): boolean {
  const issuers = caaIssuers(records);
  return issuers.length > 0 && !issuers.includes('letsencrypt.org');
}

export type CaaLookup = (name: string) => Promise<string[] | null>;

/** The CAA records at one name: null when the lookup failed, [] when there are none. A name that is
 *  an alias answers with its target's records, as the issuer would see them. */
export const caaAt: CaaLookup = async (name) => {
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=CAA`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return null; }
    const j = await r.json();
    if (j.Status !== 0 && j.Status !== 3) return null;   // 0: answered; 3: no such name; anything else is a failure
    return (Array.isArray(j.Answer) ? j.Answer : []).filter((a: { type?: number }) => a && a.type === 257).map((a: { data?: unknown }) => String(a.data || ''));
  } catch { return null; }
};

/** One check asks each name once: www.bistro.com and bistro.com share the parent's answer. */
export function caaMemo(at: CaaLookup = caaAt): CaaLookup {
  const seen = new Map<string, Promise<string[] | null>>();
  return (name) => {
    const k = String(name || '').toLowerCase();
    if (!seen.has(k)) seen.set(k, at(k));
    return seen.get(k)!;
  };
}

export interface CaaBlock { at: string; issuers: string[] }
/** The record that keeps the padlock off this name, or null when none does or nothing could be
 *  read. It climbs from the name to its parents, and the first name with records decides. */
export async function caaBlock(domain: string, at: CaaLookup = caaAt): Promise<CaaBlock | null> {
  const labels = String(domain || '').toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  for (let i = 0; i < labels.length - 1; i++) {
    const name = labels.slice(i).join('.');
    const recs = await at(name);
    if (recs === null) return null;   // couldn't ask: say nothing rather than guess
    if (recs.length) return caaBlocksLetsEncrypt(recs) ? { at: name, issuers: caaIssuers(recs).filter(Boolean) } : null;
  }
  return null;
}

/** Pure: the sentence the studio reads on the Domains page and on Home when a record is the cause. */
export function caaWords(b: CaaBlock, company: string | null | undefined): string {
  const who = b.issuers.length ? `only ${b.issuers.join(' and ')}` : 'no one';
  return `A record at ${b.at} lets ${who} issue its padlock. Ask ${company || 'whoever keeps its records'} to allow Let’s Encrypt.`;
}
