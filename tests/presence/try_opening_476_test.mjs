// ── Builder item 476, its card: the new opening, offered to a site made before Nov 22 ─────────────
// What a new site starts with is written only when it is made (agency/sites.ts startOpening), so
// every site made before Nov 22 still opens Classic, in the fonts every design had then. Styles now
// offers such a site the opening a new site on its design starts with. Here: what is offered, to
// which sites, and that GET /dev/customization sends it. The card itself (try it, keep it, put it
// back, not now) is the browser spec's: tests/e2e/try-opening-476.spec.ts.
//
//   deno run --allow-read --allow-env --allow-net tests/presence/try_opening_476_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const { openingOffer, openingStartFor, TEMPLATE_OPENINGS, HERO_LAYOUTS, heroLayoutName } = await import('../../supabase/functions/presence/lib/template_openings.ts');
const { FAMILIES } = await import('../../supabase/functions/presence/lib/design_gallery.ts');
const { validateThemeTokens } = await import('../../supabase/functions/presence/lib/devmode.ts');
const { handleDevCustomizationGet } = await import('../../supabase/functions/presence/routes/dev.ts');
const { STYLE_LOOKS } = await import('../../supabase/functions/presence/lib/style_looks.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const inApp = (path) => { try { return Deno.statSync(new URL(`../..${path}`, import.meta.url)).isFile; } catch (_) { return false; } };

// ═══ A. what is offered, and to which sites ═══
{
  const slugs = Object.keys(TEMPLATE_OPENINGS);
  ok('A1: every design offers a Classic site the layout and the two fonts a new site on it starts with', slugs.length === 8 && slugs.every((slug) => {
    const o = openingOffer(slug, '', 'home'), s = openingStartFor(slug);
    return o && o.layout === s.hero_layout && o.layout !== '' && JSON.stringify(o.tokens) === JSON.stringify(s.tokens) && JSON.stringify(o.fonts) === JSON.stringify(s.fonts) && o.name === heroLayoutName(s.hero_layout) && o.name !== '';
  }));
  eq('A2: Harbor, for a florist: the colour panel, in Roboto Slab and Work Sans, pictured with a shop', (({ layout, name, fonts, picture }) => ({ layout, name, fonts, picture }))(openingOffer('harbor', '', 'retail')),
    { layout: 'panel', name: 'Split: words on a colour panel', fonts: ['Roboto Slab', 'Work Sans'], picture: '/thumbs/templates/harbor/retail.jpg' });
  eq('A2b: Business Classic for a bakery, exactly as the browser spec writes it out (try-opening-476.spec.ts OFFER)', openingOffer('business-classic', '', 'food'),
    { layout: 'panel', name: 'Split: words on a colour panel', fonts: ['Plus Jakarta Sans', 'Inter'], tokens: { font_display: 'Plus Jakarta Sans, system-ui, sans-serif', font_body: 'Inter, system-ui, sans-serif' }, picture: '/thumbs/templates/business-classic/food.jpg' });
  const missing = slugs.flatMap((slug) => FAMILIES.map((f) => openingOffer(slug, '', f).picture)).filter((p) => !inApp(p));
  ok('A3: the picture is the design drawn with the site\'s own kind of business, and all 80 are in the app', missing.length === 0, missing.slice(0, 3).join(', '));
  eq('A4: a kind the pictures don\'t know gets the "something else" one', openingOffer('slate', '', 'spaceships').picture, '/thumbs/templates/slate/other.jpg');
  const picked = HERO_LAYOUTS.map((l) => l.value).filter(Boolean);
  ok('A5: a site that picked any layout but Classic is offered nothing', picked.length === 6 && picked.every((v) => openingOffer('harbor', v, 'home') === null));
  ok('A6: a site that never saved a layout counts as Classic', openingOffer('harbor', null, 'home')?.layout === 'panel' && openingOffer('harbor', undefined, 'home')?.layout === 'panel');
  ok('A7: a design with no pick of its own offers nothing', openingOffer('not-a-design', '', 'home') === null && openingOffer(undefined, '', 'home') === null);
  ok('A8: the fonts are ones Styles may save, kept as they are', slugs.every((slug) => { const t = openingOffer(slug, '', 'food').tokens; const v = validateThemeTokens(t); return v.rejected.length === 0 && JSON.stringify(v.tokens) === JSON.stringify(t); }));
}

// ═══ B. GET /dev/customization sends it ═══
{
  const SITE_ID = 'a4760000-0000-4000-8000-000000000476';
  const site = { id: SITE_ID, template_slug: 'harbor', template_version: '1.0.0' };
  const staff = { kind: 'staff', userId: 'u', email: 'ops@example.com' };
  const read = async (settings) => {
    db.reset({ presence_dev_customizations: [{ site_id: SITE_ID, theme_tokens: { accent: '#123456' }, custom_css: '', custom_html: '' }], presence_site_members: [], ...(settings ? { presence_settings: [{ site_id: SITE_ID, ...settings }] } : {}) });
    const r = await handleDevCustomizationGet('jwt', site, staff, {});
    return { status: r.status, data: (await r.json()).data };
  };
  const classic = await read({ hero_layout: '', industry_key: 'florist' });
  ok('B1: a site still on Classic is sent its design\'s opening, pictured with its kind of business', classic.status === 200 && classic.data.opening?.layout === 'panel' && classic.data.opening?.picture === '/thumbs/templates/harbor/retail.jpg', JSON.stringify(classic.data.opening));
  ok('B2: …beside everything Styles was sent before', JSON.stringify(classic.data.looks) === JSON.stringify(STYLE_LOOKS) && classic.data.theme_tokens.accent === '#123456' && classic.data.font_library.length > 10);
  eq('B3: a site on a layout of its own is sent none', (await read({ hero_layout: 'editorial', industry_key: 'florist' })).data.opening, null);
  const unread = await read(null);
  ok('B4: a site whose settings aren\'t there is sent none, and the rest as before', unread.status === 200 && unread.data.opening === null && JSON.stringify(unread.data.looks) === JSON.stringify(STYLE_LOOKS));
}

console.log(`\n════ BUILDER ITEM 476: THE NEW OPENING, OFFERED: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
