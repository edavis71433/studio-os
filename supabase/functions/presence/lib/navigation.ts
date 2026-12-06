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
export interface NavItem { key: string; label: string; href: string; desc?: string; hidden?: boolean; }
// `utility: true` sections are the account/overflow items (Settings, Connections,
// Help). They are composed the same way (Edition × Role) but the shell renders
// them in the profile/overflow menu, keeping the PRIMARY bar to outcomes only
// (Today · Website · Customers · Files · Analytics · Inbox). ⌘K still reaches them.
export interface NavSection { key: string; label: string; items: NavItem[]; utility?: boolean; }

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
 *  its page, its buttons elsewhere and its ⌘K entry. */
export const HIDEABLE_SECTIONS: ReadonlyArray<{ key: string; label: string; what: string }> = [
  { key: 'sites', label: 'Sites', what: 'Every client’s website as a card, and their domains.' },
  { key: 'inbox', label: 'Inbox', what: 'Messages, approvals, notices and new enquiries.' },
  { key: 'customers', label: 'Customers', what: 'Your customers and the people at each.' },
  { key: 'pipeline', label: 'Pipeline', what: 'Deals by stage, proposals and agreements.' },
  { key: 'projects', label: 'Projects', what: 'The work you do for each client.' },
  { key: 'files', label: 'Files', what: 'Photos, brand files and documents.' },
];
export const hideableKey = (k: unknown): k is string => HIDEABLE_SECTIONS.some((h) => h.key === k);
/** The stored list, cleaned: known keys only, each once. */
export function normalizeHidden(raw: unknown): string[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { hidden?: unknown }).hidden) ? (raw as { hidden: unknown[] }).hidden : Array.isArray(raw) ? raw : [];
  const out: string[] = [];
  for (const k of list) if (hideableKey(k) && !out.includes(k)) out.push(k);
  return out;
}
/** A section the studio hid keeps every item, ⌘K-only, so the shell draws nothing for it. */
function applyHidden(sections: NavSection[], hidden: string[] | undefined): NavSection[] {
  if (!hidden || !hidden.length) return sections;
  return sections.map((s) => hidden.includes(s.key) && !s.utility ? { ...s, items: s.items.map((i) => ({ ...i, hidden: true })) } : s);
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
  const hid = (key: string, label: string, href: string, desc?: string): NavItem => ({ key, label, href, desc, hidden: true });
  const sections: NavSection[] = [];
  if (flagsOf(c).hasWebsite) {
    const site: NavItem[] = [{ key: 'content', label: 'Website', href: '/presence.html', desc: 'The website you work on: its pages, styles and photos.' }];
    if (c.edition !== 'monitor') site.push(hid('design', 'Edit site', '/presence.html#design'), hid('add_page', 'Add a page', '/presence.html#addpage', 'A new page on the site — pick a layout or start blank.'));
    if (canPublish(c)) site.push(hid('publish', 'Publish', '/presence.html#publish', 'Publish now, or schedule it to go live on its own — and see or cancel what’s scheduled.'));
    site.push(hid('history', 'Versions', '/presence.html#history'));
    sections.push({ key: 'website', label: 'Website', items: site });
    sections.push({ key: 'files', label: 'Files', items: [{ key: 'files_all', label: 'Files', href: '/files.html' }] });   // no Visual Studio: keeping an AI image is an approval
  }
  if (flagsOf(c).hasDeveloper && has(c, 'use_developer_mode')) sections.push({ key: 'code', label: 'Code', items: [{ key: 'developer', label: 'Developer tools', href: '/developer.html', desc: 'Your site’s colors and type, your own styles (CSS) and a block of your own HTML.' }] });   // builder item 495
  sections.push({ key: 'help', label: 'Help', items: [hid('help', 'Help', '/help.html')], utility: true });
  return sections;
}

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
  // its ⌘K entry (hidden: true). The three menus:
  //   studio level (agency, not scoped) — Home · Inbox · Customers · Pipeline ·
  //     Projects · Files, then Your website · Settings (8)
  //   inside a client (agency, scoped) — Overview · Website · Record · Project ·
  //     Messages · Files (the client's 6; studio-wide items hide)
  //   a plain owner — Today · Website · Customers · Pipeline · Projects · Inbox ·
  //     Files · Analytics, then Settings
  const f = flagsOf(c);
  const sections: NavSection[] = [];
  const single = (key: string, label: string, href: string, desc?: string) => sections.push({ key, label, items: [{ key, label, href, desc }] });
  const utility = (key: string, label: string, href: string, desc?: string) => sections.push({ key, label, items: [{ key, label, href, desc }], utility: true });
  const hid = (key: string, label: string, href: string, desc?: string): NavItem => ({ key, label, href, desc, hidden: true });

  // Phase 1 overhaul / Oct 2026 studio audit: an AGENCY member at studio level
  // (not drilled into a client) lands on agency.html — their home. Drilled into
  // a client, the menu becomes the CLIENT's (their Today is "Overview").
  const studioLevel = !!c.isAgency && !c.scoped;
  const clientScoped = !!c.isAgency && !!c.scoped;

  // The website builder's own pages. Since the nav cut the menu shows ONE door
  // (the builder's own rail has these); each stays a ⌘K destination.
  const websiteSubItems = (): NavItem[] => {
    const items: NavItem[] = [];
    items.push(hid('business_info', 'Business details', '/presence.html#business'));
    if (c.edition !== 'monitor') items.push(hid('design', 'Edit site', '/presence.html#design'));
    // the two jobs the audit found unfindable (⌘K "domain"/"page" → nothing): named, one search away
    if (canDraft(c)) items.push(hid('add_page', 'Add a page', '/presence.html#addpage', 'A new page on your site — pick a layout or start blank.'));
    if (canPublish(c)) items.push(hid('domain', 'Domain & email', '/presence.html#domain', 'Put your site on your own domain (yourbusiness.com); email records and the padlock.'));
    // Publish now or later — one place (Oct 2026 audit change 3: schedule.html retired;
    // the desc keeps "schedule" findable from ⌘K, which matches on desc).
    if (canPublish(c)) items.push(hid('publish', 'Publish', '/presence.html#publish', 'Publish now, or schedule it to go live on its own — and see or cancel what’s scheduled.'));
    // builder list item 215: who changed what on this site, and when (a reviewer is never shown it)
    if (has(c, 'edit')) items.push(hid('changes', 'Changes', '/changes.html', 'Who changed what on this website, and when, in sentences: saves, publishes, invites and checkpoints.'));
    if (canPublish(c)) items.push(hid('history', 'Versions', '/presence.html#history'));
    // builder item 202: ⌘K "health" opens the health check where it lives now, the website's Search tab
    // (item 184 moved it there from the Overview, whose description still sent "health" to it)
    items.push(hid('site_health', 'Health check', '/presence.html#search', 'Is the site healthy: what’s broken or missing, and its address. On the website’s Search tab (health).'));
    return items;
  };
  const WEBSITE_DESC = 'Your site at a glance: the draft, what’s live, and what’s left before it can go live.';

  // ── Inside a client: the client's six ──────────────────────────────────────
  if (clientScoped) {
    // Overview — their Today
    if (f.hasBusinessOS) single('overview', 'Overview', '/today.html', 'This client’s Today — what’s changed and what needs you for them.');
    // Website — their builder (one door; the sub-pages stay in ⌘K)
    if (f.hasWebsite) sections.push({ key: 'website', label: 'Website', items: [{ key: 'content', label: 'Website', href: '/presence.html', desc: WEBSITE_DESC }, ...websiteSubItems()] });
    // Record — deal · billing · details (the shell carries ?client=<site> onto every href)
    if (f.hasRelationship) sections.push({ key: 'record', label: 'Record', items: [
      { key: 'record', label: 'Record', href: '/crm.html', desc: 'This client’s record — their deal, invoices, details and activity on one page.' },
      // Oct 2026 audit bug 10: ⌘K "billing" lands on money (the record's Invoices tab), never on Customers.
      // Item 166: money owed to the studio is called Invoices or Who owes you; "billing" stays in the words so search finds it.
      hid('billing', 'Invoices', '/crm.html?tab=billing', 'This client’s invoices, deposits and payment schedule (their billing).'),
    ] });
    // Project — the work you do for them (projects.html opens the single project directly)
    if (f.hasRelationship) single('project', 'Project', '/projects.html', 'The work you’re doing for this client — tasks, milestones, approvals.');
    // Messages — their conversations (item 166: "Inbox" here read like the studio-wide Inbox, so mail seemed missing)
    single('messages', 'Messages', '/inbox.html', 'Everything this client has sent or is waiting on — messages, approvals, requests.');
    // Files — theirs, including their private files (Visual Studio stays a ⌘K entry + a button on Files)
    if (f.hasWebsite) sections.push({ key: 'files', label: 'Files', items: [{ key: 'files_all', label: 'Files', href: '/files.html', desc: 'This client’s photos, brand and documents — including the files private to them.' }, ...(canDraft(c) ? [hid('files_visual', 'Visual Studio', '/visual-studio.html', 'Make an image for their site.')] : [])] });
    // the studio-wide places are one search away while scoped (never drawn)
    if (f.hasRelationship) sections.push({ key: 'studio', label: 'Studio', items: [
      hid('home', 'Studio home', '/agency.html', 'Back to your studio — every client, what needs you today, and your money.'),
      hid('customers', 'All customers', '/customers.html'),
      hid('pipeline', 'Pipeline', '/pipeline.html', 'Deals by stage — proposals, agreements and payments move through here.'),
      ...(f.hasReports ? [hid('analytics', 'Analytics', '/analytics.html')] : []),
    ] });
    // Settings · Help — one search away; the bell · help · account icons sit under the client's menu
    const scopedSettings: NavItem[] = [hid('settings', 'Settings', '/settings.html')];
    if (f.hasClientPortal && has(c, 'invite')) scopedSettings.push(hid('sharing', 'Sharing & access', '/sharing.html'));
    sections.push({ key: 'settings', label: 'Settings', items: scopedSettings, utility: true });
    sections.push({ key: 'help', label: 'Help', items: [hid('help', 'Help', '/help.html')], utility: true });
    return sections.filter((s) => s.items.length > 0);
  }

  // ── Studio level and the plain owner ───────────────────────────────────────
  // Home (studio) / Today (owner) — the calm home. The studio's home carries
  // the Numbers section, so Analytics is a ⌘K entry under it ("See all numbers").
  if (studioLevel) {
    const home: NavItem[] = [{ key: 'home', label: 'Home', href: '/agency.html', desc: 'Your studio’s home — every client, what needs you today, your money and your numbers.' }];
    sections.push({ key: 'home', label: 'Home', items: home });
    // Builder list item 176: ⌘K "week" opens Plan my week (Home's greeting card and the Sites header carry the button)
    home.push(hid('week', 'Plan my week', '/week.html', 'Every client in the order they need you over the next seven days: what’s late, what’s due and what’s coming.'));
    // Builder list items 43 and 52 (Nov 2026): every client's website as a card, and
    // every domain in one list (Squarespace's dashboard and its Domains tab). One place
    // in the menu; Domains is a tab on the page and one search away.
    if (f.hasWebsite) sections.push({ key: 'sites', label: 'Sites', items: [
      { key: 'sites', label: 'Sites', href: '/sites.html', desc: 'Every client’s website as a card: a live picture, its address, when it renews and who can edit.' },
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
  } else if (f.hasBusinessOS) {
    single('today', 'Today', '/today.html');
  }

  // Website — one door to the builder (the builder's own rail has its pages).
  // For an agency at studio level their OWN marketing site is a utility item
  // ("Your website", foot of the sidebar); for a plain owner it is their product.
  const websiteSection = (label: string): NavSection => ({ key: 'website', label, items: [{ key: 'content', label, href: '/presence.html', desc: WEBSITE_DESC }, ...websiteSubItems()] });
  if (f.hasWebsite && !studioLevel) sections.push(websiteSection('Website'));

  // Inbox — THE ONE place for what needs you: messages, approvals, notices, leads.
  // Broadcasts ("Send an update") is a button in its toolbar + a ⌘K entry.
  const inbox: NavItem[] = [{ key: 'inbox', label: 'Inbox', href: '/inbox.html', desc: 'The one place for everything that needs you — messages, approvals, notices, and new enquiries.' }];
  if (f.hasRelationship) inbox.push(hid('broadcasts', 'Send an update', '/broadcasts.html', 'Send an update (a broadcast) to many customers at once.'));
  // Studio level: Home · Inbox · Customers (the approved order). Owner: Today · Website · Customers · … · Inbox.
  if (studioLevel) sections.push({ key: 'inbox', label: 'Inbox', items: inbox });

  // To-dos — sales item 85 (Nov 2026): a page of its own, for everything the studio has to do,
  // for anyone (a person, a customer, a deal or nobody). Home's card stays the short version.
  if (f.hasRelationship) sections.push({ key: 'todos', label: 'To-dos', items: [
    { key: 'todos', label: 'To-dos', href: '/todos.html', desc: 'Everything you have to do, for anyone: a person, a customer or a deal. Overdue, today, this week, later.' },
  ] });

  // Customers — the relationship area (internally: the CRM): the roster with its
  // People tab and its + Add button. FIX 6: the item opens the ROSTER
  // (customers.html), never the single-client record; a customer opens crm.html.
  if (f.hasRelationship) {
    const customers: NavItem[] = [{ key: 'customers', label: 'Customers', href: '/customers.html', desc: 'Every customer — each client and the people behind them — with their deal, project, files and messages on one record.' }];
    // Oct 2026 studio audit, change 4: onboarding stays findable from ⌘K ("add",
    // "client", "new") — agency.html opens its Add-a-customer dialog on #add.
    if (studioLevel) customers.push(hid('add_client', 'Add a customer', '/agency.html#add', 'Save a new customer or client. Their website and their portal invite come later, from their profile.'));
    customers.push(hid('contacts', 'Contacts', '/contacts.html', 'The people — one may belong to a customer. Also the People tab on Customers.'));
    sections.push({ key: 'customers', label: 'Customers', items: customers });
  }

  // Builder list item 236 (Nov 2026): the client portal's own page, right under Customers: its
  // address to share, who has joined, and a short list to set it up. Studio level only.
  if (studioLevel && f.hasRelationship && f.hasClientPortal) sections.push({ key: 'client_portal', label: 'Client portal', items: [
    { key: 'client_portal', label: 'Client portal', href: '/client-portal.html', desc: 'Your clients’ portal: its address to share, who has joined, what they see, and a short list to set it up.' },
  ] });

  // Pipeline — the sales deals, as its own top-level outcome (Phase 1 overhaul:
  // it was a sub-item under Customers, which hid where the money lived).
  if (f.hasRelationship) sections.push({ key: 'pipeline', label: 'Pipeline', items: [
    { key: 'pipeline', label: 'Pipeline', href: '/pipeline.html', desc: 'Deals by stage — proposals, agreements and payments move through here.' },
    // Oct 2026 audit bug 10: ⌘K "billing" lands on money — Pipeline's Outstanding ("who owes you"), never on Customers
    hid('billing', 'Who owes you', '/pipeline.html#outstanding', 'Invoices not paid yet, deposits and payment schedules: money owed to you (billing).'),
  ] });

  // Invoices — sales item 85 (Nov 2026): every invoice sent, with what's owed, overdue and paid.
  if (f.hasRelationship) sections.push({ key: 'invoices', label: 'Invoices', items: [
    { key: 'invoices', label: 'Invoices', href: '/invoices.html', desc: 'Every invoice you have sent: what is owed to you, what is overdue, what is paid (billing, money).' },
  ] });
  // Documents — sales item 180 (Nov 22 2026 review): every proposal, estimate and agreement in one list.
  if (f.hasRelationship) sections.push({ key: 'documents', label: 'Documents', items: [
    { key: 'documents', label: 'Documents', href: '/documents.html', desc: 'Every proposal, estimate and agreement: which are still out, opened, accepted, signed or expired, with Remind.' },
  ] });

  // Prospects — the step before the pipeline (Semrush review item 112). Its own
  // section: the bar draws one visible item per section. Studio level only: the
  // finds are scored, and the draft written, as a web studio's pitch.
  if (f.hasRelationship && studioLevel) sections.push({ key: 'prospects', label: 'Prospects', items: [
    { key: 'prospects', label: 'Prospects', href: '/prospects.html', desc: 'Find local businesses to pitch — each scored by how much they need a website. Nothing is emailed from here.' },
  ] });

  // Projects — the service-delivery area (P2-D): the work you do FOR customers.
  if (f.hasRelationship) single('projects', 'Projects', '/projects.html');

  if (!studioLevel) sections.push({ key: 'inbox', label: 'Inbox', items: inbox });

  // Files — the business library (internally: the DAM). Photos, brand, documents,
  // downloads. Visual Studio ("Make an image") is a button on Files + a ⌘K entry.
  if (f.hasWebsite) {
    const files: NavItem[] = [{ key: 'files_all', label: 'Files', href: '/files.html' }];
    if (canDraft(c)) files.push(hid('files_visual', 'Visual Studio', '/visual-studio.html', 'Make an image for your site or a post.'));
    sections.push({ key: 'files', label: 'Files', items: files });
  }

  // Analytics — a first-class place for everyone: it was one of the things you could
  // only find by searching at studio level.
  if (f.hasReports) single('analytics', 'Analytics', '/analytics.html', 'All your numbers — visitors, enquiries, money — in plain English.');

  // Studio — an agency edition WITHOUT the relationship feature still needs a way
  // to its portfolio; with it, Home above IS the studio.
  if (f.hasAgency && studioLevel && !f.hasRelationship) single('studio', 'Studio', '/agency.html');

  // ── utilities (the foot of the sidebar; the account menu on the top bar) ──
  // The agency's OWN website: one door, out of the primary bar, once it's live. A studio
  // whose own site lives elsewhere (Squarespace, say) found an empty, never-published
  // placeholder behind "Your website" and took it for a client's site (Nov 9 2026). Until
  // the studio publishes a site here, it is one search entry, and its clients' sites are
  // on Sites; the builder's own pages stay in search either way.
  if (f.hasWebsite && studioLevel) {
    if (c.siteLive) sections.push({ ...websiteSection('Your website'), utility: true });
    else sections.push({ key: 'website', label: 'Your website', utility: true, items: [
      hid('content', 'Your studio’s own site', '/presence.html', 'Build your studio’s own website on Studio OS, if you want it here. Your clients’ sites are on Sites.'),
      ...websiteSubItems(),
    ] });
  }

  // Connections — integrations. A card on Settings owns them; ⌘K keeps the entry.
  if (f.hasConnected) sections.push({ key: 'connections', label: 'Connections', items: [hid('connections', 'Connections', '/connections.html', 'The services connected to your business — Google, Yelp, booking, email.')], utility: true });

  // Settings — one item; Sharing & access, Developer and Health are cards on the
  // page (Billing lives here, per the constitution) and ⌘K entries.
  const settings: NavItem[] = [{ key: 'settings', label: 'Settings', href: '/settings.html' }];
  // Oct 2026 audit bug 10: ⌘K "plan" and "team" each find their card on Settings
  // (Plan & billing is the owner's / the studio's own; Team is the studio's seats).
  // Builder item 202: only for whoever Settings shows the plan to (the account's owner; staff see all),
  // so a team member's "plan" never lands on Settings with the card hidden
  if (c.role === 'business_owner' || c.isOperator) settings.push(hid('plan', 'Your plan', '/settings.html#billing', 'Your Studio OS plan, when it renews, and how to change it — not the invoices you send.'));
  if (studioLevel) settings.push(hid('team', 'Team', '/settings.html#team', 'Who is on your studio’s team, their roles, and the seats your plan covers.'));
  // sales item 83: ⌘K "deleted", "restore" or "trash" finds the one place deleted deals, contacts and to-dos wait
  if (studioLevel && f.hasRelationship) settings.push(hid('deleted', 'Recently deleted', '/recently-deleted.html', 'Deals, contacts and to-dos deleted in the last 30 days, each with Restore (trash, undo).'));
  if (studioLevel && f.hasRelationship) settings.push(hid('care', 'This month', '/care.html', 'Your retainer clients this month: their website, what they asked, and what you did (sales item 261).'));
  if (f.hasClientPortal && has(c, 'invite')) settings.push(hid('sharing', 'Sharing & access', '/sharing.html', 'Who can sign in — your team, what clients can see, reviewer links.'));
  if (f.hasDeveloper && has(c, 'use_developer_mode')) settings.push(hid('developer', 'Developer tools', '/developer.html', 'Your site’s colors and type, your own styles (CSS) and a block of your own HTML.'));   // builder item 165: its plain name
  // Oct 2026 audit change 11: the Health Center's door — a status line on the studio's
  // home for platform staff, and ⌘K "health" finds the page itself (staff only).
  if (c.isOperator) settings.push(hid('health', 'Health Center', '/admin-health.html', 'Platform health — background jobs, domains, billing, email posture and errors, in ten areas.'));
  sections.push({ key: 'settings', label: 'Settings', items: settings, utility: true });

  // Get started — the guided first run of a NEW client site, listed only until it is
  // live. A studio's own draft site is a practice site: never a wizard in its menu.
  if (c.siteLive === false && f.hasWebsite && canDraft(c) && !studioLevel) utility('get_started', 'Get started', '/get-started.html', 'The first week — your profile, your first customer, your first invoice.');

  // Help — the ? icon in every menu's foot; the page stays a ⌘K entry.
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
