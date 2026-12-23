import { GUESS_FIELDS, type Guess, type GuessField, type Judgement } from '@blindspot/shared';

/** Each Guess field by the name a Player reads. */
export const GUESS_FIELD_NAMES: Record<GuessField, string> = { title: 'Title', artist: 'Artist' };

/** How a Guess reads on every display: its text, "Passed", or "—" while the field is open. */
export function guessLabel(guess: Guess | null): string {
  if (!guess) return '—';
  return guess.status === 'sent' ? guess.text : 'Passed';
}

/** `value` for every Guess field, so a field added to `GUESS_FIELDS` is covered too. */
export function perField<T>(value: T): Record<GuessField, T> {
  return Object.fromEntries(GUESS_FIELDS.map((field) => [field, value])) as Record<GuessField, T>;
}

/** The mark each display shows beside a Guess at the Reveal, and the name a screen reader reads for it. */
export const JUDGEMENT_MARKS: Record<Judgement, { symbol: string; name: string }> = {
  right: { symbol: '✓', name: 'Right' },
  wrong: { symbol: '✗', name: 'Wrong' },
  passed: { symbol: '–', name: 'Passed' },
};
