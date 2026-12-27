// ── Does an invoice's reminder really go? ─────────────────────────────────────────────────────
// The studio's pages promise a reminder only where the jobs send one: the switch in Settings is on, and the customer
// isn't in the Trash (lib/trash_quiet.ts, builder item 750), and only while one is still to come. A file of its own,
// because only pages ask: the 15-minute job loads the Trash's rules every time and has no use for these
// (cold_start_size_505_test). The words for what it finds are lib/next_step.ts remindWords.
import { mustRows, readAll, svc } from './db.ts';
import { ids, rowsOf } from './trash_quiet.ts';
import type { RemindersHeld } from './next_step.ts';

/** Are the reminders for unpaid invoices switched on here? Null when it couldn't be read. */
export async function remindersOn(studioSiteId: string): Promise<boolean | null> {
  const r = await svc(`presence_settings?site_id=eq.${studioSiteId}&select=invoice_reminders&limit=1`).catch(() => null);
  return r && r.ok && Array.isArray(r.json) ? r.json[0]?.invoice_reminders === true : null;
}
/** Is this customer in the Trash, by the same rule (every website of theirs is)? For what the studio reads about their
 *  reminders, which must be what the jobs do. Null when it couldn't be read: then nothing is promised either way. */
export async function customerInTrash(clientId: string): Promise<boolean | null> {
  try {
    const sites = ids((await rowsOf('presence_sites', 'client_id', ids([clientId]), 'id')).map((r) => r.id));
    if (!sites.length) return false;
    const gone = new Set((await readAll(`presence_agency_clients?site_id=in.(${sites.join(',')})&status=eq.trashed&select=site_id`, { order: 'site_id.asc', tiebreak: null })).rows.map((r) => String(r.site_id)));
    return sites.every((x) => gone.has(x));
  } catch { return null; }
}
/** The same for a deal: the customer it was made into, or, not made into anyone yet, the one its person is with. */
export async function dealInTrash(deal: { converted_client_id?: unknown; contact_id?: unknown } | null | undefined): Promise<boolean | null> {
  try {
    const client = deal?.converted_client_id || (await rowsOf('presence_contacts', 'id', ids([deal?.contact_id]), 'id,client_id'))[0]?.client_id;
    return client ? await customerInTrash(String(client)) : false;
  } catch { return null; }
}
/** What else keeps an open invoice's reminders from going by themselves, as the job has it (commerce/lifecycle.ts
 *  runInvoiceReminders): no address on its deal, the last one gone already, or their word that they paid. One answer for
 *  each invoice, by its id: '' when nothing does, null when it couldn't be read. */
export async function heldReminders(studioSiteId: string, invoices: Array<{ id?: unknown; deal_id?: unknown; client_says_paid?: unknown }>): Promise<Record<string, RemindersHeld | null>> {
  const out: Record<string, RemindersHeld | null> = Object.fromEntries(invoices.map((i) => [String(i.id), null]));
  const of = ids(Object.keys(out)), LEGS = ['', ':after', ':again'];   // '' is the one reminder an invoice had before there were four
  if (!of.length) return out;
  try {
    const parts = Array.from({ length: Math.ceil(of.length / 30) }, (_, n) => of.slice(n * 30, n * 30 + 30));
    const [settings, marks, deals] = await Promise.all([
      svc(`presence_settings?site_id=eq.${studioSiteId}&select=invoice_overdue_repeat&limit=1`).then((r) => mustRows(r, 'your settings')),
      Promise.all(parts.map((some) => readAll(`presence_plan_notices?kind=eq.deal_followup&period=in.(${some.flatMap((id) => LEGS.map((leg) => `"invremind:${id}${leg}"`)).join(',')})&select=id,period`, { order: 'id.asc' }))),
      rowsOf('presence_deals', 'id', ids(invoices.map((i) => i.deal_id)), 'id,contact_id'),
    ]);
    const people = new Map((await rowsOf('presence_contacts', 'id', ids(deals.map((d) => d.contact_id)), 'id,email')).map((p) => [String(p.id), String(p.email || '').trim()]));
    const address = new Map(deals.map((d) => [String(d.id), people.get(String(d.contact_id || '')) || '']));
    const gone = new Set(marks.flatMap((m) => m.rows.map((r) => String(r.period)))), again = settings[0]?.invoice_overdue_repeat === true;
    const pauses = invoices.some((i) => i.client_says_paid) ? (await import('../commerce/lifecycle.ts')).saidPaidPauses : () => false;
    for (const i of invoices) {
      const went = (leg: string) => gone.has(`invremind:${i.id}${leg}`);
      out[String(i.id)] = !address.get(String(i.deal_id || '')) ? 'nobody' : (again ? went(':again') : went(':after') || went('')) ? 'done' : pauses(i.client_says_paid) ? 'claim' : '';
    }
  } catch { /* not read: every one of them stays null */ }
  return out;
}
