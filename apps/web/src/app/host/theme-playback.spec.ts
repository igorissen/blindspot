import type { TrackDetails } from '@blindspot/shared';
import { FakeThemeFiles } from './fake-theme-files';
import { type ThemeAudio, type ThemeCue, ThemePlayback } from './theme-playback';

/** Every sound started or faded, in order, from Spotify and from the files alike. */
let sounds: string[];

/** The Host Console's Spotify audio as the Themes use it, driven by the spec. */
class RecordingAudio implements ThemeAudio {
  /** Whether Spotify plays a Theme's track when asked: `false` as under the fake music source. */
  plays = true;
  /** Whether a Theme's track Spotify can't play may still sound, until `pause`. */
  soundsAfterFailing = false;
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
    if (!this.plays) {
      this.silent = !this.soundsAfterFailing;
      return Promise.reject(new Error('Spotify can’t play it'));
    }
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

  /** What plays here pauses. */
  pause(): void {
    this.silent = true;
    sounds.push('spotify paused');
    this.silenceWaits.splice(0).forEach((resolve) => resolve());
  }
}

const LOBBY: ThemeCue = { theme: 'lobby', trackId: 'lobby-track', key: 'lobby' };
const REVEAL_1: ThemeCue = { theme: 'reveal', trackId: 'reveal-track', key: 'reveal:1' };
const REVEAL_2: ThemeCue = { ...REVEAL_1, key: 'reveal:2' };
const RESULTS: ThemeCue = { theme: 'results', trackId: 'results-track', key: 'results' };

/** Lets every pending promise callback run, and timers too under fake timers. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('the Themes’ playback', () => {
  let audio: RecordingAudio;
  let files: FakeThemeFiles;
  let themes: ThemePlayback;

  beforeEach(() => {
    vi.useFakeTimers();
    sounds = [];
    audio = new RecordingAudio();
    files = new FakeThemeFiles(sounds);
    themes = new ThemePlayback(audio, files);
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

  it('primes the files within the Host’s first click, once', () => {
    themes.unlock();
    themes.unlock();

    expect(files.primed).toEqual(['/themes/drumroll.mp3']);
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

  it('waits for a Theme Spotify can’t play to be silent before its file plays', async () => {
    audio.plays = false;
    audio.soundsAfterFailing = true;
    await playing(REVEAL_1);
    expect(sounds).toEqual([]);

    audio.pause();
    await settle();
    expect(sounds).toEqual(['spotify paused', 'loop /themes/reveal.mp3']);
  });

  it('waits for a Theme lost to be silent before its file plays', async () => {
    await playing(REVEAL_1);

    audio.silent = false;
    audio.lose();
    await settle();
    expect(sounds).toEqual(['spotify reveal-track']);
    expect(themes.heard()).toBeNull();

    audio.pause();
    await settle();
    expect(sounds.at(-1)).toBe('loop /themes/reveal.mp3');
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
    expect(sounds).toEqual(['spotify paused', 'spotify reveal-track']);
  });

  it('fades one Theme out before the next starts', async () => {
    await playing(REVEAL_1);

    themes.setCue(REVEAL_2);
    await settle();

    expect(sounds).toEqual(['spotify reveal-track', 'fade spotify 500', 'spotify reveal-track']);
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

      expect(sounds).toEqual(['spotify paused', 'once /themes/drumroll.mp3']);
    });

    it('waits again before the drumroll for a track that started during the gap', async () => {
      await playing(RESULTS);
      audio.silent = false;
      await vi.advanceTimersByTimeAsync(2_000);
      expect(sounds).toEqual([]);

      audio.pause();
      await settle();
      expect(sounds).toEqual(['spotify paused', 'once /themes/drumroll.mp3']);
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

  it('fades the Theme out and plays nothing more once the Host Console closes', async () => {
    await playing(RESULTS);

    themes.stop();
    themes.setCue(LOBBY);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(sounds).toEqual([]);
  });
});
