import { type Page, expect } from '@playwright/test';

/**
 * Picks the fake Neon Nights Playlist on the Host Console and starts the Session, then waits until
 * it is in Joining.
 *
 * Scenarios share one server, so the Playlist may already show as loaded from the last one: picking
 * it again loads it again, and a Start Session clicked before that reload's snapshot arrives is
 * ignored by the server. So Start Session is retried until the Session is in Joining.
 */
export async function startSession(host: Page): Promise<void> {
  await host.getByRole('button', { name: /Neon Nights/ }).click();
  await expect(host.locator('[data-playlist-status]')).toHaveText('7 tracks loaded, 3 skipped');
  const start = host.getByRole('button', { name: 'Start Session' });
  await expect(async () => {
    if (await start.isEnabled({ timeout: 1_000 })) await start.click();
    await expect(host.locator('[data-phase]')).toHaveText('Joining', { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

/** Joins the Session as `nickname` from a phone, and waits until it is in. */
export async function join(phone: Page, nickname: string): Promise<void> {
  await phone.getByLabel('Your nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  // The Nickname heads the joined screen before the first Round, and the header during a Round.
  await expect(phone.getByText(nickname, { exact: true })).toBeVisible();
}

/**
 * Ends the Session from a Round or a Reveal on the Host Console, confirming it, and shows the Final
 * results: ending it mid-Round reveals that Round first.
 */
export async function showFinalResults(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();
  await host.getByRole('button', { name: 'Final results' }).click();
}
