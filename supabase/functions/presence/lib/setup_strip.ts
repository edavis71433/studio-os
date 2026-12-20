// ── The setup strip on Home (sales item 105, Nov 2026) ─────────────────────────
// Salesforce shows "Finish these 3 steps" until they're done, and it can be hidden.
// Ours sits under the greeting on Home: the few things a studio sets up once, each
// checked against the real thing (nothing is ticked by hand), each with the one
// button that does it. It goes by itself once every step is done, and Hide puts it
// away for the whole studio (a reserved row, lib/reserved_store.ts). A step whose
// check couldn't be read is left off rather than shown as not done. Pure.
// Builder 802 (round ten, Dec 2026): Home shows the next three steps, not ten at once (Figma 1:2), and a step
// that is only a switch isn't set-up: the follow-ups and AI help are choices in Settings, where they stay. Ten
// cards pushed the customers off the first screen (the Dec 15 ease-of-use review).

export type SetupKey = 'business' | 'logo' | 'services' | 'contact' | 'deal' | 'goal' | 'followups' | 'ai' | 'portal' | 'twostep';
export interface SetupStep { key: SetupKey; title: string; why: string; act: string; href: string; done: boolean }

export const SETUP_STEPS: ReadonlyArray<Omit<SetupStep, 'done'>> = [
  // sales item 195: it names the Studio profile boxes it checks (businessDetailsDone), the page it opens
  { key: 'business', title: 'Your business details', why: 'Studio name, email, where you work from and who signs your agreements', act: 'Fill them in', href: '/settings.html#studio' },
  { key: 'logo', title: 'Your logo', why: 'On emails, invoices and the client portal', act: 'Choose it', href: '/files.html' },
  { key: 'services', title: 'Services and prices', why: 'Proposals fill themselves in', act: 'Add a service', href: '/pipeline.html?services=1' },
  { key: 'contact', title: 'Your first contact', why: 'Add one, or bring in a list', act: 'Add a contact', href: '/contacts.html?add=1' },
  { key: 'deal', title: 'Your first deal', why: 'Pipeline follows it to Won', act: 'Add a deal', href: '/pipeline.html' },
  { key: 'goal', title: 'A monthly goal', why: 'Home and Pipeline track it for you', act: 'Set a goal', href: '/settings.html#goal' },   // sales item 94
  // builder 802: sales item 209's two switches (Turn on your follow-ups, Turn on AI help) left the strip: a switch is a
  // choice in Settings, not something to set up, and they made ten steps
  { key: 'portal', title: 'Your client portal', why: 'A welcome note and what clients see, before they do', act: 'Set it up', href: '/client-portal.html' },   // builder item 342
  { key: 'twostep', title: 'Add two-step sign-in', why: 'A code from your phone as well as your password, so a password alone gets nobody in', act: 'Add it', href: '/settings.html#security' },   // sales item 209
];

/** Sales item 195: "Your business details" is done only when every Studio profile box it names is
 *  filled: the studio name and email, where you work from (the identity row) and who signs agreements
 *  (the settings row). Either row unread is null: the step is left off, never ticked. Pure. */
export function businessDetailsDone(ident: Record<string, unknown> | null | undefined, settings: Record<string, unknown> | null | undefined, readOk: boolean): boolean | null {
  if (!readOk) return null;
  const has = (v: unknown) => !!String(v ?? '').trim();
  return has(ident?.business_name) && has(ident?.email) && has(ident?.service_area) && has(settings?.signs_as_name);
}

/** Sales item 209: whether the follow-ups are on. The enquiry follow-ups are the one the step
 *  names; the settings row unread (or from before 0175) is null, and the step is left off. Pure. */
export function followupsOn(settings: Record<string, unknown> | null | undefined, readOk: boolean): boolean | null {
  if (!readOk || !settings || !('enquiry_followups' in settings)) return null;
  return settings.enquiry_followups === true;
}

/** The steps, in order, from what was found: true done, false not yet, null (or missing)
 *  couldn't be checked, so that step is left off. */
export function setupSteps(facts: Partial<Record<SetupKey, boolean | null>>): SetupStep[] {
  const out: SetupStep[] = [];
  for (const s of SETUP_STEPS) {
    const f = facts[s.key];
    if (f === true || f === false) out.push({ ...s, done: f });
  }
  return out;
}

/** Builder 802: how many steps Home shows at once. */
export const SETUP_NEXT_SHOWN = 3;
/** Builder 802: the steps still to do, in order: the first SETUP_NEXT_SHOWN, and how many are left in all. Pure. */
export function setupNext(steps: SetupStep[]): { next: SetupStep[]; left: number } {
  const todo = steps.filter((s) => !s.done);
  return { next: todo.slice(0, SETUP_NEXT_SHOWN), left: todo.length };
}

/** Whether Home shows the strip: something is left to do and nobody hid it. */
export function setupShows(steps: SetupStep[], hidden: boolean): boolean {
  return !hidden && steps.some((s) => !s.done);
}

/** The stored choice: hidden, by whom and when. Anything else reads as not hidden. */
export function setupHidden(stored: unknown): boolean {
  return !!stored && typeof stored === 'object' && (stored as { hidden?: unknown }).hidden === true;
}
