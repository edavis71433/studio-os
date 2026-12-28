// ── Does an invoice's reminder really go? ─────────────────────────────────────────────────────
// The studio's pages promise a reminder only where the jobs send one: the switch in Settings is on, and the customer
// isn't in the Trash (lib/trash_quiet.ts, builder item 750), and only while one is still to come. A file of its own,
// because only pages ask: the 15-minute job loads the Trash's rules every time and has no use for these
// (cold_start_size_505_test). The words for what it finds are lib/next_step.ts remindWords.
import { mustRows, readAll, svc } from './db.ts';
import { localClock, studioZone } from './studio_clock.ts';
import { deletedCustomers, ids, rowsOf } from './trash_quiet.ts';
import type { InTrash, RemindersHeld } from './next_step.ts';

/** Are the reminders for unpaid invoices switched on here? Null when it couldn't be read. */
export async function remindersOn(studioSiteId: string): Promise<boolean | null> {
  const r = await svc(`presence_settings?site_id=eq.${studioSiteId}&select=invoice_reminders&limit=1`).catch(() => null);
  return r && r.ok && Array.isArray(r.json) ? r.json[0]?.invoice_reminders === true : null;
}
/** Is this customer in the Trash, by the same rule (every website of theirs is), or 'deleted' by this studio, whatever
 *  became of their website (sales item 469)? For what the studio reads about their reminders, which must be what the jobs do. Null when it couldn't be
 *  read: then nothing is promised either way. */
export async function customerInTrash(clientId: string, studioSiteId: string): Promise<InTrash> {
  try {
    const id = ids([clientId]), sites = ids((await rowsOf('presence_sites', 'client_id', id, 'id')).map((r) => r.id));
    const gone = new Set((await rowsOf('presence_agency_clients', 'site_id', sites, 'site_id&status=eq.trashed', 'site_id')).map((r) => String(r.site_id)));
    if (sites.length && sites.every((x) => gone.has(x))) return true;
    return (await deletedCustomers(id)).has(`${studioSiteId}|${id[0]}`) ? 'deleted' : false;
  } catch { return null; }
}
/** The same for a deal: the customer it was made into, or, not made into anyone yet, the one its person is with. */
export async function dealInTrash(deal: { converted_client_id?: unknown; contact_id?: unknown } | null | undefined, studioSiteId: string): Promise<InTrash> {
  try {
    const who = deal?.converted_client_id ? null : (await rowsOf('presence_contacts', 'id', ids([deal?.contact_id]), 'id,client_id,deleted_at'))[0], client = deal?.converted_client_id || who?.client_id;
    const it = client ? await customerInTrash(String(client), studioSiteId) : false;
    return it === 'deleted' && who && !who.deleted_at ? false : it;   // sales item 481: brought back alone, on a deal of their own (lib/trash_quiet.ts)
  } catch { return null; }
}
/** What else keeps an open invoice's reminders from going by themselves, as the job has it (commerce/lifecycle.ts
 *  runInvoiceReminders): no address on its deal, a part whose link is made and that never went out, the last one gone already, their word that they paid, that they're off the
 *  studio's contact list (lib/goes_by_itself.ts), or an agreement its deposit waits for (lib/deposit_agreement.ts). A due
 *  date moved after the last one had gone brings back those that go by the date. One answer for each invoice, by its id: ''
 *  when nothing does, null when it couldn't be read. */
export async function heldReminders(studioSiteId: string, invoices: Array<{ id?: unknown; deal_id?: unknown; client_says_paid?: unknown; due_date: unknown; first_sent_at: unknown; created_at: unknown; send_on_due?: unknown; link_gen?: unknown }>): Promise<Record<string, RemindersHeld | null>> {
  const out: Record<string, RemindersHeld | null> = Object.fromEntries(invoices.map((i) => [String(i.id), null]));
  const of = ids(Object.keys(out)), LEGS = ['', ':before', ':due', ':after', ':again'];   // '' is the one reminder an invoice had before there were four
  if (!of.length) return out;
  try {
    const parts = Array.from({ length: Math.ceil(of.length / 20) }, (_, n) => of.slice(n * 20, n * 20 + 20));
    const onDeal = (i: { deal_id?: unknown }) => ({ site_id: studioSiteId, deal_id: String(i.deal_id || '') });
    const [settings, zone, marks, who, waits] = await Promise.all([
      svc(`presence_settings?site_id=eq.${studioSiteId}&select=invoice_overdue_repeat,invoice_remind_after_days&limit=1`).then((r) => mustRows(r, 'your settings')),
      studioZone(studioSiteId),
      Promise.all(parts.map((some) => readAll(`presence_plan_notices?kind=eq.deal_followup&period=in.(${some.flatMap((id) => LEGS.map((leg) => `"invremind:${id}${leg}"`)).join(',')})&select=id,period`, { order: 'id.asc' }))),
      import('./goes_by_itself.ts').then((m) => m.peopleOn(invoices.map(onDeal))),
      import('./deposit_agreement.ts').then((m) => m.depositsWait(of)),
    ]);
    const gone = new Set(marks.flatMap((m) => m.rows.map((r) => String(r.period)))), again = settings[0]?.invoice_overdue_repeat === true;
    const went = (i: { id?: unknown }, leg: string) => gone.has(`invremind:${i.id}${leg}`), last = (i: { id?: unknown }) => (again ? went(i, ':again') : went(i, ':after') || went(i, ''));
    const job = invoices.some((i) => i.client_says_paid || last(i)) ? await import('../commerce/lifecycle.ts') : null, today = localClock(zone, Date.now()).ymd;
    for (const i of invoices) {
      const to = who(onDeal(i)), wait = waits.get(String(i.id));
      if (to.kind === 'unread') continue;
      const over = last(i) && !job!.remindersByDate(i, today, settings[0]?.invoice_remind_after_days, zone).some((leg) => !went(i, ':' + leg));
      out[String(i.id)] = !to.email ? 'nobody' : i.send_on_due === true && !i.first_sent_at && !(Number(i.link_gen) > 0) ? 'unsent' : over ? 'done' : job?.saidPaidPauses(i.client_says_paid) ? 'claim'
        : to.kind === 'removed' ? 'removed' : wait === 'signing' ? 'unsigned' : wait === 'off' ? 'agreement_off' : '';
    }
  } catch { /* not read: every one of them stays null */ }
  return out;
}
