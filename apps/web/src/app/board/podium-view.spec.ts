import type { BoardStanding } from '@blindspot/shared';
import { podiumView } from './podium-view';

/** A Player on the final Standings, at `rank` with `points`. */
function standing(nickname: string, rank: number, points: number): BoardStanding {
  return { nickname, color: '#FF2E93', points, rank, isNew: false };
}

describe('podiumView', () => {
  describe('the heading', () => {
    it('names the one winner', () => {
      expect(podiumView([standing('Léa', 1, 15), standing('Sam', 2, 9)]).heading).toBe('Léa wins');
    });

    it('names two winners who share rank 1, in Standings order', () => {
      expect(
        podiumView([standing('Léa', 1, 15), standing('Sam', 1, 15), standing('Noor', 3, 2)])
          .heading,
      ).toBe('Léa and Sam win');
    });

    it('lists three winners with a comma and a last "and"', () => {
      expect(
        podiumView([standing('Léa', 1, 4), standing('Sam', 1, 4), standing('Noor', 1, 4)]).heading,
      ).toBe('Léa, Sam and Noor win');
    });

    it('lists four winners the same way, with commas and a last "and"', () => {
      expect(
        podiumView([
          standing('Léa', 1, 4),
          standing('Sam', 1, 4),
          standing('Noor', 1, 4),
          standing('Jules', 1, 4),
        ]).heading,
      ).toBe('Léa, Sam, Noor and Jules win');
    });

    it('falls back to "Final results" when no one is ranked', () => {
      expect(podiumView([]).heading).toBe('Final results');
    });
  });
});
