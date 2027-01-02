import { PLAYER_COLORS } from '@blindspot/shared';
import { expect, test } from '../support/phones.js';
import { contrast, NARROW, rgb, sidewaysOverflow, WIDE } from '../support/host-look.js';
import { join, showFinalResults, startSession } from '../support/session.js';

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
    host.getByText('The Results Theme plays on this laptop. The podium is on the TV.'),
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

  // Whichever of the 12 neon colours a Player has, on the podium or below it, every word of
  // their row reads at 4.5:1: the blue one included, whose rank takes a tenth of white for it.
  const row = rows.first();
  for (const color of PLAYER_COLORS) {
    for (const podium of [true, false]) {
      await row.evaluate(
        (element, [color, podium]) => {
          (element as HTMLElement).style.setProperty('--player-color', color as string);
          element.toggleAttribute('data-podium', podium as boolean);
        },
        [color, podium],
      );
      for (const part of ['.rank', '.nickname', '.points']) {
        const ratio = await contrast(row.locator(part), row);
        expect(
          ratio,
          `${part} of a ${podium ? 'podium' : 'lower'} row in ${color}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
  await row.evaluate((element) => element.toggleAttribute('data-podium', true));
  await expect(row.locator('.avatar')).toHaveCSS('width', '56px');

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
