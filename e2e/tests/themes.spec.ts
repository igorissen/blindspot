import { expect, type Page, test } from '@playwright/test';
import { join, showFinalResults, startSession } from '../support/session.js';

/**
 * Follows the Themes' files the page plays, which the app never names: the returned function gives
 * the path of the one playing, or `null`. Call it before the page opens.
 */
async function followFiles(page: Page): Promise<() => Promise<string | null>> {
  await page.addInitScript(() => {
    const played = new Set<HTMLMediaElement>();
    Object.assign(window, { playedElements: played });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      played.add(this);
      return play.call(this);
    };
  });
  return () =>
    page.evaluate(() => {
      const { playedElements } = window as unknown as { playedElements: Set<HTMLMediaElement> };
      const playing = [...playedElements].find(({ paused, muted }) => !paused && !muted);
      return playing ? new URL(playing.src).pathname : null;
    });
}

test('Under the fake music source, the Lobby Theme plays its shipped file on the Host Console only', async ({
  page: host,
  context,
}) => {
  const board = await context.newPage();
  const filePlaying = await followFiles(host);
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
  await expect.poll(filePlaying).toBe('/themes/lobby.mp3');
  await expect(board.locator('[data-phase]')).toHaveText('Joining');
  expect(boardAudio).toEqual([]);
  // The Host Console shows a Theme's Spotify track, and never names a shipped file.
  await expect(host.locator('[data-theme]')).toHaveCount(0);

  await host.getByRole('switch', { name: 'Music' }).uncheck();
  await expect.poll(filePlaying).toBe(null);
  await host.getByRole('switch', { name: 'Music' }).check();
  await expect.poll(filePlaying).toBe('/themes/lobby.mp3');

  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'Back to Setup' }).click();
  await expect.poll(filePlaying).toBe(null);
});

test('Under the fake music source, the Reveal Theme, the drumroll and the Results loop play in turn', async ({
  page: host,
  context,
}) => {
  const phone = await context.newPage();
  const filePlaying = await followFiles(host);
  await host.goto('/host');
  await startSession(host);
  await phone.goto('/play');
  await join(phone, 'Alice');

  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect.poll(filePlaying).toBe(null);
  await host.getByRole('button', { name: 'End Round early' }).click();
  await expect.poll(filePlaying).toBe('/themes/reveal.mp3');

  await showFinalResults(host);
  await expect.poll(filePlaying).toBe('/themes/drumroll.mp3');
  // The drumroll lasts 6 s, then the celebration loop takes over.
  await expect.poll(filePlaying, { timeout: 15_000 }).toBe('/themes/results.mp3');

  await host.getByRole('button', { name: 'New Session' }).click();
  await expect.poll(filePlaying).toBe(null);
});
