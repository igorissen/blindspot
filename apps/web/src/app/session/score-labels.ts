import type { Grade } from '@blindspot/shared';

/** Each grade by the name every display shows for it (#43). */
export const GRADE_NAMES: Record<Grade, string> = {
  perfect: 'Perfect',
  great: 'Great',
  good: 'Good',
  missed: 'Missed',
};

/** The points a Player won in a Round, as every display shows them: "+3". */
export function pointsWon(points: number): string {
  return `+${points}`;
}

/** The points a Player won in a Round, in words: "+1 point", "+3 points". */
export function pointsWonLabel(points: number): string {
  return `+${pointsLabel(points)}`;
}

/** A count of points in words: "1 point", "5 points". */
export function pointsLabel(points: number): string {
  return `${points} ${points === 1 ? 'point' : 'points'}`;
}
