import { PLAYER_COLORS } from '@blindspot/shared';

/** The Player Controller's dark stage, behind every screen: `--stage` in its shell. */
const STAGE = '#14052E';

/** WCAG 2's relative luminance of a `#RRGGBB` colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2's contrast ratio between two `#RRGGBB` colours, from 1 to 21. */
function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('the Player colours', () => {
  it('checks contrast as WCAG 2 does', () => {
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21);
    expect(contrast(STAGE, STAGE)).toBe(1);
  });

  // The avatar's initial is the stage's colour on the Player's, and "You're in" is the Player's
  // colour on the stage: both read at 4.5:1 whichever of the 12 colours the Player has.
  it.each(PLAYER_COLORS)('reads %s at 4.5:1 against the stage', (color) => {
    expect(contrast(color, STAGE)).toBeGreaterThanOrEqual(4.5);
  });
});
