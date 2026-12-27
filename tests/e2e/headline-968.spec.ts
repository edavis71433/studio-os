import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { drawSite, sampleSite, serveSite, SITE } from './helpers/site';
import { fitHeadline, headFace } from '../../supabase/functions/presence/lib/head_fit';
import { STYLE_LOOKS } from '../../supabase/functions/presence/lib/style_looks';
import { esc } from '../../supabase/functions/presence/lib/markdown';

// Builder item 968: a headline with a word wider than its column is drawn smaller, so a name like a web address keeps to the
// phone. The first cure also shrank ordinary names, "Golden Hour Photography" from 64 px to 26 beside a colour panel, and cut a
// word in two under a look whose headings are in capitals; its own test looked at one long name and passed. So here is the table
// that was missing: ordinary business names, with words of 9 to 14 letters, in every design and every opening, under the design's
// own fonts, "Hard hat" (capitals) and one more look each, so all twelve are drawn. The sites are real ones, drawn by the renderer.
const NAMES = ['Golden Hour Photography', 'Linden Landscaping', 'Copper Construction', 'Main Street Bookkeeping', 'Woodworking by Hand', 'Refrigeration Repair', 'Coastal Waterproofing', 'Valley Transportation',
  'Sunrise Chiropractic', 'McGillicuddy’s Pharmacy', 'Air-Conditioning Experts', 'Smith & Daughters Upholstery', 'BurbankPipePros.example'];
const DESIGNS = ['atelier', 'aurora', 'business-classic', 'editorial', 'harbor', 'meadow', 'restaurant-classic', 'slate'];
/** Every way a home page can open: the setting, and the style settings that turn it. */
const OPENINGS: Array<[name: string, layout: string, style: Record<string, string>]> = [
  ['the usual one', '', {}], ['a photo beside it', 'split', {}], ['over a dark photo', 'photo', {}], ['over a light photo', 'photo-light', {}],
  ['a color panel', 'panel', {}], ['a color panel, photo on the left', 'panel', { hero_photo: 'left' }], ['one photo under it', 'editorial', {}], ['words only', 'type', {}], ['words only, on the page', 'type', { hero_band: 'off' }],
  ['over a photo, with a card to ask for a price', 'photo', { hero_card: 'estimate' }], ['the same over a light photo', 'photo-light', { hero_card: 'estimate' }],
];
const OTHERS = STYLE_LOOKS.filter((l) => l.key && l.key !== 'hard_hat');
const COVER = { alt: 'The shop front', variants: { w400: '/img/cover-400.webp', w800: '/img/cover-800.webp', w1600: '/img/cover-1600.webp' }, width: 1600, height: 1067 };
const WIDTHS: Record<string, number[]> = { 'desktop-chromium': [1440, 1280, 1024, 768, 390, 320], tablet: [1080, 900, 768], mobile: [430, 390, 360, 320] };

interface Seen { size: number; cut: string[]; out: number; slides: number; widest: number; room: number }
/** Each name's headline as it is drawn now, and as it would be with nothing done to it: how large its letters are, which words are in
 *  two pieces, how far one stands out of its column, and how wide the widest is against the room there. */
function measure(names: Array<{ on: string; words: string; safe: string }>): Array<[now: Seen, plain: Seen]> {
  const h = document.querySelector('h1')!, column = h.parentElement!, page = document.documentElement;
  const inner = () => { const r = column.getBoundingClientRect(), s = getComputedStyle(column); return { left: r.left + parseFloat(s.paddingLeft), right: r.right - parseFloat(s.paddingRight) }; };
  h.setAttribute('style', ''); h.innerHTML = '';
  // the column with no headline in it. Beside a photo it is made wider for a long word, up to 700 px
  let grid: Element | null = h; while (grid && !(getComputedStyle(grid).display === 'grid' && getComputedStyle(grid).gridTemplateColumns.split(' ').length > 1)) grid = grid.parentElement;
  const bare = inner(), room = Math.max(bare.right - bare.left, grid ? Math.min(700, innerWidth * .64) : 0);
  const see = (on: string, words: string): Seen => {
    h.setAttribute('style', on); h.innerHTML = words;
    const cut: string[] = [], box = inner(), walk = document.createTreeWalker(h, NodeFilter.SHOW_TEXT); let widest = 0, out = 0;
    for (let text = walk.nextNode() as Text | null; text; text = walk.nextNode() as Text | null) for (const m of text.data.matchAll(/[^\s-]+-?/g)) {
      const r = document.createRange(); r.setStart(text, m.index!); r.setEnd(text, m.index! + m[0].length);
      const rows = [...r.getClientRects()].filter((q) => q.width > 0);
      if (new Set(rows.map((q) => Math.round(q.top))).size > 1) cut.push(m[0]);
      widest = Math.max(widest, rows.reduce((n, q) => n + q.width, 0)); out = Math.max(out, ...rows.map((q) => Math.max(q.right - box.right, box.left - q.left)));
    }
    return { size: parseFloat(getComputedStyle(h.querySelector('span') || h).fontSize), cut, out, slides: page.scrollWidth - page.clientWidth, widest, room };
  };
  return names.map((n) => [see(n.on, n.words), see('', n.safe)]);
}

test.describe('builder 968: ordinary names keep their size, and no word is cut', { tag: '@layout' }, () => {
  DESIGNS.forEach((design, i) => {
    for (const look of [STYLE_LOOKS[0], STYLE_LOOKS.find((l) => l.key === 'hard_hat')!, ...OTHERS.filter((_, k) => k % DESIGNS.length === i)]) test(`${design}, ${look.name}`, async ({ page }, info) => {
      test.setTimeout(90_000);
      const wrong: string[] = []; let files: Awaited<ReturnType<typeof drawSite>> = {}, kept = 0, smaller = 0;
      await serveSite(page, () => files);
      for (const [opening, hero_layout, turned] of OPENINGS) {
        const tokens = { ...look.tokens, ...turned }, site = sampleSite(design);
        site.content.identity = { ...site.content.identity, business_name: NAMES[0], tagline: '' };
        site.content.settings = { ...site.content.settings, hero_layout, cover: COVER, hero_media: COVER };
        site.dev_customization = { ...site.dev_customization, theme_tokens: tokens };
        files = await drawSite(site);
        const face = headFace(design, tokens, hero_layout === 'type' ? 'type' : ''), heads = NAMES.map((name) => ({ ...fitHeadline(name, esc(name), face), safe: esc(name) }));
        // the page itself is drawn with these fonts and this room between its letters
        const drawn = /<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(String(files['index.html']))![0];
        expect(drawn, `${opening}: its own headline`).toContain(`${heads[0].on}>${heads[0].words}</h1>`);
        await page.goto(`${SITE}/`);
        await page.evaluate(() => document.fonts.ready);
        for (const width of WIDTHS[info.project.name] || WIDTHS['desktop-chromium']) {
          await page.setViewportSize({ width, height: 900 });
          const seen = await page.evaluate(measure, heads.map((h) => ({ on: h.on.replace(/^ style="|"$/g, ''), words: h.words, safe: h.safe })));
          seen.forEach(([now, plain], n) => {
            const at = `${opening}, ${width} wide, ${NAMES[n]}: `;
            if (now.cut.length) wrong.push(`${at}cut inside ${now.cut.join(', ')}`);
            if (now.slides > 0 && now.slides >= plain.slides) wrong.push(`${at}the page is ${now.slides} px wider than the screen`);
            if (now.size > plain.size + .1) wrong.push(`${at}larger than it was, ${plain.size} to ${now.size}`);
            if (!look.key) return;   // the visitor's own fonts, which differ from one machine to the next: how wide they are is checked where the table is made
            if (now.out > 1) wrong.push(`${at}a word stands ${Math.round(now.out)} px out of its column`);
            // a word that has the room keeps its size (the table may take it for 2% wider than it is), and one that hasn't loses no more than it must
            const should = Math.min(1, plain.room / (plain.widest * 1.03));
            if (now.size < plain.size * should - .1) wrong.push(`${at}${plain.size.toFixed(1)} px became ${now.size.toFixed(1)}; its longest word is ${Math.round(plain.widest)} px and has ${Math.round(plain.room)}`);
            else if (now.size < plain.size - .1) smaller++; else kept++;
          });
        }
      }
      expect(wrong.length ? `${wrong.length} wrong:\n${wrong.slice(0, 25).join('\n')}` : '').toBe('');
      if (look.key) expect(kept, 'most names keep their size').toBeGreaterThan(smaller);
    });
  });
});

test('the widths of the letters are still what the font files say', async ({}, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the same files on every device');
  execFileSync('node', ['scripts/font-widths.mjs', '--check'], { cwd: join(__dirname, '..', '..'), stdio: 'pipe' });
});
