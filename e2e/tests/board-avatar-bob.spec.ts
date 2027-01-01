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

/** How each avatar moves on the beat: what its keyframes change, and how far apart the two run. */
interface OnBeatMove {
  /** Matches a transform in the animation's keyframes. */
  transform: RegExp;
  /** How far the second avatar's phase is behind the first's, as a share of the cycle. */
  apart: number;
}

/** In Joining, alternate avatars bob up and back one beat, half of the 1 s bob, apart. */
const BOB: OnBeatMove = { transform: /translateY/, apart: 0.5 };

/** On the podium, the avatars pulse together on the beat. */
const PULSE: OnBeatMove = { transform: /scale/, apart: 0 };

/** Each avatar runs one animation whose keyframes move it, on the beat `move` describes. */
async function expectOnBeat(avatars: Locator, move: OnBeatMove): Promise<void> {
  await expect(avatars).toHaveCount(PLAYERS.length);
  const [first, second] = await avatarAnimations(avatars);
  for (const animations of [first, second]) {
    expect(animations).toHaveLength(1);
    expect(animations[0].transforms.some((transform) => move.transform.test(transform))).toBe(true);
  }
  // Each avatar takes its phase from the snapshot it is created in: in Joining the second Player
  // joins on a later snapshot, whose clock offset may differ by a few milliseconds.
  // How far the gap is from the one expected, as a share of the cycle, between -0.5 and 0.5.
  const offBeat = ((((first[0].phase - second[0].phase - move.apart) % 1) + 1.5) % 1) - 0.5;
  expect(Math.abs(offBeat)).toBeLessThan(0.05);
}

test('The Board’s avatars bob in Joining and pulse on the podium, on the beat, unless motion is reduced', async ({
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
  await expectOnBeat(board.locator(joining), BOB);
  await expectStillUnderReducedMotion(board, board.locator(joining));

  // End Session mid-Round reveals it, then shows the Final results: both Players tie on 0 points.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Round');
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');

  const podium = '[data-podium] [data-player-avatar]';
  await expectOnBeat(board.locator(podium), PULSE);
  await expectStillUnderReducedMotion(board, board.locator(podium));

  // Leave the server's one Session in Setup for the next scenario.
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
