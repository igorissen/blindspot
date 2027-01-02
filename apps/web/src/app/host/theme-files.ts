import { InjectionToken } from '@angular/core';
import type { Theme, TrackDetails } from '@blindspot/shared';

/**
 * The Themes' shipped files (ADR 0006), in `public/themes/` and credited in its `LICENSES.md`: each
 * Theme's loop plays under the fake music source, and whenever Spotify can't play the Theme's
 * track. The drumroll always opens the Results Theme.
 */
export interface ThemeFile {
  src: string;
  /** What the Host Console shows while it plays. */
  details: TrackDetails;
}

export const FALLBACK_FILES: Readonly<Record<Theme, ThemeFile>> = {
  lobby: {
    src: '/themes/lobby.mp3',
    details: { title: 'Dance the Night Away', artists: ['Beat Mekanik'], coverUrl: null },
  },
  reveal: {
    src: '/themes/reveal.mp3',
    details: { title: 'Miami Viceroy', artists: ['Kevin MacLeod'], coverUrl: null },
  },
  results: {
    src: '/themes/results.mp3',
    details: { title: 'Touch of Funk', artists: ['Beat Mekanik'], coverUrl: null },
  },
};

export const DRUMROLL: ThemeFile = {
  src: '/themes/drumroll.mp3',
  details: { title: 'Drumroll', artists: ['adriann'], coverUrl: null },
};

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
}

/** How many volume steps a fade out takes. */
const FADE_STEPS = 10;

/** The files played through one `<audio>` element, so two can never play at once. */
export function elementThemeFiles(element: HTMLAudioElement = new Audio()): ThemeFiles {
  let volume = 1;
  /** Settles the `playOnce` in progress, once its file stops. */
  let settleOnce: (() => void) | undefined;
  const start = (src: string, loop: boolean): Promise<void> => {
    settleOnce?.();
    element.loop = loop;
    element.src = src;
    element.volume = volume;
    return element.play();
  };
  element.addEventListener('ended', () => settleOnce?.());
  return {
    playOnce(src) {
      return new Promise((resolve, reject) => {
        settleOnce = () => {
          settleOnce = undefined;
          resolve();
        };
        start(src, false).catch(reject);
      });
    },
    loop: (src) => start(src, true),
    async fadeOut(ms) {
      if (element.paused) return;
      for (let step = 1; step <= FADE_STEPS; step++) {
        await new Promise((resolve) => setTimeout(resolve, ms / FADE_STEPS));
        element.volume = volume * (1 - step / FADE_STEPS);
      }
      element.pause();
      element.volume = volume;
      settleOnce?.();
    },
    setVolume(next) {
      volume = next;
      element.volume = next;
    },
  };
}

/** The Host Console's player for the Themes' files. Specs swap in one that records what plays. */
export const THEME_FILES = new InjectionToken<ThemeFiles>('ThemeFiles', {
  providedIn: 'root',
  factory: () => elementThemeFiles(),
});
