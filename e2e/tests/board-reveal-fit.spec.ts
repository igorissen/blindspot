import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '../support/phones.js';
import { type RoundPlayer, playRoundToReveal } from '../support/reveal.js';
import { showFinalResults } from '../support/session.js';

/** The TV sizes the Board must fit at the Reveal: 16:9, 16:10 and 4K, which scales the same canvas. */
const TV_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1920, height: 1200 },
  { width: 3840, height: 2160 },
];

/** A Nickname as wide as one can be: 16 W's, the longest a Nickname may be. */
const WIDEST = 'W'.repeat(16);

/** A wrong Guess, long enough to fill its field. */
const LONG_GUESS = 'Somewhere Over The Neon Rainbow Tonight';

/** The Players who get the Title right, by join order: the 4th first, then the 8th. */
const RIGHT_TITLES = [3, 7];

/**
 * `count` Players with 16-character Nicknames, every one starting with W. Those in `RIGHT_TITLES`
 * get the Title right and pass the Artist, so they rank 1st and 2nd with 3 and 2 Points; everyone
 * else sends long wrong Guesses and ties on 0 Points, in join order.
 */
function players(count: number): RoundPlayer[] {
  return Array.from({ length: count }, (_, index) => ({
    nickname: index === 0 ? WIDEST : `WWWWWWWWWWWWW ${String(index + 1).padStart(2, '0')}`,
    guess: ({ title }) =>
      RIGHT_TITLES.includes(index)
        ? { title, artist: null }
        : { title: `${LONG_GUESS} ${index + 1}`, artist: `${LONG_GUESS} band` },
  }));
}

/** What the Board's Reveal measures at one size, in canvas px where it says so. */
interface RevealMeasures {
  layout: string | null;
  /** Each drawn part of the Reveal that is not wholly inside the Stage. */
  clipped: string[];
  /** Each Nickname that is cut short in its row. */
  cutNicknames: string[];
  /** Each Grade badge that spills out of its slot. */
  spilledBadges: string[];
  /** The narrowest Guess field, in canvas px. */
  narrowestGuess: number;
  /** The smallest text drawn, in canvas px, and what it says. */
  smallestText: { size: number; text: string };
}

/** Measures the Board's Reveal as the TV draws it. */
function measure(board: Page): Promise<RevealMeasures> {
  return board.evaluate(() => {
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    // One canvas px, as the Board's --px works it out.
    const px = Math.min(innerWidth / 1920, innerHeight / 1080);
    const revealed = document.querySelector('[data-layout]')!;
    const visible = (element: Element) => !element.closest('.visually-hidden');

    const clipped = [...revealed.querySelectorAll('*')]
      .filter(visible)
      .filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) return false;
        // Half a pixel of slack for subpixel layout.
        return (
          box.top < stage.top - 0.5 ||
          box.left < stage.left - 0.5 ||
          box.bottom > stage.bottom + 0.5 ||
          box.right > stage.right + 0.5
        );
      })
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}`);

    const cutNicknames = [
      ...revealed.querySelectorAll<HTMLElement>('[data-revealed-guesses] .nickname'),
    ]
      .filter((nickname) => nickname.scrollWidth > nickname.clientWidth)
      .map((nickname) => nickname.textContent ?? '');

    const spilledBadges = [
      ...revealed.querySelectorAll('[data-revealed-guesses] [data-grade-slot]'),
    ].flatMap((slot) => {
      const badge = slot.querySelector('[data-grade]');
      if (!badge) return [];
      const outer = slot.getBoundingClientRect();
      const inner = badge.getBoundingClientRect();
      // Half a pixel of slack for subpixel layout.
      return inner.left < outer.left - 0.5 || inner.right > outer.right + 0.5
        ? [badge.textContent?.trim() ?? '']
        : [];
    });

    const narrowestGuess = Math.min(
      ...[...revealed.querySelectorAll('[data-revealed-guesses] [data-field]')].map(
        (guess) => guess.getBoundingClientRect().width / px,
      ),
    );

    let smallestText = { size: Infinity, text: '' };
    const texts = document.createTreeWalker(revealed, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const parent = node.parentElement!;
      if (!node.textContent?.trim() || !visible(parent)) continue;
      const size = parseFloat(getComputedStyle(parent).fontSize) / px;
      if (size < smallestText.size) smallestText = { size, text: node.textContent.trim() };
    }

    return {
      layout: revealed.getAttribute('data-layout'),
      clipped,
      cutNicknames,
      spilledBadges,
      narrowestGuess,
      smallestText,
    };
  });
}

/**
 * Checks the Reveal fits the Board at each TV size, with nothing clipped, every Nickname in full,
 * every Grade badge inside its slot, each Guess field at least 300 canvas px wide and no text below
 * 26 canvas px. Attaches a screenshot of each size.
 */
async function expectRevealFits(
  board: Page,
  layout: 'roomy' | 'compact',
  testInfo: TestInfo,
): Promise<void> {
  for (const size of TV_SIZES) {
    await board.setViewportSize(size);
    // The QR code and the cover settle in once they load, and the Grade badges once they pop in.
    await expect(board.locator('[data-join-qr] img')).toBeVisible();
    await gradeBadgesSettled(board);
    const measures = await measure(board);
    const at = `${size.width}×${size.height}`;

    expect(measures.layout, at).toBe(layout);
    expect(measures.clipped, at).toEqual([]);
    expect(measures.cutNicknames, at).toEqual([]);
    expect(measures.spilledBadges, at).toEqual([]);
    expect(measures.narrowestGuess, at).toBeGreaterThanOrEqual(300);
    expect(
      measures.smallestText.size,
      `${at}: “${measures.smallestText.text}”`,
    ).toBeGreaterThanOrEqual(26);

    const name = `reveal-${layout}-${size.width}x${size.height}.png`;
    const path = testInfo.outputPath(name);
    await board.screenshot({ path });
    await testInfo.attach(name, { path, contentType: 'image/png' });
  }
}

/** Waits until every Grade badge has finished popping in, so it is measured at its full size. */
async function gradeBadgesSettled(board: Page): Promise<void> {
  await board.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          !(animation as CSSAnimation).animationName.endsWith('grade-pop') ||
          animation.playState === 'finished',
      ),
  );
}

/** The CSS animation each Grade badge on the Board runs, in row order. */
function gradeAnimations(board: Page): Promise<string[]> {
  return board
    .locator('[data-revealed-guesses] [data-grade]')
    .evaluateAll((badges) => badges.map((badge) => getComputedStyle(badge).animationName));
}

/** Ends the Session from the Reveal, leaving it in Setup for the next scenario. */
async function backToSetup(host: Page): Promise<void> {
  await showFinalResults(host);
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
}

test('The Board fits a Reveal of 12 Players on a 16:9, a 16:10 and a 4K TV, in the Standings order', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(120_000);
  const board = await context.newPage();
  const twelve = players(12);

  await playRoundToReveal({ host, board, openPhone }, twelve);

  // The two right Titles first, then everyone on 0 Points sharing 3rd, in join order.
  const rows = board.locator('[data-revealed-guesses] > li');
  await expect(rows).toHaveCount(12);
  const tied = twelve.filter((_, index) => !RIGHT_TITLES.includes(index));
  await expect(rows.locator('.nickname')).toHaveText([
    ...RIGHT_TITLES.map((index) => twelve[index].nickname),
    ...tied.map(({ nickname }) => nickname),
  ]);
  await expect(rows.locator('[data-rank]')).toHaveText(['1', '2', ...tied.map(() => '3')]);
  await expect(rows.locator('[data-points]')).toHaveText(['+3', '+2', ...tied.map(() => '+0')]);
  await expect(rows.locator('[data-total]')).toHaveText(['3', '2', ...tied.map(() => '0')]);
  // Every Player played the Round, so each row shows their Grade badge, popping in.
  const badges = rows.locator('[data-grade-slot] [data-grade]');
  await expect(badges).toHaveCount(12);
  // The first right Title scores 3 Points, the second 2, and everyone else none.
  await expect(badges).toHaveText(['Great', 'Good', ...tied.map(() => 'Missed')]);
  // Each Grade in its own colours, from the design canvas: pink, cyan, and faint white.
  expect(
    await badges.evaluateAll((all) =>
      all.slice(0, 3).map((badge) => {
        const { backgroundColor, color } = getComputedStyle(badge);
        return [backgroundColor, color];
      }),
    ),
  ).toEqual([
    ['rgb(255, 46, 147)', 'rgb(20, 5, 46)'],
    ['rgb(31, 229, 255)', 'rgb(20, 5, 46)'],
    ['rgba(255, 255, 255, 0.1)', 'rgb(201, 187, 242)'],
  ]);
  expect(await gradeAnimations(board)).toEqual(Array(12).fill(expect.stringMatching(/grade-pop$/)));
  await expect(board.locator('[data-join-slot]')).toBeVisible();

  // Under Reduce Motion the badges don't move.
  await board.emulateMedia({ reducedMotion: 'reduce' });
  expect(await gradeAnimations(board)).toEqual(Array(12).fill('none'));
  await board.emulateMedia({ reducedMotion: null });

  await expectRevealFits(board, 'compact', testInfo);

  await backToSetup(host);
});

test('The Board keeps the large cover for a Reveal of 6 Players, and it fits', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(90_000);
  const board = await context.newPage();

  await playRoundToReveal({ host, board, openPhone }, players(6));

  await expect(board.locator('[data-revealed-guesses] > li')).toHaveCount(6);
  await expectRevealFits(board, 'roomy', testInfo);

  await backToSetup(host);
});

test('The Board switches to the header strip at 7 Players, and its tags fit too', async ({
  page: host,
  context,
  openPhone,
}, testInfo) => {
  test.setTimeout(90_000);
  const board = await context.newPage();
  const six = players(6);
  const late = `${'W'.repeat(13)} 07`;

  await playRoundToReveal({ host, board, openPhone }, six, { joinMidRound: [late] });
  // The Host marks the first Player's wrong Artist right, so the Board tags it "Host call".
  await host.getByRole('button', { name: `Overrule ${WIDEST}’s Artist: mark it right` }).click();

  const rows = board.locator('[data-revealed-guesses] > li');
  await expect(rows).toHaveCount(7);
  await expect(rows.filter({ hasText: late }).locator('[data-new]')).toHaveText('New');
  // The late Player took no part in the Round, so they have no Grade badge.
  await expect(rows.filter({ hasText: late }).locator('[data-grade]')).toHaveCount(0);
  await expect(rows.locator('[data-grade]')).toHaveCount(6);
  await expect(rows.filter({ hasText: WIDEST }).locator('[data-host-call]')).toHaveText(
    'Host call',
  );
  await expectRevealFits(board, 'compact', testInfo);

  await backToSetup(host);
});
