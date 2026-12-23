import { InjectionToken } from '@angular/core';

/**
 * The one sound effect, played on the Host Console at the Results (ADR 0001). It is the Host
 * Console's own sound, not a track, so it plays whatever the music source.
 */
export interface WinnerSound {
  /** Called inside the Host's *Final results* click: browsers let a page play sound only after one. */
  unlock(): void;
  /** Plays the sound once; nothing until `unlock` has run. */
  play(): void;
}

/** A rising C major arpeggio, its top note held: each note's pitch in Hz, start and length in s. */
const FANFARE = [
  { frequency: 523.25, at: 0, length: 0.14 },
  { frequency: 659.25, at: 0.12, length: 0.14 },
  { frequency: 783.99, at: 0.24, length: 0.14 },
  { frequency: 1046.5, at: 0.36, length: 0.8 },
] as const;

/** The winner sound, synthesized with the Web Audio API, so there is no sound file to ship. */
export function synthesizedWinnerSound(): WinnerSound {
  let context: AudioContext | undefined;
  return {
    unlock() {
      if (typeof AudioContext === 'undefined') return;
      context ??= new AudioContext();
      void context.resume();
    },
    play() {
      if (!context) return;
      const start = context.currentTime;
      for (const { frequency, at, length } of FANFARE) {
        const oscillator = context.createOscillator();
        oscillator.type = 'triangle';
        oscillator.frequency.value = frequency;
        const gain = context.createGain();
        // A quick attack and an exponential fade, so no note clicks.
        gain.gain.setValueAtTime(0.0001, start + at);
        gain.gain.exponentialRampToValueAtTime(0.3, start + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start + at);
        oscillator.stop(start + at + length + 0.05);
      }
    },
  };
}

/** The Host Console's winner sound. Specs swap in one that counts its plays. */
export const WINNER_SOUND = new InjectionToken<WinnerSound>('WinnerSound', {
  providedIn: 'root',
  factory: synthesizedWinnerSound,
});
