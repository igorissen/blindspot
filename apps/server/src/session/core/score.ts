import {
  GUESS_FIELDS,
  type Grade,
  type PlayerJudgements,
  type PlayerToken,
  type Standing,
} from '@blindspot/shared';
import type { Player, PlayerRoundScore, Round, RoundScores } from './session.js';

/** The speed bonus for the first and second right Guess of each field. */
const SPEED_BONUSES = [2, 1] as const;

/**
 * What each Player taking part scored in `round` at its Reveal (#43), by token, from the
 * Judgements made of their Guesses: 1 point per right field, plus +2 for the first right Guess of
 * a field and +1 for the second. An auto-submitted Guess scores its point but never a speed bonus,
 * nor takes a rank from one who sent theirs.
 *
 * It also adds up how long each Player took over their right Guesses, from when the Round opened,
 * which breaks ties in the Results (#47): an auto-submitted one counts as the full Round length.
 */
export function scoreRound(
  round: Round,
  judgements: Record<PlayerToken, PlayerJudgements>,
): Record<PlayerToken, PlayerRoundScore> {
  const points = new Map(round.playerTokens.map((token) => [token, 0]));
  const rightGuessMs = new Map(round.playerTokens.map((token) => [token, 0]));
  // A Guess is accepted only once the timer runs, so a right one means the Round has opened.
  const openedAt = (round.endsAt ?? 0) - round.lengthMs;
  for (const field of GUESS_FIELDS) {
    const right = round.guesses.filter(
      (made) => made.field === field && judgements[made.token]?.[field] === 'right',
    );
    // Guesses are kept oldest first, and auto-submitted ones come last, timed at the Round's end.
    const sent = right.filter(({ autoSubmitted }) => !autoSubmitted);
    for (const { token, receivedAt, autoSubmitted } of right) {
      add(points, token, 1);
      add(rightGuessMs, token, autoSubmitted ? round.lengthMs : receivedAt - openedAt);
    }
    sent.slice(0, SPEED_BONUSES.length).forEach(({ token }, rank) => {
      add(points, token, SPEED_BONUSES[rank]);
    });
  }
  return Object.fromEntries(
    [...points].map(([token, total]) => [
      token,
      { points: total, grade: gradeFor(total), rightGuessMs: rightGuessMs.get(token) ?? 0 },
    ]),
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

/** A Player's Standing, with the Player it belongs to. */
export type PlayerStanding = Standing & { player: Player };

/** How long the Player behind `token` took over their right Guesses in every revealed Round. */
export function sessionRightGuessMs(roundScores: RoundScores[], token: PlayerToken): number {
  return roundScores.reduce((sum, { byPlayer }) => sum + (byPlayer[token]?.rightGuessMs ?? 0), 0);
}

/**
 * The Standings at a Reveal: every Player ranked by their points in the Session, most first and in
 * join order between equals, who share a rank; the next rank skips past them (1, 1, 3).
 */
export function standings(players: Player[], roundScores: RoundScores[]): PlayerStanding[] {
  return rankBy(
    players.map((player) => ({ player, points: sessionPoints(roundScores, player.token) })),
    (a, b) => b.points - a.points,
  );
}

/**
 * The final Standings at the Results (#47): as at a Reveal, but Players with as many points are
 * ranked by the lowest total time over their right Guesses; those still level share the position.
 */
export function finalStandings(players: Player[], roundScores: RoundScores[]): PlayerStanding[] {
  return rankBy(
    players.map((player) => ({
      player,
      points: sessionPoints(roundScores, player.token),
      rightGuessMs: sessionRightGuessMs(roundScores, player.token),
    })),
    (a, b) => b.points - a.points || a.rightGuessMs - b.rightGuessMs,
  ).map(({ player, points, rank }) => ({ player, points, rank }));
}

/**
 * Sorts `entries` by `compare`, keeping join order between equals, and gives each the rank of 1
 * plus how many come strictly before it, so equals share a rank.
 */
function rankBy<E extends { player: Player; points: number }>(
  entries: E[],
  compare: (a: E, b: E) => number,
): (E & { rank: number })[] {
  return [...entries].sort(compare).map((entry) => ({
    ...entry,
    rank: 1 + entries.filter((other) => compare(other, entry) < 0).length,
  }));
}
