import { type Page, expect, test } from '@playwright/test';
import { startSession } from '../support/session.js';

/** Leaves the Session in Setup for the next scenario, as every scenario does. */
test.afterEach(async ({ page: host }) => {
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'Back to Setup' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});

/** The "Phone: join" artboard's size. */
const PHONE = { width: 390, height: 844 };

/** Opens the Player Controller on a 390×844 phone in a Session open to join, noting every request. */
async function openJoinScreen(host: Page, phone: Page): Promise<string[]> {
  const requests: string[] = [];
  phone.on('request', (request) => requests.push(request.url()));
  await host.goto('/host');
  await startSession(host);
  await phone.setViewportSize(PHONE);
  await phone.goto('/play');
  await expect(phone.getByRole('button', { name: 'Join', exact: true })).toBeVisible();
  await phone.evaluate(() => document.fonts.ready);
  return requests;
}

test('The join screen shows the dance-party look, on the beat, from the bundled fonts', async ({
  page: host,
  context,
}) => {
  const phone = await context.newPage();
  const requests = await openJoinScreen(host, phone);

  const title = phone.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('BLIND SPOT');
  await expect(phone.locator('.join-screen')).toHaveCSS('background-color', 'rgb(20, 5, 46)');
  await expect(title).toHaveCSS('font-weight', '900');
  expect(await phone.evaluate(() => document.fonts.check('900 64px "Unbounded Variable"'))).toBe(
    true,
  );
  expect(requests.filter((url) => url.includes('fonts.googleapis.com'))).toEqual([]);

  // The form sits at the bottom of the screen, below the intro, with nothing cut off.
  const intro = await phone.getByText('Listen to the track on the TV.').boundingBox();
  const field = await phone.getByLabel('Your nickname').boundingBox();
  const button = await phone.getByRole('button', { name: 'Join', exact: true }).boundingBox();
  const tip = await phone
    .getByText('Keep your screen on so you stay in the Session.')
    .boundingBox();
  expect(field!.y).toBeGreaterThan(intro!.y + intro!.height);
  expect(button!.y).toBeGreaterThan(field!.y + field!.height);
  expect(button!.height).toBeGreaterThanOrEqual(44);
  expect(button!.width).toBe(PHONE.width - 2 * 24);
  expect(tip!.y + tip!.height).toBeLessThanOrEqual(PHONE.height);
  expect(tip!.y + tip!.height).toBeGreaterThan(PHONE.height - 80);

  // The title pulses and the button glows; both, and the drifting blobs, keep running.
  const running = await phone.evaluate(() =>
    // Angular scopes a component's keyframes by prefixing their names: keep what follows the last _.
    document
      .getAnimations()
      .filter((animation) => animation.playState === 'running')
      .map((animation) => (animation as CSSAnimation).animationName.replace(/^.*_/, '')),
  );
  expect(running.sort()).toEqual(['beat', 'drift', 'drift', 'glow']);
});

test('Nothing on the join screen moves under reduced motion', async ({ page: host, context }) => {
  const phone = await context.newPage();
  await phone.emulateMedia({ reducedMotion: 'reduce' });
  await openJoinScreen(host, phone);

  expect(await phone.evaluate(() => document.getAnimations().length)).toBe(0);
});
