import type { Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';
import { join, showFinalResults, startSession } from '../support/session.js';

/** How long a Player must be offline before another phone may rejoin as them, with some slack. */
const REJOIN_WAIT_MS = 20_000;

/**
 * Types `nickname` and taps `submit` on a phone until it offers to rejoin as `nickname`: until the
 * Player has been offline for 10 s, the Nickname is still taken.
 */
async function waitForRejoinOffer(phone: Page, nickname: string, submit: string): Promise<void> {
  await expect(async () => {
    await phone.getByLabel('Your nickname').fill(nickname.toLowerCase());
    await phone.getByRole('button', { name: submit, exact: true }).click();
    await expect(phone.getByRole('alert')).toHaveText(`Rejoin as ${nickname}?`, { timeout: 1_000 });
  }).toPass({ timeout: REJOIN_WAIT_MS });
}

test('A Player whose phone lost their token rejoins under their Nickname, and again at the Results', async ({
  page: host,
  context,
  openPhone,
}) => {
  // Two waits of 10 s for Alice to count as offline, on top of the Session itself.
  test.setTimeout(90_000);
  const board = await context.newPage();
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);

  const alice = await openPhone('iphone', '/play');
  const bob = await openPhone('pixel', '/play');
  await join(alice, 'Alice');
  await join(bob, 'Bob');
  const aliceDot = host
    .locator('[data-players] li', { hasText: 'Alice' })
    .locator('[data-online-dot]');

  // A Nickname held by an online Player is still refused.
  const stranger = await openPhone('pixel', '/play');
  await stranger.getByLabel('Your nickname').fill('bob');
  await stranger.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(stranger.getByRole('alert')).toHaveText('That Nickname is taken.');

  // Alice's phone goes offline, keeping her token; she picks up a phone with no token at all.
  const oldPhone = alice.context();
  await alice.close();
  await expect(aliceDot).toHaveAttribute('aria-label', 'offline');
  const fresh = await openPhone('iphone', '/play');
  await waitForRejoinOffer(fresh, 'Alice', 'Join');
  await fresh.getByRole('button', { name: 'Rejoin' }).click();

  // She is back as the same Player: online, and still one avatar on the Board.
  await expect(fresh.getByRole('heading', { name: 'Alice', level: 1 })).toBeVisible();
  await expect(aliceDot).toHaveAttribute('aria-label', 'online');
  await expect(board.locator('[data-player-avatar]')).toHaveCount(2);

  // The old phone's token was revoked: coming back with it says she rejoined elsewhere.
  const back = await oldPhone.newPage();
  await back.goto('/play');
  await expect(back.getByRole('alert')).toHaveText('Rejoined on another phone.');
  await expect(back.getByLabel('Your nickname')).toBeVisible();

  // The Session ends while her phone is offline again: another phone finds her final rank.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await host.getByRole('button', { name: 'End Round early' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Reveal');
  await fresh.close();
  await expect(aliceDot).toHaveAttribute('aria-label', 'offline');
  await showFinalResults(host);
  await expect(board.locator('[data-phase]')).toHaveText('Results');
  const atResults = await openPhone('iphone', '/play');
  await waitForRejoinOffer(atResults, 'Alice', 'Find my rank');
  await atResults.getByRole('button', { name: 'Rejoin' }).click();
  await expect(atResults.locator('[data-rank-heading]')).toBeVisible();
  await expect(atResults.locator('[data-final-points]')).toContainText('out of 2');

  // A New Session leaves the shared server in Setup for the next scenario.
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');
});
