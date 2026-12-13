// ── Name.com: the company that sells and keeps domains for studios (builder item 519) ──────────
// Eric, Nov 30: "i want them to buy domains, look at records ect....everything you can do in
// namescheap." The seller is Name.com's reseller service, its CORE API (/core/v1). It sells and
// renews domains and keeps their records, privacy, forwarding and transfers. It answers calls
// from anywhere: Namecheap's API only answers whitelisted IPv4 addresses, which a hosted function
// doesn't have. And it has a sandbox that buys nothing, which is where this starts.
//
// Domains are bought on the studio's Name.com account, with the client's business as the
// registered owner, so the domain is theirs and the studio looks after it. Off until
// NAMECOM_USERNAME and NAMECOM_TOKEN are set (Eric's step). NAMECOM_API picks the place:
// the sandbox (https://api.dev.name.com, the default, where the username ends in "-test") or,
// only when it says so, production (https://api.name.com). No other address is ever called.

export const NAMECOM_SANDBOX = 'https://api.dev.name.com';
export const NAMECOM_PRODUCTION = 'https://api.name.com';
const ncUser = () => (Deno.env.get('NAMECOM_USERNAME') || '').trim();
const ncToken = () => (Deno.env.get('NAMECOM_TOKEN') || '').trim();

/** Where calls go: the sandbox unless NAMECOM_API names production exactly. */
export function namecomBase(): string {
  return (Deno.env.get('NAMECOM_API') || '').trim().replace(/\/+$/, '') === NAMECOM_PRODUCTION ? NAMECOM_PRODUCTION : NAMECOM_SANDBOX;
}
export const namecomSandbox = (): boolean => namecomBase() === NAMECOM_SANDBOX;
export function namecomConfigured(): boolean { return !!(ncUser() && ncToken()); }

export interface NcResult<T = Record<string, unknown>> { ok: boolean; status: number; data: T | null; error?: string }

/** Round eight, L08 #4: every call to Name.com waits 15 seconds at most. A call that runs out of
 *  time answers status 0, like one that never reached it: the caller can't know whether Name.com
 *  took an order, and says so (routes/domain_shop.ts). */
export const NAMECOM_WAIT_MS = 15_000;

/** Did Name.com surely say no? A 4xx is its answer. Status 0 (no answer, or out of time) and a 5xx
 *  leave it unknown whether an order went through. */
export const ncRefused = (r: { ok: boolean; status: number }) => !r.ok && r.status >= 400 && r.status < 500;

/** One call to Name.com. JSON in and out, HTTP Basic with the username and token. Never throws. */
export async function ncCall<T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<NcResult<T>> {
  if (!namecomConfigured()) return { ok: false, status: 0, data: null, error: 'not_configured' };
  try {
    const r = await fetch(namecomBase() + path, {
      method,
      headers: { Authorization: 'Basic ' + btoa(`${ncUser()}:${ncToken()}`), Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(NAMECOM_WAIT_MS),
    });
    const text = await r.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!r.ok) {
      const m = data && typeof data === 'object' ? String((data as { message?: unknown }).message || '') : '';
      return { ok: false, status: r.status, data: null, error: m || `name.com answered ${r.status}` };
    }
    return { ok: true, status: r.status, data: data as T };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: `couldn’t reach name.com: ${(e as Error)?.message || 'network'}` };
  }
}

/* ── pure: what the studio shows and sends ── */

/** Dollars from Name.com to whole cents. Null when it isn't a price. */
export function centsOf(dollars: unknown): number | null {
  const n = Number(dollars);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** A plain, bare domain name, or '' when it isn't one. */
export function domainName(raw: unknown): string {
  const d = String(raw ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, '').replace(/\.$/, '');
  return /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d) ? d : '';
}

export interface NcContact { firstName: string; lastName: string; companyName?: string; address1: string; address2?: string; city: string; state: string; zip: string; country: string; email: string; phone: string }
const CONTACT_FIELDS: Array<[keyof NcContact, string]> = [['firstName', 'first name'], ['lastName', 'last name'], ['address1', 'street address'], ['city', 'town or city'], ['state', 'state'], ['zip', 'ZIP code'], ['country', 'country'], ['email', 'email'], ['phone', 'phone number']];

/** A phone number as Name.com wants it (+15551234567). A ten-digit number is taken as American. */
export function e164(raw: unknown): string {
  const t = String(raw ?? '').trim();
  const digits = t.replace(/\D/g, '');
  if (t.startsWith('+')) return /^\+[1-9]\d{7,14}$/.test('+' + digits) ? '+' + digits : '';
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  return '';
}

/** The registered owner's details from what was typed, made whole, and what is still missing, in words. */
export function ownerContact(raw: unknown): { contact: NcContact; missing: string[] } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = (k: string, n = 120) => String(r[k] ?? '').trim().slice(0, n);
  const contact: NcContact = {
    firstName: s('firstName', 60), lastName: s('lastName', 60), address1: s('address1'), city: s('city', 80), state: s('state', 60),
    // round eight, review L08 #14: the whole of what was typed; "United States" cut to "UN" passed as a country
    zip: s('zip', 20), country: (s('country', 60) || 'US').toUpperCase(), email: s('email', 160).toLowerCase(), phone: e164(r.phone),
  };
  const company = s('companyName'), address2 = s('address2');
  if (company) contact.companyName = company;
  if (address2) contact.address2 = address2;
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) contact.email = '';
  if (!/^[A-Z]{2}$/.test(contact.country)) contact.country = '';
  return { contact, missing: CONTACT_FIELDS.filter(([k]) => !String(contact[k] || '').trim()).map(([, w]) => w) };
}

/* ── the calls the studio makes, each named for what it does ── */
const enc = encodeURIComponent;
export const nc = {
  search: (keyword: string) => ncCall<{ results?: NcSearchResult[] }>('POST', '/core/v1/domains:search', { keyword, timeout: 5000 }),
  check: (names: string[]) => ncCall<{ results?: NcSearchResult[] }>('POST', '/core/v1/domains:checkAvailability', { domainNames: names.slice(0, 50) }),
  buy: (o: { domain: string; years: number; privacy: boolean; registrant: NcContact; idempotencyKey: string }) => ncCall<{ domain?: NcDomain; order?: number; totalPaid?: number }>('POST', '/core/v1/domains',
    { domain: { domainName: o.domain, privacyEnabled: o.privacy, contacts: { registrant: o.registrant } }, years: o.years }, { 'X-Idempotency-Key': o.idempotencyKey }),
  get: (d: string) => ncCall<NcDomain>('GET', `/core/v1/domains/${enc(d)}`),
  update: (d: string, patch: { autorenewEnabled?: boolean; privacyEnabled?: boolean; locked?: boolean }) => ncCall<NcDomain>('PATCH', `/core/v1/domains/${enc(d)}`, patch),
  // Round eight, L08 #4 and L13 #2: a renewal and a move-in carry an "only once" key, as a purchase
  // does, so one sent twice (a retry after a slow answer, two presses) is one order at Name.com
  renew: (d: string, years: number, idempotencyKey: string) => ncCall<{ domain?: NcDomain; order?: number; totalPaid?: number }>('POST', `/core/v1/domains/${enc(d)}:renew`, { years }, { 'X-Idempotency-Key': idempotencyKey }),
  pricing: (d: string, years = 1) => ncCall<{ premium?: boolean; purchasePrice?: number | null; renewalPrice?: number | null; transferPrice?: number | null }>('GET', `/core/v1/domains/${enc(d)}:getPricing?years=${years}`),
  setContacts: (d: string, registrant: NcContact) => ncCall<NcDomain>('POST', `/core/v1/domains/${enc(d)}:setContacts`, { contacts: { registrant } }),
  setNameservers: (d: string, nameservers: string[]) => ncCall<NcDomain>('POST', `/core/v1/domains/${enc(d)}:setNameservers`, { nameservers }),
  authCode: (d: string) => ncCall<{ authCode?: string }>('GET', `/core/v1/domains/${enc(d)}:getAuthCode`),
  records: (d: string) => ncCall<{ records?: NcRecord[] }>('GET', `/core/v1/domains/${enc(d)}/records?perPage=500`),
  addRecord: (d: string, r: Omit<NcRecord, 'id'>) => ncCall<NcRecord>('POST', `/core/v1/domains/${enc(d)}/records`, r),
  putRecord: (d: string, id: number, r: Omit<NcRecord, 'id'>) => ncCall<NcRecord>('PUT', `/core/v1/domains/${enc(d)}/records/${id}`, r),
  dropRecord: (d: string, id: number) => ncCall('DELETE', `/core/v1/domains/${enc(d)}/records/${id}`),
  forwards: (d: string) => ncCall<{ urlForwarding?: NcForward[]; urlforwarding?: NcForward[] }>('GET', `/core/v1/urlforwarding/${enc(d)}`),
  addForward: (d: string, f: { host: string; forwardsTo: string; type: 'redirect' | '302' | 'masked' }) => ncCall<NcForward>('POST', `/core/v1/domains/${enc(d)}/url/forwarding`, f),
  dropForward: (d: string, id: number) => ncCall('DELETE', `/core/v1/urlforwarding/${enc(d)}/${id}`),
  transferIn: (o: { domain: string; authCode: string; privacy: boolean; idempotencyKey: string }) => ncCall<{ order?: number; totalPaid?: number; transfer?: { domainName: string; status: string } }>('POST', '/core/v1/transfers', { domainName: o.domain, authCode: o.authCode, privacyEnabled: o.privacy }, { 'X-Idempotency-Key': o.idempotencyKey }),
  transfer: (d: string) => ncCall<{ domainName?: string; status?: string }>('GET', `/core/v1/transfers/${enc(d)}`),
  cancelTransfer: (d: string) => ncCall('POST', `/core/v1/transfers/${enc(d)}:cancel`, {}),
};
export interface NcSearchResult { domainName: string; sld?: string; tld?: string; purchasable?: boolean; purchaseType?: string; purchasePrice?: number; renewalPrice?: number; premium?: boolean; reason?: string }
export interface NcDomain { domainName: string; createDate?: string; expireDate?: string; autorenewEnabled?: boolean; locked?: boolean; privacyEnabled?: boolean; nameservers?: string[]; renewalPrice?: number; contacts?: Record<string, Partial<NcContact>> }
export interface NcRecord { id?: number; host: string; type: string; answer: string; ttl?: number; priority?: number }
export interface NcForward { id: number; domainName?: string; host: string; forwardsTo: string; type: string }
