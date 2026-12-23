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
