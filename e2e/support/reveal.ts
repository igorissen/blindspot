import { type Page, expect } from '@playwright/test';
import { type PlayingTrack, currentTrack, field, pass, send } from './guesses.js';
import type { OpenPhone } from './phones.js';
import { join, startSession } from './session.js';

/** A Player's Guesses in a Round: the text to send in each field, or `null` to pass it. */
export interface Guesses {
  title: string | null;
  artist: string | null;
}

/** A Player to join, and what they guess once they hear the Round's track. */
export interface RoundPlayer {
  nickname: string;
  guess: (track: PlayingTrack) => Guesses;
}

/** What `playRoundToReveal` leaves open: each Player's phone, in join order, and the Round's track. */
export interface RevealedRound {
  phones: Page[];
  track: PlayingTrack;
}

export interface RevealOptions {
  /**
   * Nicknames of Players who join once the Round has started: they take no part in it, so the
   * Reveal tags them "New". Their phones come after the others' in `phones`.
   */
  joinMidRound?: string[];
}

/**
 * Plays a Round from a fresh Session to its Reveal. It opens the Host Console on `host` and the
 * Board on `board`, picks the fake Playlist and starts the Session, then joins each Player in order
 * from their own phone, a separate browser context. It starts a Round, lets any `joinMidRound`
 * Players join, and each Player in turn sends
 * or passes their Guesses, so a right Guess sent earlier earns more Points. Everyone has then finished, so
 * the Round ends on its own: it waits until the Board shows the Reveal.
 *
 * The Session is left at the Reveal: end it with `showFinalResults` and a New Session, so the next
 * scenario finds it in Setup.
 */
export async function playRoundToReveal(
  { host, board, openPhone }: { host: Page; board: Page; openPhone: OpenPhone },
  players: RoundPlayer[],
  { joinMidRound = [] }: RevealOptions = {},
): Promise<RevealedRound> {
  await board.goto('/board');
  await host.goto('/host');
  await startSession(host);

  const phones: Page[] = [];
  for (const { nickname } of players) {
    const phone = await openPhone('pixel', '/play');
    await join(phone, nickname);
    phones.push(phone);
  }
  await expect(board.locator('[data-player-avatar]')).toHaveCount(players.length);

  await host.getByRole('button', { name: 'Start Round' }).click();
  await expect(field(phones[0], 'title').getByRole('textbox')).toBeVisible();
  const track = await currentTrack(host);
  const latePhones: Page[] = [];
  for (const nickname of joinMidRound) {
    const phone = await openPhone('pixel', '/play');
    await join(phone, nickname);
    latePhones.push(phone);
  }
  for (const [index, player] of players.entries()) {
    const guesses = player.guess(track);
    for (const name of ['title', 'artist'] as const) {
      const text = guesses[name];
      await (text === null ? pass(phones[index], name) : send(phones[index], name, text));
    }
  }

  await expect(board.locator('[data-phase]')).toHaveText('Reveal');
  return { phones: [...phones, ...latePhones], track };
}
