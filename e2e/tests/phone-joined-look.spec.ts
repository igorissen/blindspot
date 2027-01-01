import { type Page, expect, test } from '@playwright/test';
import { join, startSession } from '../support/session.js';

/**
 * Leaves the Session in Setup with no Player for the next scenario, as every scenario does: Back to
 * Setup keeps the Players, so the Host removes Alice first.
 */
test.afterEach(async ({ page: host }) => {
  const remove = host.getByRole('button', { name: 'Remove Alice' });
  if (await remove.count()) {
    await remove.click();
    await host.getByRole('button', { name: 'Yes, remove' }).click();
    await expect(remove).toHaveCount(0);
  }
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'Back to Setup' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});

/** The "Phone: joined" artboard's size. */
const PHONE = { width: 390, height: 844 };

/**
 * Opens the Board, starts a Session and joins it as Alice from a 390×844 phone, noting every
 * request the phone makes. Returns the Board, the phone and those requests.
 */
async function joinAsAlice(host: Page, openPage: () => Promise<Page>) {
  const board = await openPage();
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);
  const phone = await openPage();
  const requests: string[] = [];
  phone.on('request', (request) => requests.push(request.url()));
  await phone.setViewportSize(PHONE);
  await phone.goto('/play');
  await join(phone, 'Alice');
  await phone.evaluate(() => document.fonts.ready);
  return { board, phone, requests };
}

/** The box of the one element `selector` matches on `phone`. */
async function box(phone: Page, selector: string) {
  return (await phone.locator(selector).boundingBox())!;
}

test('The joined screen shows the Player in their Board colour, on the beat, from the bundled fonts', async ({
  page: host,
  context,
}) => {
  const { board, phone, requests } = await joinAsAlice(host, () => context.newPage());

  // The Nickname is the only heading; the old heading, phase and "Joined as" are gone.
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText(['Alice']);
  await expect(phone.locator('[data-phase]')).toHaveCount(0);
  await expect(phone.getByText('Player Controller')).toHaveCount(0);
  await expect(phone.getByText('Joined as')).toHaveCount(0);
  await expect(phone.locator('.screen')).toHaveCSS('background-color', 'rgb(20, 5, 46)');

  // The avatar, "You're in" and the Player's blob are in the colour the Board shows Alice in.
  const boardColor = await board
    .locator('[data-player-avatar]')
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(boardColor).toBe('rgb(255, 46, 147)');
  const avatar = phone.locator('bs-phone-joined [data-player-avatar]');
  await expect(avatar).toHaveText('A');
  await expect(avatar).toHaveCSS('background-color', boardColor);
  await expect(avatar).toHaveCSS('color', 'rgb(20, 5, 46)');
  await expect(phone.locator('[data-youre-in]')).toHaveCSS('color', boardColor);
  await expect(phone.locator('.blob-you')).toHaveCSS('background-color', boardColor);

  // Bundled fonts only: Unbounded for the Nickname, no Google Fonts request.
  await expect(phone.getByRole('heading', { level: 1 })).toHaveCSS('font-weight', '900');
  expect(await phone.evaluate(() => document.fonts.check('900 44px "Unbounded Variable"'))).toBe(
    true,
  );
  expect(requests.filter((url) => url.includes('fonts.googleapis.com'))).toEqual([]);

  // Down the screen: the wordmark at the top, then the avatar, label, Nickname, waiting line and
  // bars in the middle, and the tip at the bottom, all within the phone's width.
  const wordmark = await box(phone, '.wordmark');
  const stack = await Promise.all(
    ['[data-player-avatar]', '[data-youre-in]', 'h1', '[data-waiting]', '.bars'].map((selector) =>
      box(phone, `bs-phone-joined ${selector}`),
    ),
  );
  const tip = await box(phone, 'bs-phone-joined .tip');
  expect(wordmark.y).toBeLessThan(80);
  let above = wordmark.y + wordmark.height;
  for (const part of stack) {
    expect(part.y).toBeGreaterThanOrEqual(above);
    expect(Math.abs(part.x + part.width / 2 - PHONE.width / 2)).toBeLessThan(2);
    above = part.y + part.height;
  }
  expect(tip.y).toBeGreaterThan(above);
  expect(tip.y + tip.height).toBeLessThanOrEqual(PHONE.height);
  expect(tip.y + tip.height).toBeGreaterThan(PHONE.height - 80);
  const middle = (stack[0].y + above) / 2;
  expect(Math.abs(middle - PHONE.height / 2)).toBeLessThan(60);
  expect(
    await phone.evaluate(() => {
      const screen = document.querySelector('.screen')!;
      return [screen.scrollWidth - screen.clientWidth, screen.scrollHeight - screen.clientHeight];
    }),
  ).toEqual([0, 0]);

  // The avatar pulses with its ring and the 12 bars bounce; the blobs drift.
  const running = await phone.evaluate(() =>
    // Angular scopes a component's keyframes by prefixing their names: keep what follows the last _.
    document
      .getAnimations()
      .filter((animation) => animation.playState === 'running')
      .map((animation) => (animation as CSSAnimation).animationName.replace(/^.*_/, '')),
  );
  expect(running.sort()).toEqual(
    ['beat', 'drift', 'drift', 'ring', ...Array<string>(12).fill('eq')].sort(),
  );
});

test('Nothing on the joined screen moves under reduced motion', async ({ page: host, context }) => {
  const { phone } = await joinAsAlice(host, async () => {
    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    return page;
  });

  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Alice');
  expect(await phone.evaluate(() => document.getAnimations().length)).toBe(0);
});
