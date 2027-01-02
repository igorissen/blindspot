import { InjectionToken } from '@angular/core';
import type { Theme } from '@blindspot/shared';
import { fadeVolume } from './fade';

/**
 * The Themes' shipped files (ADR 0006), in `public/themes/` and credited in its `LICENSES.md`: each
 * Theme's loop plays under the fake music source, and whenever Spotify can't play the Theme's
 * track. The app itself never names or credits them (#145).
 */
export const FALLBACK_FILES: Readonly<Record<Theme, string>> = {
  lobby: '/themes/lobby.mp3',
  reveal: '/themes/reveal.mp3',
  results: '/themes/results.mp3',
};

/** The file that always opens the Results Theme. */
export const DRUMROLL = '/themes/drumroll.mp3';

/** Plays the Themes' shipped files on the Host Console, one at a time. */
export interface ThemeFiles {
  /** Plays `src` once: resolves once it ends or is faded out, and rejects if it can't play. */
  playOnce(src: string): Promise<void>;
  /** Plays `src` on a loop: resolves once it plays, and rejects if it can't. */
  loop(src: string): Promise<void>;
  /** Fades the file playing out over `ms`, then stops it: resolves at once if none plays. */
  fadeOut(ms: number): Promise<void>;
  /** Sets how loud the files play, from 0 (silent) to 1 (full): the Host Console's volume. */
  setVolume(volume: number): void;
  /**
   * Called within the Host's first click: plays `src` muted and pauses it, as Safari lets a page
   * play an element later only once it played within a click.
   */
  prime(src: string): void;
}

/** The files played through one `<audio>` element, so two can never play at once. */
export function elementThemeFiles(element: HTMLAudioElement = new Audio()): ThemeFiles {
  let volume = 1;
  let primed = false;
  /** Counts the plays, so the priming's muted play pauses only if no Theme started since. */
  let plays = 0;
  /** Settles the `playOnce` in progress, once its file stops. */
  let settleOnce: (() => void) | undefined;
  const start = (src: string, loop: boolean): Promise<void> => {
    plays++;
    settleOnce?.();
    element.muted = false;
    element.loop = loop;
    element.src = src;
    element.volume = volume;
    return element.play();
  };
  element.addEventListener('ended', () => settleOnce?.());
  return {
    playOnce(src) {
      // Started first: starting settles the file played once before, not this one.
      const started = start(src, false);
      return new Promise((resolve, reject) => {
        settleOnce = () => {
          settleOnce = undefined;
          resolve();
        };
        started.catch(reject);
      });
    },
    loop: (src) => start(src, true),
    async fadeOut(ms) {
      if (element.paused) return;
      await fadeVolume(ms, volume, (next) => (element.volume = next));
      element.pause();
      element.volume = volume;
      settleOnce?.();
    },
    setVolume(next) {
      volume = next;
      element.volume = next;
    },
    prime(src) {
      if (primed) return;
      primed = true;
      const priming = ++plays;
      element.muted = true;
      element.src = src;
      const primedPlay = () => {
        if (plays !== priming) return;
        element.pause();
        element.muted = false;
      };
      // A refusal here leaves the element as it was: the Theme's own play then says why it failed.
      element.play().then(primedPlay, primedPlay);
    },
  };
}

/** The Host Console's player for the Themes' files. Specs swap in one that records what plays. */
export const THEME_FILES = new InjectionToken<ThemeFiles>('ThemeFiles', {
  providedIn: 'root',
  factory: () => elementThemeFiles(),
});
