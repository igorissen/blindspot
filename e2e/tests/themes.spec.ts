import { expect, test } from '@playwright/test';
import { join, showFinalResults, startSession } from '../support/session.js';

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

test('Under the fake music source, the Reveal Theme, the drumroll and the Results loop play in turn', async ({
  page: host,
  context,
}) => {
  const phone = await context.newPage();
  await host.goto('/host');
  await startSession(host);
  await phone.goto('/play');
  await join(phone, 'Alice');
  const theme = host.locator('[data-theme]');

  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(theme).toHaveCount(0);
  await host.getByRole('button', { name: 'End Round early' }).click();
  await expect(theme).toContainText('Miami Viceroy');

  await showFinalResults(host);
  await expect(theme).toContainText('Drumroll');
  // The drumroll lasts 6 s, then the celebration loop takes over.
  await expect(theme).toContainText('Touch of Funk', { timeout: 15_000 });

  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(theme).toHaveCount(0);
});
