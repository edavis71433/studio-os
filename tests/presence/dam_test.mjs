// ── Phase DAM: Studio Asset Library pure cores ───────────────────────────────
// Policy-based approval, lifecycle, duplicate detection, usage, safe delete,
// health, collections/tags, and the on-demand library search — all over the
// EXISTING presence_media rows. No new store.
//   deno run --allow-read --allow-env tests/presence/dam_test.mjs
import {
  assetApprovalPolicy, assetAvailable, nextAssetStatus, detectDuplicates, dupKey,
  usageMap, canDelete, assetHealth, collectionsOf, searchAssets, isClientUpload,
  displayName, clientsByMedia,
} from '../../supabase/functions/presence/lib/dam.ts';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };

const A = (id, o = {}) => ({ id, storage_path: `p/${id}.webp`, alt_text: o.alt ?? 'a clear description', width: o.w ?? 800, height: o.h ?? 600, bytes: o.bytes ?? 100000, mime: o.mime ?? 'image/webp', tags: o.tags ?? [], collection: o.collection ?? '', metadata: o.metadata ?? {}, content_hash: o.hash ?? '', brand: o.brand ?? false, asset_status: o.status ?? 'approved' });

// ═══ DAM-15: policy-based approval ═══
{
  ok('solo owner → immediate', assetApprovalPolicy({}) === 'immediate');
  ok('agency → optional', assetApprovalPolicy({ isAgency: true }) === 'optional');
  ok('enterprise/team → required', assetApprovalPolicy({ isEnterprise: true }) === 'required');
  ok('immediate: any non-archived asset is usable (no friction)', assetAvailable('draft', 'immediate') && assetAvailable('approved', 'immediate') && !assetAvailable('archived', 'immediate'));
  ok('required: only approved/published are usable', !assetAvailable('draft', 'required') && !assetAvailable('pending', 'required') && assetAvailable('approved', 'required') && assetAvailable('published', 'required'));
  ok('optional: pending held back, drafts still fine', assetAvailable('draft', 'optional') && !assetAvailable('pending', 'optional'));
}

// ═══ lifecycle transitions ═══
{
  ok('draft→pending on submit', nextAssetStatus('draft', 'submit', 'required') === 'pending');
  ok('pending→approved on approve', nextAssetStatus('pending', 'approve', 'required') === 'approved');
  ok('immediate policy lets owner approve a draft directly', nextAssetStatus('draft', 'approve', 'immediate') === 'approved' && nextAssetStatus('draft', 'approve', 'required') === null);
  ok('approved→published; anything→archived; archived→restore', nextAssetStatus('approved', 'publish', 'required') === 'published' && nextAssetStatus('approved', 'archive', 'required') === 'archived' && nextAssetStatus('archived', 'restore', 'required') === 'approved');
  ok('illegal transitions return null', nextAssetStatus('published', 'submit', 'required') === null && nextAssetStatus('draft', 'publish', 'required') === null);
}

// ═══ DAM-8: duplicate detection ═══
{
  const assets = [A('1', { hash: 'abc' }), A('2', { hash: 'abc' }), A('3', { hash: 'xyz' }), A('4', { bytes: 5000, w: 100, h: 100 }), A('5', { bytes: 5000, w: 100, h: 100 })];
  const dups = detectDuplicates(assets);
  ok('groups identical content hashes', dups.some((d) => d.key === 'h:abc' && d.ids.length === 2));
  ok('size/dimension heuristic catches hash-less duplicates', dups.some((d) => d.ids.includes('4') && d.ids.includes('5')));
  ok('unique assets are not flagged', !dups.some((d) => d.ids.includes('3')));
  ok('dupKey prefers hash over size heuristic', dupKey(A('x', { hash: 'q', bytes: 1, w: 2, h: 3 })) === 'h:q');
}

// ═══ DAM-11/12: usage + safe delete ═══
{
  const assets = [A('1'), A('2'), A('3')];
  const usage = usageMap(assets, ['1', '3']);
  ok('usage marks referenced assets', usage['1'] === true && usage['2'] === false && usage['3'] === true);
  ok('safe delete refuses an in-use asset', !canDelete(A('1'), true).ok && canDelete(A('1'), true).reason === 'in_use');
  ok('safe delete allows an unused asset', canDelete(A('2'), false).ok);
}

// ═══ DAM-13: asset health ═══
{
  const assets = [A('1', { alt: 'ok description', bytes: 100 }), A('2', { alt: 'x' }), A('3', { bytes: 4000000 }), A('4', { hash: 'd' }), A('5', { hash: 'd' }), A('6', { status: 'pending' }), A('7', { bytes: 4000000, mime: 'application/pdf' }), A('8', { bytes: 4000000 })];
  const findings = assetHealth(assets, ['1', '6', '7', '8']);
  ok('flags missing/short alt text', findings.some((f) => f.asset_id === '2' && f.kind === 'missing_alt'));
  ok('flags unused assets (never the used ones)', findings.some((f) => f.asset_id === '3' && f.kind === 'unused') && !findings.some((f) => f.asset_id === '1' && f.kind === 'unused'));
  ok('flags oversized files', findings.some((f) => f.asset_id === '7' && f.kind === 'oversized'));
  ok('…but never a photo, which goes out as small copies however big it was uploaded (builder item 912)', !findings.some((f) => ['3', '8'].includes(f.asset_id) && f.kind === 'oversized'));
  ok('flags duplicates (all but the first of a group)', findings.some((f) => f.asset_id === '5' && f.kind === 'duplicate') && !findings.some((f) => f.asset_id === '4' && f.kind === 'duplicate'));
  ok('flags in-use-but-unapproved', findings.some((f) => f.asset_id === '6' && f.kind === 'used_unapproved'));
  ok('health is plain findings, never a numeric score', !findings.some((f) => /\b\d+\s*(\/|%|score|points)/i.test(JSON.stringify(f))));
}

// ═══ DAM-3/4: collections + tags ═══
{
  const assets = [A('1', { collection: 'Team', tags: ['people', 'office'] }), A('2', { collection: 'Team', tags: ['People'] }), A('3', { collection: 'Food', tags: ['dish'] })];
  ok('collections rolled up with counts', collectionsOf(assets).find((c) => c.name === 'Team').count === 2);
}

// ═══ DAM-1/2/6: library search (on-demand, ranked) ═══
{
  const assets = [
    A('1', { alt: 'the founder at the counter', tags: ['team', 'people'], collection: 'Team' }),
    A('2', { alt: 'a plated dinner', tags: ['food'], collection: 'Menu', metadata: { caption: 'the special' } }),
    A('3', { alt: 'empty', tags: ['team'], status: 'archived' }),
  ];
  ok('archived hidden by default; shown when asked', searchAssets(assets, {}).length === 2 && searchAssets(assets, { status: 'archived' }).length === 1);
  ok('filter by collection', searchAssets(assets, { collection: 'Menu' }).map((a) => a.id).join() === '2');
  ok('filter by tag (case-insensitive)', searchAssets(assets, { tag: 'TEAM' }).map((a) => a.id).sort().join() === '1');
  ok('keyword search ranks exact tag hits above text hits', searchAssets(assets, { q: 'team' })[0].id === '1');
  ok('keyword search reaches metadata + alt text', searchAssets(assets, { q: 'special' }).map((a) => a.id).join() === '2' && searchAssets(assets, { q: 'founder' }).map((a) => a.id).join() === '1');
  ok('no matches → empty (honest)', searchAssets(assets, { q: 'zzz nothing' }).length === 0);
}

// ═══ client-upload provenance (the studio roster's "by client" chip) ═══
// The client door stamps the MEDIA row's metadata (client_upload=true + the human
// note); a studio upload carries no marker. These pin the detection BOTH ways.
{
  const clientRow = A('c1', { metadata: { client_upload: true, note: 'Uploaded by the client.' } });   // exactly what client_delivery.ts stamps
  const noteOnly = A('c2', { metadata: { note: 'Uploaded by the client.' } });                          // older stamp shape — note only
  const studioRow = A('s1');                                                                            // studio upload: no marker
  const studioNote = A('s2', { metadata: { note: 'Uploaded by me for the client meeting' } });          // a studio-written note must not false-positive
  ok('a client-uploaded media row carries the marker (boolean + note stamp)', isClientUpload(clientRow) === true);
  ok('the note prefix alone is enough (deploy-order tolerant)', isClientUpload(noteOnly) === true);
  ok('a studio-uploaded row carries NO marker', isClientUpload(studioRow) === false && isClientUpload(studioNote) === false);
  ok('metadata-less rows never throw', isClientUpload({ ...A('s3'), metadata: null }) === false);
}

// ═══ Files: the NAME a file shows (the "8 rows all called Photo" bug) ═══
// createUpload names the storage OBJECT '<siteId>/<uuid>.<ext>', so the storage
// basename rung is deliberately blanked by the uuid strip — which left the kind
// label ('Photo') as the only name an image ever got. But the REAL filename was
// captured all along: every door writes it to alt_text. displayName reads it —
// but ONLY for a caller that opts in (fromAltText), because a filename routinely
// carries a client's name and an agency site pools every client's uploads.
{
  const OP = { fromAltText: true };   // what routes/assets.ts (operator-only) passes
  const N = (o) => displayName({ id: 'x', storage_path: 'site-uuid/6f1c2b7a-9e44-4a01-9f2b-7c1d8e2a3b55.webp', mime: 'image/webp', ...o }, OP);
  ok('an image whose only name is its alt_text shows THAT, never the literal "Photo"',
    N({ alt_text: 'storefront-at-dusk' }) === 'storefront-at-dusk');
  ok('a renamed file still wins: metadata.title outranks alt_text',
    N({ alt_text: 'storefront-at-dusk', metadata: { title: 'Hero image' } }) === 'Hero image');
  ok('the literal "Photo" in alt_text is NOT taken as a name — it is files.html\'s own upload fallback, and a readable storage basename beats it',
    displayName({ id: 'x', storage_path: 'site/brochure-final.webp', mime: 'image/webp', alt_text: 'Photo' }, OP) === 'brochure-final');
  ok('a nameless image still falls back to the kind label (nothing is ever blank)',
    N({ alt_text: '' }) === 'Photo' && N({ alt_text: '   ' }) === 'Photo');
  ok('alt_text ranks ABOVE the storage basename — it is the filename the browser sent, the object name is a uuid',
    displayName({ id: 'x', storage_path: 'site/6f1c2b7a-9e44-4a01-9f2b-7c1d8e2a3b55.pdf', mime: 'application/pdf', alt_text: 'Spring brochure' }, OP) === 'Spring brochure');
  ok('a deliverable title is used only when the row itself has no name',
    displayName({ id: 'x', storage_path: 's/6f1c2b7a-9e44-4a01-9f2b-7c1d8e2a3b55.webp', mime: 'image/webp', alt_text: '' }, { ...OP, hint: 'Kitchen rough-in' }) === 'Kitchen rough-in' &&
    displayName({ id: 'x', storage_path: 's/6f1c2b7a-9e44-4a01-9f2b-7c1d8e2a3b55.webp', mime: 'image/webp', alt_text: 'porch.jpg' }, { ...OP, hint: 'Kitchen rough-in' }) === 'porch.jpg');
  ok('alt_text is bounded like every other name rung (200)', N({ alt_text: 'z'.repeat(400) }).length === 200);

  // ── F5: the alt_text rung is OPT-IN, and the DEFAULT is the privacy-preserving
  // name. An agency site holds every bridged client's uploads in one
  // presence_media table and /portal/feed's pending read is site-wide, so a
  // client_reviewer must never be shown a filename like "Rivera-Builders-…".
  // This restores the naming a portal caller saw at 9059e5a, exactly.
  const LEAK = { id: 'x', storage_path: 'agency-site/6f1c2b7a-9e44-4a01-9f2b-7c1d8e2a3b55.png', mime: 'image/png', alt_text: 'Rivera-Builders-new-logo-FINAL-v3' };
  ok('F5: a caller that does NOT opt in never sees the filename — it gets the kind label, as before',
    displayName(LEAK) === 'Photo' && !/Rivera/.test(displayName(LEAK)));
  ok('F5: the operator opting in DOES get the real filename (the Files win is kept)',
    displayName(LEAK, OP) === 'Rivera-Builders-new-logo-FINAL-v3');
  ok('F5: opting out changes nothing but that rung — a title the owner typed still wins for everyone',
    displayName({ ...LEAK, metadata: { title: 'New logo' } }) === 'New logo');
  ok('F5: opting out does not cost the readable storage basename either',
    displayName({ id: 'x', storage_path: 'agency-site/brochure-final.pdf', mime: 'application/pdf', alt_text: 'Rivera-Builders-contract' }) === 'brochure-final');
  ok('F5: a bare second argument can no longer switch the rung on by accident — options are named',
    displayName(LEAK, 'Kitchen rough-in') === 'Photo');
}

// ═══ Files by client: media → client, through the delivery graph ═══
// presence_deliverables (media_id, project_id) → presence_service_links
// (project_id → customer_client_id, UNIQUE per project) → clients.name.
// All on the AGENCY site — the files clients uploaded live there, NOT on the
// client's own presence_sites row (that is their website's media).
{
  const dl = [
    { media_id: 'm1', project_id: 'p1', title: 'Kitchen rough-in' },
    { media_id: 'm2', project_id: 'p1', title: '' },
    { media_id: 'm3', project_id: 'p2', title: 'Signed contract' },
    { media_id: 'm4', project_id: 'p9', title: 'Orphan' },          // project has no bridge link
  ];
  const links = [
    { project_id: 'p1', customer_client_id: 'c1' },
    { project_id: 'p2', customer_client_id: 'c2' },
  ];
  const clients = [{ id: 'c1', name: 'Rivera Builders' }, { id: 'c2', name: 'Poole Dental' }];
  const m = clientsByMedia(dl, links, clients);
  ok('a delivered file resolves to its client', m.get('m1')?.client_id === 'c1' && m.get('m1')?.client_name === 'Rivera Builders');
  ok('two files on one project share the client', m.get('m2')?.client_id === 'c1');
  ok('a second client resolves independently', m.get('m3')?.client_name === 'Poole Dental');
  ok('a project with NO service link yields no client (never a guess)', m.has('m4') === false);
  ok('a media with no deliverable at all is simply absent (→ Studio)', m.has('m-never-delivered') === false);
  ok('the project id rides along for the drill-through', m.get('m3')?.project_id === 'p2');
  ok('the deliverable title rides along as a name hint', m.get('m1')?.title === 'Kitchen rough-in');
  ok('a client row with no name still resolves by id (empty name, never "undefined")', (() => {
    const n = clientsByMedia([{ media_id: 'z', project_id: 'p1' }], links, [{ id: 'c1' }]);
    return n.get('z')?.client_id === 'c1' && n.get('z')?.client_name === '';
  })());
  ok('empty inputs never throw', clientsByMedia([], [], []).size === 0);
  // F8: the rule is NOT "the first deliverable wins" — the out.has(media) guard
  // precedes the no-client `continue`, so an earlier deliverable on an UNLINKED
  // project neither claims the media nor blocks a later linked one. Name it
  // honestly and pin both halves; the route supplies a TOTAL order
  // (created_at.asc,id.asc) so "first" is well-defined across reads.
  ok('the first deliverable THAT RESOLVES TO A CLIENT wins (stable, no flapping)', (() => {
    const n = clientsByMedia([{ media_id: 'm', project_id: 'p1' }, { media_id: 'm', project_id: 'p2' }], links, clients);
    return n.get('m')?.client_id === 'c1';
  })());
  ok('an earlier deliverable on an UNLINKED project does not claim the media — a later linked one still resolves', (() => {
    const n = clientsByMedia([{ media_id: 'm', project_id: 'p9' }, { media_id: 'm', project_id: 'p2' }], links, clients);
    return n.get('m')?.client_id === 'c2' && n.get('m')?.client_name === 'Poole Dental';
  })());
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ DAM ASSET LIBRARY: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
