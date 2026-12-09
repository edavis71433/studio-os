import { join } from 'node:path';
import base from '../../playwright.config';

// The how-tos' pictures (builder item 325): the browser suite's own settings and static server,
// pointed at shoot.spec.ts here, as scripts/whats-new does. HOWTOS_PORT picks another port when
// the suite's is busy. The live-servers guard is the suite's own, named from the repository's
// root, since its paths there are relative to it.
//   HOWTOS_SHOOT=1 npx playwright test -c scripts/howtos/playwright.config.ts
const port = Number(process.env.HOWTOS_PORT || 4173);
const root = join(__dirname, '..', '..');
export default {
  ...base,
  testDir: '.',
  testMatch: /shoot\.spec\.ts$/,
  projects: [base.projects![0]],
  globalSetup: join(root, 'tests/e2e/live-guard.setup.ts'),
  reporter: [['list'], [join(root, 'tests/e2e/live-guard.reporter.ts')]],
  use: { ...base.use, baseURL: `http://127.0.0.1:${port}`, video: 'off', trace: 'off' },
  webServer: { ...(base.webServer as object), cwd: root, command: `npx http-server . -p ${port} -c-1 --silent`, url: `http://127.0.0.1:${port}/today.html`, reuseExistingServer: false },
};
