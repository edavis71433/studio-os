// ── Builder item 531: the platform's own mailing address, for the foot of its emails ──
// The law on commercial email asks each one for a valid physical postal address: a street
// address or a registered box. The platform's line used to be a town ("Davis Digital Studio LLC
// · Burbank, California"). PLATFORM_POSTAL_ADDRESS is the platform's full mailing address on one
// line, set as a server secret once Eric gives it; until then the town line stands. Read when it
// is used, never when this module loads. Pure on the environment.
export const PLATFORM_POSTAL_TOWN = 'Davis Digital Studio LLC · Burbank, California';

/** The platform's full mailing address, or '' while PLATFORM_POSTAL_ADDRESS isn't set. One line, at most 200 characters. */
export function platformPostalAddress(): string {
  return String(Deno.env.get('PLATFORM_POSTAL_ADDRESS') || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}
/** The line at the foot of the platform's own mail: its full address when set, else the town line. */
export function platformPostalLine(): string {
  return platformPostalAddress() || PLATFORM_POSTAL_TOWN;
}
