import { type Page, expect } from '@playwright/test';

/** The labels a display shows once a snapshot has given it the Session's phase. */
const PHASE_LABEL = /^(Setup|Joining|Round|Reveal|Results)$/;

/** Waits until the page shows a phase it received from the Session. */
export async function expectPhaseShown(page: Page): Promise<void> {
  await expect(page.locator('[data-phase]')).toHaveText(PHASE_LABEL);
}

/**
 * Waits until a Player Controller shows its join screen with a snapshot from the Session: the join
 * screen shows no phase, so this waits until it stops saying it is connecting.
 */
export async function expectJoinScreenShown(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('BLIND SPOT');
  await expect(page.getByText('Connecting…')).toHaveCount(0);
}
