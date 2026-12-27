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
  'Sunrise Chiropractic', 'McGillicuddy’s Pharmacy', 'Air-Conditioning Experts', 'Smith & Daughters Upholstery', 'Kern River TRANSMISSION', 'BurbankPipePros.example'];   // the capitals: beside a panel the hand lettered look's line is 13 narrow letters, less than that word
const DESIGNS = ['atelier', 'aurora', 'business-classic', 'editorial', 'harbor', 'meadow', 'restaurant-classic', 'slate'];
/** Every way a home page can open: the setting, and the style settings that turn it. */
const OPENINGS: Array<[name: string, layout: string, style: Record<string, string>]> = [
  ['the usual one', '', {}], ['a photo beside it', 'split', {}], ['over a dark photo', 'photo', {}], ['over a light photo', 'photo-light', {}],
  ['a color panel', 'panel', {}], ['a color panel, photo on the left', 'panel', { hero_photo: 'left' }], ['one photo under it', 'editorial', {}], ['words only', 'type', {}], ['words only, on the page', 'type', { hero_band: 'off' }],
  ['over a photo, with a card to ask for a price', 'photo', { hero_card: 'estimate' }], ['the same over a light photo', 'photo-light', { hero_card: 'estimate' }],
];
// Newsprint falls to Harbor, where "Air-Conditioning Experts" beside a panel needs a third line as soon as its column is too narrow
const OTHERS = STYLE_LOOKS.filter((l) => l.key && l.key !== 'hard_hat');
const COVER = { alt: 'The shop front', variants: { w400: '/img/cover-400.webp', w800: '/img/cover-800.webp', w1600: '/img/cover-1600.webp' }, width: 1600, height: 1067 };
const WIDTHS: Record<string, number[]> = { 'desktop-chromium': [1440, 1280, 1024, 768, 390, 320], tablet: [1080, 900, 768], mobile: [430, 390, 360, 320] };

interface Seen { size: number; lines: number; cut: string[]; out: number; slides: number; widest: number }
/** Each name's headline as it is drawn now, and as it would be with nothing done to it: how large its letters are, on how many lines, which
 *  words are in two pieces, how far one stands out of its column, and how wide the widest is. And how wide its column is with nothing in it, and
 *  at most. */
function measure(names: Array<{ on: string; words: string; safe: string }>): { empty: number; most: number; heads: Array<[now: Seen, plain: Seen]> } {
  const h = document.querySelector('h1')!, column = h.parentElement!, page = document.documentElement;
  const inner = () => { const r = column.getBoundingClientRect(), s = getComputedStyle(column); return { left: r.left + parseFloat(s.paddingLeft), right: r.right - parseFloat(s.paddingRight) }; };
  const holds = (style: string) => { h.setAttribute('style', style); h.innerHTML = ''; const box = inner(); return box.right - box.left; };
  // beside a photo the column is made wider for a long word, up to 700 px or 64% of the screen; anywhere else it stays as it is
  const empty = holds(''), most = Math.max(empty, holds('width:100%;max-width:none;container-type:inline-size;contain-intrinsic-inline-size:min(64vw,700px)'));
  const see = (on: string, words: string): Seen => {
    h.setAttribute('style', on); h.innerHTML = words;
    const cut: string[] = [], box = inner(), walk = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), tops = new Set<number>(); let widest = 0, out = 0;
    for (let text = walk.nextNode() as Text | null; text; text = walk.nextNode() as Text | null) for (const m of text.data.matchAll(/[^\s-]+-?/g)) {
      const r = document.createRange(); r.setStart(text, m.index!); r.setEnd(text, m.index! + m[0].length);
      const rows = [...r.getClientRects()].filter((q) => q.width > 0);
      if (new Set(rows.map((q) => Math.round(q.top))).size > 1) cut.push(m[0]);
      rows.forEach((q) => tops.add(Math.round(q.top)));
      widest = Math.max(widest, rows.reduce((n, q) => n + q.width, 0)); out = Math.max(out, ...rows.map((q) => Math.max(q.right - box.right, box.left - q.left)));
    }
    return { size: parseFloat(getComputedStyle(h.querySelector('span') || h).fontSize), lines: tops.size, cut, out, slides: page.scrollWidth - page.clientWidth, widest };
  };
  return { empty, most, heads: names.map((n) => [see(n.on, n.words), see('', n.safe)]) };
}
/** How wide a headline's longest word was counted, in ems: in the first font of its list, and in the widest one. 0 when nothing is done to it. */
const counted = (words: string) => ({ first: Number(/100cqw \/ ([\d.]+)/.exec(words)?.[1] || 0), any: Number(/20px\) \/ ([\d.]+)/.exec(words)?.[1] || 0) });

test.describe('builder 968: ordinary names keep their size, and no word is cut', { tag: '@layout' }, () => {
  DESIGNS.forEach((design, i) => {
    for (const look of [STYLE_LOOKS[0], STYLE_LOOKS.find((l) => l.key === 'hard_hat')!, ...OTHERS.filter((_, k) => (k + 4) % DESIGNS.length === i)]) test(`${design}, ${look.name}`, async ({ page }, info) => {
      test.setTimeout(90_000);
      const wrong: string[] = []; let files: Awaited<ReturnType<typeof drawSite>> = {}, kept = 0;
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
          const { empty, most, heads: seen } = await page.evaluate(measure, heads.map((h) => ({ on: h.on.replace(/^ style="|"$/g, ''), words: h.words, safe: h.safe })));
          seen.forEach(([now, plain], n) => {
            const at = `${opening}, ${width} wide, ${NAMES[n]}: `, { first, any } = counted(heads[n].words), px = (v: number) => v.toFixed(1);
            if (now.cut.length) wrong.push(`${at}cut inside ${now.cut.join(', ')}`);
            if (now.slides > 0 && now.slides >= plain.slides) wrong.push(`${at}the page is ${now.slides} px wider than the screen`);
            if (now.size > plain.size + .1) wrong.push(`${at}larger than it was, ${px(plain.size)} to ${px(now.size)}`);
            // A word that has the room keeps its size, and one that hasn't loses no more than it must. Beside a photo a design's own line
            // length counts too: Editorial's, 16 letters, takes up to 4% off the longest words in capitals, and a web address leaves the photo more
            const room = NAMES[n].includes('.') ? empty : most;
            const should = Math.min(plain.size, first ? room / first : Infinity, any ? (room + 20) / any : Infinity);
            if (now.size < should * .96 - .3) wrong.push(`${at}${px(plain.size)} px became ${px(now.size)}, and ${px(should)} has room in ${Math.round(room)}`);
            if (now.size > plain.size - .1) kept++;
            if (!look.key) return;   // the visitor's own fonts, which differ from one machine to the next: how wide they are is checked where the table is made
            if (now.size > plain.size - .1 && now.lines > plain.lines) wrong.push(`${at}on ${now.lines} lines, not ${plain.lines}`);
            // GitHub's machines draw each letter on a whole pixel, so a long word there may be a pixel or two wider than its letters are
            if (now.out > 2) wrong.push(`${at}a word stands ${Math.round(now.out)} px out of its column`);
            // letters a font sets closer together, "AT" or "WA", are counted at their own widths, so a word may be taken for up to 6% wider than it is
            if (first * plain.size > plain.widest * 1.06 + 2) wrong.push(`${at}its longest word is ${Math.round(plain.widest)} px and was taken for ${Math.round(first * plain.size)}`);
          });
        }
      }
      expect(wrong.length ? `${wrong.length} wrong:\n${wrong.slice(0, 25).join('\n')}` : '').toBe('');
      expect(kept, 'headlines that keep their size (guard)').toBeGreaterThan(100);
    });
  });
});

test('the widths of the letters are still what the font files say', async ({}, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the same files on every device');
  execFileSync('node', ['scripts/font-widths.mjs', '--check'], { cwd: join(__dirname, '..', '..'), stdio: 'pipe' });
});
