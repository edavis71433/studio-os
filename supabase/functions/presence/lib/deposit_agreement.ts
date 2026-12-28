// ── The agreement a deposit waits for (sales items 210 and 417) ──────────────────────
// The app makes a deposit as an agreement goes out (routes/sales.ts), and the client finds it on their page once they've
// signed. Its automatic reminder asked for it a week after the agreement went, signed or not, and the late fee did the same.
// The reminders (commerce/lifecycle.ts) and Drafts for your OK (routes/drafts.ts) both ask here, so there is one answer.
import { replacedBy } from '../routes/documents_list.ts';
import { byIds, byId, ids, ms, newest, type Row } from './read_many.ts';
import { studioZone, localClock } from './studio_clock.ts';

/** `waits`: they haven't signed it ('signing'), or it isn't out with them any more ('off'). `signed_at`: when they did. */
export interface DepositAgreement { waits: 'signing' | 'off' | null; signed_at: string | null }
/** The agreement it was made with, when the app kept its key on it. */
export const agreementKey = (inv: Row): string => /^agreement-deposit:(.+)$/.exec(String(inv.mint_key || ''))?.[1] || '';
/** The agreement a deposit waits for. The app makes one as an agreement goes out (sales.ts), under its key, or before there
 *  were keys with a line in the deal's history, and the client finds it on their page once they've signed. While that agreement
 *  stands it decides. Taken back, or replaced by a later one on the deal, it's one that is out now, or one they signed since the
 *  deposit was made: never an older one.
 *  A deposit the studio asked for by hand went to them in an email of its own, and waits for nothing. Pure. */
export function agreementOf(inv: Row, all: Row[], history: Row[]): DepositAgreement {
  const key = agreementKey(inv);
  if (inv.purpose !== 'deposit' || !(key || history.some((e) => e.detail?.auto === 'contract_send' && String(e.detail.invoice_id) === String(inv.id)))) return { waits: null, signed_at: null };
  const stand = all.filter((k) => String(k.deal_id) === String(inv.deal_id) && k.status !== 'voided' && !replacedBy('contract', k, all)), own = stand.find((k) => String(k.id) === key);
  const signed = (own ? [own] : stand).filter((k) => k.status === 'signed' && (!!own || String(k.signed_at || '') > String(inv.created_at || '')));
  return signed.length ? { waits: null, signed_at: newest(signed.map((k) => k.signed_at)) } : { waits: own || stand.some((k) => k.status === 'sent') ? 'signing' : 'off', signed_at: null };
}
/** The same for a list of invoices, read strictly: a read that fails throws ReadFailed. */
export async function agreementsOf(invoices: Row[]): Promise<(inv: Row) => DepositAgreement> {
  const deposits = invoices.filter((v) => v.purpose === 'deposit');
  const [agreements, history] = await Promise.all([
    byIds('presence_contracts?deleted_at=is.null&select=id,deal_id,status,signed_at,created_at', 'deal_id', ids(deposits.map((v) => v.deal_id))),
    byIds('presence_deal_events?kind=eq.invoice_sent&select=id,deal_id,detail,created_at', 'deal_id', ids(deposits.filter((v) => !agreementKey(v)).map((v) => v.deal_id))),
  ]);
  return (inv) => agreementOf(inv, agreements, history);
}

const KEYED = 'presence_invoices?select=id,deal_id,purpose,mint_key,created_at';   // the sweep's own rows don't carry the key
/** For the reminder sweep: may this deposit be reminded today? It waits until its agreement is signed, and from then on it is taken
 *  as if it had gone out that day (`first_sent_at`; `agreement_signed` changes its words). With a due date of its own that passed
 *  while they were deciding, the days the studio waits after a due date count from the signing. One that can't be read waits for
 *  the next run, and `unread` hears its id, so the job says that it waits. Read once for the page, and only when a deposit comes up. */
export function signedFirst(invoices: Row[], unread: (id: string) => void = () => {}): (inv: Row, auto: { invoice_reminders: boolean; invoice_remind_after_days: number }, today: string, tz?: string) => Promise<boolean> {
  let read: Promise<Map<string, DepositAgreement> | null> | null = null;
  const load = async () => {
    const deposits = await byIds(KEYED, 'id', ids(invoices.filter((v) => v.purpose === 'deposit').map((v) => v.id))), of = await agreementsOf(deposits);
    return new Map(deposits.map((v) => [String(v.id), of(v)]));
  };
  return async (inv, auto, today, tz) => {
    if (!auto.invoice_reminders) return true;   // none goes at all, so there is nothing to ask
    const all = await (read ??= load().catch(() => null)), a = all?.get(String(inv.id)), at = ms(a?.signed_at);
    if (!all) unread(String(inv.id));
    if (!a || a.waits) return false;
    if (at <= ms(inv.first_sent_at || inv.created_at)) return true;
    Object.assign(inv, { first_sent_at: a.signed_at, agreement_signed: true });
    const signed = localClock(tz, at).ymd, due = String(inv.due_date || '').slice(0, 10);
    return !due || due >= signed || ms(today) - ms(signed) >= auto.invoice_remind_after_days * 86_400_000;
  };
}
/** For what the app says of their reminders (lib/reminders_go.ts): what each deposit among these invoices waits for, by its
 *  id. A read that fails throws ReadFailed. */
export async function depositsWait(list: unknown[]): Promise<Map<string, DepositAgreement['waits']>> {
  const deposits = await byIds(`${KEYED}&purpose=eq.deposit`, 'id', ids(list)), of = await agreementsOf(deposits);
  return new Map(deposits.map((v) => [String(v.id), of(v).waits]));
}
/** For a late fee: the studio's day they signed the agreement this deposit came with, or '' when it waits for none. Null while
 *  it isn't signed, 'unread' when that can't be read: no fee then. */
export async function signedDay(inv: Row): Promise<string | null> {
  try {
    const row = byId(await byIds(KEYED, 'id', ids([inv.id]))).get(String(inv.id));
    const a = row && (await agreementsOf([row]))(row);
    return !a || a.waits ? null : a.signed_at ? localClock(await studioZone(String(inv.site_id)), Date.parse(a.signed_at)).ymd : '';
  } catch { return 'unread'; }
}
