// ── Builder item 1243: a post drafted with help is kept as a draft, like one written by hand ──
//   deno run --allow-read --allow-env --allow-net tests/presence/drafted_post_1243_test.mjs
// "Keep this one" put the post in as published, dated that minute: its card said Live, offered to email it to
// the list, and the next publish took it along. It is a draft now, and nothing else in the draft is written.
// The one post that still comes in ready is a new site's own first one, before that site has ever been live.
// Real code on the stand-in database; every name is made up, and nothing leaves the machine.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-27T18:00:00Z');
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), U = uuid('3'), DRAFT = uuid('9'), OLD = uuid('5');
const db = installFakePostgrest();
const P = '../../supabase/functions/presence';
const E = await import(`${P}/writer/engine.ts`);
const { handleWriterAccept } = await import(`${P}/routes/writer.ts`);
const { serializeDraft } = await import(`${P}/lib/serializer.ts`);
const { getTemplate } = await import(`${P}/lib/render.ts`);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'j', requestId: 't' };
const LIVE = { id: SITE, client_id: 'client-a', status: 'live', last_published_at: '2026-12-20T18:00:00Z', template_slug: 'harbor', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const FRESH = { ...LIVE, status: 'draft', last_published_at: null };
const POST = { title: 'Winter hours', body_md: 'We open at nine all winter.', excerpt: 'New winter hours.' };
const world = (kind, payload, site = LIVE) => db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Example Lamps', tagline: '', description: 'We mend lamps.', story: '', service_area: 'Burbank, CA', phone: '', email: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_redirects: [], presence_reviews: [], presence_media: [], presence_content_library: [], presence_dev_customizations: [],
  presence_posts: [{ id: OLD, site_id: SITE, title: 'Open house', slug: 'open-house', body_md: 'Come in.', excerpt: '', status: 'published', published_at: '2026-12-19T18:00:00Z', created_at: '2026-12-19T18:00:00Z', updated_at: '2026-12-19T18:00:00Z', deleted_at: null, noindex: false }],
  presence_settings: [{ site_id: SITE, industry_key: 'plumber', category_order: [] }], presence_brand_profile: [],
  presence_snapshots: [], presence_change_events: [], presence_publishes: [],
  presence_ai_drafts: [{ id: DRAFT, site_id: SITE, status: 'proposed', kind, prompt_summary: 'Winter hours', options: [{ label: 'Warm', tone: 'warm', payload }], resolved_at: null }],
});
const kept = (title = POST.title) => db.tables.presence_posts.find((p) => p.title === title);
const goesOut = async (site = LIVE) => (await serializeDraft(SITE, getTemplate(site.template_slug, site.template_version).manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: new Date().toISOString() })).snapshot.content.posts.map((p) => p.title);

// ═══ A · a post kept from "Draft it with help" ═══
{
  world('post', { post: POST });
  const r = await handleWriterAccept(new Request('https://fn.test/x', { method: 'POST', body: '{"option":0}' }), LIVE, DRAFT, owner, {});
  const body = await r.json(), p = kept();
  ok('the post is kept, word for word', r.status === 200 && p?.body_md === POST.body_md && p?.excerpt === POST.excerpt && p?.slug === 'winter-hours', JSON.stringify(p));
  ok('it is a draft, with no day it went out', p?.status === 'draft' && !p?.published_at, JSON.stringify(p));
  ok('the next publish doesn’t take it along', JSON.stringify(await goesOut()) === '["Open house"]', JSON.stringify(await goesOut()));
  ok('the answer says where it is and that it waits', body.data?.note === 'It’s in your blog as a draft. Change anything you like, and publish it when it reads right.', body.data?.note);
  ok('keeping a post writes the post and nothing else of the draft', db.tables.presence_snapshots.length === 0 && !body.data?.safety_snapshot_id && db.tables.presence_posts.length === 2 && db.tables.presence_posts[0].updated_at === '2026-12-19T18:00:00Z', JSON.stringify(db.tables.presence_snapshots.length));
  ok('what happened is in the list of changes, as words a person kept from the writing help', db.tables.presence_change_events.some((e) => e.entity_type === 'post' && e.entity_id === p?.id && e.action === 'create' && e.provenance === 'ai_approved'), JSON.stringify(db.tables.presence_change_events));
  ok('the suggestion is done with', db.tables.presence_ai_drafts[0].status === 'accepted');
  const again = await handleWriterAccept(new Request('https://fn.test/x', { method: 'POST', body: '{"option":0}' }), LIVE, DRAFT, owner, {});
  ok('pressed again, there is still one', again.status === 404 && db.tables.presence_posts.length === 2);
}
{
  world('post', { post: { ...POST, title: 'Open house' } });
  await E.acceptDraft(LIVE, DRAFT, 0, null, owner);
  ok('a name the blog has already is numbered, and the post that has it stays as it is', kept('Open house')?.slug === 'open-house' && db.tables.presence_posts.some((p) => p.slug === 'open-house-2' && p.status === 'draft'), JSON.stringify(db.tables.presence_posts.map((p) => [p.slug, p.status])));
  world('post', { post: POST });
  await E.acceptDraft(LIVE, DRAFT, 0, { post: { ...POST, body_md: 'We open at ten.' } }, owner);
  ok('the words a person changed first are the ones kept', kept()?.body_md === 'We open at ten.' && kept()?.status === 'draft');
}
{
  world('post', { post: POST });
  db.failMethod.set('presence_posts', 'POST');
  const r = await handleWriterAccept(new Request('https://fn.test/x', { method: 'POST', body: '{"option":0}' }), LIVE, DRAFT, owner, {});
  db.failMethod.delete('presence_posts');
  ok('a post that didn’t save says so, and can be kept again', r.status === 502 && !kept() && db.tables.presence_ai_drafts[0].status === 'proposed' && db.tables.presence_ai_drafts[0].resolved_at === null);
  const once = await E.acceptDraft(LIVE, DRAFT, 0, null, owner);
  ok('…and then it is there once', once.ok && db.tables.presence_posts.filter((p) => p.title === POST.title).length === 1);
}

// ═══ B · a whole first draft ═══
const STARTER = { identity: { tagline: 'Old lamps, bright again' }, faqs: [{ question: 'Do you come to me?', answer: 'Yes, across Burbank.' }], post: POST };
{
  world('starter_site', STARTER, FRESH);
  const r = await E.acceptDraft(FRESH, DRAFT, 0, null, owner);
  ok('a new site’s own first post goes out with its first publish, as the new-site question asked', r.ok && kept()?.status === 'published' && (await goesOut(FRESH)).includes(POST.title), JSON.stringify(kept()));
  world('starter_site', STARTER);
  const l = await E.acceptDraft(LIVE, DRAFT, 0, null, owner);
  ok('on a site that is live already its post is a draft, and the rest lands as before', l.ok && kept()?.status === 'draft' && !kept()?.published_at && db.tables.presence_faqs.length === 1 && db.tables.presence_identity[0].tagline === STARTER.identity.tagline, JSON.stringify({ l, post: kept() }));
  ok('…with the draft from before set aside, as before', !!l.safety_snapshot_id);
  world('starter_site', STARTER);
  db.failMethod.set('presence_posts', 'POST');   // the old post is written back too, so this is a part-way stop either way
  const half = await E.acceptDraft(LIVE, DRAFT, 0, null, owner);
  db.failMethod.delete('presence_posts');
  ok('when only the rest lands, the answer says it stopped part-way', !half.ok && half.partial === true, JSON.stringify(half));
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
