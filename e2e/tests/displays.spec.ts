import { type Display, DISPLAYS } from '@blindspot/shared';
import { type Page, expect, test } from '@playwright/test';
import { expectJoinScreenShown, expectPhaseShown } from '../support/displays.js';

/** How each display shows it received a snapshot: a Player Controller opens on its join screen. */
const SNAPSHOT_SHOWN: Record<Display, (page: Page) => Promise<void>> = {
  host: async (page) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Host Console');
    await expectPhaseShown(page);
  },
  board: async (page) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Board');
    await expectPhaseShown(page);
  },
  play: expectJoinScreenShown,
};

for (const display of DISPLAYS) {
  test(`/${display} opens and receives the Session's snapshot`, async ({ page }) => {
    await page.goto(`/${display}`);

    await SNAPSHOT_SHOWN[display](page);
  });
}
