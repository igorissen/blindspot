import { expect, test } from '@playwright/test';
import { startSession } from '../support/session.js';

test('A Board refresh or a second Board tab takes over, and the old tab says so', async ({
  page: host,
  context,
}) => {
  await host.goto('/host');
  const firstBoard = await context.newPage();
  await firstBoard.goto('/board');
  await expect(firstBoard.locator('[data-phase]')).toHaveText('Setup');

  const secondBoard = await context.newPage();
  await secondBoard.goto('/board');

  await expect(secondBoard.locator('[data-phase]')).toHaveText('Setup');
  await expect(firstBoard.getByRole('alert')).toHaveText('Opened in another tab');
  await expect(firstBoard.locator('[data-phase]')).toHaveCount(0);

  await secondBoard.reload();
  await expect(secondBoard.locator('[data-phase]')).toHaveText('Setup');

  await startSession(host);

  await expect(secondBoard.locator('[data-phase]')).toHaveText('Joining');
  await expect(firstBoard.getByRole('alert')).toHaveText('Opened in another tab');

  // Leave the Session in Setup for the next scenario: one server holds one Session.
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'Back to Setup' }).click();
  await expect(secondBoard.locator('[data-phase]')).toHaveText('Setup');
});

test('A second Host Console tab takes over, and the old tab says so', async ({
  page: oldHost,
  context,
}) => {
  await oldHost.goto('/host');
  await expect(oldHost.locator('[data-phase]')).toHaveText('Setup');

  const newHost = await context.newPage();
  await newHost.goto('/host');

  await expect(newHost.getByRole('button', { name: /Neon Nights/ })).toBeVisible();
  await expect(oldHost.getByRole('alert')).toHaveText('Opened in another tab');
  await expect(oldHost.getByRole('button', { name: 'Start Session' })).toHaveCount(0);
});
