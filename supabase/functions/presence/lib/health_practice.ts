// ── Builder item 555: health practices ask for a call back, and bookings name no treatment ──
// A dentist's booking with a name and "root canal" in it may be protected health information,
// and none of the companies Studio OS runs on is under a health-data contract. Decided Nov 30:
// a health practice's site asks for a call back instead of a message (name, phone and the best
// time to call, with the line "Please don't include medical details"), and its bookings keep no
// treatment name: a visitor picks a visit by its length, the booking is stored as "30-minute
// appointment", and the booking form has no box for a note. What the terms say about it is the
// lawyer's to write (the builder list's section 1b); nothing here is legal wording.
//
// Pure: no I/O, no clock. Imports nothing, so the published pages, the booking route and the
// editor's answers can all ask the one question the same way.

/** The kinds of business that are health practices (lib/starter_layouts.ts files them under the
 *  medical starting layout). A vet is left out on purpose: a vet's patients are animals, so a
 *  visit there is not a health record about a person, and their bookings keep their names. */
export const HEALTH_KINDS: ReadonlySet<string> = new Set(['medical', 'dental', 'chiropractor', 'optometry', 'medical_generic']);

/** Is a site of this kind of business a health practice? */
export function isHealthPractice(industryKey: unknown): boolean {
  return HEALTH_KINDS.has(String(industryKey ?? '').trim().toLowerCase());
}

/** The line every form on a health practice's site carries, in place of the usual one. */
export const HEALTH_LINE = 'Please don’t include medical details.';
/** The usual line under a site's forms (lib/forms.ts renderForm and the Contact page's form). */
export const FORM_PRIVACY_LINE = 'Please don’t include sensitive personal, financial, or medical information.';

/** The id the built-in "Request a call back" form posts with; the form route knows it
 *  (lib/forms.ts CALL_BACK_FORM) even when the site keeps no form of that name. */
export const CALL_BACK_ID = 'call_back';
/** The choices for when to call. */
export const CALL_TIMES = ['Morning', 'Afternoon', 'Evening', 'Any time'] as const;

/** A visit by its length, the name a health practice's booking keeps: "30-minute appointment",
 *  "1-hour appointment", "90-minute appointment". */
export function visitName(durationMin: unknown): string {
  const n = Math.round(Number(durationMin));
  if (!Number.isFinite(n) || n <= 0) return 'Appointment';
  if (n % 60 === 0) return `${n / 60}-hour appointment`;
  return `${n}-minute appointment`;
}

export interface BookableType { id: string; name: string; duration_min: number; price_cents?: number | null; description?: string | null; sort_order?: number }
/** What a health practice's booking page offers: one visit for each length, named by its length,
 *  with no description or price (either can name a treatment); the first service of each length
 *  stands for it. Other sites' services come back as they are. Pure. */
export function bookableTypes<T extends BookableType>(types: T[], health: boolean): T[] {
  if (!health) return types;
  const seen = new Set<number>();
  const out: T[] = [];
  for (const t of types) {
    const d = Math.round(Number(t.duration_min)) || 0;
    if (seen.has(d)) continue;
    seen.add(d);
    out.push({ ...t, name: visitName(d), description: '', price_cents: null });
  }
  return out;
}

/** Builder item 555 (live check, Dec 21): on a made-up dental practice's Book a visit page the picker offered
 *  "30-minute appointment", while "What you can book" under it (the ready-made page's cards, id bookable) named each
 *  treatment with its price. On a health practice's site that section keeps only the visits named by their length;
 *  with none left it draws nothing. Every block keeps its place, as the editor finds a section by its place. Other
 *  sites' blocks come back as they are. Pure. */
const VISIT_HEADING = /^(?:\d+-(?:minute|hour) appointment|Appointment)$/;
const BOOKABLE_ID = /^(?:cards_)?bookable(?:_\d+)?$/;
export function withoutTreatmentNames<T>(blocks: T[] | undefined, health: boolean): T[] | undefined {
  if (!health || !Array.isArray(blocks)) return blocks;
  return blocks.map((b) => {
    const x = b as unknown as { type?: string; id?: string; cards?: Array<{ heading?: string }> } | null;
    if (!x || x.type !== 'cards' || !BOOKABLE_ID.test(String(x.id || '')) || !Array.isArray(x.cards)) return b;
    return { ...x, cards: x.cards.filter((c) => VISIT_HEADING.test(String(c?.heading || '').trim())) } as unknown as T;
  });
}

/** A form's fixed line on a health practice's site: every page's usual line is swapped for
 *  HEALTH_LINE. Other sites' pages come back as they are. Pure. */
export function withHealthLine(html: string, health: boolean): string {
  return health && typeof html === 'string' ? html.replaceAll(FORM_PRIVACY_LINE, HEALTH_LINE) : html;
}

/** Every page of a health practice's site carries HEALTH_LINE under its forms (the Form sections,
 *  the Blocks section's forms and the dialogs a button opens included). Other sites' files come
 *  back as they are, the same object. Pure. */
export function applyHealthLine(fileMap: Record<string, string | Uint8Array>, industryKey: unknown): Record<string, string | Uint8Array> {
  if (!isHealthPractice(industryKey)) return fileMap;
  const out: Record<string, string | Uint8Array> = {};
  for (const [path, body] of Object.entries(fileMap)) out[path] = typeof body === 'string' && path.endsWith('.html') ? withHealthLine(body, true) : body;
  return out;
}
