import type { Page, TestInfo } from '@playwright/test';
import { NICKNAME_LIMITS } from '@blindspot/shared';
import { expect, test } from '../support/phones.js';
import { currentTrack, field, pass } from '../support/guesses.js';
import { playRoundToReveal } from '../support/reveal.js';
import { join, showFinalResults, startSession } from '../support/session.js';
import { TV_SIZES, animationSettled, attachScreenshot } from '../support/board-fit.js';

/** Three winners, each Nickname as wide as one can be: 16 W's, then 16 M's, then 16 Q's. */
const WINNERS = ['W', 'M', 'Q'].map((letter) => letter.repeat(NICKNAME_LIMITS.max));

/** Nine more Players with 16-character Nicknames: the first three score a point, the rest none. */
const OTHERS = Array.from(
  { length: 9 },
  (_, index) => `WWWWWWWWWWWWW ${String(index + 4).padStart(2, '0')}`,
);

/** What the Board's Results measure at one size: every fault, where one is. */
interface ResultsMeasures {
  /** Each drawn part of the Results that is not wholly inside the Stage. */
  clipped: string[];
  /** Each pair of the heading, the podium's content and the strip that overlap. */
  overlaps: string[];
  /** How far the strip reaches into the dance floor, in canvas px. */
  intoFloor: number;
  /** Whether the heading's text runs past its own box. */
  headingSpills: boolean;
  /** Each step whose rank runs past its block. */
  spilledRanks: string[];
}

/** Measures the Board's Results as the TV draws them. */
function measure(board: Page): Promise<ResultsMeasures> {
  return board.evaluate(() => {
    const px = Math.min(innerWidth / 1920, innerHeight / 1080);
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    const results = document.querySelector('bs-board-results .results')!;
    const box = (selector: string) => results.querySelector(selector)!.getBoundingClientRect();

    const clipped = [...results.querySelectorAll('*')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        if (element.closest('.visually-hidden')) return false;
        // Half a pixel of slack for subpixel layout.
        return (
          rect.top < stage.top - 0.5 ||
          rect.left < stage.left - 0.5 ||
          rect.bottom > stage.bottom + 0.5 ||
          rect.right > stage.right + 0.5
        );
      })
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}`);

    // The podium's content: from its highest avatar down to its steps' feet.
    const stepParts = [...results.querySelectorAll('[data-podium] .step > *')].map((part) =>
      part.getBoundingClientRect(),
    );
    const podium = {
      top: Math.min(...stepParts.map(({ top }) => top)),
      bottom: Math.max(...stepParts.map(({ bottom }) => bottom)),
    };
    const heading = box('h2');
    const strip = box('[data-rest]');
    const overlaps = [
      heading.bottom > podium.top + 0.5 ? 'heading over podium' : '',
      podium.bottom > strip.top + 0.5 ? 'podium over strip' : '',
    ].filter(Boolean);

    const floor = document.querySelector('.floor')!.getBoundingClientRect();
    const h2 = results.querySelector('h2')!;

    const spilledRanks = [...results.querySelectorAll('[data-step-block]')]
      .filter((block) => {
        const outer = block.getBoundingClientRect();
        const inner = block.querySelector('.step-rank')!.getBoundingClientRect();
        return inner.bottom > outer.bottom + 0.5 || inner.top < outer.top - 0.5;
      })
      .map((block) => block.textContent?.trim() ?? '');

    return {
      clipped,
      overlaps,
      intoFloor: Math.max(0, strip.bottom - floor.top) / px,
      headingSpills: h2.scrollWidth > h2.clientWidth + 1,
      spilledRanks,
    };
  });
}

/**
 * Checks the Results fit the Board at each TV size: nothing clipped, the heading, the podium and
 * the strip apart, the strip clear of the dance floor, the heading and each rank inside their box.
 * Attaches a screenshot of each size.
 */
async function expectResultsFit(board: Page, testInfo: TestInfo, name: string): Promise<void> {
  for (const size of TV_SIZES) {
    await board.setViewportSize(size);
    await animationSettled(board, 'rise');
    await animationSettled(board, 'slide-up');
    const measures = await measure(board);
    const at = `${size.width}×${size.height}`;

    expect(measures.clipped, at).toEqual([]);
    expect(measures.overlaps, at).toEqual([]);
    expect(measures.intoFloor, at).toBe(0);
    expect(measures.headingSpills, at).toBe(false);
    expect(measures.spilledRanks, at).toEqual([]);

    await attachScreenshot(board, testInfo, `${name}-${size.width}x${size.height}.png`);
  }
}

test('The Board fits the Results of 12 Players, three of them tied winners with the longest Nicknames', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(120_000);
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);

  const phones: Page[] = [];
  for (const nickname of [...WINNERS, ...OTHERS]) {
    const phone = await openPhone('pixel', '/play');
    await join(phone, nickname);
    phones.push(phone);
  }

  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(field(phones[0], 'title').getByRole('textbox')).toBeVisible();
  const track = await currentTrack(host);
  // Only Drafts, which the Round's early end auto-submits: each right one scores a point and
  // counts as the full Round length, so the three winners tie on points and on time.
  for (const [index, phone] of phones.entries()) {
    if (index < 3) {
      await field(phone, 'title').getByRole('textbox').fill(track.title);
      await field(phone, 'artist').getByRole('textbox').fill(track.artist);
    } else if (index < 6) {
      await field(phone, 'artist').getByRole('textbox').fill(track.artist);
    } else {
      await pass(phone, 'title');
      await pass(phone, 'artist');
    }
  }
  // Each Draft reaches the server a moment after it is typed.
  await phones[5].waitForTimeout(1_000);
  await host.getByRole('button', { name: 'End Round early' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Reveal');
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');

  await expect(board.locator('h2')).toHaveText(
    `${WINNERS[0]}, ${WINNERS[1]} and ${WINNERS[2]} win`,
  );
  await expect(board.locator('[data-podium] [data-rank]')).toHaveCount(1);
  await expect(board.locator('[data-rank="1"] .nickname')).toHaveText(WINNERS);
  await expect(board.locator('[data-rank="1"] [data-step-points]')).toHaveText('2 points');
  await expect(board.locator('[data-rank="1"] [data-step-block]')).toHaveText('1');
  const rest = board.locator('[data-rest] li');
  await expect(rest).toHaveCount(9);
  await expect(rest.first()).toHaveText(`4 ${OTHERS[0]} 1 point`, { useInnerText: true });
  await expect(rest.last()).toHaveText(`7 ${OTHERS[8]} 0 points`, { useInnerText: true });
  // The shared Stage backdrop shows, with the rays and the confetti, all hidden from screen readers.
  for (const part of ['.beam', '.floor', '[data-rays]', '[data-confetti]']) {
    await expect(board.locator(part).first()).toBeAttached();
  }
  await expect(board.locator('[data-rays]')).toHaveAttribute('aria-hidden', 'true');
  await expect(board.locator('[data-confetti] i')).toHaveCount(48);
  await expect(board.getByText('Results Theme')).toHaveCount(0);

  await expectResultsFit(board, testInfo, 'tied');

  // Under Reduce Motion nothing on the Board moves, and the rays and the confetti are gone.
  await board.emulateMedia({ reducedMotion: 'reduce' });
  expect(
    await board.evaluate(
      () => document.getAnimations().filter(({ playState }) => playState === 'running').length,
    ),
  ).toBe(0);
  await expect(board.locator('[data-rays]')).toBeHidden();
  await expect(board.locator('[data-confetti]')).toBeHidden();
  await attachScreenshot(board, testInfo, 'tied-reduced-motion.png');
  await board.emulateMedia({ reducedMotion: null });

  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});

test('The Board fits the Results of 12 Players on a podium of three steps, the rest in the strip', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(120_000);
  const board = await context.newPage();
  const players = [...WINNERS, ...OTHERS];

  // The first three get both fields right, in turn, so they score 6, 4 and 2 points; the rest pass.
  await playRoundToReveal(
    { host, board, openPhone },
    players.map((nickname, index) => ({
      nickname,
      guess: (track) => (index < 3 ? track : { title: null, artist: null }),
    })),
  );
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');

  await expect(board.locator('h2')).toHaveText(`${WINNERS[0]} wins`);
  const steps = board.locator('[data-podium] [data-rank]');
  await expect(steps.locator('[data-step-block]')).toHaveText(['1', '2', '3']);
  await expect(steps.locator('[data-step-points]')).toHaveText([
    '6 points',
    '4 points',
    '2 points',
  ]);
  await expect(board.locator('[data-rest] li')).toHaveCount(9);
  // Each step's avatar is as large as the others.
  const sizes = await board
    .locator('[data-podium] [data-player-avatar]')
    .evaluateAll((avatars) => avatars.map((avatar) => (avatar as HTMLElement).offsetWidth));
  expect(new Set(sizes).size).toBe(1);

  await expectResultsFit(board, testInfo, 'podium');

  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
