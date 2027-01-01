import {
  GUESS_FIELDS,
  type Grade,
  type GuessField,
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
 * It keeps the points each field earned the Player, which add up to their Round's points (#112).
 *
 * It also adds up how long each Player took over their right Guesses, from when the Round opened,
 * which breaks ties in the Results (#47): an auto-submitted one counts as the full Round length.
 */
export function scoreRound(
  round: Round,
  judgements: Record<PlayerToken, PlayerJudgements>,
): Record<PlayerToken, PlayerRoundScore> {
  const fieldPoints = new Map(round.playerTokens.map((token) => [token, noFieldPoints()]));
  const rightGuessTotalMs = new Map(round.playerTokens.map((token) => [token, 0]));
  // A Guess is accepted only once the timer runs, so a right one means the Round has opened.
  const openedAt = (round.endsAt ?? 0) - round.lengthMs;
  for (const field of GUESS_FIELDS) {
    const right = round.guesses.filter(
      (made) => made.field === field && judgements[made.token]?.[field] === 'right',
    );
    // Guesses are kept oldest first, and auto-submitted ones come last, timed at the Round's end.
    const sent = right.filter(({ autoSubmitted }) => !autoSubmitted);
    const addFieldPoints = (token: PlayerToken, more: number) => {
      const earned = fieldPoints.get(token);
      if (earned) earned[field] += more;
    };
    for (const { token, receivedAt, autoSubmitted } of right) {
      addFieldPoints(token, 1);
      add(rightGuessTotalMs, token, autoSubmitted ? round.lengthMs : receivedAt - openedAt);
    }
    sent.slice(0, SPEED_BONUSES.length).forEach(({ token }, rank) => {
      addFieldPoints(token, SPEED_BONUSES[rank]);
    });
  }
  return Object.fromEntries(
    [...fieldPoints].map(([token, earned]) => {
      const total = GUESS_FIELDS.reduce((sum, field) => sum + earned[field], 0);
      return [
        token,
        {
          points: total,
          grade: gradeFor(total),
          fieldPoints: earned,
          rightGuessTotalMs: rightGuessTotalMs.get(token) ?? 0,
        },
      ];
    }),
  );
}

function add(totals: Map<PlayerToken, number>, token: PlayerToken, more: number): void {
  const total = totals.get(token);
  if (total !== undefined) totals.set(token, total + more);
}

/** 0 points in every Guess field, so a field added to `GUESS_FIELDS` is counted too. */
function noFieldPoints(): Record<GuessField, number> {
  return Object.fromEntries(GUESS_FIELDS.map((field) => [field, 0])) as Record<GuessField, number>;
}

/** The grade for the points of a Round: Perfect for 4 or more, Great for 3, Good for 1–2, Missed for 0. */
function gradeFor(points: number): Grade {
  if (points >= 4) return 'perfect';
  if (points === 3) return 'great';
  return points >= 1 ? 'good' : 'missed';
}

/** Every point the Player behind `token` has scored in the Session: the sum of each revealed Round's. */
export function sessionPoints(roundScores: RoundScores[], token: PlayerToken): number {
  return sessionTotal(roundScores, token, 'points');
}

/** What the Player behind `token` adds up to in `field` over every revealed Round. */
function sessionTotal(
  roundScores: RoundScores[],
  token: PlayerToken,
  field: 'points' | 'rightGuessTotalMs',
): number {
  return roundScores.reduce((sum, { byPlayer }) => sum + (byPlayer[token]?.[field] ?? 0), 0);
}

/** A Player's Standing, with the Player it belongs to. */
export type PlayerStanding = Standing & { player: Player };

/** What ranks a Player in the Standings: their points and, at the Results, the tie-break time. */
interface SessionTotals {
  player: Player;
  points: number;
  rightGuessTotalMs: number;
}

/**
 * The Standings at a Reveal: every Player ranked by their points in the Session, most first and in
 * join order between equals, who share a rank; the next rank skips past them (1, 1, 3).
 */
export function standings(players: Player[], roundScores: RoundScores[]): PlayerStanding[] {
  return rankBy(sessionTotals(players, roundScores), byPoints);
}

/**
 * The final Standings at the Results (#47): as at a Reveal, but Players with as many points are
 * ranked by the lowest total time over their right Guesses; those still level share the rank.
 */
export function finalStandings(players: Player[], roundScores: RoundScores[]): PlayerStanding[] {
  return rankBy(
    sessionTotals(players, roundScores),
    (a, b) => byPoints(a, b) || a.rightGuessTotalMs - b.rightGuessTotalMs,
  );
}

function sessionTotals(players: Player[], roundScores: RoundScores[]): SessionTotals[] {
  return players.map((player) => ({
    player,
    points: sessionTotal(roundScores, player.token, 'points'),
    rightGuessTotalMs: sessionTotal(roundScores, player.token, 'rightGuessTotalMs'),
  }));
}

/** Most points first. */
function byPoints(a: SessionTotals, b: SessionTotals): number {
  return b.points - a.points;
}

/**
 * Sorts `entries` by `compare`, keeping join order between equals, and gives each the rank of 1
 * plus how many come strictly before it, so equals share a rank. The tie-break time stays behind.
 */
function rankBy(
  entries: SessionTotals[],
  compare: (a: SessionTotals, b: SessionTotals) => number,
): PlayerStanding[] {
  return [...entries].sort(compare).map((entry) => ({
    player: entry.player,
    points: entry.points,
    rank: 1 + entries.filter((other) => compare(other, entry) < 0).length,
  }));
}
