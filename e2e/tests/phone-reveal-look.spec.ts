import type { Page } from '@playwright/test';
import { animationSettled, backToSetup } from '../support/board-fit.js';
import { expect, test } from '../support/phones.js';
import { type RoundPlayer, playRoundToReveal } from '../support/reveal.js';

/** The "Phone: Reveal" artboard's size. */
const PHONE = { width: 390, height: 844 };

/** A wrong Artist Guess as long as a Guess may be, in one unbroken word: nothing may spill. */
const LONGEST_GUESS = 'W'.repeat(200);

/**
 * Alice gets the Title right first, for +3, and sends the longest wrong Artist; Bob passes both.
 * Bob joined second, so the Board shows him in the second neon colour.
 */
const PLAYERS: RoundPlayer[] = [
  { nickname: 'Alice', guess: ({ title }) => ({ title, artist: LONGEST_GUESS }) },
  { nickname: 'Bob', guess: () => ({ title: null, artist: null }) },
];

/** The parts of the phone's Reveal that reach past the screen's left or right edge. */
function spilled(phone: Page): Promise<string[]> {
  return phone.evaluate(
    (width) =>
      [...document.querySelectorAll('bs-phone-reveal *')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && (box.left < -0.5 || box.right > width + 0.5);
        })
        .map((element) => `${element.tagName.toLowerCase()}.${element.className}`),
    PHONE.width,
  );
}

test('The phone’s Reveal shows the Player’s own Grade, rows and rank, and fits a 390×844 phone', async ({
  page: host,
  context,
  openPhone,
}) => {
  test.setTimeout(90_000);
  const board = await context.newPage();
  const { phones } = await playRoundToReveal({ host, board, openPhone }, PLAYERS);
  const [alice, bob] = phones;
  await alice.setViewportSize(PHONE);

  // The Grade is coloured like the Board's Grade badge for it.
  const grade = alice.locator('[data-your-grade]');
  await expect(grade).toHaveText('Great');
  const badge = await board
    .locator('[data-revealed-guesses] > li', { hasText: 'Alice' })
    .locator('[data-grade]')
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect(grade).toHaveCSS('color', badge);
  await expect(alice.locator('[data-your-points]')).toHaveText('+3');

  // Alice's avatar is in her neon colour, the Board's first.
  await expect(alice.locator('[data-player-avatar]')).toHaveCSS(
    'background-color',
    'rgb(255, 46, 147)',
  );
  await expect(alice.locator('[data-you]')).toHaveText('Alice 3 points');

  // Only Alice's own rows, with each field's points and no ✓ character.
  const rows = alice.locator('[data-your-guess]');
  await expect(rows).toHaveCount(2);
  await expect(rows.locator('[data-field-points]')).toHaveText(['+3', '0']);
  await expect(rows.getByRole('img', { name: 'Right' }).locator('svg')).toHaveCount(1);
  await expect(rows.getByRole('img', { name: 'Wrong' })).toHaveCount(1);
  await expect(alice.locator('bs-phone-reveal')).not.toContainText('Bob');
  await expect(alice.locator('bs-phone-reveal')).not.toContainText('✓');
  await expect(alice.locator('[data-your-rank]')).toHaveText("You're number 1 of 2");
  await expect(bob.locator('[data-your-rank]')).toHaveText("You're number 2 of 2");

  // Once the rows have slid in, nothing reaches past the screen's edges, the longest Guess included.
  await animationSettled(alice, 'slide-in');
  expect(await spilled(alice)).toEqual([]);
  expect(
    await alice.evaluate(() => {
      const screen = document.querySelector('.screen')!;
      return screen.scrollWidth - screen.clientWidth;
    }),
  ).toBe(0);

  // The burst behind the Grade keeps pulsing.
  const running = await alice.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === 'running')
      .map((animation) => (animation as CSSAnimation).animationName.replace(/^.*_/, '')),
  );
  expect(running).toContain('burst');

  await backToSetup(host);
});

test('Nothing on the phone’s Reveal moves under reduced motion', async ({
  page: host,
  context,
  openPhone,
}) => {
  test.setTimeout(90_000);
  const board = await context.newPage();
  const { phones } = await playRoundToReveal({ host, board, openPhone }, PLAYERS);
  const [alice] = phones;

  await alice.emulateMedia({ reducedMotion: 'reduce' });
  await alice.reload();
  await expect(alice.locator('[data-your-grade]')).toHaveText('Great');

  expect(await alice.evaluate(() => document.getAnimations().length)).toBe(0);

  await backToSetup(host);
});
