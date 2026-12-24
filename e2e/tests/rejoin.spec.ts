import type { Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';
import { startSession } from '../support/session.js';

/** Types `nickname` on a phone's join screen and taps Join. */
async function tryJoin(phone: Page, nickname: string): Promise<void> {
  await phone.getByLabel('Nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join' }).click();
}

test('A Player whose phone lost their token rejoins under their Nickname while offline', async ({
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
  await tryJoin(alice, 'Alice');
  await expect(alice.getByText('Joined as Alice')).toBeVisible();
  await tryJoin(bob, 'Bob');
  await expect(bob.getByText('Joined as Bob')).toBeVisible();
  const aliceDot = host
    .locator('[data-players] li', { hasText: 'Alice' })
    .locator('[data-online-dot]');

  // A Nickname held by an online Player is still refused.
  const stranger = await openPhone('pixel', '/play');
  await tryJoin(stranger, 'bob');
  await expect(stranger.getByRole('alert')).toHaveText('That Nickname is taken.');

  // Alice's phone goes offline, keeping her token; she picks up a phone with no token at all.
  const oldPhone = alice.context();
  await alice.close();
  await expect(aliceDot).toHaveAttribute('aria-label', 'offline');
  const fresh = await openPhone('iphone', '/play');
  await tryJoin(fresh, 'alice');
  await expect(fresh.getByRole('alert')).toHaveText('Rejoin as Alice?');
  await fresh.getByRole('button', { name: 'Rejoin' }).click();

  // She is back as the same Player: online, and still one avatar on the Board.
  await expect(fresh.getByText('Joined as Alice')).toBeVisible();
  await expect(aliceDot).toHaveAttribute('aria-label', 'online');
  await expect(board.locator('[data-player-avatar]')).toHaveCount(2);

  // The old phone's token was revoked: coming back with it says she rejoined elsewhere.
  const back = await oldPhone.newPage();
  await back.goto('/play');
  await expect(back.getByRole('alert')).toHaveText('You rejoined on another phone.');
  await expect(back.getByLabel('Nickname')).toBeVisible();

  // The Session ends as usual, leaving the shared server in Setup for the next scenario.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await host.getByRole('button', { name: 'End Round early' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Reveal');
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();
  await host.getByRole('button', { name: 'Final results' }).click();
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
