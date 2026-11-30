// ── Builder list item 464: restaurant words never show on other trades ─────────────────────
//   deno run --allow-read --allow-env tests/presence/trade_words_464_test.mjs
// A plumber's live Services page had the heading "Menu" (the writer filed every service under
// "Menu"), the publish panel said "3 menu items appear on their menu page", Search suggested
// "menu glendale", and a bakery's live page read "Our menu are being updated". Every one of these
// now comes from the trade's own words, the ones its site is drawn with (lib/industry_vocab.ts).
// A. the trade words. B. the change list. C. the publish check. D. the drawing. E. the Search
// ideas. F. the writer. The editor's own words and examples: tests/e2e/trade-words-464.spec.ts.
// the in-memory database first: the server's modules read where the database is as they load
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');
const { validateSnapshot } = await import('../../supabase/functions/presence/lib/manifest_validate.ts');
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { phraseIdeas } = await import('../../supabase/functions/presence/lib/search_phrases.ts');
const { vocabFor, siteVocab, tradeWords, beingUpdated } = await import('../../supabase/functions/presence/lib/industry_vocab.ts');
const { packFor } = await import('../../supabase/functions/presence/writer/pack.ts');
const { sanitizePayload } = await import('../../supabase/functions/presence/writer/engine.ts');
const { fixture: sampleOf } = await import('./full_fixture.mjs');

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

// ═══ A. the trade words ═══
{
  const plumber = tradeWords(vocabFor('plumber')), food = tradeWords(vocabFor('bakery')), shop = tradeWords(vocabFor('florist'));
  ok('A1: a plumber offers services on its Services page, to customers, by a booking link',
    plumber.one === 'service' && plumber.many === 'services' && plumber.page === 'Services page' && plumber.category === 'Services' && plumber.people === 'customers' && plumber.bookingLink === 'booking link');
  ok('A2: a bakery keeps the menu words, guests and a reservation link', food.one === 'menu item' && food.page === 'menu page' && food.category === 'Menu' && food.people === 'guests' && food.bookingLink === 'reservation link');
  ok('A3: a florist sells products; a gym teaches classes; a church runs programs', shop.many === 'products' && tradeWords(vocabFor('gym')).many === 'classes' && tradeWords(vocabFor('church')).page === 'Programs page');
  ok('A4: Restaurant Classic always speaks restaurant, whatever the kind of business (it draws a menu)', siteVocab('plumber', 'restaurant-classic').isMenu === true && siteVocab('plumber', 'harbor').isMenu === false);
  ok('A5: a label for one thing takes "is", the rest "are"', beingUpdated(vocabFor('bakery')) === 'Our menu is being updated' && beingUpdated(vocabFor('plumber')) === 'Our services are being updated' && beingUpdated(vocabFor('gym')) === 'Our classes are being updated');
}

// a site's content, as the serializer hands it on
const content = (industry, offerings = [], extra = {}) => ({
  identity: { business_name: 'Copper Line', description: 'Plumbers in Glendale.', phone: '555-0100', email: '' },
  locations: [], settings: { industry }, offerings, testimonials: [], faqs: [], posts: [], redirects: [], ...extra,
});
const svc = (id, name, category = 'Services') => ({ id, name, category, price_text: '', description: '' });

// ═══ B. the change list ═══
{
  const three = [svc('o1', 'Drain cleaning'), svc('o2', 'Leaks'), svc('o3', 'Water heaters')];
  const first = describeChanges(content('plumber', three, { testimonials: [{ id: 't1', quote: 'Fast and fair.', author: 'Sam' }], posts: [{ id: 'p1', title: 'Hello', slug: 'hello', body_md: 'Hi', published_at: '2026-11-01T00:00:00Z' }] }), null);
  const words = first.changes.map((c) => c.sentence).join(' | ');
  ok('B1: a plumber’s first publish says "3 services appear on your Services page", never menu', words.includes('3 services appear on your Services page.') && !/menu/i.test(words), words);
  ok('B2: one of a thing takes "appears": 1 kind word from customers, 1 blog post', words.includes('1 kind word from customers appears.') && words.includes('1 blog post appears on your Updates page.'), words);
  const food = describeChanges(content('restaurant', three.map((o) => ({ ...o, category: 'Mains' }))), null).changes.map((c) => c.sentence).join(' | ');
  ok('B3: a restaurant keeps its own words', food.includes('3 menu items appear on your menu page.'), food);
  const rc = describeChanges(content('plumber', three), null, { template: 'restaurant-classic' }).changes.map((c) => c.sentence).join(' | ');
  ok('B4: on Restaurant Classic the words are the menu it draws', rc.includes('3 menu items appear on your menu page.'), rc);
  const live = content('plumber', three, { identity: { business_name: 'Copper Line', description: 'Plumbers in Glendale.', phone: '555-0100', email: '', booking_url: 'https://book.example/a' } });
  const gone = describeChanges(content('plumber', three.slice(0, 2), { identity: { business_name: 'Copper Line', description: 'Plumbers in Glendale.', phone: '555-0100', email: '', booking_url: 'https://book.example/b' } }), live).changes.map((c) => c.sentence);
  ok('B5: a service taken off comes off the Services page, and the booking link is called that', gone.includes('“Water heaters” comes off your Services page.') && gone.includes('Your booking link is updated.'), JSON.stringify(gone));
  const foodGone = describeChanges(content('restaurant', [svc('o1', 'Soup', 'Mains')]), content('restaurant', [svc('o1', 'Soup', 'Mains'), svc('o2', 'Pie', 'Mains')])).changes.map((c) => c.sentence);
  ok('B6: a dish taken off a restaurant’s menu still comes off the menu', foodGone.includes('“Pie” comes off the menu.'), JSON.stringify(foodGone));
}

// ═══ C. the publish check ═══
{
  const manifest = JSON.parse(read('supabase/functions/presence/templates/harbor/1.0.0/manifest.json'));
  const check = (industry, offerings, template = 'harbor') => validateSnapshot({ content: content(industry, offerings), content_contract_version: manifest.content_contract_version, template_slug: template, template_version: '1.0.0', created_at: '2026-11-22T00:00:00Z' }, manifest);
  const plumber = check('plumber', []);
  const all = [...plumber.warnings, ...plumber.blockers].map((w) => w.message).join(' | ');
  ok('C1: a plumber’s check speaks of its Services page and booking link, never a menu or a reservation', /No booking link, so the site points people to your Services page instead\./.test(all) && /Your Services page has nothing on it yet/.test(all) && !/menu|reservation/i.test(all), all);
  const nameless = check('plumber', [{ id: 'o1', name: 'Leaks', category: '' }]);
  ok('C2: a service with no group is "Every service needs a name and a group."', nameless.blockers.some((b) => b.message === 'Every service needs a name and a group.'), JSON.stringify(nameless.blockers));
  const food = check('restaurant', []);
  ok('C3: a restaurant still hears about its reservation link and its menu page', food.warnings.some((w) => w.message === 'No reservation link, so the site points people to your menu page instead.'), JSON.stringify(food.warnings));
  ok('C4: the check’s words carry no long dashes', ![...plumber.warnings, ...food.warnings].some((w) => /—/.test(w.message) && /booking|reservation|nothing on it/.test(w.message)));
}

// ═══ D. the drawing ═══
{
  const draw = async (slug, industry, offerings) => {
    const fx = structuredClone(sampleOf(slug));
    fx.content.settings = { ...(fx.content.settings || {}), industry, category_order: [] };
    fx.content.offerings = offerings;
    const files = await renderSnapshot(fx, { baseUrl: 'https://x.test' });
    const v = vocabFor(industry);
    return String(files[`${v.offeringPath.slice(1)}index.html`] || '');
  };
  const emptyBakery = await draw('meadow', 'bakery', []);
  ok('D1: a bakery with nothing on its menu yet reads "Our menu is being updated"', emptyBakery.includes('Our menu is being updated') && !emptyBakery.includes('Our menu are being updated'));
  const emptyPlumber = await draw('harbor', 'plumber', []);
  ok('D2: a plumber with no services yet reads "Our services are being updated"', emptyPlumber.includes('Our services are being updated'));
  const one = await draw('harbor', 'plumber', [svc('o1', 'Drain cleaning'), svc('o2', 'Leaks')]);
  ok('D3: services filed under the trade’s word draw under one "Services" heading, not a second', one.includes('<h1>Services</h1>') && !/<h2[^>]*>Services</.test(one) && one.includes('Drain cleaning'), (one.match(/<h[12][^>]*>[^<]*</g) || []).join(' '));
  const two = await draw('harbor', 'plumber', [svc('o1', 'Drain cleaning', 'Repairs'), svc('o2', 'New boilers', 'Installations')]);
  ok('D4: with groups of their own, each group keeps its heading', two.includes('class="cat-h">Repairs<') && two.includes('class="cat-h">Installations<'));
  const old = await draw('harbor', 'plumber', [svc('o1', 'Drain cleaning', 'Menu')]);
  ok('D5: a group someone named "Menu" by hand still draws as named (only the writer’s default changed)', old.includes('class="cat-h">Menu<'));
}

// ═══ E. the Search ideas ═══
{
  const ideas = phraseIdeas({ industry: 'plumber', city: 'Glendale', offerings: [svc('o1', 'Drain cleaning', 'Menu'), svc('o2', 'Leaks', 'Menu'), svc('o3', 'Water heaters', 'Menu')] });
  ok('E1: a plumber whose services sit under "Menu" is never offered "menu glendale"', !ideas.some((i) => /\bmenu\b/.test(i)) && ideas.includes('plumber glendale') && ideas.includes('drain cleaning glendale'), JSON.stringify(ideas));
  const svcIdeas = phraseIdeas({ industry: 'plumber', city: 'Glendale', offerings: [svc('o1', 'Drain cleaning'), svc('o2', 'Leaks')] });
  ok('E2: nor "services glendale": a group named for what it is is no search', !svcIdeas.some((i) => /^services\b/.test(i)), JSON.stringify(svcIdeas));
  const cater = phraseIdeas({ industry: 'restaurant', city: 'Burbank', offerings: [svc('o1', 'Tacos', 'Catering'), svc('o2', 'Burritos', 'Catering')] });
  ok('E3: a real group name is still an idea', cater.includes('catering burbank'), JSON.stringify(cater));
}

// ═══ F. the writer ═══
{
  const facts = (industry) => ({ industry, offerings: [] });
  const raw = { offerings_new: [{ name: 'Drain cleaning', category: 'Menu', description: 'Clogged drains cleared.' }, { name: 'Leaks' }] };
  const plumber = sanitizePayload(raw, 'starter_site', facts('plumber'));
  ok('F1: a plumber’s first draft files its services under "Services", even when the model says Menu', plumber.offerings_new.length === 2 && plumber.offerings_new.every((o) => o.category === 'Services'), JSON.stringify(plumber.offerings_new));
  ok('F2: a restaurant’s first draft files under "Menu"; a gym’s under "Classes"', sanitizePayload(raw, 'starter_site', facts('restaurant')).offerings_new.every((o) => o.category === 'Menu') && sanitizePayload(raw, 'starter_site', facts('gym')).offerings_new.every((o) => o.category === 'Classes'));
  const home = packFor('harbor', 'plumber');
  ok('F3: a plumber’s writer gets the home services pack, with no plates or tables in it', home.slug === 'home_services' && home.sectionWord === 'services' && !/plate|table|kitchen|appetite/i.test(home.voiceGuardrails + home.vocabularyHints));
  ok('F4: food and Restaurant Classic keep the restaurant pack; a caller that names no kind keeps the old answer', packFor('meadow', 'bakery').slug === 'restaurant' && packFor('restaurant-classic', 'plumber').slug === 'restaurant' && packFor('harbor').slug === 'restaurant' && packFor('restaurant').slug === 'restaurant');
  ok('F5: every other kind has its own pack', ['salon', 'dental', 'law', 'florist', 'gym', 'photography', 'nonprofit', 'generic'].every((k) => packFor('atelier', k).slug !== 'restaurant'));
  // the writer's other paths read the same pack: a rewrite on a plumber's site, driven through
  // the real fact sheet against the in-memory database
  const S = 'e5e5e5e5-e5e5-4e5e-8e5e-e5e5e5e5e5e5';
  for (const t of ['presence_locations', 'presence_brand_profile', 'presence_offerings', 'presence_faqs', 'presence_posts', 'presence_testimonials']) db.tables[t] = [];
  db.tables.presence_identity = [{ site_id: S, business_name: 'Copper Line', description: 'Plumbers.', phone: '555-0100', email: '' }];
  db.tables.presence_settings = [{ site_id: S, industry_key: 'plumber' }];
  const { rewriteSnippet } = await import('../../supabase/functions/presence/writer/rewrite.ts');
  let asked = null;
  const model = async (system, user) => { asked = { system, user }; return { ok: true, text: JSON.stringify({ text: 'Drains cleared the same day.' }), model: 'test' }; };
  const rw = await rewriteSnippet({ id: S, client_id: 'c1', template_slug: 'harbor', template_version: '1.0.0' }, { action: 'write', prompt: 'a line about drains', field: 'tagline' }, model);
  ok('F6: a rewrite on a plumber’s site is given the home services pack and the kind of business', rw.ok && !!asked && /VERTICAL GUARDRAILS \(home_services\)/.test(asked.system) && !/Appetite-forward/.test(asked.system) && asked.user.includes('"industry":"plumber"'), JSON.stringify(rw));
  db.tables.presence_settings = [{ site_id: S, industry_key: 'bakery' }];
  await rewriteSnippet({ id: S, client_id: 'c1', template_slug: 'meadow', template_version: '1.0.0' }, { action: 'write', prompt: 'a line about bread', field: 'tagline' }, model);
  ok('F7: and a bakery’s rewrite keeps the restaurant pack', /VERTICAL GUARDRAILS \(restaurant\)/.test(asked.system));
}

// G. the editor's own words and examples are driven in the browser: tests/e2e/trade-words-464.spec.ts

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
