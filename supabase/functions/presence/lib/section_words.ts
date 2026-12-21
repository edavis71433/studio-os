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
