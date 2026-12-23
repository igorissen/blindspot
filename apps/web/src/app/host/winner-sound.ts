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
  /** Sets how loud it plays, from 0 (silent) to 1 (full): the Host Console's volume. */
  setVolume(volume: number): void;
}

/** How loud each note peaks at full volume, as a gain. */
const PEAK_GAIN = 0.3;
/** The quietest gain: an exponential ramp can't reach 0. */
const SILENT_GAIN = 0.0001;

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
  let volume = 1;
  return {
    setVolume(next) {
      volume = next;
    },
    unlock() {
      if (typeof AudioContext === 'undefined') return;
      context ??= new AudioContext();
      void context.resume();
    },
    play() {
      if (!context) return;
      const start = context.currentTime;
      const peak = Math.max(PEAK_GAIN * volume, SILENT_GAIN);
      for (const { frequency, at, length } of FANFARE) {
        const oscillator = context.createOscillator();
        oscillator.type = 'triangle';
        oscillator.frequency.value = frequency;
        const gain = context.createGain();
        // A quick attack and an exponential fade, so no note clicks.
        gain.gain.setValueAtTime(SILENT_GAIN, start + at);
        gain.gain.exponentialRampToValueAtTime(peak, start + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(SILENT_GAIN, start + at + length);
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
