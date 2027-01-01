import { type Page } from '@playwright/test';
import { backToSetup } from '../support/board-fit.js';
import { type OpenPhone, expect, test } from '../support/phones.js';
import { join, startSession } from '../support/session.js';

/** The "Host: Joining" artboard's width, and a narrow laptop window. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

const PINK = 'rgb(255, 46, 147)';
const CYAN = 'rgb(31, 229, 255)';
const YELLOW = 'rgb(255, 210, 63)';
const CORAL_TEXT = 'rgb(255, 143, 131)';
/** An offline Player's avatar. */
const GREY = 'rgb(58, 36, 104)';

/** Starts a Session with Alice and Bob joined, still in Joining. */
async function joinTwo(host: Page, openPhone: OpenPhone) {
  await host.goto('/host');
  await host.evaluate(() => document.fonts.ready);
  await startSession(host);
  const alice = await openPhone('iphone', '/play');
  await join(alice, 'Alice');
  const bob = await openPhone('pixel', '/play');
  await join(bob, 'Bob');
  await expect(host.locator('[data-players] li')).toHaveCount(2);
  return { alice, bob };
}

/** Plays Round 1, then leaves the Session in Setup, with no Players, for the next scenario. */
async function finish(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Round');
  await backToSetup(host);
}

test('Joining and the Players panel match the "Host: Joining" artboard at 1440 px', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(WIDE);
  const { alice, bob } = await joinTwo(host, openPhone);

  // "Joining" over the locked Playlist, then the dashed tip.
  const heading = host.getByRole('heading', { name: 'Joining', level: 2 });
  await expect(heading).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(heading).toHaveCSS('font-size', '40px');
  await expect(host.getByText('Neon Nights · 7 tracks, locked')).toBeVisible();
  const tip = host.getByText(
    'Players join from the QR code on the TV. Start the first Round once everyone is in.',
  );
  await expect(tip).toHaveCSS('border-top-style', 'dashed');

  // The Up next card: the eyebrow, the title in pink and the artists in cyan, Skip on the right.
  const upNext = host.locator('[data-up-next]');
  await expect(upNext.getByRole('heading', { name: 'Up next · only you see it' })).toBeVisible();
  await expect(upNext.locator('[data-track] strong')).toHaveCSS('color', PINK);
  await expect(upNext.locator('[data-track] span')).toHaveCSS('color', CYAN);
  const skip = (await upNext.getByRole('button', { name: 'Skip' }).boundingBox())!;
  const card = (await upNext.boundingBox())!;
  expect(skip.x + skip.width).toBeCloseTo(card.x + card.width - 22, 0);

  // The Players panel on the right: how many joined, then each Player's row.
  const panel = host.getByRole('region', { name: /Players/ });
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText(/Players\s*2 joined/);
  const main = (await host.locator('main').boundingBox())!;
  expect((await panel.boundingBox())!.x).toBeGreaterThan(main.x + main.width);
  const aliceRow = panel.getByRole('listitem').filter({ hasText: 'Alice' });
  await expect(aliceRow).toContainText('Online');
  await expect(aliceRow.locator('[data-points]')).toHaveText('0 points');
  await expect(aliceRow.locator('[data-points]')).toHaveCSS('color', YELLOW);
  const avatarOnPhone = await alice
    .locator('[data-player-avatar]')
    .evaluate((avatar) => getComputedStyle(avatar).backgroundColor);
  await expect(aliceRow.locator('[data-player-avatar]')).toHaveCSS(
    'background-color',
    avatarOnPhone,
  );
  const remove = aliceRow.getByRole('button', { name: 'Remove Alice' });
  await expect(remove).toHaveCSS('color', CORAL_TEXT);
  expect((await remove.boundingBox())!.width).toBe(44);

  // An offline Player's avatar goes grey.
  await bob.close();
  const bobRow = panel.getByRole('listitem').filter({ hasText: 'Bob' });
  await expect(bobRow).toContainText('Offline');
  await expect(bobRow.locator('[data-player-avatar]')).toHaveCSS('background-color', GREY);

  // Remove confirms in the modal, focus moving in and, on Cancel, back to the Remove button.
  await remove.focus();
  await host.keyboard.press('Enter');
  await expect(host.getByRole('alertdialog', { name: 'Remove Alice?' })).toContainText(
    'Their phone goes back to the join screen. Joining again makes them a new Player with no points.',
  );
  await expect(host.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await host.getByRole('button', { name: 'Cancel' }).click();
  await expect(host.getByRole('alertdialog')).toHaveCount(0);
  await expect(remove).toBeFocused();

  await finish(host);
});

test('In a narrow window Joining stacks the Players below, with nothing sideways', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(NARROW);
  await joinTwo(host, openPhone);

  const panel = (await host.getByRole('region', { name: /Players/ }).boundingBox())!;
  const main = (await host.locator('main').boundingBox())!;
  expect(panel.y).toBeGreaterThanOrEqual(main.y + main.height);
  expect(
    await host.evaluate(() => {
      const console = document.querySelector('.console')!;
      return console.scrollWidth - console.clientWidth;
    }),
  ).toBe(0);

  await finish(host);
});
