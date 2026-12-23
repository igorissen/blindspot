import { secondsLeft } from './countdown';

describe('secondsLeft', () => {
  it.each<[string, number, number, number, number]>([
    // [case, roundEndsAt on the server, server clock minus this browser's, browser now, expected]
    ['a full 30 s Round on clocks that agree', 31_000, 0, 1_000, 30],
    ['a part second left, rounded up so 0 shows only at the end', 31_000, 0, 30_001, 1],
    ['the end of the Round', 31_000, 0, 31_000, 0],
    ['past the end, never below 0', 31_000, 0, 40_000, 0],
    ['a browser clock 5 s behind the server', 31_000, 5_000, 6_000, 20],
    ['a browser clock 5 s ahead of the server', 31_000, -5_000, 16_000, 20],
  ])('shows %s', (_, roundEndsAt, clockOffset, now, expected) => {
    expect(secondsLeft(roundEndsAt, clockOffset, now)).toBe(expected);
  });
});
