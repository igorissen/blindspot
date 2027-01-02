import { signal } from '@angular/core';
import { type HostAudio, type HostAudioFailure, musicSourceAudio } from './host-audio';

/** Spotify's audio as a spec sees it: what it was readied with, its volumes, and its waits. */
class RecordingSpotifyAudio implements HostAudio {
  readonly failure = signal<HostAudioFailure | null>(null);
  readonly stopListeners: ((reason: string) => void)[] = [];
  reconnects = 0;
  readonly connections: unknown[] = [];
  readonly volumes: number[] = [];
  readonly waited: string[] = [];
  readonly themes: string[] = [];
  readonly fades: number[] = [];
  connect(signIn: unknown): void {
    this.connections.push(signIn);
  }
  onStop(listener: (reason: string) => void): void {
    this.stopListeners.push(listener);
  }
  reconnect(): Promise<boolean> {
    this.reconnects++;
    return Promise.resolve(false);
  }
  unlock(): void {}
  setVolume(volume: number): void {
    this.volumes.push(volume);
  }
  whenPlaying(trackId: string): Promise<void> {
    this.waited.push(trackId);
    return new Promise(() => undefined);
  }
  playTheme(trackId: string, _signal?: AbortSignal, onLost?: () => void) {
    this.themes.push(trackId);
    onLost?.();
    return Promise.resolve({ title: 'Cloud', artists: ['Lukrembo'], coverUrl: null });
  }
  fadeOut(ms: number): Promise<void> {
    this.fades.push(ms);
    return Promise.resolve();
  }
  whenSilent(): Promise<void> {
    return new Promise(() => undefined);
  }
}

describe('the Host Console’s audio for the music source the server runs', () => {
  let spotify: RecordingSpotifyAudio[];
  let audio: HostAudio;

  beforeEach(() => {
    spotify = [];
    audio = musicSourceAudio(() => {
      const created = new RecordingSpotifyAudio();
      spotify.push(created);
      return created;
    });
  });

  it('plays no Spotify under the fake, whose track is playing as soon as it is asked for', async () => {
    audio.connect({ status: 'notNeeded' });

    await expect(audio.whenPlaying('nn-1')).resolves.toBeUndefined();
    expect(spotify).toEqual([]);
  });

  it('uses Spotify’s audio once the sign-in shows Spotify, at the volume the Host set before', () => {
    audio.setVolume(0.3);

    audio.connect({ status: 'signedOut', error: null });
    audio.connect({ status: 'signedIn' });
    void audio.whenPlaying('sp-track');

    expect(spotify).toHaveLength(1);
    expect(spotify[0]?.volumes).toEqual([0.3]);
    expect(spotify[0]?.connections).toEqual([
      { status: 'signedOut', error: null },
      { status: 'signedIn' },
    ]);
    expect(spotify[0]?.waited).toEqual(['sp-track']);
  });

  it('waits for no track before the server has said which music source it runs', async () => {
    await expect(audio.whenPlaying('sp-track')).rejects.toThrow();
  });

  it('passes on Spotify’s failure, its stops and its reconnects', async () => {
    const stops: string[] = [];
    audio.onStop((reason) => stops.push(reason));
    expect(audio.failure()).toBeNull();

    audio.connect({ status: 'signedIn' });
    spotify[0]!.failure.set('premium');
    for (const listener of spotify[0]!.stopListeners) listener('Spotify went offline.');

    expect(audio.failure()).toBe('premium');
    expect(stops).toEqual(['Spotify went offline.']);
    await expect(audio.reconnect()).resolves.toBe(false);
    expect(spotify[0]?.reconnects).toBe(1);
  });

  it('has nothing to reconnect under the fake, nor before the server said which source it runs', async () => {
    await expect(audio.reconnect()).resolves.toBe(true);

    audio.connect({ status: 'notNeeded' });

    await expect(audio.reconnect()).resolves.toBe(true);
    expect(audio.failure()).toBeNull();
  });

  it('plays no Theme’s Spotify track under the fake, so the Themes play their files', async () => {
    audio.connect({ status: 'notNeeded' });

    await expect(audio.playTheme('5cZHn5iro8TInpLo0UyILQ')).rejects.toThrow();
    await expect(audio.fadeOut(500)).resolves.toBeUndefined();
    await expect(audio.whenSilent()).resolves.toBeUndefined();
  });

  it('plays no Theme before the server has said which music source it runs', async () => {
    await expect(audio.playTheme('5cZHn5iro8TInpLo0UyILQ')).rejects.toThrow();
    await expect(audio.whenSilent()).resolves.toBeUndefined();
  });

  it('plays the Themes, fades and waits for silence through Spotify’s audio once it runs', async () => {
    audio.connect({ status: 'signedIn' });

    let lost = false;
    await expect(
      audio.playTheme('5cZHn5iro8TInpLo0UyILQ', undefined, () => (lost = true)),
    ).resolves.toEqual({
      title: 'Cloud',
      artists: ['Lukrembo'],
      coverUrl: null,
    });
    expect(lost).toBe(true);
    await audio.fadeOut(500);
    let silent = false;
    void audio.whenSilent().then(() => (silent = true));
    await Promise.resolve();

    expect(spotify[0]?.themes).toEqual(['5cZHn5iro8TInpLo0UyILQ']);
    expect(spotify[0]?.fades).toEqual([500]);
    expect(silent).toBe(false);
  });
});
