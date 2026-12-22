// ── GET/PUT /sales/auto-reminders { documents: true | false } (sales item 390) ──
// Settings, Automations: whether the client gets the one reminder three days after a proposal, agreement or
// estimate goes out (lib/doc_reminders.ts). A studio setting, so a seat needs configure (lib/site_roles.ts).
import { json } from '../../_shared/http.ts';
import { readReservedJsonOrThrow, writeReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { docRemindersOnFrom } from '../lib/doc_reminders.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

export async function handleAutoReminders(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'PUT') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    if (typeof b?.documents !== 'boolean') return json({ error: 'validation', message: 'Say whether the reminder goes.' }, 422, cors);
    const by = principal.email || principal.userId || 'system';
    const ok = await writeReservedJson(site.id, RESERVED_NAMES.docReminders, { on: b.documents, at: new Date().toISOString(), by }, by);
    return ok ? json({ data: { documents: b.documents } }, 200, cors) : json({ error: 'write_failed', message: 'That didn’t save, so nothing changed. Try again.' }, 502, cors);
  }
  try { return json({ data: { documents: docRemindersOnFrom(await readReservedJsonOrThrow(site.id, RESERVED_NAMES.docReminders)) } }, 200, cors); }
  catch { return json({ error: 'read_failed', message: 'That couldn’t load just now.' }, 502, cors); }
}
