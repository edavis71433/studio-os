// ── Builder item 473: three look faults seen on the plumber site ─────────────────────────────
// The Nov 29 review: under the "Hard hat" look the site failed the product's own contrast check
// ("Words too faint for their background, Home, 1.5 to 1"), its forms drew yellow boxes on one page
// and white rounded ones on the next, links such as "All questions" and the phone number on Contact
// were the browser's own underlined blue, and the About page's heading touched its paragraph.
// Traced: the 1.5 to 1 was the white words over the welcome photo, which the check measured against
// the page's yellow paper, as it couldn't see the photo (a11y-check.js now leaves words over a photo
// layer alone, as it does over a background picture; tests/e2e/looks-473.spec.ts reads that in a
// browser). Here, on every template's full sample opened with words over the photo and the estimate
// card, under no look and each of the twelve: every form's boxes are one style, no plain link is the
// browser's blue, and the built-in pages give their heading room.
//
//   deno run --allow-read --allow-env tests/presence/looks_473_test.mjs
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { STYLE_LOOKS } from '../../supabase/functions/presence/lib/style_looks.ts';
import { TEMPLATES, fullFixture } from './full_fixture.mjs';
import { parseHtml, elementsIn, sheetsOf, cascade, hexOf } from './style_cascade.mjs';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE = { baseUrl: 'https://example.com', formEndpoint: 'https://example.com/forms/x', bookEndpoint: 'https://example.com/book/x' };
const LOOKS = [{ key: '', name: 'no look', tokens: {} }, ...STYLE_LOOKS.filter((l) => l.key)];
const isBox = (el) => (el.tag === 'textarea' || el.tag === 'select' || (el.tag === 'input' && !/^(hidden|checkbox|radio|range|color|file|image|submit|button)$/i.test(el.attrs.type || '')));
const inTrap = (el, all) => { for (let p = el.parent; p; p = p.parent) if (p.classes?.has('hp') || p.classes?.has('bk-hp')) return true; return false; };

for (const slug of TEMPLATES) {
  let blue = 0, sites = 0;
  const odd = [];
  for (const look of LOOKS) {
    const fx = fullFixture(slug);
    fx.content.settings = { ...(fx.content.settings || {}), hero_layout: 'photo' };
    fx.dev_customization = { theme_tokens: { ...look.tokens, hero_card: 'estimate' }, custom_css: '', custom_html: '' };
    const files = await renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z' }, SITE);
    const styles = new Map();   // one field style per site: background + corners → where seen
    for (const path of ['index.html', 'contact/index.html', 'our-work/index.html', 'about/index.html']) {
      if (typeof files[path] !== 'string') continue;
      const doc = parseHtml(files[path]), all = [...elementsIn(doc)];
      const head = all.find((e) => e.tag === 'head'), body = all.find((e) => e.tag === 'body');
      const c = cascade(doc, [...sheetsOf(head, files), ...sheetsOf(body, files)], { width: 1280, height: 900, later: true });
      for (const el of all) {
        if (isBox(el) && !inTrap(el, all) && c.drawn(el)) {
          const key = `${hexOf(c.behind(el).colour)} ${String(c.computedRaw(el, 'border-top-left-radius') || '0').trim()}`;
          if (!styles.has(key)) styles.set(key, `${path} ${el.tag}#${el.attrs.id || el.attrs.name || ''}`);
        }
        if (el.tag === 'a' && !el.attrs.class && c.drawn(el) && el.text.trim()) {
          const fg = hexOf(c.colourOf(el));
          if (fg === '#0000ee' || fg === '#551a8b') { blue++; if (odd.length < 4) odd.push(`${look.name} ${path} "${el.text.trim().slice(0, 24)}"`); }
        }
      }
      if (path === 'about/index.html') {
        const h1 = all.find((e) => e.tag === 'h1');
        // (the cascade keeps a margin shorthand whole: its third value, or its first, is the bottom)
        const m = String(c.computedRaw(h1, 'margin') || '0').trim().split(/\s+/), mb = String(c.computedRaw(h1, 'margin-bottom') || (m.length >= 3 ? m[2] : m[0])).trim();
        if (/^0(px)?$/.test(mb)) odd.push(`${look.name}: About's heading has no room under it`);
      }
    }
    sites++;
    if (styles.size !== 1) odd.push(`${look.name}: ${styles.size} field styles ${JSON.stringify([...styles])}`);
  }
  ok(`[${slug}] under no look and each of the twelve, every form on the site draws one field style (${sites} sites)`, !odd.some((o) => o.includes('field styles')), odd.filter((o) => o.includes('field styles')).slice(0, 2).join(' | '));
  ok(`[${slug}] no plain link is the browser's own blue`, blue === 0, odd.filter((o) => o.includes('"')).join(' | '));
  ok(`[${slug}] the About page's heading has room under it`, !odd.some((o) => o.includes('no room')), odd.filter((o) => o.includes('no room')).join(' | '));
}

// the booking form's boxes are drawn by its script, so its rule is read as written: the same field
{
  const { BLOCK_CSS } = await import('../../supabase/functions/presence/lib/site_blocks.ts');
  const { HERO_CARD_CSS } = await import('../../supabase/functions/presence/lib/hero_cards.ts');
  const same = 'border-radius:var(--radius,var(--field-radius,';
  ok('the booking form\'s boxes, the estimate card\'s and every form section\'s take the card colour and the same corners',
    /\.bk-field input,\.bk-field textarea\{[^}]*border-radius:var\(--radius,var\(--field-radius,10px\)\);background:var\(--card,#fff\)/.test(BLOCK_CSS)
      && HERO_CARD_CSS.includes(`${same}8px));background:var(--card,#fff)`) && BLOCK_CSS.includes(`.presence-form textarea,.bk-date{padding:12px;border:1px solid var(--line,#ddd);${same}10px));background:var(--card,#fff)`));
}

console.log(`\n════ BUILDER ITEM 473, LOOKS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
