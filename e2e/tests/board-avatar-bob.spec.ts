import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';
import { join, showFinalResults, startSession } from '../support/session.js';

/** Two Players, who guess nothing, so both share the podium's top step. */
const PLAYERS = ['Ada', 'Bo'];

/**
 * What runs on an avatar: each CSS animation's keyframe transforms, and its phase, how far through
 * its cycle it is, from 0 to 1. The phase counts its delay too: an animation whose `bsOnBeat` delay
 * is still to come is not yet in its cycle, but it is already on the beat.
 */
interface AvatarAnimation {
  transforms: string[];
  phase: number;
}

/**
 * The CSS animations running on each avatar. An animation whose name reaches no `@keyframes` never
 * runs, so an avatar that doesn't bob has none.
 */
function avatarAnimations(avatars: Locator): Promise<AvatarAnimation[][]> {
  return avatars.evaluateAll((elements) =>
    elements.map((element) =>
      element
        .getAnimations()
        .filter((animation) => animation.playState === 'running')
        .map((animation) => {
          const effect = animation.effect as KeyframeEffect;
          const { localTime, duration } = effect.getComputedTiming();
          const cycle = Number(duration);
          const active = Number(localTime) - effect.getTiming().delay!;
          return {
            transforms: effect.getKeyframes().map((keyframe) => String(keyframe['transform'])),
            phase: (((active % cycle) + cycle) % cycle) / cycle,
          };
        }),
    ),
  );
}

/**
 * No avatar moves once the Board's OS asks for reduced motion. The server has one Board, so this
 * switches the same Board's setting, and back. Check the bob first: switching motion back on
 * restarts the avatars' animations off the beat.
 */
async function expectStillUnderReducedMotion(board: Page, avatars: Locator): Promise<void> {
  await board.emulateMedia({ reducedMotion: 'reduce' });
  await expect(avatars).toHaveCount(PLAYERS.length);
  expect(await avatarAnimations(avatars)).toEqual(PLAYERS.map(() => []));
  await board.emulateMedia({ reducedMotion: null });
}

/**
 * Each avatar bobs: it runs one animation whose keyframes move it, and the second is one beat,
 * half of the 1 s bob, behind the first, as the design's alternate avatars are.
 */
async function expectBobbing(avatars: Locator): Promise<void> {
  await expect(avatars).toHaveCount(PLAYERS.length);
  const [first, second] = await avatarAnimations(avatars);
  for (const animations of [first, second]) {
    expect(animations).toHaveLength(1);
    expect(animations[0].transforms.some((transform) => /translateY/.test(transform))).toBe(true);
  }
  // Each avatar takes its phase from the snapshot it is created in: in Joining the second Player
  // joins on a later snapshot, whose clock offset may differ by a few milliseconds.
  const apart = (((first[0].phase - second[0].phase) % 1) + 1) % 1;
  expect(Math.abs(apart - 0.5)).toBeLessThan(0.05);
}

test('The Board’s avatars bob on the beat in Joining and on the podium, unless motion is reduced', async ({
  page: host,
  context,
  openPhone,
}) => {
  test.setTimeout(90_000);
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);
  for (const nickname of PLAYERS) await join(await openPhone('pixel', '/play'), nickname);

  const joining = '.players [data-player-avatar]';
  await expectBobbing(board.locator(joining));
  await expectStillUnderReducedMotion(board, board.locator(joining));

  // End Session mid-Round reveals it, then shows the Final results: both Players tie on 0 points.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Round');
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');

  const podium = '[data-podium] [data-player-avatar]';
  await expectBobbing(board.locator(podium));
  await expectStillUnderReducedMotion(board, board.locator(podium));

  // Leave the server's one Session in Setup for the next scenario.
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
