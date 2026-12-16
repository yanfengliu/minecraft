import { type Page, expect, test } from '@playwright/test';

// What every browser spec shares: where the game is served, how a test takes
// over its clock, and the rule that a test ends with a clean console.

/** Set on a host with no GPU: the suite then accepts a software renderer and skips the frame-time budgets. */
export const SOFTWARE = process.env.ALLOW_SOFTWARE_GL === '1';

// An island a third as wide: the same generator and renderer, a fraction of the load time. It is too
// small to hold the village, so the tests that need one load the full island.
export const SMALL = '/?size=256';
export const FULL = '/';

/** What the page of the test in hand has thrown or logged as an error. */
let pageErrors: string[] = [];

/**
 * Call once at the top of a spec file. Every test in it then ends with a clean console, whatever else it
 * was about: an exception in a frame handler leaves the page drawing, and the test that provoked it would
 * otherwise pass.
 */
export function endCleanly(): void {
  test.afterEach(() => {
    const errors = pageErrors;
    pageErrors = [];
    expect(errors, 'errors on the page during the test').toEqual([]);
  });
}

export async function boot(page: Page, url = SMALL): Promise<string[]> {
  const errors: string[] = [];
  pageErrors = errors;
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 600));
  });
  await page.goto(url);
  await page.waitForFunction(() => window.__tidewick?.ready === true, undefined, { timeout: 120_000 });
  const error = await page.evaluate(() => window.__tidewick?.error ?? null);
  expect(error, 'the game reported a boot error').toBeNull();
  // The game's own loop must be running; then it is stopped, so that every second of game time in
  // these tests is one the test asked for. Left running, it adds real time between a key press and
  // the step that follows, and how much depends on how busy the machine is.
  await page.waitForFunction(() => (window.__tidewick?.game?.fps ?? 0) > 0, undefined, { timeout: 30_000 });
  await page.evaluate(() => window.__tidewick!.game!.stop());
  return errors;
}
