// ── Builder item 716 (review Dec 13, L06 #14g): forms that can never be sent ─────────────────────
// Kept apart from lib/forms.ts, which loads at every start: only a sections save reads this
// (routes/content.ts, a dynamic import), so the start-up code stays small. Pure.
import { heldQuestions, normalizeFormDefinition } from './forms.ts';

/** Builder item 716 (review Dec 13, L06 #14g): the forms in a sections save that ask for neither
 *  an email nor a phone. Such a form can never be sent (validateFormValues answers need_contact);
 *  the editor stops one, the server let it be saved. Home sections, each page's, and a Blocks
 *  section's forms. `key` tells one form as saved from another. Pure. */
export function formsWithoutContact(save: { blocks?: unknown; pages?: unknown } | null | undefined): Array<{ id: string; title: string; key: string }> {
  const out: Array<{ id: string; title: string; key: string }> = [];
  const look = (raw: unknown) => {
    const r = raw && typeof raw === 'object' ? normalizeFormDefinition(raw) : null;
    if (!r || !r.ok || !r.form.fields.length) return;
    if (r.form.fields.some((f) => f.type === 'email' || f.type === 'phone')) return;
    // builder item 1242: its email or phone question is there and waits for its words; the publish list says so
    if (heldQuestions({ ...(raw as object), type: 'form' }).some((q) => q.mute)) return;
    out.push({ id: r.form.id, title: r.form.title || 'Untitled form', key: `${r.form.id}\u0000${JSON.stringify(r.form.fields)}` });
  };
  const walk = (blocks: unknown) => {
    for (const b of Array.isArray(blocks) ? blocks.slice(0, 200) : []) {
      if (!b || typeof b !== 'object') continue;
      const x = b as { type?: unknown; items?: unknown };
      if (x.type === 'form') look(b);
      if (x.type === 'stack' && Array.isArray(x.items)) for (const it of x.items) if (it && typeof it === 'object' && (it as { kind?: unknown }).kind === 'form') look((it as { form?: unknown }).form);
    }
  };
  walk(save?.blocks);
  for (const p of Array.isArray(save?.pages) ? save!.pages as unknown[] : []) walk((p as { blocks?: unknown } | null)?.blocks);
  return out;
}
