import { type Page } from '@playwright/test';
import { backToSetup } from '../support/board-fit.js';
import { currentTrack, pass, send } from '../support/guesses.js';
import { type OpenPhone, expect, test } from '../support/phones.js';
import { join, startSession } from '../support/session.js';

/** The "Host: Reveal" artboard's width, and a narrow laptop window. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

const PINK = 'rgb(255, 46, 147)';
const CYAN = 'rgb(31, 229, 255)';
const YELLOW = 'rgb(255, 210, 63)';
const LIME = 'rgb(182, 255, 59)';
const LIME_TINT = 'rgba(182, 255, 59, 0.1)';

/**
 * Starts a Session with Alice and Bob in it and plays Round 1: Alice gets the Title right and the
 * Artist wrong, Bob passes the Title. Bob's Artist is left open, so the Round plays on.
 */
async function playRound(host: Page, openPhone: OpenPhone) {
  await host.goto('/host');
  await host.evaluate(() => document.fonts.ready);
  await startSession(host);
  const alice = await openPhone('iphone', '/play');
  await join(alice, 'Alice');
  const bob = await openPhone('pixel', '/play');
  await join(bob, 'Bob');
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(host.locator('[data-countdown]')).toBeVisible();
  const { title } = await currentTrack(host);
  await send(alice, 'title', title);
  await send(alice, 'artist', 'Nobody at all');
  await pass(bob, 'title');
  return { alice, bob };
}

/** Bob passes the Artist too: every Guess is in, so Round 1 ends into its Reveal. */
async function reveal(host: Page, bob: Page): Promise<void> {
  await pass(bob, 'artist');
  await expect(host.locator('[data-phase]')).toHaveText('Reveal');
}

/** How far the Host Console scrolls sideways: 0 when nothing overflows. */
function sideways(host: Page): Promise<number> {
  return host.evaluate(() => {
    const console = document.querySelector('.console')!;
    return console.scrollWidth - console.clientWidth;
  });
}

test('The Reveal matches the "Host: Reveal" artboard at 1440 px', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(WIDE);
  const { bob: bobPhone } = await playRound(host, openPhone);
  await reveal(host, bobPhone);

  // "Reveal · Round 1", then the track larger than in the Round.
  const heading = host.getByRole('heading', { name: 'Reveal · Round 1', level: 2 });
  await expect(heading).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(heading).toHaveCSS('font-size', '40px');
  const track = host.locator('.reveal [data-track]').first();
  await expect(track.locator('strong')).toHaveCSS('color', PINK);
  await expect(track.locator('strong')).toHaveCSS('font-size', '30px');
  await expect(track.locator('span')).toHaveCSS('color', CYAN);
  await expect(track.locator('span')).toHaveCSS('font-size', '22px');

  // The hint sits on the caption's line, to the right of "Guesses".
  const guesses = host.getByRole('table', { name: 'Guesses', exact: true });
  const hint = host.getByText(
    'Tap a right or wrong Guess to overrule it. Points update on every display.',
  );
  await expect(hint).toBeVisible();
  const name = (await host.locator('#guesses-name').boundingBox())!;
  const hintBox = (await hint.boundingBox())!;
  expect(hintBox.x).toBeGreaterThan(name.x + name.width);
  expect(Math.abs(hintBox.y + hintBox.height - (name.y + name.height))).toBeLessThan(8);

  // A Points column in yellow.
  await expect(guesses.getByRole('columnheader', { name: 'Points' })).toHaveCSS('color', YELLOW);
  const alice = guesses.getByRole('row', { name: /Alice/ });
  const points = alice.getByRole('cell').nth(2);
  await expect(points).toHaveText(/^\s*\+[1-9]\d*\s*$/);
  await expect(points).toHaveCSS('color', YELLOW);
  await expect(points).toHaveCSS('font-family', /^"Unbounded Variable"/);

  // A right Guess: a dashed pill tinted lime, its ✓ in lime, read out as "Right".
  const right = alice.getByRole('button', { name: 'Overrule Alice’s Title: mark it wrong' });
  await expect(right).toHaveCSS('border-top-style', 'dashed');
  await expect(right).toHaveCSS('border-top-left-radius', /^\d{3,}px$/);
  await expect(right).toHaveCSS('background-color', LIME_TINT);
  // A button's content is presentational, so the mark's name is checked on the element itself.
  const mark = right.locator('[data-judgement]');
  await expect(mark).toHaveAttribute('role', 'img');
  await expect(mark).toHaveAttribute('aria-label', 'Right');
  await expect(mark).toHaveCSS('color', LIME);
  expect((await right.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // A wrong Guess: struck through, its ✗ read out as "Wrong".
  const wrong = alice.getByRole('button', { name: 'Overrule Alice’s Artist: mark it right' });
  await expect(wrong).toHaveCSS('border-top-style', 'dashed');
  await expect(wrong.locator('.guess-text')).toHaveCSS('text-decoration-line', 'line-through');
  await expect(wrong.locator('[data-judgement]')).toHaveAttribute('aria-label', 'Wrong');

  // A passed Guess: plain italic text with its –, not a button.
  const bob = guesses.getByRole('row', { name: /Bob/ });
  await expect(bob.getByRole('button')).toHaveCount(0);
  await expect(bob.getByRole('cell').nth(0)).toHaveText('Passed –');
  await expect(bob.getByRole('cell').nth(0)).toHaveCSS('font-style', 'italic');
  await expect(bob.getByRole('img', { name: 'Passed' }).first()).toBeVisible();

  // Tapping the wrong Guess makes a Host Call: the yellow tag appears and the points go up.
  const before = Number((await points.textContent())!.trim());
  await wrong.click();
  const flipped = alice.getByRole('button', { name: 'Overrule Alice’s Artist: mark it wrong' });
  await expect(flipped).toBeVisible();
  const tag = alice.locator('[data-host-call]');
  await expect(tag).toHaveText(/Host call/i);
  await expect(tag).toHaveCSS('color', YELLOW);
  await expect(tag).toHaveCSS('border-top-color', YELLOW);
  await expect(flipped).toHaveCSS('border-top-color', YELLOW);
  await expect
    .poll(async () => Number((await points.textContent())!.trim()))
    .toBeGreaterThan(before);
  const pillBox = (await flipped.boundingBox())!;
  const tagBox = (await tag.boundingBox())!;
  expect(tagBox.x).toBeGreaterThan(pillBox.x + pillBox.width);

  // Each pill is reachable by keyboard, with the yellow focus ring.
  await flipped.focus();
  await host.keyboard.press('Shift+Tab');
  await host.keyboard.press('Tab');
  await expect(flipped).toBeFocused();
  await expect(flipped).toHaveCSS('outline-color', YELLOW);

  expect(await sideways(host)).toBe(0);
  await backToSetup(host);
});

test('In a narrow window the Reveal stacks, with nothing sideways', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(NARROW);
  const { bob: bobPhone } = await playRound(host, openPhone);
  await reveal(host, bobPhone);

  await host.getByRole('button', { name: 'Overrule Alice’s Artist: mark it right' }).click();
  await expect(host.locator('[data-host-call]')).toBeVisible();
  expect(await sideways(host)).toBe(0);
  const table = (await host.locator('[data-guesses]').boundingBox())!;
  expect(table.x + table.width).toBeLessThanOrEqual(NARROW.width);

  // Each pill and the Host call tag stay inside their own cell, clear of the Points beside them.
  const spills = await host.evaluate(() =>
    [...document.querySelectorAll('[data-guesses] td')].flatMap((cell) => {
      const bounds = cell.getBoundingClientRect();
      return [...cell.querySelectorAll('[data-overrule], [data-host-call]')]
        .map((part) => part.getBoundingClientRect())
        .filter((box) => box.left < bounds.left - 0.5 || box.right > bounds.right + 0.5)
        .map((box) => `${box.left}-${box.right} outside ${bounds.left}-${bounds.right}`);
    }),
  );
  expect(spills).toEqual([]);

  await backToSetup(host);
});

test('A voided Round is laid out like the Reveal, with no points in place of the Guesses', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(WIDE);
  await playRound(host, openPhone);
  await host.getByRole('button', { name: 'Void Round' }).click();
  await host.getByRole('button', { name: 'Yes, void it' }).click();

  const heading = host.getByRole('heading', { name: 'Round 1 voided', level: 2 });
  await expect(heading).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(heading).toHaveCSS('font-size', '40px');
  const track = host.locator('.reveal [data-track]').first();
  await expect(track.locator('strong')).toHaveCSS('font-size', '30px');
  await expect(track.locator('strong')).toHaveCSS('color', PINK);
  await expect(host.getByText('No points this Round.')).toBeVisible();
  await expect(host.locator('[data-guesses]')).toHaveCount(0);
  expect(await sideways(host)).toBe(0);

  await backToSetup(host);
});
