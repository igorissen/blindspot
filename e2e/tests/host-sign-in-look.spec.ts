import { type Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';

/** The "Host: sign in" artboard's width, and a narrow laptop window. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

/** The fake music source needs no sign-in; this is what Spotify's does while signed out. */
const NOT_NEEDED = '"signIn":{"status":"notNeeded"}';
const SIGNED_OUT = '"signIn":{"status":"signedOut","error":null}';
const signOut = (message: string) => message.replaceAll(NOT_NEEDED, SIGNED_OUT);

/**
 * Opens the Host Console as if the Host were signed out of Spotify: every snapshot the server
 * sends, over Socket.IO's polling or its WebSocket, says so.
 */
async function openSignedOut(host: Page) {
  await host.route('**/socket.io/**', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: signOut(await response.text()) });
  });
  await host.routeWebSocket('**/socket.io/**', (page) => {
    const server = page.connectToServer();
    page.onMessage((message) => server.send(message));
    server.onMessage((message) =>
      page.send(typeof message === 'string' ? signOut(message) : message),
    );
  });
  await host.goto('/host');
  await expect(host.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

/** How many of the equaliser bars are bouncing. */
const bounces = (host: Page) =>
  host
    .locator('[data-equaliser] i')
    .evaluateAll((bars) => bars.filter((bar) => bar.getAnimations().length > 0).length);

// Socket.IO's long poll is still in flight as a test ends.
test.afterEach(({ page: host }) => host.unrouteAll({ behavior: 'ignoreErrors' }));

test('Signed out, Setup is a centred sign-in block with no settings drawer, at 1440 px', async ({
  page: host,
}) => {
  await host.setViewportSize(WIDE);
  await openSignedOut(host);
  await host.evaluate(() => document.fonts.ready);

  // No Settings button, and no drawer: the main column has the window to itself.
  await expect(host.getByRole('button', { name: 'Settings' })).toHaveCount(0);
  await expect(host.locator('#settings-drawer')).toHaveCount(0);

  const block = host.locator('section[aria-labelledby="sign-in"]');
  const shown = (await block.boundingBox())!;
  expect(shown.width).toBeLessThanOrEqual(560);
  expect(Math.abs(shown.x + shown.width / 2 - WIDE.width / 2)).toBeLessThan(2);
  // Centred between the header bar and the bottom of the window.
  const header = (await host.locator('header').boundingBox())!;
  const middle = (header.y + header.height + WIDE.height) / 2;
  expect(Math.abs(shown.y + shown.height / 2 - middle)).toBeLessThan(40);

  const heading = host.getByRole('heading', { name: 'Sign in' });
  await expect(heading).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(heading).toHaveCSS('font-size', '56px');
  await expect(block.getByText('Blindspot plays the music')).toHaveCSS(
    'color',
    'rgb(201, 187, 242)',
  );

  // The sign-in link is the main action: the main button's yellow pill.
  const link = host.getByRole('link', { name: 'Sign in to Spotify' });
  await expect(link).toHaveCSS('background-color', 'rgb(255, 210, 63)');
  await expect(link).toHaveCSS('color', 'rgb(20, 5, 46)');
  await expect(link).toHaveCSS('border-radius', '999px');
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(60);
  await link.focus();
  await expect(link).toHaveCSS('outline-color', 'rgb(255, 210, 63)');

  await expect(block.getByText('Playing in the browser needs Spotify Premium.')).toBeVisible();

  // The equaliser bars bounce, out of screen readers' way.
  const bars = block.locator('[data-equaliser]');
  await expect(bars).toHaveAttribute('aria-hidden', 'true');
  await expect(bars.locator('i')).toHaveCount(12);
  expect(await bounces(host)).toBe(12);
});

test('Signed out in a narrow window, nothing overflows sideways', async ({ page: host }) => {
  await host.setViewportSize(NARROW);
  await openSignedOut(host);

  const sideways = await host.evaluate(() => {
    const console = document.querySelector('.console')!;
    return console.scrollWidth - console.clientWidth;
  });
  expect(sideways).toBe(0);
  const link = (await host.getByRole('link', { name: 'Sign in to Spotify' }).boundingBox())!;
  expect(link.x + link.width).toBeLessThanOrEqual(NARROW.width);
});

test('Signed out, the equaliser bars stand still under reduced motion', async ({ page: host }) => {
  await host.emulateMedia({ reducedMotion: 'reduce' });
  await openSignedOut(host);

  expect(await bounces(host)).toBe(0);
});
