// ── What an older invoice calls the work, as its client reads it (sales items 438 and 441) ──
// The words the server keeps with an invoice are its title and the client's own name for the work (client_words.ts). Older
// ones end in the deal's title instead, the studio's own label for it, and once a late fee was added that is their line too.
// Every paper of an invoice (routes/sales.ts docRow) and Stripe's page (pay_link.ts) ask here, so what is stored can stay.
import { svc } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { typedNote } from './invoice_note.ts';
import { clientWorkName, withWork } from './client_words.ts';

/** The invoice with the client's name for the work, or none, where the deal's title stood. What a person typed stays, but a
 *  note that ends in that very title. When the deal can't be read, the server's own words are its title and the work. */
export async function asClientReads<T extends { title?: unknown; description?: unknown; lines?: unknown; deal_id?: unknown }>(siteId: string, inv: T): Promise<T> {
  const say = (x: unknown) => String(x ?? '').trim(), title = say(inv.title), words = say(inv.description);
  const lines = Array.isArray(inv.lines) ? inv.lines as Array<{ label?: unknown } | null> : [];
  if (!UUID_RE.test(say(inv.deal_id)) || ![words, ...lines.map((l) => say(l?.label))].some((s) => s.includes(' — '))) return inv;
  const deal = await svc(`presence_deals?id=eq.${inv.deal_id}&site_id=eq.${siteId}&select=title&limit=1`).catch(() => null);
  const known = !!deal?.ok && Array.isArray(deal.json), own = known ? say(deal!.json[0]?.title) : '', tail = ' — ' + own;
  const ours = known ? !!own && words.endsWith(tail) : words.includes(' — ') && !typedNote(inv);
  // a line is the server's when a late fee wrote it: from the words kept then, or from the title
  const its = (l: { label?: unknown } | null) => !!own && say(l?.label).endsWith(tail) && [words, title + tail].includes(say(l?.label));
  if (!ours && !lines.some(its)) return inv;
  const work = await clientWorkName(siteId, inv.deal_id);
  return { ...inv, ...(ours ? { description: withWork(title, work) } : {}), ...(lines.length ? { lines: lines.map((l) => (its(l) ? { ...l, label: withWork(say(l?.label).slice(0, -tail.length), work) } : l)) } : {}) };
}
