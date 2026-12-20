// ── Studio OS Information Architecture (A7.5) — navigation as DATA ────────────
// ONE catalog; the visible nav is derived from the caller's role + edition +
// capabilities. This is why Studio OS is one product across every edition/role:
// a capability the caller doesn't have simply doesn't appear — no empty menus,
// no dead ends, no separate builds. Pure — reads the frozen role/visibility
// models, never modifies them.
import type { SiteRole, SiteCapability } from './site_roles.ts';
import { editionFlags, type EditionKey, type EditionFlags } from '../commerce/editions.ts';

// `desc` is a one-line, plain-language note on what the destination is FOR. It
// disambiguates near-synonym surfaces (e.g. the Inbox vs its focused cuts) for a
// non-technical owner. Optional; surfaces that render it (overflow menu / ⌘K)
// show it as a subtitle, but nothing depends on it.
// `hidden: true` items are ⌘K destinations the MENU does not draw (Oct 2026 nav
// cut: the sidebar lists eight places; every deeper page stays one search away
// and is reachable from the place that owns it). The shell skips them in the
// sidebar, the drawer and the account menu; `flatten` (the palette) keeps them.
// `words` (builder item 804, Dec 2026) are the everyday words people type for a place
// ("opening hours", "teammate", "who owes me"): search matches them, nobody sees them.
export interface NavItem { key: string; label: string; href: string; desc?: string; hidden?: boolean; words?: string; }
// `utility: true` sections are the account/overflow items (Settings, Connections,
// Help). They are composed the same way (Edition × Role) but the shell renders
// them in the profile/overflow menu, keeping the PRIMARY bar to outcomes only
// (Today · Website · Customers · Files · Analytics · Inbox). ⌘K still reaches them.
// `group` (builder item 799, Figma PC6veAy1hwHicCZCP5SS47 frame 1:2): the heading a
// studio's menu draws over a run of places, Clients or Sales; `more` is the run
// after them (Files, Analytics), a gap on a computer and a "More" row of tiles on a
// phone, where Settings joins it (frame 2:367). The shell holds the heading words.
export type NavGroup = 'clients' | 'sales' | 'more';
export interface NavSection { key: string; label: string; items: NavItem[]; utility?: boolean; group?: NavGroup; }

export interface NavContext {
  role: SiteRole;
  edition: string;              // site edition: 'monitor' (observe-only) | 'presence' (full)
  capabilities: SiteCapability[];
  isAgency: boolean;            // the caller is also an agency member
  isOperator: boolean;          // staff/system (operator)
  editionKey?: EditionKey;      // Phase D: the FEATURE edition; when absent, all features (today's behavior)
  isManagedClient?: boolean;    // the caller is an agency's CLIENT signed into their OWN (bridged) site — client experience, not operator tools
  scoped?: boolean;             // Phase 1 overhaul: an agency operator drilled INTO a client (x-dds-scope-site set) — the client's Website is primary there
  hiddenSections?: string[];    // builder list item 54: menu areas the studio hid (studio level only); their items become ⌘K-only, nothing is deleted
  siteLive?: boolean;           // Oct 2026 nav cut: the site has been published (presence_sites.status 'live' / last_published_at) — "Get started" is listed only until then
}

const has = (c: NavContext, cap: SiteCapability) => c.capabilities.includes(cap);

/** Item 54: the studio-level areas a studio may take out of its menu, with the
 *  words Settings shows for each. Home and Settings stay; a hidden area keeps
 *  its page, its buttons elsewhere and its ⌘K entry. Builder item 799 (Dec 2026):
 *  every other area, in the menu's own order and groups (it was six of them). */
export const HIDEABLE_SECTIONS: ReadonlyArray<{ key: string; label: string; what: string; group?: NavGroup }> = [
  { key: 'inbox', label: 'Inbox', what: 'Messages, approvals, notices and new enquiries.' },
  { key: 'todos', label: 'To-dos', what: 'Everything you have to do, for anyone, by the day it’s due.' },
  { key: 'customers', label: 'Customers', what: 'Your customers and the people at each. Client portal is a tab there.', group: 'clients' },
  { key: 'sites', label: 'Sites', what: 'Every client’s website as a card, and their domains.', group: 'clients' },
  { key: 'projects', label: 'Projects', what: 'The work you do for each client.', group: 'clients' },
  { key: 'pipeline', label: 'Pipeline', what: 'Deals by stage, from enquiry to won. Prospects is a tab there.', group: 'sales' },
  { key: 'documents', label: 'Documents', what: 'Every proposal, estimate and agreement, and where each stands.', group: 'sales' },
  { key: 'invoices', label: 'Invoices', what: 'Every invoice: what’s owed to you, what’s late and what’s paid.', group: 'sales' },
  { key: 'files', label: 'Files', what: 'Photos, brand files and documents.', group: 'more' },
  { key: 'analytics', label: 'Analytics', what: 'Your numbers: visitors, enquiries and money.', group: 'more' },
  { key: 'website', label: 'Your website', what: 'Your studio’s own website, once it’s live here.', group: 'more' },
];
export const hideableKey = (k: unknown): k is string => HIDEABLE_SECTIONS.some((h) => h.key === k);
/** The stored list, cleaned: known keys only, each once. */
export function normalizeHidden(raw: unknown): string[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { hidden?: unknown }).hidden) ? (raw as { hidden: unknown[] }).hidden : Array.isArray(raw) ? raw : [];
  const out: string[] = [];
  for (const k of list) if (hideableKey(k) && !out.includes(k)) out.push(k);
  return out;
}
/** A section the studio hid keeps every item, ⌘K-only, so the shell draws nothing for it.
 *  Of the foot's sections only Your website can go: Settings and Help always stay. */
function applyHidden(sections: NavSection[], hidden: string[] | undefined): NavSection[] {
  if (!hidden || !hidden.length) return sections;
  return sections.map((s) => hidden.includes(s.key) && (!s.utility || s.key === 'website') ? { ...s, items: s.items.map((i) => ({ ...i, hidden: true })) } : s);
}
const canDraft = (c: NavContext) => c.edition !== 'monitor' && has(c, 'edit');       // Monitor never drafts
const canPublish = (c: NavContext) => c.edition !== 'monitor' && has(c, 'publish');

// Every feature on — the default when no edition entitlement is set, so existing
// behavior is preserved exactly. An explicit editionKey narrows this.
const ALL_FEATURES: EditionFlags = { hasWebsite: true, hasBusinessOS: true, hasRelationship: true, hasConnected: true, hasReports: true, hasClientPortal: true, hasDeveloper: true, hasAgency: true, hasEnterprise: true };
const flagsOf = (c: NavContext): EditionFlags => (c.editionKey ? editionFlags(c.editionKey) : ALL_FEATURES);

/** The client reviewer's whole world is one calm surface. */
function reviewerNav(): NavSection[] {
  return [{ key: 'client', label: 'Your updates', items: [
    { key: 'feed', label: 'Updates', href: '/client.html' },
  ] }];
}

/** Builder item 220: a Designer's whole menu is the website they work on, its files
 *  and Help. No Home, Inbox, Customers, Pipeline, Invoices, Projects, Analytics or
 *  Settings: index.ts refuses every one of them to a Designer, so none is listed,
 *  not even as a search entry. Publish and Versions only for a seat that may publish.
 *  Builder item 495: a Developer's menu is the same, plus Developer tools. */
function designerNav(c: NavContext): NavSection[] {
  const hid = (key: string, label: string, href: string, desc?: string, words?: string): NavItem => ({ key, label, href, desc, hidden: true, words });
  const sections: NavSection[] = [];
  if (flagsOf(c).hasWebsite) {
    const site: NavItem[] = [{ key: 'content', label: 'Website', href: '/presence.html', desc: 'The website you work on: its pages, styles and photos.', words: 'site web pages' }];
    if (c.edition !== 'monitor') site.push(hid('design', 'Edit site', '/presence.html#design', undefined, W.design), hid('add_page', 'Add a page', '/presence.html#addpage', 'A new page on the site — pick a layout or start blank.', W.add_page), hid('photos', 'Photos and logo', '/presence.html#media', PHOTOS_DESC, W.photos));
    if (canPublish(c)) site.push(hid('publish', 'Publish', '/presence.html#publish', 'Publish now, or schedule it to go live on its own — and see or cancel what’s scheduled.', W.publish));
    site.push(hid('history', 'Versions', '/presence.html#history', VERSIONS_DESC, W.history));
    sections.push({ key: 'website', label: 'Website', items: site });
    sections.push({ key: 'files', label: 'Files', items: [{ key: 'files_all', label: 'Files', href: '/files.html', words: W.files }] });   // no Visual Studio: keeping an AI image is an approval
  }
  if (flagsOf(c).hasDeveloper && has(c, 'use_developer_mode')) sections.push({ key: 'code', label: 'Code', items: [{ key: 'developer', label: 'Developer tools', href: '/developer.html', desc: 'Your site’s colors and type, your own styles (CSS) and a block of your own HTML.', words: W.developer }] });   // builder item 495
  sections.push({ key: 'help', label: 'Help', items: [hid('help', 'Help', '/help.html', undefined, W.help), passwordItem()], utility: true });
  return sections;
}

/** Builder item 804 (Dec 2026, the ease-of-use review): the words people type for each
 *  place, so search answers them. "Opening hours" found nothing and "invite" offered no
 *  way to invite anyone. Lower case, any order; search reads them with the label and the
 *  line under it. Keep a word only where that place really does the job. */
const W = {
  home: 'home start dashboard today overview what needs me needs you',
  today: 'home start dashboard today overview what needs me needs you',
  overview: 'home overview start today what needs me',
  week: 'week plan calendar schedule upcoming due',
  inbox: 'messages message email emails reply replies enquiries enquiry leads approvals notices conversations',
  broadcasts: 'newsletter announcement email everyone mass mailing bulk list',
  todos: 'tasks task reminders reminder todo list follow up',
  customers: 'clients client people crm accounts',
  add_client: 'new client add customer onboard',
  contacts: 'people person contact phone numbers emails',
  client_portal: 'portal invite client clients sign in login access their portal share',
  sites: 'websites website site web',
  domains: 'domain domains url web address dns www connect a domain',
  kits: 'templates template starter kit kits',
  usage: 'usage cost costs netlify storage visits publishes',
  changes: 'changes history who changed edits activity log',
  new_site: 'new website build create make start',
  projects: 'work jobs job tasks milestones checklist delivery',
  pipeline: 'deals deal sales leads stages board',
  billing: 'who owes me owes owed money unpaid outstanding billing',
  prospects: 'prospect prospects find businesses pitch cold outreach leads near me',
  documents: 'proposals proposal estimates estimate quotes quote agreements agreement contracts contract sign',
  invoices: 'invoice invoices bill bills billing who owes me owed money unpaid paid payments cancel void refund',
  files: 'photos photo pictures picture images image logo uploads documents library brand',
  files_visual: 'make an image ai picture generate design graphic',
  analytics: 'numbers stats statistics visitors traffic reports charts',
  business_info: 'hours opening hours open closed holiday holidays phone address name email contact details location',
  design: 'edit change words text page pages design',
  add_page: 'new page add page',
  photos: 'photo photos picture pictures image images logo icon hero cover gallery',
  google: 'google search seo show up ranking rank search console business profile maps found connect',
  domain: 'domain url web address dns www email records padlock ssl connect',
  publish: 'publish go live live launch put website live make live push',
  history: 'undo restore go back earlier version versions history unpublish',
  site_health: 'health broken check problems',
  connections: 'google yelp booking email connect integrations calendar accounts',
  settings: 'settings preferences account options',
  plan: 'plan billing subscription upgrade price',
  team: 'teammate teammates team staff employee employees colleague people seats roles invite members',
  deleted: 'deleted trash restore undo bin removed',
  care: 'retainer retainers monthly care plan this month maintenance',
  sharing: 'sharing access invite people roles reviewer link share',
  developer: 'code css html developer',
  help: 'help how do i questions support guide',
  record: 'record details customer profile deal contact information',
  project: 'work jobs tasks milestones approvals',
  messages: 'inbox messages email reply conversations requests',
};
const PHOTOS_DESC = 'The website’s photos: set the logo, the main picture and the one shown when it’s shared.';
const VERSIONS_DESC = 'Every version of the website: go back to an earlier one, or undo a publish.';
/** Everyone's own sign-in: a new password, one search away ("password" found nothing). */
const passwordItem = (): NavItem => ({ key: 'password', label: 'Change your password', href: '/set-password.html', desc: 'Choose a new password for signing in.', hidden: true, words: 'password reset forgot sign in login' });

/** Build the visible navigation for a caller. Empty sections are dropped, so
 *  every edition/role feels intentionally designed. */
export function buildNav(c: NavContext): NavSection[] {
  if (c.role === 'client_reviewer') return reviewerNav();
  if (c.role === 'designer' || c.role === 'developer') return designerNav(c);   // builder items 220 and 495
  // A converted/bridged customer owns their own site (role = business_owner) but is
  // the studio's CLIENT — they get the calm client surface, never the operator
  // workspace (no "Customers"/CRM, no "build your site" prompts). Same one surface
  // as the reviewer; presentation only (entitlements/billing/bridge unchanged).
  if (c.isManagedClient) return reviewerNav();

  // ── Architecture v1.0 (frozen): the PRIMARY bar is OUTCOMES ONLY. Utilities
  // (Settings, Connections, Help) are composed the same way but flagged `utility`
  // so the shell renders them at the foot of the sidebar / in the account menu.
  // No CMS/CRM/DAM/portal words ever reach the UI; the internal routes are
  // unchanged. A section with ONE visible item renders as a plain link; a
  // section with several renders as a group. `hidden` items are ⌘K-only.
  //
  // Oct 2026 nav cut (the approved mockup — "it's overwhelming, some stuff
  // shouldn't even be there, some is repetitive"): the menu lists the PLACES,
  // and every tool lives on the place that owns it. Nothing is deleted — a
  // page that leaves the menu keeps its URL, a button on its owner page, and
  // its ⌘K entry (hidden: true). Builder items 799 and 800 (Dec 2026, Figma
  // PC6veAy1hwHicCZCP5SS47 frame 1:2, Eric's yes Dec 15): the studio's flat list of 14
  // became 11 under headings; Prospects is a tab on Pipeline and Client portal a tab on
  // Customers (both stay one search away). The three menus:
  //   studio level (agency, not scoped) — Home · Inbox · To-dos; Clients: Customers ·
  //     Sites · Projects; Sales: Pipeline · Documents · Invoices; Files · Analytics; then
  //     Your website (once live) · Settings, with Ask for help (the shell's) above Settings
  //   inside a client (agency, scoped) — Home · Website · Customer details · Project ·
  //     Messages · Files (the client's 6; studio-wide items hide)
  //   a plain owner — Today · Website · To-dos · Customers · Pipeline · Invoices ·
  //     Documents · Projects · Inbox · Files · Analytics, then Settings
  const f = flagsOf(c);
  const sections: NavSection[] = [];
  const single = (key: string, label: string, href: string, desc?: string, group?: NavGroup) => sections.push({ key, label, items: [{ key, label, href, desc, words: (W as Record<string, string>)[key] }], ...(group ? { group } : {}) });
  const utility = (key: string, label: string, href: string, desc?: string) => sections.push({ key, label, items: [{ key, label, href, desc }], utility: true });
  const hid = (key: string, label: string, href: string, desc?: string, words?: string): NavItem => ({ key, label, href, desc, hidden: true, words: words ?? (W as Record<string, string>)[key] });

  // Phase 1 overhaul / Oct 2026 studio audit: an AGENCY member at studio level
  // (not drilled into a client) lands on agency.html — their home. Drilled into
  // a client, the menu becomes the CLIENT's (their first page is their Home).
  const studioLevel = !!c.isAgency && !c.scoped;
  const clientScoped = !!c.isAgency && !!c.scoped;
  const grp = (g: NavGroup) => studioLevel ? { group: g } : {};   // only the studio's menu is drawn in groups

  // The website builder's own pages. Since the nav cut the menu shows ONE door
  // (the builder's own rail has these); each stays a ⌘K destination.
  const websiteSubItems = (): NavItem[] => {
    const items: NavItem[] = [];
    // builder item 804: "opening hours" finds where hours are set
    items.push(hid('business_info', 'Business details', '/presence.html#business', 'Your business’s name, phone, address and opening hours, as your website shows them.'));
    if (c.edition !== 'monitor') items.push(hid('design', 'Edit site', '/presence.html#design'));
    // the two jobs the audit found unfindable (⌘K "domain"/"page" → nothing): named, one search away
    if (canDraft(c)) items.push(hid('add_page', 'Add a page', '/presence.html#addpage', 'A new page on your site — pick a layout or start blank.'));
    // builder item 804: "logo", "photo" and "picture" find where the website's photos and logo are set
    if (canDraft(c)) items.push(hid('photos', 'Photos and logo', '/presence.html#media', PHOTOS_DESC));
    if (canPublish(c)) items.push(hid('domain', 'Domain & email', '/presence.html#domain', 'Put your site on your own domain (yourbusiness.com); email records and the padlock.'));
    // Publish now or later — one place (Oct 2026 audit change 3: schedule.html retired;
    // the desc keeps "schedule" findable from ⌘K, which matches on desc).
    if (canPublish(c)) items.push(hid('publish', 'Publish', '/presence.html#publish', 'Publish now, or schedule it to go live on its own — and see or cancel what’s scheduled.'));
    // builder list item 215: who changed what on this site, and when (a reviewer is never shown it)
    if (has(c, 'edit')) items.push(hid('changes', 'Changes', '/changes.html', 'Who changed what on this website, and when, in sentences: saves, publishes, invites and checkpoints.'));
    if (canPublish(c)) items.push(hid('history', 'Versions', '/presence.html#history', VERSIONS_DESC));
    // builder item 804: "Google" finds the website's Google tab (the page's own menu names it so, item 800)
    items.push(hid('google', 'Google', '/presence.html#search', 'How the website shows up on Google: search, the Google Business Profile and the health check.'));
    // builder item 202: ⌘K "health" opens the health check where it lives now, the website's Google tab
    // (item 184 moved it there from the Overview, whose description still sent "health" to it)
    items.push(hid('site_health', 'Health check', '/presence.html#search', 'Is the site healthy: what’s broken or missing, and its address. On the website’s Google tab (health).'));
    return items;
  };
  const WEBSITE_DESC = 'Your site at a glance: the draft, what’s live, and what’s left before it can go live.';

  // ── Inside a client: the client's six ──────────────────────────────────────
  if (clientScoped) {
    // Home — their first page (builder item 800: it was "Overview"; the key stays)
    if (f.hasBusinessOS) single('overview', 'Home', '/today.html', 'This client’s Home — what’s changed and what needs you for them.');
    // Website — their builder (one door; the sub-pages stay in ⌘K)
    if (f.hasWebsite) sections.push({ key: 'website', label: 'Website', items: [{ key: 'content', label: 'Website', href: '/presence.html', desc: WEBSITE_DESC, words: W.sites }, ...websiteSubItems()] });
    // Customer details — deal · billing · details (the shell carries ?client=<site> onto every href).
    // Builder item 800: it was "Record"; the key stays.
    if (f.hasRelationship) sections.push({ key: 'record', label: 'Customer details', items: [
      { key: 'record', label: 'Customer details', href: '/crm.html', desc: 'This client’s details — their deal, invoices, details and activity on one page.', words: W.record },
      // Oct 2026 audit bug 10: ⌘K "billing" lands on money (the record's Invoices tab), never on Customers.
      // Item 166: money owed to the studio is called Invoices or Who owes you; "billing" stays in the words so search finds it.
      hid('billing', 'Invoices', '/crm.html?tab=billing', 'This client’s invoices, deposits and payment schedule (their billing).', W.invoices),
    ] });
    // Project — the work you do for them (projects.html opens the single project directly)
    if (f.hasRelationship) single('project', 'Project', '/projects.html', 'The work you’re doing for this client — tasks, milestones, approvals.');
    // Messages — their conversations (item 166: "Inbox" here read like the studio-wide Inbox, so mail seemed missing)
    single('messages', 'Messages', '/inbox.html', 'Everything this client has sent or is waiting on — messages, approvals, requests.');
    // Files — theirs, including their private files (Visual Studio stays a ⌘K entry + a button on Files)
    if (f.hasWebsite) sections.push({ key: 'files', label: 'Files', items: [{ key: 'files_all', label: 'Files', href: '/files.html', desc: 'This client’s photos, brand and documents — including the files private to them.', words: W.files }, ...(canDraft(c) ? [hid('files_visual', 'Visual Studio', '/visual-studio.html', 'Make an image for their site.')] : [])] });
    // the studio-wide places are one search away while scoped (never drawn)
    if (f.hasRelationship) sections.push({ key: 'studio', label: 'Studio', items: [
      hid('home', 'Studio home', '/agency.html', 'Back to your studio — every client, what needs you today, and your money.', 'back studio all clients home'),
      hid('customers', 'All customers', '/customers.html'),
      hid('pipeline', 'Pipeline', '/pipeline.html', 'Deals by stage — proposals, agreements and payments move through here.'),
      ...(f.hasReports ? [hid('analytics', 'Analytics', '/analytics.html')] : []),
    ] });
    // Settings · Help — one search away; Ask for help and the bell · account icons sit under the client's menu
    const scopedSettings: NavItem[] = [hid('settings', 'Settings', '/settings.html')];
    if (f.hasClientPortal && has(c, 'invite')) scopedSettings.push(hid('sharing', 'Sharing & access', '/sharing.html'));
    sections.push({ key: 'settings', label: 'Settings', items: scopedSettings, utility: true });
    sections.push({ key: 'help', label: 'Help', items: [hid('help', 'Help', '/help.html'), passwordItem()], utility: true });
    return sections.filter((s) => s.items.length > 0);
  }

  // ── Studio level and the plain owner: the places, built once ───────────────
  // Home (studio) / Today (owner) — the calm home.
  const homeSec = (): NavSection => ({ key: 'home', label: 'Home', items: [
    { key: 'home', label: 'Home', href: '/agency.html', desc: 'Your studio’s home — every client, what needs you today, your money and your numbers.', words: W.home },
    // Builder list item 176: ⌘K "week" opens Plan my week (Home's greeting card and the Sites header carry the button)
    hid('week', 'Plan my week', '/week.html', 'Every client in the order they need you over the next seven days: what’s late, what’s due and what’s coming.'),
  ] });
  // Builder list items 43 and 52 (Nov 2026): every client's website as a card, and
  // every domain in one list (Squarespace's dashboard and its Domains tab). One place
  // in the menu; Domains is a tab on the page and one search away.
  const sitesSec = (): NavSection => ({ key: 'sites', label: 'Sites', ...grp('clients'), items: [
    { key: 'sites', label: 'Sites', href: '/sites.html', desc: 'Every client’s website as a card: a live picture, its address, when it renews and who can edit.', words: W.sites },
    hid('domains', 'Domains', '/domains.html', 'Every domain your clients use: its status, where it’s registered, and when it expires.'),
    // Oct 2026 audit bug 10: ⌘K "kit" finds the starter kits. Item 166: they live on Sites' Templates tab now, with the templates (before New site, whose words say "kit" too)
    hid('kits', 'Templates and starter kits', '/templates.html', 'Every template and starter kit you saved: what each brings and where it came from. Rename or remove them.'),
    // builder list item 210: the Usage tab on Sites, one search away
    hid('usage', 'Usage', '/usage.html', 'What each client uses this month: publishes and what they cost at Netlify, storage and visits.'),
    // builder list item 215: the Changes tab on Sites, one search away
    hid('changes', 'Changes', '/changes.html', 'Who changed what on every client’s site, and when: the week by who made the changes, then each change in a sentence.'),
    // item 135: ⌘K "new site" opens the New site box (sites.html opens it on #new)
    hid('new_site', 'New site', '/sites.html#new', 'Make a site from a business name and, if you like, a template or starter kit. Nobody is emailed until you invite the owner.'),
  ] });
  // Website — one door to the builder (the builder's own rail has its pages).
  // For an agency at studio level their OWN marketing site is a utility item
  // ("Your website", foot of the sidebar); for a plain owner it is their product.
  const websiteSection = (label: string): NavSection => ({ key: 'website', label, items: [{ key: 'content', label, href: '/presence.html', desc: WEBSITE_DESC, words: W.sites }, ...websiteSubItems()] });
  // Inbox — THE ONE place for what needs you: messages, approvals, notices, leads.
  // Broadcasts ("Send an update") is a button in its toolbar + a ⌘K entry.
  const inboxSec = (): NavSection => ({ key: 'inbox', label: 'Inbox', items: [
    { key: 'inbox', label: 'Inbox', href: '/inbox.html', desc: 'The one place for everything that needs you — messages, approvals, notices, and new enquiries.', words: W.inbox },
    ...(f.hasRelationship ? [hid('broadcasts', 'Send an update', '/broadcasts.html', 'Send an update (a broadcast) to many customers at once.')] : []),
  ] });
  // To-dos — sales item 85 (Nov 2026): a page of its own, for everything the studio has to do,
  // for anyone (a person, a customer, a deal or nobody). Home's card stays the short version.
  const todosSec = (): NavSection => ({ key: 'todos', label: 'To-dos', items: [
    { key: 'todos', label: 'To-dos', href: '/todos.html', desc: 'Everything you have to do, for anyone: a person, a customer or a deal. Overdue, today, this week, later.', words: W.todos },
  ] });
  // Customers — the relationship area (internally: the CRM): the roster with its
  // People tab and its + Add button. FIX 6: the item opens the ROSTER
  // (customers.html), never the single-client record; a customer opens crm.html.
  const customersSec = (): NavSection => {
    const customers: NavItem[] = [{ key: 'customers', label: 'Customers', href: '/customers.html', desc: 'Every customer — each client and the people behind them — with their deal, project, files and messages on one page.', words: W.customers }];
    // Oct 2026 studio audit, change 4: onboarding stays findable from ⌘K ("add",
    // "client", "new") — agency.html opens its Add-a-customer dialog on #add.
    if (studioLevel) customers.push(hid('add_client', 'Add a customer', '/agency.html#add', 'Save a new customer or client. Their website and their portal invite come later, from their profile.'));
    customers.push(hid('contacts', 'Contacts', '/contacts.html', 'The people — one may belong to a customer. Also the People tab on Customers.'));
    // Builder list item 236 (Nov 2026): the client portal's own page: its address to share, who has
    // joined, and a short list to set it up. Builder item 799: a tab on Customers, not a place in the
    // menu; listed here, its page lights Customers, and search still finds it. Studio level only.
    if (studioLevel && f.hasClientPortal) customers.push(hid('client_portal', 'Client portal', '/client-portal.html', 'Your clients’ portal: its address to share, who has joined, what they see, and a short list to set it up. A tab on Customers.'));
    return { key: 'customers', label: 'Customers', ...grp('clients'), items: customers };
  };
  // Pipeline — the sales deals, as its own top-level outcome (Phase 1 overhaul:
  // it was a sub-item under Customers, which hid where the money lived).
  const pipelineSec = (): NavSection => ({ key: 'pipeline', label: 'Pipeline', ...grp('sales'), items: [
    { key: 'pipeline', label: 'Pipeline', href: '/pipeline.html', desc: 'Deals by stage — proposals, agreements and payments move through here.', words: W.pipeline },
    // Oct 2026 audit bug 10: ⌘K "billing" lands on money — Pipeline's Outstanding ("who owes you"), never on Customers
    hid('billing', 'Who owes you', '/pipeline.html#outstanding', 'Invoices not paid yet, deposits and payment schedules: money owed to you (billing).'),
    // Prospects — the step before the pipeline (Semrush review item 112). Builder item 799: a tab on
    // Pipeline, not a place in the menu. Studio level only: the finds are scored, and the draft written,
    // as a web studio's pitch.
    ...(studioLevel ? [hid('prospects', 'Prospects', '/prospects.html', 'Find local businesses to pitch — each scored by how much they need a website. Nothing is emailed from here. A tab on Pipeline.')] : []),
  ] });
  // Invoices — sales item 85 (Nov 2026): every invoice sent, with what's owed, overdue and paid.
  const invoicesSec = (): NavSection => ({ key: 'invoices', label: 'Invoices', ...grp('sales'), items: [
    { key: 'invoices', label: 'Invoices', href: '/invoices.html', desc: 'Every invoice you have sent: what is owed to you, what is overdue, what is paid (billing, money).', words: W.invoices },
  ] });
  // Documents — sales item 180 (Nov 22 2026 review): every proposal, estimate and agreement in one list.
  const documentsSec = (): NavSection => ({ key: 'documents', label: 'Documents', ...grp('sales'), items: [
    { key: 'documents', label: 'Documents', href: '/documents.html', desc: 'Every proposal, estimate and agreement: which are still out, opened, accepted, signed or expired, with Remind.', words: W.documents },
  ] });
  // Projects — the service-delivery area (P2-D): the work you do FOR customers.
  const projectsSec = (): NavSection => ({ key: 'projects', label: 'Projects', ...grp('clients'), items: [{ key: 'projects', label: 'Projects', href: '/projects.html', words: W.projects }] });
  // Files — the business library (internally: the DAM). Photos, brand, documents,
  // downloads. Visual Studio ("Make an image") is a button on Files + a ⌘K entry.
  const filesSec = (): NavSection => ({ key: 'files', label: 'Files', ...grp('more'), items: [
    { key: 'files_all', label: 'Files', href: '/files.html', words: W.files },
    ...(canDraft(c) ? [hid('files_visual', 'Visual Studio', '/visual-studio.html', 'Make an image for your site or a post.')] : []),
  ] });
  // Analytics — a first-class place for everyone: it was one of the things you could
  // only find by searching at studio level.
  const analyticsSec = (): NavSection => ({ key: 'analytics', label: 'Analytics', ...grp('more'), items: [{ key: 'analytics', label: 'Analytics', href: '/analytics.html', desc: 'All your numbers — visitors, enquiries, money — in plain English.', words: W.analytics }] });

  if (studioLevel) {
    // Figma frame 1:2: Home · Inbox · To-dos; Clients; Sales; then Files · Analytics
    sections.push(homeSec(), inboxSec());
    if (f.hasRelationship) sections.push(todosSec(), customersSec());
    if (f.hasWebsite) sections.push(sitesSec());
    if (f.hasRelationship) sections.push(projectsSec(), pipelineSec(), documentsSec(), invoicesSec());
    if (f.hasWebsite) sections.push(filesSec());
    if (f.hasReports) sections.push(analyticsSec());
    // Studio — an agency edition WITHOUT the relationship feature still needs a way
    // to its portfolio; with it, Home above IS the studio.
    if (f.hasAgency && !f.hasRelationship) single('studio', 'Studio', '/agency.html');
  } else {
    if (f.hasBusinessOS) single('today', 'Today', '/today.html', undefined);
    if (f.hasWebsite) sections.push(websiteSection('Website'));
    if (f.hasRelationship) sections.push(todosSec(), customersSec(), pipelineSec(), invoicesSec(), documentsSec(), projectsSec());
    sections.push(inboxSec());
    if (f.hasWebsite) sections.push(filesSec());
    if (f.hasReports) sections.push(analyticsSec());
  }

  // ── utilities (the foot of the sidebar; the account menu on the top bar) ──
  // The agency's OWN website: one door, out of the primary bar, once it's live. A studio
  // whose own site lives elsewhere (Squarespace, say) found an empty, never-published
  // placeholder behind "Your website" and took it for a client's site (Nov 9 2026). Until
  // the studio publishes a site here, it is one search entry, and its clients' sites are
  // on Sites; the builder's own pages stay in search either way.
  if (f.hasWebsite && studioLevel) {
    if (c.siteLive) sections.push({ ...websiteSection('Your website'), utility: true });
    else sections.push({ key: 'website', label: 'Your website', utility: true, items: [
      hid('content', 'Your studio’s own site', '/presence.html', 'Build your studio’s own website on Studio OS, if you want it here. Your clients’ sites are on Sites.', ''),
      ...websiteSubItems(),
    ] });
  }

  // Connections — integrations. A card on Settings owns them; ⌘K keeps the entry.
  if (f.hasConnected) sections.push({ key: 'connections', label: 'Connections', items: [hid('connections', 'Connections', '/connections.html', 'The services connected to your business — Google, Yelp, booking, email.')], utility: true });

  // Settings — one item; Sharing & access, Developer and Health are cards on the
  // page (Billing lives here, per the constitution) and ⌘K entries.
  const settings: NavItem[] = [{ key: 'settings', label: 'Settings', href: '/settings.html', words: W.settings }];
  // Oct 2026 audit bug 10: ⌘K "plan" and "team" each find their card on Settings
  // (Plan & billing is the owner's / the studio's own; Team is the studio's seats).
  // Builder item 202: only for whoever Settings shows the plan to (the account's owner; staff see all),
  // so a team member's "plan" never lands on Settings with the card hidden
  if (c.role === 'business_owner' || c.isOperator) settings.push(hid('plan', 'Your plan', '/settings.html#billing', 'Your Studio OS plan, when it renews, and how to change it — not the invoices you send.'));
  if (studioLevel) settings.push(hid('team', 'Team', '/settings.html#team', 'Who is on your studio’s team, their roles, and the seats your plan covers. Invite a teammate here.'));
  // sales item 83: ⌘K "deleted", "restore" or "trash" finds the one place deleted deals, contacts and to-dos wait
  if (studioLevel && f.hasRelationship) settings.push(hid('deleted', 'Recently deleted', '/recently-deleted.html', 'Deals, contacts and to-dos deleted in the last 30 days, each with Restore (trash, undo).'));
  // builder item 800: the retainer clients' page is Monthly care (it was "This month")
  if (studioLevel && f.hasRelationship) settings.push(hid('care', 'Monthly care', '/care.html', 'Your monthly care clients: their website, what they asked for, and what you did this month (retainers).'));
  if (f.hasClientPortal && has(c, 'invite')) settings.push(hid('sharing', 'Sharing & access', '/sharing.html', 'Who can sign in — your team, what clients can see, reviewer links.'));
  if (f.hasDeveloper && has(c, 'use_developer_mode')) settings.push(hid('developer', 'Developer tools', '/developer.html', 'Your site’s colors and type, your own styles (CSS) and a block of your own HTML.'));   // builder item 165: its plain name
  // Oct 2026 audit change 11: the Health Center's door — a status line on the studio's
  // home for platform staff, and ⌘K "health" finds the page itself (staff only).
  if (c.isOperator) settings.push(hid('health', 'Health Center', '/admin-health.html', 'Every website’s health, and how Studio OS itself is running.', 'health status platform'));
  settings.push(passwordItem());   // builder item 804: "password" found nothing
  sections.push({ key: 'settings', label: 'Settings', items: settings, utility: true });

  // Get started — the guided first run of a NEW client site, listed only until it is
  // live. A studio's own draft site is a practice site: never a wizard in its menu.
  if (c.siteLive === false && f.hasWebsite && canDraft(c) && !studioLevel) utility('get_started', 'Get started', '/get-started.html', 'The first week — your profile, your first customer, your first invoice.');

  // Help — the page stays a ⌘K entry; the shell's labelled Ask for help sits at the menu's foot.
  sections.push({ key: 'help', label: 'Help', items: [hid('help', 'Help', '/help.html')], utility: true });

  return applyHidden(sections.filter((s) => s.items.length > 0), studioLevel ? c.hiddenSections : undefined);
}

/** The caller's landing surface, by role + edition. A CMS-Only account lands on
 *  its website; everyone with Business OS lands on Today; agency on the portfolio. */
export function landingFor(c: NavContext): string {
  if (c.role === 'designer' || c.role === 'developer') return '/presence.html';   // builder items 220 and 495: the website they work on
  if (c.role === 'client_reviewer' || c.isManagedClient) return '/client.html';
  if (c.isAgency) return '/agency.html';
  const f = flagsOf(c);
  if (!f.hasBusinessOS && f.hasWebsite) return '/presence.html';
  return '/today.html';
}
