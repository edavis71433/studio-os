// ── Industry vocabulary & schema (Phase T) — templates-as-data primitive ─────
// The template ecosystem scales to hundreds WITHOUT new render code by treating a
// template as (render engine) × (industry vocabulary) × (theme) × (components).
// This file is the INDUSTRY VOCABULARY layer: for a given industry it supplies the
// correct schema.org type + the words a template should use ("Services" vs "Menu")
// + the right item schema. It is the fix for the deepest gap — today every site
// emits `@type: Restaurant / Menu`, which is wrong for any non-restaurant. A
// template reads `vocabFor(industry)` and is correct for that industry.
//
// Pure, exhaustively testable. Industry is derived from the template slug's first
// segment (see industry/registry.ts resolveIndustryKey), so `home_services-classic`
// → `home_services`, `business-classic` → generic.

export interface IndustryVocab {
  /** schema.org type for the LocalBusiness node — the correctness fix. */
  schemaType: string;
  /** what the business offers, plural (nav + headings), e.g. "Services", "Menu". */
  offeringLabel: string;
  /** singular, e.g. "Service", "Dish". */
  offeringLabelSingular: string;
  /** the offerings page path, e.g. "/services/", "/menu/". */
  offeringPath: string;
  /** schema.org type for an individual offering, e.g. "Service", "MenuItem", "Product". */
  offeringItemSchema: string;
  /** the primary customer action verb, e.g. "Book", "Order", "Get a quote". */
  primaryAction: string;
  /** Review Dec 13, 25 #4: the words on a button to the booking link, where the main action isn't a
   *  booking ("Order", "Shop", "Donate", "Visit", "Join"); else the main action says it. */
  bookAction?: string;
  /** true when the offerings are a food menu (emit Menu/MenuSection/MenuItem schema). */
  isMenu: boolean;
}

// The V1 industry families. schema.org types are real (LocalBusiness subtypes).
// A vertical inherits its family's vocab and overrides only what differs — mirrors
// the pack `extends` inheritance, so adding an industry is one data row.
const GENERIC: IndustryVocab = {
  schemaType: 'LocalBusiness', offeringLabel: 'Services', offeringLabelSingular: 'Service',
  offeringPath: '/services/', offeringItemSchema: 'Service', primaryAction: 'Get in touch', isMenu: false,
};

function food(schemaType: string): IndustryVocab {
  // a caterer's or a food truck's booking is for an event; everyone else's food booking is a table
  const bookAction = schemaType === 'Caterer' || schemaType === 'FoodEstablishment' ? 'Book an event' : 'Reserve a table';
  return { schemaType, offeringLabel: 'Menu', offeringLabelSingular: 'Item', offeringPath: '/menu/', offeringItemSchema: 'MenuItem', primaryAction: 'Order', bookAction, isMenu: true };
}
function services(schemaType: string, action = 'Book'): IndustryVocab {
  return { ...GENERIC, schemaType, primaryAction: action };
}
function store(schemaType = 'Store'): IndustryVocab {
  return { schemaType, offeringLabel: 'Products', offeringLabelSingular: 'Product', offeringPath: '/products/', offeringItemSchema: 'Product', primaryAction: 'Shop', bookAction: 'Book a visit', isMenu: false };
}

// The map. Keys align with industry pack keys; templates resolve via the slug.
const VOCAB: Record<string, IndustryVocab> = {
  generic: GENERIC,
  business: GENERIC,
  // food
  restaurant: food('Restaurant'),
  coffee_shop: food('CafeOrCoffeeShop'),
  cafe: food('CafeOrCoffeeShop'),
  bar: food('BarOrPub'),
  food_truck: food('FoodEstablishment'),
  // home & construction
  home_services: services('HomeAndConstructionBusiness', 'Get a quote'),
  plumber: services('Plumber', 'Get a quote'),
  hvac: services('HVACBusiness', 'Get a quote'),
  electrician: services('Electrician', 'Get a quote'),
  contractor: services('GeneralContractor', 'Get a quote'),
  roofing: services('RoofingContractor', 'Get a quote'),
  landscaping: services('LandscapingBusiness', 'Get a quote'),
  cleaning: services('LocalBusiness', 'Get a quote'),
  // beauty & wellness
  salon: services('HairSalon'),
  barber: services('HairSalon'),
  spa: services('DaySpa'),
  fitness: { ...GENERIC, schemaType: 'HealthClub', offeringLabel: 'Classes', offeringLabelSingular: 'Class', offeringPath: '/classes/', primaryAction: 'Join', bookAction: 'Book a class' },
  gym: { ...GENERIC, schemaType: 'HealthClub', offeringLabel: 'Classes', offeringLabelSingular: 'Class', offeringPath: '/classes/', primaryAction: 'Join', bookAction: 'Book a class' },
  yoga: { ...GENERIC, schemaType: 'HealthClub', offeringLabel: 'Classes', offeringLabelSingular: 'Class', offeringPath: '/classes/', primaryAction: 'Book' },
  // medical
  medical: services('MedicalBusiness', 'Book an appointment'),
  dental: services('Dentist', 'Book an appointment'),
  veterinary: services('VeterinaryCare', 'Book an appointment'),
  // professional
  professional: services('ProfessionalService', 'Get in touch'),
  law: services('Attorney', 'Request a consultation'),
  accounting: services('AccountingService', 'Get in touch'),
  insurance: services('InsuranceAgency', 'Get a quote'),
  consulting: services('ProfessionalService', 'Get in touch'),
  marketing: services('ProfessionalService', 'Get in touch'),
  real_estate: services('RealEstateAgent', 'Get in touch'),
  photography: services('ProfessionalService', 'Book a session'),
  videography: services('ProfessionalService', 'Book a session'),
  // food (Phase PT — more of the menu family)
  bakery: food('Bakery'),
  catering: food('Caterer'),
  brewery: food('Brewery'),
  winery: food('Winery'),
  // retail (Phase PT — the product family, each with a correct storefront schema)
  retail: store('Store'),
  florist: store('Florist'),
  jewelry: store('JewelryStore'),
  boutique: store('ClothingStore'),
  bookstore: store('BookStore'),
  furniture: store('FurnitureStore'),
  // beauty & wellness (Phase PT)
  nail_salon: services('BeautySalon'),
  massage: services('HealthAndBeautyBusiness'),
  // home & auto (Phase PT)
  auto_repair: services('AutoRepair', 'Get a quote'),
  auto_detailing: services('AutoWash', 'Book'),
  moving: services('MovingCompany', 'Get a quote'),
  pest_control: services('HomeAndConstructionBusiness', 'Get a quote'),
  pet_grooming: services('LocalBusiness', 'Book'),
  // professional & care (Phase PT)
  childcare: services('ChildCare', 'Get in touch'),
  tutoring: services('EducationalOrganization', 'Get in touch'),
  event_planning: services('ProfessionalService', 'Get in touch'),
  interior_design: services('ProfessionalService', 'Book a consultation'),
  // community
  nonprofit: { ...GENERIC, schemaType: 'NGO', offeringLabel: 'Programs', offeringLabelSingular: 'Program', offeringPath: '/programs/', primaryAction: 'Donate', bookAction: 'Book a visit' },
  church: { ...GENERIC, schemaType: 'Church', offeringLabel: 'Programs', offeringLabelSingular: 'Program', offeringPath: '/programs/', primaryAction: 'Visit', bookAction: 'Plan a visit' },
};

/** The vocabulary for an industry key; never null (generic is the baseline). */
export function vocabFor(industryKey: string | null | undefined): IndustryVocab {
  return VOCAB[String(industryKey || 'generic')] || GENERIC;
}

/** The words a site is drawn with: Restaurant Classic always draws a restaurant's (its render's
 *  fixed vocab), every other design its kind of business's. Pure. */
export function siteVocab(industryKey: string | null | undefined, templateSlug?: string | null): IndustryVocab {
  return String(templateSlug || '').startsWith('restaurant-classic') ? vocabFor('restaurant') : vocabFor(industryKey);
}

// ── Builder list item 464: the same trade words everywhere ──────────────────────────────
// A plumber's publish panel said "3 menu items appear on their menu page" and its first draft
// filed every service under "Menu": the screens and the writer spoke restaurant to every trade.
// These are the words a sentence uses for what the business offers, from the same vocabulary
// the site is drawn with, so the panel, the check, the writer and the ideas say what the site says.
export interface TradeWords {
  /** one and many in a sentence: "service" / "services", "menu item" / "menu items" */
  one: string; many: string;
  /** the offerings page in a sentence: "Services page", "menu page" */
  page: string;
  /** what a new offering is filed under when nothing else is said: "Services", "Menu" */
  category: string;
  /** who comes to the business: "guests" for food, "customers" otherwise */
  people: string;
  /** the booking link in a sentence: "reservation link" for food, "booking link" otherwise */
  bookingLink: string;
}
export function tradeWords(v: IndustryVocab): TradeWords {
  if (v.isMenu) return { one: 'menu item', many: 'menu items', page: 'menu page', category: 'Menu', people: 'guests', bookingLink: 'reservation link' };
  return { one: v.offeringLabelSingular.toLowerCase(), many: v.offeringLabel.toLowerCase(), page: `${v.offeringLabel} page`, category: v.offeringLabel, people: 'customers', bookingLink: 'booking link' };
}

/** "Our services are being updated", "Our menu is being updated": a label that names one thing
 *  (Menu) takes "is". Pure. */
export function beingUpdated(v: IndustryVocab): string {
  const w = v.offeringLabel.toLowerCase();
  return `Our ${w} ${v.isMenu ? 'is' : 'are'} being updated`;
}

export function isKnownIndustry(key: string): boolean { return Object.prototype.hasOwnProperty.call(VOCAB, key); }
export function allIndustryKeys(): string[] { return Object.keys(VOCAB); }
