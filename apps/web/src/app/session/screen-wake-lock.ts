import { DestroyRef, DOCUMENT, InjectionToken, inject } from '@angular/core';

/**
 * The part of the browser's Screen Wake Lock API the laptop displays use. It needs a secure
 * context, which the Host Console and the Board have at 127.0.0.1 and the Player Controller,
 * served over plain HTTP, never does (ADR 0004).
 */
export interface ScreenWakeLock {
  request(type: 'screen'): Promise<HeldWakeLock>;
}

/** A wake lock the browser granted, until the page or the browser releases it. */
type HeldWakeLock = Pick<WakeLockSentinel, 'released' | 'release'>;

/** The browser's Screen Wake Lock, or `null` where it has none. */
export const SCREEN_WAKE_LOCK = new InjectionToken<ScreenWakeLock | null>('ScreenWakeLock', {
  providedIn: 'root',
  factory: () => inject(DOCUMENT).defaultView?.navigator.wakeLock ?? null,
});

/**
 * Keeps the screen awake while the calling display is open, which also keeps the laptop from
 * sleeping while idle (#25). The browser lets the lock go whenever the page is out of view, so it
 * is taken again each time the page is back. Call it in an injection context: the lock goes when
 * that context is destroyed. Where the browser has no Screen Wake Lock, or refuses one, nothing
 * changes.
 */
export function keepScreenAwake(): void {
  const wakeLock = inject(SCREEN_WAKE_LOCK);
  if (!wakeLock) return;
  const document = inject(DOCUMENT);
  let lock: HeldWakeLock | undefined;
  let requesting = false;
  let destroyed = false;

  const takeLock = () => {
    if (requesting || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    requesting = true;
    wakeLock.request('screen').then(
      (granted) => {
        requesting = false;
        if (destroyed) void granted.release();
        else lock = granted;
      },
      // Refused, say on low battery: the screen may sleep, and the next time in view asks again.
      () => (requesting = false),
    );
  };

  document.addEventListener('visibilitychange', takeLock);
  takeLock();
  inject(DestroyRef).onDestroy(() => {
    destroyed = true;
    document.removeEventListener('visibilitychange', takeLock);
    void lock?.release();
  });
}
