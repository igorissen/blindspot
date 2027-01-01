import { type Locator, type Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';
import { join, showFinalResults, startSession } from '../support/session.js';

/** The "Host: final results" artboard's width, and a narrow laptop window. */
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };

/** How far the Host Console scrolls sideways: nothing should. */
function sidewaysOverflow(host: Page) {
  return host.evaluate(() => {
    const console = document.querySelector('.console')!;
    return console.scrollWidth - console.clientWidth;
  });
}

/**
 * WCAG 2's contrast ratio between the text colour of `text` and the background of `row`, both
 * opaque, as the browser computed them: `rgb(…)`, or `color(srgb …)` for a `color-mix()`.
 */
async function contrast(text: Locator, row: Locator): Promise<number> {
  const channels = (css: string) => {
    const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)\)/.exec(css);
    if (srgb) return srgb.slice(1, 4).map(Number);
    return /rgb\((\d+), (\d+), (\d+)\)/
      .exec(css)!
      .slice(1, 4)
      .map((channel) => Number(channel) / 255);
  };
  const luminance = (css: string) => {
    const [r, g, b] = channels(css).map((channel) =>
      channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const color = await text.evaluate((element) => getComputedStyle(element).color);
  const background = await row.evaluate((element) => getComputedStyle(element).backgroundColor);
  const [lighter, darker] = [luminance(color), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/** `#RRGGBB` as the browser reports a colour: `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

test('Final results is a centred column of Standings in the Players’ colours, with no Players panel', async ({
  page: host,
  openPhone,
}) => {
  await host.setViewportSize(WIDE);
  await host.goto('/host');
  await startSession(host);
  await join(await openPhone('iphone', '/play'), 'Alice');
  await join(await openPhone('pixel', '/play'), 'Bob');
  await expect(host.locator('[data-players] li')).toHaveCount(2);
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Round');
  await showFinalResults(host);
  await expect(host.locator('[data-phase]')).toHaveText('Results');
  await host.evaluate(() => document.fonts.ready);

  // No Players panel: the Standings stand alone, centred in the window.
  await expect(host.locator('[data-players]')).toHaveCount(0);
  await expect(host.getByRole('heading', { name: 'Players' })).toHaveCount(0);
  const section = (await host.locator('section.results').boundingBox())!;
  expect(section.width).toBe(760);
  expect(Math.abs(section.x + section.width / 2 - WIDE.width / 2)).toBeLessThan(2);

  const heading = host.getByRole('heading', { name: 'Final results', level: 2 });
  await expect(heading).toHaveCSS('font-size', '52px');
  await expect(heading).toHaveCSS('font-family', /^"Unbounded Variable"/);
  await expect(
    host.getByText('The winner sound plays on this laptop. The podium is on the TV.'),
  ).toHaveCSS('color', 'rgb(201, 187, 242)');

  // Both Players are on the podium: a pill outlined in their colour, the rank larger and tinted,
  // every word reading at 4.5:1 on the tinted row.
  const rows = host.locator('[data-standings] li');
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    const color = await row.evaluate((element) => element.style.getPropertyValue('--player-color'));
    await expect(row).toHaveAttribute('data-podium');
    await expect(row).toHaveCSS('border-top-color', rgb(color));
    await expect(row).toHaveCSS('border-radius', '999px');
    await expect(row.locator('.avatar')).toHaveCSS('background-color', rgb(color));
    await expect(row.locator('.avatar')).toHaveCSS('width', '56px');
    await expect(row.locator('.rank')).toHaveCSS('font-size', '30px');
    for (const part of ['.rank', '.nickname', '.points']) {
      expect(await contrast(row.locator(part), row)).toBeGreaterThanOrEqual(4.5);
    }
  }

  const newSession = host.getByRole('button', { name: 'New Session' });
  await expect(newSession).toHaveCSS('background-color', 'rgb(255, 210, 63)');

  // In a narrow window nothing spills sideways, and New Session stays in view.
  await host.setViewportSize(NARROW);
  expect(await sidewaysOverflow(host)).toBe(0);
  const button = (await newSession.boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(NARROW.height);

  // New Session works as before, leaving Setup for the next scenario.
  await newSession.click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
