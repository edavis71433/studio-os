// ── Agency–Client Bridge — store helpers (Presence CMS Phase 2, P2-D hardening) ─
// The tenant-safe link between an agency-site delivery project and the customer's
// own workspace. ONE authoritative project (on the agency site); the customer
// reaches only their linked, client-visible delivery through this bridge. Used by
// the convert handoff (create project + bridge, idempotent) and the /client/*
// endpoints (resolve which projects a customer may see).
import { appBase } from '../../_shared/app_url.ts';   // builder item 388: every link starts at the app's address
import { svc, mustRows } from './db.ts';
import { siteOrigin } from './site.ts';
import { cutAtWord } from './cut_words.ts';   // sales item 482
import { UUID_RE, UUID_RE as SUPPORT_UUID_RE, UUID_RE as UUID } from './uuid.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const nowIso = () => new Date().toISOString();

async function projectEventRow(siteId: string, projectId: string, kind: string, actor: string, actorKind: string, clientVisible: boolean, detail: Record<string, unknown> = {}) {
  await svc('presence_project_events', { method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ project_id: projectId, site_id: siteId, kind, actor, actor_kind: actorKind, client_visible: clientVisible, detail }) }).catch(() => {});
}

/** Upsert the bridge for a project (idempotent — UNIQUE(project_id)). Enforces the
 *  frozen launch constraint: ONE primary agency per customer. A customer already
 *  owned by a DIFFERENT agency is refused (returns false) — the link is not made. */
export async function ensureBridge(agencySiteId: string, projectId: string, customerClientId: string | null, customerSiteId: string | null, dealId: string | null): Promise<boolean> {
  if (!customerClientId) return false; // a project with no customer (manual studio project) needs no bridge
  // claim the customer's primary agency (first writer wins; PK enforces one-agency)
  await svc('presence_customer_agency?on_conflict=customer_client_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ customer_client_id: customerClientId, agency_site_id: agencySiteId }) }).catch(() => {});
  const owner = rows(await svc(`presence_customer_agency?customer_client_id=eq.${customerClientId}&select=agency_site_id&limit=1`))[0];
  if (owner && owner.agency_site_id !== agencySiteId) return false; // belongs to another agency — refuse (multi-agency is deferred)
  const r = await svc('presence_service_links?on_conflict=project_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    // builder item 615: a customer saved with no site gets one later (linkCustomerSite), so a re-run
    // with no site in hand leaves the stored one alone instead of writing a null over it
    body: JSON.stringify({ agency_site_id: agencySiteId, project_id: projectId, customer_client_id: customerClientId, ...(customerSiteId ? { customer_site_id: customerSiteId } : {}), deal_id: dealId, status: 'active' }),
  });
  return r.ok;
}

/** Builder item 615: a customer saved with no site (Convert, Add a customer) gets one later: their
 *  website (Create website), the workspace their portal needs (Invite), or a workspace for a website
 *  on their own host. What waited without it learns it here, never over a site already set: the
 *  studio's links to them, their converted deals, and the invoices written before. Best-effort. */
export async function linkCustomerSite(studioSiteId: string, clientId: string, siteId: string): Promise<void> {
  if (!UUID_RE.test(String(studioSiteId)) || !UUID_RE.test(String(clientId)) || !UUID_RE.test(String(siteId))) return;
  const fill = (path: string, body: Record<string, string>) => svc(path, { method: 'PATCH', body: JSON.stringify(body) }).catch(() => null);
  await Promise.all([
    fill(`presence_service_links?agency_site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&status=eq.active&customer_site_id=is.null`, { customer_site_id: siteId }),
    fill(`presence_deals?site_id=eq.${studioSiteId}&converted_client_id=eq.${clientId}&converted_site_id=is.null`, { converted_site_id: siteId }),
    fill(`presence_invoices?site_id=eq.${studioSiteId}&customer_client_id=eq.${clientId}&customer_site_id=is.null`, { customer_site_id: siteId }),
  ]);
}

export interface DealForHandoff { id: string; title?: string | null; created_project_id?: string | null; converted_client_id?: string | null; converted_site_id?: string | null; }

/** Idempotently ensure a delivery PROJECT + BRIDGE exist for a converted deal.
 *  Creates the project on the AGENCY site (client_id = the customer), stamps
 *  deal.created_project_id (race-safe), links the bridge, and records a handoff
 *  event. Re-running returns the existing project (never a duplicate). */
export async function ensureProjectForDeal(opts: {
  agencySiteId: string; deal: DealForHandoff; clientId: string | null; customerSiteId: string | null; actor: string; actorKind: string; targetDate?: string | null; customerName?: string;   // the name they were saved under on this press (sales item 495)
}): Promise<{ ok: boolean; project: any | null; idempotent: boolean; conflict?: boolean }> {
  const { agencySiteId, deal, clientId, customerSiteId, actor, actorKind } = opts;
  // builder item 868: someone in Recently deleted comes back first, with the project they had. When that can't be done, nothing is made
  if (clientId && !(await (await import('./deleted_customer.ts')).bringBackDeleted(agencySiteId, clientId, customerSiteId).then(() => true, () => false))) return { ok: false, project: null, idempotent: false };

  // already handed off → return the existing project (+ ensure the bridge)
  if (deal.created_project_id) {
    const had = await svc(`presence_projects?id=eq.${deal.created_project_id}&site_id=eq.${agencySiteId}&deleted_at=is.null&select=*&limit=1`);
    if (!had.ok || !Array.isArray(had.json)) return { ok: false, project: null, idempotent: false };   // builder 954: one that couldn't be read isn't gone, so no second one is made
    let existing = rows(had)[0];
    // builder 954: the date asked for at Start building goes on a project that has none; one it has stays
    if (existing && opts.targetDate && !existing.target_date) existing = rows(await svc(`presence_projects?id=eq.${existing.id}&site_id=eq.${agencySiteId}&target_date=is.null&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ target_date: opts.targetDate }) }))[0] || existing;
    if (existing) { await ensureBridge(agencySiteId, existing.id, clientId, customerSiteId, deal.id); return { ok: true, project: existing, idempotent: true }; }
  }

  // sales item 476: the client reads this name, so it is theirs for the work, never the deal's own title
  const name = await (await import('./client_words.ts')).projectNameForDeal(agencySiteId, deal, clientId, opts.customerName);
  const ins = await svc('presence_projects', { method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: agencySiteId, client_id: clientId, deal_id: deal.id, name, description: '', status: 'active', client_visible: true, ...(opts.targetDate ? { target_date: opts.targetDate } : {}) }) });
  const project = rows(ins)[0];
  if (!project) return { ok: false, project: null, idempotent: false };

  // claim the handoff atomically (UNIQUE created_project_id backs this)
  const claim = await svc(`presence_deals?id=eq.${deal.id}&site_id=eq.${agencySiteId}&created_project_id=${deal.created_project_id ? `eq.${deal.created_project_id}` : 'is.null'}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ created_project_id: project.id }) });
  if (!rows(claim)[0]) { // lost the race → drop our orphan (nameless, so Recently deleted doesn't offer it: builder 954), return the winner
    await svc(`presence_projects?id=eq.${project.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: nowIso(), name: '' }) }).catch(() => {});
    const fresh = rows(await svc(`presence_deals?id=eq.${deal.id}&site_id=eq.${agencySiteId}&select=created_project_id&limit=1`))[0];
    const won = fresh?.created_project_id ? rows(await svc(`presence_projects?id=eq.${fresh.created_project_id}&site_id=eq.${agencySiteId}&deleted_at=is.null&select=*&limit=1`))[0] : null;
    if (won) { await ensureBridge(agencySiteId, won.id, clientId, customerSiteId, deal.id); return { ok: true, project: won, idempotent: true }; }
    return { ok: false, project: null, idempotent: false, conflict: true };
  }

  await ensureBridge(agencySiteId, project.id, clientId, customerSiteId, deal.id);
  // A handed-off project is NOT an empty shell. Before this, a converted deal
  // produced a project with zero tasks, so the record page read "PROGRESS 0% ·
  // 0/0 tasks" forever — progress is COMPUTED from tasks (progressOf), so with
  // none there was no number to move. It starts as the studio's ten-step
  // delivery checklist instead; two of those steps then tick themselves off the
  // facts the system already owns (signing, the deposit). Best-effort and
  // self-guarding — the handoff is complete with or without it.
  await seedProjectChecklist(agencySiteId, project.id);
  // …and the two self-ticking steps are ALREADY TRUE by the time a project
  // exists: the normal order is sign → pay the deposit → convert, so a freshly
  // seeded checklist that started every step at 'todo' would be lying about two
  // facts nobody would ever go back and tick. Reconcile them from the evidence.
  await reconcileChecklistFacts(agencySiteId, deal.id, project.id);
  await projectEventRow(agencySiteId, project.id, 'project_created', actor, actorKind, true, { name: project.name, from_deal: deal.id });
  return { ok: true, project, idempotent: false };
}

// ── customer-side resolution (the /client/* endpoints) ──
export interface Link { project_id: string; agency_site_id: string; customer_client_id: string; }

/** The active links for a customer (by their clients.id). Bounded. Builder 888: a read that failed stops the
 *  step (502, try again). It read as "no links": an empty portal, or a second, empty project for them. */
export async function linksForCustomer(customerClientId: string): Promise<Link[]> {
  if (!customerClientId) return [];
  return mustRows<Link>(await svc(`presence_service_links?customer_client_id=eq.${customerClientId}&status=eq.active&select=project_id,agency_site_id,customer_client_id&order=created_at.desc&limit=200`), 'their links');
}

/** Verify a customer is linked to a specific project; returns the link (with the
 *  agency_site_id the data lives on) or null. This is the tenant-isolation gate
 *  for every /client/* project action. Builder 888: a failed read stops it, never "not yours". */
export async function linkForCustomerProject(customerClientId: string, projectId: string): Promise<Link | null> {
  if (customerClientId && projectId && !(await shownProjects([projectId], '')).length) return null;   // builder 954: hidden from them, or deleted
  if (!customerClientId || !projectId) return null;
  return mustRows<Link>(await svc(`presence_service_links?project_id=eq.${projectId}&customer_client_id=eq.${customerClientId}&status=eq.active&select=project_id,agency_site_id,customer_client_id&limit=1`), 'their link')[0] || null;
}

/** Builder 954: of these projects, the ones still there and shown to the client, so nothing names or opens one the
 *  studio hid or deleted. `studio` is whose projects they are ('' only where a client's links may be of several).
 *  `hiddenToo` is for the studio's own pages: the ones still there, hidden or not.
 *  A read that fails stops the step (ReadFailed, 502): it is never "none". */
export async function shownProjects(ids: unknown[], studio: unknown, hiddenToo = false): Promise<string[]> {
  const want = [...new Set((ids || []).map((x) => String(x || '')))].filter((x) => UUID_RE.test(x));
  if (!want.length) return [];
  return mustRows(await svc(`presence_projects?id=in.(${want.join(',')})${studio ? `&site_id=eq.${studio}` : ''}&deleted_at=is.null${hiddenToo ? '' : '&client_visible=is.true'}&select=id&limit=${want.length}`), 'their projects').map((p) => String(p.id));
}

/** Given an approval / deliverable / survey / support id, resolve the project it
 *  belongs to (on any agency site) then verify the customer is linked to it.
 *  Returns { link, siteId } or null. `table` must be a delivery table with a
 *  project_id column; `parentCol` is the id column to match. */
export async function linkForCustomerVia(customerClientId: string, table: string, id: string, hasProject = true): Promise<{ link: Link; row: any } | null> {
  if (!customerClientId || !id) return null;
  const sel = hasProject ? 'project_id,site_id' : 'site_id';
  const row = mustRows(await svc(`${table}?id=eq.${id}&deleted_at=is.null&select=id,${sel}&limit=1`), 'what they opened')[0];
  if (!row || !row.project_id) return null;
  const link = await linkForCustomerProject(customerClientId, row.project_id);
  return link ? { link, row } : null;
}

/** F3: resolve a requester (their auth uid + email) to THIS agency site's
 *  bridged customer — the write-time client_id stamp for support rows. Matches
 *  the same identities the read paths key on (contacts.auth_user_id →
 *  clients.contact_id; clients.email / contact_email — exact, case-insensitive)
 *  and gates on an ACTIVE service_link to the agency site (tenant-safe: an
 *  unbridged namesake never earns the stamp). Best-effort: null on any failure —
 *  the caller falls back to an unstamped row, never blocks the write. */
export async function clientIdForRequester(agencySiteId: string, requester: { userId?: string | null; email?: string | null }): Promise<string | null> {
  try {
    if (!agencySiteId) return null;
    const email = String(requester?.email || '').trim().toLowerCase();
    const uid = String(requester?.userId || '').trim();
    const candidates: string[] = [];
    if (email && !/[(),*"\\]/.test(email)) {
      const enc = encodeURIComponent(email);
      const byEmail = rows(await svc(`clients?or=(email.ilike.${enc},contact_email.ilike.${enc})&deleted_at=is.null&select=id,email,contact_email&limit=25`))
        .filter((c) => String(c.email || '').toLowerCase() === email || String(c.contact_email || '').toLowerCase() === email);
      for (const c of byEmail) { const id = String(c.id); if (UUID_RE.test(id) && !candidates.includes(id)) candidates.push(id); }
    }
    if (uid && UUID_RE.test(uid)) {
      const contacts = rows(await svc(`contacts?auth_user_id=eq.${uid}&select=id&limit=10`)).map((c) => String(c.id)).filter((id) => UUID_RE.test(id));
      if (contacts.length) {
        for (const c of rows(await svc(`clients?contact_id=in.(${contacts.join(',')})&deleted_at=is.null&select=id&limit=25`))) {
          const id = String(c.id); if (UUID_RE.test(id) && !candidates.includes(id)) candidates.push(id);
        }
      }
    }
    if (!candidates.length) return null;
    const links = rows(await svc(`presence_service_links?agency_site_id=eq.${agencySiteId}&status=eq.active&customer_client_id=in.(${candidates.join(',')})&select=customer_client_id&limit=25`));
    const bridged = new Set(links.map((l) => String(l.customer_client_id)));
    return candidates.find((id) => bridged.has(id)) || null;
  } catch { return null; }
}

// ── Support requests that name nobody (sales review, Nov 2026, B2) ───────────
// A request filed before 0115 (Aug 2026) has no client_id stamp, and its
// requester is the customer's SIGN-IN ID. The read paths matched that id only
// through contacts.auth_user_id, but a customer is usually tied to their
// workspace by EMAIL (my_client_ids() matches clients.email) with no contact
// carrying the id. So five July requests read "A customer" on Home, "Support
// request" in the Inbox, and their customer showed "all clear".
// healSupportOwners resolves such a row the way the sign-in itself resolves —
// the sign-in's email, matched by clientIdForRequester, which also requires an
// ACTIVE bridge to THIS studio — and saves the stamp, so every read that
// prefers it (Inbox, record, project page) agrees from then on. Only rows with
// neither a stamp nor a project are touched (a project names its customer
// already); the stamp is written only where it is still null. A row that
// resolves to no customer comes back with the requester's email, so a page can
// at least say who wrote. Best-effort throughout: never throws.
// read at call time, not import time, so a test (or a cold start) that sets the env late still works
const sbUrlAuth = () => Deno.env.get('SUPABASE_URL') || '';
const sbServiceAuth = () => Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const SIGNIN_EMAIL_TTL_MS = 10 * 60_000;
const signInEmails = new Map<string, { email: string; at: number }>();

/** The email a sign-in id signs in with ('' when unknown). Cached per instance. */
export async function signInEmail(uid: string): Promise<string> {
  const base = sbUrlAuth(); const key = sbServiceAuth();
  if (!SUPPORT_UUID_RE.test(uid || '') || !base || !key) return '';
  const hit = signInEmails.get(uid);
  if (hit && Date.now() - hit.at < SIGNIN_EMAIL_TTL_MS) return hit.email;
  try {
    const r = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(uid)}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const j = r.ok ? await r.json().catch(() => null) : null;
    const email = j && typeof j.email === 'string' ? j.email.trim() : '';
    signInEmails.set(uid, { email, at: Date.now() });
    return email;
  } catch { return ''; }
}

/** The rows healSupportOwners may resolve: no stamp, no project, a requester. Pure. */
export function unownedSupportRows<T extends { id?: unknown; client_id?: unknown; project_id?: unknown; requester?: unknown }>(rowsIn: T[]): T[] {
  return (rowsIn || []).filter((r) => r && r.id && !r.client_id && !r.project_id && String(r.requester || '').trim() !== '');
}

export interface SupportOwners { clientOf: Record<string, string>; emailOf: Record<string, string>; nameOf: Record<string, string> }
// Final pass (Nov 8, batch B): who each requester turned out to be is kept per
// studio for OWNER_TTL_MS — the heal runs on every Home, Inbox and record read,
// and re-asked about requesters nobody could match every time (≈0.5 s). The
// requesters are looked up side by side, and a match stamps all of that
// requester's requests in one write.
const OWNER_TTL_MS = 10 * 60_000;
const requesterOwners = new Map<string, { at: number; cid: string | null; email: string; name: string }>();

/** Item 71 (Nov 8): a request emailed in by a CRM contact (no customer behind it)
 *  read as the bare email address everywhere. The contact's name on THIS studio's
 *  site, matched the way the inbound door matches it (ilike over-matches, so an
 *  exact case-insensitive recheck). '' when there is no such contact. */
async function contactNameOn(agencySiteId: string, email: string): Promise<string> {
  try {
    if (!email || !email.includes('@')) return '';
    const r = await svc(`presence_contacts?site_id=eq.${agencySiteId}&email=ilike.${encodeURIComponent(email.toLowerCase())}&deleted_at=is.null&select=email,name,created_at&order=created_at.asc&limit=5`);
    const hit = rows(r).find((c: any) => String(c.email || '').toLowerCase() === email.toLowerCase() && String(c.name || '').trim());
    return hit ? String(hit.name).trim().slice(0, 120) : '';
  } catch { return ''; }
}
export async function healSupportOwners(agencySiteId: string, rowsIn: Array<{ id?: unknown; client_id?: unknown; project_id?: unknown; requester?: unknown }>): Promise<SupportOwners> {
  const out: SupportOwners = { clientOf: {}, emailOf: {}, nameOf: {} };
  try {
    const todo = unownedSupportRows(rowsIn);
    if (!agencySiteId || !todo.length) return out;
    const byRequester = new Map<string, string[]>();
    for (const r of todo) { const k = String(r.requester).trim(); const ids = byRequester.get(k) || []; ids.push(String(r.id)); byRequester.set(k, ids); }
    if (requesterOwners.size > 2000) requesterOwners.clear();   // a bound, never a correctness rule
    await Promise.all([...byRequester].map(async ([requester, ids]) => {
      const key = `${agencySiteId}:${requester}`;
      let who = requesterOwners.get(key);
      if (!who || Date.now() - who.at > OWNER_TTL_MS) {
        const isUid = SUPPORT_UUID_RE.test(requester);
        const email = isUid ? await signInEmail(requester) : (requester.includes('@') ? requester : '');
        const cid = await clientIdForRequester(agencySiteId, { userId: isUid ? requester : null, email });
        const name = !cid && email ? await contactNameOn(agencySiteId, email) : '';
        who = { at: Date.now(), cid, email, name };
        requesterOwners.set(key, who);
      }
      if (who.cid) {
        for (const id of ids) out.clientOf[id] = who.cid;
        const stamp = ids.filter((id) => SUPPORT_UUID_RE.test(id));
        if (stamp.length) await svc(`presence_support_requests?id=in.(${stamp.join(',')})&site_id=eq.${agencySiteId}&client_id=is.null`, { method: 'PATCH', body: JSON.stringify({ client_id: who.cid }) }).catch(() => {});
      } else if (who.email) { for (const id of ids) { out.emailOf[id] = who.email; if (who.name) out.nameOf[id] = who.name; } }
    }));
  } catch { /* best-effort — a page still renders with what it had */ }
  return out;
}

/** For reads that look requests up BY stamp (the record, the project page): heal
 *  the studio's unstamped, project-less requests first, so they are found. */
export async function healUnstampedSupport(agencySiteId: string): Promise<void> {
  try {
    if (!agencySiteId) return;
    const r = await svc(`presence_support_requests?site_id=eq.${agencySiteId}&client_id=is.null&project_id=is.null&deleted_at=is.null&select=id,client_id,project_id,requester&limit=100`);
    if (r.ok && Array.isArray(r.json) && r.json.length) await healSupportOwners(agencySiteId, r.json as any[]);
  } catch { /* best-effort */ }
}

/** Email the bridged customer about project activity that needs them (a studio
 *  message, an approval request). Without this, the delivery loop stalls unless
 *  the client habitually opens the portal — an approval could sit unseen forever.
 *  Best-effort: resolves project → bridge → customer email; never throws. */
export async function emailBridgedCustomer(agencySiteId: string, projectId: string, subject: string, bodyHtml: string, open?: { approval?: string; optional?: boolean; once?: import('./reminder_once.ts').Once }): Promise<boolean> {
  try {
    // builder item 697: a reminder (open.once) goes once and says what became of it; a read that failed is not "no address"
    const nobody = (read: { ok: boolean }) => { if (open?.once && read.ok) open.once.came = 'nobody'; return false; };
    const linkQ = await svc(`presence_service_links?project_id=eq.${projectId}&agency_site_id=eq.${agencySiteId}&status=eq.active&select=customer_client_id,customer_site_id&limit=1`), link = rows(linkQ)[0];
    if (!link?.customer_client_id) return nobody(linkQ);
    const clientQ = await svc(`clients?id=eq.${link.customer_client_id}&select=email,status&limit=1`), client = rows(clientQ)[0];
    const email = client?.email && client.status !== 'deleted' ? String(client.email) : '';   // sales item 532: a closed account's address is a stand-in, and nobody reads it
    if (!email) return nobody(clientQ);
    // builder item 339: everyone on the client's account hears (the co-owners they added), not one address;
    // item 340: and a tap on the phone that said yes to alerts (best-effort, after the email)
    if (!(await shownProjects([projectId], agencySiteId)).length) return nobody({ ok: true });   // builder 954: hidden from them or deleted, and the button would open nothing (for a reminder that is "nobody", not a failure to try again)
    const others = await accountPeople(String(link.customer_site_id || ''), email);
    const { sendEmail } = await import('../commerce/account.ts');
    const { loadEmailBrand } = await import('./email_brand.ts');
    const brand = await loadEmailBrand(agencySiteId);
    // builder item 488: the tap is titled with the studio's name and says what the email's subject says
    const tap = () => { if (link.customer_site_id) pushAccount(String(link.customer_site_id), pushTitle(brand.name), subject, `/client.html?project=${encodeURIComponent(projectId)}`, open?.approval ? 'portal:needs-you' : 'portal:message'); };
    if (!open?.once) tap();   // a reminder's tap waits until it went: one that is tried again taps once
    // Deep-link straight to the project (client.html honors ?project=) — landing
    // on Home and hunting for the approval was the #1 seam in the email loop.
    // Builder list item 179: an ask for an OK opens that approval itself (the portal
    // falls back to the project when it can't), so the button says what it opens.
    const approval = open?.approval && /^[0-9a-f-]{36}$/i.test(open.approval) ? open.approval : '';
    const btn = `<a href="${appBase()}/client.html?project=${encodeURIComponent(projectId)}${approval ? `&approval=${approval}` : ''}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${approval ? 'Take a look →' : 'Open your project →'}</a>`;
    // critical: this is the "your project needs you" nudge — an opted-out client's
    // approval/message must still reach them (bounces still suppress). Builder item 437: a
    // reminder about it (open.optional) is ordinary mail, which an unsubscribe stops.
    const critical = open?.optional !== true;
    if (open?.once) {
      const went = await (await import('./reminder_once.ts')).sendOnce(open.once, [email, ...others], (person, more) => sendEmail(person, subject, `${bodyHtml}<p class="cta">${btn}</p>`, brand, { critical, asBusiness: true, siteId: agencySiteId, ...more }));
      if (went) tap();
      return went;
    }
    const sent = await sendEmail(email, subject, `${bodyHtml}<p class="cta">${btn}</p>`, brand, { critical, asBusiness: true, siteId: agencySiteId });
    for (const o of others) sendEmail(o, subject, `${bodyHtml}<p class="cta">${btn}</p>`, brand, { critical, asBusiness: true, siteId: agencySiteId }).catch(() => false);
    return sent;
  } catch { return false; }
}

/** Builder item 339: the other people on a client's account (active Co-owner seats on their own
 *  site, lib/workspace.ts), by email, without the owner's own address. Never throws. */
export async function accountPeople(customerSiteId: string, ownerEmail: string): Promise<string[]> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(customerSiteId)) return [];
    const q = await svc(`presence_site_members?site_id=eq.${customerSiteId}&status=eq.active&role=eq.business_owner&select=email&limit=20`);
    const mine = String(ownerEmail || '').trim().toLowerCase();
    return Array.from(new Set(rows(q).map((m) => String(m.email || '').trim().toLowerCase()).filter((e) => e && e !== mine && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))));
  } catch { return []; }
}
/** Builder item 340: a tap on the phones that said yes (the subscriptions a client's own site
 *  holds, routes/push.ts). Best-effort, never awaited by a caller. Builder item 488: these are the
 *  only taps a client gets, the portal's own "needs you" and "new message"; the title is the
 *  studio's name and the words are the email's subject, so it reads once, never "Studio OS". */
export function pushAccount(customerSiteId: string, title: string, body: string, path: string, tag: 'portal:needs-you' | 'portal:message' = 'portal:needs-you'): void {
  try {
    const base = appBase();   // item 388
    const words = String(body).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');
    portalTaps.send(customerSiteId, { title: cutAtWord(title, 80), body: cutAtWord(words, 140), url: `${base}${path}`, tag }).catch(() => {});
  } catch { /* best-effort */ }
}
/** Where a client's taps go (routes/push.ts, the subscriptions their own site holds). A test may
 *  watch them by replacing send, as routes/backup_codes.ts lets a test answer for its admin calls. */
export const portalTaps = {
  send: (siteId: string, msg: { title: string; body: string; url: string; tag: string }): Promise<void> => import('../routes/push.ts').then((m) => m.pushToSite(siteId, msg)),
};
/** Builder item 488: a client's tap is titled with their studio's name, or "Your studio" when the
 *  studio never named itself; never the platform's. Pure. */
export function pushTitle(brandName: unknown): string {
  const n = String(brandName ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return n && n !== 'Studio OS' ? n : 'Your studio';
}
/** Email a customer DIRECTLY by their clients.id — the transactional channel for
 *  a support request that has no project to resolve a recipient through (the
 *  auto-acknowledgement of a new ticket). Same agency brand + "open your project"
 *  button as emailBridgedCustomer. Best-effort: never throws. */
export async function emailCustomerByClient(agencySiteId: string, customerClientId: string | null, subject: string, bodyHtml: string, open?: { support?: string }): Promise<boolean> {
  try {
    if (!customerClientId) return false;
    const client = rows(await svc(`clients?id=eq.${customerClientId}&select=email&limit=1`))[0];
    const email = client?.email ? String(client.email) : '';
    if (!email) return false;
    const { sendEmail } = await import('../commerce/account.ts');
    const { loadEmailBrand } = await import('./email_brand.ts');
    const brand = await loadEmailBrand(agencySiteId);
    // items 339 and 340: the others on the account, and a tap on their phone
    const site = rows(await svc(`presence_service_links?customer_client_id=eq.${customerClientId}&agency_site_id=eq.${agencySiteId}&status=eq.active&customer_site_id=not.is.null&select=customer_site_id&limit=1`).catch(() => ({ json: [] })))[0];
    const customerSite = String(site?.customer_site_id || '');
    const others = await accountPeople(customerSite, email);
    // builder item 344: a reply opens THAT conversation (client.html?support=<id>) and the
    // button says what it does; without one it is still the portal's door
    const support = open?.support && /^[0-9a-f-]{36}$/i.test(open.support) ? open.support : '';
    const href = `${appBase()}/client.html${support ? `?support=${encodeURIComponent(support)}` : ''}`;   // item 388: the app's address
    const btn = `<a href="${href}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${support ? 'Read and reply →' : 'Open your client portal →'}</a>`;
    if (customerSite) pushAccount(customerSite, pushTitle(brand.name), subject, support ? `/client.html?support=${encodeURIComponent(support)}` : '/client.html', 'portal:message');   // item 488
    const sent = await sendEmail(email, subject, `${bodyHtml}<p class="cta">${btn}</p>`, brand, { critical: true, asBusiness: true, siteId: agencySiteId });
    for (const o of others) sendEmail(o, subject, `${bodyHtml}<p class="cta">${btn}</p>`, brand, { critical: true, asBusiness: true, siteId: agencySiteId }).catch(() => false);
    return sent;
  } catch { return false; }
}

/** THE SITE-LIVE MOMENT — tell the client their website is live, with the link.
 *  Until this, the "site_live" checklist tick was the only thing that happened:
 *  the studio's board moved and the client heard nothing about the single most
 *  celebratory moment of the whole engagement.
 *
 *  SEND-ONCE CONTRACT (who calls this and when): both doors to "live" —
 *  routes/publish.ts (in-request) and lib/deploy_reconcile.ts (async reconcile)
 *  — call this ONLY when tickChecklistForCustomerSite('site_live') returns true,
 *  i.e. the one race-safe PATCH (`status=neq.done` + return=representation)
 *  just transitioned the step. A re-publish, a reconcile pass over the same
 *  deploy, or a step the studio already ticked by hand all return false and
 *  never re-send — the checklist tick IS the dedupe, no second ledger needed.
 *  (Corollary, deliberate: a delivery project with no seeded checklist sends
 *  nothing — there is no fresh-transition signal to gate on, and every
 *  handed-off project has been seeded since the 0120 backfill.)
 *
 *  Resolves the customer's site → the project it is about (tenant-safe, the
 *  same one the tick used: lib/lead_project.ts) → the live URL from the site row, then reuses
 *  emailBridgedCustomer wholesale (studio brand, critical send, the "open your
 *  project" deep link). The operator already hears about the publish through
 *  existing rails — this is the CLIENT's email only. Best-effort: never throws. */
export async function emailCustomerSiteLive(customerSiteId: string): Promise<boolean> {
  try {
    if (!customerSiteId) return false;
    const [link, siteR] = await Promise.all([
      import('./lead_project.ts').then((m) => m.projectOfSite(customerSiteId, 'site_live')),   // sales item 532: the one the step was ticked on
      svc(`presence_sites?id=eq.${customerSiteId}&select=id,custom_domain,netlify_site_id&limit=1`),
    ]);
    if (!link?.project_id || !link?.agency_site_id) return false;   // not a bridged delivery — nothing to celebrate on this channel
    const siteRow = rows(siteR)[0];
    const liveUrl = siteOrigin(siteRow);
    if (!liveUrl) return false;
    const host = liveUrl.replace(/^https:\/\//, '');
    const body =
      `<p>It’s official — your website is live. Here it is:</p>` +
      `<p><a href="${escHtml(liveUrl)}" style="font-weight:600">${escHtml(host)}</a></p>` +
      `<p>Go take a look and enjoy the moment. Next we’ll walk through everything together so you know exactly how it all works — and if you spot anything you’d like changed, just reply and tell me.</p>`;
    // builder 954: with that project hidden or deleted the news still goes, and its button opens their portal
    const shown = await shownProjects([link.project_id], link.agency_site_id).catch(() => []);
    if (!shown.length) return await emailCustomerByClient(String(link.agency_site_id), String(link.customer_client_id || '') || null, 'Your website is live — here’s the link', body);
    return await emailBridgedCustomer(String(link.agency_site_id), String(link.project_id), 'Your website is live — here’s the link', body);
  } catch { return false; }
}

// ── OPERATOR NOTIFICATIONS — the mirror image of the two helpers above ───────
// A client acting in the portal (a message, a file, a request, an approval
// decision) used to reach the studio ONLY as an in-app row nobody was watching.
// This is the ONE seam that turns those four actions into instant, throttled
// operator mail. It deliberately sits beside emailBridgedCustomer /
// emailCustomerByClient (same agency-site resolution, same brand, same
// best-effort contract) so studio↔client mail has exactly one home.
//
// Callers never act on a result and this never throws — a client's message must
// not fail because the operator's notice or email did. It is NOT, however,
// fire-and-forget: an un-awaited chain can be torn down with the isolate before
// the mail leaves. notifyStudioOfClientAction below owns that policy
// (EdgeRuntime.waitUntil, else a capped inline await); call sites await IT.

/** The four client actions the operator is emailed about (Eric's list). Each is
 *  also a `presence_plan_notices.kind` — widened by migration 0116. */
export type ClientActionKind = 'client_message' | 'client_upload' | 'client_request' | 'client_approval';

const SITE_BASE = () => appBase();
const escHtml = (s: string) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** THROTTLE WINDOW. The notice model's unique key is (client_id, kind, period),
 *  and raiseNotice returns created=true ONLY on the first insert — so `period`
 *  IS the throttle. We key it `<thread>:<15-minute bucket>`.
 *
 *  What that DOES guarantee — one email per EXISTING thread per quarter-hour,
 *  per kind. A client dropping six files into one project sends ONE email; six
 *  messages on one project thread send one; replies onto one open support
 *  request (portal or emailed in — both use `req:<id>`) send one. 15 minutes
 *  mirrors the outbound throttle in project_comms.ts, so the two directions of
 *  the same conversation behave alike.
 *
 *  What it does NOT — throttle across DIFFERENT threads. Opening a brand-new
 *  service request mints a new request id (client_delivery.ts / inbound_email.ts),
 *  so N new requests are N distinct threads and send N emails. That is the
 *  intended reading (each is its own ticket, and collapsing them would hide
 *  one), but it is NOT "one email per conversation per quarter-hour" — say the
 *  weaker, true thing rather than the stronger, false one.
 *  Terminal one-shot events (an approval decision) pass bucket:false: the period
 *  is the bare thread key, so they email exactly once, ever. */
const BUCKET_MS = 15 * 60 * 1000;
export const noticePeriodFor = (threadKey: string, bucket = true): string =>
  bucket ? `${threadKey}:${Math.floor(Date.now() / BUCKET_MS)}` : threadKey;

/** Resolve WHO at the studio receives this. Strictly single-tenant-safe:
 *  every lookup is scoped to `agencySiteId` — the site the delivery lives on,
 *  which is by construction the STUDIO's own site (it comes from
 *  presence_service_links.agency_site_id), never a customer's site.
 *
 *    1. presence_identity.email — that site's own configured contact. This rung
 *       WINS: whatever address sits in that one field is where every operator
 *       notification for this site lands, and rungs 2-3 are only reached when
 *       it is blank. (On the platform's own agency site that means the identity
 *       card, not OPS_ALERT_EMAIL, decides Eric's inbox.)
 *    2. the site owner's OWN clients row (presence_sites.client_id → clients.
 *       email / contact_email). Still strictly that site's operator, so this
 *       can never cross tenants — it just closes the silent `if (!to) return`
 *       hole for a site whose identity card was never filled in.
 *    3. OPS_ALERT_EMAIL — the PLATFORM operator's address, and therefore ONLY
 *       legitimate for the platform's OWN agency site. Gated on an explicit
 *       AGENCY_SITE_ID env match (documented in the env manifest,
 *       routes/system.ts): routing another tenant's client activity to the
 *       platform operator would be a privacy breach, so an unset or
 *       non-matching AGENCY_SITE_ID means this rung simply does not exist.
 *  Nothing left → a clear warn and no send (never a throw, never a wrong inbox).
 *
 *  The two independent rows (the site + its identity card) are read in ONE
 *  wave — this helper sits on the front of a chain that must finish before an
 *  edge response resolves, so every avoidable serial hop is latency the email
 *  might not survive. */
export async function studioRecipient(agencySiteId: string): Promise<{ to: string; ownerClientId: string }> {
  const [siteR, identR] = await Promise.all([
    svc(`presence_sites?id=eq.${agencySiteId}&select=client_id&limit=1`),
    svc(`presence_identity?site_id=eq.${agencySiteId}&select=business_name,email&limit=1`),
  ]);
  const site = rows(siteR)[0];
  const ownerClientId = site?.client_id ? String(site.client_id) : '';
  const ident = rows(identR)[0];
  let to = String(ident?.email || '').trim();
  if (!to && ownerClientId) {
    const owner = rows(await svc(`clients?id=eq.${ownerClientId}&select=email,contact_email&limit=1`))[0];
    to = String(owner?.email || owner?.contact_email || '').trim();
  }
  if (!to && Deno.env.get('AGENCY_SITE_ID') && Deno.env.get('AGENCY_SITE_ID') === agencySiteId) {
    to = String(Deno.env.get('OPS_ALERT_EMAIL') || '').trim();   // the platform's OWN agency site only
  }
  return { to, ownerClientId };
}

/** ROADMAP item 72: where a site's OWN customer's reply goes. A booking
 *  confirmation, a reminder or a review request from a salon's site says "just
 *  reply", and that reply belongs to the salon — so it is the site owner's own
 *  address, read by the chain above (the identity card's email, else the owner's
 *  clients row): the inbox this chain already sends that site's operator mail
 *  to. Any site, not just a studio's. Pass it as sendEmail's opts.replyTo.
 *  Never the site's inbound address (opts.siteId): that door lands mail only from
 *  known contacts and clients, so a stranger who booked would be dropped.
 *  '' when the site has no owner address or a read failed — sendEmail then keeps
 *  the reply-to it always had. Never throws: a confirmation must not fail over
 *  where its replies go. */
export async function ownerReplyTo(siteId: string): Promise<string> {
  try { return siteId ? (await studioRecipient(siteId)).to : ''; } catch { return ''; }
}

// ── Builder item 515 (Nov 29 live test): ONE rule for every alert about a site ──
// A test booking on a client's site landed and nobody heard: the booking alert read only
// Business details' email, the enquiry alert added the owner's own email (studioRecipient),
// the review and booking-change alerts read Business details only, and none ever told the
// studio that looks after the site, though a studio can make a customer and a site with no
// email at all. Every site alert (a booking, a booking moved or canceled, an enquiry, a
// review, a booking still waiting, the hourly summary) now asks this one helper:
//   1. Business details' email (presence_identity.email);
//   2. the customer's own email, from any of the four places it is kept (lib/client_reach.ts);
//   3. the studio that looks after the site, in this order: the studio's own Studio profile
//      email (Settings, Studio profile: presence_identity on the studio's site, found through
//      the service link, else through the studio's list of sites), then that studio site's owner's
//      own email (studioRecipient's two rungs), then the email of the studio's owner on its team
//      (presence_agency_members, role owner), for a listed site whose studio couldn't be reached
//      the other ways. The studio looks after this business, so it hears about it; nobody else's
//      address is ever used;
//   4. the platform's address, for the platform's own site only (studioRecipient's rung 3, which
//      needs AGENCY_SITE_ID; production doesn't set it, so this rung never fires there today).
// `via` says which rung answered, so an alert that reaches the studio can say why, and the
// site can warn while no email is set (siteAlertWarning). Never throws.
export type SiteAlertVia = 'business' | 'customer' | 'studio' | 'platform' | 'none';
export interface SiteAlertRecipient { to: string; via: SiteAlertVia; ownerClientId: string; studioSiteId: string | null; businessName: string; unread?: true }   // unread (sales item 532): the site or its Business details couldn't be read, so who it is may be wrong
export async function siteAlertRecipient(siteId: string): Promise<SiteAlertRecipient> {
  const out: SiteAlertRecipient = { to: '', via: 'none', ownerClientId: '', studioSiteId: null, businessName: '' };
  try {
    const [siteR, identR] = await Promise.all([
      svc(`presence_sites?id=eq.${siteId}&select=client_id&limit=1`),
      svc(`presence_identity?site_id=eq.${siteId}&select=business_name,email&limit=1`),
    ]);
    if (!siteR.ok || !identR.ok) out.unread = true;
    out.ownerClientId = String(rows(siteR)[0]?.client_id || '');
    const ident = rows(identR)[0];
    out.businessName = String(ident?.business_name || '').trim();
    const own = String(ident?.email || '').trim();
    if (own) return { ...out, to: own, via: 'business' };
    if (out.ownerClientId) {
      const { clientReach } = await import('./client_reach.ts');
      const reach = await clientReach(out.ownerClientId);
      if (reach.email) return { ...out, to: reach.email, via: 'customer' };
    }
    const st = await studioAlertFor(siteId);
    if (st.to) return { ...out, to: st.to, via: 'studio', studioSiteId: st.studioSiteId };
    if (Deno.env.get('AGENCY_SITE_ID') && Deno.env.get('AGENCY_SITE_ID') === siteId) {
      const ops = String(Deno.env.get('OPS_ALERT_EMAIL') || '').trim();
      if (ops) return { ...out, to: ops, via: 'platform' };
    }
  } catch { /* nobody found: the caller warns */ }
  return out;
}

/** Rung 3 alone (builder item 515; item 497 reuses it for the project survey): the studio that
 *  looks after a client site. Its own Studio profile email, else that studio site's owner's own
 *  email, else the email of the studio's owner on its team. Never the business's own address
 *  and never the platform's. to '' when no studio can be reached. Never throws. */
export async function studioAlertFor(clientSiteId: string): Promise<{ to: string; studioSiteId: string | null }> {
  try {
    const { studioSiteFor } = await import('./client_reach.ts');
    const studio = await studioSiteFor(clientSiteId);
    if (studio && studio !== clientSiteId) {
      const s = await studioRecipient(studio);
      if (s.to) return { to: s.to, studioSiteId: studio };
    }
    const owner = await agencyOwnerEmail(clientSiteId);
    return { to: owner, studioSiteId: studio && studio !== clientSiteId ? studio : null };
  } catch { return { to: '', studioSiteId: null }; }
}

/** Builder item 515: the email of the owner of the studio whose list this client site is on
 *  (presence_agency_clients, then that studio's presence_agency_members row with role owner).
 *  '' when the site is on no studio's list, or the read fails. Never throws. */
async function agencyOwnerEmail(clientSiteId: string): Promise<string> {
  try {
    const listed = rows(await svc(`presence_agency_clients?site_id=eq.${clientSiteId}&status=eq.active&select=agency_id&limit=1`))[0];
    if (!listed?.agency_id) return '';
    const owner = rows(await svc(`presence_agency_members?agency_id=eq.${listed.agency_id}&role=eq.owner&status=eq.active&select=email&order=created_at.asc&limit=1`))[0];
    const e = String(owner?.email || '').trim();
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : '';
  } catch { return ''; }
}

/** Builder item 515: what the site says while no email of its own is set (Business details and
 *  the customer's record both empty). '' when the business itself hears. Pure. */
export function siteAlertWarning(via: SiteAlertVia): string {
  if (via === 'none') return 'Nobody will hear about enquiries or bookings: add an email in Business details.';
  if (via === 'studio') return 'No email is set, so enquiries and bookings go only to the studio: add one in Business details.';
  return '';
}

/** Builder item 515: the lines an alert carries when it reached the studio instead of the
 *  business: whose site it is in the subject, and why it came to them (`refused`, sales item
 *  532: the business has an address, and it takes no email from us). Pure. */
export function alertForStudio(r: Pick<SiteAlertRecipient, 'via' | 'businessName'>, subject: string, refused = false): { subject: string; why: string } {
  if (r.via !== 'studio') return { subject, why: '' };
  const name = r.businessName || 'a client';
  const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  return { subject: `${name}: ${subject}`.slice(0, 180), why: `<p style="color:#6b6478">This came to you because ${refused ? `the email address of ${esc(name)} doesn’t take our email. Check it on their record and in their Business details` : `no email is set for ${esc(name)}. Add one in their Business details and they will hear about it themselves`}.</p>` };
}

const HEADLINE: Record<ClientActionKind, string> = {
  client_message: 'New message from',
  client_upload: 'New file from',
  client_request: 'New request from',
  client_approval: 'Approval decision from',
};
const LEAD: Record<ClientActionKind, string> = {
  client_message: 'wrote to you about their project.',
  client_upload: 'sent you a file.',
  client_request: 'has a request for you.',
  client_approval: 'made a decision on something you sent for approval.',
};

export interface ClientActionNotice {
  agencySiteId: string;             // the STUDIO's site (presence_service_links.agency_site_id)
  kind: ClientActionKind;
  threadKey: string;                // the throttle scope: 'proj:<id>' | 'req:<id>' | 'approval:<id>'
  bucket?: boolean;                 // default true (15-min window); false = once, forever (a terminal event)
  customerClientId?: string | null; // who acted — for the "who" line (best-effort)
  actorName?: string | null;        // who acted, when they are no client (an emailed-in contact): the "who" line's fallback
  viaEmail?: boolean;               // it came in by email: "New email from …" / "emailed you." instead of the portal's words
  projectId?: string | null;        // which project — for the "what" line (best-effort)
  subject: string;                  // the short what: message subject / filename / request subject / decision
  excerpt?: string;                 // enough of the content to act on without logging in
  href: string;                     // a deep link into the RIGHT studio surface (site-relative)
}

/** How long an INLINE (non-edge) delivery may hold the client's request open.
 *  A hung Resend must never stall a client's upload response — past the cap we
 *  stop waiting and let the work finish (or not) on its own. */
const NOTIFY_INLINE_CAP_MS = 3000;

/** DELIVERY (the call sites' entry point). The work below is a multi-hop chain
 *  ending at Resend, and an edge isolate is free to tear down the moment the
 *  response resolves — an un-awaited `.catch(() => {})` was a coin flip on
 *  whether the email ever left. For a feature whose entire purpose is sending
 *  mail, silent non-delivery is the worst failure, so:
 *
 *    • EdgeRuntime.waitUntil (feature-detected — Supabase Edge Functions have
 *      it, `deno run` and the tests do not) keeps the runtime alive for the
 *      handed-off promise. The client's request pays nothing.
 *    • Otherwise we AWAIT inline, capped by Promise.race, so the work really
 *      completes before the response resolves without a hung dependency ever
 *      stalling the client past `capMs`.
 *
 *  The original guarantee is unchanged and is what makes awaiting safe: this
 *  never throws and never rejects, so a client's message/upload/approval can
 *  never fail because the operator's notification did. Call sites `await` it
 *  (an un-awaited fallback would keep nothing alive — that is the whole point). */
export async function notifyStudioOfClientAction(n: ClientActionNotice, capMs = NOTIFY_INLINE_CAP_MS): Promise<void> {
  try {
    const work = deliverStudioNotification(n).catch(() => false);
    const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (rt && typeof rt.waitUntil === 'function') { rt.waitUntil(work); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise<false>((res) => { timer = setTimeout(() => res(false), capMs); })]);
    if (timer !== undefined) clearTimeout(timer);   // never hold the isolate open on the winner's behalf
  } catch { /* delivery is best-effort — the client's request comes first */ }
}

/** Tell the studio a client did something. Raises the notice on the ONE model
 *  (bell + web push) and — ONLY when that notice was newly created, i.e. this
 *  thread hasn't already notified inside the window — emails the operator.
 *  Returns true when an email actually went out. Never throws.
 *  This is the WORKER: call sites use notifyStudioOfClientAction above, which
 *  owns the survive-the-response policy. Exported so it can be driven directly. */
export async function deliverStudioNotification(n: ClientActionNotice): Promise<boolean> {
  try {
    if (!n?.agencySiteId || !n?.kind || !n?.threadKey) return false;
    // ONE wave for every independent hop: the recipient (itself two parallel
    // reads), WHO acted, WHAT it was about, and the notice module. These used to
    // run strictly one after another — five serial round trips on the front of a
    // chain that has to outlive the response.
    const [recipient, whoRow, projRow, noticeMod] = await Promise.all([
      studioRecipient(n.agencySiteId),
      n.customerClientId
        ? svc(`clients?id=eq.${n.customerClientId}&select=name,email&limit=1`).then((r) => rows(r)[0] || null).catch(() => null)
        : Promise.resolve(null),
      n.projectId
        ? svc(`presence_projects?id=eq.${n.projectId}&site_id=eq.${n.agencySiteId}&deleted_at=is.null&select=name&limit=1`).then((r) => rows(r)[0] || null).catch(() => null)
        : Promise.resolve(null),
      import('./notice.ts'),
    ]);
    const { to, ownerClientId } = recipient;
    if (!ownerClientId) {
      // No owner client row → no key for the ONE notice model, so there is no
      // throttle to lean on. Sending unthrottled is worse than not sending.
      console.warn(`[operator-notify] site ${n.agencySiteId} has no owner client_id — skipping ${n.kind} (non-fatal)`);
      return false;
    }
    if (!to) {
      console.warn(`[operator-notify] no operator recipient for site ${n.agencySiteId} (presence_identity.email and the owner's client email are both empty) — skipping ${n.kind} (non-fatal)`);
      return false;
    }

    // WHO acted + WHAT it was about (best-effort; the mail is still sendable
    // without either — mirrors how the booking/lead notifiers degrade).
    const who = String(whoRow?.name || whoRow?.email || String(n.actorName || '').trim() || 'A client').slice(0, 80);
    const projectName = String(projRow?.name || '').slice(0, 120);

    const subject = String(n.subject || '').slice(0, 200);
    // item 71: a long excerpt ends on a whole word with an ellipsis, never mid-word
    const fullExcerpt = String(n.excerpt || '').trim();
    const excerpt = fullExcerpt.length <= 600 ? fullExcerpt : `${fullExcerpt.slice(0, 600).replace(/\s+\S*$/, '')}…`;
    const headline = `${n.viaEmail ? 'New email from' : HEADLINE[n.kind]} ${who}${projectName ? ` — ${projectName}` : ''}`;

    // The notice IS the throttle: created===true only on the first insert for
    // this (owner, kind, thread + 15-minute bucket). Pre-0116 the CHECK
    // constraint rejects the insert → created=false → no email, no crash.
    //
    // It is ONLY the throttle — recorded 'dismissed', a silent ledger row.
    // lib/inbox_feed.ts already documents why these four must not COUNT: every
    // one of them is represented in the badge by the same action's other half
    // (a project event, or an open support request), which counts AND clears
    // itself. But excluding them from the count left them still RENDERING as
    // permanent rows — nothing ever cleared them — so the list and the badge
    // openly disagreed, and the rows never went away no matter what the operator
    // did. Pre-dismissing finishes that fix at the source: no row, no
    // double-count, no push, and — because `created` still reflects the FIRST
    // insert on the unique (client, kind, period) key — the email throttle below
    // is completely unaffected.
    const { raiseNotice } = noticeMod;
    const created = await raiseNotice({
      siteId: n.agencySiteId, clientId: ownerClientId, kind: n.kind,
      period: noticePeriodFor(n.threadKey, n.bucket !== false),
      status: 'dismissed',
      // …but STILL buzz the device. Row-silent is not notification-silent: "a
      // client just messaged you" is the most time-sensitive thing the operator
      // can be told, and it is exactly what the pre-dismissed row must not stop.
      // Explicit, because raiseNotice would otherwise default push off for a
      // dismissed row — and that default silently killed all four of these
      // pushes when this line first became a silent ledger.
      push: true,
      headline,
      body: `${subject || LEAD[n.kind]}${excerpt ? ` — “${cutAtWord(excerpt, 160)}”` : ''}`,
    });
    if (!created) return false;   // already notified for this thread inside the window
    const period = noticePeriodFor(n.threadKey, n.bucket !== false);
    // builder 708 (review L08 #11): the window starts at the last email, not on the clock: a thread whose
    // last quarter-hour's notice is under 15 minutes old has had its email (10:14 and 10:16 sent two)
    if (n.bucket !== false) {
      const prevKey = `${n.threadKey}:${Math.floor(Date.now() / BUCKET_MS) - 1}`;
      const prev = await svc(`presence_plan_notices?client_id=eq.${ownerClientId}&kind=eq.${n.kind}&period=eq.${encodeURIComponent(prevKey)}&select=created_at&limit=1`).catch(() => null);
      const at = prev && prev.ok && Array.isArray(prev.json) && prev.json[0] ? Date.parse(String(prev.json[0].created_at || '')) : NaN;
      if (Number.isFinite(at) && Date.now() - at < BUCKET_MS) return false;
    }

    // Past the throttle gate: the send module + the brand are independent — one
    // wave, not two hops (the dynamic imports keep this file free of an import
    // cycle through commerce/account.ts).
    const [{ sendEmail }, { loadEmailBrand }] = await Promise.all([
      import('../commerce/account.ts'), import('./email_brand.ts'),
    ]);
    const brand = await loadEmailBrand(n.agencySiteId);
    const link = `${SITE_BASE()}${n.href.startsWith('/') ? n.href : `/${n.href}`}`;
    const html =
      `<p><b>${escHtml(who)}</b> ${n.viaEmail ? 'emailed you.' : LEAD[n.kind]}</p>` +
      (projectName || subject
        ? `<table style="margin:8px 0;border-collapse:collapse">` +
          (projectName ? `<tr><td style="padding:2px 12px 2px 0;color:#666">Project</td><td><b>${escHtml(projectName)}</b></td></tr>` : '') +
          (subject ? `<tr><td style="padding:2px 12px 2px 0;color:#666">${n.kind === 'client_upload' ? 'File' : n.kind === 'client_approval' ? 'Decision' : 'Subject'}</td><td><b>${escHtml(subject)}</b></td></tr>` : '') +
          `</table>`
        : '') +
      (excerpt ? `<blockquote style="margin:8px 0;padding:8px 14px;border-left:3px solid ${brand.accent};color:#444">${escHtml(excerpt).replace(/\n/g, '<br>')}</blockquote>` : '') +
      `<p class="cta"><a href="${link}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">Open it in your workspace →</a></p>`;

    // ⚠ REPLY-TO — the load-bearing detail of this whole helper.
    // commerce/account.ts sets reply_to to the site's INBOUND WEBHOOK address
    // (<siteId>@RESEND_INBOUND_DOMAIN) whenever opts.siteId is passed. That is
    // right for mail we send TO a customer (their reply should land back on
    // their conversation) and CATASTROPHIC for mail we send to the OPERATOR:
    // Eric hitting Reply would post his text into /email/inbound, where it can
    // be routed onto a client's thread (lib/inbound_email.ts isSelfSender only
    // catches address-exact senders, so replying from a phone's Gmail alias
    // slips straight through). Operator notifications therefore OMIT siteId and
    // keep the human PLATFORM_REPLY_TO. Do not "fix" this by adding siteId.
    // critical:true is REQUIRED: commerce/account.ts maySend silently suppresses
    // non-critical mail for an opted-out address, which would make these
    // notifications vanish with no signal.
    const sent = await sendEmail(to, `${headline}`.slice(0, 180), html, brand, { critical: true }).catch(() => false);
    // builder 708 (review L08 #11): the notice row is the once-only mark, so an email that didn't go
    // gives it back: the next message tries again (an approval's, which is once ever, too)
    if (!sent) await svc(`presence_plan_notices?client_id=eq.${ownerClientId}&kind=eq.${n.kind}&period=eq.${encodeURIComponent(period)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
    return sent;
  } catch (e) {
    console.warn(`[operator-notify] ${n?.kind} failed for site ${n?.agencySiteId}: ${String((e as Error)?.message || e)} (non-fatal)`);
    return false;
  }
}

/** Email the site's OPERATOR about something the system just learned — the one
 *  door every operator-facing email goes through.
 *
 *  WHY IT EXISTS. Five lifecycle sweeps and both money moments used to do this
 *  by hand, and every one of them did it the same broken way:
 *
 *      const owner = ident.json?.[0]?.email;   // presence_identity.email
 *      if (owner) { … }                        // …and silence if it's blank
 *
 *  presence_identity.email is `default ''` (0015_presence_phase1.sql:82). Eric's
 *  is blank, so `if (owner)` was false on every sweep and his deal-followup,
 *  lead-followup, support-aging, renewal and agreement-renewal mail had ALL been
 *  dying silently — no send, no log, nothing to notice. studioRecipient is the
 *  only resolver with a fallback chain (identity → the owner's own clients row →
 *  OPS_ALERT_EMAIL, that last rung gated on AGENCY_SITE_ID), and a dead end here
 *  WARNS instead of vanishing.
 *
 *  Two properties are load-bearing and must not be "simplified":
 *    • NO opts.siteId — that would set reply_to to the site's INBOUND WEBHOOK
 *      address, so the operator hitting Reply would post his text into
 *      /email/inbound. Operator mail keeps the human PLATFORM_REPLY_TO.
 *    • critical:true — maySend silently suppresses non-critical mail for an
 *      opted-out address; operational mail to the studio must survive that
 *      (a bounce/complaint still suppresses, which is correct).
 *
 *  `what` is a short tag for the log line only. `cta` renders the button HERE
 *  rather than at the call site, because only this function has the loaded brand
 *  — a caller building its own button has to hardcode an accent colour, and a
 *  hardcoded accent is wrong for every studio but one. Never throws; returns
 *  whether a send was actually accepted. */
export async function emailOperator(agencySiteId: string, subject: string, html: string, what: string, cta?: { label: string; href: string }, opts?: { owner?: unknown; deal?: unknown; business?: boolean }): Promise<boolean> {
  try {
    if (!agencySiteId) return false;
    // sales item 335: an alert about a deal can name the deal, and its owner is read here
    const ownerId = opts?.owner || (opts?.deal ? (await svc(`presence_deals?id=eq.${encodeURIComponent(String(opts.deal))}&site_id=eq.${encodeURIComponent(agencySiteId)}&select=assigned_to&limit=1`).catch(() => ({ json: null as any }))).json?.[0]?.assigned_to : null);
    // sales item 214: an alert about a teammate's own deal, to-do or request goes to them, not to the
    // business's one address (lib/team_owner.ts teammateAddress; the business owner's own stay as before). One that
    // names its deal is about a deal or money, so it goes to them only when their role opens those
    const [{ to: business }, { sendEmail }, { loadEmailBrand }, mate] = await Promise.all([
      studioRecipient(agencySiteId),
      import('../commerce/account.ts'),
      import('./email_brand.ts'),
      ownerId ? import('./team_owner.ts').then((m) => m.teammateAddress(agencySiteId, ownerId, { money: !!(opts?.deal || opts?.business) })).catch(() => null) : Promise.resolve(null),
    ]);
    // `business`: what can only be answered in Stripe goes to the business's address whoever owns the deal (a teammate
    // has no Stripe sign-in, and a dispute has a deadline); the teammate gets a copy
    const to = opts?.business ? business || mate?.email : mate?.email || business;
    const copyTo = opts?.business && mate?.email && mate.email.toLowerCase() !== String(to).toLowerCase() ? mate.email : '';
    if (!to) {
      console.warn(`[operator-mail] no operator recipient for site ${agencySiteId} (presence_identity.email and the owner's client email are both empty) — skipping ${what} (non-fatal)`);
      return false;
    }
    const brand = await loadEmailBrand(agencySiteId);
    // class="cta" is what the branded shell keys its white link text off
    // (lib/email_brand.ts); the background has to be inline for email clients.
    const body = cta
      ? `${html}<p class="cta"><a href="${cta.href}" style="display:inline-block;margin-top:6px;background:${brand.accent};color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none">${cta.label} →</a></p>`
      : html;
    const send = (to: string, why = '') => sendEmail(to, subject.slice(0, 180), why + body, brand, { critical: true }).catch(() => false);
    let sent = await send(to);
    // the teammate's address was refused (mail to it bounced before): the business hears it, so nobody's payment goes unsaid
    if (!sent && business && String(to).toLowerCase() !== business.toLowerCase()) {
      const whose = (mate?.name || 'a teammate').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
      sent = await send(business, `<p>This was for <b>${whose}</b>, but it couldn’t be sent to their email address. You can check it in Settings, Team.</p>`);
    }
    const copied = copyTo ? await send(copyTo) : false;
    return sent || copied;
  } catch (e) {
    console.warn(`[operator-mail] ${what} failed for site ${agencySiteId}: ${String((e as Error)?.message || e)} (non-fatal)`);
    return false;
  }
}

// ── The standard delivery checklist (see lib/project_checklist.ts) ───────────

/** Seed the studio's ten-step checklist onto a project. SELF-GUARDING: it only
 *  ever fills an EMPTY project, so it can be called from the handoff, from a
 *  backfill, or twice in a row, and never duplicates or overwrites a studio's
 *  own tasks. Returns how many steps were written (0 = already had tasks, or the
 *  insert failed). Best-effort — a project must never fail to exist because its
 *  scaffold didn't. */
export async function seedProjectChecklist(siteId: string, projectId: string): Promise<number> {
  try {
    if (!siteId || !projectId) return 0;
    // ANY task row blocks the seed, INCLUDING a soft-deleted one — deliberately
    // stricter than `deleted_at is null`, and the same rule the 0120 backfill
    // uses. A studio that deleted these steps meant it; re-seeding them on the
    // next call (or the next time the backfill is pasted) would resurrect work
    // they threw away.
    const existing = rows(await svc(`presence_tasks?project_id=eq.${projectId}&site_id=eq.${siteId}&select=id&limit=1`));
    if (existing.length) return 0;   // never merge into a project that already has work on it
    const { checklistRows } = await import('./project_checklist.ts');
    const body = checklistRows(siteId, projectId);
    // ONE insert, not ten round trips — and no per-task activity event: this is
    // the scaffold, not a stream of "a task was added" notifications (the same
    // call applyTemplate makes).
    const ins = await svc('presence_tasks', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
    if (!ins.ok) { console.warn(`[checklist] seed failed for project ${projectId}: ${ins.status} (non-fatal)`); return 0; }
    await seedStarterQuestionnaire(siteId, projectId);   // item 179: the questionnaire step opens real questions
    return rows(ins).length;
  } catch (e) {
    console.warn(`[checklist] seed threw for project ${projectId}: ${String((e as Error)?.message || e)} (non-fatal)`);
    return 0;
  }
}

/** Item 179: give a project the starter questionnaire, unless it already has one
 *  (any survey whose title says questionnaire, deleted ones included: a studio that
 *  threw it away meant it). Best-effort, never throws. */
export async function seedStarterQuestionnaire(siteId: string, projectId: string): Promise<boolean> {
  try {
    // builder item 483: the ready New website questionnaire, whose answers + New site can use
    const { NEW_WEBSITE_TITLE, isQuestionnaireTitle, newWebsiteQuestions } = await import('./starter_questionnaire.ts');
    const have = rows(await svc(`presence_surveys?project_id=eq.${projectId}&site_id=eq.${siteId}&select=title&limit=100`));
    if (have.some((r) => isQuestionnaireTitle(r.title))) return false;
    const ins = await svc('presence_surveys', { method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ site_id: siteId, project_id: projectId, title: NEW_WEBSITE_TITLE, questions: newWebsiteQuestions(), status: 'active', client_visible: true }) });
    return ins.ok;
  } catch (e) {
    console.warn(`[checklist] questionnaire seed threw for project ${projectId}: ${String((e as Error)?.message || e)} (non-fatal)`);
    return false;
  }
}

/** Tick one checklist step done. THE IDEMPOTENCY GUARANTEE lives in this one
 *  query: the PATCH is filtered on `source=eq.checklist:<key>` AND
 *  `status=neq.done`, with return=representation, so
 *
 *    • a re-fired Stripe webhook, a second sign POST, or a re-publish matches
 *      ZERO rows — nothing is written and `false` comes back, so the caller's
 *      "we just ticked it" side effects (the activity event) don't fire twice;
 *    • a step the studio already ticked by hand is left exactly as it was,
 *      including its completed_at;
 *    • a project with no checklist (pre-backfill, or a studio that deleted the
 *      step) is a clean no-op.
 *
 *  Never throws — it hangs off signing, payment and publishing, and none of
 *  those may fail because their bookkeeping did. */
export async function tickChecklistStep(siteId: string, projectId: string, key: string, actor = 'system', actorKind = 'system'): Promise<boolean> {
  try {
    if (!siteId || !projectId || !key) return false;
    const { checklistSource } = await import('./project_checklist.ts');
    const src = encodeURIComponent(checklistSource(key));
    const done = nowIso();
    const up = await svc(
      `presence_tasks?project_id=eq.${projectId}&site_id=eq.${siteId}&source=eq.${src}&status=neq.done&deleted_at=is.null&select=id,title,client_visible`,
      { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'done', completed_at: done, updated_at: done }) },
    );
    const row = rows(up)[0];
    if (!row) return false;   // already done, or no such step — either way, nothing happened
    await projectEventRow(siteId, projectId, 'task_status_change', actor, actorKind, row.client_visible === true, { task_id: row.id, title: row.title, status: 'done', auto: key });
    return true;
  } catch (e) {
    console.warn(`[checklist] tick ${key} failed for project ${projectId}: ${String((e as Error)?.message || e)} (non-fatal)`);
    return false;
  }
}

/** Tick a step on the project a DEAL was handed off to (deal.created_project_id).
 *  The sign + deposit paths know a deal, not a project. No project yet (the deal
 *  hasn't been converted) → a clean false. */
export async function tickChecklistForDeal(agencySiteId: string, dealId: string, key: string, actor = 'system', actorKind = 'system'): Promise<boolean> {
  try {
    if (!agencySiteId || !dealId) return false;
    const deal = rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${agencySiteId}&select=created_project_id&limit=1`))[0];
    if (!deal?.created_project_id) return false;
    return await tickChecklistStep(agencySiteId, String(deal.created_project_id), key, actor, actorKind);
  } catch { return false; }
}

/** Take a self-ticked step back off (sales item 118): a deposit recorded by hand
 *  and then undone is not paid, and the checklist must not go on saying it is.
 *  Only a step that is done moves; no project yet is a clean false. */
export async function untickChecklistForDeal(agencySiteId: string, dealId: string, key: string, actor = 'system', actorKind = 'system'): Promise<boolean> {
  try {
    if (!agencySiteId || !dealId || !key) return false;
    const deal = rows(await svc(`presence_deals?id=eq.${dealId}&site_id=eq.${agencySiteId}&select=created_project_id&limit=1`))[0];
    if (!deal?.created_project_id) return false;
    const { checklistSource } = await import('./project_checklist.ts');
    const up = await svc(
      `presence_tasks?project_id=eq.${deal.created_project_id}&site_id=eq.${agencySiteId}&source=eq.${encodeURIComponent(checklistSource(key))}&status=eq.done&deleted_at=is.null&select=id,title,client_visible`,
      { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: 'todo', completed_at: null, updated_at: nowIso() }) },
    );
    const row = rows(up)[0];
    if (!row) return false;
    await projectEventRow(agencySiteId, String(deal.created_project_id), 'task_status_change', actor, actorKind, row.client_visible === true, { task_id: row.id, title: row.title, status: 'todo', auto: key });
    return true;
  } catch { return false; }
}

/** Tick a step on whatever delivery project is bridged to a CUSTOMER's site —
 *  the seam publishing needs, since a publish knows only the site it just put
 *  live. Scoped through the ACTIVE service link, so the tick lands on the
 *  agency's project and can never cross tenants. */
export async function tickChecklistForCustomerSite(customerSiteId: string, key: string, actor = 'system', actorKind = 'system'): Promise<boolean> {
  try {
    if (!customerSiteId) return false;
    const link = await (await import('./lead_project.ts')).projectOfSite(customerSiteId, key);   // sales item 532: the project it is about, not the newest
    if (!link?.project_id || !link?.agency_site_id) return false;
    return await tickChecklistStep(String(link.agency_site_id), String(link.project_id), key, actor, actorKind);
  } catch { return false; }
}

/** Tick the self-ticking steps from evidence already in the database, rather
 *  than from an event we happened to be present for.
 *
 *  The handoff order is sign → pay the deposit → CONVERT, so by the time a
 *  project exists both of those facts are usually already true and their live
 *  tick call sites (the sign route, the paid webhook) fired long before there
 *  was a checklist to tick. A freshly seeded checklist would therefore start
 *  with two steps at 'todo' that are simply false — and nothing would ever
 *  correct them. This reads the evidence instead: a SIGNED contract on the deal,
 *  and a PAID deposit invoice on the deal.
 *
 *  Same idempotency as every other tick (the PATCH matches only non-done rows),
 *  so calling it on an already-reconciled project writes nothing. Best-effort. */
export async function reconcileChecklistFacts(agencySiteId: string, dealId: string, projectId: string): Promise<void> {
  try {
    if (!agencySiteId || !dealId || !projectId) return;
    const [signedQ, depQ] = await Promise.all([
      svc(`presence_contracts?deal_id=eq.${dealId}&site_id=eq.${agencySiteId}&status=eq.signed&deleted_at=is.null&select=id&limit=1`),
      svc(`presence_invoices?deal_id=eq.${dealId}&site_id=eq.${agencySiteId}&purpose=eq.deposit&status=eq.paid&deleted_at=is.null&select=id&limit=1`),
    ]);
    if (rows(signedQ).length) await tickChecklistStep(agencySiteId, projectId, 'agreement_signed', 'system', 'system');
    if (rows(depQ).length) await tickChecklistStep(agencySiteId, projectId, 'deposit_paid', 'system', 'system');
  } catch { /* the checklist is still usable un-reconciled */ }
}

/** Item 96 follow-up: when each open support request last saw real activity, for Home's
 *  "waited over a month": its newest message, or its opening when it has none. updated_at
 *  can't say: the owner stamp above and other system writes move it (on Nov 8 every July
 *  request read "changed today" after one). One read for every request, scoped to the
 *  site; null when it fails, so the caller counts no request as old rather than guess. */
export async function supportActivity(siteId: string, rowsIn: Array<{ id?: unknown; created_at?: unknown }>): Promise<Record<string, string> | null> {
  const ids = [...new Set(rowsIn.map((r) => String(r.id || '')).filter((id) => UUID.test(id)))];
  if (!ids.length || !UUID.test(siteId)) return {};
  try {
    const r = await svc(`presence_support_messages?site_id=eq.${siteId}&request_id=in.(${ids.join(',')})&deleted_at=is.null&select=request_id,created_at&order=created_at.desc&limit=1000`);
    if (!r.ok) return null;
    const out: Record<string, string> = {};
    for (const m of rows(r)) { const k = String(m.request_id || ''); if (k && !out[k] && m.created_at) out[k] = String(m.created_at); }
    for (const row of rowsIn) { const k = String(row.id || ''); if (UUID.test(k) && !out[k] && row.created_at) out[k] = String(row.created_at); }
    return out;
  } catch { return null; }
}
