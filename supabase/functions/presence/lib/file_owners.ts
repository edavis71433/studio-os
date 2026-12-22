// ── Whose file is it? (sales item 391, Dec 2026) ─────────────────────────────
// A studio's Files holds every customer's files beside its own. The Email box on a record listed them all
// by name only, and the send took any of them, so one wrong press sent one customer's file to another.
// This is the one answer to "whose is it", read by the box's list and by the send, so they can't differ.
//
// A file is a customer's when any of these says so:
//   · it is on one of their projects (made for them or sent by them), also one that has ended
//   · they sent it (the stamp the portal's upload puts on it), also when it is on no project any more
//   · it is the receipt of a cost paid for them
//   · it is an edited copy of a file that is theirs
// One file can be several customers'. A file nobody has a claim on is the studio's own.
// A read that fails throws (ReadFailed): "can't tell" is never "the studio's own".
import { svc, mustRows, readAll } from './db.ts';
import { displayName, type Asset } from './dam.ts';
import { loadCustomerNames } from './customer_names.ts';
import { UUID_RE } from './uuid.ts';

export interface FileRow { id: string; metadata?: Record<string, unknown> | null; storage_path?: string; alt_text?: string | null; mime?: string | null }
export interface FileRecipient { email: string; contact_id: string | null; client_id: string | null }
/** A file and, when it is some other customer's and not the recipient's, whose. */
export interface FileFor<T extends FileRow = FileRow> { file: T; whose: 'theirs' | 'studio' | 'other'; customer: string }

const CHUNK = 80;   // ids in one address
const low = (v: unknown) => String(v ?? '').trim().toLowerCase();
const uuid = (v: unknown) => (UUID_RE.test(String(v ?? '')) ? low(v) : '');
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

/** The rows of a read asked for a few ids at a time. */
async function inChunks(ids: string[], what: string, path: (list: string) => string): Promise<any[]> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) parts.push(ids.slice(i, i + CHUNK));
  return (await Promise.all(parts.map((p) => svc(path(p.join(','))).then((r) => mustRows(r, what))))).flat();
}

/** The customers each file belongs to, by file id. */
async function ownersOf(siteId: string, files: FileRow[]): Promise<Map<string, Set<string>>> {
  const meta = new Map(files.map((f) => [low(f.id), f.metadata || {}]));
  // an edited copy is whose its original is: the originals not among these are read too
  const from = (id: string) => uuid((meta.get(id) || {}).edited_from);
  for (let hop = 0; hop < 5; hop++) {
    const more = uniq([...meta.keys()].map(from)).filter((id) => !meta.has(id));
    if (!more.length) break;
    const got = await inChunks(more, 'files', (l) => `presence_media?id=in.(${l})&site_id=eq.${siteId}&select=id,metadata`);
    for (const id of more) meta.set(id, got.find((r) => low(r.id) === id)?.metadata || {});
  }
  const ids = [...meta.keys()];
  // a handful of files asks about those; a whole library reads the lot once
  const few = ids.length <= CHUNK;
  const [made, costs] = await Promise.all([
    few ? inChunks(ids, 'project files', (l) => `presence_deliverables?site_id=eq.${siteId}&media_id=in.(${l})&deleted_at=is.null&select=media_id,project_id&limit=1000`)
      : readAll(`presence_deliverables?site_id=eq.${siteId}&media_id=not.is.null&deleted_at=is.null&select=id,media_id,project_id`, { order: 'created_at.asc', what: 'project files' }).then((r) => r.rows),
    few ? inChunks(ids, 'costs', (l) => `presence_customer_costs?site_id=eq.${siteId}&receipt_media_id=in.(${l})&deleted_at=is.null&select=receipt_media_id,customer_client_id,deal_id&limit=1000`)
      : readAll(`presence_customer_costs?site_id=eq.${siteId}&receipt_media_id=not.is.null&deleted_at=is.null&select=id,receipt_media_id,customer_client_id,deal_id`, { order: 'created_at.asc', what: 'costs' }).then((r) => r.rows),
  ]);
  const projects = uniq(made.map((d) => uuid(d.project_id))), deals = uniq(costs.map((c) => (c.customer_client_id ? '' : uuid(c.deal_id))));
  const [links, projRows, dealRows] = await Promise.all([
    // on purpose without status: work that has ended is still whose it was (as in Files, routes/assets.ts)
    inChunks(projects, 'project links', (l) => `presence_service_links?agency_site_id=eq.${siteId}&project_id=in.(${l})&select=project_id,customer_client_id`),
    inChunks(projects, 'projects', (l) => `presence_projects?site_id=eq.${siteId}&id=in.(${l})&select=id,client_id`),
    inChunks(deals, 'deals', (l) => `presence_deals?site_id=eq.${siteId}&id=in.(${l})&select=id,converted_client_id`),
  ]);
  const ofProject = new Map<string, string>([
    ...projRows.map((p) => [low(p.id), uuid(p.client_id)] as [string, string]),
    ...links.map((l) => [low(l.project_id), uuid(l.customer_client_id)] as [string, string]),   // the link decides when both say
  ].filter(([, c]) => c));
  const ofDeal = new Map<string, string>(dealRows.map((d) => [low(d.id), uuid(d.converted_client_id)]));
  const own = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
  const add = (id: unknown, client?: string) => { if (client) own.get(low(id))?.add(client); };
  for (const id of ids) add(id, uuid((meta.get(id) || {}).upload_customer));
  for (const d of made) add(d.media_id, ofProject.get(low(d.project_id)));
  for (const c of costs) add(c.receipt_media_id, uuid(c.customer_client_id) || ofDeal.get(low(c.deal_id)));
  const out = new Map<string, Set<string>>();
  for (const f of files) {
    const all = new Set<string>();
    for (let id = low(f.id), hop = 0; id && hop < 6; id = from(id), hop++) for (const c of own.get(id) || []) all.add(c);
    out.set(low(f.id), all);
  }
  return out;
}

/** Every customer the person written to is: the one on the record, the one their contact carries, and the
 *  ones their won deals became (most customers are tied to their person that way: lib/customer_names.ts). */
async function customersOf(siteId: string, to: FileRecipient): Promise<Set<string>> {
  const c = to.contact_id;
  const [people, deals] = c ? await Promise.all([
    svc(`presence_contacts?id=eq.${c}&site_id=eq.${siteId}&select=client_id&limit=1`).then((r) => mustRows(r, 'the person')),
    svc(`presence_deals?site_id=eq.${siteId}&contact_id=eq.${c}&converted_client_id=not.is.null&deleted_at=is.null&select=converted_client_id&limit=200`).then((r) => mustRows(r, 'their deals')),
  ]) : [[], []];
  return new Set(uniq([uuid(to.client_id), ...people.map((p) => uuid(p.client_id)), ...deals.map((d) => uuid(d.converted_client_id))]));
}

/** Whose each file is, to somebody writing to `to`: theirs, the studio's own, or another customer's (named). */
export async function filesFor<T extends FileRow>(siteId: string, to: FileRecipient, files: T[]): Promise<FileFor<T>[]> {
  if (!files.length) return [];
  const [owners, me] = await Promise.all([ownersOf(siteId, files), customersOf(siteId, to)]);
  const others = uniq([...owners.values()].flatMap((s) => [...s])).filter((id) => !me.has(id));
  const clients = await inChunks(others, 'customers', (l) => `clients?id=in.(${l})&select=id,name,email,contact_email`);
  // the same person saved twice: an email to a customer's own address is an email to that customer
  const mail = low(to.email);
  if (mail) for (const k of clients) if (low(k.email) === mail || low(k.contact_email) === mail) me.add(low(k.id));
  const strangers = others.filter((id) => !me.has(id));
  // the business's name, as Customers shows it; only words, so a failed read falls back to the customer's own
  const sites = strangers.length ? await inChunks(strangers, 'customer sites', (l) => `presence_service_links?agency_site_id=eq.${siteId}&customer_client_id=in.(${l})&customer_site_id=not.is.null&select=customer_client_id,customer_site_id`).catch(() => []) : [];
  const named = strangers.length ? await loadCustomerNames(siteId, strangers.map((id) => ({ clientId: id, clientName: clients.find((k) => low(k.id) === id)?.name, customerSiteId: sites.find((s) => low(s.customer_client_id) === id)?.customer_site_id || null })),
    (path) => svc(path).then((r) => mustRows(r, 'names'))).catch(() => ({} as Record<string, { name: string }>)) : {};
  const nameOf = (id: string) => { const n = named[id]?.name; return n && n !== 'Customer' ? n : String(clients.find((k) => low(k.id) === id)?.name || '').trim() || 'another customer'; };
  return files.map((file) => {
    const own = [...(owners.get(low(file.id)) || [])];
    if (!own.length) return { file, whose: 'studio' as const, customer: '' };
    if (own.some((c) => me.has(c))) return { file, whose: 'theirs' as const, customer: '' };
    return { file, whose: 'other' as const, customer: nameOf(own[0]) };
  });
}

/** A file's name as Files shows it to the studio (never for a customer's eyes: lib/dam.ts displayName). */
export const studioFileName = (f: FileRow): string => displayName(f as unknown as Asset, { fromAltText: true });

/** The most files the Email box lists, newest first (a site holds 500). */
export const LIST_MAX = 1000;
/** The Email box's From Files: theirs first, then the studio's own, then the other customers'. Never a
 *  private one. `more`: there are older files than these. */
export async function filesToPick(siteId: string, to: FileRecipient): Promise<{ files: Array<{ id: string; name: string; bytes: number | null; whose: string; customer?: string }>; more: boolean }> {
  const all = await readAll<FileRow & { bytes?: number; client_private?: boolean }>(`presence_media?site_id=eq.${siteId}&deleted_at=is.null&select=id,storage_path,alt_text,mime,bytes,metadata,client_private`, { order: 'created_at.desc', what: 'files', max: LIST_MAX });
  const sorted = await filesFor(siteId, to, all.rows.filter((m) => m.client_private !== true));
  const rank = { theirs: 0, studio: 1, other: 2 };
  return { more: all.cut, files: sorted.sort((a, b) => rank[a.whose] - rank[b.whose]).map((x) => ({
    id: x.file.id, name: studioFileName(x.file), bytes: typeof x.file.bytes === 'number' ? x.file.bytes : null, whose: x.whose, ...(x.whose === 'other' ? { customer: x.customer } : {}),
  })) };
}
