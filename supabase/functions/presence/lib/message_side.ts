// ── Which side wrote a message, the studio's or the client's (builder item 1041) ──
// A message's `author_kind` can't say. It holds the kind of sign-in, and a studio's owner, a teammate and a customer all
// have the same one: only platform staff have another. So the studio's own words read "The client sent a message" on the
// customer's record, "Client" in the Inbox, and left an answered request under Needs reply. What does say it:
//   · a message on a project writes an event with its id and who it is from (routes/project_comms.ts,
//     routes/client_delivery.ts, routes/inbound_email.ts);
//   · a reply in a request is filed under the person who asked when it is theirs, whichever way it came in.
// Pure.
import { UUID_RE } from './uuid.ts';

export type Side = 'client' | 'studio';
interface Said { id?: unknown; author?: unknown; author_kind?: unknown }
/** Any kind but the shared one is the studio's. */
const platform = (m: Said) => !!m?.author_kind && !['client', 'customer'].includes(String(m.author_kind));
/** A sign-in or an address, which can be compared; a bare name can't. */
const key = (v: unknown) => { const s = String(v || ''); return s.includes('@') || UUID_RE.test(s) ? s.toLowerCase() : ''; };

/** A reply in a support request: the client's when whoever asked wrote it. With no writer kept, as it was read before. */
export function replySide(m: Said, requester: unknown): Side {
  if (platform(m)) return 'studio';
  const wrote = key(m?.author), asked = key(requester);
  return wrote && asked && wrote !== asked ? 'studio' : 'client';
}

/** Each project message's side, by its id, from the events they wrote. */
export function sidesFrom(events: Array<{ detail?: any }> | null | undefined): Map<string, Side> {
  const out = new Map<string, Side>();
  for (const e of events || []) {
    const id = String(e?.detail?.message_id || ''), from = e?.detail?.from;
    if (id && (from === 'client' || from === 'studio')) out.set(id, from);
  }
  return out;
}

/** A message on a project. When its event can't be read, the reader's own words are still the studio's. */
export function messageSide(m: Said, sides: Map<string, Side>, reader = ''): Side {
  return sides.get(String(m?.id || '')) || (platform(m) || (reader && String(m?.author || '') === reader) ? 'studio' : 'client');
}
