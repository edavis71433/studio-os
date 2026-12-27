// ── What an older invoice calls the work, as its client reads it (sales items 438 and 441) ──
// The words the server keeps with an invoice are its title and the client's own name for the work (client_words.ts). Older
// ones end in the deal's title instead, the studio's own label for it, and once a late fee was added that is their line too.
// Every paper of an invoice (routes/sales.ts docRow) and Stripe's page (pay_link.ts) ask here, so what is stored can stay.
import { svc } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { typedNote } from './invoice_note.ts';
import { clientWorkName, withWork } from './client_words.ts';

/** What was made or changed before this day may hold the old words; from the release of sales items 438 and 446 on, nothing
 *  new does. A later day than the release is the safe side: too late, a note typed since that begins like a title before it is
 *  read as the server's; too early, a client reads the studio's own words. */
const OLD_WORDS_UNTIL = '2027-03-01';
type Line = { label?: unknown; qty?: unknown; tax_pct?: unknown; taxed?: unknown; unit_cents?: unknown } | null;
/** The invoice with the client's name for the work, or none, where the deal's title stood. What a person typed stays, but a
 *  note that ends in that very title. When the deal can't be read, the server's own words are its title and the work. */
export async function asClientReads<T extends { id?: unknown; title?: unknown; description?: unknown; lines?: unknown; deal_id?: unknown; created_at?: unknown }>(siteId: string, inv: T): Promise<T> {
  const say = (x: unknown) => String(x ?? '').trim(), title = say(inv.title), words = say(inv.description);
  const lines = Array.isArray(inv.lines) ? inv.lines as Line[] : [], fee = (l: Line) => /^late fee\b/i.test(say(l?.label));
  const without = (all: Line[]) => all.filter((l) => l && l.tax_pct === undefined && !fee(l)), mine = without(lines);   // a late fee's line and the tax's
  const asNote = lines.length > 0 && !!typedNote(inv);   // these words would print as a note
  const old = say(inv.created_at) < OLD_WORDS_UNTIL, other = (l: Line) => old && !!l && l.tax_pct === undefined && say(l.label) !== title;
  // the tax tick on a deal's page billed one line that was the deal's title that day, from Dec 22 until sales item 446, on an
  // invoice called Invoice, with nothing under it but waiting costs. A line typed in a form has a price each, and one typed in
  // + Create has none, but there the first line is the title and what else is typed stands under it: those stay as typed
  const tickOf = (all: Line[]): Line => { const [l, ...rest] = without(all); return l && other(l) && say(l.label) !== 'Invoice' && l.taxed === true && l.unit_cents === undefined && Number(l.qty) === 1 && rest.every((c) => /^cost: /i.test(say(c?.label))) ? l : null; };
  if (!UUID_RE.test(say(inv.deal_id)) || (!asNote && !lines.some(other) && ![words, ...lines.map((l) => say(l?.label))].some((s) => s.includes(' — ')))) return inv;
  const deal = await svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${siteId}&select=title&limit=1`).catch(() => null);
  const known = !!deal?.ok && Array.isArray(deal.json), own = known ? say(deal!.json[0]?.title) : '', tail = ' — ' + own;
  const isOwn = (l: Line) => !!own && other(l) && say(l?.label) === own, maybe = tickOf(lines);
  const past = asNote || maybe || mine.some((l) => other(l) && l !== maybe && !/^cost: /i.test(say(l?.label))) ? await changesBefore(siteId, inv) : [], before = (field: string) => past.filter((c) => c?.field === field);
  // until sales item 438 a changed title left the one before it in those words. A note somebody typed is in the history as
  // one, also when it says what the title said until then
  const ours = (known ? !!own && words.endsWith(tail) : words.includes(' — ') && !typedNote(inv))
    || (asNote && !before('description').some((c) => say(c.to) === words) && before('title').map((c) => say(c.from)).some((t) => !!t && (words === t || words.startsWith(t + ' — '))));
  // a line is the server's when a late fee wrote it: from the words kept then, or from the title. Its title changed after
  // the fee, it says the one before, and is the only line over that fee
  const its = (l: Line) => !!own && say(l?.label).endsWith(tail) && ([words, title + tail].includes(say(l?.label)) || (mine.length === 1 && mine[0] === l && lines.some(fee)));
  // …the tick's, also when a form has saved it since with its amount or its tax changed: then the history has it as it was
  const called = before('title').length ? say(before('title')[0].from) : title;   // its title the day it was made
  const ticks = (l: Line) => !!l && (isOwn(l) || called === 'Invoice');
  const was = before('lines').map((c) => (Array.isArray(c.from) ? tickOf(c.from) : null)).filter(ticks).map((l) => say(l!.label));
  const bare = (l: Line) => (l === maybe && ticks(l)) || (other(l) && was.includes(say(l?.label)));
  if (!ours && !lines.some((l) => its(l) || bare(l))) return inv;
  const work = await clientWorkName(siteId, inv.deal_id);
  const said = (l: Line) => (its(l) ? { ...l, label: withWork(say(l?.label).slice(0, -tail.length), work) } : bare(l) ? { ...l, label: withWork(title, work) } : l);
  return { ...inv, ...(ours ? { description: withWork(title, work) } : {}), ...(lines.length ? { lines: lines.map(said) } : {}) };
}
/** What was changed on this invoice before that day, from its deal's history. When that can't be read: nothing. */
async function changesBefore(siteId: string, inv: { id?: unknown; deal_id?: unknown }): Promise<any[]> {
  const r = await svc(`presence_deal_events?deal_id=eq.${inv.deal_id}&site_id=eq.${siteId}&kind=eq.invoice_changed&created_at=lt.${OLD_WORDS_UNTIL}&detail->>invoice_id=eq.${encodeURIComponent(String(inv.id || ''))}&select=detail&order=created_at.asc&limit=200`).catch(() => null);
  return (r?.ok && Array.isArray(r.json) ? r.json : []).flatMap((e: any) => (Array.isArray(e?.detail?.changes) ? e.detail.changes : []));
}
