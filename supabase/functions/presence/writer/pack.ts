// ── Industry pack: restaurant (M9.5A) — the shipped vertical ────────────────
// Pack anatomy per constitution 05 §13. One pack for the one flagship
// vertical; future packs are entries in this registry, nothing more.
//
// Builder list item 464: every site's writer got the restaurant pack ("appetite-forward",
// "plate, table, kitchen, pour"), so a plumber's first draft was written as a menu. A writer
// that knows the site's kind of business now gets that trade's pack; the restaurant one is
// for food and for Restaurant Classic, which always draws a menu. A caller that names no
// kind of business keeps the old answer.
import { familyOf } from '../lib/design_gallery.ts';

export interface IndustryPack {
  slug: string;
  sectionWord: string;                 // what 'offerings' are called
  voiceGuardrails: string;             // hard writing constraints for this vertical
  vocabularyHints: string;             // words that ring true here
  toneDefaults: string[];              // the directions offered when the customer doesn't choose
}

export const PACKS: Record<string, IndustryPack> = {
  'restaurant-classic': {
    slug: 'restaurant',
    sectionWord: 'menu',
    voiceGuardrails:
      'Appetite-forward, sensory, and concrete. Never make health, dietary-safety, or sourcing claims ' +
      'the owner did not provide. Never rate the food or claim rankings. Prices, hours, and address ' +
      'come only from the fact sheet.',
    vocabularyHints: 'seasonal, house-made, neighborhood, plate, table, kitchen, pour. Avoid cuisine-speak clichés like "culinary journey", "explosion of flavor", "hidden gem".',
    toneDefaults: ['warm', 'professional', 'playful'],
  },
};

const trade = (slug: string, sectionWord: string, voiceGuardrails: string, vocabularyHints: string): IndustryPack =>
  ({ slug, sectionWord, voiceGuardrails, vocabularyHints, toneDefaults: ['friendly', 'professional', 'reassuring'] });

/** One pack for each kind of business other than food (lib/design_gallery.ts families). */
export const TRADE_PACKS: Record<string, IndustryPack> = {
  home: trade('home_services', 'services',
    'Clear, practical and reassuring: what gets fixed or built, and where the business works. Never claim licenses, insurance, warranties, response times, emergency availability or prices the owner did not provide. Never rate the work or claim rankings.',
    'repair, install, quote, on time, tidy, local, done right. Avoid clichés like "top-notch", "second to none", "one-stop shop".'),
  beauty: trade('beauty', 'services',
    'Warm, personal and calm. Never make health, skin or medical claims, or promise results the owner did not provide. Prices and products come only from the fact sheet.',
    'appointment, cut, color, treatment, relax, look after. Avoid clichés like "pamper yourself", "luxurious experience".'),
  health: trade('health', 'services',
    'Calm, clear and careful. Never make medical claims or promise outcomes, and never name treatments, insurance or credentials the owner did not provide.',
    'appointment, care, visit, gentle, family. Avoid clichés like "state-of-the-art", "cutting-edge".'),
  professional: trade('professional', 'services',
    'Plain, precise and trustworthy. Never claim credentials, licenses, results, savings or guarantees the owner did not provide.',
    'advice, plan, clear, on time, local. Avoid jargon like "synergy", "solutions", "best-in-class".'),
  retail: trade('shop', 'products',
    'Friendly and concrete about what is on the shelves. Never claim prices, stock, discounts or delivery the owner did not provide.',
    'in store, gift, local, hand-picked, made. Avoid clichés like "curated experience", "unbeatable prices".'),
  fitness: trade('fitness', 'classes',
    'Encouraging and plain. Never promise results, weight loss or health outcomes, and never name certifications the owner did not provide.',
    'class, session, coach, members, beginners welcome. Avoid clichés like "transform your life", "no pain, no gain".'),
  creative: trade('creative', 'services',
    'Warm and specific about the work. Never claim awards, publications or clients the owner did not provide.',
    'session, story, plan, deliver, moments. Avoid clichés like "memories that last a lifetime", "passion".'),
  community: trade('community', 'programs',
    'Warm, plain and welcoming. Never claim impact numbers, partners or funding the owner did not provide.',
    'programs, volunteers, neighbors, give, join. Avoid clichés like "making a difference".'),
  other: trade('local', 'services',
    'Plain, warm and concrete. Never claim credentials, prices, guarantees or results the owner did not provide.',
    'local, friendly, on time, clear. Avoid marketing clichés.'),
};

/** The writer's pack for a site: Restaurant Classic's, else the pack of the kind of business
 *  (`industryKey`, lib/industry_vocab.ts keys) when the caller knows it, else the restaurant
 *  pack as before. Pure. */
export function packFor(templateSlug: string, industryKey?: string | null): IndustryPack {
  if (PACKS[templateSlug]) return PACKS[templateSlug];
  if (industryKey === undefined || industryKey === null) return PACKS['restaurant-classic'];
  const family = familyOf(industryKey || 'generic');
  return family === 'food' ? PACKS['restaurant-classic'] : TRADE_PACKS[family] || TRADE_PACKS.other;
}
