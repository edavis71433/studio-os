// ── Domain transfer plans (M14) — PURE ──────────────────────────────────────
// Transfers in both directions, as first-class plans with visible progress
// (each step markable done). The OUT direction is deliberately as good as the
// IN direction: the customer's domain is theirs, and leaving must be as
// guided as arriving — that is the ownership guarantee made operational.
// The registrar adapter stays honest: every step is guided until a
// registrar API adapter ships; then steps flip to automated, same plan shape.
import type { InfraPlan, PlanStep } from './plans.ts';

const step = (what: string, why: string, automated = false): PlanStep => ({ what, why, automated, done: false });

// Builder item 707 (review L11 #15): the words follow where the domain is really kept. "Unlock it
// here" and "the platform keeps DNS answering" were only true for a domain the studio keeps, and
// the plan was offered for every domain, most of them bought at GoDaddy or Squarespace.
/** Where a domain is kept: on the studio's Name.com account, or at the company that sold it. */
export interface DomainKeep { studioKeeps: boolean; seller: { company: string; sign_in: string } | null }

/** Moving a domain in needs the studio's Name.com account; with none set up there is nothing
 *  to move it to, so this throws and the route says so. */
export function planTransferIn(domain: string, opts: { namecomReady: boolean } = { namecomReady: false }): InfraPlan {
  if (!opts.namecomReady) throw new Error('namecom_not_set_up');
  return {
    kind: 'domain_transfer_in',
    title: `Bring ${domain} under one roof`,
    summary: `The domain moves to Name.com, on your studio’s account. The website and email keep working the whole time: a transfer moves the name’s paperwork, not its records.`,
    steps: [
      step(`Unlock ${domain} at the current registrar`, 'Registrars lock domains against theft; a transfer needs the lock lifted for a few days.'),
      step('Request the transfer code (EPP/auth code) from the current registrar', 'The code proves the owner approves the move — only you can get it.'),
      step('Start the transfer at the destination and enter the code', 'This begins the registry-level move; it typically completes in 5–7 days.'),
      step('Approve the confirmation email', 'Registrars email the owner a confirmation; approving it can speed things to hours.'),
      step('The platform watches until the registry confirms, then re-verifies expiry monitoring', 'Transfers add a year of registration; the expiration observer picks up the new date.', true),
    ],
    risk: 'Low. DNS keeps answering throughout; the only real risk is starting a transfer inside 60 days of registration or a previous transfer, which registries refuse — check the date first.',
    reversible: true,
    rollback_note: 'A transfer can be cancelled before completion, and the domain can always be transferred back out later — same steps, other direction.',
    requires_approval: true,
  };
}

export function planTransferOut(domain: string, keep: DomainKeep = { studioKeeps: false, seller: null }): InfraPlan {
  const first = keep.studioKeeps
    ? step(`Ask your studio for ${domain}’s transfer code`, `${domain} is kept at Name.com on your studio’s account, so your studio unlocks it there and sends you the code. The code is yours on request, always.`)
    : keep.seller
      ? step(`Sign in to ${keep.seller.company}${keep.seller.sign_in ? ` (${keep.seller.sign_in})` : ''}, unlock ${domain} and ask for its transfer code`, 'Domains are locked against theft, and the code proves you approve the move. It is yours on request.')
      : step(`Sign in where ${domain} was bought, unlock it and ask for its transfer code`, 'Domains are locked against theft, and the code proves you approve the move. It is yours on request.');
  return {
    kind: 'domain_transfer_out',
    title: `Move ${domain} wherever you like`,
    summary: `Your domain is yours: this plan walks the move to any registrar you choose. The website and email keep working as long as their records come along, and one step makes sure they do. Everything you own here (content, media, data) stays exportable at any time.`,
    steps: [
      first,
      step('Before you start, copy the domain’s records to the new company if the old one keeps them', 'The records keep the website and email working. If the company you’re leaving also keeps the records, they stop when the move finishes, so the new company needs the same ones first.'),
      step('Start the transfer at your new registrar and enter the code', 'The registry handles the move; typically 5 to 7 days.'),
      step('Approve the confirmation email', 'Approving speeds the move.'),
    ],
    risk: 'Low, once the records are with the new company. Nothing about the website itself changes; only where the name is registered.',
    reversible: true,
    rollback_note: 'Cancel before completion, or transfer back any time. Leaving is a supported workflow, not an exception.',
    requires_approval: true,
  };
}
