import { test, expect } from '@playwright/test';
import { installApp, pressButton } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 202: email that didn't land (an address nobody has on file, or a failed sender check) is
// kept 30 days. The Inbox says how many under its chips, and "Didn't land" lists who, the subject and
// why, with one button: "This is [name], let it in". Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-12T20:00:00Z'); });

const H1 = '55555555-0000-4000-8000-000000000001', H2 = '55555555-0000-4000-8000-000000000002';
const CONTACT = '33333333-3333-4333-8333-333333333333', CLIENT = '22222222-2222-4222-8222-222222222222';
const feed = (held?: number) => ({ data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, client_messages: [], enquiries: [], ...(held === undefined ? {} : { held }) } });
const HELD = { data: { days: 30, more: false, held: [
  { id: H1, email: 'bob.home@mail.test', name: 'Bob Ramos', subject: 'Re: your proposal', preview: 'Looks good, go ahead.', body: 'Looks good, go ahead.', body_cut: false, reason: 'unknown_sender', why: 'It came from an address that isn’t on anyone’s record here, such as a personal address.', at: '2026-12-12T18:00:00Z', guess: { kind: 'contact', id: CONTACT, name: 'Bob Ramos', email: 'bob@ramos.test' } },
  { id: H2, email: 'jl@mail.test', name: '', subject: 'Photos for the menu', preview: 'Here they are.', body: 'Here they are.', body_cut: false, reason: 'sender_auth', why: 'It failed the check that it came from the address it says, so it might not be real. Let it in only if you know it is.', at: '2026-12-11T18:00:00Z', guess: null },
] } };

test.describe('sales item 202: Didn’t land', () => {
  test('nothing held: no line, and the sheet says every email reached someone', async ({ page }) => {
    await installApp(page, { api: { '/portal/feed': feed(0), '/inbox/held': { data: { held: [], days: 30, more: false } } } as never });
    await page.goto('/inbox.html');
    await expect(page.locator('#rows')).toBeVisible();
    await expect(page.locator('#lheld')).toBeHidden();
    const dots = page.locator('.dds-ph-dots');   // a phone keeps the header's actions behind ⋯
    if (await dots.isVisible()) await pressButton(dots);
    await pressButton(page.locator('#ovfHeld'));
    await expect(page.locator('#heldList')).toContainText('Nothing in the last 30 days');
  });

  test('the line says how many; the sheet says who, the subject and why; a guess lets it in with one press', async ({ page }) => {
    const letIn: unknown[] = [];
    await installApp(page, { api: {
      // the line counts the sender not on file (Bob), not the failed sender check (listed, not counted); none once Bob is let in
      '/portal/feed': () => feed(1 - letIn.length), '/inbox/held': HELD,
      [`POST /inbox/held/${H1}/let-in`]: (sent: unknown) => { letIn.push(sent); return { data: { ok: true, added: true, landed: { kind: 'support', id: 'r1', project_id: null }, href: '/inbox.html#support', person: { kind: 'contact', id: CONTACT, name: 'Bob Ramos' }, message: 'Let in. It’s with Bob Ramos’s messages now, and bob.home@mail.test is on their record, so their next email lands by itself.' } }; },
    } as never });
    await page.goto('/inbox.html');
    await expect(page.locator('#lheld')).toContainText('1 email didn’t land in your Inbox in the last 30 days.');   // sales item 357: it counts failed checks from known addresses too
    await pressButton(page.locator('#heldOpen'));
    const bob = page.locator('#heldList .held', { hasText: 'Bob Ramos' });
    await expect(bob).toContainText('bob.home@mail.test');
    await expect(bob).toContainText('Re: your proposal');
    await expect(bob).toContainText('isn’t on anyone’s record');
    await expect(page.locator('#heldList .held', { hasText: 'jl@mail.test' })).toContainText('might not be real');
    const go = bob.locator('[data-hgo]');
    await expect(go).toHaveText('This is Bob, let it in');
    await pressButton(go);
    await expect.poll(() => letIn.length).toBe(1);
    expect(letIn[0]).toEqual({ kind: 'contact', id: CONTACT });
    await expect(page.locator('.dds-toast', { hasText: 'Let in.' })).toBeVisible();
    await expect(page.locator('#heldList .held', { hasText: 'Bob Ramos' })).toHaveCount(0);
    await expect(page.locator('#heldList .held', { hasText: 'jl@mail.test' })).toHaveCount(1);   // still listed
    await expect(page.locator('#lheld')).toBeHidden();
  });

  test('with no guess: pick who it is first, then let it in as them', async ({ page }) => {
    const letIn: unknown[] = [];
    await installApp(page, { api: {
      '/portal/feed': feed(2), '/inbox/held': HELD,
      '/inbox/held/people': { data: [{ kind: 'client', id: CLIENT, name: 'Larkspur Kitchen', email: 'jane@larkspur.test' }] },
      [`POST /inbox/held/${H2}/let-in`]: (sent: unknown) => { letIn.push(sent); return { data: { ok: true, added: true, landed: null, href: '/inbox.html', person: { kind: 'client', id: CLIENT, name: 'Larkspur Kitchen' }, message: 'Let in.' } }; },
    } as never });
    await page.goto('/inbox.html');
    await pressButton(page.locator('#heldOpen'));
    const jl = page.locator('#heldList .held', { hasText: 'jl@mail.test' });
    const go = jl.locator('[data-hgo]');
    await expect(go).toBeDisabled();
    await expect(go).toHaveText('Pick who this is first');
    await jl.locator('input[data-hq]').fill('lark');
    await pressButton(jl.locator('[data-hpick]', { hasText: 'Larkspur Kitchen' }));
    await expect(go).toBeEnabled();
    await expect(go).toHaveText('This is Larkspur Kitchen, let it in');
    await pressButton(go);
    await expect.poll(() => letIn.length).toBe(1);
    expect(letIn[0]).toEqual({ kind: 'client', id: CLIENT });
  });

  test('a refused let-in keeps the email there and says why', async ({ page }) => {
    await installApp(page, { api: { '/portal/feed': feed(2), '/inbox/held': HELD } as never });
    await page.route(`**/functions/v1/presence/inbox/held/${H1}/let-in`, (r) => r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'someone_else', message: 'That address is on Larkspur Kitchen’s record already, so it can’t go on Bob Ramos’s.' }) }));
    await page.goto('/inbox.html');
    await pressButton(page.locator('#heldOpen'));
    await pressButton(page.locator('#heldList .held', { hasText: 'Bob Ramos' }).locator('[data-hgo]'));
    await expect(page.locator('.dds-toast', { hasText: 'Larkspur Kitchen’s record already' })).toBeVisible();
    await expect(page.locator('#heldList .held', { hasText: 'Bob Ramos' })).toHaveCount(1);
  });
  test('sales item 357: "Not someone I know" clears one from the list and the count', async ({ page }) => {
    const cleared: unknown[] = [];
    await installApp(page, { api: { '/portal/feed': feed(2), '/inbox/held': HELD,
      [`POST /inbox/held/${H2}/dismiss`]: (sent: unknown) => { cleared.push(sent); return { data: { ok: true, message: 'Cleared. It won’t show here again.' } }; } } as never });
    await page.goto('/inbox.html');
    await expect(page.locator('#lheld')).toContainText('2 emails didn’t land in your Inbox in the last 30 days.');
    await pressButton(page.locator('#heldOpen'));
    await pressButton(page.locator('#heldList .held', { hasText: 'Photos for the menu' }).getByRole('button', { name: 'Not someone I know' }));
    await expect(page.locator('.dds-toast', { hasText: 'Cleared. It won’t show here again.' })).toBeVisible();
    await expect(page.locator('#heldList .held', { hasText: 'Photos for the menu' })).toHaveCount(0);
    await expect(page.locator('#heldList .held', { hasText: 'Bob Ramos' })).toHaveCount(1);
    expect(cleared.length).toBe(1);
    await expect(page.locator('#lheld')).toContainText('1 email didn’t land');
  });
});
