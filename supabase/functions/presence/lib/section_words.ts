// ── What a section is called ── one map, in the words the builder's own cards use.
/** Plain-word names per block type — client-facing, NEVER content. Mirrors the
 *  builder's BLOCK_DEFS names, shortened to calm nouns. */
export const SECTION_NAME: Record<string, string> = {
  features: 'Features', stats: 'Numbers', team: 'Team', process: 'How it works',
  pricing: 'Pricing', certifications: 'Certifications', service_areas: 'Areas served',
  cta: 'Call-to-action banner', gallery: 'Photo gallery', before_after: 'Before & after',
  video: 'Video', partners: 'Logo strip', reviews: 'Review badge', reviews_wall: 'Reviews',
  appointment: 'Booking button', booking: 'Online booking', newsletter: 'Newsletter sign-up',
  social: 'Social links', events: 'Events', map: 'Map & directions', richtext: 'Text',
  image: 'Image', image_text: 'Image + text', accordion: 'Expandable details', tabs: 'Tabs',
  carousel: 'Slideshow', progress: 'Progress bars', buttons: 'Buttons', divider: 'Divider',
  columns: 'Columns', cards: 'Cards', download: 'Download', toc: 'Table of contents',
  title: 'Heading', link_list: 'Links', table: 'Table', spotlight: 'Spotlight', form: 'Form',
  stack: 'Blocks',   // builder item 57
  tool: 'Outside tool', freeform: 'Free-form', linked: 'Saved section',
};
/** Builder item 826: a section with no title, as a sentence names it: "The text section". The publish
 *  review called them by their code words ("The richtext section"). Pure. */
export function sectionWords(type: unknown): string {
  const n = SECTION_NAME[String(type || '')];
  return n ? `The ${n.toLowerCase()} section` : 'A section';
}
/** Builder item 857: the kinds that read as a thing of their own in a sentence, one and more than one:
 *  "the map", "2 photo galleries". The rest are "the text section". */
const NOUN: Record<string, [string, string]> = {
  map: ['map', 'maps'], gallery: ['photo gallery', 'photo galleries'], video: ['video', 'videos'], table: ['table', 'tables'],
  form: ['form', 'forms'], carousel: ['slideshow', 'slideshows'], divider: ['divider', 'dividers'], toc: ['table of contents', 'tables of contents'],
  cta: ['call-to-action banner', 'call-to-action banners'], partners: ['logo strip', 'logo strips'], reviews: ['review badge', 'review badges'],
  appointment: ['booking button', 'booking buttons'], newsletter: ['newsletter sign-up', 'newsletter sign-ups'], tool: ['outside tool', 'outside tools'], linked: ['saved section', 'saved sections'],
};
/** A section with no heading, by its kind, as part of a sentence. Pure. */
export function sectionNoun(type: unknown, more = false): string {
  const t = String(type || ''), own = NOUN[t], n = SECTION_NAME[t];
  return own ? own[more ? 1 : 0] : `${n ? `${n.toLowerCase()} ` : ''}section${more ? 's' : ''}`;
}
/** A section's own heading, '' with none: its title, or the first heading inside a Blocks section. Pure. */
export function sectionTitle(b: unknown): string {
  const s = (b && typeof b === 'object' ? b : {}) as { type?: unknown; title?: unknown; items?: unknown };
  const plain = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const inside = s.type === 'stack' && Array.isArray(s.items) ? (s.items as Array<{ kind?: unknown; text?: unknown }>).find((it) => it && it.kind === 'heading' && plain(it.text)) : null;
  return plain(s.title) || plain(inside?.text);
}
