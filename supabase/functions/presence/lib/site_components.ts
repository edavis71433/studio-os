// ── Structured component library (Phase T) — blocks, not a page builder ──────
// PARTIALLY WIRED (Phase T-STARTER, Jul 13 2026): the `industries[]` model on each
// component is now read in production by routes/content.ts (handleBlockSuggestions →
// componentsForIndustry) to order the "Add a section" library recommended-first.
// The rest of this catalog (fields/schema/a11y contracts) remains the frozen-
// architecture spec its render engine + SDK read; do not assume those guard runtime.
// The "structured site builder" is a catalog of REUSABLE BLOCKS defined as DATA:
// each declares its fields, validation, the schema.org it emits, its a11y
// contract, and whether AI can assist. Templates realize a selection of these;
// customers turn a block on and fill its fields (structured content → deterministic
// render). This is NOT drag-and-drop and NOT arbitrary layout — it preserves
// structured content, determinism, and approval-first. Adding a component is one
// data entry + a template realizing it; the architecture never changes.
//
// Pure + testable. The render engine and the SDK both read this catalog.

export type FieldType = 'text' | 'richtext' | 'url' | 'email' | 'phone' | 'image' | 'number' | 'time' | 'list' | 'enum' | 'boolean' | 'color';
export interface ComponentField {
  key: string;
  type: FieldType;
  required?: boolean;
  repeatable?: boolean;         // a list of this field/group
  aiAssist?: boolean;           // the writer can draft this (still approval-first)
  max?: number;                 // length or count cap
  /** for 'enum' fields: the allowed values, default first. For the `variant` field
   *  (Wave-1 G4 style variants) the FIRST option is the default look and is stored
   *  as ABSENT (no `variant` key) — mirrors lib/site_blocks.ts BLOCK_VARIANTS. */
  options?: string[];
}
export interface ComponentDef {
  key: string;
  label: string;
  category: 'header' | 'content' | 'proof' | 'commerce' | 'contact' | 'media' | 'community';
  purpose: string;
  fields: ComponentField[];
  /** schema.org type this block contributes (or null — presentational only). */
  schema: string | null;
  /** the a11y contract every realization MUST meet. */
  a11y: string;
  /** SEO role (what it contributes to discoverability). */
  seo: string;
  /** industries this block is especially relevant to ('*' = all). */
  industries: string[];
}

const t = (key: string, type: FieldType, extra: Partial<ComponentField> = {}): ComponentField => ({ key, type, ...extra });

// The V1 catalog. ~30 structured blocks covering the milestone's list.
export const COMPONENTS: ComponentDef[] = [
  { key: 'hero', label: 'Hero', category: 'header', purpose: 'The opening — who you are + the primary action.',
    fields: [t('headline', 'text', { required: true, aiAssist: true, max: 90 }), t('subhead', 'text', { aiAssist: true, max: 180 }), t('image', 'image'), t('primary_cta', 'text'), t('primary_cta_url', 'url')],
    schema: null, a11y: 'single h1, alt text on the image, CTA is a real focusable link', seo: 'carries the h1 + the OG image', industries: ['*'] },
  { key: 'services', label: 'Services / Offerings', category: 'content', purpose: 'What you offer, grouped.',
    fields: [t('items', 'list', { repeatable: true, required: true, aiAssist: true }), t('category', 'text'), t('price_text', 'text'), t('description', 'richtext', { aiAssist: true }), t('image', 'image')],
    schema: 'Service / MenuItem / Product (industry-driven)', a11y: 'list semantics, headings per group', seo: 'ItemList + per-item schema', industries: ['*'] },
  { key: 'features', label: 'Features / Highlights', category: 'content', purpose: 'A few reasons to choose you.',
    fields: [t('items', 'list', { repeatable: true, aiAssist: true }), t('icon', 'enum'), t('variant', 'enum', { options: ['grid', 'numbered', 'tiles'] })], schema: null, a11y: 'list semantics', seo: 'supporting keywords', industries: ['*'] },
  { key: 'pricing', label: 'Pricing / Packages', category: 'commerce', purpose: 'Tiers or packages.',
    fields: [t('tiers', 'list', { repeatable: true }), t('price_text', 'text'), t('features', 'list', { repeatable: true }), t('cta_url', 'url'), t('variant', 'enum', { options: ['cards', 'list', 'menu', 'plans'] }), t('featured', 'number')], schema: 'Offer', a11y: 'table or list, not color-only emphasis', seo: 'Offer/PriceSpecification', industries: ['professional', 'fitness', 'salon', 'home_services', 'generic'] },
  { key: 'testimonials', label: 'Testimonials', category: 'proof', purpose: 'Customers in their own words.',
    fields: [t('quote', 'richtext', { required: true }), t('author', 'text', { required: true }), t('source', 'text'), t('date', 'text')], schema: 'Review', a11y: 'blockquote + cite', seo: 'Review schema', industries: ['*'] },
  { key: 'reviews', label: 'Aggregate Reviews', category: 'proof', purpose: 'A star rating summary (from connected sources).',
    fields: [t('rating', 'number'), t('count', 'number'), t('source', 'text')], schema: 'AggregateRating', a11y: 'rating announced as text, not stars alone', seo: 'AggregateRating (rich result)', industries: ['*'] },
  { key: 'reviews_wall', label: 'Reviews wall (native)', category: 'proof', purpose: 'Show real, owner-approved customer reviews you collect on your own site, with their stars. Google shows no stars in its results for a business’s own reviews.',
    fields: [t('title', 'text'), t('variant', 'enum', { options: ['cards', 'quotes', 'strip'] })], schema: 'Review + AggregateRating', a11y: 'each rating announced as text; owner reply labelled', seo: 'Review + AggregateRating (honest counts; no star rich result for a business’s own reviews)', industries: ['*'] },
  { key: 'faq', label: 'FAQ', category: 'content', purpose: 'Answers to common questions.',
    fields: [t('question', 'text', { required: true, repeatable: true, aiAssist: true }), t('answer', 'richtext', { required: true, aiAssist: true })], schema: 'FAQPage', a11y: 'accessible disclosure or plain headings', seo: 'FAQPage (rich result)', industries: ['*'] },
  { key: 'team', label: 'Team', category: 'content', purpose: 'The people behind the business.',
    fields: [t('name', 'text', { required: true, repeatable: true }), t('role', 'text'), t('bio', 'richtext', { aiAssist: true }), t('image', 'image')], schema: 'Person', a11y: 'alt text = name + role', seo: 'Person schema', industries: ['professional', 'law', 'medical', 'salon', 'real_estate'] },
  { key: 'gallery', label: 'Gallery', category: 'media', purpose: 'Photos of your work or space.',
    // Wave-2 G18 (DM-7/DM-11): `caption` = optional per-image label (index-aligned
    // with images; a media-set's per-view text); `zoom` = opt-in tap-to-zoom
    // lightbox (zero-JS :target overlay), composing with every layout variant.
    fields: [t('images', 'image', { repeatable: true, required: true }), t('caption', 'text', { repeatable: true, max: 160 }), t('zoom', 'boolean'), t('variant', 'enum', { options: ['grid', 'masonry', 'filmstrip'] })], schema: 'ImageObject', a11y: 'meaningful alt text per image, not decorative; lightbox anchors focusable with visible focus + large labelled close', seo: 'ImageObject', industries: ['*'] },
  { key: 'before_after', label: 'Before / After', category: 'media', purpose: 'Show the transformation.',
    fields: [t('before', 'image', { required: true }), t('after', 'image', { required: true }), t('caption', 'text')], schema: 'ImageObject', a11y: 'labelled before/after, alt text on both', seo: 'ImageObject', industries: ['home_services', 'salon', 'cleaning', 'landscaping', 'medical'] },
  { key: 'process', label: 'Process / Timeline', category: 'content', purpose: 'How working with you goes, step by step.',
    fields: [t('step', 'text', { required: true, repeatable: true, aiAssist: true }), t('detail', 'richtext', { aiAssist: true })], schema: 'HowTo', a11y: 'ordered list semantics', seo: 'HowTo', industries: ['home_services', 'professional', 'contractor'] },
  { key: 'cta', label: 'Call to Action', category: 'header', purpose: 'A focused prompt to act.',
    fields: [t('text', 'text', { required: true, aiAssist: true }), t('button', 'text'), t('url', 'url'), t('variant', 'enum', { options: ['banner', 'card'] })], schema: null, a11y: 'real link/button, visible focus', seo: 'internal linking', industries: ['*'] },
  { key: 'lead_form', label: 'Lead / Contact Form', category: 'contact', purpose: 'Capture enquiries (feeds Leads + CRM).',
    fields: [t('fields', 'enum', { repeatable: true }), t('intro', 'text', { aiAssist: true })], schema: 'ContactPoint', a11y: 'labels + error text tied to inputs; keyboard complete', seo: 'ContactPoint', industries: ['*'] },
  { key: 'newsletter', label: 'Newsletter', category: 'contact', purpose: 'Email sign-up — a "Join our list" box that collects the address into your own list (Send an update writes to them), or a link out to your newsletter provider\'s page (no third-party form embedded).',
    fields: [t('text', 'text', { aiAssist: true, max: 200 }), t('url', 'url'), t('button', 'text', { max: 40 })], schema: null, a11y: 'a labelled email field and consent tick, or a real labelled link out, visible focus', seo: 'engagement', industries: ['*'] },
  { key: 'appointment', label: 'Appointment Booking', category: 'commerce', purpose: 'Book a time (links a scheduler).',
    fields: [t('provider_url', 'url', { required: true }), t('intro', 'text')], schema: 'ReserveAction', a11y: 'clear link out, no trapped focus', seo: 'ReserveAction', industries: ['salon', 'medical', 'dental', 'fitness', 'professional'] },
  // builder item 554: an outside tool the studio names for one site (a salon's booking, a restaurant's tables, a donation box), shown on a press
  { key: 'tool', label: 'Outside tool', category: 'commerce', purpose: 'Show a booking, table, class or donation tool from another company, once the visitor presses.',
    fields: [t('name', 'text', { required: true }), t('url', 'url', { required: true }), t('intro', 'text')], schema: 'none', a11y: 'a real button first; the tool’s frame is titled with its name', seo: 'none', industries: ['salon', 'restaurant', 'fitness', 'nonprofit', 'church', 'real_estate'] },
  { key: 'booking', label: 'Online Booking (native)', category: 'commerce', purpose: 'Take real appointments on your own site — pick a service, a day, an open time.',
    fields: [t('intro', 'text', { aiAssist: true, max: 400 })], schema: 'ReserveAction', a11y: 'labelled steps, real buttons + inputs, keyboard-complete, no trapped focus', seo: 'ReserveAction', industries: ['salon', 'medical', 'dental', 'fitness', 'professional', 'home_services', 'restaurant'] },
  { key: 'hours', label: 'Business Hours', category: 'contact', purpose: 'When you\'re open, incl. holidays.',
    fields: [t('hours', 'time', { required: true, repeatable: true }), t('holidays', 'list', { repeatable: true })], schema: 'OpeningHoursSpecification', a11y: 'time announced as text; today highlighted not by color alone', seo: 'OpeningHoursSpecification', industries: ['*'] },
  { key: 'location', label: 'Location + Map', category: 'contact', purpose: 'Address + an embedded map.',
    fields: [t('address', 'text', { required: true }), t('map_embed', 'url')], schema: 'PostalAddress', a11y: 'address as text (not only a map iframe); map has a title', seo: 'PostalAddress + geo', industries: ['*'] },
  { key: 'service_areas', label: 'Service Areas', category: 'contact', purpose: 'Where you serve (for mobile/home businesses).',
    fields: [t('areas', 'list', { repeatable: true, required: true })], schema: 'areaServed', a11y: 'list semantics', seo: 'areaServed (local SEO)', industries: ['home_services', 'plumber', 'hvac', 'cleaning', 'landscaping'] },
  { key: 'locations', label: 'Multiple Locations', category: 'contact', purpose: 'For multi-location businesses.',
    fields: [t('name', 'text', { repeatable: true, required: true }), t('address', 'text', { required: true }), t('hours', 'time')], schema: 'LocalBusiness (per location)', a11y: 'each location a labelled region', seo: 'per-location LocalBusiness', industries: ['restaurant', 'retail', 'fitness', 'medical'] },
  { key: 'menu', label: 'Menu', category: 'commerce', purpose: 'Food/drink menu with sections.',
    fields: [t('section', 'text', { repeatable: true }), t('item', 'text', { required: true, aiAssist: true }), t('price_text', 'text'), t('description', 'richtext', { aiAssist: true })], schema: 'Menu', a11y: 'sections as headings, items as lists', seo: 'Menu/MenuItem', industries: ['restaurant', 'coffee_shop', 'bar', 'food_truck'] },
  { key: 'products', label: 'Products', category: 'commerce', purpose: 'Featured products (display; e-commerce is V1.1).',
    fields: [t('name', 'text', { required: true, repeatable: true }), t('price_text', 'text'), t('image', 'image'), t('description', 'richtext', { aiAssist: true })], schema: 'Product', a11y: 'image alt = product name', seo: 'Product', industries: ['retail'] },
  { key: 'events', label: 'Events', category: 'community', purpose: 'Upcoming events.',
    fields: [t('name', 'text', { required: true, repeatable: true }), t('date', 'text', { required: true }), t('time', 'text'), t('detail', 'richtext', { aiAssist: true }), t('url', 'url')], schema: 'Event', a11y: 'date as text, not only visual', seo: 'Event (rich result)', industries: ['restaurant', 'fitness', 'church', 'nonprofit', 'retail'] },
  { key: 'announcement', label: 'Announcement Bar', category: 'header', purpose: 'A timely notice (holiday hours, a sale).',
    fields: [t('text', 'text', { required: true, aiAssist: true }), t('url', 'url'), t('expires_at', 'text')], schema: null, a11y: 'dismissible, announced to AT, not color-only', seo: 'freshness', industries: ['*'] },
  { key: 'blog', label: 'Updates / Blog', category: 'content', purpose: 'News and posts.',
    fields: [t('title', 'text', { required: true, repeatable: true, aiAssist: true }), t('body', 'richtext', { required: true, aiAssist: true }), t('hero', 'image')], schema: 'BlogPosting', a11y: 'article semantics, headings', seo: 'BlogPosting + freshness', industries: ['*'] },
  { key: 'video', label: 'Video', category: 'media', purpose: 'An embedded intro or tour video.',
    fields: [t('url', 'url', { required: true }), t('caption', 'text')], schema: 'VideoObject', a11y: 'title on the embed, captions expected', seo: 'VideoObject', industries: ['*'] },
  { key: 'stats', label: 'Statistics', category: 'proof', purpose: 'Numbers that build trust (years, clients).',
    fields: [t('value', 'text', { repeatable: true, required: true }), t('label', 'text', { required: true })], schema: null, a11y: 'value + label read together', seo: 'trust signals', industries: ['professional', 'home_services', 'nonprofit'] },
  { key: 'awards', label: 'Awards', category: 'proof', purpose: 'Recognition and awards.',
    fields: [t('name', 'text', { repeatable: true, required: true }), t('year', 'text'), t('image', 'image')], schema: null, a11y: 'image alt = award name', seo: 'trust signals', industries: ['professional', 'restaurant', 'salon'] },
  { key: 'certifications', label: 'Certifications / Licenses', category: 'proof', purpose: 'Credentials and licenses (trust + compliance).',
    fields: [t('name', 'text', { repeatable: true, required: true }), t('issuer', 'text'), t('number', 'text')], schema: 'EducationalOccupationalCredential', a11y: 'plain text list', seo: 'trust signals', industries: ['home_services', 'medical', 'law', 'contractor'] },
  { key: 'partners', label: 'Partners / Brands', category: 'proof', purpose: 'Brands you work with.',
    fields: [t('logo', 'image', { repeatable: true, required: true }), t('name', 'text')], schema: null, a11y: 'logo alt = partner name', seo: 'trust signals', industries: ['professional', 'retail', 'marketing'] },
  { key: 'social', label: 'Social Links', category: 'community', purpose: 'Icon links to your social profiles — link-out only, never an embedded feed (no trackers).',
    fields: [t('network', 'enum', { repeatable: true }), t('url', 'url', { required: true })], schema: null, a11y: 'each icon link labelled by network name', seo: 'sameAs links', industries: ['*'] },
  { key: 'map', label: 'Map & Directions', category: 'contact', purpose: 'A privacy-safe map: your own map image + address text + a directions link — never a third-party embed.',
    fields: [t('image', 'image'), t('address', 'text'), t('directions_url', 'url')], schema: null, a11y: 'address as readable text; the map image is supplementary, never the only source', seo: 'local relevance (address on the page)', industries: ['*'] },
  // ── Text & layout staples (T-BLOCKS r3) — the everyday building blocks. ──
  { key: 'richtext', label: 'Text box', category: 'content', purpose: 'A readable paragraph or two — your own words, formatted.',
    fields: [t('body', 'richtext', { required: true, aiAssist: true, max: 4000 })], schema: null, a11y: 'semantic headings/lists from markdown; readable line length', seo: 'body copy + keywords', industries: ['*'] },
  { key: 'image', label: 'Image', category: 'media', purpose: 'A single photo, with an optional caption and link.',
    fields: [t('image', 'image', { required: true }), t('caption', 'text', { max: 200 }), t('alt', 'text', { max: 200 }), t('link', 'url')], schema: null, a11y: 'alt text describes the image; caption is supplementary', seo: 'ImageObject context', industries: ['*'] },
  { key: 'image_text', label: 'Image + text', category: 'content', purpose: 'An image beside a block of words — stacks on mobile.',
    fields: [t('image', 'image'), t('body', 'richtext', { aiAssist: true, max: 2000 }), t('side', 'enum'), t('button', 'text'), t('variant', 'enum', { options: ['beside', 'overlap', 'frame'] }), t('number', 'text', { max: 12 }), t('number_label', 'text', { max: 60 })], schema: null, a11y: 'reading order sound when stacked; image has alt', seo: 'supporting copy + imagery', industries: ['*'] },
  { key: 'accordion', label: 'Accordion (expandable)', category: 'content', purpose: 'Expandable panels for longer details, one at a time.',
    fields: [t('summary', 'text', { required: true, repeatable: true, max: 120 }), t('body', 'richtext', { aiAssist: true, max: 1500 }), t('variant', 'enum', { options: ['accordion', 'two-column', 'side', 'numbered'] }), t('intro', 'text', { max: 200 })], schema: null, a11y: 'native details/summary — keyboard + screen-reader ready, no JS (the two-column variant shows open Q&A headings)', seo: 'scannable content', industries: ['*'] },
  { key: 'tabs', label: 'Tabs', category: 'content', purpose: 'Tabbed panels — related content grouped behind a row of tabs.',
    fields: [t('label', 'text', { required: true, repeatable: true, max: 40 }), t('body', 'richtext', { aiAssist: true, max: 1500 }), t('image', 'image')], schema: null, a11y: 'zero-JS CSS radio tabs — keyboard-operable (arrow keys), stacks on phones', seo: 'grouped scannable content', industries: ['*'] },
  { key: 'carousel', label: 'Carousel', category: 'media', purpose: 'A swipeable slideshow of images with optional captions.',
    fields: [t('image', 'image', { required: true, repeatable: true }), t('caption', 'text', { max: 160 })], schema: null, a11y: 'zero-JS CSS scroll-snap — swipeable + keyboard-scrollable, images have alt', seo: 'visual storytelling', industries: ['*'] },
  { key: 'progress', label: 'Progress bars', category: 'content', purpose: 'Labeled progress or skill bars (a label + a 0–100% level).',
    fields: [t('label', 'text', { required: true, repeatable: true, max: 60 }), t('percent', 'number')], schema: null, a11y: 'each bar is a labeled progressbar with aria-valuenow', seo: 'at-a-glance metrics', industries: ['*'] },
  { key: 'buttons', label: 'Buttons', category: 'header', purpose: 'A small row of clear action links.',
    fields: [t('label', 'text', { required: true, repeatable: true, max: 40 }), t('url', 'url', { required: true }), t('style', 'enum')], schema: null, a11y: 'real focusable links, visible focus', seo: 'internal linking', industries: ['*'] },
  { key: 'divider', label: 'Divider / space', category: 'content', purpose: 'A hairline rule or a bit of breathing room between sections.',
    fields: [t('style', 'enum'), t('size', 'enum')], schema: null, a11y: 'presentational only, hidden from assistive tech', seo: 'none (layout)', industries: ['*'] },
  // ── Layout & utility (T-BLOCKS r4). Columns + Cards are multi-instance. ──
  { key: 'columns', label: 'Columns', category: 'content', purpose: 'Two or three side-by-side columns — each with text, an optional image and a button. Stacks on mobile.',
    fields: [t('columns', 'list', { required: true, repeatable: true, max: 3 }), t('body', 'richtext', { aiAssist: true }), t('image', 'image'), t('button', 'text')],
    schema: null, a11y: 'reading order stays sound when columns stack; each image has alt', seo: 'supporting copy in a scannable layout', industries: ['*'] },
  { key: 'cards', label: 'Feature cards', category: 'content', purpose: 'A grid of teaser cards — image, title, a line of text and an optional link.',
    fields: [t('cards', 'list', { required: true, repeatable: true, max: 8 }), t('heading', 'text', { required: true, aiAssist: true }), t('text', 'text', { aiAssist: true }), t('image', 'image'), t('link', 'url')],
    schema: null, a11y: 'each card is one focusable link when linked; image alt describes it; grid stacks on mobile', seo: 'internal linking + scannable content', industries: ['*'] },
  { key: 'download', label: 'Download', category: 'media', purpose: 'Offer a file from your library (e.g. a PDF or price list) as an accessible Download link.',
    fields: [t('file', 'image', { required: true }), t('label', 'text', { max: 80 })], schema: null, a11y: 'a real labelled download link, visible focus', seo: 'resource discoverability', industries: ['*'] },
  { key: 'toc', label: 'Table of contents', category: 'content', purpose: 'An auto-built "On this page" jump list from your section headings.',
    fields: [t('title', 'text', { max: 80 })], schema: null, a11y: 'a labelled nav landmark of in-page jump links to real anchors', seo: 'internal anchors improve navigability', industries: ['*'] },
  // ── AEM-parity staples (r5): standalone heading, link list, data table, spotlight. ──
  { key: 'title', label: 'Title / heading', category: 'header', purpose: 'A standalone heading, with an optional line of subtitle beneath it.',
    fields: [t('title', 'text', { required: true, aiAssist: true, max: 120 }), t('subtitle', 'text', { max: 200 })], schema: null, a11y: 'a real section heading in reading order', seo: 'section headings structure the page', industries: ['*'] },
  { key: 'link_list', label: 'Link list', category: 'content', purpose: 'A tidy list of links — resources, related pages, or quick jumps.',
    fields: [t('label', 'text', { required: true, repeatable: true, max: 80 }), t('url', 'url', { required: true })], schema: null, a11y: 'a real list of focusable links, visible focus', seo: 'internal + outbound linking', industries: ['*'] },
  { key: 'table', label: 'Table', category: 'content', purpose: 'A simple data table — headers and rows. Scrolls sideways on phones.',
    fields: [t('headers', 'list', { repeatable: true, max: 6 }), t('rows', 'list', { required: true, repeatable: true, max: 24 })], schema: null, a11y: 'header cells are <th scope=col>; table scrolls within its own container', seo: 'structured comparison content', industries: ['*'] },
  { key: 'spotlight', label: 'Spotlight', category: 'content', purpose: 'A prominent highlight band — a short eyebrow, a heading, a line or two, and an optional button.',
    fields: [t('eyebrow', 'text', { max: 60 }), t('title', 'text', { required: true, aiAssist: true, max: 120 }), t('body', 'richtext', { aiAssist: true, max: 800 }), t('button', 'text')], schema: null, a11y: 'a real heading + focusable button, centered band', seo: 'a featured message with a clear call to action', industries: ['*'] },
  // ── G25 reversal (docs/design/freeform-canvas-design.md; Eric 2026-07-16): the
  // freeform canvas — drag-anywhere placement fenced INSIDE one section of the
  // structured page flow. Elements are curated kinds with validated, 0.5%-quantized,
  // containment-clamped coordinates; 12 elements per canvas, 4 canvases per page,
  // 3 enumerated aspect presets (standard 2:1 default | banner 3:1 | tall 4:3);
  // phones stack-only, in (y,x) reading order, with per-element hide-on-phone.
  // Slice 1 realizes text/image/button; 'shape' is slice 2. Multi-instance.
  { key: 'freeform', label: 'Freeform canvas', category: 'content', purpose: 'Place text, images and buttons anywhere on a fenced canvas — a poster-style section you compose by dragging. Phones see it stacked in reading order.',
    fields: [t('title', 'text', { max: 80 }), t('aspect', 'enum', { options: ['standard', 'banner', 'tall'] }), t('elements', 'list', { required: true, repeatable: true, max: 12 }), t('kind', 'enum', { options: ['text', 'image', 'button'] }), t('body', 'text', { aiAssist: true, max: 800 }), t('size', 'enum', { options: ['default', 's', 'l', 'xl'] }), t('align', 'enum', { options: ['default', 'center', 'right'] }), t('image', 'image'), t('alt', 'text', { max: 200 }), t('label', 'text', { max: 40 }), t('url', 'url'), t('hide_on_phone', 'boolean')],
    schema: null, a11y: 'DOM order = (y,x) reading order regardless of z-order; text sizes are clamp()ed with hard floors; images keep alt (or an explicit decorative flag); stacks below 620px', seo: 'a composed visual section; its optional title is a real heading + anchor', industries: ['*'] },
  // Builder item 57 (Nov 2026; Eric: blocks inside a section, no free placement): the
  // Blocks section — small blocks stacked top to bottom in one column. Up to 20; each kind
  // keeps the caps and link rules of the section it's a small version of. Multi-instance.
  { key: 'stack', label: 'Blocks', category: 'content', purpose: 'Build your own section from blocks stacked top to bottom: headings, text, photos, buttons, a video, a form, space, lines and a map.',
    fields: [t('items', 'list', { required: true, repeatable: true, max: 20 }), t('kind', 'enum', { options: ['heading', 'text', 'image', 'button', 'video', 'form', 'spacer', 'divider', 'map'] }), t('text', 'text', { aiAssist: true, max: 160 }), t('body', 'richtext', { aiAssist: true, max: 4000 }), t('size', 'enum', { options: ['default', 's', 'm', 'l'] }), t('align', 'enum', { options: ['default', 'left', 'center', 'right'] }), t('image', 'image'), t('alt', 'text', { max: 200 }), t('caption', 'text', { max: 200 }), t('link', 'url'), t('width', 'enum', { options: ['full', 'm', 's'] }), t('buttons', 'list', { repeatable: true, max: 3 }), t('url', 'url'), t('form', 'list'), t('address', 'text', { max: 200 }), t('hide_on_phone', 'boolean'), t('column', 'enum', { options: ['normal', 'narrow', 'wide'] }), t('gap', 'enum', { options: ['normal', 'tight', 'roomy'] })],
    schema: null, a11y: 'blocks draw in reading order on every screen; headings are real h2 to h4; photos keep their description or are marked decorative; buttons are real links; a form keeps every Form section guarantee', seo: 'its first heading is the section’s heading and anchor', industries: ['*'] },
  // Phase FB: the custom form builder — a whitelisted, typed form (contact/quote/
  // application/booking). Full field schema + validation live in lib/forms.ts; the
  // catalog just declares the block so the engine may realize it. Multi-instance.
  { key: 'form', label: 'Custom form', category: 'content', purpose: 'Build any form from typed fields — contact, quote, application, booking.',
    fields: [t('fields', 'list', { required: true, repeatable: true }), t('rules', 'list', { repeatable: true }), t('confirmation_text', 'text'), t('redirect_url', 'url'), t('submit_label', 'text')],
    schema: null, a11y: 'labels tied to inputs, required announced, fieldset/legend for groups; works with JS off', seo: 'ContactPoint intent', industries: ['*'] },
];

// ── G27 reversal · the per-element `style` OVERRIDE object — ONE shared, bounded
// field set available on every placed block, deliberately NOT per-component fields
// (one override system, never two — constitution Section 7; nested/inner-item
// styling in later slices attaches this same object one level deeper). Validation
// is lib/site_blocks.ts parseStyle (deny-by-default allowlist: 6-hex colors via the
// normHex idiom, `font` limited to the site's two faces, exact enumerations,
// contrast_ack strict-true); THIS is the field metadata the editor + SDK read.
// Convention matches `variant`: for enum fields the FIRST option is the default and
// is stored as ABSENT (no key). `color` fields render as curated brand shades with
// a 'Custom…' hex well behind them (Eric, 2026-07-16). contrast_ack is written only
// by the editor's warn-confirm flow — never a directly exposed control.
export const BLOCK_STYLE_FIELDS: ComponentField[] = [
  t('text_color', 'color'),
  t('bg_color', 'color'),      // mutually exclusive with look.background (bg_color wins)
  t('accent', 'color'),        // per-block accent: buttons/links/icons/stars inside this section
  t('font', 'enum', { options: ['default', 'display', 'body'] }),
  t('size', 'enum', { options: ['default', 's', 'l', 'xl'] }),
  t('align', 'enum', { options: ['default', 'left', 'center', 'right'] }),
  t('contrast_ack', 'boolean'),
];

export function componentByKey(key: string): ComponentDef | null { return COMPONENTS.find((c) => c.key === key) || null; }
export function componentsForIndustry(industryKey: string): ComponentDef[] {
  return COMPONENTS.filter((c) => c.industries.includes('*') || c.industries.includes(industryKey));
}
/** Every field a component declares, for validation + the SDK schema. */
export function componentFields(key: string): ComponentField[] { return componentByKey(key)?.fields ?? []; }
