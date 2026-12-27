// ── Phase CP-1: starter kits suite ───────────────────────────────────────────
// Locks the two laws of reuse: (1) a kit carries STRUCTURE + HOUSE STYLE, never
// another business's facts (no identity, no testimonials, no posts, no media,
// no announcements/verification); (2) applying is FILL-ONLY-EMPTY — it can never
// overwrite or delete existing work.
//   deno run --allow-read --allow-env tests/presence/kits_test.mjs
import { buildKitPayload, applyPlan } from '../../supabase/functions/presence/lib/kits.ts';
import { ALLOWED_TOKENS } from '../../supabase/functions/presence/lib/devmode.ts';
import { LIST_LIMITS } from '../../supabase/functions/presence/lib/site_limits.ts';
import { EVERY_LOOK_SETTING } from './look_settings.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };

// ═══ 1. building: what a kit contains — and pointedly does NOT ═══
{
  const kit = buildKitPayload({
    industry_key: 'plumber', template_slug: 'business-classic',
    category_order: ['Emergency', 'Repairs'],
    offerings: [{ name: 'Drain cleaning', category: 'Repairs', description: 'Fast and tidy.', price_text: 'from $99', sort_order: 1 }],
    faqs: [{ question: 'Are you licensed?', answer: 'Fully licensed and insured.', sort_order: 0 }],
    voice: { tone_notes: 'Plain, friendly.', preferred_vocabulary: 'tidy, honest', never_claim: 'cheapest' },
    theme_tokens: { accent: '#2f5d8a', accent_dark: '#224566' },
  });
  ok('carries structure: offerings/faqs/voice/tokens/industry/template/order', kit.offerings.length === 1 && kit.faqs.length === 1 && kit.voice.tone_notes.length > 0 && kit.theme_tokens.accent === '#2f5d8a' && kit.industry_key === 'plumber' && kit.template_slug === 'business-classic' && kit.category_order.length === 2);
  const keys = JSON.stringify(kit);
  ok('carries NO business facts by construction (no name/email/phone/story/social keys exist in the shape)', !keys.includes('business_name') && !keys.includes('"email"') && !keys.includes('"phone"') && !keys.includes('"story"') && !keys.includes('social'));
  ok('carries NO testimonials/posts/media (the shape has no place for them)', !('testimonials' in kit) && !('posts' in kit) && !('media' in kit));
}

// ═══ 2. sanitization + caps ═══
{
  // builder item 1190: a kit used to keep 60 services and 30 questions of a site that may hold 200 and 60, and said
  // nothing. It carries as many as a site may hold (lib/site_limits.ts), so nothing a site shows stays behind.
  const big = buildKitPayload({
    offerings: Array.from({ length: LIST_LIMITS.offerings + 40 }, (_, i) => ({ name: `S${i}`, category: `C${i}` })),
    faqs: Array.from({ length: LIST_LIMITS.faqs + 20 }, (_, i) => ({ question: `Q${i}`, answer: 'A' })),
    category_order: Array.from({ length: LIST_LIMITS.offerings }, (_, i) => `C${i}`),
  });
  ok('caps: as many services and questions as a site may hold, the first ones', big.offerings.length === LIST_LIMITS.offerings && big.faqs.length === LIST_LIMITS.faqs && big.offerings.at(-1).name === `S${LIST_LIMITS.offerings - 1}` && big.faqs[0].question === 'Q0');
  ok('caps: every service keeps its category’s place in the menu', big.category_order.length === LIST_LIMITS.offerings && big.offerings.every((o) => big.category_order.includes(o.category)));
  const tied = buildKitPayload({ offerings: ['Second', 'Third', 'Fourth'].map((name) => ({ name, category: 'X', sort_order: 0 })).concat([{ name: 'First', category: 'X', sort_order: -1 }]), faqs: [{ question: 'A?', answer: 'a', sort_order: 0 }, { question: 'B?', answer: 'b', sort_order: 0 }] });
  ok('order: two services that share a place keep the order the site draws them in, and so do questions', tied.offerings.map((o) => `${o.sort_order} ${o.name}`).join(', ') === '0 First, 1 Second, 2 Third, 3 Fourth' && tied.faqs.map((f) => `${f.sort_order} ${f.question}`).join(', ') === '0 A?, 1 B?');
  const dirty = buildKitPayload({ offerings: [{ name: 'okname', category: '' }] });
  ok('control chars stripped, empty category defaulted', dirty.offerings[0].name === 'okname' && dirty.offerings[0].category === 'General');
  ok('nameless offerings dropped', buildKitPayload({ offerings: [{ name: '', category: 'X' }] }).offerings.length === 0);
}

// ═══ 2b. the whole look (builder item 1190): a kit kept the first 12 of the 35 look settings, each cut at 60 characters ═══
{
  const have = Object.keys(EVERY_LOOK_SETTING);
  ok('the list below holds every setting a look may have (a new one needs a value in look_settings.mjs)', ALLOWED_TOKENS.every((k) => have.includes(k)) && have.every((k) => ALLOWED_TOKENS.includes(k)), ALLOWED_TOKENS.filter((k) => !have.includes(k)).join(', '));
  const kit = buildKitPayload({ theme_tokens: EVERY_LOOK_SETTING });
  const lost = ALLOWED_TOKENS.filter((k) => kit.theme_tokens[k] !== EVERY_LOOK_SETTING[k]);
  ok('a site with every look setting makes a kit with every one, whole', lost.length === 0 && Object.keys(kit.theme_tokens).length === ALLOWED_TOKENS.length, 'lost: ' + lost.join(', '));
  const wrong = buildKitPayload({ theme_tokens: { ...EVERY_LOOK_SETTING, accent: 'red; } body{display:none', motion: 'spin', made_up: '#123456', radius: null } });
  ok('one the app doesn’t know, or with a value it wouldn’t save, stays out, and the rest come along', !('accent' in wrong.theme_tokens) && !('motion' in wrong.theme_tokens) && !('made_up' in wrong.theme_tokens) && !('radius' in wrong.theme_tokens) && Object.keys(wrong.theme_tokens).length === ALLOWED_TOKENS.length - 3);
  const fresh = { offerings_count: 0, faqs_count: 0, has_voice: false, has_tokens: false, industry_key: 'generic', category_order_count: 0 };
  ok('they all land on a new site', JSON.stringify(applyPlan(kit, fresh).set_tokens) === JSON.stringify(kit.theme_tokens));
  // a kit saved before this holds at most 12, as they were cut then
  const early = applyPlan({ ...kit, theme_tokens: { accent: '#7a3b55', forms: 'soft', bg: 'url(x)', nothing_we_know: 'x' } }, fresh);
  ok('a kit saved earlier lands what it holds, each by the app’s own rule', JSON.stringify(early.set_tokens) === JSON.stringify({ accent: '#7a3b55', forms: 'soft' }) && early.skipped.length === 0);
  ok('one with nothing right in it sets nothing, and says nothing', applyPlan({ ...kit, theme_tokens: { bg: 'url(x)' } }, fresh).set_tokens === null);
}

// ═══ 3. applying: FILL-ONLY-EMPTY (the no-data-loss law) ═══
{
  const kit = buildKitPayload({
    industry_key: 'salon', offerings: [{ name: 'Cut', category: 'Hair' }], faqs: [{ question: 'Q', answer: 'A' }],
    voice: { tone_notes: 'Warm.' }, theme_tokens: { accent: '#5b3fa0' }, category_order: ['Hair'],
  });
  const fresh = applyPlan(kit, { offerings_count: 0, faqs_count: 0, has_voice: false, has_tokens: false, industry_key: 'generic', category_order_count: 0 });
  ok('fresh site: everything applies', fresh.insert_offerings.length === 1 && fresh.insert_faqs.length === 1 && !!fresh.set_voice && !!fresh.set_tokens && fresh.set_industry === 'salon' && fresh.set_category_order?.length === 1 && fresh.skipped.length === 0);
  const busy = applyPlan(kit, { offerings_count: 5, faqs_count: 3, has_voice: true, has_tokens: true, industry_key: 'plumber', category_order_count: 2 });
  ok('busy site: NOTHING applies — never overwrites', busy.insert_offerings.length === 0 && busy.insert_faqs.length === 0 && busy.set_voice === null && busy.set_tokens === null && busy.set_industry === null && busy.set_category_order === null);
  ok('busy site: every skip is REPORTED honestly', JSON.stringify(busy.skipped) === JSON.stringify(['the services (this site has its own)', 'the FAQs (this site has its own)', 'the voice (this site has its own)', 'the colors, fonts and buttons (this site has its own)']));
  const partial = applyPlan(kit, { offerings_count: 0, faqs_count: 3, has_voice: false, has_tokens: true, industry_key: 'generic', category_order_count: 0 });
  ok('partial site: fills only the empty sections', partial.insert_offerings.length === 1 && partial.insert_faqs.length === 0 && !!partial.set_voice && partial.set_tokens === null && partial.set_industry === 'salon');
  ok('existing industry never replaced (plumber stays plumber)', applyPlan(kit, { offerings_count: 0, faqs_count: 0, has_voice: false, has_tokens: false, industry_key: 'plumber', category_order_count: 0 }).set_industry === null);
}

const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
