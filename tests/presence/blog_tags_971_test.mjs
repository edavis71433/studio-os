// Builder item 971: on a published blog, pressing a tag shows the posts that have it, two words or one.
//   deno run --allow-read --allow-env tests/presence/blog_tags_971_test.mjs
// A post's tags were written into the page with spaces between them and read back split at every
// space, so "live music" was looked for among "live" and "music": every post went, without a word.
// Every design's Updates page is drawn by the real renderer and its own script is run over the tag
// row and the posts (tests/e2e/visitor-words-971.spec.ts presses the same in a real browser). Pure.
import { fullFixture, TEMPLATES } from './full_fixture.mjs';
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
const { normalizeTags } = await import('../../supabase/functions/presence/lib/search_index.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${note && !c ? `  (${note})` : ''}`); };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)}, not ${JSON.stringify(b)}`);

// ── the drawn page, as far as its own tag script looks: the row of tags and the posts ──
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const node = (tag, words) => {
  const a = Object.fromEntries([...tag.matchAll(/ ([\w-]+)(?:="([^"]*)")?/g)].map((m) => [m[1], unesc(m[2] ?? '')]));
  return { words, hidden: 'hidden' in a, getAttribute: (k) => a[k] ?? null, setAttribute: (k, v) => { a[k] = String(v); }, classList: { toggle: () => {} }, closest() { return this; } };
};
function openPage(html) {
  const row = html.match(/<div class="tagbar"[^>]*>([\s\S]*?)<\/div>/);
  const chips = [...(row?.[1] || '').matchAll(/(<button[^>]*>)([\s\S]*?)<\/button>/g)].map((m) => node(m[1], unesc(m[2])));
  const posts = [...html.matchAll(/(<article[^>]*>)[\s\S]*?<h2>(?:<a[^>]*>)?([\s\S]*?)<\//g)].map((m) => node(m[1], unesc(m[2])));
  let press = null;
  const bar = { ...node(row?.[0].match(/^<div[^>]*>/)[0] || '<div>', ''), querySelectorAll: () => chips, addEventListener: (_kind, f) => { press = f; } };
  const document = { querySelector: () => bar, querySelectorAll: () => posts };
  for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) if (js.includes('.tagbar')) new Function('document', js)(document);
  return { chips, bar, shown: (words) => { const target = chips.find((c) => c.words === words); if (target) press({ target }); return posts.filter((p) => !p.hidden).map((p) => p.words); }, pressed: () => chips.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.words) };
}

// ── one blog, in every design: six posts, two of them about live music ──
const POSTS = [
  ['Friday jazz on the patio', ['live music', 'events']],
  ['The new winter menu', ['menu', 'food & drink']],
  ['A quartet for New Year', ['live music', 'new year']],
  ['Bread, every morning', ['gluten-free']],
  ['Live from the kitchen', ['live']],
  ['We are hiring', []],
];
const WITH = (tag) => POSTS.filter(([, tags]) => tags.includes(tag)).map(([t]) => t);
for (const slug of TEMPLATES) {
  const fx = fullFixture(slug), like = fx.content.posts[0];
  fx.content.posts = POSTS.map(([title, tags], i) => ({ ...like, id: `00000000-0000-4000-8000-00000000097${i}`, title, slug: `post-${i}`, tags, published_at: `2026-06-0${9 - i}T10:00:00Z` }));
  const page = openPage(String((await renderSnapshot(fx, { baseUrl: 'https://vermilionandvine.example' }))['updates/index.html'] || ''));
  ok(`${slug}: the row of tags is there, and shown once the page's script runs`, page.chips.length === 8 && page.bar.hidden === false, page.chips.map((c) => c.words).join(', '));
  eq(`${slug}: a tag of two words shows its posts`, page.shown('live music'), WITH('live music'));
  eq(`${slug}: …and is the one marked as pressed`, page.pressed(), ['live music']);
  ok(`${slug}: every tag shows its own posts and no others`, ['events', 'food & drink', 'gluten-free', 'live', 'menu', 'new year'].every((t) => JSON.stringify(page.shown(t)) === JSON.stringify(WITH(t))), ['events', 'food & drink', 'gluten-free', 'live', 'menu', 'new year'].map((t) => `${t}: ${page.shown(t).join(', ') || 'nothing'}`).join(' / '));
  eq(`${slug}: the first button brings every post back`, page.shown('All tags'), POSTS.map(([t]) => t));
  ok(`${slug}: …and isn't called the same as the first of the categories, right above it`, page.chips[0].words === 'All tags');
}

// ── the mark between a post's tags is one no tag can hold ──
eq('a tag typed with the mark in it never keeps the mark', normalizeTags(['live|music', 'a | b']), ['live music', 'a b']);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
