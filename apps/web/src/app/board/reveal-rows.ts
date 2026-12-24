import type { BoardNamedGuesses, BoardSnapshot, BoardStanding } from '@blindspot/shared';

/**
 * One Player's row on the Board at the Reveal: where they stand in the Session, and what they
 * guessed and won in the Round. A Player who joined during the Round or since took no part in it,
 * so they have no Guesses.
 */
export interface RevealRow extends BoardStanding {
  roundGuesses: BoardNamedGuesses | null;
}

/**
 * The Reveal's rows, in the Standings order: most Points first, ties in join order, as the server
 * sorts them. Each Player's Guesses join their Standing by Nickname. None outside the Reveal.
 */
export function revealRows(snapshot: BoardSnapshot | undefined): RevealRow[] {
  const guessesByNickname = new Map(
    (snapshot?.revealedGuesses ?? []).map((player) => [player.nickname, player]),
  );
  return (snapshot?.standings ?? []).map((standing) => ({
    ...standing,
    roundGuesses: guessesByNickname.get(standing.nickname) ?? null,
  }));
}
