/**
 * A seeded Fisher–Yates shuffle, so the core stays pure: the same items and
 * seed always give the same order. It returns the next seed to keep in the
 * state, so the following shuffle comes out different.
 */
export function shuffle<T>(items: readonly T[], seed: number): { items: T[]; seed: number } {
  const shuffled = [...items];
  let next = seed;
  for (let last = shuffled.length - 1; last > 0; last--) {
    const [random, advanced] = mulberry32(next);
    next = advanced;
    const pick = Math.floor(random * (last + 1));
    [shuffled[last], shuffled[pick]] = [shuffled[pick], shuffled[last]];
  }
  return { items: shuffled, seed: next };
}

/** One seeded draw in [0, 1), with the seed to keep for the next one. */
export function draw(seed: number): { random: number; seed: number } {
  const [random, next] = mulberry32(seed);
  return { random, seed: next };
}

/** One step of the Mulberry32 generator: a number in [0, 1) and the seed after it. */
function mulberry32(seed: number): [number, number] {
  const advanced = (seed + 0x6d2b79f5) >>> 0;
  let mixed = Math.imul(advanced ^ (advanced >>> 15), advanced | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  return [((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296, advanced];
}
