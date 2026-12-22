// ── The gates a signed-in call passes, loaded together (builder item 761) ─────────────
// presence/index.ts asks for this file when a call gets past the doors that need no sign-in: /status, the scheduler,
// a page's script error, and a visitor's form, booking, review or visit. None of those loads who may do what.
// Only the names the router uses, each from the file that owns it.
export { hostIp } from './host_ip.ts';
export { resolveSeat } from './who_asks.ts';   // builder item 401
export { checkEntitlement, seedEntitlement } from '../middleware/entitlement.ts';
export { featureForRoute, requireFeature, loadEdition } from '../middleware/feature.ts';
export { loadPlan, draftingDenial } from '../commerce/enforce.ts';
export { resolveSiteRoleCached, seedSiteRole } from './workspace.ts';
export { clientHoldStop } from './studio_holds.ts';   // builder items 387 and 438
export { reviewerAllowed, memberWriteGate } from './member_gate.ts';
