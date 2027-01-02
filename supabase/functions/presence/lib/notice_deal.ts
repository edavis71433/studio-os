// ── Which deal one of the studio's own lines is about (sales item 482) ───────
// A line in Needs you opened the whole Pipeline and was headed by its own words, where every other row carries the
// customer's name, unless noticeHrefFor (routes/workspace.ts) happened to know its kind. Most lines say their deal in
// their key ("plannotmade:<deal>:…"); the rest name an invoice, an agreement or an estimate, which knows it.
const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const OF_DEAL = new RegExp(`^(?:signed|accepted|declined|deal|nextstep|estimate|estdeclined|plannotmade|retainer|refund|refundfailed|dispute|disputewon|disputelost|recurnext|recurpause|recurlink|recuremail|removed|cameback):${ID}(?::|$)`, 'i');
// what else a key can start with → where that row is, and the column its id is in
const OF_ROW: Array<[RegExp, string[], string]> = [
  [new RegExp(`^(?:paid|bounced|paidtwice|payamount|saidpaid|invremind):${ID}(?::|$)`, 'i'), ['presence_invoices'], 'id'],
  [new RegExp(`^(?:remind|remindfail|expiry):${ID}(?::|$)`, 'i'), ['presence_proposals', 'presence_contracts', 'presence_estimates'], 'id'],
  [new RegExp(`^agree:${ID}(?::|$)`, 'i'), ['presence_contracts'], 'id'],
  [new RegExp(`^extradone:${ID}$`, 'i'), ['presence_estimates'], 'id'],
  [new RegExp(`^extrawork:${ID}$`, 'i'), ['presence_estimates'], 'approval_id'],
];
const OR_NONE = ID.replace(/\)$/, '|-)');
const BACK = new RegExp(`^cameback:${OR_NONE}:${OR_NONE}:([a-z]+):${OR_NONE}:`, 'i');
/** What the key of a "came back" line says (sales item 598): '' for what isn't known, null for any other line's. Pure. */
export function backOf(period: unknown): { deal: string; contact: string; what: string; invoice: string } | null {
  const m = BACK.exec(String(period ?? '')), id = (v: string) => (v === '-' ? '' : v.toLowerCase());
  return m ? { deal: id(m[1]), contact: id(m[2]), what: m[3], invoice: id(m[4]) } : null;
}
/** The deal a line's own key names, else ''. Pure. */
export const dealOfPeriod = (period: unknown): string => (OF_DEAL.exec(String(period ?? '')) || [])[1]?.toLowerCase() || '';

/** The same lines, each with the deal it is about (`deal_id`) when that can be told. One read for each kind of paper, and
 *  only when a line names one; a read that fails leaves its lines as they were, never on the wrong deal. */
export async function withDeals<T extends { period?: string | null }>(siteId: string, lines: T[]): Promise<Array<T & { deal_id?: string }>> {
  const found = new Map<string, string>();   // the key's own id → its deal
  const { svc } = await import('./db.ts');   // Home's list takes the pure half alone
  const idIn = (p: unknown, re: RegExp) => (re.exec(String(p ?? '')) || [])[1]?.toLowerCase() || '';
  await Promise.all(OF_ROW.map(async ([re, tables, column]) => {
    const ids = [...new Set((lines || []).map((n) => idIn(n?.period, re)).filter(Boolean))];
    if (!ids.length) return;
    await Promise.all(tables.map(async (table) => {
      const r = await svc(`${table}?site_id=eq.${siteId}&${column}=in.(${ids.join(',')})&select=${column},deal_id&limit=200`).catch(() => null);
      for (const x of (r && r.ok && Array.isArray(r.json) ? r.json as any[] : [])) if (x?.deal_id) found.set(String(x[column]).toLowerCase(), String(x.deal_id).toLowerCase());
    }));
  }));
  return (lines || []).map((n) => {
    const deal = dealOfPeriod(n?.period) || OF_ROW.map(([re]) => found.get(idIn(n?.period, re)) || '').find(Boolean) || '';
    return deal ? { ...n, deal_id: deal } : n;
  });
}
