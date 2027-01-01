import type { BrowserContext, Page } from '@playwright/test';
import { backToSetup } from '../support/board-fit.js';
import { field, pass, send } from '../support/guesses.js';
import { type OpenPhone, expect, test } from '../support/phones.js';
import { join, startSession } from '../support/session.js';

/** The "Phone during a Round" artboard's size. */
const PHONE = { width: 390, height: 844 };

/** The names of the CSS animations running on `page`, sorted, without Angular's scoping prefix. */
async function runningAnimations(page: Page): Promise<string[]> {
  const names = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === 'running')
      .map((animation) => (animation as CSSAnimation).animationName.replace(/^.*_/, '')),
  );
  return names.sort();
}

/**
 * Starts a Session with Alice on a 390×844 phone and Bob on a Pixel, each with their own storage, so
 * the Round waits for both,
 * then starts the first Round and waits until Alice's phone counts down.
 */
async function startRound(
  host: Page,
  context: BrowserContext,
  openPhone: OpenPhone,
): Promise<{ alice: Page; bob: Page }> {
  await host.goto('/host');
  await startSession(host);
  const alice = await context.newPage();
  await alice.setViewportSize(PHONE);
  await alice.goto('/play');
  await join(alice, 'Alice');
  const bob = await openPhone('pixel', '/play');
  await join(bob, 'Bob');
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(alice.locator('[data-countdown]')).toBeVisible();
  await alice.evaluate(() => document.fonts.ready);
  return { alice, bob };
}

/** Ends the Round with Bob done too, then leaves the Session in Setup for the next scenario. */
async function finish(host: Page, bob: Page): Promise<void> {
  await pass(bob, 'title');
  await pass(bob, 'artist');
  await expect(host.locator('[data-phase]')).toHaveText('Reveal');
  await backToSetup(host);
}

test('The Round screen shows the dance-party look, on the beat, and fits a phone', async ({
  page: host,
  context,
  openPhone,
}) => {
  const { alice, bob } = await startRound(host, context, openPhone);

  await expect(alice.locator('.screen')).toHaveCSS('background-color', 'rgb(20, 5, 46)');
  await expect(alice.locator('[data-you]')).toHaveText(/Alice\s*0 points/);
  await expect(alice.getByRole('timer', { name: 'Seconds left' })).toBeVisible();
  await expect(alice.locator('[data-bars] i')).toHaveCount(20);

  // The heading and the phase stay for screen readers, out of sight.
  const heading = alice.getByRole('heading', { name: 'Player Controller', level: 1 });
  await expect(heading).toBeAttached();
  expect((await heading.boundingBox())!.width).toBeLessThanOrEqual(1);

  // Every button is a comfortable touch target, and nothing runs off the screen.
  for (const button of await alice.getByRole('button').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const tip = await alice
    .getByText('Keep your screen on so you stay in the Session.')
    .boundingBox();
  expect(tip!.y + tip!.height).toBeLessThanOrEqual(PHONE.height);
  const screen = alice.locator('.screen');
  expect(await screen.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);

  // The ring pulses and spins, and the 20 bars bounce.
  expect(await runningAnimations(alice)).toEqual(['beat', ...Array<string>(20).fill('eq'), 'spin']);

  // With the on-screen keyboard open, about 400 px are left: the screen scrolls, so the Sends and
  // Passes below stay in reach.
  await alice.setViewportSize({ width: PHONE.width, height: 400 });
  expect(await screen.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
    true,
  );

  // Once both fields lock, the phone says so with the Board's counts; only the loops keep running.
  await send(alice, 'title', 'Some title');
  await pass(alice, 'artist');
  await expect(field(alice, 'title')).toContainText('Some title');
  await expect(field(alice, 'artist')).toContainText('You passed');
  await expect(alice.locator('[data-locked-in]')).toHaveText(
    /You’re locked in\s*1 of 2 are done\. Watch the TV\./,
  );
  await expect.poll(() => runningAnimations(alice)).not.toContain('lock');

  await finish(host, bob);
});

test('Nothing on the Round screen moves under reduced motion', async ({
  page: host,
  context,
  openPhone,
}) => {
  const { alice, bob } = await startRound(host, context, openPhone);
  await alice.emulateMedia({ reducedMotion: 'reduce' });

  await send(alice, 'title', 'Some title');
  await pass(alice, 'artist');
  await expect(alice.locator('[data-locked-in]')).toBeVisible();

  expect(await alice.evaluate(() => document.getAnimations().length)).toBe(0);

  await finish(host, bob);
});
