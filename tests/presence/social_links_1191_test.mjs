// ── Social links in Business details (builder item 1191) ──
// The footer, the words for Google and the Follow button of "From our Instagram" read identity.social, and no page
// wrote it. social-links.js draws a box for each network; this holds that every one of them is one the server takes,
// and what a site draws with them, without them, and with the footer's switch off. (What the boxes do when somebody
// types is tests/e2e/social-links-1191.spec.ts.)
//   deno run --allow-read --allow-env tests/presence/social_links_1191_test.mjs
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-27T12:00:00Z');
const { validateIdentity } = await import('../../supabase/functions/presence/lib/validate.ts');
const { renderSnapshot, listTemplates } = await import('../../supabase/functions/presence/lib/render.ts');
let pass = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, note); } };
const ROOT = new URL('../../', import.meta.url), read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

// the part itself, run with a pretend page: its boxes, each with an example
const made = [];
const el = (tag, cls, words) => ({ tag, cls, words, attrs: {}, on: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute() {}, getAttribute() { return null; }, addEventListener(k, f) { this.on[k] = f; }, append(...kids) { this.kids = kids; } });
const ids = {}; const $ = (id) => ids[id] || null;
ids.socialRows = { appendChild: (row) => { made.push(row.kids); for (const k of row.kids) if (k.id) ids[k.id] = k; } }; ids.socialHint = {};
const window = {}, S = { identity: { social: null }, settings: {} };
new Function('window', 'document', '$', 'el', 'S', 'identityLoaded', 'notLoadedWords', 'debounceFns', 'fpGuess', 'fpHttps', read('social-links.js'))(
  window, { activeElement: null }, $, el, S, () => true, () => '', {}, (v) => v, (v) => /^https:\/\//.test(v));
window.ddsSocial();
const keys = made.map(([, input]) => input.id.replace('soc-', ''));
ok('a box for each network, each with its name and an example', keys.length === 8 && made.every(([label, input]) => label.words && label.htmlFor === input.id && input.placeholder), keys.join(', '));
const all = Object.fromEntries(keys.map((k, i) => [k, `https://social.example/${i}`]));
const kept = validateIdentity({ social: all });
ok('every box is a network the server takes', kept.ok && JSON.stringify(kept.clean.social) === JSON.stringify(all), JSON.stringify(kept.errors));
ok('…and it has no other that is missing a box', ['instagram', 'facebook', 'linkedin', 'x', 'youtube', 'tiktok', 'yelp', 'google_maps', 'pinterest', 'threads', 'bluesky', 'nextdoor'].every((k) => validateIdentity({ social: { [k]: 'https://a.example' } }).ok === keys.includes(k)));
ok('taking the last one off is saved too', JSON.stringify(validateIdentity({ social: {} })) === JSON.stringify({ ok: true, errors: [], clean: { social: {} }, fields: ['social'] }));

const slugs = listTemplates().map((t) => t.slug);
const page = async (slug, social, footer) => {
  const fx = JSON.parse(read(`supabase/functions/presence/templates/${slug}/1.0.0/fixture.json`)), content = structuredClone(fx.content);
  content.identity.social = social; content.settings = { ...(content.settings || {}), footer: { hours: true, social: footer } };
  const files = await renderSnapshot({ content, content_contract_version: fx.content_contract_version, template_slug: slug, template_version: '1.0.0', created_at: '2026-12-27T12:00:00Z', dev_customization: null }, { baseUrl: 'https://copper.example' });
  const home = String(files['index.html']);
  return { foot: home.slice(home.indexOf('<footer class="site"')), google: [...home.matchAll(/"sameAs":\s*\[([^\]]*)\]/g)].map((m) => m[1]).join() };
};
const words = Object.fromEntries(made.map(([label], i) => [keys[i], label.words]));   // the names on the boxes
for (const slug of slugs) {
  const on = await page(slug, all, true), off = await page(slug, all, false), none = await page(slug, {}, true);
  ok(`${slug}: every link stands in the footer by the name on its box, and Google is told of each`, keys.every((k) => on.foot.includes(`<a href="${all[k]}" rel="noopener">${words[k]}</a>`) && on.google.includes(all[k])), on.foot.slice(0, 900));
  ok(`${slug}: with the footer’s switch off only Google is told; with none, neither`, keys.every((k) => !off.foot.includes(all[k]) && off.google.includes(all[k])) && !none.foot.includes('social.example') && !/https/.test(none.google));
}
restoreClock();
console.log(`\n════ SOCIAL LINKS (item 1191): ${pass}/${pass + failed.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
Deno.exit(0);
