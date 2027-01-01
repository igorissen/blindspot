import { type Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';
import { join, startSession } from '../support/session.js';

/** The "Host: …" artboards' width, and a narrow laptop window. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

/** The box of the first element `selector` matches on `host`. */
async function box(host: Page, selector: string) {
  return (await host.locator(selector).first().boundingBox())!;
}

/** How far the Host Console scrolls sideways: nothing should. */
function sidewaysOverflow(host: Page) {
  return host.evaluate(() => {
    const console = document.querySelector('.console')!;
    return console.scrollWidth - console.clientWidth;
  });
}

/** Leaves the Session in Setup for the next scenario. */
async function backToSetup(host: Page) {
  if ((await host.locator('[data-phase]').textContent())?.trim() !== 'Joining') return;
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'Back to Setup' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
}

test('The Host Console sits in the redesign’s frame at 1440 px, from the bundled fonts', async ({
  page: host,
}) => {
  const requests: string[] = [];
  host.on('request', (request) => requests.push(request.url()));
  await host.setViewportSize(WIDE);
  await host.goto('/host');
  await host.evaluate(() => document.fonts.ready);

  await expect(host.locator('.console')).toHaveCSS('background-color', 'rgb(20, 5, 46)');
  await expect(host.locator('.console')).toHaveCSS('font-family', /^"Figtree Variable"/);

  // The header: the pink wordmark beside the h1, then the phase, Volume and Settings, lit while
  // the drawer is open, as it is in Setup.
  const header = host.locator('header');
  await expect(header).toHaveCSS('background-color', 'rgb(26, 8, 56)');
  await expect(header.locator('.wordmark')).toHaveText('Blindspot');
  await expect(header.locator('.wordmark')).toHaveCSS('color', 'rgb(255, 46, 147)');
  await expect(header.locator('.wordmark')).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(header.getByRole('heading', { level: 1 })).toHaveText('Host Console');
  await expect(header.getByRole('heading', { level: 1 })).toHaveCSS('color', 'rgb(201, 187, 242)');
  await expect(header.locator('[data-phase]')).toHaveText('Setup');
  await expect(header.getByLabel('Volume')).toBeVisible();
  const settings = header.getByRole('button', { name: 'Settings' });
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  await expect(settings).toHaveCSS('border-color', 'rgb(255, 210, 63)');
  const bar = await box(host, 'header');
  expect(bar.y).toBe(0);
  expect(bar.height).toBeLessThan(90);

  // The settings drawer is the right-hand column, beside the main one.
  const main = await box(host, 'main');
  const drawer = await box(host, '#settings-drawer');
  expect(drawer.x).toBeGreaterThan(main.x + main.width);
  expect(Math.abs(drawer.y - main.y)).toBeLessThan(2);

  // The main button: a yellow pill with its Space key cap, on the right of a bar at the bottom.
  await startSession(host);
  const start = host.getByRole('button', { name: 'Start Round' });
  await expect(start).toBeDisabled();
  await expect(start).toHaveCSS('background-color', 'rgb(58, 36, 104)');
  await expect(start.locator('kbd')).toHaveText('Space');
  await expect(host.locator('#main-action-hint')).toHaveText('Waiting for a Player to join.');
  const footer = await box(host, '[data-main-action]');
  const button = await box(host, '[data-main-action] button');
  expect(footer.y + footer.height).toBeCloseTo(WIDE.height, 0);
  expect(button.x + button.width).toBeGreaterThan(WIDE.width - 40);
  expect(button.height).toBeGreaterThanOrEqual(60);

  // The ⋯ menu drops down from its button, right-aligned with it.
  await host.getByRole('button', { name: 'More' }).click();
  const more = await box(host, 'header .more-button');
  const menu = await box(host, '[role="menu"]');
  expect(menu.y).toBeGreaterThan(more.y + more.height);
  expect(Math.abs(menu.x + menu.width - (more.x + more.width))).toBeLessThan(2);
  await host.keyboard.press('Escape');

  expect(requests.filter((url) => url.includes('fonts.googleapis.com'))).toEqual([]);
  await backToSetup(host);
});

test('End Session confirms in a modal centred over the dimmed page, focus moving in and back', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(WIDE);
  await host.goto('/host');
  await startSession(host);
  const alice = await openPhone('iphone', '/play');
  await join(alice, 'Alice');

  const start = host.getByRole('button', { name: 'Start Round' });
  await expect(start).toHaveCSS('background-color', 'rgb(255, 210, 63)');
  await start.click();
  await expect(host.locator('[data-phase]')).toHaveText('Round');

  const more = host.getByRole('button', { name: 'More' });
  await more.click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();

  const dialog = host.getByRole('alertdialog', { name: 'End the Session?' });
  await expect(dialog).toContainText(
    'It reveals the current Round first, then only Final results are left.',
  );
  await expect(host.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const shown = (await dialog.boundingBox())!;
  expect(Math.abs(shown.x + shown.width / 2 - WIDE.width / 2)).toBeLessThan(2);
  expect(Math.abs(shown.y + shown.height / 2 - WIDE.height / 2)).toBeLessThan(2);
  await expect(host.locator('bs-confirm-dialog')).toHaveCSS(
    'background-color',
    'rgba(10, 2, 24, 0.72)',
  );
  await expect(host.getByRole('button', { name: 'Yes, end it' })).toHaveCSS(
    'background-color',
    'rgb(255, 107, 91)',
  );

  // Tab stays inside it; Esc closes it and focus goes back to the ⋯ button.
  await host.keyboard.press('Tab');
  await expect(host.getByRole('button', { name: 'Yes, end it' })).toBeFocused();
  await host.keyboard.press('Tab');
  await expect(host.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await host.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();

  // Ending it for real leaves only Final results, then a New Session for the next scenario.
  await more.click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();
  await host.getByRole('button', { name: 'Final results' }).click();
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});

test('In a narrow window the header wraps and the columns stack, with nothing sideways', async ({
  page: host,
}) => {
  await host.setViewportSize(NARROW);
  await host.goto('/host');
  await expect(host.locator('#settings-drawer')).toBeVisible();

  const bar = await box(host, 'header');
  expect(bar.height).toBeGreaterThan(100);
  const main = await box(host, 'main');
  const drawer = await box(host, '#settings-drawer');
  expect(drawer.y).toBeGreaterThanOrEqual(main.y + main.height);
  expect(await sidewaysOverflow(host)).toBe(0);

  // The main button stays in view at the bottom of the window.
  const start = await box(host, '[data-main-action] button');
  expect(start.y + start.height).toBeLessThanOrEqual(NARROW.height);
  expect(start.x + start.width).toBeLessThanOrEqual(NARROW.width);
});

test('Nothing in the Host Console moves under reduced motion', async ({ page: host }) => {
  await host.emulateMedia({ reducedMotion: 'reduce' });
  await host.goto('/host');
  await expect(host.locator('[data-phase]')).toHaveText('Setup');

  expect(await host.evaluate(() => document.getAnimations().length)).toBe(0);
});
