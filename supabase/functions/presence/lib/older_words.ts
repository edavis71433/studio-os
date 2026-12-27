// ── What an older invoice calls the work, as its client reads it (sales items 438 and 441) ──
// The words the server keeps with an invoice are its title and the client's own name for the work (client_words.ts). Older
// ones end in the deal's title instead, the studio's own label for it, and once a late fee was added that is their line too.
// Every paper of an invoice (routes/sales.ts docRow) and Stripe's page (pay_link.ts) ask here, so what is stored can stay.
import { svc } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { typedNote } from './invoice_note.ts';
import { clientWorkName, withWork } from './client_words.ts';

/** What was made or changed before this day may hold the old words; from the release of sales items 438 and 446 on, nothing
 *  new does. Nothing stored tells the two apart, so it is a day, and a later one than the release is the safe side: too late,
 *  a line or a note typed since that is just such a title is read as the server's; too early, a client reads the studio's own words. */
const OLD_WORDS_UNTIL = '2027-03-01';
type Line = { label?: unknown; tax_pct?: unknown } | null;
/** The invoice with the client's name for the work, or none, where the deal's title stood. What a person typed stays, but a
 *  note that ends in that very title. When the deal can't be read, the server's own words are its title and the work. */
export async function asClientReads<T extends { id?: unknown; title?: unknown; description?: unknown; lines?: unknown; deal_id?: unknown; created_at?: unknown }>(siteId: string, inv: T): Promise<T> {
  const say = (x: unknown) => String(x ?? '').trim(), title = say(inv.title), words = say(inv.description);
  const lines = Array.isArray(inv.lines) ? inv.lines as Line[] : [], fee = (l: Line) => /^late fee\b/i.test(say(l?.label));
  const mine = lines.filter((l) => l && l.tax_pct === undefined && !fee(l));   // without a late fee's line and the tax's
  const asNote = lines.length > 0 && !!typedNote(inv);   // these words would print as a note
  // the tax tick on a deal's page billed one line that was the deal's own title, from Dec 22 until sales item 446
  const ticked = mine.length === 1 && lines.some((l) => l?.tax_pct !== undefined) && say(inv.created_at) < OLD_WORDS_UNTIL;
  if (!UUID_RE.test(say(inv.deal_id)) || (!asNote && !ticked && ![words, ...lines.map((l) => say(l?.label))].some((s) => s.includes(' — ')))) return inv;
  const deal = await svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${siteId}&select=title&limit=1`).catch(() => null);
  const known = !!deal?.ok && Array.isArray(deal.json), own = known ? say(deal!.json[0]?.title) : '', tail = ' — ' + own;
  // until sales item 438 a changed title left the one before it in those words
  const ours = (known ? !!own && words.endsWith(tail) : words.includes(' — ') && !typedNote(inv)) || (asNote && (await titlesBefore(siteId, inv)).some((t) => words === t || words.startsWith(t + ' — ')));
  // a line is the server's when a late fee wrote it: from the words kept then, or from the title. Its title changed after
  // the fee, it says the one before, and is the only line over that fee
  const its = (l: Line) => !!own && say(l?.label).endsWith(tail) && ([words, title + tail].includes(say(l?.label)) || (mine.length === 1 && mine[0] === l && lines.some(fee)));
  const bare = (l: Line) => ticked && !!own && own !== title && mine[0] === l && say(l?.label) === own;
  if (!ours && !lines.some((l) => its(l) || bare(l))) return inv;
  const work = await clientWorkName(siteId, inv.deal_id);
  const said = (l: Line) => (its(l) ? { ...l, label: withWork(say(l?.label).slice(0, -tail.length), work) } : bare(l) ? { ...l, label: withWork(title, work) } : l);
  return { ...inv, ...(ours ? { description: withWork(title, work) } : {}), ...(lines.length ? { lines: lines.map(said) } : {}) };
}
/** The titles this invoice had before sales item 438, from its deal's history: one changed since takes its words along. When
 *  that can't be read: none. */
async function titlesBefore(siteId: string, inv: { id?: unknown; deal_id?: unknown }): Promise<string[]> {
  const r = await svc(`presence_deal_events?deal_id=eq.${inv.deal_id}&site_id=eq.${siteId}&kind=eq.invoice_changed&created_at=lt.${OLD_WORDS_UNTIL}&detail->>invoice_id=eq.${encodeURIComponent(String(inv.id || ''))}&select=detail&limit=200`).catch(() => null);
  const changes = (r?.ok && Array.isArray(r.json) ? r.json : []).flatMap((e: any) => (Array.isArray(e?.detail?.changes) ? e.detail.changes : []));
  return changes.filter((c: any) => c?.field === 'title').map((c: any) => String(c.from ?? '').trim()).filter(Boolean);
}
