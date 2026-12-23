import type { Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';

/** Joins the Session as `nickname` from a phone, and waits until it is in. */
async function join(phone: Page, nickname: string): Promise<void> {
  await phone.getByLabel('Nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByText(`Joined as ${nickname}`)).toBeVisible();
}

test('The Host removes a Player, who joins again, then voids a Round, which scores nothing', async ({
  page: host,
  context,
  openPhone,
}) => {
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  await host.getByRole('button', { name: /Neon Nights/ }).click();
  await expect(host.locator('[data-playlist-status]')).toHaveText('7 tracks loaded, 3 skipped');
  await host.getByRole('button', { name: 'Start Session' }).click();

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
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();
  await host.getByRole('button', { name: 'Final results' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Results');
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
