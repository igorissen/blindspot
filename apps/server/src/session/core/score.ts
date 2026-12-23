import {
  GUESS_FIELDS,
  type Grade,
  type GuessField,
  type PlayerToken,
  type RoundScore,
  SPEED_BONUSES,
} from '@blindspot/shared';
import { judge } from './judge.js';
import type { Round } from './session.js';

/**
 * What each Player taking part scored in `round` at its Reveal (#43), by token: 1 point per right
 * field, plus +2 for the first right Guess of a field and +1 for the second. An auto-submitted
 * Guess scores its point but never a speed bonus, nor takes a rank from one who sent theirs.
 */
export function scoreRound(round: Round): Record<PlayerToken, RoundScore> {
  const bonuses = Object.fromEntries(
    GUESS_FIELDS.map((field) => [field, speedBonuses(round, field)]),
  ) as Record<GuessField, Map<PlayerToken, number>>;
  return Object.fromEntries(
    round.playerTokens.map((token) => {
      const fieldBonuses = Object.fromEntries(
        GUESS_FIELDS.map((field) => [field, bonuses[field].get(token) ?? 0]),
      ) as Record<GuessField, number>;
      const rightFields = GUESS_FIELDS.filter((field) => isRight(round, token, field)).length;
      const points =
        rightFields + GUESS_FIELDS.reduce((sum, field) => sum + fieldBonuses[field], 0);
      return [token, { points, bonuses: fieldBonuses, grade: gradeFor(points) }];
    }),
  );
}

/** The speed bonus each Player earned in `field`, by token: Guesses are kept oldest first. */
function speedBonuses(round: Round, field: GuessField): Map<PlayerToken, number> {
  const ranked = round.guesses.filter(
    (made) => made.field === field && !made.autoSubmitted && isRight(round, made.token, field),
  );
  return new Map(
    ranked.slice(0, SPEED_BONUSES.length).map(({ token }, rank) => [token, SPEED_BONUSES[rank]]),
  );
}

function isRight(round: Round, token: PlayerToken, field: GuessField): boolean {
  const made = round.guesses.find((entry) => entry.token === token && entry.field === field);
  return judge(field, made?.guess ?? null, round.track) === 'right';
}

/** The grade for the points of a Round: Perfect for 4 or more, Great for 3, Good for 1–2, Missed for 0. */
export function gradeFor(points: number): Grade {
  if (points >= 4) return 'perfect';
  if (points === 3) return 'great';
  return points >= 1 ? 'good' : 'missed';
}
