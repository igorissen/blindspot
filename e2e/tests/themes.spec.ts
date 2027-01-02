import { expect, test } from '@playwright/test';
import { startSession } from '../support/session.js';

test('Under the fake music source, the Lobby Theme plays its shipped file on the Host Console only', async ({
  page: host,
  context,
}) => {
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  const lobbyFile = host.waitForResponse((response) =>
    response.url().endsWith('/themes/lobby.mp3'),
  );
  const boardAudio: string[] = [];
  board.on('request', (request) => {
    if (request.url().includes('/themes/')) boardAudio.push(request.url());
  });

  await startSession(host);

  expect((await lobbyFile).ok()).toBe(true);
  await expect(host.locator('[data-theme]')).toContainText('Dance the Night Away');
  await expect(board.locator('[data-phase]')).toHaveText('Joining');
  expect(boardAudio).toEqual([]);

  await host.getByRole('switch', { name: 'Music' }).uncheck();
  await expect(host.locator('[data-theme]')).toHaveCount(0);
  await host.getByRole('switch', { name: 'Music' }).check();
  await expect(host.locator('[data-theme]')).toContainText('Dance the Night Away');

  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'Back to Setup' }).click();
  await expect(host.locator('[data-theme]')).toHaveCount(0);
});
