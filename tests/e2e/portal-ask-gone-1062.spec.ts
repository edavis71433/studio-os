import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 1062: the studio takes back something it asked by mistake while the client has it open, or before they
// follow the older email. They read that it isn't needed, in the studio's own words from the server, and are taken back to
// Home: never "please try again" about something that can't go. Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const NOW = '2026-12-27T18:00:00Z', PID = '10620000-0000-4000-8000-000000000002', OK = '10620000-0000-4000-8000-0000000000a1';
const GONE = 'Your studio doesn’t need this any more, so there’s nothing to answer.';
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'],
  is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'],
  landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc', cover_url: null, font: 'fraunces' },
  client_first_name: 'Pat', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
} };
const approval = { id: OK, subject_type: 'custom', subject_id: null, title: 'The home page', summary: '', status: 'pending', content_hash: 'h', due_date: null };
const question = { id: 'sv-hours', title: 'What time do you open?', created_at: NOW, questions: [{ key: 'question', label: 'What time do you open?', type: 'text' }] };
async function portal(page: Page, at = '/client.html') {
  const now = { waiting: true }, tries: string[] = [];
  const project = { id: PID, name: 'Spring website', status: 'active', target_date: null };
  const gone = (error: string, status: number) => ({ status, contentType: 'application/json', body: JSON.stringify({ error, message: GONE }) });
  await pinClock(page, NOW);
  await installApp(page, { api: {
    '/portal/context': CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: [project] },
    '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [] } }, '/client/reports': { data: { reports: [] } }, '/client/support': { data: [] },
    '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null }, '/client/portal-pages': { data: { pages: [], links: [] } },
    '/client/website-stats': { data: { published: false, month: null, search: null } }, '/portal/members': { data: [] },
    [`/client/projects/${PID}`]: () => ({ data: { project, milestones: [], tasks: [], events: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], surveys: now.waiting ? [question] : [], approvals: now.waiting ? [approval] : [] } }),
    [`/client/projects/${PID}/messages`]: { data: [] }, [`/client/projects/${PID}/report`]: { data: { summary: null } },
    'GET /client/surveys/sv-hours': { data: { survey: question, my_response: null } },
  } as never });
  await page.route(`**/functions/v1/presence/client/approvals/${OK}/decide`, (r) => { tries.push('ok'); return r.fulfill(gone('not_needed', 409)); });
  await page.route('**/functions/v1/presence/client/surveys/sv-hours/respond', (r) => { tries.push('answer'); return r.fulfill(gone('not_found', 404)); });
  await page.route('**/functions/v1/presence/client/surveys/sv-hours', (r) => (now.waiting ? r.fallback() : r.fulfill(gone('not_found', 404))));
  await page.goto(at);
  return { tries, takeBack: () => { now.waiting = false; } };
}

test('1062: an OK taken back while they had it open says so, and goes back to Home without it', async ({ page }) => {
  const { tries, takeBack } = await portal(page);
  await page.locator(`[data-open-apr="${OK}"]`).first().click();
  await expect(page.getByRole('button', { name: 'Looks good — approve' })).toBeVisible();
  takeBack();
  await page.getByRole('button', { name: 'Looks good — approve' }).click();
  await expect(page.getByText(GONE)).toBeVisible();
  await expect(page.locator(`.card[data-proj="${PID}"]`)).toBeVisible();
  await expect(page.locator('#main')).not.toContainText('The home page');
  expect(tries).toEqual(['ok']);
});

for (const where of ['from Home', 'on the project’s page'] as const) {
  test(`1062: a change they were writing when it was taken back stays to be copied, ${where}`, { tag: '@touch' }, async ({ page }) => {
    const { tries, takeBack } = await portal(page), words = 'The hours are wrong on Sundays, and the photo is old.';
    if (where === 'from Home') {
      await page.locator(`[data-open-apr="${OK}"]`).first().click();
      await page.getByRole('button', { name: 'Ask for a change' }).click();
    } else {
      await page.locator(`.card[data-proj="${PID}"]`).click();
      await page.locator(`#approval-${OK}`).getByRole('button', { name: 'Request changes' }).click();
    }
    const box = page.locator('#apchgt, [id^="nt-"]').locator('visible=true');
    await box.fill(words);
    takeBack();
    await page.getByRole('button', { name: /^Send( request)?$/ }).locator('visible=true').first().click();
    await expect(page.locator('#main').getByRole('alert')).toHaveText(`${GONE} What you wrote is still here, so you can copy it.`);
    await expect(box).toHaveValue(words);
    expect(tries).toEqual(['ok']);
  });
}

test('1062: a question taken back says so whether it is opened late or answered late', async ({ page }) => {
  const { tries, takeBack } = await portal(page);
  const row = page.locator('[data-open-survey="sv-hours"]').first();
  await row.click();
  await page.locator('#svq').fill('Seven');
  takeBack();
  await page.locator('#subSurvey').click();
  await expect(page.getByText(GONE)).toBeVisible();
  await expect(page.locator(`.card[data-proj="${PID}"]`)).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(tries).toEqual(['answer']);
});

test('1062: opened after it was taken back, a question says it isn’t needed', async ({ page }) => {
  const { takeBack } = await portal(page);
  const row = page.locator('[data-open-survey="sv-hours"]').first();
  await expect(row).toBeVisible();
  takeBack();
  await row.click();
  await expect(page.getByText(GONE)).toBeVisible();
});

test('1062: the older email’s link says the request isn’t here any more, and stays on Home', async ({ page }) => {
  const p = portal(page, `/client.html?project=${PID}&approval=${'10620000-0000-4000-8000-0000000000a9'}`);
  await p;
  await expect(page.getByText('That request isn’t here any more.')).toBeVisible();
});

// Builder item 1323: the server kept the start of a long list and said it went through. Too long now is a sentence, and the words stay.
const refuse = (body: unknown) => ({ status: 422, contentType: 'application/json', body: JSON.stringify(body) });
test('1323: a list of changes that is too long stays in the box, and the client reads how much is over', async ({ page }) => {
  await portal(page);
  const SAYS = 'This list is 312 characters too long. One can hold 5,000, about 800 words. It’s still here. Send the rest as a message.', words = 'Please change the big photo. '.repeat(184).trim();
  let sent = '';
  await page.route(`**/functions/v1/presence/client/approvals/${OK}/decide`, (r) => { sent = r.request().postDataJSON().note; return r.fulfill(refuse({ error: 'too_long', message: SAYS })); });
  await page.locator(`[data-open-apr="${OK}"]`).first().click();
  await page.getByRole('button', { name: 'Ask for a change' }).click();
  await page.locator('#apchgt').fill(words);
  await page.locator('#apchgsend').click();
  await expect(page.getByText(SAYS)).toBeVisible();
  expect(sent).toBe(words);   // the whole of it went, and the server said no
  await expect(page.locator('#apchgt')).toHaveValue(words);
  await expect(page.locator('#apchgsend')).toBeEnabled();
});
test('1323: an answer that is too long opens its own question again, with the words in it', async ({ page }) => {
  await portal(page);
  const two = { ...question, questions: [{ key: 'about', label: 'Tell us about your business', type: 'text' }, { key: 'like', label: 'Websites you like', type: 'text' }] };
  const SAYS = 'Your answer to “Tell us about your business” is 1 character too long. One can hold 10,000. It’s still here.';
  await page.route('**/functions/v1/presence/client/surveys/sv-hours', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { survey: two, my_response: null } }) }));
  await page.route('**/functions/v1/presence/client/surveys/sv-hours/respond', (r) => r.fulfill(refuse({ error: 'validation', message: SAYS, field: 'about' })));
  await page.locator('[data-open-survey="sv-hours"]').first().click();
  await page.locator('#svq').fill('We bake bread, and a lot of it.');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.locator('#svq').fill('None yet');
  await page.locator('#subSurvey').click();
  await expect(page.getByText(SAYS)).toBeVisible();
  await expect(page.locator('#qprog')).toHaveText('Question 1 of 2');
  await expect(page.locator('#svq')).toHaveValue('We bake bread, and a lot of it.');
});
