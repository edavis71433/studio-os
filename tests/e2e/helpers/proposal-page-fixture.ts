// Sales item 178: one proposal page for the browser tests (fake names and prices only).
// Direction A with C's live total, as drawn in Figma (page 471:2).
export const PAGE_ID = 'abcdef12-3456-4789-8abc-def012345678';
export const DEAL_ID = 'dddddddd-1111-4111-8111-dddddddddddd';

export const PAGE = {
  v: 1, design: 'photo',
  cover: { eyebrow: 'A proposal for Corner Café', title: 'A new website for Corner Café', sub: 'Prepared for Sam Lee by Alex Rivera, Brightline Studio. November 30, 2026.', photo_id: '' },
  sections: [
    { id: 's1', kind: 'asked', title: '', body: 'Our website is hard to use on a phone, and people call all day to ask if we’re open.', who: 'Sam Lee, in your enquiry on November 18', live_by: '', items: [] },
    { id: 's2', kind: 'do', title: 'Three things, done well.', body: '', who: '', live_by: '', items: [{ title: 'A site made for phones', text: 'Big buttons and your menu one tap away.', date: '' }, { title: 'A menu you change yourself', text: 'Prices and specials from your phone.', date: '' }, { title: 'Easy to find on Google', text: 'Your listing set up with photos.', date: '' }] },
    { id: 's3', kind: 'when', title: '', body: '', who: '', live_by: 'January 8', items: [{ title: 'Week 1', date: 'Dec 7', text: 'Kick-off call' }, { title: 'Week 2', date: 'Dec 14', text: 'The design, for you to approve' }, { title: 'Week 3', date: 'Dec 21', text: 'Built, with your menu in' }, { title: 'Week 4', date: 'Jan 4', text: 'Live' }] },
    { id: 's4', kind: 'price', title: '', body: '', who: '', live_by: '', items: [] },
  ],
  price: {
    lines: [] as Array<{ label: string; qty: number; unit_cents: number }>,
    packages: [
      { id: 'p1', name: 'Essentials', blurb: 'A clean, quick site.', cents: 240000, points: ['5 pages', 'One round of changes'], badge: '', starts: false },
      { id: 'p2', name: 'Growth', blurb: 'To be found and stop the phone ringing.', cents: 390000, points: ['7 pages', 'I write the words with you'], badge: 'Most chosen', starts: true },
      { id: 'p3', name: 'Signature', blurb: 'With photos and online orders built in.', cents: 590000, points: ['Everything in Growth', 'Online ordering, included'], badge: '', starts: false },
    ],
    addons: [
      { id: 'a1', name: 'Online ordering for pickup', detail: 'Order and pay on your site.', cents: 90000, starts: false, in: ['p3'] },
      { id: 'a2', name: 'Photo half-day', detail: 'Fresh photos of your food.', cents: 75000, starts: false, in: ['p3'] },
      { id: 'a3', name: 'Logo tidy-up', detail: 'Your logo redrawn.', cents: 45000, starts: false, in: [] as string[] },
    ],
  },
};
export const HALF = [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }];
/** The proposal as the client's link reads it: line_items holds the starting choice. */
export const PAGE_PROPOSAL = {
  id: PAGE_ID, title: 'A new website for Corner Café', version: 1, sent_at: '2026-11-30T17:00:00Z', expires_at: '2026-12-30T17:00:00Z',
  status: 'sent', expired: false, terms: 'Hosting is $25 a month from launch, billed on its own.',
  line_items: [{ label: 'Growth', qty: 1, unit_cents: 390000 }, { __meta__: { schedule: HALF } }], subtotal_cents: 390000, currency: 'usd', page: PAGE,
};
export const DESIGNS = {
  photo: { name: 'Photo cover', blurb: '', sections: ['asked', 'do', 'when', 'price'] },
  colour: { name: 'Studio colour', blurb: '', sections: ['asked', 'do', 'when', 'price'] },
  letter: { name: 'Simple letter', blurb: '', sections: ['letter', 'price'] },
};
export const SECTION_NAMES = { asked: 'What you asked for', do: 'What I’ll do', when: 'When', price: 'Your choice', letter: 'A short letter', about: 'About me', work: 'Work I’ve done', quotes: 'Words from past clients', questions: 'Questions people ask' };
/** GET /sales/proposals/:id/page, as the editor reads it. */
export const editorRead = (over: Record<string, unknown> = {}) => ({ data: {
  proposal: { id: PAGE_ID, deal_id: DEAL_ID, title: PAGE.cover.title, status: 'draft', version: 1, sent_at: null, first_viewed_at: null, terms: 'Hosting is billed on its own.', line_items: [{ label: 'Growth', qty: 1, unit_cents: 390000 }, { __meta__: { schedule: HALF } }] },
  page: PAGE, from_lines: false, photo_url: null, ready: true,
  pricing: { discount: null, tax_pct: null, schedule: HALF },
  deal: { id: DEAL_ID, title: 'Corner Café website', stage: 'qualified' },
  contact: { name: 'Sam Lee', email: 'sam@example.com', company: 'Corner Café' },
  studio: { name: 'Brightline Studio' }, brand: { name: 'Brightline Studio', accent: '#22306B' },
  services: [], designs: DESIGNS, sections: SECTION_NAMES, ...over,
} });
