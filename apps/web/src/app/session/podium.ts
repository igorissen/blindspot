/** The ranks that stand on the podium, on the Board and the Host Console alike. */
export const PODIUM_RANKS = [1, 2, 3] as const;

/** Whether a Player at `rank` stands on the podium: shared ranks count, so more than three may. */
export function onPodium(rank: number): boolean {
  return rank <= PODIUM_RANKS.length;
}
