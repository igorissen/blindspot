import { type Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';

/** The "Host: Setup" artboard's width, and a window as narrow as a phone. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

const YELLOW = 'rgb(255, 210, 63)';

/** The box of the first element `selector` matches on `host`. */
async function box(host: Page, selector: string) {
  return (await host.locator(selector).first().boundingBox())!;
}

/** Picks the fake Neon Nights Playlist and waits until it has loaded. */
async function pickNeonNights(host: Page) {
  await host.getByRole('button', { name: /Neon Nights/ }).click();
  await expect(host.locator('[data-playlist-status]')).toHaveText('7 tracks loaded, 3 skipped');
}

test('Signed-in Setup lays the Playlists out as cards, the picked one outlined in yellow', async ({
  page: host,
}) => {
  await host.setViewportSize(WIDE);
  await host.goto('/host');
  await pickNeonNights(host);

  const heading = host.getByRole('heading', { name: 'Pick a Playlist' });
  await expect(heading).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(heading).toHaveCSS('font-size', '40px');

  // The cards sit side by side in a grid, each with a cover tile, the name and "N items".
  const neon = host.getByRole('button', { name: /Neon Nights/ });
  const coffee = host.getByRole('button', { name: /Sunday Coffee/ });
  await expect(neon).toContainText('10 items');
  await expect(neon.locator('[data-cover]')).toHaveAttribute('aria-hidden', 'true');
  const neonBox = (await neon.boundingBox())!;
  const coffeeBox = (await coffee.boundingBox())!;
  expect(Math.abs(neonBox.y - coffeeBox.y)).toBeLessThan(2);
  expect(coffeeBox.x).toBeGreaterThan(neonBox.x + neonBox.width);
  expect(neonBox.height).toBeGreaterThanOrEqual(88);

  // The picked card is outlined in yellow; the others aren't.
  await expect(neon).toHaveAttribute('aria-pressed', 'true');
  await expect(neon).toHaveCSS('border-top-color', YELLOW);
  await expect(coffee).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');

  // An unavailable card is dimmed and disabled, its reason under it.
  const hits = host.getByRole('button', { name: /Weekly Hits/ });
  await expect(hits).toBeDisabled();
  await expect(hits).toHaveCSS('opacity', '0.6');
  const reason = host.getByText('The fake music source can’t read this Playlist');
  const hitsBox = (await hits.boundingBox())!;
  expect((await reason.boundingBox())!.y).toBeGreaterThanOrEqual(hitsBox.y + hitsBox.height);

  // Below the grid: the Playlist link field and Load, then the pick status, in lime once loaded.
  const grid = await box(host, '[data-playlists]');
  const link = (await host.getByLabel('Playlist link').boundingBox())!;
  expect(link.y).toBeGreaterThan(grid.y + grid.height);
  const load = (await host.getByRole('button', { name: 'Load' }).boundingBox())!;
  expect(Math.abs(load.y + load.height - (link.y + link.height))).toBeLessThan(2);
  const status = host.locator('[data-playlist-status]');
  expect((await status.boundingBox())!.y).toBeGreaterThan(link.y + link.height);
  await expect(status).toHaveCSS('color', 'rgb(182, 255, 59)');
});

test('The settings column sits beside the picker: Round length, Start position rows, Offset', async ({
  page: host,
}) => {
  await host.setViewportSize(WIDE);
  await host.goto('/host');
  const drawer = host.locator('#settings-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveCSS('border-top-color', 'rgba(255, 210, 63, 0.35)');

  // Round length with its value beside its label, in yellow.
  const length = drawer.locator('output[for="round-length"]');
  await expect(length).toHaveText(/^\d+ s$/);
  await expect(length).toHaveCSS('color', YELLOW);
  const lengthLabel = (await drawer.getByText('Round length', { exact: true }).boundingBox())!;
  expect(Math.abs((await length.boundingBox())!.y - lengthLabel.y)).toBeLessThan(8);

  // Start position as large radio rows; Offset dimmed unless Fixed offset is chosen.
  const fixed = drawer.getByRole('radio', { name: 'Fixed offset' });
  const chosen = (await drawer.getByRole('radio', { checked: true }).getAttribute('value'))!;
  const fixedRow = drawer.locator('label', { hasText: 'Fixed offset' });
  const row = (await fixedRow.boundingBox())!;
  expect(row.height).toBeGreaterThanOrEqual(46);
  await drawer.getByRole('radio', { name: 'From the start' }).check();
  await expect(drawer.locator('[data-offset]')).toHaveCSS('opacity', '0.5');
  await expect(drawer.getByLabel('Offset', { exact: true })).toBeDisabled();
  await fixed.check();
  await expect(drawer.locator('[data-offset]')).toHaveCSS('opacity', '1');
  await expect(drawer.getByLabel('Offset', { exact: true })).toBeEnabled();
  await expect(fixedRow).toHaveCSS('background-color', 'rgba(255, 210, 63, 0.12)');

  // Scenarios share one server: leave the start position as it was.
  await drawer.locator(`input[type="radio"][value="${chosen}"]`).check();
});

test('In a narrow window the Playlist cards and the settings column stack, nothing sideways', async ({
  page: host,
}) => {
  await host.setViewportSize(NARROW);
  await host.goto('/host');
  await expect(host.getByRole('button', { name: /Neon Nights/ })).toBeVisible();

  const grid = await box(host, '[data-playlists]');
  const drawer = await box(host, '#settings-drawer');
  expect(drawer.y).toBeGreaterThanOrEqual(grid.y + grid.height);
  expect(grid.x + grid.width).toBeLessThanOrEqual(NARROW.width);
  expect(
    await host.evaluate(() => {
      const console = document.querySelector('.console')!;
      return console.scrollWidth - console.clientWidth;
    }),
  ).toBe(0);
});
