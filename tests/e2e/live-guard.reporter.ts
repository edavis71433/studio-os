import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

// The verdict for tests/e2e/live-guard.setup.ts, which refuses every request to the live servers
// and notes when each came. This reporter knows when each test ran, so it can say which test asked.
//
// Each parallel slot has its own proxy, so a refusal belongs to the test running in that slot then.
// On CI's Linux machines a page that is closing at the end of a test (the editor's in particular)
// can send a request after the test's own answers are gone. The guard refuses it, and nothing the
// test checked depended on it, so a request within half a second of the end of a test in its slot
// (either side: it can reach the guard just after the end is reported) is reported, not failed.
// Any other request to a live server fails the run, naming the test.
const CLOSING_MS = 500;
type Hit = { at: number; what: string; slot: number };
const box = (): { hits: Hit[]; reporter: boolean } => ((globalThis as { __liveGuard?: { hits: Hit[]; reporter: boolean } }).__liveGuard ??= { hits: [], reporter: false });

export default class LiveGuardReporter implements Reporter {
  private runs: Array<{ title: string; start: number; end: number; slot: number }> = [];

  onBegin(): void { box().reporter = true; }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.runs.push({ title: test.titlePath().filter(Boolean).slice(1).join(' › '), start: result.startTime.getTime(), end: Date.now(), slot: result.parallelIndex });
  }

  onEnd(_result: FullResult): { status: FullResult['status'] } | undefined {
    const hits = box().hits;
    const closing = (h: Hit) => this.runs.some((r) => r.slot === h.slot && Math.abs(h.at - r.end) <= CLOSING_MS);
    // the test running in the hit's slot then, or the next to start there (a page opening early)
    const testOf = (h: Hit) => this.runs.filter((r) => r.slot === h.slot && h.at <= r.end).sort((a, b) => a.end - b.end)[0];
    const real = hits.filter((h) => !closing(h));
    if (hits.length > real.length) console.log(`Live-host guard: ${hits.length - real.length} request(s) to a live server as a page closed at the end of a test; refused.`);
    if (!real.length) return undefined;
    const lines = real.map((h) => `${new Date(h.at).toISOString().slice(11, 23)} ${h.what}, by: ${testOf(h)?.title || 'no test (after the last one)'}`);
    console.error(`A browser test reached the live servers:\n  ${lines.join('\n  ')}\nAnswer the address in the test (page.route, or installApp's api) so it never leaves this machine.`);
    return { status: 'failed' };
  }

  printsToStdio(): boolean { return false; }
}
