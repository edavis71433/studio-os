// ── A post, and any written text on the site, may link to the site's own pages (builder item 850) ──
//   deno run --allow-read --allow-env tests/presence/own_links_850_test.mjs
// Live on Dec 21 the AI writer's "You can book a visit" came out as plain words: a link had to be https, mailto or
// tel. A path with exactly one slash first is kept on a page now. Nothing that could leave the site by a trick, or run
// code, is; and an email, where such a link would lead nowhere, still shows the words alone.
const M = await import('../../supabase/functions/presence/lib/markdown.ts');
const { renderPostBody } = await import('../../supabase/functions/presence/lib/blog.ts');
const { buildEmailHtml } = await import('../../supabase/functions/presence/lib/broadcast.ts');
const { validateBlocks, renderSiteBlocks } = await import('../../supabase/functions/presence/lib/site_blocks.ts');
let pass = 0, fail = 0; const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const line = 'You can [book a visit](/book/) any day.';
const post = (md) => renderPostBody(md, {}, () => '');
ok('a post links to the booking page', post(line).includes('<a href="/book/" rel="noopener">book a visit</a>'), post(line));
const text = renderSiteBlocks(validateBlocks([{ type: 'richtext', title: 'Hello', body: line }]), { esc: M.esc, attr: M.attr, safeHref: M.safeHref })[0].html;
ok('…and so does a text section', text.includes('<a href="/book/" rel="noopener">book a visit</a>'), text.slice(0, 300));
for (const p of ['/', '/menu/', '/contact/#map', '/blog/spring-hours/', '/menu/?day=mon&x=1', '/files/menu.pdf']) ok(`kept: ${p}`, post(`[go](${p})`).includes(`href="${M.attr(p)}"`), post(`[go](${p})`));
for (const [why, u] of [['two slashes: another site', '//evil.example/'], ['three', '///evil.example'], ['a backslash after the slash', '/\\evil.example'], ['a backslash further on', '/a\\b'], ['a scheme that runs code', 'javascript:alert(1)'], ['data', 'data:text/html,x'], ['a bare name', 'evil.example'], ['a relative path', 'book/'], ['up a folder', '../book/']])
  ok(`refused, words kept: ${why}`, !/<a /.test(post(`[go](${u})`)) && post(`[go](${u})`).includes('go'), post(`[go](${u})`));
// a browser drops a tab or a line break inside an address, which could put two slashes together
for (const u of ['/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '/\u0000/evil.example', '/a\u007fb', '/\u0085x', '/a b', '/\u2028x', '', 'x', null, undefined]) ok(`the rule refuses ${JSON.stringify(u)}`, M.ownPath?.(u) === null, String(M.ownPath?.(u)));
ok('each kept path opens on the same site, as a browser reads it', ['/', '/menu/', '/..//evil.example', '/%5Cevil.example', '/%2Fevil.example', '/@evil.example', '/:80/'].filter((u) => M.ownPath?.(u)).every((u) => new URL(u, 'https://site.example/blog/x/').host === 'site.example'));
const mail = buildEmailHtml(line, { firstName: '', bookingUrl: '' });
ok('an email shows the words alone: the link would lead nowhere there', mail.includes('book a visit') && !/<a /.test(mail), mail);
ok('…and its full web links still work', buildEmailHtml('See [the menu](https://site.example/menu/).', {}).includes('href="https://site.example/menu/"'));
ok('the rule for buttons, forms and the pop-up is as it was', M.safeHref('/book/') === null && M.safeHref('//x') === null && M.safeHref('https://a.example/') === 'https://a.example/');
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
