import type { Page } from '@playwright/test';
import { NICKNAME_LIMITS } from '@blindspot/shared';
import { animationSettled, attachScreenshot } from '../support/board-fit.js';
import { expect, test } from '../support/phones.js';
import { type RoundPlayer, playRoundToReveal } from '../support/reveal.js';
import { showFinalResults } from '../support/session.js';

/** The "Phone: final results" artboard's size. */
const PHONE = { width: 390, height: 844 };

/** A Nickname as long as a Nickname may be, in one unbroken word: nothing may spill. */
const longest = (letter: string) => letter.repeat(NICKNAME_LIMITS.max);

/** Three Players who all pass, so all three share rank 1 with 0 points. */
const PLAYERS: RoundPlayer[] = ['W', 'M', 'Q'].map((letter) => ({
  nickname: longest(letter),
  guess: () => ({ title: null, artist: null }),
}));

/**
 * The parts of the phone's Results that reach past the screen's left or right edge. The confetti is
 * left out: its box clips the pieces that fall across an edge.
 */
function spilled(phone: Page): Promise<string[]> {
  return phone.evaluate(
    (width) =>
      [...document.querySelectorAll('bs-phone-results *:not([data-confetti], [data-confetti] *)')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && (box.left < -0.5 || box.right > width + 0.5);
        })
        .map((element) => `${element.tagName.toLowerCase()}.${element.className}`),
    PHONE.width,
  );
}

/** Plays a Round everyone passes, then shows the Final results: the phones show their Results. */
async function tiedAtResults({
  host,
  board,
  openPhone,
}: Parameters<typeof playRoundToReveal>[0]): Promise<Page[]> {
  const { phones } = await playRoundToReveal({ host, board, openPhone }, PLAYERS);
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');
  return phones;
}

/** Leaves the shared server in Setup for the next scenario. */
async function newSession(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
}

test('The phone’s Results show the rank, the Players tied with, and fit a 390×844 phone', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(90_000);
  const board = await context.newPage();
  const [first] = await tiedAtResults({ host, board, openPhone });
  await first.setViewportSize(PHONE);

  // The fonts are bundled: reloading the Results asks no font host for them.
  const fontHosts: string[] = [];
  first.on('request', (request) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) fontHosts.push(request.url());
  });
  await first.reload();

  await expect(first.locator('[data-rank-heading]')).toHaveText('You won!');
  await expect(first.locator('[data-final-rank]')).toHaveText('1');
  await expect(first.locator('[data-final-points]')).toHaveText('out of 3, with 0 points');
  // The circle is in the Player's own neon colour, the Board's first, as is their avatar.
  await expect(first.locator('[data-rank-circle]')).toHaveCSS(
    'background-color',
    'rgb(255, 46, 147)',
  );
  await expect(first.locator('[data-player-avatar]')).toHaveCSS(
    'background-color',
    'rgb(255, 46, 147)',
  );
  await expect(first.locator('[data-winner-label]')).toHaveText('Tied with');
  await expect(first.locator('[data-winners]')).toHaveText(
    `${longest('M')} and ${longest('Q')}, 0 points`,
  );
  await expect(first.getByText('Keep your screen on so you stay in the Session.')).toBeVisible();
  await expect(first.locator('[data-confetti]')).toHaveAttribute('aria-hidden', 'true');

  // Once the card has slid up, nothing reaches past the screen's edges, the longest Nicknames included.
  await animationSettled(first, 'up');
  expect(await spilled(first)).toEqual([]);
  expect(
    await first.evaluate(() => {
      const screen = document.querySelector('bs-play-page .screen')!;
      return screen.scrollWidth - screen.clientWidth;
    }),
  ).toBe(0);
  expect(fontHosts).toEqual([]);
  await attachScreenshot(first, testInfo, 'phone-results.png');

  await newSession(host);
});

test('Nothing on the phone’s Results moves under reduced motion', async ({
  page: host,
  context,
  openPhone,
}) => {
  test.setTimeout(90_000);
  const board = await context.newPage();
  const [first] = await tiedAtResults({ host, board, openPhone });

  await first.emulateMedia({ reducedMotion: 'reduce' });
  await first.reload();
  await expect(first.locator('[data-final-rank]')).toHaveText('1');

  expect(await first.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(first.locator('[data-confetti]')).toBeHidden();

  await newSession(host);
});
