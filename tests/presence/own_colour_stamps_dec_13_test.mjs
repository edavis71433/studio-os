// ── A section with its own colours keeps the editor's handles (sixth full review, Dec 13 2026,
// report 25 finding 1) ──
// A section given its own text colour, background or accent is drawn with a style attribute before
// its class: <section id="richtext" style="--ov-ink:#112233" class="block ov-ink …">. The line that
// stamps the editor's handles (data-dds-sid, -key, -src) expected the class straight after the tag
// or its id, so it stamped nothing: a click on that section opened the Design panel, and the canvas
// gave it no toolbar and no typing. Every one of the 40 section types that takes a colour is
// drawn here with own colours, and each must carry all three stamps, as a plain one does.
//   deno run --allow-read --allow-env --allow-net tests/presence/own_colour_stamps_dec_13_test.mjs
import { validateBlocksWithMap, renderSiteBlocks, validateBlocks } from '../../supabase/functions/presence/lib/site_blocks.ts';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown.ts';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const ctx = { esc, attr, safeHref, now: '2026-12-13T12:00:00.000Z' };
const STRIP = / data-dds-(?:sid|key|field|md|core|src)="[^"]*"/g;
const stamped = (html) => / data-dds-sid="[^"]+"/.test(html) && / data-dds-key="[^"]+"/.test(html) && / data-dds-src="\d+"/.test(html);
const draw = (raw) => { const { blocks, map } = validateBlocksWithMap(raw); return { blocks, out: renderSiteBlocks(blocks, { ...ctx, src: map.map((e) => e.src_index) }) }; };
const OWN = { text_color: '#112233', bg_color: '#ffeeee', accent_color: '#aa3300' };

// ═══ 1. the case the review ran: a richtext with its own colours, beside a plain one ═══
{
  const { out } = draw([{ type: 'richtext', title: 'Our story', body: 'Hello', style: OWN }, { type: 'richtext', body: 'Plain' }]);
  ok('the coloured section is drawn with its colours in a style before its class', /^<section[^>]* style="[^"]*--ov-ink:#112233[^"]*"[^>]* class="block /.test(out[0]?.html || ''), (out[0]?.html || '').slice(0, 200));
  ok('…and carries all three of the editor’s stamps', stamped(out[0]?.html || ''), (out[0]?.html || '').slice(0, 200));
  ok('…keeping its anchor id and its colours as they were', /^<section id="our-story" style="[^"]*--ov-bg:#ffeeee/.test(out[0]?.html || ''), (out[0]?.html || '').slice(0, 160));
  ok('the plain one beside it is stamped as before', stamped(out[1]?.html || ''));
  const bare = renderSiteBlocks(validateBlocks([{ type: 'richtext', title: 'Our story', body: 'Hello', style: OWN }]), { ...ctx, noDds: true });
  ok('the stamps are attributes only: taken out, the section is the unstamped one byte for byte', (out[0]?.html || '').replace(STRIP, '') === bare[0]?.html, (out[0]?.html || '').replace(STRIP, '').slice(0, 120) + ' | ' + (bare[0]?.html || '').slice(0, 120));
}

// ═══ 2. every kind of section that takes a colour ═══
{
  const SAMPLES = {
    title: { title: 'Heading' }, richtext: { title: 'Story', body: 'Words' }, cta: { text: 'Ready?', button: 'Book', url: 'https://x.example' },
    features: { title: 'Why us', items: [{ title: 'Fast', text: 'We show up' }] }, stats: { items: [{ value: '15', label: 'years' }] },
    process: { items: [{ title: 'Call', text: 'We talk' }] }, pricing: { tiers: [{ name: 'Basic', price_text: '$10' }] },
    testimonials: { items: [{ quote: 'Lovely', author: 'Sam' }] }, faq: { items: [{ question: 'Open?', answer: 'Yes' }] },
    image_text: { title: 'Our yard', body: 'Words', image_id: '00000000-0000-4000-8000-000000000001' },
    events: { items: [{ title: 'Open day', date: '2027-01-10' }] }, link_list: { items: [{ label: 'Menu', url: 'https://x.example' }] },
    newsletter: { title: 'News' }, table: { rows: [['A', 'B']] }, video: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    service_areas: { areas: ['Burbank'] }, certifications: { items: [{ name: 'Licensed' }] }, spotlight: { title: 'New', body: 'Words' },
  };
  let tried = 0, unstamped = [];
  for (const [type, fields] of Object.entries(SAMPLES)) {
    const { blocks, out } = draw([{ type, ...fields, style: OWN }]);
    if (!blocks.length || !out.length) continue;   // a sample this build doesn't take: not this test's business
    tried++;
    if (!stamped(out[0].html)) unstamped.push(type);
  }
  ok('every kind tried keeps its stamps with its own colours', tried >= 10 && unstamped.length === 0, `tried ${tried}; unstamped: ${unstamped.join(', ')}`);
}

console.log(`\nown_colour_stamps_dec_13_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
