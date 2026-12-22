import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 199: Log time on a customer. The Time card on their page: the month's total, Log time
// (minutes, a day, a note), Change and Remove for whoever may, the tick for their monthly report, and a
// read that failed says so. Every name is made up; the server's side is tests/presence/customer_time_199_test.mjs.

const CID = 'cccccccc-1990-4199-8199-cccccccccccc', E1 = 'eeeeeeee-1990-4199-8199-eeeeeeeeeee1', E2 = 'eeeeeeee-1990-4199-8199-eeeeeeeeeee2';
const RECORD = { data: {
  identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null },
  header: { name: 'Oak Street Bakery', person: 'Rosa Diaz', company: 'Oak Street Bakery', email: 'rosa@oak.example', phone: '', status: 'customer' },
  highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false },
  default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [],
} };
const entry = (id: string, minutes: number, words: string, day: string, note: string, by: string, can_change: boolean) => ({ id, minutes, words, day, note, by, can_change });
type Sent = { method: string; path: string; body: Record<string, unknown> };
async function open(page: Page, state: { entries: ReturnType<typeof entry>[]; fail?: number; saveFails?: boolean }): Promise<Sent[]> {
  await pinClock(page, '2026-12-20T18:00:00Z');
  await installApp(page, { api: { '/crm/record': RECORD, '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } }, '/sales/stages': { data: { chances: {} } } } });
  const sent: Sent[] = [];
  await page.route('**/functions/v1/presence/sales/time**', async (route) => {
    const q = route.request(), m = q.method(), u = new URL(q.url());
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return route.fallback();
    if (m === 'GET') {
      if (state.fail) return json(state.fail, { error: state.fail === 503 ? 'unavailable' : 'read_failed', message: 'Couldn’t load the time just now.' });
      const month = u.searchParams.get('month') || '2026-12', list = state.entries.filter((e) => e.day.startsWith(month)), total = list.reduce((n, e) => n + e.minutes, 0);
      return json(200, { data: { month, today: '2026-12-20', total_minutes: total, total_words: `${total} minutes in all`, note_max: 500, entries: list, has_report: true, show_in_report: false, report_on: true } });
    }
    sent.push({ method: m, path: u.pathname.replace(/^.*\/presence/, ''), body: q.postDataJSON() || {} });
    if (state.saveFails) return json(502, { error: 'write_failed', message: 'That didn’t save. Try again.' });
    if (m === 'POST') { state.entries.unshift(entry(E2, Number(sent.at(-1)!.body.minutes), '45 minutes', String(sent.at(-1)!.body.day), String(sent.at(-1)!.body.note), 'You', true)); return json(201, { data: { id: E2, message: 'Logged 45 minutes.' } }); }
    if (m === 'DELETE') state.entries = state.entries.filter((e) => !u.pathname.endsWith(e.id));
    return json(200, { data: { ok: true, message: m === 'DELETE' ? 'Removed.' : 'Saved.' } });
  });
  await page.goto(`/crm.html?client_id=${CID}`);
  return sent;
}
const card = (page: Page) => page.getByRole('region', { name: 'Time', exact: true });

test('log time: minutes, a day and a note, and the month’s total moves @layout', async ({ page }) => {
  const sent = await open(page, { entries: [entry(E1, 60, '1 hour', '2026-12-02', 'Menu photos', 'Sam Field', false)] });
  await expect(card(page)).toContainText('60 minutes in all');
  await expect(card(page)).toContainText('Sam Field');
  await expect(card(page).getByRole('button', { name: /^(Change|Remove)/ })).toHaveCount(0);   // a teammate's
  await card(page).getByRole('button', { name: 'Log time' }).click();
  await expect(page.getByLabel('Minutes')).toBeFocused();
  await expect(page.getByLabel('Day')).toHaveValue('2026-12-20');
  await card(page).getByRole('button', { name: 'Log time' }).click();
  await expect(card(page).getByRole('alert')).toHaveText('Enter the minutes as a whole number, 1 or more.');
  await page.getByLabel('Minutes').fill('45');
  await page.getByLabel('Note (optional)').fill('Fixed the hours');
  await card(page).getByRole('button', { name: 'Log time' }).click();
  await expect(card(page)).toContainText('105 minutes in all');
  await expect(card(page)).toContainText('Fixed the hours');
  expect(sent).toEqual([{ method: 'POST', path: '/sales/time', body: { client_id: CID, minutes: 45, day: '2026-12-20', note: 'Fixed the hours' } }]);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test('a save that fails keeps what was typed and says so', async ({ page }) => {
  await open(page, { entries: [], saveFails: true });
  await expect(card(page)).toContainText('No time logged this month.');
  await card(page).getByRole('button', { name: 'Log time' }).click();
  await page.getByLabel('Minutes').fill('30');
  await page.getByLabel('Note (optional)').fill('Long note');
  await card(page).getByRole('button', { name: 'Log time' }).click();
  await expect(card(page).getByRole('alert')).toHaveText('That didn’t save. Try again.');
  await expect(page.getByLabel('Note (optional)')).toHaveValue('Long note');
});

test('change, remove, an earlier month, and the report tick', async ({ page }) => {
  const sent = await open(page, { entries: [entry(E1, 60, '1 hour', '2026-12-02', 'Menu photos', 'You', true), entry(E2, 15, '15 minutes', '2026-11-30', '', 'You', true)] });
  await card(page).getByRole('button', { name: /^Change 1 hour/ }).click();
  await expect(page.getByLabel('Minutes')).toHaveValue('60');
  await page.getByLabel('Minutes').fill('50');
  await card(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByLabel('Minutes')).toHaveCount(0);
  expect(sent[0]).toEqual({ method: 'PATCH', path: `/sales/time/${E1}`, body: { minutes: 50, day: '2026-12-02', note: 'Menu photos' } });
  await card(page).getByRole('checkbox', { name: /Show the month’s time in their report/ }).check();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({ method: 'PUT', path: '/sales/time/report', body: { client_id: CID, show: true } });
  await card(page).getByRole('button', { name: /^Remove 1 hour/ }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(card(page)).toContainText('No time logged this month.');
  await card(page).getByRole('button', { name: 'Month before' }).click();
  await expect(card(page)).toContainText('November 2026');
  await expect(card(page)).toContainText('15 minutes in all');
});

test('a read that failed says it couldn’t load, never that there is none', async ({ page }) => {
  const state = { entries: [entry(E1, 60, '1 hour', '2026-12-02', '', 'You', true)], fail: 502 as number | undefined };
  await open(page, state);
  await expect(card(page)).toContainText('Couldn’t load the time just now.');
  await expect(card(page)).not.toContainText('No time logged');
  state.fail = undefined;
  await card(page).getByRole('button', { name: 'Try again' }).click();
  await expect(card(page)).toContainText('60 minutes in all');
});

test('before the database step it says so', async ({ page }) => {
  await open(page, { entries: [], fail: 503 });
  await expect(card(page)).toContainText('Logging time arrives with the next update.');
});
