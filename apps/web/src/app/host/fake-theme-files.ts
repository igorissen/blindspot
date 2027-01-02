import type { ThemeFiles } from './theme-files';

/**
 * The Themes' files a spec listens to: each sound started or faded is added to `sounds`, which the
 * spec may share with Spotify's. A file played once plays until `end` or a fade.
 */
export class FakeThemeFiles implements ThemeFiles {
  /** Every volume set, from 0 to 1, oldest first. */
  readonly volumes: number[] = [];
  /** Every file primed within a click, oldest first. */
  readonly primed: string[] = [];
  /** Whether the browser plays the files: `false` as when it blocks them. */
  plays = true;
  private ending: (() => void) | undefined;

  constructor(private readonly sounds: string[]) {}

  playOnce(src: string): Promise<void> {
    this.sounds.push(`once ${src}`);
    return new Promise((resolve) => (this.ending = resolve));
  }

  loop(src: string): Promise<void> {
    if (!this.plays) return Promise.reject(new Error('The browser blocked it'));
    this.sounds.push(`loop ${src}`);
    return Promise.resolve();
  }

  fadeOut(ms: number): Promise<void> {
    this.sounds.push(`fade file ${ms}`);
    this.end();
    return Promise.resolve();
  }

  setVolume(volume: number): void {
    this.volumes.push(volume);
  }

  prime(src: string): void {
    this.primed.push(src);
  }

  /** The file played once ends. */
  end(): void {
    this.ending?.();
    this.ending = undefined;
  }
}
