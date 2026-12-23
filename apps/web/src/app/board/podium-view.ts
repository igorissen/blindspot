import type { BoardStanding } from '@blindspot/shared';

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
   * The first three ranks held, in order: a rank no one holds, because Players above it share one,
   * has no step.
   */
  podium: PodiumStep[];
  /** Every Player ranked below third, best first. */
  rest: BoardStanding[];
}

/** The podium and the rest of the final Standings, which come best first. */
export function podiumView(standings: BoardStanding[]): PodiumView {
  return {
    podium: PODIUM_RANKS.flatMap((rank) => {
      const sharing = standings.filter((standing) => standing.rank === rank);
      return sharing.length > 0 ? [{ rank, points: sharing[0].points, players: sharing }] : [];
    }),
    rest: standings.filter(({ rank }) => rank > PODIUM_RANKS.length),
  };
}
