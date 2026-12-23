import type { Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';

/** The Player Controller's section for one Guess field. */
const field = (phone: Page, name: 'title' | 'artist') =>
  phone.locator(`[data-guess-field="${name}"]`);

/** Joins the Session as `nickname` from a phone, and waits until it is in. */
async function join(phone: Page, nickname: string): Promise<void> {
  await phone.getByLabel('Nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByText(`Joined as ${nickname}`)).toBeVisible();
}

test('A Player reloads mid-Round on an iPhone, goes offline, and comes back after the Session ended', async ({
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

  // Alice on an iPhone in WebKit, Bob on a Pixel in Chromium.
  const alice = await openPhone('iphone', '/play');
  const bob = await openPhone('pixel', '/play');
  await join(alice, 'Alice');
  await join(bob, 'Bob');
  const aliceDot = host
    .locator('[data-players] li', { hasText: 'Alice' })
    .locator('[data-online-dot]');
  await expect(aliceDot).toHaveAttribute('aria-label', 'online');

  // Alice types an Artist Draft, then sends her Title: once it locks, the Draft reached the server too.
  await host.getByRole('button', { name: 'Start Round' }).click();
  await field(alice, 'artist').getByRole('textbox').fill('Someone Else');
  await field(alice, 'title').getByRole('textbox').fill('A Title Guess');
  await field(alice, 'title').getByRole('button', { name: 'Send' }).click();
  await expect(field(alice, 'title')).toContainText('A Title Guess');

  // A reload mid-Round comes back as Alice, with her Title locked and her Draft restored.
  await alice.reload();
  await expect(alice.getByText('Joined as Alice')).toBeVisible();
  await expect(field(alice, 'title')).toContainText('A Title Guess');
  await expect(field(alice, 'title').locator('form')).toHaveCount(0);
  await expect(field(alice, 'artist').getByRole('textbox')).toHaveValue('Someone Else');
  await expect(aliceDot).toHaveAttribute('aria-label', 'online');

  // Her phone goes offline: the Board dims her race card and the Host Console shows her offline.
  const phone = alice.context();
  await alice.close();
  const aliceCard = board.locator('[data-race] li', { hasText: 'Alice' });
  await expect(aliceCard).toHaveAttribute('data-offline', '');
  await expect(board.locator('[data-race] li', { hasText: 'Bob' })).not.toHaveAttribute(
    'data-offline',
  );
  await expect(aliceDot).toHaveAttribute('aria-label', 'offline');

  // The Round ends while she is offline: her last Draft is auto-submitted as her Artist Guess.
  await host.getByRole('button', { name: 'End Round early' }).click();
  await expect(board.locator('[data-phase]')).toHaveText('Reveal');
  await expect(board.locator('[data-revealed-guesses] li', { hasText: 'Alice' })).toContainText(
    'Someone Else',
  );

  // The Session ends and a New Session begins: her old token is no longer known. The New Session stays
  // in Setup, as every scenario leaves the one server it shares with the next.
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('menuitem', { name: 'End Session' }).click();
  await host.getByRole('button', { name: 'Yes, end it' }).click();
  await host.getByRole('button', { name: 'Final results' }).click();
  await host.getByRole('button', { name: 'New Session' }).click();
  await expect(host.locator('[data-phase]')).toHaveText('Setup');

  const back = await phone.newPage();
  await back.goto('/play');
  await expect(back.getByRole('alert')).toHaveText('This game has ended. Join the new one.');
  await expect(back.getByText('The Session is not open yet')).toBeVisible();
});
