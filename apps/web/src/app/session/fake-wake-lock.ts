import type { ScreenWakeLock } from './screen-wake-lock';

/** A wake lock the browser granted: released by the page, or by the browser when the page hides. */
class FakeSentinel {
  released = false;

  release(): Promise<void> {
    this.released = true;
    return Promise.resolve();
  }
}

/**
 * A Screen Wake Lock a spec drives by hand: it grants every request, and `hidePage` and `showPage`
 * play the page going out of view and back, releasing every lock on the way out as browsers do.
 */
export class FakeWakeLock implements ScreenWakeLock {
  private readonly sentinels: FakeSentinel[] = [];

  request(): Promise<FakeSentinel> {
    const sentinel = new FakeSentinel();
    this.sentinels.push(sentinel);
    return Promise.resolve(sentinel);
  }

  /** How many locks the page holds now. */
  get held(): number {
    return this.sentinels.filter(({ released }) => !released).length;
  }

  hidePage(): void {
    for (const sentinel of this.sentinels) sentinel.released = true;
    setVisibility('hidden');
  }

  showPage(): void {
    setVisibility('visible');
  }
}

/** Lets the wake lock requests a display made settle. */
export const settleWakeLock = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}
