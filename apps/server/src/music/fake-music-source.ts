import type { PlaylistSummary, SignIn } from '@blindspot/shared';
import {
  type LoadedPlaylist,
  type MusicSource,
  MusicSourceError,
  type PlaylistItem,
  type ThemeTrackLists,
} from './music-source.js';

/** One entry of a fake Playlist, written short: a track is playable and 3 minutes long unless it says otherwise. */
export type FakeItem =
  | {
      kind: 'track';
      id: string;
      title: string;
      artists: string[];
      durationMs?: number;
      playable?: boolean;
    }
  | { kind: 'episode' | 'localFile'; id: string; title: string };

export interface FakePlaylist {
  id: string;
  name: string;
  items: FakeItem[];
  /** Greys the Playlist out with this explanation, and makes loading it fail with it. */
  unavailableReason?: string;
}

/**
 * The in-memory music source behind `MUSIC_SOURCE=fake` and the tests: no
 * Spotify, no sound. It records every `play`, `pause` and `reconnect` that succeeds, and a
 * test can make its next call to a method fail, or every play of one track.
 */
export class FakeMusicSource implements MusicSource {
  /** The fake has no Theme tracks to play: the Host Console plays each Theme's file instead. */
  readonly themeTracks: ThemeTrackLists = {
    lobby: ['fake-lobby'],
    reveal: ['fake-reveal'],
    results: ['fake-results'],
  };
  readonly plays: { trackId: string; offsetMs: number }[] = [];
  pauses = 0;
  reconnects = 0;
  private readonly failures = new Map<keyof MusicSource, Error>();
  private readonly failingTracks = new Set<string>();

  constructor(private readonly playlists: FakePlaylist[] = DEMO_PLAYLISTS) {}

  /** Makes the next call to `method` reject with `error`. */
  failNext(method: keyof MusicSource, error = new Error(`The fake ${method} failed`)): void {
    this.failures.set(method, error);
  }

  /** Makes every play of `trackId` reject, as a track Spotify lists as playable but can't play. */
  failTrack(trackId: string): void {
    this.failingTracks.add(trackId);
  }

  signIn(): SignIn {
    return { status: 'notNeeded' };
  }

  async listPlaylists(): Promise<PlaylistSummary[]> {
    this.throwIfFailing('listPlaylists');
    return this.playlists.map(({ id, name, items, unavailableReason = null }) => ({
      id,
      name,
      itemCount: items.length,
      unavailableReason,
    }));
  }

  async loadPlaylist(reference: string): Promise<LoadedPlaylist> {
    this.throwIfFailing('loadPlaylist');
    const playlist = this.playlists.find(({ id }) => id === reference);
    if (!playlist) throw new Error(`The fake has no Playlist ${reference}`);
    if (playlist.unavailableReason) throw new MusicSourceError(playlist.unavailableReason);
    return { id: playlist.id, name: playlist.name, items: playlist.items.map(toPlaylistItem) };
  }

  async play(trackId: string, offsetMs: number): Promise<void> {
    this.throwIfFailing('play');
    if (this.failingTracks.has(trackId)) throw new Error(`The fake can't play track ${trackId}`);
    this.plays.push({ trackId, offsetMs });
  }

  async pause(): Promise<void> {
    this.throwIfFailing('pause');
    this.pauses++;
  }

  async reconnect(): Promise<void> {
    this.throwIfFailing('reconnect');
    this.reconnects++;
  }

  private throwIfFailing(method: keyof MusicSource): void {
    const error = this.failures.get(method);
    if (!error) return;
    this.failures.delete(method);
    throw error;
  }
}

function toPlaylistItem(item: FakeItem): PlaylistItem {
  if (item.kind !== 'track') return { kind: item.kind };
  const { id, title, artists, durationMs = 180_000, playable = true } = item;
  return { kind: 'track', playable, track: { id, title, artists, durationMs, coverUrl: null } };
}

function track(id: string, title: string, ...artists: string[]): FakeItem {
  return { kind: 'track', id, title, artists };
}

/** What `MUSIC_SOURCE=fake` offers: made-up tracks, a few items for a load to skip, and one Playlist greyed out. */
export const DEMO_PLAYLISTS: FakePlaylist[] = [
  {
    id: 'demo-neon-nights',
    name: 'Neon Nights',
    items: [
      track('nn-1', 'Midnight Arcade', 'The Pixel Hearts'),
      track('nn-2', 'Glowstick Summer', 'Luna Vega', 'DJ Parallax'),
      track('nn-3', 'Cassette Love', 'Synthwave Social Club'),
      { kind: 'episode', id: 'nn-4', title: 'The Neon Podcast, Episode 12' },
      track('nn-5', 'Satellite Heart', 'Orbit & The Moons'),
      { kind: 'track', id: 'nn-6', title: 'Gone Grey', artists: ['Vanished'], playable: false },
      track('nn-7', 'Laser Tag', 'Kid Voltage'),
      { kind: 'localFile', id: 'nn-8', title: 'my-demo-final-v3.mp3' },
      track('nn-9', 'Electric Avenue Parade', 'The Night Shift'),
      track('nn-10', 'Disco Comet', 'Stellar Ray', 'Mira Bloom'),
    ],
  },
  {
    id: 'demo-sunday-coffee',
    name: 'Sunday Coffee',
    items: [
      track('sc-1', 'Slow Pour', 'Maple & Oak'),
      track('sc-2', 'Window Seat', 'Juniper Lane'),
      track('sc-3', 'Crossword Morning', 'The Quiet Hours'),
      track('sc-4', 'Oat Milk Blues', 'Harbor Lights', 'Penny Gale'),
      track('sc-5', 'Second Cup', 'Ellis Moon'),
    ],
  },
  {
    id: 'demo-weekly-hits',
    name: 'Weekly Hits',
    items: [track('wh-1', 'Number One Again', 'The Charts')],
    unavailableReason: 'The fake music source can’t read this Playlist: pick another one.',
  },
];
