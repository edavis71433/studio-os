// ── Many rows by their ids or their addresses, read strictly (sales items 210 and 417) ──
// A read that fails throws ReadFailed, so nobody takes it for "none". Forty to a read, so its address stays short.
import { readAll, svc } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { emailsMatch } from './contact_email.ts';
import { tableMissing } from './table_missing.ts';

export type Row = Record<string, any>;
const CHUNK = 40;
export const ids = (list: unknown[]): string[] => [...new Set(list.map((x) => String(x || '')).filter((x) => UUID_RE.test(x)))];
export const chunks = <T>(list: T[], n = CHUNK): T[][] => { const out: T[][] = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; };
/** Every row whose `col` is one of these ids, or ReadFailed. */
export async function byIds(path: string, col: string, vals: string[], order = 'created_at.asc'): Promise<Row[]> {
  return (await Promise.all(chunks(vals).map((c) => readAll<Row>(`${path}&${col}=in.(${c.join(',')})`, { order })))).flatMap((r) => r.rows);
}
/** Every row for these addresses, whatever their capitals, or ReadFailed. */
export async function byEmails(path: string, col: string, emails: string[], order = 'created_at.asc'): Promise<Row[]> {
  return (await Promise.all(chunks(emails).map((c) => readAll<Row>(`${path}&${emailsMatch(c, col)}`, { order })))).flatMap((r) => r.rows);
}
export const newest = (list: Array<string | null | undefined>): string | null => list.filter((t): t is string => !!t).sort().pop() || null;
export const ms = (v: unknown): number => Date.parse(String(v ?? '')) || 0;
export const byId = (rows: Row[]): Map<string, Row> => new Map(rows.map((r) => [String(r.id), r]));
/** What a read found, or nothing when the database doesn't have that table yet. Any other failure is a failed read. */
export async function orNoTable(table: string, read: Promise<{ rows: Row[] }>): Promise<Row[]> {
  try { return (await read).rows; } catch (e) {
    if (tableMissing(await svc(`${table}?select=*&limit=1`).catch(() => null))) return [];
    throw e;
  }
}
