import type { Guess, GuessField } from '@blindspot/shared';

/** Each Guess field by the name a Player reads. */
export const GUESS_FIELD_NAMES: Record<GuessField, string> = { title: 'Title', artist: 'Artist' };

/** How a Guess reads on every display: its text, "Passed", or "—" while the field is open. */
export function guessLabel(guess: Guess | null): string {
  if (!guess) return '—';
  return guess.status === 'sent' ? guess.text : 'Passed';
}
