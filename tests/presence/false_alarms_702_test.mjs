// ── Builder item 702: no false alarms about money and limits ────────────────────────────────
//   deno run --allow-read --allow-env tests/presence/false_alarms_702_test.mjs
//
// Dec 13 review (reports L06 #6, L10 #13; 00-all-findings.md F181, F211):
//   · any "limit exceeded" from the host was read as the account being out of credits, so a rate limit
//     (429) or a file too big (413, 422) paused words to the studio and every client as if the money had
//     run out (item 358 fell short); now only a 402, or words naming credits, usage or payment, count;
//   · Health's email card showed last month's count as this month's, and the daily limits watch emailed
//     "Act now" for it early in a month; a reading from an earlier month now reads as not read yet.
// Not here: Home's "Nothing needs you" while changes are snoozed (agency/needs_you.ts), named in the note.
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const P = '../../supabase/functions/presence';
const { hostOutOfCredits } = await import(`${P}/lib/host_credits.ts`);
const { emailMeter, allowances } = await import(`${P}/lib/usage_meters.ts`);

{
  const no = [
    'deploy create failed: 429 {"message":"Rate limit exceeded"}',
    'deploy create failed: 413 {"message":"Request entity too large"}',
    'deploy create failed: 422 {"message":"File size limit exceeded"}',
    'deploy create failed: 403 {"message":"Limit exceeded"}',
    'deploy state=error: rate limit exceeded, try again later',
  ];
  const yes = [
    'deploy create failed: 402 {"message":"Payment Required"}',
    'deploy create failed: 422 {"message":"This team has used all of its credits for the billing period"}',
    'deploy create failed: 403 {"message":"Usage limit reached"}',
    'deploy state=error: Credit limit exceeded for this team',
  ];
  ok('a rate limit, a file too big or a bare "limit exceeded" is not the account out of credits', no.every((e) => hostOutOfCredits(e) === false), no.filter((e) => hostOutOfCredits(e)).join(' | '));
  ok('…while the host\'s real credit answers still are', yes.every((e) => hostOutOfCredits(e) === true), yes.filter((e) => !hostOutOfCredits(e)).join(' | '));
}
{
  const a = typeof allowances === 'function' ? allowances() : { emailMonth: 50_000 };
  const lastMonth = { used: 49_000, daily: null, at: '2026-11-30T22:00:00.000Z' };
  const m = emailMeter(lastMonth, a, '2026-12-01T16:00:00.000Z');
  ok('Dec 1: November\'s 49,000 emails are not this month\'s: not read yet, and no alarm', m.level === null && /Not read yet/.test(m.words), JSON.stringify(m));
  const now = emailMeter({ ...lastMonth, at: '2026-12-01T15:00:00.000Z', used: 120 }, a, '2026-12-01T16:00:00.000Z');
  ok('…a reading from this month counts as before', now.level === 'ok' && /120 of/.test(now.words), JSON.stringify(now));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ NO FALSE ALARMS (builder item 702): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
