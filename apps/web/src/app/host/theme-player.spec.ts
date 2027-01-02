import type { TrackDetails } from '@blindspot/shared';
import type { ThemeFiles } from './theme-files';
import { type ThemeAudio, type ThemeCue, ThemePlayer } from './theme-player';

/** Every sound started or faded, in order, from Spotify and from the files alike. */
let sounds: string[];

/** The Host Console's Spotify audio as the Themes use it, driven by the spec. */
class RecordingAudio implements ThemeAudio {
  /** Whether Spotify plays a Theme's track when asked: `false` as under the fake music source. */
  plays = true;
  /** Whether Spotify takes its time to start a Theme's track: it starts only if never cancelled. */
  slow = false;
  /** Whether nothing plays here: while `false`, a wait for silence waits for `pause`. */
  silent = true;
  private readonly silenceWaits: (() => void)[] = [];

  /** Tells the Theme played last that Spotify failed while it played. */
  lose: () => void = () => undefined;

  playTheme(
    trackId: string,
    signal?: AbortSignal,
    onLost: () => void = () => undefined,
  ): Promise<TrackDetails> {
    this.lose = onLost;
    if (!this.plays) return Promise.reject(new Error('Spotify can’t play it'));
    if (this.slow) {
      return new Promise((_, reject) =>
        signal?.addEventListener('abort', () => {
          sounds.push(`spotify ${trackId} cancelled`);
          reject(new Error('No longer wanted'));
        }),
      );
    }
    sounds.push(`spotify ${trackId}`);
    return Promise.resolve({ title: `Title of ${trackId}`, artists: ['Moavii'], coverUrl: null });
  }

  fadeOut(ms: number): Promise<void> {
    sounds.push(`fade spotify ${ms}`);
    return Promise.resolve();
  }

  whenSilent(): Promise<void> {
    if (this.silent) return Promise.resolve();
    return new Promise((resolve) => this.silenceWaits.push(resolve));
  }

  /** The Round's track pauses here. */
  pause(): void {
    this.silent = true;
    sounds.push('round track paused');
    this.silenceWaits.splice(0).forEach((resolve) => resolve());
  }
}

/** The Themes' files, recording what plays: a file played once plays until `end` or a fade. */
class RecordingFiles implements ThemeFiles {
  volumes: number[] = [];
  /** Whether the browser plays the files: `false` as when it blocks them. */
  plays = true;
  private ending: (() => void) | undefined;

  playOnce(src: string): Promise<void> {
    sounds.push(`once ${src}`);
    return new Promise((resolve) => (this.ending = resolve));
  }

  loop(src: string): Promise<void> {
    if (!this.plays) return Promise.reject(new Error('The browser blocked it'));
    sounds.push(`loop ${src}`);
    return Promise.resolve();
  }

  fadeOut(ms: number): Promise<void> {
    sounds.push(`fade file ${ms}`);
    this.end();
    return Promise.resolve();
  }

  setVolume(volume: number): void {
    this.volumes.push(volume);
  }

  /** Every file primed within a click, oldest first. */
  readonly primed: string[] = [];

  prime(src: string): void {
    this.primed.push(src);
  }

  /** The file played once ends. */
  end(): void {
    this.ending?.();
    this.ending = undefined;
  }
}

const LOBBY: ThemeCue = { theme: 'lobby', trackId: 'lobby-track', key: 'lobby' };
const REVEAL_1: ThemeCue = { theme: 'reveal', trackId: 'reveal-track', key: 'reveal:1' };
const REVEAL_2: ThemeCue = { ...REVEAL_1, key: 'reveal:2' };
const RESULTS: ThemeCue = { theme: 'results', trackId: 'results-track', key: 'results' };

/** Lets every pending promise callback run, and timers too under fake timers. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('the Themes’ player', () => {
  let audio: RecordingAudio;
  let files: RecordingFiles;
  let themes: ThemePlayer;

  beforeEach(() => {
    vi.useFakeTimers();
    sounds = [];
    audio = new RecordingAudio();
    files = new RecordingFiles();
    themes = new ThemePlayer(audio, files);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Plays `cue`, unlocked, from silence. */
  async function playing(cue: ThemeCue): Promise<void> {
    themes.unlock();
    themes.setCue(cue);
    await settle();
  }

  it('plays nothing before the Host’s first click unlocks the page’s audio', async () => {
    themes.setCue(LOBBY);
    await settle();
    expect(sounds).toEqual([]);

    themes.unlock();
    await settle();
    expect(sounds).toEqual(['spotify lobby-track']);
  });

  it('primes the files within the Host’s first click, once', () => {
    themes.unlock();
    themes.unlock();

    expect(files.primed).toEqual(['/themes/drumroll.mp3']);
  });

  it('plays the Theme’s Spotify track, and shows what Spotify says is heard', async () => {
    await playing(LOBBY);

    expect(sounds).toEqual(['spotify lobby-track']);
    expect(themes.heard()).toEqual({
      title: 'Title of lobby-track',
      artists: ['Moavii'],
      coverUrl: null,
    });
  });

  it('plays the Theme’s file when Spotify can’t play its track, and never names the file', async () => {
    audio.plays = false;

    await playing(REVEAL_1);

    expect(sounds).toEqual(['loop /themes/reveal.mp3']);
    expect(themes.heard()).toBeNull();
  });

  it('hands the Theme over to its file when Spotify fails while it plays, and fades that out next', async () => {
    await playing(REVEAL_1);

    audio.lose();
    await settle();
    expect(sounds).toEqual(['spotify reveal-track', 'loop /themes/reveal.mp3']);
    expect(themes.heard()).toBeNull();

    await themes.silence();
    expect(sounds.at(-1)).toBe('fade file 500');
  });

  it('plays no file for a Theme lost once it is no longer wanted', async () => {
    await playing(REVEAL_1);

    const silenced = themes.silence();
    audio.lose();
    await silenced;
    await settle();

    expect(sounds).toEqual(['spotify reveal-track', 'fade spotify 500']);
  });

  it('shows no Theme when its file can’t play either', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    audio.plays = false;
    files.plays = false;

    await playing(REVEAL_1);

    expect(sounds).toEqual([]);
    expect(themes.heard()).toBeNull();
  });

  it('starts the Reveal Theme only once the Round’s track has paused', async () => {
    audio.silent = false;

    await playing(REVEAL_1);
    expect(sounds).toEqual([]);

    audio.pause();
    await settle();
    expect(sounds).toEqual(['round track paused', 'spotify reveal-track']);
  });

  it('keeps playing through a cue it already plays, such as a Host Call at the Reveal', async () => {
    await playing(REVEAL_1);

    themes.setCue({ ...REVEAL_1 });
    await settle();

    expect(sounds).toEqual(['spotify reveal-track']);
  });

  it('fades one Theme out before the next starts', async () => {
    await playing(REVEAL_1);

    themes.setCue(REVEAL_2);
    await settle();

    expect(sounds).toEqual(['spotify reveal-track', 'fade spotify 500', 'spotify reveal-track']);
  });

  it('fades the Theme out when no Theme is cued, as Back to Setup does', async () => {
    audio.plays = false;
    await playing(LOBBY);

    themes.setCue(null);
    await settle();

    expect(sounds).toEqual(['loop /themes/lobby.mp3', 'fade file 500']);
    expect(themes.heard()).toBeNull();
  });

  describe('silencing for the Round', () => {
    it('fades the Theme out and resolves once it has paused', async () => {
      await playing(LOBBY);
      let silenced = false;

      void themes.silence()?.then(() => (silenced = true));
      await settle();

      expect(silenced).toBe(true);
      expect(sounds).toEqual(['spotify lobby-track', 'fade spotify 500']);
      expect(themes.heard()).toBeNull();
    });

    it('cancels a Theme whose Spotify track is still starting, instead of waiting for it', async () => {
      audio.slow = true;
      await playing(LOBBY);
      let silenced = false;

      void themes.silence()?.then(() => (silenced = true));
      await settle();

      expect(silenced).toBe(true);
      expect(sounds).toEqual(['spotify lobby-track cancelled']);
    });

    it('has nothing to wait for when no Theme plays', () => {
      themes.setCue(LOBBY);

      expect(themes.silence()).toBeNull();
    });

    it('keeps the Theme silent though it is still cued, until resumed', async () => {
      await playing(LOBBY);
      await themes.silence();

      themes.setCue({ ...LOBBY });
      await settle();
      expect(sounds).toEqual(['spotify lobby-track', 'fade spotify 500']);

      themes.resume();
      await settle();
      expect(sounds.at(-1)).toBe('spotify lobby-track');
    });

    it('plays the Theme again once it is cued anew after the Round', async () => {
      await playing(LOBBY);
      await themes.silence();

      themes.setCue(null);
      themes.setCue(LOBBY);
      await settle();

      expect(sounds.at(-1)).toBe('spotify lobby-track');
    });
  });

  describe('the Results Theme', () => {
    it('fades the Reveal Theme out, waits, then plays the drumroll and only then the loop', async () => {
      await playing(REVEAL_1);

      themes.setCue(RESULTS);
      await settle();
      expect(sounds).toEqual(['spotify reveal-track', 'fade spotify 500']);

      await vi.advanceTimersByTimeAsync(499);
      expect(sounds).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(101);
      expect(sounds.at(-1)).toBe('once /themes/drumroll.mp3');
      expect(themes.heard()).toBeNull();

      files.end();
      await settle();
      expect(sounds.slice(2)).toEqual(['once /themes/drumroll.mp3', 'spotify results-track']);
    });

    it('waits for the last Round’s track to pause before the drumroll, as after a voided Round', async () => {
      audio.silent = false;
      await playing(RESULTS);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(sounds).toEqual([]);

      audio.pause();
      await vi.advanceTimersByTimeAsync(600);

      expect(sounds).toEqual(['round track paused', 'once /themes/drumroll.mp3']);
    });

    it('plays the loop’s file after the drumroll when Spotify can’t play its track', async () => {
      audio.plays = false;
      await playing(RESULTS);
      await vi.advanceTimersByTimeAsync(600);

      files.end();
      await settle();

      expect(sounds).toEqual(['once /themes/drumroll.mp3', 'loop /themes/results.mp3']);
    });

    it('fades the drumroll out and plays no loop once the Host starts a New Session', async () => {
      await playing(RESULTS);
      await vi.advanceTimersByTimeAsync(600);

      themes.setCue(null);
      await settle();

      expect(sounds).toEqual(['once /themes/drumroll.mp3', 'fade file 500']);
    });
  });

  describe('the Music toggle', () => {
    it('fades the Theme out when the Host turns the music off, and plays it again when on', async () => {
      await playing(LOBBY);

      themes.setEnabled(false);
      await settle();
      expect(sounds).toEqual(['spotify lobby-track', 'fade spotify 500']);

      themes.setEnabled(true);
      await settle();
      expect(sounds.at(-1)).toBe('spotify lobby-track');
    });

    it('plays no Theme while the music is off', async () => {
      themes.setEnabled(false);

      await playing(RESULTS);
      await vi.advanceTimersByTimeAsync(5_000);

      expect(sounds).toEqual([]);
    });
  });

  it('fades the Theme out and plays nothing more once the Host Console closes', async () => {
    await playing(RESULTS);

    themes.stop();
    themes.setCue(LOBBY);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(sounds).toEqual([]);
  });

  it('plays the files at the Host Console’s volume', () => {
    themes.setVolume(0.3);

    expect(files.volumes).toEqual([0.3]);
  });
});
