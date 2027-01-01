import { currentTrack, field, pass, send } from '../support/guesses.js';
import { expect, test } from '../support/phones.js';
import { join, startSession } from '../support/session.js';

test('A full Session: two Rounds, End Session, Final results on a podium, then a New Session', async ({
  page: host,
  context,
  openPhone,
}) => {
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);
  await expect(board.locator('[data-phase]')).toHaveText('Joining');

  // One iPhone in WebKit and two Pixels in Chromium.
  const alice = await openPhone('iphone', '/play');
  const bob = await openPhone('pixel', '/play');
  const carol = await openPhone('pixel', '/play');
  await join(alice, 'Alice');
  await join(bob, 'Bob');
  await join(carol, 'Carol');
  await expect(board.locator('[data-player-avatar]')).toHaveCount(3);

  // Round 1: Alice gets both fields first (6), Bob the Title second (2), Carol passes both.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(field(alice, 'title').getByRole('textbox')).toBeVisible();
  const first = await currentTrack(host);
  await send(alice, 'title', first.title);
  await send(alice, 'artist', first.artist);
  await send(bob, 'title', first.title.toLowerCase());
  await pass(bob, 'artist');
  await pass(carol, 'title');
  await pass(carol, 'artist');

  // Everyone finished, so the Round ends on its own.
  await expect(board.locator('[data-phase]')).toHaveText('Reveal');
  await expect(board.locator('[data-reveal]')).toContainText(first.title);
  await expect(alice.locator('[data-your-grade]')).toHaveText('Perfect');

  // Round 2: Carol gets the Title first (3), then the Host ends the Session mid-Round.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(field(carol, 'title').getByRole('textbox')).toBeVisible();
  const second = await currentTrack(host);
  await send(carol, 'title', second.title);
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();

  // End Session reveals the Round playing first, and leaves only Final results.
  await expect(board.locator('[data-phase]')).toHaveText('Reveal');
  await expect(board.locator('[data-reveal]')).toContainText(second.title);
  await expect(host.getByRole('button', { name: 'Start Round' })).toHaveCount(0);
  await host.getByRole('button', { name: 'Final results' }).click();

  await expect(board.locator('[data-phase]')).toHaveText('Results');
  const steps = board.locator('[data-podium] [data-rank]');
  await expect(steps).toHaveCount(3);
  await expect(board.locator('[data-rank="1"] .nickname')).toHaveText(['Alice']);
  await expect(board.locator('[data-rank="2"] .nickname')).toHaveText(['Carol']);
  await expect(board.locator('[data-rank="3"] .nickname')).toHaveText(['Bob']);
  await expect(alice.locator('[data-rank-heading]')).toHaveText('You won!');
  await expect(alice.locator('[data-final-rank]')).toHaveText('1');
  await expect(alice.locator('[data-final-points]')).toHaveText('out of 3, with 6 points');
  await expect(alice.locator('[data-winner-card]')).toHaveCount(0);
  await expect(carol.locator('[data-rank-heading]')).toHaveText('You finished');
  await expect(carol.locator('[data-final-rank]')).toHaveText('2');
  await expect(carol.locator('[data-final-points]')).toHaveText('out of 3, with 3 points');
  await expect(carol.locator('[data-winner-label]')).toHaveText('Winner');
  await expect(carol.locator('[data-winners]')).toHaveText('Alice, 6 points');
  await expect(bob.locator('[data-final-rank]')).toHaveText('3');
  await expect(bob.locator('[data-final-points]')).toHaveText('out of 3, with 2 points');

  // A New Session keeps the Playlist and sends every phone back to wait for it.
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
  await expect(host.getByRole('button', { name: /Neon Nights/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const phone of [alice, bob, carol]) {
    await expect(phone.getByText('The Session is not open yet')).toBeVisible();
  }
  await alice.reload();
  await expect(alice.getByText('The Session is not open yet')).toBeVisible();
});
