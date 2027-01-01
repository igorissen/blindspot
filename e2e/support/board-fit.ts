import { type Page, type TestInfo, expect } from '@playwright/test';
import { showFinalResults } from './session.js';

/** The TV sizes the Board must fit: 16:9, 16:10 and 4K, which scales the same canvas. */
export const TV_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1920, height: 1200 },
  { width: 3840, height: 2160 },
];

/**
 * Waits until every one-off CSS animation named `name` on the Board has finished, so what it moves
 * is measured at its full size. Angular scopes keyframe names per component, so it matches the end.
 */
export async function animationSettled(board: Page, name: string): Promise<void> {
  await board.waitForFunction(
    (suffix) =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation as CSSAnimation).animationName.endsWith(suffix) ||
            animation.playState === 'finished',
        ),
    name,
  );
}

/** Screenshots the Board as `name` and attaches it to the test's report. */
export async function attachScreenshot(
  board: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  const path = testInfo.outputPath(name);
  await board.screenshot({ path });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

/** Ends the Session from a Reveal, leaving it in Setup for the next scenario. */
export async function backToSetup(host: Page): Promise<void> {
  await showFinalResults(host);
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
}
