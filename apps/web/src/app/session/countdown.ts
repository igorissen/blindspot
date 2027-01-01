import type { Phase, RoundTimer } from '@blindspot/shared';
import { DestroyRef, type Signal, computed, inject, signal } from '@angular/core';

/** The seconds left at which a Round's countdown turns pink, on the Board and on each phone. */
export const URGENT_SECONDS = 5;

/** How often the countdown checks the clock: often enough that each second turns over on time. */
const TICK_MS = 250;

/**
 * The whole seconds left in a Round, rounded up so 0 shows only once it has ended.
 * `clockOffset` is the server's clock minus this browser's, so the countdown follows
 * the server's time (ADR 0003), whatever this device's clock says.
 */
export function secondsLeft(roundEndsAt: number, clockOffset: number, now: number): number {
  return Math.max(0, Math.ceil((roundEndsAt - (now + clockOffset)) / 1_000));
}

/**
 * The server's clock minus this browser's, in milliseconds. It is worked out as each
 * snapshot arrives, when `serverNow` was the server's clock.
 */
export function clockOffsetOf(snapshot: Signal<{ serverNow: number } | undefined>): Signal<number> {
  return computed(() => {
    const current = snapshot();
    return current ? current.serverNow - Date.now() : 0;
  });
}

/** The part of a snapshot the countdown reads. */
interface TimedSnapshot {
  phase: Phase;
  serverNow: number;
  round: RoundTimer | null;
}

/**
 * The seconds left in the current Round, ticking, for the calling display to show:
 * `null` outside a Round and until its track is playing.
 */
export function injectCountdown(
  snapshot: Signal<TimedSnapshot | undefined>,
  clockOffset = clockOffsetOf(snapshot),
): Signal<number | null> {
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), TICK_MS);
  inject(DestroyRef).onDestroy(() => clearInterval(timer));
  return computed(() => {
    const current = snapshot();
    const roundEndsAt = current?.phase === 'round' ? current.round?.roundEndsAt : null;
    return roundEndsAt == null ? null : secondsLeft(roundEndsAt, clockOffset(), now());
  });
}
