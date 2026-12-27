// ── Closing an account removes the business's customers' details and uploads (builder item 205) ──
// Nov 12 review, finding 97: the privacy page says closing an account anonymises personal
// details, but a deletion scrubbed only the owner's own record and a few older tables; the
// business's contacts, enquiries, bookings, reviews and uploaded files stayed. When a
// deletion runs, after the cooling-off (commerce/deletion.ts), this clears each of the
// business's sites:
//   · every file it stored: the media library (<site>/…, its drafts of AI pictures with it),
//     what visitors sent with forms (forms/<site>/…) and the pictures on review notes
//     (comments/<site>/…). Files go first, so no file outlives the row that pointed to it;
//   · the people it held: enquiries, bookings, reviews, testimonials, to-dos and notes,
//     deals (their proposals, agreements, estimates and activity go with them), contacts
//     (their imports go with them), sent updates and who got them, notices that name
//     customers, review notes, saved lists and form answers, projects and support threads
//     (their messages, files and surveys go with them), notes about people, read marks,
//     devices, and the saved versions of the site (published reviews are baked into them);
//     email that didn't land and people's other addresses (sales item 202), and emails sent
//     from a record, with whom each went to and which files it linked (sales item 203);
//     round eight (review 07 #5): Google reviews, Recently deleted (of a customer a studio deleted,
//     only that it did stays: builder item 750), the AI helper's drafts,
//     costs paid for customers, the team, site hand-overs, prospects, documents' words,
//     emails waiting to go, spare sign-in codes, and the portal's questions;
//   · builder item 863: a studio's answers to its project survey, kept in an old table that names
//     only the client (lib/survey_answers.ts says which are this studio's);
//   · the business's own Stripe link is marked disconnected;
//   · the media library's rows are marked deleted.
// Every other table with a site id is named in KEPT_TABLES with the reason it stays, and a test
// holds the two lists equal to the migrations' tables, so a new table can't be missed again.
// Kept: invoices and their payments, as tax law asks (they hold no customer's name or
// address of their own: "Billed to" was read from the contact, which is gone), the
// publish and change history (no one's details), and the site row, marked deleting.
// Every step has to save. The first that doesn't stops the run with its name, the
// deletion stays pending, and the next run repeats them all: each is safe to repeat.
import { svc } from '../lib/db.ts';
import { BUCKET } from '../lib/media.ts';
import { missingColumnSignal } from '../lib/inbound_email.ts';

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

/** The tables cleared for a site, in an order the foreign keys allow (a parent after the
 *  rows that point at it with no action; cascades noted). All are keyed by site_id. */
export const ERASE_TABLES = [
  'presence_form_submissions', 'presence_appointments', 'presence_reviews', 'presence_testimonials',
  'presence_deal_tasks', 'presence_person_events',
  'presence_inbound_held', 'presence_person_emails',   // sales item 202: email that didn't land, and people's other addresses
  'presence_sent_emails',       // sales item 203: emails sent from a record (to whom, which files, when opened)
  'presence_deals',             // and its proposals, agreements, estimates, recurring invoices and activity
  'presence_contact_imports',   // and its rows
  'presence_contacts',
  'presence_broadcasts',        // and who each went to
  'presence_plan_notices', 'presence_section_comments', 'presence_sales_templates',
  'presence_projects',          // and its milestones, tasks, messages, files, approvals and surveys
  'presence_support_requests',  // and its messages
  'presence_relationship_notes', 'presence_thread_reads', 'presence_activity_reads',
  'presence_push_subscriptions', 'presence_visual_plans', 'presence_scheduled_publishes',
  'presence_site_preview', 'presence_launches',   // they point at saved versions with no action, so they go first
  'presence_snapshots',
  // Round eight, review 07 #5: the tables made after item 205 that hold people. Nothing points at
  // any of them in a way that stops a delete (checked against the migrations).
  'presence_google_reviews',    // reviewers' names and words (builder item 545)
  'presence_deleted_rows',      // Recently deleted: enquiries whole
  'presence_sales_ai',          // the AI helper's drafts, written about customers
  'presence_customer_time',     // time logged on a customer, with notes (sales item 199)
  'presence_customer_costs',    // costs paid for a customer, with notes (sales item 176)
  'presence_site_members',      // the team's names and emails
  'presence_site_transfers',    // who handed the site to whom, by email
  'presence_approvals', 'presence_project_events', 'presence_deliverables',   // those with no project, which nothing above took
  'presence_survey_responses', 'presence_surveys',
  'presence_prospects',         // businesses found for the studio, with phones and notes (their pitch packs go with them)
  'presence_knowledge_docs',    // the words of the documents whose files went above
  'email_outbox',               // emails waiting to go, with their addresses
  'presence_backup_codes',      // the owner's spare sign-in codes; the sign-in itself is deleted
] as const;

/** Round eight, review 07 #5: tables that point at a site by another name. Their rows go too. */
export const ERASE_OTHER_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['presence_portal_asks', 'client_site_id'],      // a client's questions in the portal, and the answers
  ['presence_portal_asks', 'studio_site_id'],      // …and a studio's, about its clients
  ['presence_deleted_customers', 'studio_site_id'],   // a studio's record of the customers it deleted
];

/** Round eight, review 07 #5: every other table with a site id, and why it stays when an account
 *  closes. tests/presence/account_closing_tables_test.mjs holds this and ERASE_TABLES equal to
 *  every table with a site id in the migrations, so a new table must be named in one of them. */
export const KEPT_TABLES: Readonly<Record<string, string>> = {
  presence_invoices: 'money: invoices stay, as tax law asks; they hold no customer’s name or address of their own',
  presence_money_returns: 'money: refunds and disputes stay with their invoices, as tax law asks; they name no person',
  presence_stripe_accounts: 'the business’s own Stripe link, marked disconnected in the same run (their Stripe account stays theirs)',
  presence_account_deletions: 'the record of this deletion itself',
  presence_erasures: 'the record of each erasure: counts and who, never anyone’s details',
  presence_change_events: 'the history of changes, which names no customer',
  presence_publishes: 'the publish history, which names no customer',
  presence_signups: 'the platform’s own record of the account, anonymised by email in the same run',
  presence_agency_clients: 'the studio’s own link to its client, which the studio keeps',
  presence_deleted_customers: 'that a studio deleted this customer, so nothing it had set up goes to them again (lib/trash_quiet.ts); their name and email come off in the same run',
  presence_ai_usage_events: 'what the AI cost, the platform’s own billing',
  presence_email_site_months: 'how many emails went each month: counts only',
  presence_scheduled_runs: 'the scheduler’s own runs',
  presence_uptime_days: 'counts only', presence_health_days: 'health checks of the website', presence_speed_scores: 'speed scores of the website',
  presence_visits: 'visit counts; a visitor is a one-way fingerprint, never a name',
  presence_rank_grid_scans: 'where the business ranks on maps', presence_ai_checks: 'whether AI tools name the business',
  presence_evidence: 'checks of the website', presence_evidence_runs: 'checks of the website', presence_judgments: 'checks of the website',
  presence_recommendations: 'advice about the website', presence_moments: 'advice about the website', presence_growth_opportunities: 'advice about the website',
  presence_notes: 'the platform’s notes about the website', presence_infra_plans: 'plans for the website’s domain and hosting',
  presence_connections: 'the business’s own connections', presence_connection_secrets: 'the business’s own connections, sealed',
  presence_connected_data: 'figures read from the business’s own connections', presence_connection_events: 'the business’s own connections',
  presence_connection_writes: 'the business’s own connections', presence_monitor_connections: 'the business’s own website address',
  presence_org_operations: 'a studio’s own changes across its sites', presence_pack_operations: 'the platform’s own changes',
  presence_dns_zones: 'the domain’s records', presence_dns_zone_history: 'the domain’s records', presence_zone_snapshots: 'the domain’s records',
  presence_identity: 'the business’s own details, as its website showed them', presence_locations: 'the business’s own address and hours',
  presence_settings: 'the website’s own settings', presence_brand_profile: 'the business’s own words', presence_voice: 'the business’s own words',
  presence_offerings: 'the business’s own services', presence_faqs: 'the business’s own questions and answers', presence_posts: 'the business’s own posts',
  presence_content_library: 'the business’s own saved sections', presence_dev_customizations: 'the website’s own styles',
  presence_redirects: 'the website’s own addresses', presence_old_pages: 'the old website’s addresses', presence_old_sites: 'the old website as it was read',
  presence_deleted_pages: 'the business’s own pages', presence_page_locks: 'a page’s password, as a one-way fingerprint',
  presence_media: 'the files are deleted above, and each row is marked deleted',
  presence_appointment_types: 'the business’s own services', presence_booking_settings: 'the business’s own booking hours',
  presence_ai_drafts: 'the AI’s drafts of the business’s own website', presence_ai_reviews: 'checks of the website', presence_brand_reports: 'checks of the website',
  presence_first_drafts: 'the first draft of the website', presence_first_run: 'whether the welcome was seen',
  presence_item_shares: 'what the owner shared with the studio', presence_care_months: 'goes with its deal, above',
  presence_contracts: 'goes with its deal, above', presence_proposals: 'goes with its deal, above', presence_estimates: 'goes with its deal, above',
  presence_recurring_invoices: 'goes with its deal, above', presence_deal_events: 'goes with its deal, above', presence_sign_evidence: 'goes with its deal, above',
  presence_broadcast_sends: 'goes with its update, above', presence_contact_import_rows: 'goes with its import, above',
  presence_milestones: 'goes with its project, above', presence_tasks: 'goes with its project, above', presence_project_messages: 'goes with its project, above',
  presence_support_messages: 'goes with its request, above', presence_pitch_packs: 'goes with its prospect, above',
};

/** The storage folders a site's files live in. */
export const eraseFolders = (siteId: string) => [siteId, `forms/${siteId}`, `comments/${siteId}`];

type Entry = { name: string; id: string | null };
export type EraseDeps = {
  list: (folder: string, offset: number) => Promise<Entry[] | null>;
  remove: (paths: string[]) => Promise<boolean>;
};
const PAGE = 1000;
export const eraseDeps: EraseDeps = {
  list: async (folder, offset) => {
    const r = await fetch(`${SB_URL}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST', headers: { Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: folder, limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } }),
    }).catch(() => null);
    if (!r || !r.ok) { await r?.body?.cancel().catch(() => {}); return null; }
    const j = await r.json().catch(() => null);
    return Array.isArray(j) ? j.map((e: { name?: unknown; id?: unknown }) => ({ name: String(e?.name || ''), id: e?.id ? String(e.id) : null })) : null;
  },
  remove: async (paths) => {
    const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }),
    }).catch(() => null);
    if (r) await r.body?.cancel().catch(() => {});
    return !!r?.ok;
  },
};

/** Every file under a folder, its sub-folders included; null when the store couldn't list it. */
async function filesUnder(folder: string, deps: EraseDeps, cap = 50_000): Promise<string[] | null> {
  const out: string[] = [];
  const queue = [folder];
  while (queue.length) {
    const at = queue.shift()!;
    for (let offset = 0; ; offset += PAGE) {
      const page = await deps.list(at, offset);
      if (!page) return null;
      for (const e of page) {
        if (!e.name) continue;
        if (e.id === null) queue.push(`${at}/${e.name}`);   // a folder
        else out.push(`${at}/${e.name}`);
      }
      if (out.length > cap) return null;
      if (page.length < PAGE) break;
    }
  }
  return out;
}

/** Clear one site's customers' details and files. ok, or the first step that didn't save. */
export async function eraseSiteData(siteId: string, deps: EraseDeps = eraseDeps): Promise<{ ok: true } | { ok: false; step: string }> {
  if (!/^[0-9a-f-]{36}$/.test(siteId)) return { ok: false, step: 'site id' };
  // 1. the files, first
  for (const folder of eraseFolders(siteId)) {
    const files = await filesUnder(folder, deps);
    if (!files) return { ok: false, step: `files in ${folder}` };
    for (let i = 0; i < files.length; i += 100) if (!(await deps.remove(files.slice(i, i + 100)))) return { ok: false, step: `files in ${folder}` };
  }
  // 2. the rows that held people. Builder item 863: the project survey's answers first, while the
  //    studio's projects still say which are its own
  const { surveyAnswersFor, removeSurveyAnswers } = await import('../lib/survey_answers.ts');
  const answers = await surveyAnswersFor(siteId);
  if (!answers || !(await removeSurveyAnswers(answers.map((a) => a.id)))) return { ok: false, step: 'survey_responses' };
  for (const table of ERASE_TABLES) {
    const r = await svc(`${table}?site_id=eq.${siteId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    if (!r.ok) return { ok: false, step: table };
  }
  for (const [table, key] of ERASE_OTHER_KEYS) {
    const r = await svc(`${table}?${key}=eq.${siteId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    if (!r.ok) return { ok: false, step: `${table} (${key})` };
  }
  // builder item 750: with this row gone too, the bills, plan parts and late fees a studio had left behind all went to
  // them the next morning, months after it deleted them. It stays, and names nobody
  const d = await svc(`presence_deleted_customers?site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name: '', email: '', closed_at: new Date().toISOString() }) });
  if (!d.ok) return { ok: false, step: 'presence_deleted_customers' };
  // round eight, review 07 #5: the business's own Stripe link is marked disconnected (nothing in
  // Stripe changes: their account stays theirs), so nothing here takes money for them again
  const { disconnect } = await import('./deposits.ts');
  if (!(await disconnect(siteId))) return { ok: false, step: 'presence_stripe_accounts' };
  // 3. the media library's rows: their files are gone
  const m = await svc(`presence_media?site_id=eq.${siteId}&deleted_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ deleted_at: new Date().toISOString() }) });
  if (!m.ok) return { ok: false, step: 'presence_media' };
  // item 218: files already in the Trash went with the folders above; their rows lose the Trash's
  // mark, so media_gc clears them like any deleted file instead of the 30-day sweep keeping them
  const t = await svc(`presence_media?site_id=eq.${siteId}&trashed_at=not.is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ trashed_at: null }) });
  if (!t.ok && !missingColumnSignal(t.json, t.text, 'trashed_at')) return { ok: false, step: 'presence_media trash' };
  return { ok: true };
}
