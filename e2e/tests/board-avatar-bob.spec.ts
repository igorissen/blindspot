import type { Locator } from '@playwright/test';
import { expect, test } from '../support/phones.js';
import { join, showFinalResults, startSession } from '../support/session.js';

/** Two Players, who guess nothing, so both share the podium's top step. */
const PLAYERS = ['Ada', 'Bo'];

/** What runs on an avatar: each CSS animation's keyframe transforms and where it is in its cycle. */
interface Running {
  transforms: string[];
  progress: number;
}

/**
 * The CSS animations running on each avatar. An animation whose name reaches no `@keyframes` never
 * runs, so an avatar that doesn't bob has none.
 */
function running(avatars: Locator): Promise<Running[][]> {
  return avatars.evaluateAll((elements) =>
    elements.map((element) =>
      element
        .getAnimations()
        .filter((animation) => animation.playState === 'running')
        .map((animation) => {
          const effect = animation.effect as KeyframeEffect;
          return {
            transforms: effect.getKeyframes().map((keyframe) => String(keyframe['transform'])),
            progress: effect.getComputedTiming().progress ?? 0,
          };
        }),
    ),
  );
}

/** No avatar moves under reduced motion. */
async function expectStill(avatars: Locator): Promise<void> {
  await expect(avatars).toHaveCount(PLAYERS.length);
  expect(await running(avatars)).toEqual([[], []]);
}

/**
 * Each avatar bobs: it runs one animation whose keyframes move it, and the second is one beat,
 * half of the 1 s bob, behind the first, as the design's alternate avatars are.
 */
async function expectBobbing(avatars: Locator): Promise<void> {
  await expect(avatars).toHaveCount(PLAYERS.length);
  const [first, second] = await running(avatars);
  for (const animations of [first, second]) {
    expect(animations).toHaveLength(1);
    expect(animations[0].transforms.some((transform) => /translateY/.test(transform))).toBe(true);
  }
  const apart = (((first[0].progress - second[0].progress) % 1) + 1) % 1;
  expect(apart).toBeCloseTo(0.5, 1);
}

test('The Board’s avatars bob on the beat in Joining and on the podium, unless motion is reduced', async ({
  page: host,
  context,
  openPhone,
}) => {
  test.setTimeout(90_000);
  const board = await context.newPage();
  const stillBoard = await context.newPage();
  await stillBoard.emulateMedia({ reducedMotion: 'reduce' });
  await board.goto('/board');
  await stillBoard.goto('/board');
  await host.goto('/host');
  await startSession(host);
  for (const nickname of PLAYERS) await join(await openPhone('pixel', '/play'), nickname);

  const lobby = '.players [data-player-avatar]';
  await expectBobbing(board.locator(lobby));
  await expectStill(stillBoard.locator(lobby));

  // End Session mid-Round reveals it, then shows the Final results: both Players tie on 0 points.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Round');
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');

  const podium = '[data-podium] [data-player-avatar]';
  await expectBobbing(board.locator(podium));
  await expectStill(stillBoard.locator(podium));

  // Leave the server's one Session in Setup for the next scenario.
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
