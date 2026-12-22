import { type Display, DISPLAYS } from '@blindspot/shared';
import { expect, test } from '@playwright/test';

const HEADINGS: Record<Display, string> = {
  host: 'Host Console',
  board: 'Board',
  play: 'Player Controller',
};

for (const display of DISPLAYS) {
  test(`/${display} opens and receives the Session's phase`, async ({ page }) => {
    await page.goto(`/${display}`);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HEADINGS[display]);
    await expect(page.locator('[data-phase]')).not.toHaveText('Connecting…');
  });
}
