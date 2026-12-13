// ── Builder item 772: first-draft and photo polish from building a barber's site ──
//   deno run --allow-read --allow-env --allow-net tests/presence/barber_polish_772_test.mjs
// Review of Dec 13 (report 11 and 25: 25 #13 with L07 #13, 11 #20j, 11 #14, 11 #20a, 11 #20g with 11 d3, 25 #14,
// 11 #17, 11 #15, 11 #18, 11 #13). 11 #6b, the booking link box, was built in round eight.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const read = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url));

// 25 #13: + New site keeps the owner's capitals
{
  const NS = await import('../../supabase/functions/presence/lib/new_site_answers.ts');
  const d = NS.startDescription({ services: ['Brazilian wax', 'Botox', 'Invisalign'], town: 'Burbank, CA', different: '' });
  ok('1: services read as typed inside a sentence ("botox" read careless)', d === 'Brazilian wax, Botox and Invisalign in Burbank, CA.', d);
}
// 11 #20j: the state isn't a town
{
  const S = await import('../../supabase/functions/presence/lib/search_phrases.ts');
  const ideas = S.phraseIdeas({ industry: 'barber', offerings: [{ name: 'Classic cut' }], serviceArea: 'Burbank, CA' });
  ok('2a: search ideas use the town, never the state ("barber ca")', ideas.includes('barber burbank') && !ideas.some((x) => / ca$/.test(x)), JSON.stringify(ideas));
  ok('2b: "LA" said first is the place people mean', S.phraseIdeas({ industry: 'barber', serviceArea: 'Serving LA and Burbank' }).includes('barber la'));
}
// 11 #14: a stock photo's words say what it shows, not where the photographer was
{
  const C = await import('../../supabase/functions/presence/lib/stock/contract.ts');
  ok('3a: the place in the caption goes', C.whatItShows('Traditional barber pole in Proença-a-Nova, Portugal') === 'Traditional barber pole', C.whatItShows('Traditional barber pole in Proença-a-Nova, Portugal'));
  ok('3b: "in a garden" stays', C.whatItShows('Person planting lettuce seedlings in a garden.') === 'Person planting lettuce seedlings in a garden.');
}
// 11 #20a: a barber isn't offered a women's salon look
{
  const G = await import('../../supabase/functions/presence/lib/design_gallery.ts');
  ok('4a: a barber\'s first designs are dark, classic and plain, not Atelier', G.suggestedFor('barber').join(',') === 'slate,editorial,harbor' && G.suggestedFor('salon')[0] === 'atelier');
  const page = read('sites.html');
  ok('4b: + New site skips the salon openings and pictures for a barber, and says "Good for barbers"', /const ownLooks=\(\)=>/.test(page) && /return \(!ownLooks\(\)&&k&&o&&Array\.isArray/.test(page) && G.BADGE_BY_KIND.barber === 'Good for barbers');
  ok('4c: picking Barber under Salon or spa redraws the looks', /\$\('new-exact'\)\.addEventListener\('change',\(\)=>\{NEWS\.industry=\$\('new-exact'\)\.value;pickForKind\(\);paintDesigns\(\);/.test(page));
}
// 11 #20g, 11 d3: the AI knows the site's own booking page
{
  const F = await import('../../supabase/functions/presence/writer/facts.ts');
  const SITE = 'a7720000-0000-4000-8000-000000000772';
  db.tables.presence_identity = [{ site_id: SITE, business_name: 'Corner Cuts', booking_url: '' }];
  db.tables.presence_settings = [{ site_id: SITE, industry_key: 'barber', pages: [{ slug: 'book-a-visit', title: 'Book a visit' }] }];
  const facts = await F.buildFactSheet({ id: SITE, client_id: 'c', template_slug: 'atelier' });
  ok('5: with no booking link written, the facts say the site books at its own /book-a-visit/ page', facts.booking_url === '/book-a-visit/', facts.booking_url);
}
// 25 #14, 11 #17: an address only with a street; "Find us" for a shop
{
  const T = await import('../../supabase/functions/presence/lib/render.ts');
  const kit = read('supabase/functions/presence/lib/template_kit.ts');
  ok('6a: no street, no "Get directions" and no ", Burbank"', /if \(!l \|\| goesOut\(c\) \|\| !String\(l\.address_line1 \|\| ''\)\.trim\(\)\) return null;/.test(kit) && /&& String\(loc0\(c\)!\.address_line1 \|\| ''\)\.trim\(\) \? `<span\$\{pr\('location\.address'\)\}>/.test(kit));
  ok('6b: About says "Find us" with the address when the area is only the town again', /<h2>Find us<\/h2>/.test(kit) && typeof T === 'object');
}
// 11 #15, 11 #18, 11 #13: the booking form, kind words, a service with no photo
{
  const send = read('supabase/functions/presence/lib/site_send.ts'), core = read('presence-core.js');
  ok('7a: each booking box has a name for a screen reader, and the details step shows what is booked first', /i\.setAttribute\('aria-label',lb\)/.test(send) && /'4\. Your details'\)\);var f=el\('form','bk-form'\);f\.appendChild\(el\('p','bk-summary'/.test(send));
  ok('7b: the form speaks as the shop ("we\'ll call you")', /phone number and we’ll call you to confirm/.test(send));
  ok('7c: kind words read "— Marco T., In person", as the site does', /"— " \+ t\.author \+ \(t\.source \? ", " \+ t\.source : ""\)/.test(core));
  ok('7d: a service with no photo, when the others have one, says so', /The others have a photograph\. Choose one for this one too/.test(core));
  ok('7e: choosing several (a gallery), a stock photo joins the pick and the picker stays open (11 #20c)', /if \(PICK_MANY\) \{\n\s+if \(!PICK_MANY\.includes\(mid\)\) PICK_MANY\.push\(mid\);/.test(core) && /badge\.textContent = "Added ✓"/.test(core));
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ BARBER POLISH (builder 772): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
