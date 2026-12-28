// ── Whose file is it? (sales item 391, Dec 2026) ─────────────────────────────
// A studio's Files holds every customer's files beside its own. The Email box on a record listed them all
// by name only, and the send took any of them, so one wrong press sent one customer's file to another.
// This is the one answer to "whose is it", read by the box's list and by the send, so they can't differ.
// The pages a studio makes for its clients ask it too (sales item 448, lib/page_files.ts), for everyone who sees the page.
//
// A file is a customer's when any of these says so:
//   · it is on one of their projects (made for them or sent by them), also one that has ended
//   · they sent it (the stamp the portal's upload puts on it), also when it is on no project any more
//   · it is the receipt of a cost paid for them
//   · it was made from a file that is theirs, or took its place, however many steps back (lib/file_copies.ts)
// One file can be several customers'. A file nobody has a claim on is the studio's own.
// A read that fails throws (ReadFailed): "can't tell" is never "the studio's own".
// Sales item 518: nor is a copy whose original is gone. A replaced file's record goes for good after a week and one in
// the Trash after a month, so Duplicate, Replace and the photo editor write on the copy whose the original was
// (originalOwners below). With nothing written it is `unknown`, and is asked about as another customer's file is. So is
// one a client sent before the portal wrote down which client, once it is on no project.
import { svc, mustRows, readAll } from './db.ts';
import { displayName, isClientUpload, type Asset } from './dam.ts';
import { originalsOf, ownersNoted } from './file_copies.ts';
import { loadCustomerNames } from './customer_names.ts';
import { UUID_RE } from './uuid.ts';

export interface FileRow { id: string; metadata?: Record<string, unknown> | null; storage_path?: string; alt_text?: string | null; mime?: string | null; bytes?: number | null }
export interface FileRecipient { email: string; contact_id: string | null; client_id: string | null }
/** A file and, when it is some other customer's and not the recipient's, whose. On a page (sales item 448) a file
 *  that is theirs is named too, and `others` says how many more customers have it. `unknown`: nobody can tell whose;
 *  `saidYes` beside it: the studio said it may go to these people (sales item 529). */
export interface FileFor<T extends FileRow = FileRow> { file: T; whose: 'theirs' | 'studio' | 'other' | 'unknown'; customer: string; others?: number; saidYes?: true }
/** Somebody who would get the files: every customer they are, and the addresses that are theirs. */
interface Reader { customers: Set<string>; emails: unknown[] }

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

interface Owners { customers: Set<string>; unknown: boolean }
/** The customers a file belongs to, for these files and every one they were made from. One given without its notes
 *  (`metadata` undefined) is read too. */
async function ownersOf(siteId: string, files: Array<{ id: string; metadata?: FileRow['metadata'] }>): Promise<(id: string) => Owners> {
  const meta = new Map<string, Record<string, unknown> | null>(files.filter((f) => f.metadata !== undefined).map((f) => [low(f.id), f.metadata || {}]));   // null: its record is gone
  let more = uniq([...files.map((f) => low(f.id)), ...[...meta.values()].flatMap(originalsOf)]).filter((id) => !meta.has(id));
  while (more.length) {   // a step back at a time, each file read once
    const got = await inChunks(more, 'files', (l) => `presence_media?id=in.(${l})&site_id=eq.${siteId}&select=id,metadata`);
    for (const id of more) { const row = got.find((r) => low(r.id) === id); meta.set(id, row ? row.metadata || {} : null); }
    more = uniq(more.flatMap((id) => originalsOf(meta.get(id)))).filter((id) => !meta.has(id));
  }
  const ids = [...meta.keys()].filter((id) => meta.get(id));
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
  return (file) => {
    const customers = new Set<string>(), seen = new Set<string>(), next = [low(file)];
    let unsure = false;
    for (let id = next.pop(); id !== undefined; id = next.pop()) {
      if (seen.has(id)) continue;   // two that each took the other's place
      seen.add(id);
      const notes = meta.get(id);
      if (!notes) { unsure = true; continue; }
      own.get(id)?.forEach((c) => customers.add(c));
      // a photo a website was started with came from its owner's answers and is that website's (agency/site_start.ts)
      if (isClientUpload({ metadata: notes } as unknown as Asset) && !uuid(notes.upload_customer) && !notes.copied_from) unsure = true;
      for (const from of originalsOf(notes)) {
        // what was written as it was made counts while the original is there too: a replaced receipt's cost has moved to the
        // new version, and the old one, kept a week, says nothing any more
        const was = ownersNoted(notes, from);
        was?.forEach((c) => customers.add(c));
        if (meta.get(from)) next.push(from); else if (!was) unsure = true;
      }
    }
    return { customers, unknown: unsure && !customers.size };
  };
}

/** Whose each file is now, as customer ids: none, the studio's own; null, nobody can tell. A read that fails throws. */
export async function customersOfFiles(siteId: string, files: Array<{ id: string; metadata?: FileRow['metadata'] }>): Promise<(id: string) => string[] | null> {
  const of = await ownersOf(siteId, files);
  return (id) => { const { customers, unknown } = of(id); return unknown ? null : [...customers]; };
}

/** Whose each of these is, as the Files page and the photo pickers show it (builder item 1229): one customer to a file,
 *  named as the files on their projects are, and the ones nobody can tell. A website with no customers of its own has
 *  nothing to ask about. A read that fails throws. */
export async function ownersToShow(siteId: string, files: FileRow[]): Promise<{ by: Map<string, { client_id: string; client_name: string }>; unknown: Set<string> }> {
  const of = await customersOfFiles(siteId, files), who = new Map(files.map((f) => [f.id, of(f.id)]));
  const [clients, any] = await Promise.all([
    inChunks(uniq([...who.values()].map((w) => w?.[0] || '')), 'customers', (l) => `clients?id=in.(${l})&select=id,name`),
    [...who.values()].includes(null) ? svc(`presence_service_links?agency_site_id=eq.${siteId}&select=project_id&limit=1`).then((r) => mustRows(r, 'project links')) : [],
  ]);
  return {
    by: new Map([...who].flatMap(([id, w]) => (w && w[0] ? [[id, { client_id: w[0], client_name: String(clients.find((c) => low(c.id) === w[0])?.name || '').trim() }] as [string, { client_id: string; client_name: string }]] : []))),
    unknown: new Set(any.length ? [...who].flatMap(([id, w]) => (w ? [] : [id])) : []),
  };
}

/** What a copy keeps about the files it was made from, written as it is made: whose each one was. What it knew already
 *  stays when the original is gone; one that can't be told, or read, gets no line, and the copy is made all the same. */
export async function originalOwners(siteId: string, notes: Record<string, unknown>): Promise<Record<string, string[]>> {
  const from = originalsOf(notes), out: Record<string, string[]> = {};
  const now = from.length ? await customersOfFiles(siteId, from.map((id) => ({ id }))).catch((e) => { console.error(`[files] whose original: ${String((e as Error)?.message || e)}`); return null; }) : null;
  for (const id of from) {
    const known = (now && now(id)) || ownersNoted(notes, id);
    if (known) out[id] = known;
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

/** Whose each file is, to everyone who would get it (`who`): theirs when each of them has a claim on it, the studio's
 *  own, a customer's (named), or nobody can tell. `who` null: all the studio's clients, so a customer's file is never everybody's. */
async function whoseAre<T extends FileRow>(siteId: string, files: T[], who: () => Promise<Reader[] | null>, onPage = false): Promise<FileFor<T>[]> {
  if (!files.length) return [];
  const [ownerOf, readers] = await Promise.all([ownersOf(siteId, files), who()]);
  const owners = new Map(files.map((f) => [low(f.id), ownerOf(f.id)]));
  const all = uniq([...owners.values()].flatMap((o) => [...o.customers]));
  const toName = () => all.filter((id) => onPage || !readers || !readers.every((r) => r.customers.has(id)));
  const others = toName();
  const clients = await inChunks(others, 'customers', (l) => `clients?id=in.(${l})&select=id,name,email,contact_email`);
  // the same person saved twice: an email to a customer's own address is an email to that customer. A page is for a client's
  // website, and two clients can have one address on file, so there it doesn't make them one
  if (!onPage) for (const r of readers || []) {
    const mails = r.emails.map(low).filter(Boolean);
    for (const k of clients) if (mails.includes(low(k.email)) || mails.includes(low(k.contact_email))) r.customers.add(low(k.id));
  }
  const strangers = toName();
  // the business's name, as Customers shows it; only words, so a failed read falls back to the customer's own
  const sites = strangers.length ? await inChunks(strangers, 'customer sites', (l) => `presence_service_links?agency_site_id=eq.${siteId}&customer_client_id=in.(${l})&customer_site_id=not.is.null&select=customer_client_id,customer_site_id`).catch(() => []) : [];
  const named = strangers.length ? await loadCustomerNames(siteId, strangers.map((id) => ({ clientId: id, clientName: clients.find((k) => low(k.id) === id)?.name, customerSiteId: sites.find((s) => low(s.customer_client_id) === id)?.customer_site_id || null }))).catch(() => ({} as Record<string, { name: string }>)) : {};
  const nameOf = (id: string) => { const n = named[id]?.name; return n && n !== 'Customer' ? n : String(clients.find((k) => low(k.id) === id)?.name || '').trim() || 'another customer'; };
  return files.map((file) => {
    const { customers, unknown } = owners.get(low(file.id))!, own = [...customers];
    if (!own.length) return { file, whose: unknown ? 'unknown' as const : 'studio' as const, customer: '' };
    const theirs = !!readers && readers.every((r) => own.some((c) => r.customers.has(c)));
    if (theirs && !onPage) return { file, whose: 'theirs' as const, customer: '' };
    const first = (theirs && own.find((c) => readers!.some((r) => r.customers.has(c)))) || own[0];
    return { file, whose: theirs ? 'theirs' as const : 'other' as const, customer: nameOf(first), ...(onPage && own.length > 1 ? { others: own.length - 1 } : {}) };
  });
}

/** Whose each file is, to somebody writing to `to`: theirs, the studio's own, or another customer's (named). */
export async function filesFor<T extends FileRow>(siteId: string, to: FileRecipient, files: T[]): Promise<FileFor<T>[]> {
  let mine = new Set<string>();
  const list = await whoseAre(siteId, files, async () => [{ customers: mine = await customersOf(siteId, to), emails: [to.email] }]);
  const them = [...mine, uuid(to.contact_id)];
  return list.map((x) => (x.whose === 'unknown' && mayGoTo(x.file.metadata).some((id) => them.includes(id)) ? { ...x, saidYes: true as const } : x));
}

/** Sales item 529: who a file may go to by email though nobody can tell whose it is: the customers the studio said yes for (a
 *  person who is no customer yet: them), kept on the file so the same question isn't asked at every email. It says nothing
 *  about whose the file is: only `filesFor` reads it, and only while that can't be told. A copy never gets it. */
const mayGoTo = (notes: FileRow['metadata']): string[] => { const all = (notes || {}).may_go_to; return Array.isArray(all) ? all.map(uuid) : []; };
/** Keep the yes just given for these files as they went to `to`. */
export async function rememberYes(siteId: string, to: FileRecipient, ids: string[]): Promise<void> {
  const customers = to.client_id ? [uuid(to.client_id)] : [...await customersOf(siteId, to)], who = customers.length ? customers : [uuid(to.contact_id)];
  for (const id of ids) for (let go = 0; go < 3; go++) {   // written on the notes as they were read, so a name given meanwhile stays
    const row = `presence_media?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null`, m = mustRows<any>(await svc(`${row}&select=metadata,updated_at&limit=1`), 'the file')[0];
    if (!m) break;
    const metadata = { ...(m.metadata || {}), may_go_to: uniq([...mayGoTo(m.metadata), ...who]).slice(-200) };
    if (mustRows(await svc(`${row}&updated_at=eq.${encodeURIComponent(String(m.updated_at))}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ metadata }) }), 'the file').length) break;
  }
}

/** Who sees a page: null when every client does, else each chosen website as the customer it belongs to. */
async function pageReaders(siteId: string, who: 'all' | string[]): Promise<Reader[] | null> {
  if (who === 'all') return null;
  const [sites, links] = await Promise.all([
    inChunks(who, 'websites', (l) => `presence_sites?id=in.(${l})&select=id,client_id`),
    inChunks(who, 'website links', (l) => `presence_service_links?agency_site_id=eq.${siteId}&customer_site_id=in.(${l})&status=eq.active&select=customer_site_id,customer_client_id`),
  ]);
  const each = who.map(low).map((id) => new Set(uniq([...sites.filter((s) => low(s.id) === id).map((s) => uuid(s.client_id)), ...links.filter((l) => low(l.customer_site_id) === id).map((l) => uuid(l.customer_client_id))])));
  return each.map((customers) => ({ customers, emails: [] }));
}
/** Whose each file is, on a page for every client or for the chosen ones' websites (sales item 448). */
export const filesForPage = <T extends FileRow>(siteId: string, who: 'all' | string[], files: T[]): Promise<FileFor<T>[]> =>
  whoseAre(siteId, files, () => pageReaders(siteId, who), true);

/** The files that wait for a yes, as a refusal names them. `unknown`: nobody can tell whose it is, and the page says so
 *  (one opened before it knew reads "somebody's file"). */
export const filesToAsk = (list: FileFor[]) => list.filter((x) => x.whose === 'other' || (x.whose === 'unknown' && !x.saidYes)).map((x) => ({
  id: x.file.id, name: studioFileName(x.file), customer: x.customer || 'somebody', ...(x.others ? { others: x.others } : {}), ...(x.whose === 'unknown' ? { unknown: true } : {}),
}));
export type FileToAsk = ReturnType<typeof filesToAsk>[number];

/** A file's name as Files shows it to the studio (never for a customer's eyes: lib/dam.ts displayName). */
export const studioFileName = (f: FileRow): string => displayName(f as unknown as Asset, { fromAltText: true });

/** The most files a list to pick from holds, newest first (a site holds 500). */
export const LIST_MAX = 1000;
export interface FileToPick { id: string; name: string; bytes: number | null; whose: string; customer?: string; others?: number }
/** A studio's files to pick from: theirs first, then the studio's own, the other customers', and the ones nobody can tell. Never a private one.
 *  `more`: there are older files than these. */
async function toPick(siteId: string, whose: (files: FileRow[]) => Promise<FileFor[]>): Promise<{ files: FileToPick[]; more: boolean }> {
  const all = await readAll<FileRow & { client_private?: boolean }>(`presence_media?site_id=eq.${siteId}&deleted_at=is.null&select=id,storage_path,alt_text,mime,bytes,metadata,client_private`, { order: 'created_at.desc', what: 'files', max: LIST_MAX });
  const sorted = await whose(all.rows.filter((m) => m.client_private !== true));
  const rank = { theirs: 0, studio: 1, other: 2, unknown: 3 };
  return { more: all.cut, files: sorted.sort((a, b) => rank[a.whose] - rank[b.whose]).map((x) => ({
    id: x.file.id, name: studioFileName(x.file), bytes: typeof x.file.bytes === 'number' ? x.file.bytes : null, whose: x.whose,
    ...(x.customer ? { customer: x.customer } : {}), ...(x.others ? { others: x.others } : {}),
  })) };
}
/** The Email box's From Files. */
export const filesToPick = (siteId: string, to: FileRecipient) => toPick(siteId, (files) => filesFor(siteId, to, files));
/** "Add a file" on a page for the studio's clients (sales item 448). */
export const filesToPickForPage = (siteId: string, who: 'all' | string[]) => toPick(siteId, (files) => filesForPage(siteId, who, files));
