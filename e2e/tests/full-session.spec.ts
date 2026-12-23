import type { Page } from '@playwright/test';
import { expect, test } from '../support/phones.js';

/** The track playing, as only the Host Console shows it: its title and first credited artist. */
async function currentTrack(host: Page): Promise<{ title: string; artist: string }> {
  const track = host.locator('[data-track]').first();
  const title = (await track.locator('strong').textContent()) ?? '';
  const artists = (await track.locator('span').textContent()) ?? '';
  return { title, artist: artists.split(', ')[0] };
}

/** The Player Controller's section for one Guess field. */
const field = (phone: Page, name: 'title' | 'artist') =>
  phone.locator(`[data-guess-field="${name}"]`);

/** Types `text` in a field and sends it, then waits until the field locks. */
async function send(phone: Page, name: 'title' | 'artist', text: string): Promise<void> {
  await field(phone, name).getByRole('textbox').fill(text);
  await field(phone, name).getByRole('button', { name: 'Send' }).click();
  await expect(field(phone, name).locator('form')).toHaveCount(0);
}

/** Passes a field, then waits until it locks. */
async function pass(phone: Page, name: 'title' | 'artist'): Promise<void> {
  await field(phone, name).getByRole('button', { name: 'Pass' }).click();
  await expect(field(phone, name).locator('form')).toHaveCount(0);
}

/** Joins the Session as `nickname` from a phone, and waits until it is in. */
async function join(phone: Page, nickname: string): Promise<void> {
  await phone.getByLabel('Nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByText(`Joined as ${nickname}`)).toBeVisible();
}

test('A full Session: two Rounds, End Session, Final results on a podium, then a New Session', async ({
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
  await expect(alice.locator('[data-your-score]')).toContainText('Perfect');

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
  const steps = board.locator('[data-podium] [data-place]');
  await expect(steps).toHaveCount(3);
  await expect(board.locator('[data-place="1"] .nickname')).toHaveText(['Alice']);
  await expect(board.locator('[data-place="2"] .nickname')).toHaveText(['Carol']);
  await expect(board.locator('[data-place="3"] .nickname')).toHaveText(['Bob']);
  await expect(alice.locator('[data-final-rank]')).toHaveText('You won! Final rank 1 · 6 points');
  await expect(carol.locator('[data-final-rank]')).toHaveText('Final rank 2 · 3 points');
  await expect(bob.locator('[data-final-rank]')).toHaveText('Final rank 3 · 2 points');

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
