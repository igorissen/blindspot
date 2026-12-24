import { expect, test } from '../support/phones.js';
import { join, showFinalResults, startSession } from '../support/session.js';

test('The Host removes a Player, who joins again, then voids a Round, which scores nothing', async ({
  page: host,
  context,
  openPhone,
}) => {
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);

  const alice = await openPhone('iphone', '/play');
  const bob = await openPhone('pixel', '/play');
  await join(alice, 'Alice');
  await join(bob, 'Bob');
  await expect(board.locator('[data-player-avatar]')).toHaveCount(2);

  // Remove Player asks first, then sends Bob's phone back to the join screen.
  await host.getByRole('button', { name: 'Remove Bob' }).click();
  await host.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(bob.getByRole('alert')).toHaveText('Removed by the Host');
  await expect(board.locator('[data-player-avatar]')).toHaveCount(1);
  await bob.getByRole('button', { name: 'Back to the join screen' }).click();
  await join(bob, 'Bob');
  await expect(board.locator('[data-player-avatar]')).toHaveCount(2);

  // Void Round asks first, then stops the Round with nothing shown or scored.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(alice.locator('[data-guess-field="title"]').getByRole('textbox')).toBeVisible();
  await host.getByRole('button', { name: 'Void Round' }).click();
  await host.getByRole('button', { name: 'Yes, void it' }).click();
  await expect(board.locator('[data-voided]')).toContainText('Round skipped');
  await expect(board.locator('[data-reveal]')).toHaveCount(0);
  await expect(alice.locator('[data-voided]')).toHaveText('Skipped, no points');
  await expect(host.getByRole('heading', { name: 'Round 1 voided' })).toBeVisible();

  // The next Round takes the voided Round's number, and the Session ends as usual.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(host.getByRole('heading', { name: 'Round 1' })).toBeVisible();
  await expect(alice.locator('[data-guess-field="title"]').getByRole('textbox')).toBeVisible();
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
