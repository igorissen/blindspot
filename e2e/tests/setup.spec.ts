import { expect, test } from '@playwright/test';

test('The Host picks a Playlist, starts the Session and goes back to Setup', async ({
  page: host,
  context,
}) => {
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');

  await host.getByRole('button', { name: /Neon Nights/ }).click();
  await expect(host.locator('[data-playlist-status]')).toHaveText('7 tracks loaded, 3 skipped');
  await host.getByRole('button', { name: 'Start Session' }).click();

  await expect(host.locator('[data-phase]')).toHaveText('Joining');
  await expect(board.locator('[data-phase]')).toHaveText('Joining');
  await expect(host.getByText('Neon Nights · 7 tracks, locked')).toBeVisible();

  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'Back to Setup' }).click();

  await expect(host.locator('[data-phase]')).toHaveText('Setup');
  await expect(board.locator('[data-phase]')).toHaveText('Setup');
  await expect(host.getByRole('button', { name: /Neon Nights/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
