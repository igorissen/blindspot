import {
  GUESS_FIELDS,
  type Grade,
  type PlayerJudgements,
  type PlayerToken,
  type RoundScore,
  type Standing,
} from '@blindspot/shared';
import type { Player, Round, RoundScores } from './session.js';

/** The speed bonus for the first and second right Guess of each field. */
const SPEED_BONUSES = [2, 1] as const;

/**
 * What each Player taking part scored in `round` at its Reveal (#43), by token, from the
 * Judgements made of their Guesses: 1 point per right field, plus +2 for the first right Guess of
 * a field and +1 for the second. An auto-submitted Guess scores its point but never a speed bonus,
 * nor takes a rank from one who sent theirs.
 */
export function scoreRound(
  round: Round,
  judgements: Record<PlayerToken, PlayerJudgements>,
): Record<PlayerToken, RoundScore> {
  const points = new Map(round.playerTokens.map((token) => [token, 0]));
  for (const field of GUESS_FIELDS) {
    const right = round.guesses.filter(
      (made) => made.field === field && judgements[made.token]?.[field] === 'right',
    );
    // Guesses are kept oldest first, and auto-submitted ones come last, timed at the Round's end.
    const sent = right.filter(({ autoSubmitted }) => !autoSubmitted);
    for (const { token } of right) add(points, token, 1);
    sent.slice(0, SPEED_BONUSES.length).forEach(({ token }, rank) => {
      add(points, token, SPEED_BONUSES[rank]);
    });
  }
  return Object.fromEntries(
    [...points].map(([token, total]) => [token, { points: total, grade: gradeFor(total) }]),
  );
}

function add(points: Map<PlayerToken, number>, token: PlayerToken, more: number): void {
  const total = points.get(token);
  if (total !== undefined) points.set(token, total + more);
}

/** The grade for the points of a Round: Perfect for 4 or more, Great for 3, Good for 1–2, Missed for 0. */
function gradeFor(points: number): Grade {
  if (points >= 4) return 'perfect';
  if (points === 3) return 'great';
  return points >= 1 ? 'good' : 'missed';
}

/** Every point the Player behind `token` has scored in the Session: the sum of each revealed Round's. */
export function sessionPoints(roundScores: RoundScores[], token: PlayerToken): number {
  return roundScores.reduce((sum, { byPlayer }) => sum + (byPlayer[token]?.points ?? 0), 0);
}

/**
 * The Standings: every Player ranked by their points in the Session, most first and in join order
 * between equals, who share a rank; the next rank skips past them (1, 1, 3).
 */
export function standings(
  players: Player[],
  roundScores: RoundScores[],
): (Standing & { player: Player })[] {
  const scored = players.map((player) => ({
    player,
    points: sessionPoints(roundScores, player.token),
  }));
  return scored
    .sort((a, b) => b.points - a.points)
    .map((entry) => ({
      ...entry,
      rank: 1 + scored.filter((other) => other.points > entry.points).length,
    }));
}
