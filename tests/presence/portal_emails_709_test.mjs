// ── Builder 709 (review Dec 13): portal emails and words that were wrong ──────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_emails_709_test.mjs
// The invite promised messages, files and invoices whatever the studio had switched off; sign-in
// mail could wait in the outbox for a day and arrive dead; a bare /portal showed the first studio
// that ever had a client to every studio's clients. (Reminders for inactive projects are driven
// in client_reminders_437_test.mjs; the door's words in tests/e2e/portal-signin-230.spec.ts.)
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const db = installFakePostgrest();
Deno.env.delete('AGENCY_SITE_ID');
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const B = await import('../../supabase/functions/presence/routes/studio_brand.ts');
const O = await import('../../supabase/functions/presence/lib/email_outbox.ts');
const STUDIO = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', OTHER = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';

// ═══ 05 #12: the invite promises only what is on ═══
{
  const settings = (off) => ({ presence_sales_templates: [{ id: 't1', site_id: STUDIO, kind: 'proposal', name: '__portal_settings__', body: JSON.stringify({ off }), deleted_at: null }] });
  db.reset(settings(['files', 'invoices']));
  const some = typeof S.inviteParts === 'function' ? await S.inviteParts(STUDIO, 'Pine Studio') : [];
  ok('1: files and invoices switched off: the invite promises the project and messages only', JSON.stringify(some) === JSON.stringify(['watch your project’s progress as it happens', 'send messages straight to Pine Studio']), JSON.stringify(some));
  db.reset(settings([]));
  const all = typeof S.inviteParts === 'function' ? await S.inviteParts(STUDIO, 'Pine Studio') : [];
  ok('2: everything on: all four', all.length === 4 && all.some((x) => /invoice/.test(x)) && all.some((x) => /share files/.test(x)));
  db.reset(settings([])); db.fail.add('presence_sales_templates');
  const unread = typeof S.inviteParts === 'function' ? await S.inviteParts(STUDIO, 'Pine Studio') : [];
  ok('3: a failed read promises the project only, never a part that may be off', JSON.stringify(unread) === JSON.stringify(['watch your project’s progress as it happens']), JSON.stringify(unread));
}

// ═══ L15 #19i: a bare /portal names a studio only when there is just one ═══
{
  db.reset({ presence_service_links: [{ id: 'l1', agency_site_id: STUDIO, status: 'active', created_at: '2026-01-01T00:00:00Z' }] });
  ok('4: one studio with clients: the bare /portal is theirs', await B.defaultStudioSiteId() === STUDIO);
  db.reset({ presence_service_links: [{ id: 'l1', agency_site_id: STUDIO, status: 'active', created_at: '2026-01-01T00:00:00Z' }, { id: 'l2', agency_site_id: OTHER, status: 'active', created_at: '2026-02-01T00:00:00Z' }] });
  ok('5: a second studio with clients: no studio is named (AGENCY_SITE_ID decides)', await B.defaultStudioSiteId() === '');
  Deno.env.set('AGENCY_SITE_ID', OTHER);
  ok('6: …and the setting names it', await B.defaultStudioSiteId() === OTHER);
  Deno.env.delete('AGENCY_SITE_ID');
}

// ═══ L05 #10: sign-in mail waits an hour, not a day ═══
{
  ok('7: sign-in mail is tried for an hour; money mail still for a day', typeof O.outboxGiveUpMs === 'function' && O.outboxGiveUpMs('sign_in') === 3600_000 && O.outboxGiveUpMs('money') === 23.5 * 3600_000);
  const now = Date.parse('2026-12-13T20:00:00Z');
  O.outboxDeps.now = () => now;
  db.reset({ email_outbox: [{ id: 'o1', kind: 'sign_in', status: 'queued', to_email: 'sam@pine.example', subject: 'Your sign-in code', site_id: null, payload: { x: 1 }, tries: 3, created_at: new Date(now - 2 * 3600_000).toISOString(), next_try_at: new Date(now - 60_000).toISOString() }] });
  const r = await O.runEmailOutbox();
  const row = db.tables.email_outbox[0];
  ok('8: a sign-in email two hours old is given up, and says why', r.gave_up === 1 && row.status === 'failed' && /an hour/.test(String(row.last_error)), JSON.stringify([r, row.status, row.last_error]));
  ok('9: the studio is told in words that say a later one would not work', /a sign-in email that came later would no longer work/.test(O.notSentWords({ subject: 'Your sign-in code', to_email: 'sam@pine.example' }, 'tried_an_hour').body));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ PORTAL EMAILS AND WORDS (builder 709): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
