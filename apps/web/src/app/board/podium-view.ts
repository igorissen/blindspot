import type { BoardStanding } from '@blindspot/shared';
import { listNames } from '../session/name-list';

/** The ranks that stand on the podium. */
const PODIUM_RANKS = [1, 2, 3] as const;

/** One step of the podium: a rank, and every Player who shares it. */
export interface PodiumStep {
  rank: number;
  /** The points of the Players on the step: sharing a rank, they have as many. */
  points: number;
  players: BoardStanding[];
}

/** The Results as the Board shows them: the podium, and everyone below it. */
export interface PodiumView {
  /**
   * Who won, as the heading says it: "Léa wins", "Léa and Sam win", or "Final results" when no
   * one is ranked.
   */
  heading: string;
  /**
   * The first three ranks held, in order: a rank no one holds, because Players above it share one,
   * has no step.
   */
  podium: PodiumStep[];
  /** Every Player ranked below third, best first. */
  rest: BoardStanding[];
}

/** The podium and the rest of the final Standings, which come best first. */
export function podiumView(standings: BoardStanding[]): PodiumView {
  const podium = PODIUM_RANKS.flatMap((rank) => {
    const sharing = standings.filter((standing) => standing.rank === rank);
    return sharing.length > 0 ? [{ rank, points: sharing[0].points, players: sharing }] : [];
  });
  return {
    heading: winnersHeading(podium[0]?.rank === 1 ? podium[0].players : []),
    podium,
    rest: standings.filter(({ rank }) => rank > PODIUM_RANKS.length),
  };
}

/** The heading for the Players at rank 1: their Nicknames, then "wins" or "win". */
function winnersHeading(winners: BoardStanding[]): string {
  if (winners.length === 0) return 'Final results';
  const verb = winners.length === 1 ? 'wins' : 'win';
  return `${listNames(winners.map(({ nickname }) => nickname))} ${verb}`;
}
