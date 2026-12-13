// ── The sixth full review (Dec 13 2026), round eight: a "$" in words put into a page ─────────────
//   deno run --allow-read --allow-env tests/presence/dollar_slips_dec_13_test.mjs
//
// A page is put together with html.replace(mark, words + mark). When the second part is a string,
// JavaScript reads "$$", "$&", "$'" and "$1" in it as commands: "$$" becomes one "$", "$&" the mark
// itself, "$'" the rest of the page. So owner-typed words came out wrong on live pages:
//   L09 #6: a price of $10 to $19 or $100 and up broke the booking data block written into the page;
//   L08 #5: the developer's HTML block ("$$$" drawn as "$$", "$' 20" pasting the page's end into it);
//   L07 #5: a pop-up's words, the preview banner's business name.
// The same habit was in the page's other injectors; each now hands replace() a function.
const P = '../../supabase/functions/presence';
const { withBookingData, injectSender } = await import(`${P}/lib/site_send.ts`);
const { injectDevLayer, devLayerFragments } = await import(`${P}/lib/render.ts`);
const { injectPopup } = await import(`${P}/lib/popup.ts`);
const { injectPreviewBadge } = await import(`${P}/lib/preview_env.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { validateBlocks, resolveBlockMedia, renderSiteBlocks } = await import(`${P}/lib/site_blocks.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const PAGE = '<!DOCTYPE html><html><head><title>x</title></head><body><main><section class="block"><h1>Hi</h1></section></main><footer>f</footer></body></html>';

// ═══ L09 #6 · the booking data block ═══
{
  const data = { enabled: true, intro: 'Book a time', timezone: 'America/Los_Angeles', types: [
    { id: 't1', name: 'Color', price_text: '$120', deposit_text: '$15 deposit to book' },
    { id: 't2', name: 'Cut', price_text: '$85' },
  ] };
  const out = withBookingData('<main><div class="booking-widget" data-book="https://x.test/book/s1"><div class="bk-stage"></div></div></main>', data);
  const block = /<script type="application\/json" class="bk-data">([\s\S]*?)<\/script>/.exec(out);
  let parsed = null; try { parsed = block && JSON.parse(block[1]); } catch { parsed = null; }
  ok('L09 #6: prices of "$120" and "$15 deposit to book" leave the booking data whole, as written', JSON.stringify(parsed) === JSON.stringify(data), block ? block[1].slice(0, 160) : 'no block');
  ok('…and the widget’s own tag is there once', (out.match(/<div class="booking-widget"/g) || []).length === 1);
}

// ═══ the phone and email on <body>, beside the page's sender ═══
{
  const out = injectSender({ 'contact/index.html': PAGE.replace('<h1>Hi</h1>', '<form action="https://x.test/forms/s1/submit"></form>') }, { identity: { phone: '818 555 0100 $$ ask for Jo', email: 'hello@example.com' } }, { formEndpoint: 'https://x.test/forms/s1/submit' })['contact/index.html'];
  ok('a "$$" in the phone stays "$$" on the page', out.includes('data-reach-tel="818 555 0100 $$ ask for Jo"'), /data-reach-tel="[^"]*"/.exec(out)?.[0]);
}

// ═══ L08 #5 · the developer's HTML block and style ═══
{
  const dev = { custom_html: "<p>Price range: $$$ (most plates $' 20)</p>", custom_css: '.menu::after{content:"from $& up"}', theme_tokens: {} };
  const { style, block } = devLayerFragments(dev);
  const out = injectDevLayer({ 'index.html': PAGE }, dev)['index.html'];
  ok('L08 #5: the developer’s HTML block goes in exactly as it was cleaned: "$$$" stays three', !!block && out.includes(block) && block.includes('$$$'), out.slice(out.indexOf('presence-dev-block') - 12, out.indexOf('presence-dev-block') + 120));
  ok('…"$\'" pastes no part of the page into it', !/presence-dev-block[\s\S]*<\/body><\/html>[\s\S]*<\/main>/.test(out) && (out.match(/<\/html>/g) || []).length === 1);
  ok('…and the style is as written, "$&" and all', !!style && out.includes(style) && out.includes('from $& up'));
}

// ═══ review of PR 699 · custom CSS holding "$`" and "$'", and the words in emails ═══
{
  const dev = { custom_css: '.menu::after{content:"$`"}.hours::after{content:"$\'"}', theme_tokens: {} };
  const { style } = devLayerFragments(dev);
  const out = injectDevLayer({ 'index.html': PAGE }, dev)['index.html'];
  ok('custom CSS with "$`" and "$\'" goes in as written: nothing of the page before or after is pasted in', !!style && out.includes(style) && style.includes('$`') && style.includes("$'") && (out.match(/<head>/g) || []).length === 1 && (out.match(/<\/html>/g) || []).length === 1);
  const { renderMergeTokens } = await import(`${P}/lib/broadcast.ts`);
  ok('an update’s {{business_name}} keeps "Cash $$ Pawn" as typed', renderMergeTokens('News from {{business_name}}, {{first_name}}.', { businessName: 'Cash $$ Pawn', firstName: 'Jo $& Al' }) === 'News from Cash $$ Pawn, Jo $& Al.', renderMergeTokens('News from {{business_name}}, {{first_name}}.', { businessName: 'Cash $$ Pawn', firstName: 'Jo $& Al' }));
  const { accessEmail } = await import(`${P}/lib/domain_access.ts`);
  const mail = accessEmail({ domain: 'cashpawn.example', company: 'GoDaddy', invite: 'studio@example.com', studio: 'Cash $$ Studio' });
  ok('the domain access email keeps a studio named "Cash $$ Studio" as typed', mail.text.includes('Cash $$ Studio') && !/Cash \$ Studio/.test(mail.text), mail.text.slice(0, 160));
}

// ═══ L07 #5 · a pop-up's words, and the preview banner's name ═══
{
  const content = { settings: { popup: { on: true, heading: 'Save $$$ this week', text: "Prices from $' 20, and $& more", pages: 'home' } } };
  const out = injectPopup({ 'index.html': PAGE }, content, { formEndpoint: 'https://x.test/forms/s1/submit' })['index.html'];
  ok('L07 #5: a pop-up headed "Save $$$ this week" says so', out.includes('Save $$$ this week'), /Save \$+ this week/.exec(out)?.[0]);
  ok('…and its words keep "$\'" and "$&" as typed', out.includes('Prices from $&#39; 20, and $&amp; more') && (out.match(/<\/body>/g) || []).length === 1, (/Prices from[^<]*/.exec(out) || [''])[0]);
  const badge = injectPreviewBadge(PAGE, 'Cash $$ Pawn');
  ok('L07 #5: the preview banner names "Cash $$ Pawn"', badge.includes('Preview of Cash $$ Pawn'), (/Preview of [^—]*/.exec(badge) || [''])[0]);
}

// ═══ a gallery's Follow button keeps an address with "$&" in it ═══
{
  const pic = () => ({ alt: 'A cake', variants: { w400: '/img/c-400.webp' }, width: 400, height: 300 });
  const blocks = validateBlocks([{ type: 'gallery', title: 'From our Instagram', image_ids: ['00000000-0000-4000-8000-000000001301'], follow: 'https://www.instagram.com/explore/tags/cakes$&more/' }]);
  const out = renderSiteBlocks(resolveBlockMedia(blocks, pic), { esc, attr, safeHref }).map((r) => r.html).join('');
  ok('the Follow link’s address is drawn as typed, once', out.includes('href="https://www.instagram.com/explore/tags/cakes$&amp;more/"') && (out.match(/<\/section>/g) || []).length === 1, (/<p class="gal-follow">[\s\S]*$/.exec(out) || [''])[0].slice(0, 200));
}

const fails = results.filter((r) => !r.p);
console.log(`\n════ "$" IN WORDS PUT INTO A PAGE (review Dec 13): ${results.length - fails.length}/${results.length} PASSED ════`);
if (fails.length) { for (const f of fails) console.log(' FAIL:', f.n); Deno.exit(1); }
