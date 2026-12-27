// ── Every section the builder offers and every look of one, on every ground a studio can give it ──
// What focus_ring_981_test.mjs reads the keyboard's ring on, and print_986_test.mjs the words on paper.
import { listTemplates } from '../../supabase/functions/presence/lib/render.ts';
import { composeBlocks } from '../../supabase/functions/presence/lib/serializer.ts';
import { BLOCK_VARIANTS } from '../../supabase/functions/presence/lib/site_blocks.ts';
import { STYLE_LOOKS } from '../../supabase/functions/presence/lib/style_looks.ts';
import { FORM_PRESETS } from '../../supabase/functions/presence/lib/forms.ts';
import { SAMPLE_BLOCKS } from '../../scripts/thumbnails/samples.ts';
import { editorSource } from './editor_source.mjs';

export const SITE = { baseUrl: 'https://example.com', formEndpoint: 'https://fn.example.com/f', bookEndpoint: 'https://fn.example.com/b' };
export const DESIGNS = listTemplates().map((t) => t.slug);
export const ref = (id) => (/f0$/.test(String(id)) ? { alt: 'Price list', variants: {}, original: '/files/price-list.pdf' }
  : { alt: 'A sample photo', variants: { w400: '/img/a-400.webp', w800: '/img/a-800.webp', w1600: '/img/a-1600.webp' }, width: 1600, height: 1067 });
export const REVIEWS = { reviewsWall: { items: [{ author: 'Jordan P.', rating: 5, body: 'On time, tidy, and fairly priced.', date: '2026-05-02' }], aggregate: { count: 1, average: 5 } } };

export const LINK = { type: 'richtext', title: 'Our story', body: 'We started with one van. [Read more about us](/about/) or call.' };
export const FORM = FORM_PRESETS[0].def;
export const EVERY = [LINK, FORM, { ...SAMPLE_BLOCKS.gallery, zoom: true }, ...Object.entries(SAMPLE_BLOCKS).filter(([t]) => !['richtext', 'gallery'].includes(t)).map(([, b]) => b),
  ...Object.entries(BLOCK_VARIANTS).flatMap(([type, looks]) => looks.map((variant) => ({ ...SAMPLE_BLOCKS[type], variant })))];
/** The few that hold a link, buttons, a form, a slideshow, a sign-up box, tabs and a card. */
export const FEW = [LINK, SAMPLE_BLOCKS.buttons, FORM, SAMPLE_BLOCKS.carousel, SAMPLE_BLOCKS.newsletter, SAMPLE_BLOCKS.tabs, { ...SAMPLE_BLOCKS.cta, variant: 'card' }, SAMPLE_BLOCKS.spotlight];
export const GROUNDS = { plain: {}, tinted: { look: { background: 'tinted' } }, accent: { look: { background: 'accent' } }, dark: { look: { background: 'dark' } } };
export const on = (list, more) => list.map((b) => ({ ...structuredClone(b), ...more }));
// a page holds so many sections, so a long list is several pages
export const pages = (slug, list) => Array.from({ length: Math.ceil(list.length / 60) }, (_, i) => { const { blocks, src } = composeBlocks(list.slice(i * 60, i * 60 + 60), () => null, ref, REVIEWS); return { slug: `${slug}-${i}`, title: slug, blocks, blocks_src: src }; });
// a section's own background, with words of its own colour or none; its own accent, on each ground
const PICKS = ['#0a0a0a', '#1b2a4a', '#7a5f3a', '#7f7f7f', '#4f9d69', '#ffe45c', '#ffffff'];
export const OWN = (c) => [{ style: { bg_color: c } }, { style: { bg_color: c, text_color: '#ffffff' } }, { style: { bg_color: c, text_color: '#111111' } }, ...Object.values(GROUNDS).map((g) => ({ style: { accent: c }, ...g }))];
export const EVERY_PAGES = pages('every', Object.values(GROUNDS).flatMap((g) => on(EVERY, g)));
export const FEW_PAGES = pages('few', Object.values(GROUNDS).flatMap((g) => on(FEW, g)));
export const OWN_PAGES = pages('own', PICKS.flatMap(OWN).flatMap((g) => on(FEW, g)));

// every palette and ready-made look Styles offers (each list opens with the design's own colours, which set nothing)
const PALETTES = new Function(`return ${editorSource().match(/\nconst PALETTES = (\[[\s\S]*?\n\]);/)[1]};`)();
export const CHOICES = [...PALETTES, ...STYLE_LOOKS].filter((p) => p.tokens && Object.keys(p.tokens).length);
export const allChoicesRead = PALETTES.length > 4 && CHOICES.length === PALETTES.length + STYLE_LOOKS.length - 2;
/** A <style> as the site carries it: its :root variables, and its other rules. */
export const styleOf = (style) => { const css = style.replace(/^<style[^>]*>|<\/style>.*$/gs, ''), m = /^:root\{([^{}]*)\}/.exec(css); return { root: Object.fromEntries((m ? m[1] : '').split(';').filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()])), rules: m ? css.slice(m[0].length) : css }; };
