import { type Page, expect } from '@playwright/test';

/** A track as only the Host Console shows it while it plays: its title and first credited artist. */
export interface PlayingTrack {
  title: string;
  artist: string;
}

/** The track playing, as only the Host Console shows it. */
export async function currentTrack(host: Page): Promise<PlayingTrack> {
  const track = host.locator('[data-track]').first();
  const title = (await track.locator('strong').textContent()) ?? '';
  const artists = (await track.locator('span').textContent()) ?? '';
  return { title, artist: artists.split(', ')[0] };
}

export type GuessFieldName = 'title' | 'artist';

/** The Player Controller's section for one Guess field. */
export const field = (phone: Page, name: GuessFieldName) =>
  phone.locator(`[data-guess-field="${name}"]`);

/** Types `text` in a field and sends it, then waits until the field locks. */
export async function send(phone: Page, name: GuessFieldName, text: string): Promise<void> {
  await field(phone, name).getByRole('textbox').fill(text);
  await field(phone, name).getByRole('button', { name: 'Send' }).click();
  await expect(field(phone, name).locator('form')).toHaveCount(0);
}

/** Passes a field, then waits until it locks. */
export async function pass(phone: Page, name: GuessFieldName): Promise<void> {
  await field(phone, name).getByRole('button', { name: 'Pass' }).click();
  await expect(field(phone, name).locator('form')).toHaveCount(0);
}
