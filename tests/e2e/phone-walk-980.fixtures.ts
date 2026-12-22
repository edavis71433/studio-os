import { ALL_FEATURES, STUDIO_LEVEL_NAV, STUDIO_NAV, CLIENT_NAV, type Answer } from './helpers/app';
import { WALK_NOW, daysFrom } from './helpers/clock';
import { AGENCY_API, BROADCASTS_API, COMMON, CONTACTS_API, CUSTOMERS_API, PROJECTS_API } from './tap-targets-98.fixtures';
import { SETTINGS_98 } from './tap-targets-98.settings';
import { SHARING_98 } from './tap-targets-98.sharing';
import { ANALYTICS_98 } from './tap-targets-98.analytics';
import { INBOX_98 } from './tap-targets-98.inbox';
import { PIPELINE_98 } from './tap-targets-98.pipeline-phone-numbers';
import { RECORD_98, RECORD_98_CLIENT } from './tap-targets-98.phone-tablet-walk';
import { CID, PROFILE_241 } from './tap-targets-98.customer-steps';

// Made-up data for the walk that checks every page fits a phone (phone-walk-980.spec.ts). The rich pages use the
// finger-size walk's data; the rest is here, a row or two of each shape, taken from each page's own spec. The walk
// makes every name long as it hands it over (helpers/fit-walk.ts longNames). Every name is invented.
type Api = Record<string, unknown>;
export const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', OTHER = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const LONG = 'Whitcombe & Featherstonehaugh Landscape Architecture and Garden Design';
const iso = (d: number) => daysFrom(WALK_NOW, d), ymd = (d: number) => iso(d).slice(0, 10);

const base = (AGENCY_API as Record<string, { data: Record<string, unknown> }>)['/portal/context'].data;
/** A studio with everything in its bar: to-dos due, unread news, a second studio. */
export const STUDIO: Api = { data: { ...base, edition_features: ALL_FEATURES, is_operator: true, attention_count: 23, nav: STUDIO_LEVEL_NAV, landing: '/agency.html',
  studios: [{ agency_id: CLIENT, name: LONG, role_words: 'Owner', current: true }, { agency_id: OTHER, name: `Juniper Floral Co. ${LONG}`, role_words: 'Account manager', current: false }] } };
/** The same person inside one client. */
export const INSIDE: Api = { data: { ...(STUDIO.data as Api), nav: CLIENT_NAV, scope: { site_id: CLIENT, name: LONG } } };
const DUE = { data: { partial: false, total: 14, items: Array.from({ length: 14 }, (_, i) => ({ kind: 'deal_task', id: `t${i}`, parent_id: OTHER, title: `Send the revised quote, part ${i + 1}`, due: ymd(i < 11 ? -2 : 0), context: 'Lumen Dental', href: `/pipeline.html?deal=${OTHER}`, blocked: false, later: false, order: null })) } };

// ── one page's data each ──
const siteRow = (over: Api) => ({ site_id: '', name: '', edition: 'presence', state: 'live', state_words: 'Live', address: '', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: iso(20) } },
  team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }, { who: 'staff@bistro.example', email: 'staff@bistro.example', side: 'client', role: 'Staff', me: false, invited: true }],
  tags: ['restaurant', 'Spring promotion'], published_at: iso(-60), updated_at: iso(-4), unpublished_changes: true, billing_issue: true, opened_at: iso(-1), pinned: true, thumb: null, copied: null, no_owner: false, owner: null, transfer: null, ...over });
const SITES = [
  siteRow({ site_id: 's1', name: 'Bistro Nine', address: 'https://bistro.example', domain: 'bistro.example', domain_expires_at: iso(9) }),
  siteRow({ site_id: 's2', name: 'Garage Ten', edition: 'monitor', state: 'elsewhere', state_words: 'Hosted elsewhere', address: 'https://garage.example', domain: 'garage.example' }),
  siteRow({ site_id: 's3', name: 'Cafe Eleven', state: 'not_live', state_words: 'Not live yet', published_at: null, thumb: null }),
];
const SITES_API: Api = {
  '/agency/sites': { data: SITES, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [siteRow({ site_id: 's4', name: 'Old Deli', trashed_at: iso(-3), goes_at: iso(87) })], trash_days: 90, can_people: true },
  '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: { s1: { what: 'The padlock is missing', verb: 'Fix', href: '/presence.html?client=s1#domain', kind: 'broken' } }, next_by_client: {} } },
  '/agency/kits': { data: [] }, '/agency/site-numbers': { data: {} },
};
const dom = (over: Api) => ({ domain: '', site_id: '', name: '', own: false, status: 'connected', status_words: 'Connected', tone: 'good', days_left: 200, provider: 'Registrar A', expires_at: iso(200), checked_at: iso(0), record: 'ok', padlock_until: null, checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'unknown', ...over });
const DOMAINS = { data: { domains: [dom({ domain: 'gone.example', site_id: 's9', name: 'Gone Deli', status: 'expired', status_words: 'Expired 2 days ago', tone: 'bad', days_left: -2 }), dom({ domain: 'garage.example', site_id: 's2', name: 'Garage Ten' })],
  builtin: [{ address: 'presence-cccccccccccc.netlify.app', site_id: 's3', name: 'Cafe Eleven', own: false }] }, partial: false };
const KITS = { can_manage: true, data: [
  { id: 'k1', name: 'Realty, three pages', industry_key: 'realty', created_from_site: 's1', created_by: 'owner@studio.example', created_at: iso(-30), from_name: 'Maple Lane Realty', brings: { offerings: 2, faqs: 1, voice: true, colors: true }, kind: 'template', summary: { pages: 3, sections: 14, photos: 9 } },
  { id: 'k2', name: 'Florist starter', industry_key: 'florist', created_from_site: 's9', created_by: 'pat@studio.example', created_at: iso(-40), from_name: '', brings: { offerings: 6, faqs: 4, voice: true, colors: true }, kind: 'kit' } ] };
const use = (over: Api) => ({ publishes: 0, restores: 0, skipped: 0, cost_cents: 0, publishes_why: null, burst: null, storage: { bytes: 10485760, files: 3 }, visits: { value: 100, prior: 100 }, visits_why: null, ...over });
const USAGE = { data: { s1: use({ publishes: 12, restores: 2, skipped: 1, cost_cents: 120, burst: { count: 8, day: '2026-11-09' } }), s2: use({ publishes: null, publishes_why: 'hosted_elsewhere', visits: null, visits_why: 'hosted_elsewhere' }), s3: use({ publishes: 0, publishes_why: 'not_live' }) },
  totals: { publishes: 12, restores: 2, skipped: 1, cost_cents: 120, bytes: 31457280, files: 9, visits: 200 }, days: Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, publishes: i % 5 })),
  month: '2026-11', month_label: 'November', visits_month: '2026-10', visits_label: 'October', prior_label: 'September',
  plan: { cost_cents: 10, credits: 15, host: { ok: true, team: 'Studio', plan: 'Pro', credits_included: 3000, credits_used: 714.5, period_start: iso(-10), next_period_start: iso(20), exceeded: false, read_at: iso(0), why: null } }, storage_limit: 1073741824, partial: false };
const change = (n: number, over: Api) => ({ id: `event:${n}`, at: iso(-n), from: iso(-n), who: 'pat@studio.example', who_note: '', side: 'studio', site_id: 's1', area: 'website', area_words: 'Website', text: 'published the site', count: 3, ...over });
const CHANGES = { data: { items: [change(1, {}), change(2, { area: 'photos', text: 'added 2 photos' })], next_before: iso(-9), sites: { s1: 'Bluebird Bakery' }, can_people: true,
  week: { days: Array.from({ length: 7 }, (_, i) => ({ day: ymd(i - 6), studio: 2, client: 1, auto: 0 })), total: 21, went_live: 1, by_side: { studio: 14, client: 7, auto: 0 }, people: [{ who: 'pat@studio.example', who_note: '', side: 'studio', count: 14 }], site_count: 1, sites: [{ site_id: 's1', count: 21, name: 'Bluebird Bakery' }] } } };
const PORTAL = { data: { address: `https://app.example/portal.html?studio=${OTHER}`, counts: { active: 4, waiting: 1, expired: 0, recent: 3 },
  clients: [{ site_id: CLIENT, name: 'Bacchus Kitchen', state: 'joined', invited_at: iso(-40), seen_at: iso(-2) }, { site_id: OTHER, name: 'Harbor Dental', state: 'waiting', invited_at: iso(-3), seen_at: null }],
  setup: [{ key: 'logo', done: true }, { key: 'parts', done: false }, { key: 'welcome', done: false }, { key: 'preview', done: false }, { key: 'invite', done: true }], can_edit: true } };
const CARE = { data: { ready: true, month: '2026-11-01', rows: [
  { deal_id: CLIENT, title: 'Bakery care', client: 'Corner Bakery', amount_cents: 30000, interval: 'month', status: 'active', site_id: 's1', health: { words: '92, 1 to look at', tone: 'warn' }, asked: [{ subject: 'New opening hours', at: iso(-12), status: 'open' }], what_i_did: '', done_at: null, done_by: null, has_project: true },
  { deal_id: OTHER, title: 'Plumber care', client: 'Pipe Pros', amount_cents: 20000, interval: 'month', status: 'past_due', site_id: null, health: { words: 'No website here', tone: 'none' }, asked: [], what_i_did: 'Updated the hours.', done_at: iso(-1), done_by: null, has_project: false } ] } };
const doc = (n: number, over: Api) => ({ kind: 'proposal', id: `d${n}d${n}d${n}d-2410-4111-8111-00000000000${n}`, deal_id: `deal-${n}`, deal_title: 'Website refresh', deal_gone: false, title: 'Proposal', version: 1, business: 'Harbor Yoga', person: 'Sam Ortiz', amount_cents: 480000, state: 'out', replaced_by: null, sent_at: iso(-12), opened_at: null, expires_at: iso(20), decided_at: null, created_at: iso(-12), reminded_at: null, remind_count: 0, next_remind_at: null, can_remind: true, view_url: `https://fn.example/doc/${n}`, ...over });
const DOCUMENTS = { data: { today: ymd(0), partial: false, items: [doc(1, {}), doc(2, { kind: 'contract', title: 'Service agreement', state: 'opened', opened_at: iso(-1), expires_at: iso(3) }), doc(3, { kind: 'estimate', title: 'Estimate', state: 'accepted', decided_at: iso(0), can_remind: false }), doc(4, { state: 'draft', sent_at: null, can_remind: false, view_url: null })] } };
const inv = (n: number, over: Api) => ({ id: `i${n}`, number_label: `#00${60 + n}`, title: 'Website work', amount_cents: 1250000, status: 'open', state: 'upcoming', due_date: ymd(6), issued_at: iso(-8), paid_at: null, paid_method: '', processing: false, payment_for: null, deal_id: OTHER, business: 'Cove Cafe', person: 'Ana Cruz', ...over });
const INVOICES = { data: { today: ymd(0), partial: false, items: [inv(1, {}), inv(2, { state: 'overdue', due_date: ymd(-11) }), inv(3, { status: 'paid', state: 'paid', paid_at: iso(-1), paid_method: 'check' }), inv(4, { status: 'draft', state: 'draft', issued_at: null })] } };
const prospect = (id: string, over: Api) => ({ id, business_name: 'Fresh Fades Barbershop', phone: '(818) 555-0102', website: 'https://freshfades.example', address: '2 Main St, Burbank, CA 91501', industry: 'Barber shop', site_health: 'broken', score: 95, status: 'New', search_query: 'barbers in Burbank', source: 'Google Maps', notes: null, deal_id: null, created_at: iso(-30), updated_at: iso(-30), health_word: 'No website', ...over });
const task = (n: number, over: Api) => ({ kind: 'deal_task', id: `t${n}`, parent_id: 'c1', title: 'Send the revised quote', due: ymd(-2), context: 'Jordan Vale', href: '/crm.html?contact=c1', blocked: false, later: false, order: null, for: 'person', ...over });
const TASKS = { data: { partial: false, done_days: 30, total: 3, items: [task(1, {}), task(2, { parent_id: '', title: 'Renew my insurance', due: ymd(0), context: 'Your own to-do', href: '/todos.html', for: 'me' }), task(3, { kind: 'project_task', due: ymd(9), context: 'Harbor Yoga', for: 'customer', blocked: true })], done: [task(4, { done_at: iso(-1) })] } };
const WEEK = { data: { today: ymd(0), end: ymd(6), late: 1, total: 2, partial: false, text: 'Plan for the week', days: ['late', 0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d === 'late' ? d : ymd(Number(d)), count: 1 })), clients: [
  { key: 'site:s1', site_id: 's1', client_id: null, name: 'Juniper Florals', own: false, first: true, why: 'A late invoice', items: [{ key: 'money:i1', kind: 'money', what: 'Invoice $900 is 2 days overdue', verb: 'Resend', href: '/pipeline.html#outstanding', day: ymd(-2), when: 'late', late_days: 2 }] },
  { key: 'own', site_id: null, client_id: null, name: 'Not tied to a client', own: true, first: false, why: 'Your own to-dos', items: [{ key: 'deal:d9', kind: 'task', what: 'Send the proposal', verb: 'Open deal', href: '/pipeline.html?deal=d9', day: ymd(1), when: 'day', late_days: 0 }] } ] } };
const DELETED = { data: { days: 30, partial: [], deals: [{ id: 'dddddddd-0000-4000-8000-0000000000a1', title: 'Website rebuild', stage: 'proposal', stage_label: 'Proposal sent', value_cents: 240000, person: 'Chris Park', deleted_at: iso(-3) }],
  contacts: [{ id: 'cccccccc-0000-4000-8000-0000000000b1', name: 'Sam Ortiz', email: 'sam@harboryoga.example', company: 'Harbor Yoga', deleted_at: iso(-22) }], todos: [{ id: 'abababab-0000-4000-8000-0000000000c1', title: 'Call back about the menu photos', due_date: ymd(-20), deal_id: null, deal_title: '', for_name: 'Harbor Yoga', deleted_at: iso(-6) }] } };
const svc = (key: string, label: string, connection: Api) => ({ key, label, purpose: 'See how people find you.', reads: ['the searches that lead to you'], approval: 'You approve access on the provider’s sign-in screen.', availability: 'Read-only', data: null, connection: { health: 'unknown', last_sync_at: null, connected_at: null, reason: '', ...connection } });
const CONNECTIONS = { data: { edition: 'presence_monitor', note: 'Connect the services you already use.', groups: { 'Being found': [svc('google_search_console', 'how you show up in Google Search', { status: 'expired', health: 'attention' })], 'Your numbers': [svc('google_analytics', 'your visitor numbers', { status: 'connected', health: 'ok', last_sync_at: iso(-1), connected_at: iso(-60) })] } } };
const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, label: `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i]} 2026`, this_year: 95000 + i * 20000, last_year: 80000 + i * 9000 }));
const REPORTS = { data: { generated_at: iso(0), revenue: { months, total_this_year: 2490000, total_last_year: 1554000 },
  pipeline: { count: 3, value_cents: 12605000, expected_cents: 3105000, partial: false, rows: [['lead', 'New lead', 10], ['proposal', 'Proposal sent', 50], ['contract', 'Agreement out', 75]].map(([stage, label, chance], i) => ({ stage, label, count: 1, value_cents: 4200000 + i, chance, expected_cents: 1050000, avg_days: 4 + i, longest_days: 9 + i, longest_title: 'Maple & Main' })) },
  outcomes: { window_days: 365, won: { count: 5, value_cents: 7900000 }, lost: { count: 1, value_cents: 60000 }, win_rate_pct: 83, won_by_source: [{ label: 'Website enquiry', count: 2, value_cents: 390000 }], won_by_found_via: [{ label: 'A referral', count: 3, value_cents: 545000 }], lost_by_reason: [{ label: 'Timing', count: 1, value_cents: 60000 }], days_to_close: { median_days: 19, count: 5, prior_median_days: 23 } },
  enquiries: { rows: [{ source: '/contact', last_30: 4, last_365: 31, became_deals: 9 }], last_30: 4, last_365: 31, became_deals: 9 }, overdue: { rows: [{ id: 'i1', title: 'Balance', deal: 'Kestrel Yoga', amount_cents: 65000, due_date: ymd(-9), days_overdue: 9 }], total_cents: 65000 } } };
const NUMBERS: Api = { ...AGENCY_API, '/sales/reports': REPORTS, '/analytics/portfolio': { data: { headline: 'Across 2 customers, here’s what stands out.', client_count: 2, insights: [], websites: [{ name: 'Juniper Floral Co.', draft_live: 'live', leads_waiting: 1, needs_attention: false }] } } };
const file = (n: number, over: Api) => ({ id: `aaaaaaaa-0000-4000-8000-0000000000${10 + n}`, tags: [], asset_status: 'approved', state: 'approved', created_at: iso(-n), favorite: false, in_use: false, kind: 'image', mime: 'image/jpeg', bytes: 40000, name: 'Shopfront at dusk', alt_text: 'Shopfront', ...over });
const finding = (kind: string, n: number) => ({ kind, asset_id: file(n, {}).id, detail: '' });   // the note above the files, at its longest
const FILES: Api = { '/assets/collections': { data: [{ name: 'Brand', count: 1 }] }, '/assets/health': { data: { findings: [finding('missing_alt', 1), finding('missing_alt', 2), finding('unused', 2), finding('oversized', 3)] } },
  '/assets': { data: { assets: [file(1, { brand: true, in_use: true, collection: 'Brand' }), file(2, { name: 'IMG_20261114_front_garden_final_version_12_approved_by_client.jpeg' }), file(3, { client_id: 'c1', client_name: 'Juniper Floral Co.', project_id: 'p1', client_private: true })], total: 3, shown: 3, live_count: 2, policy: 'immediate' } } };
const DEV: Api = { '/dev/files': { data: { files: [{ path: 'theme/tokens.json', kind: 'theme', editable: true }], template: { slug: 'meadow', version: '1.0.0' } } }, '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: ['accent', 'ink', 'font_body'], can_edit_css: true, updated_at: null, updated_by: null } } };
const HEALTH = { data: { overall: 'attention', areas: [{ key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' }, { key: 'domains', label: 'Domains', state: 'attention', detail: '2 expiring within 30 days.' }, { key: 'usage', label: 'Usage', state: 'ok', detail: '12 sites live.' }] } };
const company = (key: string, name: string) => ({ key, name, why: 'The database, sign-in and the server.', runs: 'The database, sign-in and the server.', where: `https://${key}.example/settings` });
const ACCOUNTS = { data: { accounts: [{ ...company('supabase', 'Supabase'), checks: ['New sign-ups are off.', 'Confirm email is on.'], checked_at: null, checked_by: null, due: true }, { ...company('github', 'GitHub'), checks: ['Two-step sign-in is on for your account.'], checked_at: iso(-20), checked_by: 'owner@studio.example', due: false }], due: 1, every_days: 92, can_tick: true, ready: true } };
const IF_I_CANT = { data: { accounts: [{ ...company('supabase', 'Supabase'), second_person: '', codes_kept: '', updated_at: null, updated_by: null }, { ...company('github', 'GitHub'), second_person: `Sam Davis, sam@studio.example, ${LONG}`, codes_kept: 'In the password manager', updated_at: iso(-3), updated_by: 'owner@studio.example' }], covered: 1, can_edit: true, ready: true, max: 200 } };
const KINDS = { data: { available: true, kinds: [{ kind: 'hero', label: 'Page banner', purpose: 'The wide image across the top of a page.', width: 1600, height: 900, aspect: '16:9' }, { kind: 'general', label: 'General image', purpose: 'A general-purpose image for anywhere on your site.', width: 1024, height: 1024, aspect: '1:1' }] } };
const EDITOR: Api = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, custom_domain: 'marlows.example' }, identity: { business_name: 'Marlow’s Kitchen and Wine Bar' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/settings': { data: {} }, '/notes': { data: [] }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/health': { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: 'marlows.example' }, draft: { state: 'changes', label: '2 changes', detail: 'ready to publish' }, last_publish: { label: 'Sun, Oct 5', detail: 'published by you' }, domain: { label: 'marlows.example', state: 'ok', detail: 'connected' } } } },
  '/changes': { data: { count: 2, first_publish: false, changes: [{ section: 'business', sentence: 'Saturday hours change from 10–4 to 9–5.' }, { section: 'offerings', sentence: '“Download menu (PDF)” joins Mains.', entity_id: 'o1' }], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': (DEV['/dev/customization']),
};

// Home with a day on it: a money band, visits, what is due, enquiries, a project waiting
const HOME: Api = {
  '/sales/summary': { data: { total: 3, open: { count: 2, value_cents: 12345600 }, won_month: { count: 1, value_cents: 3200000 }, win_rate: { pct: 100, won: 1, lost: 0 }, by_stage: [], ar: { outstanding_cents: 1600000, count: 1, overdue_cents: 0, overdue_count: 0 } } },
  '/sales/receivables': { data: { items: [{ id: 'inv-1', title: 'Deposit', amount_cents: 1600000, due_date: ymd(3), overdue: false, deal_id: 'd1', deal: 'Jordan Ellis', stripe_url: 'https://pay.example/x' }], total_cents: 1600000, overdue_cents: 0 } },
  '/sales/deals': { data: [{ id: 'd1', title: 'Jordan Ellis website build', stage: 'contract', expected_value_cents: 3200000, next_step: 'Send Jordan the kickoff details', next_step_at: ymd(0) }] },
  '/studio/customers': { data: [{ client_id: 'c1', name: 'Larkspur Kitchen', email: 'hi@larkspur.example', project_id: 'p1', project_name: 'Menu refresh', status: 'active', customer_site_id: 's1', open_support: 1, project_count: 1 }] },
  '/portal/feed': { data: { role: 'business_owner', moments: [{ id: 'm1', headline: 'Add your holiday hours', summary: 'Customers check before they visit.', moment_type: 'reminder', created_at: iso(-2) }], notices: [{ id: 'n1', kind: 'lead_followup', headline: 'A quote request is waiting for a reply', body: '', href: '/inbox.html#enquiries' }],
    pending_approvals: [{ id: 'p1', kind: 'infrastructure', title: 'Protect your email', summary: 'Add email authentication.', decide_path: '/foundations/plans/p1/decide' }], last_published: null, enquiries: [{ id: 'l1', name: 'Sam Rivera' }, { id: 'l2', name: 'Dana Lee' }] } },
  '/bookings/appointments': { data: { appointments: [{ id: 'b1', type_name: 'Strategy call', slot_start_local: `${ymd(0)}T14:30`, customer_name: 'Sam Rivera', status: 'confirmed' }, { id: 'b2', type_name: 'Intro chat', slot_start_local: `${ymd(3)}T09:00`, customer_name: 'Dana Lee', status: 'pending' }], scope: 'upcoming', pending: 1 } },
  '/projects': { data: [{ id: 'p1', name: 'Acme website build', status: 'active' }], is_studio_view: true }, '/projects/p1/report': { data: { summary: { pending_approvals: 2, open_client_actions: 1 } } },
};

/** A page's data and, where it isn't the page's plain address, where to open it. A page that isn't here is walked too, with what every page gets. */
export const PAGE_DATA: Record<string, { api: Api; at?: string }> = {
  'admin-health.html': { api: { '/admin/health-center': HEALTH, '/admin/accounts': ACCOUNTS, '/admin/if-i-cant': IF_I_CANT }, at: '/admin-health.html#behind' },
  'agency.html': { api: AGENCY_API }, 'analytics.html': { api: NUMBERS }, 'broadcasts.html': { api: BROADCASTS_API }, 'care.html': { api: { '/sales/care': CARE } },
  'changes.html': { api: { ...SITES_API, '/agency/change-log': CHANGES } }, 'client-portal.html': { api: { '/agency/portal/overview': PORTAL, '/agency/portal/asks': { data: { asks: [] } } } },
  'connections.html': { api: { '/connections': CONNECTIONS } }, 'contacts.html': { api: CONTACTS_API }, 'crm.html': { api: RECORD_98, at: `/crm.html?client=${RECORD_98_CLIENT}` }, 'customers.html': { api: CUSTOMERS_API },
  'developer.html': { api: DEV }, 'documents.html': { api: { '/sales/documents': DOCUMENTS } }, 'domains.html': { api: { '/agency/domains': DOMAINS } }, 'files.html': { api: FILES }, 'inbox.html': { api: INBOX_98 },
  'invoices.html': { api: { '/sales/invoices': INVOICES } }, 'pipeline.html': { api: PIPELINE_98 }, 'presence.html': { api: EDITOR }, 'projects.html': { api: PROJECTS_API },
  'prospects.html': { api: { '/sales/prospects': { data: [prospect('p1', {}), prospect('p2', { business_name: 'Corner Diner', website: null, site_health: 'no_website', status: 'Contacted' })] } } },
  'recently-deleted.html': { api: { '/sales/deleted': DELETED } }, 'settings.html': { api: SETTINGS_98 }, 'sharing.html': { api: { ...SITES_API, ...SHARING_98 } }, 'sites.html': { api: SITES_API }, 'templates.html': { api: { '/agency/kits': KITS } },
  'todos.html': { api: { '/sales/tasks': TASKS } }, 'usage.html': { api: { ...SITES_API, '/agency/usage': USAGE } }, 'visual-studio.html': { api: { '/visual/kinds': KINDS, '/visual/plans': { data: [] } } }, 'week.html': { api: { '/agency/week': WEEK } },
};
/** The client's own pages of the app: their Home, their files, their messages, their site in the editor. */
export const INSIDE_PAGES: Array<{ at: string; api: Api }> = [
  { at: `/today.html?client=${CLIENT}`, api: HOME }, { at: `/analytics.html?client=${CLIENT}`, api: ANALYTICS_98 }, { at: `/projects.html?client=${CLIENT}`, api: PROJECTS_API }, { at: `/files.html?client=${CLIENT}`, api: FILES }, { at: `/inbox.html?client=${CLIENT}`, api: { ...INBOX_98, '/agency/client-conversation': { data: { rows: [] } } } },
  { at: `/presence.html?client=${CLIENT}#design`, api: EDITOR }, { at: `/presence.html?client=${CLIENT}#business`, api: EDITOR }, { at: `/settings.html?client=${CLIENT}`, api: SETTINGS_98 }, { at: `/sharing.html?client=${CLIENT}`, api: SHARING_98 }, { at: `/connections.html?client=${CLIENT}`, api: { '/connections': CONNECTIONS } },
];
/** A business owner's own app, with no studio around it. */
export const OWNER: Api = { data: { ...base, is_agency: false, landing: '/today.html', attention_count: 23, nav: STUDIO_NAV, scope: null } };
export const OWNER_PAGES: Array<{ at: string; api: Api }> = [{ at: '/today.html', api: HOME }, { at: '/analytics.html', api: { ...ANALYTICS_98, '/sales/reports': REPORTS } }, { at: '/customers.html', api: CUSTOMERS_API }, { at: '/inbox.html', api: INBOX_98 }, { at: '/settings.html', api: SETTINGS_98 }];

// ── one step further in: what a link or a press opens ──
const DEAL = 'dddddddd-4444-4444-8444-dddddddddddd', PROJ = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee', WHO = 'ffffffff-6666-4666-8666-ffffffffffff';
const LINES = [{ label: `Design and build for ${LONG}`, qty: 1, unit_cents: 4800000 }, { label: 'Photography, half a day', qty: 2, unit_cents: 60000 }];
const DEAL_API: Api = { ...PIPELINE_98, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/stages': { data: { chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 } } },
  '/crm/activity': { data: { items: [{ id: 'act:c1', kind: 'activity', type: 'call', title: 'You logged a call', body: 'Walked through the homepage.', at: iso(-4), meta: 'Logged call', href: null }], upcoming: [], deal_id: DEAL, reply_to: null, reply_support_to: null } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [{ id: 't1', title: 'Send the revised quote', due_date: ymd(-2), status: 'todo' }] },
  [`/sales/deals/${DEAL}`]: { data: {
    deal: { id: DEAL, title: 'Website refresh', stage: 'contract', expected_value_cents: 4920000, contact_id: WHO, converted_client_id: null, next_step: 'Call about the photos', next_step_at: ymd(1), expected_close: ymd(20), source: 'manual', retainer: null, notes: 'Prefers email in the mornings.' },
    contact: { id: WHO, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '(555) 010-2299', company: 'Juniper Floral Co.' },
    proposals: [{ id: 'pr1', title: 'Website refresh', status: 'accepted', version: 1, total_cents: 4920000, subtotal_cents: 4920000, line_items: LINES, sent_at: iso(-9), first_viewed_at: iso(-8), decided_at: iso(-7), expires_at: iso(20) }],
    contracts: [{ id: 'k1', title: 'Service agreement', status: 'sent', body: 'The agreement.', signer_name: '', signed_at: null, version: 1, terms_snapshot: {}, created_at: iso(-6) }],
    invoices: [{ id: 'in1', title: 'Deposit', amount_cents: 2460000, purpose: 'deposit', status: 'open', state: 'open', stripe_url: 'https://pay.example/d', due_date: ymd(5), paid_at: null, created_at: iso(-6), not_sent: false }],
    estimates: [{ id: 'es1', title: 'Spring refresh', line_items: LINES, subtotal_cents: 130000, currency: 'usd', terms: '', status: 'approved', sent_at: iso(-3), expires_at: iso(27), first_viewed_at: iso(-2), decided_at: iso(-1), decided_note: 'Can we start in May?', proposal_id: null, invoice_id: null, total_cents: 117000 }],
    recurring: [{ id: 'rc1', title: 'Website care', amount_cents: 50000, currency: 'usd', every: 'month', anchor_day: 1, next_on: ymd(14), due_days: 14, times: null, sent_count: 2, status: 'active', paused_reason: '', created_at: iso(-60), updated_at: iso(-1) }],
    events: [], timeline: [], last_contacted_at: iso(-4), retainer_paid: { cents: 0, count: 0, last_at: null } } } };
/** The same deal before anything has gone out: a proposal and an agreement written, templates to start from. */
const DRAFTS_API: Api = { ...DEAL_API, '/sales/templates': { data: [{ id: 'tp1', kind: 'proposal', name: 'Website and care' }, { id: 'tp2', kind: 'contract', name: 'Website agreement' }] },
  [`/sales/deals/${DEAL}`]: { data: { ...(DEAL_API[`/sales/deals/${DEAL}`] as { data: Api }).data,
    deal: { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 4920000, contact_id: WHO, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '' },
    proposals: [{ id: 'pr1', title: 'Website refresh', status: 'draft', version: 1, subtotal_cents: 4920000, line_items: LINES }], contracts: [], invoices: [], recurring: [],
    estimates: [{ id: 'es1', title: 'Spring refresh', line_items: LINES, subtotal_cents: 130000, currency: 'usd', terms: '', status: 'draft', sent_at: null, expires_at: null, first_viewed_at: null, decided_at: null, decided_note: '', proposal_id: null, invoice_id: null, total_cents: 117000 }] } } };
const step = (over: Api) => ({ kind: 'task', owner: 'studio', state: 'todo', status: 'todo', due_date: null, overdue: false, client_visible: false, phase: null, standard: null, ticks_itself: false, client_may_tick: false, ...over });
const PROJECT_API: Api = { ...PROJECTS_API, '/projects': { data: [{ id: PROJ, name: 'Harbor Bakery website', status: 'active', client_visible: true, client_id: 'c1', target_date: ymd(20), updated_at: iso(-1) }], is_studio_view: true },
  '/studio/customers': { data: [{ client_id: 'c1', name: 'Harbor Bakery', person_name: 'Ivy Moss', customer_site_id: 's1', status: 'active' }] },
  [`/projects/${PROJ}`]: { data: { project: { id: PROJ, name: 'Harbor Bakery website', status: 'active', client_visible: true, client_id: 'c1', target_date: ymd(20) },
    milestones: [{ id: 'm1', title: 'Kickoff and brief', status: 'open', client_visible: true, due_date: null }, { id: 'm2', title: 'Logo approved', status: 'open', client_visible: true, due_date: ymd(4) }], tasks: [],
    steps: [step({ id: 't3', title: 'Share your logo', owner: 'client', state: 'waiting', client_visible: true, phase: { id: 'm1', title: 'Kickoff and brief' }, client_may_tick: true }), step({ id: 'm2', kind: 'milestone', title: 'Logo approved', status: 'open', client_visible: true, due_date: ymd(4) }), step({ id: 't5', title: 'Order the printer paper', state: 'blocked', status: 'blocked' })],
    step_count: { done: 0, total: 3, pct: 0 }, checklist: [], deliverables: [{ id: 'd1', title: 'Logo files', status: 'shared', client_visible: true }], approvals: [], events: [], progress: { pct: 0, done: 0, total: 3 }, is_studio_view: true } },
  [`/projects/${PROJ}/report`]: { data: { summary: { progress: { pct: 0, done: 0, total: 3 }, pending_approvals: 1, shared_files: 1 } } }, [`/projects/${PROJ}/messages`]: { data: [] }, [`/projects/${PROJ}/client-messages`]: { data: [], customer: { name: 'Harbor Bakery' } },
  [`/projects/${PROJ}/asks`]: { data: [{ id: 'ap2', kind: 'ok', title: 'The sitemap', state: 'waiting', overdue: true, due_date: ymd(-2), asked_at: iso(-6), answered_at: null, answer: '', reminded_at: iso(-3) }, { id: 'ap1', kind: 'file', title: 'Logo files', state: 'approved', overdue: false, due_date: null, asked_at: iso(-8), answered_at: iso(-7), answer: 'Love the blue one.', file_id: 'd1' }] },
  '/sales/customers/c1': { data: { client_id: 'c1', business_name: 'Harbor Bakery', person: null, website: { state: 'ours', site_id: 's1' }, portal: { state: 'none', email: 'ivy@harbor.example', invited_at: null, seen_at: null }, offers: { create_website: false, move_here: false, invite: true, invite_again: false, delete: true, can_manage_sites: true } } } };
export const OPENED: Array<{ name: string; at: string; api: Api; press?: string }> = [
  { name: 'a deal', at: `/pipeline.html?deal=${DEAL}`, api: DEAL_API }, { name: 'a deal’s billing', at: `/pipeline.html?deal=${DEAL}&dtab=billing`, api: DEAL_API },
  { name: 'a deal’s billing, before anything is sent', at: `/pipeline.html?deal=${DEAL}&dtab=billing`, api: DRAFTS_API },
  { name: 'a project', at: `/projects.html?project=${PROJ}`, api: PROJECT_API }, { name: 'a new customer’s page', at: `/crm.html?client_id=${CID}`, api: PROFILE_241() },
  { name: 'an enquiry', at: '/inbox.html#enquiries?sel=lead:l-9', api: INBOX_98 }, { name: 'a conversation', at: '/inbox.html', api: INBOX_98, press: '#rows [role="option"]' },
  { name: 'a customer’s preview', at: '/customers.html', api: CUSTOMERS_API, press: '[data-prev]' }, { name: 'a file', at: '/files.html', api: FILES, press: '.tile[data-open]' },
];
/** The pages in front of the app: signing in to each half of it, a new password, and taking a website over. No data: nobody is signed in. */
export const DOORS: Array<{ name: string; at: string; api?: Api }> = [
  { name: 'signing in', at: '/studio.html' }, { name: 'signing in to the portal', at: '/portal.html' }, { name: 'a new password', at: '/set-password.html' },
  { name: 'taking a website over', at: '/transfer.html', api: { '/transfers': { data: [{ id: OTHER, business: `Maple & Main Realty ${LONG}`, step: 'accept', status: 'asked_new', started_side: 'studio', studio: LONG,
    owner_name: 'Alexandria Featherstonehaugh-Whitcombe', from_email: 'sam@maple.example', to_email: 'owner@example.com', keep_old: true, expires_at: iso(12) }] } } },
];
/** What every page of the app is answered with, under the page's own data. */
export const EVERY = (context: Api): Api => ({ ...COMMON, '/sales/my-tasks': DUE, '/portal/context': context });

// ── the client's portal ──
const PID = '11111111-1111-4111-8111-111111111111', REQ = 'dddddddd-0000-4000-8000-000000000001';
export const PORTAL_API = {
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [],
    studio: { name: LONG, logo_url: null, accent: '#5b3fa0', is_default: false, site_id: OTHER }, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: '' } } } },
  '/portal/feed': { data: { role: 'business_owner', moments: [{ id: 'mo1', headline: 'Your new photos are up', summary: 'Twelve photos, in place.', moment_type: 'good_news', created_at: iso(-4) }], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, kind: 'message', title: `A new message, number ${i + 1}`, created_at: iso(-4), read_at: null })), unread_count: 12 },
  '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }, { id: OTHER, name: 'Care plan', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [{ id: 'm1', title: 'Design', status: 'in_progress', due_date: ymd(9) }], events: [],
    tasks: [{ id: 'c1', title: 'Send back your project questionnaire', status: 'todo', client_action_required: true, source: 'checklist:questionnaire_returned', derived: {} }, { id: 'c2', title: 'Send your content and photos', status: 'todo', client_action_required: true, source: 'checklist:content_received', derived: {} }],
    deliverables: [{ id: 'dl1', title: 'Homepage design', status: 'shared', created_at: iso(-3), file: { id: 'f1', name: 'homepage_design_final_version_12.pdf', mime: 'application/pdf' } }], approvals: [{ id: 'ap1', title: 'Homepage design', status: 'pending', due_date: ymd(4) }], surveys: [{ id: 'sv1', title: 'Project questionnaire' }], progress: { total: 2, done: 0, pct: 0 } } },
  [`/client/projects/${PID}/messages`]: { data: [] },
  '/client/billing': { data: { invoices: [{ id: 'i1', name: 'Deposit', number: '#0001', amount: 12500, status: 'open', due_date: ymd(9), pay_url: 'https://pay.example/i1' }, { id: 'i2', name: 'Balance', number: '#0002', amount: 500, status: 'paid', paid_at: iso(-9) }], summary: { open_count: 1, paid_count: 1 } } },
  '/client/documents': { data: { documents: [{ id: 'cd1', kind: 'contract', title: 'Service agreement', status: 'signed', signed_at: iso(-30), url: 'https://fn.example/doc/1', created_at: iso(-31) }, { id: 'cd2', kind: 'proposal', title: 'Proposal', status: 'sent', url: 'https://fn.example/doc/2', created_at: iso(-3) }] } },
  '/client/reports': { data: { reports: [{ month: '2026-11', label: 'November 2026', url: 'https://fn.example/report/1' }] } }, '/client/faq': { data: { html: '<h3>How long does it take?</h3><p>Two weeks.</p>', faq: { items: [{ q: 'How long does it take?', a: 'Two weeks.' }] } } },
  '/client/kit': { data: null }, '/client/ask': { data: { on: true } }, '/client/services': { data: [] },
  '/client/portal-pages': { data: { pages: [{ id: 'p1', title: 'How we work together' }], links: [{ label: `Book a call with ${LONG}`, kind: 'url', url: 'https://example.com/book' }] } },
  '/client/website-stats': { data: { published: true, elsewhere: false, site: { url: 'https://greenway.example', temporary: false, last_published_at: iso(-20) }, month: { visitors: 14, has_data: true, enquiries: 1, bookings: 0, taps: 3, sources: [] }, search: null } }, '/client/website-thumb': { data: null },
  '/client/book': { data: { site_id: OTHER, open: false } }, '/portal/members': { data: [{ id: 'm1', email: 'maria@greenway.example', status: 'active' }, { id: 'm2', email: 'jo@greenway.example', status: 'invited' }] }, '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
  '/client/support': { data: [{ id: REQ, subject: 'New opening hours', status: 'open', project_id: PID, created_at: iso(-2), updated_at: iso(-1) }] },
  [`/client/support/${REQ}`]: { data: { request: { id: REQ, subject: 'New opening hours', status: 'open', body: 'We open at nine now.', created_at: iso(-2) }, messages: [{ id: 'sm1', body: 'Done, have a look.', author_kind: 'studio', created_at: iso(-1) }] } },
} as unknown as Record<string, Answer>;
export const PORTAL_VIEWS = ['#home', '#messages', '#documents', '#invoices', '#ask', '#account', `?project=${PID}`, `?support=${REQ}`];
