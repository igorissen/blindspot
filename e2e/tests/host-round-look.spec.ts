import { type Page } from '@playwright/test';
import { backToSetup } from '../support/board-fit.js';
import { pass, send } from '../support/guesses.js';
import { type OpenPhone, expect, test } from '../support/phones.js';
import { join, startSession } from '../support/session.js';

/** The "Host: Round" artboard's width, and a narrow laptop window. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

const PINK = 'rgb(255, 46, 147)';
const CYAN = 'rgb(31, 229, 255)';
const CORAL = 'rgb(255, 107, 91)';

/** The box of the first element `selector` matches on `host`. */
async function box(host: Page, selector: string) {
  return (await host.locator(selector).first().boundingBox())!;
}

/** The names of the CSS animations running on `page`, without Angular's scoping prefix. */
async function runningAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === 'running')
      .map((animation) => (animation as CSSAnimation).animationName.replace(/^.*_/, '')),
  );
}

/** Sets the Round length in the settings drawer, open in Setup; it applies from the next Round. */
async function setRoundLength(host: Page, seconds: number): Promise<void> {
  await host.getByLabel('Round length').fill(String(seconds));
  await expect(host.locator('#settings-drawer output').first()).toHaveText(`${seconds} s`);
}

/** Starts a Session with a Round of `seconds`, Alice and Bob in it, and its first Round playing. */
async function startRound(host: Page, openPhone: OpenPhone, seconds = 30) {
  await host.goto('/host');
  await host.evaluate(() => document.fonts.ready);
  await setRoundLength(host, seconds);
  await startSession(host);
  const alice = await openPhone('iphone', '/play');
  await join(alice, 'Alice');
  const bob = await openPhone('pixel', '/play');
  await join(bob, 'Bob');
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(host.locator('[data-countdown]')).toBeVisible();
  return { alice, bob };
}

/** Ends the Round, then leaves the Session in Setup, at the default Round length, for the next scenario. */
async function finish(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'End Round early' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Reveal');
  await backToSetup(host);
  await setRoundLength(host, 30);
}

test('The Round matches the "Host: Round" artboard at 1440 px', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(WIDE);
  const { alice } = await startRound(host, openPhone, 10);

  // The countdown ring spins beside the Round's heading, the track and Void Round, on the right.
  const ring = host.getByRole('timer');
  await expect(ring).toContainText(/\d+ s left/);
  expect(await runningAnimations(host)).toEqual(['spin']);
  const heading = host.getByRole('heading', { name: 'Round 1', level: 2 });
  await expect(heading).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(heading).toHaveCSS('font-size', '40px');
  await expect(host.getByText('Playing now · only you see it')).toBeVisible();
  const track = host.locator('.round [data-track]');
  await expect(track.locator('strong')).toHaveCSS('color', PINK);
  await expect(track.locator('span')).toHaveCSS('color', CYAN);
  const voidRound = host.getByRole('button', { name: 'Void Round' });
  await expect(voidRound).toHaveCSS('border-color', CORAL);
  const shown = { ring: await ring.boundingBox(), heading: await heading.boundingBox() };
  const voidBox = (await voidRound.boundingBox())!;
  const main = await box(host, 'main');
  expect(shown.ring!.width).toBe(150);
  expect(shown.heading!.x).toBeGreaterThan(shown.ring!.x + shown.ring!.width);
  expect(voidBox.x + voidBox.width).toBeCloseTo(main.x + main.width, 0);

  // The Guesses: avatar and Nickname, then Title under pink and Artist under cyan.
  await send(alice, 'title', 'Midnight');
  await pass(alice, 'artist');
  const guesses = host.getByRole('table', { name: 'Guesses' });
  await expect(guesses.getByRole('columnheader', { name: 'Title' })).toHaveCSS('color', PINK);
  await expect(guesses.getByRole('columnheader', { name: 'Title' })).toHaveCSS(
    'border-bottom-color',
    PINK,
  );
  await expect(guesses.getByRole('columnheader', { name: 'Artist' })).toHaveCSS('color', CYAN);
  const aliceRow = guesses.getByRole('row', { name: /Alice/ });
  await expect(aliceRow.getByRole('rowheader')).toHaveText(/Alice/);
  await expect(aliceRow.getByRole('cell').nth(0)).toHaveText('Midnight');
  await expect(aliceRow.getByRole('cell').nth(1)).toHaveText('Passed');
  await expect(aliceRow.getByRole('cell').nth(1)).toHaveCSS('font-style', 'italic');
  await expect(guesses.getByRole('row', { name: /Bob/ }).getByRole('cell').nth(0)).toHaveText('—');
  const avatarOnPhone = await alice
    .locator('[data-player-avatar]')
    .evaluate((avatar) => getComputedStyle(avatar).backgroundColor);
  await expect(aliceRow.locator('[data-player-avatar]')).toHaveCSS(
    'background-color',
    avatarOnPhone,
  );
  const rowHeight = (await aliceRow.boundingBox())!.height;
  expect(rowHeight).toBeGreaterThanOrEqual(56);

  // Void Round confirms in the modal, focus moving in and, on Esc, back to Void Round.
  await voidRound.click();
  await expect(host.getByRole('alertdialog', { name: 'Void this Round?' })).toContainText(
    'The music stops and the Round scores nothing.',
  );
  await expect(host.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(host.getByRole('button', { name: 'Yes, void it' })).toHaveCSS(
    'background-color',
    CORAL,
  );
  await host.keyboard.press('Escape');
  await expect(host.getByRole('alertdialog')).toHaveCount(0);
  await expect(voidRound).toBeFocused();

  // The number turns pink for the last 5 seconds.
  const number = host.locator('[data-countdown]');
  await expect(number).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(number).toHaveText(/^[1-5]$/, { timeout: 10_000 });
  await expect(number).toHaveCSS('color', PINK);

  await finish(host);
});

test('In a narrow window the Round stacks, with nothing sideways', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(NARROW);
  const { alice } = await startRound(host, openPhone);
  await send(alice, 'title', 'A Guess long enough to run past the end of its column');

  await expect(host.getByRole('table', { name: 'Guesses' })).toBeVisible();
  expect(
    await host.evaluate(() => {
      const console = document.querySelector('.console')!;
      return console.scrollWidth - console.clientWidth;
    }),
  ).toBe(0);
  const table = await box(host, '[data-guesses]');
  expect(table.x + table.width).toBeLessThanOrEqual(NARROW.width);

  await finish(host);
});

test('Nothing in the Round moves under reduced motion, the ring included', async ({
  page: host,
  openPhone,
}) => {
  await host.emulateMedia({ reducedMotion: 'reduce' });
  await startRound(host, openPhone);

  await expect(host.getByRole('timer')).toContainText(/\d+ s left/);
  expect(await host.evaluate(() => document.getAnimations().length)).toBe(0);

  await finish(host);
});
