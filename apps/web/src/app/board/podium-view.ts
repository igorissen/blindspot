import type { BoardStanding } from '@blindspot/shared';

/** The positions that stand on the podium. */
const PODIUM_PLACES = [1, 2, 3] as const;

/** One step of the podium: a position, and every Player who shares it. */
export interface PodiumStep {
  place: number;
  /** The points of the Players on the step: sharing a position, they have as many. */
  points: number;
  players: BoardStanding[];
}

/** The Results as the Board shows them: the podium, and everyone below it. */
export interface PodiumView {
  /**
   * The first three positions held, in order: a position no one holds, because Players above it
   * share one, has no step.
   */
  podium: PodiumStep[];
  /** Every Player ranked below third, best first. */
  rest: BoardStanding[];
}

/** The podium and the rest of the final Standings, which come best first. */
export function podiumView(standings: BoardStanding[]): PodiumView {
  return {
    podium: PODIUM_PLACES.flatMap((place) => {
      const sharing = standings.filter(({ rank }) => rank === place);
      return sharing.length > 0 ? [{ place, points: sharing[0].points, players: sharing }] : [];
    }),
    rest: standings.filter(({ rank }) => rank > PODIUM_PLACES.length),
  };
}
