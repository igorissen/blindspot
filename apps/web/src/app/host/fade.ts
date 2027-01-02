/** How many volume steps a fade out takes. */
const FADE_STEPS = 10;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Steps a sound's volume down from `volume` to silence over `ms`, calling `setVolume` at each step:
 * the caller pauses it once it resolves.
 */
export async function fadeVolume(
  ms: number,
  volume: number,
  setVolume: (volume: number) => unknown,
): Promise<void> {
  for (let step = 1; step <= FADE_STEPS; step++) {
    await sleep(ms / FADE_STEPS);
    await setVolume(volume * (1 - step / FADE_STEPS));
  }
}

/** Resolves or rejects as `promise` does, or rejects as soon as `signal` aborts. */
export function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const aborted = () => reject(new Error('No longer wanted'));
    if (signal.aborted) return aborted();
    signal.addEventListener('abort', aborted, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
  });
}
