import { type Page, expect } from '@playwright/test';

/** The labels a display shows once a snapshot has given it the Session's phase. */
const PHASE_LABEL = /^(Setup|Joining|Round|Reveal|Results)$/;

/** Waits until the page shows a phase it received from the Session. */
export async function expectPhaseShown(page: Page): Promise<void> {
  await expect(page.locator('[data-phase]')).toHaveText(PHASE_LABEL);
}
