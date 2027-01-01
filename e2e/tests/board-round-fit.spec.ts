import type { Page, TestInfo } from '@playwright/test';
import { pass, send } from '../support/guesses.js';
import { type OpenPhone, expect, test } from '../support/phones.js';
import { join, showFinalResults, startSession } from '../support/session.js';

/** The TV sizes the Board must fit during a Round: 16:9, 16:10 and 4K, which scales the same canvas. */
const TV_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1920, height: 1200 },
  { width: 3840, height: 2160 },
];

/** `count` Nicknames as wide as one can be: 16 characters, every one starting with W. */
function nicknames(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `WWWWWWWWWWWWW ${String(index + 1).padStart(2, '0')}`,
  );
}

/**
 * Opens the Board and the Host Console, starts a fresh Session, joins `nicknames` each from their
 * own phone and starts the first Round. The first Player sends their Title and passes their Artist,
 * so their card is done. It waits until the Board shows the countdown.
 */
async function startRoundWith(
  { host, board, openPhone }: { host: Page; board: Page; openPhone: OpenPhone },
  nicknames: string[],
): Promise<void> {
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);
  const phones: Page[] = [];
  for (const nickname of nicknames) {
    const phone = await openPhone('pixel', '/play');
    await join(phone, nickname);
    phones.push(phone);
  }
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(board.locator('[data-countdown]')).toBeVisible();
  await send(phones[0], 'title', 'Some title');
  await pass(phones[0], 'artist');
  await expect(board.locator('[data-race] li[data-done]')).toHaveCount(1);
  await stampsSettled(board);
}

/** Waits until every sent field has finished stamping in, so it is measured at its full size. */
async function stampsSettled(board: Page): Promise<void> {
  await board.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          !(animation as CSSAnimation).animationName.endsWith('stamp') ||
          animation.playState === 'finished',
      ),
  );
}

/** Ends the Round early, then the Session, leaving it in Setup for the next scenario. */
async function backToSetup(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'End Round early' }).click();
  await showFinalResults(host);
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
}

/** What the Board's Round measures at one size, in canvas px where it says so. */
interface RoundMeasures {
  /** Each drawn part of the Round that is not wholly inside the Stage. */
  clipped: string[];
  /** Each pair of the Round's blocks (header, countdown, prompt, race) that overlap. */
  overlaps: string[];
  /** Each race card's part that spills out of its card. */
  spilled: string[];
  /** How far the race's bottom edge is above the dance floor's top edge, in canvas px. */
  clearOfFloor: number;
  /** The race cards' horizontal centre minus the Stage's, in canvas px. */
  raceOffCentre: number;
}

/** Measures the Board's Round as the TV draws it. */
function measure(board: Page): Promise<RoundMeasures> {
  return board.evaluate(() => {
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    // One canvas px, as the Board's --px works it out.
    const px = Math.min(innerWidth / 1920, innerHeight / 1080);
    const round = document.querySelector('.round')!;
    const visible = (element: Element) => !element.closest('.visually-hidden');
    // Half a pixel of slack for subpixel layout.
    const inside = (inner: DOMRect, outer: DOMRect) =>
      inner.top >= outer.top - 0.5 &&
      inner.left >= outer.left - 0.5 &&
      inner.bottom <= outer.bottom + 0.5 &&
      inner.right <= outer.right + 0.5;
    const name = (element: Element) => `${element.tagName.toLowerCase()}.${element.className}`;

    const clipped = [...round.querySelectorAll('*')]
      .filter(visible)
      .filter((element) => !inside(element.getBoundingClientRect(), stage))
      .map(name);

    const blocks = ['.round-head', '.clock', '.prompt', '[data-race]'].map((selector) => ({
      selector,
      box: round.querySelector(selector)!.getBoundingClientRect(),
    }));
    const overlaps = blocks.flatMap((upper, index) =>
      blocks
        .slice(index + 1)
        .filter(({ box }) => box.top < upper.box.bottom - 0.5)
        .map(({ selector }) => `${upper.selector} / ${selector}`),
    );

    const spilled = [...round.querySelectorAll('[data-race] li')].flatMap((card) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll('[data-mark], .nickname, .avatar')]
        .filter((part) => !inside(part.getBoundingClientRect(), box))
        .map(name);
    });

    const cards = [...round.querySelectorAll('[data-race] li')].map((card) =>
      card.getBoundingClientRect(),
    );
    const left = Math.min(...cards.map((box) => box.left));
    const right = Math.max(...cards.map((box) => box.right));
    const bottom = Math.max(...cards.map((box) => box.bottom));
    const floor = document.querySelector('.floor')!.getBoundingClientRect();

    return {
      clipped,
      overlaps,
      spilled,
      clearOfFloor: (floor.top - bottom) / px,
      raceOffCentre: ((left + right) / 2 - (stage.left + stage.right) / 2) / px,
    };
  });
}

/**
 * Checks the Round fits the Board at each TV size, clear of the dance floor, its race cards centred.
 * Attaches a screenshot of each size.
 */
async function expectRoundFits(board: Page, players: number, testInfo: TestInfo): Promise<void> {
  for (const size of TV_SIZES) {
    await board.setViewportSize(size);
    const measures = await measure(board);
    const at = `${size.width}×${size.height}`;

    expect(measures.clipped, at).toEqual([]);
    expect(measures.overlaps, at).toEqual([]);
    expect(measures.spilled, at).toEqual([]);
    expect(measures.clearOfFloor, at).toBeGreaterThanOrEqual(0);
    expect(Math.abs(measures.raceOffCentre), at).toBeLessThan(1);

    const name = `round-${players}-players-${size.width}x${size.height}.png`;
    const path = testInfo.outputPath(name);
    await board.screenshot({ path });
    await testInfo.attach(name, { path, contentType: 'image/png' });
  }
}

/** Every animation running on the Board's Round, as `name` of the element that runs it. */
function roundAnimations(board: Page): Promise<string[]> {
  return board.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target;
        return !!target?.closest('.round') && animation.playState === 'running';
      })
      .map((animation) => (animation as CSSAnimation).animationName),
  );
}

test('The Board centres the race cards of 2 Players during a Round, under its header and countdown', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(60_000);
  const board = await context.newPage();

  await startRoundWith({ host, board, openPhone }, nicknames(2));

  await expect(board.locator('[data-round-number]')).toHaveText('Round 1 of 7');
  await expect(board.locator('[data-done-count]')).toHaveText('1 of 2 are done');
  await expect(board.locator('[data-bars="pink"] .bar')).toHaveCount(7);
  await expect(board.locator('[data-bars="cyan"] .bar')).toHaveCount(7);
  await expectRoundFits(board, 2, testInfo);

  await backToSetup(host);
});

test('The Board fits a Round of 12 Players, with its header, ring and prompt, on a 16:9, a 16:10 and a 4K TV', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(120_000);
  const board = await context.newPage();

  await startRoundWith({ host, board, openPhone }, nicknames(12));

  await expect(board.locator('[data-race] li')).toHaveCount(12);
  await expect(board.locator('[data-done-count]')).toHaveText('1 of 12 are done');
  // The ring, bars and stamp move on the beat.
  expect(await roundAnimations(board)).toEqual(
    expect.arrayContaining(
      ['pulse', 'spin', 'glow', 'eq'].map((name) => expect.stringMatching(new RegExp(`${name}$`))),
    ),
  );
  await expectRoundFits(board, 12, testInfo);

  // Under Reduce Motion nothing on the Round moves.
  await board.emulateMedia({ reducedMotion: 'reduce' });
  expect(await roundAnimations(board)).toEqual([]);
  await board.emulateMedia({ reducedMotion: null });

  await backToSetup(host);
});
