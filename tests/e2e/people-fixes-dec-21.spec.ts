import { test, expect } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Dec 21 live-check fixes (people, data and Home). Hermetic; names made up. ──
const AGENCY_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all', 'delete', 'export'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const MEMBERS = { data: [
  { id: 'm1', email: 'owner@example.com', role: 'owner', status: 'active', user_id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' },
  { id: 'm2', email: 'admin@example.com', role: 'admin', status: 'active', user_id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb' },
  { id: 'm3', email: 'sam@example.com', role: 'designer', status: 'active', user_id: 'cccccccc-3333-4333-8333-cccccccccccc' },
] };
const team = (role: string, me: string) => ({ '/portal/context': AGENCY_CTX, '/agency/me': { data: { agency: 'Bright Studio', role, email: me, member_id: me === 'owner@example.com' ? 'm1' : 'm2' } }, '/agency/members': MEMBERS });

test.describe('builder 834: the Owner’s row is the owner’s to change', () => {
  test('an Admin sees the Owner’s row as plain words, and no Owner among the roles they can give', async ({ page }) => {
    await installApp(page, { api: team('admin', 'admin@example.com') as never });
    await page.goto('/settings.html#team');
    const rows = page.locator('#people');
    await expect(rows).toContainText('sam@example.com');
    await expect(page.getByRole('combobox', { name: 'Role for owner@example.com' })).toHaveCount(0);
    await expect(page.locator('[data-revoke="m1"]')).toHaveCount(0);
    const sam = page.getByRole('combobox', { name: 'Role for sam@example.com' });
    await expect(sam).toBeVisible();
    await expect(sam.locator('option[value="owner"]')).toHaveCount(0);
    await expect(page.locator('[data-revoke="m3"]')).toBeVisible();
  });
  test('the owner still gives and takes the Owner role, and removes anyone', async ({ page }) => {
    await installApp(page, { api: team('owner', 'owner@example.com') as never });
    await page.goto('/settings.html#team');
    const admin = page.getByRole('combobox', { name: 'Role for admin@example.com' });
    await expect(admin).toBeVisible();
    await expect(admin.locator('option[value="owner"]')).toHaveCount(1);
    await expect(page.locator('[data-revoke="m2"]')).toBeVisible();
  });
});

test.describe('builder 820: an ended business can still answer a data request', () => {
  test('Settings opens to the data card alone, saying the plan has ended', async ({ page }) => {
    const ended = { data: { ...AGENCY_CTX.data, is_agency: false, plan_ended: true, landing: '/today.html' } };
    await installApp(page, { api: { '/portal/context': ended, '/people/erasures': { data: { erasures: [], may_erase: true } } } as never });
    await page.goto('/settings.html');
    const card = page.locator('#personData');
    await expect(card).toBeVisible();
    await expect(page.locator('#planEnded')).toContainText('Your plan has ended. You can still answer a customer who asks what you keep about them, or asks to be deleted.');
    await expect(page.locator('#studio')).toBeHidden();
    await expect(page.locator('#cards')).toBeHidden();
    await expect(card.getByLabel('Their email address')).toBeVisible();
  });
});

test.describe('builder 828: the data card looks like the rest of Settings and lists only what is kept', () => {
  test('its box has the Settings border, and "Kept about them" leaves out what only the erase does', async ({ page }) => {
    const plan = { data: { name: 'walkin@example.com', email: 'walkin@example.com', has_record: false, nothing: false, confirm_with: 'email', stays: [], maybe: { testimonials: [], google: [] },
      goes: ['Everything kept here under walkin@example.com', '1 message they sent, with its files', 'The notices in your bell about what they sent', 'Their address comes off Acme Office, office@acme.example',
        'Also Pat Lee, pat@example.com', 'Also Pat Lee, pat.old@example.com, already deleted', 'Also A record with no name'], kept: [] } };
    await installApp(page, { api: { '/portal/context': AGENCY_CTX, '/people/erasures': { data: { erasures: [], may_erase: true } }, 'POST /people/find': plan } as never });
    await page.goto('/settings.html#personData');
    const box = page.locator('#pdEmail');
    await expect(box).toBeVisible();
    expect(await box.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
    expect(await box.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThan(0);
    await box.fill('walkin@example.com');
    await page.getByRole('button', { name: 'Look them up' }).click();
    // another record of the same person is something the business keeps, and the download has it: it stays, worded for this list
    await expect(page.locator('#pdFound li')).toHaveText(['1 message they sent, with its files', 'Another record: Pat Lee, pat@example.com', 'Another record: Pat Lee, pat.old@example.com, in Recently deleted', 'Another record, with no name']);
  });
});

test.describe('builder 837: a file a client sends is a line in the conversation, and the line opens it', () => {
  const FILE = '77777777-7777-4777-8777-777777777777', PID = 'aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa';
  const row = { type: 'message', project: 'New website', project_id: PID, client_id: 'c-1', client: 'Jordan Ellis', created_at: '2026-12-21T18:00:00Z', needs_reply: true, count: 1, thread_key: 'client:c-1', unread: true, tier: 'needs_you', priority: false, href: `/crm.html?project=${PID}&tab=messages`,
    asks: { messages: 0, files: 1, decisions: [], waiting: 1, newest: '2026-12-21T18:00:00Z', sent_files: [{ title: 'menu.pdf', media_id: FILE }] } };
  const api = {
    '/portal/context': AGENCY_CTX,
    '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, enquiries: [], client_messages: [row] } },
    '/forms/inbox': { data: { submissions: [], unread: 0 } },
    '/notifications': { data: [], unread_count: 0 },
    '/crm/activity': { data: { upcoming: [], items: [{ id: 'conv:client_file:e1', kind: 'client_file', type: 'message', title: 'The client sent a file: menu.pdf', body: null, at: '2026-12-21T18:00:00Z', meta: 'File', href: `/files.html?focus=${FILE}` }], reply_to: `/projects/${PID}/messages`, reply_support_to: null } },
  };
  test('the list names the file, and its line in the conversation opens it in Files', async ({ page }) => {
    await pinClock(page, '2026-12-21T19:00:00Z');   // an hour after the file came
    await installApp(page, { api: api as never });
    await page.goto('/inbox.html');
    const item = page.locator('#rows [role=option]').filter({ hasText: 'Jordan Ellis' }).first();
    await expect(item).toContainText('Sent you “menu.pdf”');
    await item.click();
    const line = page.locator('#pbody').getByRole('link', { name: /The client sent a file: menu\.pdf/ });
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute('href', `/files.html?focus=${FILE}`);
  });
});
