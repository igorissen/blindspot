import { type HostAudio, musicSourceAudio } from './host-audio';

/** Spotify's audio as a spec sees it: what it was readied with, its volumes, and its waits. */
class RecordingSpotifyAudio implements HostAudio {
  readonly connections: unknown[] = [];
  readonly volumes: number[] = [];
  readonly waited: string[] = [];
  connect(signIn: unknown): void {
    this.connections.push(signIn);
  }
  unlock(): void {}
  setVolume(volume: number): void {
    this.volumes.push(volume);
  }
  whenPlaying(trackId: string): Promise<void> {
    this.waited.push(trackId);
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
});
