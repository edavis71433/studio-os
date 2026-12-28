// "Building a client's site", the faults of Dec 21 2026 that need no browser (builder items 852, 740, 482, 739).
import { installFakePostgrest } from './fake_pgrst.mjs';
globalThis.Deno?.env?.set?.('SUPABASE_URL', 'http://fake.local');
globalThis.Deno?.env?.set?.('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
const db = installFakePostgrest();
const P = '../../supabase/functions/presence';
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, detail ? ` (${detail})` : ''); } };
const SID = '11111111-1111-4111-8111-111111111111';

// ── 852: two fonts added at the same time both stay ──
{
  const { saveOwnFont } = await import(`${P}/lib/own_fonts_store.ts`);
  const { normalizeOwnFonts } = await import(`${P}/lib/own_fonts.ts`);
  const woff2 = btoa(String.fromCharCode(...new TextEncoder().encode('wOF2'), ...new Uint8Array(60)));
  let put = [], gone = [];
  /** Files that all finish uploading at the same moment, so every save has read the list before any writes it. */
  const together = (n, meanwhile = () => {}) => { let open; const gate = new Promise((r) => { open = r; }); return { put: async (path) => { put.push(path); if (put.length >= n) { meanwhile(); open(); } await gate; return true; }, remove: async (paths) => { gone.push(...paths); return true; } }; };
  const font = (family, weight = '400') => ({ own_font: { family, weight, data: woff2, licence: true } });
  const start = (own_fonts = null, more = {}) => { put = []; gone = []; db.reset({ presence_settings: [{ site_id: SID, own_fonts, blocks: [], updated_at: '2026-12-21T18:00:00.000Z', ...more }] }); };
  const row = () => db.tables.presence_settings[0], kept = () => normalizeOwnFonts(row().own_fonts), names = () => kept().map((f) => f.family).sort().join(', ');

  start();
  let deps = together(2);
  let both = await Promise.all([saveOwnFont(SID, font('Acme Sans'), deps), saveOwnFont(SID, font('Second Face'), deps)]);
  ok('852: two fonts added at once: both say so, and both are there', both.every((a) => a.ok) && names() === 'Acme Sans, Second Face', names());
  ok('852: no file of theirs is thrown away', gone.length === 0 && kept().every((f) => put.includes(f.files['400'].path)), JSON.stringify(gone));

  start();
  deps = together(2);
  both = await Promise.all([saveOwnFont(SID, font('Acme Sans', '400'), deps), saveOwnFont(SID, font('Acme Sans', '700'), deps)]);
  ok('852: a family’s regular and bold added at once are one family with both', both.every((a) => a.ok) && kept().length === 1 && !!kept()[0].files['400'] && !!kept()[0].files['700'], JSON.stringify(kept()));

  start([{ id: 'aaaaaaaaaaaaaaaa', family: 'First Face', css: 'Own First Face', files: { 400: { path: `fonts/${SID}/11111111-2222-4333-8444-555555555555.woff2`, ext: 'woff2' } } }]);
  const had = kept().length;
  deps = together(2);
  both = await Promise.all([saveOwnFont(SID, font('Acme Sans'), deps), saveOwnFont(SID, font('Second Face'), deps)]);
  const no = both.find((a) => !a.ok);
  ok('852: with room for one more, one is added and the other is told the site is full', had === 1 && both.filter((a) => a.ok).length === 1 && no?.error === 'full' && kept().length === 2 && names().includes('First Face'), `${had} ${names()} ${JSON.stringify(no)}`);
  ok('852: the refused font’s file is taken away again', gone.length === 1 && put.includes(gone[0]) && !kept().some((f) => Object.values(f.files).some((x) => x.path === gone[0])), JSON.stringify(gone));

  start();
  deps = together(1, () => { Object.assign(row(), { blocks: [{ type: 'title', title: 'Typed meanwhile' }], updated_at: '2026-12-21T18:00:05.000Z' }); });
  const one = await saveOwnFont(SID, font('Acme Sans'), deps);
  ok('852: a section saved while the file uploads: the font lands, and so does the section', one.ok && names() === 'Acme Sans' && row().blocks[0]?.title === 'Typed meanwhile', JSON.stringify(row()));

  db.reset({ presence_settings: [] }); put = [];
  const fresh = await saveOwnFont(SID, font('Acme Sans'), together(1));
  ok('852: a site with no settings yet gets its first font', fresh.ok && names() === 'Acme Sans', JSON.stringify(fresh));

  // builder item 1239: the answer to a save was an error, or never came, and the save had landed. The font's file was
  // taken out then, with the site's list still naming it, so its words fell back to another font.
  const real = globalThis.fetch, FILE = `fonts/${SID}/11111111-2222-4333-8444-555555555555.woff2`;
  const FIRST = { id: 'aaaaaaaaaaaaaaaa', family: 'First Face', css: 'Own First Face', files: { 400: { path: FILE, ext: 'woff2' } } };
  const lose = async (body, { landed, status = 0, unread = false, fonts = null }) => {
    start(fonts); let lost = 0;
    globalThis.fetch = async (url, init = {}) => {
      const settings = String(url).includes('/rest/v1/presence_settings'), write = settings && (init.method || 'GET') !== 'GET';
      if (settings && !write && lost && unread) return new Response('{"message":"busy"}', { status: 503 });
      if (!write) return real(url, init);
      lost++;
      if (landed) await (await real(url, init)).body?.cancel();
      if (!status) throw new TypeError('connection closed before the answer');
      return new Response('{"message":"no"}', { status });
    };
    const r = await saveOwnFont(SID, body, together(1)).catch((e) => ({ threw: String(e) }));
    globalThis.fetch = real;
    return { r, names: names(), gone: gone.length, whole: kept().every((f) => !gone.includes(f.files['400'].path)) };
  };
  for (const [how, x] of [['an error', { status: 500 }], ['nothing', {}]]) {
    let a = await lose(font('Acme Sans'), { ...x, landed: true });
    ok(`1239: a font whose save landed and was answered with ${how} is added, and its file stays`, a.r.ok === true && a.names === 'Acme Sans' && a.gone === 0, JSON.stringify(a));
    a = await lose({ remove_own_font: FIRST.id }, { ...x, landed: true, fonts: [FIRST] });
    ok(`1239: a font whose removal landed and was answered with ${how} is gone, and its file with it`, a.r.ok === true && a.names === '' && a.gone === 1, JSON.stringify(a));
  }
  let a = await lose(font('Acme Sans'), { status: 400, landed: false });
  ok('1239: one that was refused is not there, and its file goes', a.r.error === 'write_failed' && a.names === '' && a.gone === 1, JSON.stringify(a));
  for (const [what, x] of [['no answer, and it isn’t there yet', { landed: false }], ['an error, and then no look at the list', { landed: true, status: 500, unread: true }]]) {
    a = await lose(font('Acme Sans'), x);
    ok(`1239: ${what}: it says that it can’t tell, and the file stays`, a.r.ok === false && a.r.error === 'cannot_tell' && a.r.message === 'We can’t tell whether that saved. Reload the page to see your fonts.' && a.gone === 0, JSON.stringify(a));
  }
}

// ── 482: "What you can book" on a new site's Book a visit page holds their own services, never the layout's words ──
{
  const { bookingPageBlocks } = await import(`${P}/lib/new_site_answers.ts`);
  const { layoutLineIn } = await import(`${P}/lib/sample_words_check.ts`);
  const cardsOf = (blocks) => blocks.find((b) => b.type === 'cards')?.cards ?? null;
  const same = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a));
  same('482: services just typed go by their names, with no line telling the owner what to write', cardsOf(bookingPageBlocks(['Leak repair', 'Water heaters'])), [{ heading: 'Leak repair' }, { heading: 'Water heaters' }]);
  same('482: a booking service that is switched on says its own length and price; one still switched off, its name alone', cardsOf(bookingPageBlocks([
    { name: 'Lawn care', duration_min: 90, price_cents: 8950, active: true }, { name: 'Hedge trimming', duration_min: 45, price_cents: null, active: true }, { name: 'Planting', duration_min: 60, price_cents: 5000, active: false },
  ])), [{ heading: 'Lawn care', text: '1 hour 30 minutes · $89.50' }, { heading: 'Hedge trimming', text: '45 minutes' }, { heading: 'Planting' }]);
  for (const [what, blocks] of [['nothing typed', bookingPageBlocks([])], ['nothing typed, for one that goes to its customers', bookingPageBlocks(['  '], { goesOut: true })]]) {
    ok(`482: ${what}: the section is left out, and the rest of the page stays`, cardsOf(blocks) === null && blocks.map((b) => b.type).join() === 'title,booking,accordion', blocks.map((b) => b.type).join());
  }
  ok('482: no card holds a layout’s own line', !layoutLineIn(cardsOf(bookingPageBlocks(['Leak repair']))) && layoutLineIn({ text: 'How long it takes, and the price.' }) !== '');
}

// ── 739: the ticked blog always gets its first post, and only the services the owner typed land ──
{
  const F = await import(`${P}/agency/first_draft.ts`), EN = await import(`${P}/writer/engine.ts`);
  const facts = { industry: 'plumber', offerings: [], voice: {} };
  const TYPED = ['Leak repair', 'Water heaters', 'Drain cleaning'];
  const ask = (o) => F.cleanAsk({ services: TYPED, town: 'Burbank, CA', blog: true, ...o });

  // six first drafts in a row landed with no post: the writer wasn't told what a post's parts are called, and one under other names was dropped
  for (const [what, post] of [['body', { title: 'Welcome', body: 'We are open.' }], ['content', { title: 'Welcome', content: 'We are open.' }]]) {
    ok(`739: a post whose words come as "${what}" is kept`, EN.sanitizePayload({ post }, 'starter_site', facts).post?.body_md === 'We are open.');
  }
  db.reset({ presence_identity: [{ site_id: SID, business_name: 'Ridge Plumbing' }], presence_settings: [{ site_id: SID, industry_key: 'plumber' }] });
  let asked = '';
  await EN.generateDraft({ id: SID, template_slug: 'business-classic', template_version: '1.0.0' }, F.starterRequest(ask({}), 'plumber', 'Ridge Plumbing'), async (_s, user) => { asked = user; return { ok: false, text: '', model: 'm', error: 'stop' }; });
  ok('739: the writer is told the parts of a post, a question and a service', /payload\.post[^.]*title, body_md/.test(asked) && /payload\.faqs[^.]*question, answer/.test(asked) && /payload\.offerings_new[^.]*name/.test(asked), asked.slice(asked.indexOf('Fill:'), asked.indexOf('Fill:') + 420));

  const none = { identity: { description: 'x' } };
  const own = F.draftEdits(none, ask({ different: 'We answer the phone ourselves' }), 'Ridge Plumbing');
  ok('739: ticked, and the writer sent no post: a short welcome from their own answers', /Ridge Plumbing/.test(own?.post?.body_md || '') && /Leak repair, Water heaters and Drain cleaning in Burbank, CA/.test(own.post.body_md) && /We answer the phone ourselves\./.test(own.post.body_md) && !!own.post.title, JSON.stringify(own?.post));
  const town = F.draftEdits(none, ask({ services: [] }), 'Ridge Plumbing');
  ok('739: a site with only its town typed gets one too', /We’re in Burbank, CA\./.test(town?.post?.body_md || ''), JSON.stringify(town?.post));
  ok('739: the writer’s own post stays as written', F.draftEdits({ ...none, post: { title: 'Hello', body_md: 'We are open.' } }, ask({}), 'Ridge Plumbing') === null);
  ok('739: with the blog not ticked, no post is made up', !F.draftEdits({ ...none, post: { title: 'Hello', body_md: 'Hi' } }, ask({ blog: false }), 'Ridge Plumbing').post && F.draftEdits(none, ask({ blog: false }), 'Ridge Plumbing') === null);

  const drafted = [{ name: 'leak repair', category: 'Services', description: 'Drips fixed.' }, { name: 'Water heater installation', category: 'Services', description: 'New tanks fitted.' }, { name: 'Drain cleaning.', category: 'Services', description: 'Clogs cleared.' }, { name: 'Emergency call-outs', category: 'Services', description: 'Day or night.' }];
  const edits = F.draftEdits({ offerings_new: drafted }, ask({ blog: false }), 'Ridge Plumbing');
  const got = (edits?.offerings_new || []).map((o) => `${o.name}: ${o.description}`).join(' | ');
  ok('739: each line lands on the service as the owner typed it, and a service they didn’t type is left out', got === 'Leak repair: Drips fixed. | Water heaters: New tanks fitted. | Drain cleaning: Clogs cleared.', got);
  ok('739: with no service typed, none is added', !F.draftEdits({ identity: { description: 'x' }, offerings_new: drafted }, ask({ services: [], blog: false }), 'Ridge Plumbing').offerings_new.length);
  const pair = F.draftEdits({ offerings_new: [{ name: 'Water heater repair', description: 'Repairs.' }, { name: 'Water heaters', description: 'All of it.' }] }, ask({ services: ['Heater repair', 'Water heaters'], blog: false }), 'R');
  ok('739: two services alike each get their own line', pair.offerings_new.map((o) => `${o.name}: ${o.description}`).join(' | ') === 'Heater repair: Repairs. | Water heaters: All of it.', JSON.stringify(pair.offerings_new));
  // names in any alphabet, and two that differ only by their signs
  const other = ['理髪', 'カラー VIP', '理髪 VIP', 'Uñas', 'C++ lessons', 'C# lessons'];
  const theirs = F.onlyTheirServices(other, [...other].reverse().map((name) => ({ name, description: name })));
  ok('739: a name in another alphabet, or told apart by its signs, keeps its own line', theirs.map((o) => o.name).join() === other.join() && theirs.every((o) => o.name === o.description), JSON.stringify(theirs));
  const signs = EN.composeMerged({ identity: {}, offerings: other.map((name, i) => ({ id: `s${i}`, name, category: 'Services', description: '', price_text: '', sort_order: i + 1 })), faqs: [], posts: [] }, { offerings_new: other.map((name) => ({ name, category: 'Services', description: name })) }, null).offerings;
  ok('739: and each lands on its own service on the site', signs.length === other.length && signs.every((o) => o.description === o.name), JSON.stringify(signs.map((o) => [o.name, o.description])));
  const site = { identity: {}, offerings: TYPED.map((name, i) => ({ id: `o${i}`, name, category: 'Services', description: '', price_text: '', sort_order: i + 1 })), faqs: [], posts: [] };
  const merged = EN.composeMerged(site, { offerings_new: [{ name: 'Drain  cleaning.', category: 'Services', description: 'Clogs cleared.' }] }, null);
  ok('739: a drafted name that differs only by a full stop or a space is the same service', merged.offerings.length === 3 && merged.offerings[2].description === 'Clogs cleared.', String(merged.offerings.length));
}

// ── 596: one file's own answer says whose it is, as the list does, so its panel doesn't offer the studio's own website ──
{
  const { handleAssetDetail, handleAssetsList } = await import(`${P}/routes/assets.ts`);
  const uuid = (n) => `59600000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const site = { id: SID, client_id: uuid(1), status: 'live', edition: 'studio_os', template_slug: 'business-classic', template_version: '1.0.0' };
  const file = (n) => ({ id: uuid(n), site_id: SID, storage_path: `x/${n}.jpg`, mime: 'image/jpeg', bytes: 100, alt_text: `File ${n}`, metadata: {}, collection: null, asset_status: 'approved', deleted_at: null, created_at: '2026-12-01T00:00:00Z' });
  db.reset({
    presence_media: [file(10), file(11)], clients: [{ id: uuid(2), name: 'Maple Lane' }],
    presence_deliverables: [{ id: uuid(20), site_id: SID, media_id: uuid(10), project_id: uuid(30), title: 'Lawn photo', created_at: '2026-12-01T00:00:00Z', deleted_at: null }],
    presence_service_links: [{ id: uuid(40), agency_site_id: SID, project_id: uuid(30), customer_client_id: uuid(2), status: 'ended' }],
  });
  const was = console.error; console.error = () => {};
  const one = async (n) => (await (await handleAssetDetail(site, uuid(n), {})).json()).data?.asset || {};
  const theirs = await one(10), own = await one(11);
  const listed = (await (await handleAssetsList(new Request('http://fn.local/assets'), site, {})).json()).data?.assets?.find((a) => a.id === uuid(10)) || {};
  console.error = was;
  ok('596: a client’s photo says whose it is when it is opened, as it does in the list', theirs.client_id === uuid(2) && theirs.client_name === 'Maple Lane' && listed.client_id === theirs.client_id, JSON.stringify([theirs.client_id, theirs.client_name, listed.client_id]));
  ok('596: the studio’s own photo names no client', !!own.id && !own.client_id && !own.client_name, JSON.stringify(own));
}

console.log(`\nfirst_site_fixes: ${pass} passed, ${fail} failed`);
if (fail) { globalThis.Deno ? Deno.exit(1) : process.exit(1); }
