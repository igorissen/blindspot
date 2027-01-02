import { signal } from '@angular/core';
import {
  DISPLAY_CLOSED_EVENT,
  type HostSnapshot,
  SNAPSHOT_EVENT,
  type ThemeTracks,
  type TrackDetails,
} from '@blindspot/shared';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { type FakeSessionSocket, fakeSessionSockets } from '../session/fake-session-socket';
import { FakeWakeLock, settleWakeLock as settle } from '../session/fake-wake-lock';
import { SCREEN_WAKE_LOCK } from '../session/screen-wake-lock';
import { SESSION_SOCKET_FACTORY } from '../session/session-socket';
import { words } from '../session/words';
import { HOST_AUDIO, type HostAudio, type HostAudioFailure } from './host-audio';
import HostPage from './host-page';
import { FakeThemeFiles } from './fake-theme-files';
import { THEME_FILES } from './theme-files';

/**
 * Every sound the Host Console started or faded, oldest first, from Spotify and the Themes' files
 * alike, with the commands it sent between them: one sound at a time reads off it in order.
 */
let sounds: string[];

/** Host Console audio a spec controls: it counts unlocks and reports playing when the spec says. */
class RecordingHostAudio implements HostAudio {
  readonly failure = signal<HostAudioFailure | null>(null);
  unlocks = 0;
  /** How many reconnects were asked for; each settles when the spec says. */
  reconnects = 0;
  private readonly stopListeners: ((reason: string) => void)[] = [];
  private readonly reconnecting: ((ready: boolean) => void)[] = [];
  /** Every sign-in the audio was readied with, oldest first. */
  readonly connections: HostSnapshot['signIn'][] = [];
  /** Every volume set, from 0 to 1, oldest first. */
  readonly volumes: number[] = [];
  /** The id of every track waited for, oldest first. */
  readonly waited: string[] = [];
  /** The waits not settled yet, oldest first: a page may wait for the same track twice. */
  private readonly pending: { trackId: string; resolve: () => void; reject: () => void }[] = [];
  /** Whether Spotify plays a Theme's track when asked: `false` as under the fake music source. */
  themesPlay = true;
  /** Fades that wait for the spec's `finishFade`, when it holds them. */
  holdFades = false;
  private readonly fading: (() => void)[] = [];

  playTheme(trackId: string): Promise<TrackDetails> {
    if (!this.themesPlay) return Promise.reject(new Error('Spotify can’t play it'));
    sounds.push(`spotify ${trackId}`);
    return Promise.resolve({
      title: `Title of ${trackId}`,
      artists: ['Moavii'],
      coverUrl: `https://i.scdn.co/${trackId}`,
    });
  }

  fadeOut(): Promise<void> {
    sounds.push('fade spotify');
    if (!this.holdFades) return Promise.resolve();
    return new Promise((resolve) => this.fading.push(resolve));
  }

  /** Ends the fades held so far: the Theme has paused. */
  finishFade(): void {
    this.fading.splice(0).forEach((resolve) => resolve());
  }

  whenSilent(): Promise<void> {
    return Promise.resolve();
  }

  connect(signIn: HostSnapshot['signIn']): void {
    this.connections.push(signIn);
  }

  onStop(listener: (reason: string) => void): void {
    this.stopListeners.push(listener);
  }

  /** Stops the audio, as Spotify does when it fails in the Host Console mid-Session. */
  stop(reason: string): void {
    for (const listener of this.stopListeners) listener(reason);
  }

  reconnect(): Promise<boolean> {
    this.reconnects++;
    return new Promise((resolve) => this.reconnecting.push(resolve));
  }

  /** Settles the oldest reconnect: `true` once the audio can play again. */
  finishReconnect(ready: boolean): void {
    this.reconnecting.shift()?.(ready);
  }

  unlock(): void {
    this.unlocks++;
  }

  setVolume(volume: number): void {
    this.volumes.push(volume);
  }

  whenPlaying(trackId: string): Promise<void> {
    this.waited.push(trackId);
    return new Promise((resolve, reject) => this.pending.push({ trackId, resolve, reject }));
  }

  /** Plays `trackId`, as the audio would once Spotify starts it: the oldest wait for it settles. */
  startPlaying(trackId: string): void {
    this.settle(trackId)?.resolve();
  }

  /** Fails to play `trackId`. */
  failPlaying(trackId: string): void {
    this.settle(trackId)?.reject();
  }

  private settle(trackId: string) {
    const index = this.pending.findIndex((wait) => wait.trackId === trackId);
    return index === -1 ? undefined : this.pending.splice(index, 1)[0];
  }
}

/** The Theme tracks the server picked for the Session. */
const THEME_TRACKS: ThemeTracks = {
  lobby: 'lobby-track',
  reveal: 'reveal-track',
  results: 'results-track',
};

const LISTED: HostSnapshot = {
  phase: 'setup',
  serverNow: 0,
  signIn: { status: 'notNeeded' },
  playlists: {
    status: 'listed',
    playlists: [
      { id: 'neon', name: 'Neon Nights', itemCount: 10, unavailableReason: null },
      { id: 'coffee', name: 'Sunday Coffee', itemCount: 5, unavailableReason: null },
    ],
  },
  playlist: null,
  settings: { roundLengthSeconds: 30, startPosition: 'start', fixedOffsetSeconds: 30 },
  players: [],
  round: null,
  tracksLeft: 0,
  upNext: null,
  standings: null,
  failedTracks: [],
  playbackStopped: false,
  musicStop: null,
  themeTracks: THEME_TRACKS,
};

const LOADED: HostSnapshot = {
  ...LISTED,
  playlist: { status: 'loaded', id: 'neon', name: 'Neon Nights', loadedCount: 7, skippedCount: 3 },
};

describe('the Host Console', () => {
  let fixture: ComponentFixture<HostPage>;
  let socket: FakeSessionSocket;
  let audio: RecordingHostAudio;
  let themeFiles: FakeThemeFiles;
  let wakeLock: FakeWakeLock;

  /** Opens the Host Console, as a fresh page load would. */
  function open() {
    const sockets = fakeSessionSockets();
    audio = new RecordingHostAudio();
    themeFiles = new FakeThemeFiles(sounds);
    wakeLock = new FakeWakeLock();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SESSION_SOCKET_FACTORY, useValue: sockets.factory },
        { provide: HOST_AUDIO, useValue: audio },
        { provide: THEME_FILES, useValue: themeFiles },
        { provide: SCREEN_WAKE_LOCK, useValue: wakeLock },
      ],
    });
    fixture = TestBed.createComponent(HostPage);
    fixture.detectChanges();
    socket = sockets.opened[0];
  }

  beforeEach(() => {
    localStorage.clear();
    sounds = [];
    open();
  });

  function receive(snapshot: HostSnapshot) {
    socket.emit(SNAPSHOT_EVENT, snapshot);
    fixture.detectChanges();
  }

  const page = (): HTMLElement => fixture.nativeElement;
  const text = () => page().textContent ?? '';
  const playlistStatus = () => page().querySelector('[data-playlist-status]')?.textContent?.trim();

  function button(name: string): HTMLButtonElement {
    const found = [...page().querySelectorAll('button')].find(
      (candidate) =>
        candidate.getAttribute('aria-label') === name || candidate.textContent?.includes(name),
    );
    if (!found) throw new Error(`No button named ${name}`);
    return found;
  }

  function click(name: string) {
    button(name).click();
    fixture.detectChanges();
  }

  function input(label: string): HTMLInputElement {
    const found = [...page().querySelectorAll('label')].find((candidate) =>
      candidate.textContent?.includes(label),
    )?.control;
    if (!(found instanceof HTMLInputElement)) throw new Error(`No input labelled ${label}`);
    return found;
  }

  function change(label: string, value?: string) {
    const control = input(label);
    if (value === undefined) control.checked = true;
    else control.value = value;
    control.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  const SIGNED_OUT: HostSnapshot = {
    ...LISTED,
    signIn: { status: 'signedOut', error: null },
    playlists: null,
  };

  it.each<[string, HostSnapshot['signIn']]>([
    ['needs no sign-in', { status: 'notNeeded' }],
    ['is signed in', { status: 'signedIn' }],
  ])('asks the server for the Playlists once, when the Host %s', (_, signIn) => {
    expect(socket.sent).toEqual([]);

    receive({ ...LISTED, signIn, playlists: null });
    receive({ ...LISTED, signIn });

    expect(socket.sent).toEqual([{ type: 'listPlaylists' }]);
  });

  it('readies the audio with each snapshot’s sign-in, so Spotify’s player connects once the Host signs in', () => {
    receive(SIGNED_OUT);
    receive({ ...LISTED, signIn: { status: 'signedIn' } });

    expect(audio.connections).toEqual([
      { status: 'signedOut', error: null },
      { status: 'signedIn' },
    ]);
  });

  describe('when Spotify can’t start playing here', () => {
    const alert = () => page().querySelector<HTMLElement>('[data-audio-failure]');

    it('says Blindspot needs Spotify Premium, and offers to sign in with another account', () => {
      receive({ ...LISTED, signIn: { status: 'signedIn' } });

      audio.failure.set('premium');
      fixture.detectChanges();

      expect(alert()?.getAttribute('role')).toBe('alert');
      expect(alert()?.textContent).toContain('Blindspot needs Spotify Premium');
      expect(alert()?.querySelector('a')?.getAttribute('href')).toBe('/login');
    });

    it('says to open the Host Console in a supported browser at 127.0.0.1 when this one can’t play Spotify', () => {
      receive({ ...LISTED, signIn: { status: 'signedIn' } });

      audio.failure.set('browser');
      fixture.detectChanges();

      expect(alert()?.getAttribute('role')).toBe('alert');
      expect(alert()?.textContent).toContain('Spotify can’t play in this browser');
      expect(alert()?.textContent).toMatch(
        /Open http:\/\/127\.0\.0\.1(:\d+)?\/host in an up-to-date Chrome, Edge, Firefox or Safari/,
      );
    });
  });

  describe('the Screen Wake Lock', () => {
    it('keeps the laptop awake while the Host Console is open', async () => {
      await settle();

      expect(wakeLock.held).toBe(1);
    });

    it('takes the lock again when the Host Console is back in view', async () => {
      await settle();

      wakeLock.hidePage();
      await settle();
      expect(wakeLock.held).toBe(0);
      wakeLock.showPage();
      await settle();

      expect(wakeLock.held).toBe(1);
    });

    it('lets the lock go once the Host Console closes', async () => {
      await settle();

      fixture.destroy();
      await settle();

      expect(wakeLock.held).toBe(0);
    });
  });

  describe('while the Host is signed out of Spotify', () => {
    const signInLink = () =>
      [...page().querySelectorAll('a')].find((link) => link.textContent?.includes('Sign in'));

    it('offers to sign in to Spotify instead of the Playlists', () => {
      receive(SIGNED_OUT);

      expect(signInLink()?.textContent?.trim()).toBe('Sign in to Spotify');
      expect(signInLink()?.getAttribute('href')).toBe('/login');
      expect(text()).not.toContain('Pick a Playlist');
      expect(socket.sent).toEqual([]);
    });

    it('says why the last sign-in failed', () => {
      receive({
        ...SIGNED_OUT,
        signIn: { status: 'signedOut', error: 'This sign-in has expired. Sign in again.' },
      });

      expect(page().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        'This sign-in has expired. Sign in again.',
      );
      expect(signInLink()).toBeDefined();
    });

    it('says playing in the browser needs Spotify Premium, under equaliser bars screen readers skip', () => {
      receive(SIGNED_OUT);

      const signIn = page().querySelector('section[aria-labelledby="sign-in"]')!;
      expect(signIn.textContent).toContain('Playing in the browser needs Spotify Premium.');
      const bars = signIn.querySelector('[data-equaliser]');
      expect(bars?.getAttribute('aria-hidden')).toBe('true');
    });

    it('offers no settings drawer until the Host signs in', () => {
      receive(SIGNED_OUT);

      expect(page().querySelector('#settings-drawer')).toBeNull();
      expect(() => button('Settings')).toThrow();

      receive({ ...LISTED, signIn: { status: 'signedIn' } });

      expect(button('Settings').getAttribute('aria-expanded')).toBe('true');
      expect(page().querySelector('#settings-drawer')).not.toBeNull();
    });
  });

  it('says the Playlists are loading', () => {
    receive({ ...LISTED, playlists: { status: 'loading' } });

    expect(text()).toContain('Loading your Playlists…');
  });

  it('says when the Playlists could not be listed', () => {
    receive({
      ...LISTED,
      playlists: { status: 'failed', error: 'Could not list your Playlists.' },
    });

    expect(text()).toContain('Could not list your Playlists.');
  });

  it('lists the Playlists and loads the one the Host picks', () => {
    receive(LISTED);

    expect(button('Neon Nights').textContent).toContain('10 items');
    click('Sunday Coffee');

    expect(socket.sent).toContainEqual({ type: 'pickPlaylist', playlistId: 'coffee' });
  });

  describe('a Playlist the Host can’t pick', () => {
    const REASON =
      'Spotify doesn’t let apps read its own Playlists: copy the tracks into one of yours.';

    beforeEach(() =>
      receive({
        ...LISTED,
        playlists: {
          status: 'listed',
          playlists: [
            { id: 'neon', name: 'Neon Nights', itemCount: 10, unavailableReason: null },
            { id: 'hits', name: 'Top Hits', itemCount: null, unavailableReason: REASON },
          ],
        },
      }),
    );

    it('is greyed out, with the reason beside it', () => {
      const greyed = button('Top Hits');
      const explanation = page().querySelector(`#${greyed.getAttribute('aria-describedby')}`);

      expect(greyed.disabled).toBe(true);
      expect(explanation?.textContent?.trim()).toBe(REASON);
      expect(button('Neon Nights').disabled).toBe(false);
    });

    it('leaves out an item count the music source can’t tell', () => {
      expect(button('Top Hits').textContent?.trim()).toBe('Top Hits');
    });
  });

  describe('pasting a Playlist link', () => {
    const LINK = 'https://open.spotify.com/playlist/3cEYpjA9oz9GiPac4AsH4n?si=abc';

    function paste(link: string) {
      input('Playlist link').value = link;
      page().querySelector('form')?.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
    }

    it('loads the Playlist the link points to', () => {
      receive(LISTED);

      paste(`  ${LINK} `);

      expect(socket.sent).toContainEqual({ type: 'pickPlaylistLink', link: LINK });
    });

    it('sends nothing for an empty link', () => {
      receive(LISTED);

      paste('   ');

      expect(socket.sent.filter(({ type }) => type === 'pickPlaylistLink')).toEqual([]);
    });

    it('is offered even when the Playlists could not be listed', () => {
      receive({
        ...LISTED,
        playlists: { status: 'failed', error: 'Could not list your Playlists.' },
      });

      expect(input('Playlist link')).toBeDefined();
    });
  });

  it('says Blindspot needs Spotify Premium when the music source says so', () => {
    receive({
      ...LISTED,
      playlists: { status: 'failed', error: 'Blindspot needs Spotify Premium.' },
    });

    expect(page().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Blindspot needs Spotify Premium.',
    );
    expect(button('Start Session').disabled).toBe(true);
  });

  it('marks the picked Playlist', () => {
    receive(LOADED);

    expect(button('Neon Nights').getAttribute('aria-pressed')).toBe('true');
    expect(button('Sunday Coffee').getAttribute('aria-pressed')).toBe('false');
  });

  describe('a Playlist’s cover tile', () => {
    const cover = (name: string) => {
      const tile = button(name).querySelector<HTMLElement>('[data-cover]')!;
      return [tile.style.getPropertyValue('--back'), tile.style.getPropertyValue('--disc')];
    };

    it('is decorative, leaving the card named by the Playlist and its items', () => {
      receive(LISTED);

      expect(button('Neon Nights').querySelector('[data-cover]')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(button('Neon Nights').textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Neon Nights 10 items',
      );
    });

    it('keeps its two colours from one visit to the next, the disc never the square’s', () => {
      receive(LISTED);
      const first = cover('Neon Nights');

      open();
      receive(LISTED);

      expect(cover('Neon Nights')).toEqual(first);
      expect(first[0]).not.toBe(first[1]);
    });

    it('is never pink or cyan, which mean only Title and Artist', () => {
      const ids = ['neon', 'coffee', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
      receive({
        ...LISTED,
        playlists: {
          status: 'listed',
          playlists: ids.map((id) => ({
            id,
            name: `Playlist ${id}`,
            itemCount: 1,
            unavailableReason: null,
          })),
        },
      });

      const colours = ids.flatMap((id) => cover(`Playlist ${id}`));
      expect(colours.filter((colour) => /pink|cyan/.test(colour))).toEqual([]);
      expect(new Set(colours).size).toBeGreaterThan(2);
    });

    it('is grey for a Playlist the Host can’t pick', () => {
      receive({
        ...LISTED,
        playlists: {
          status: 'listed',
          playlists: [
            { id: 'hits', name: 'Top Hits', itemCount: 3, unavailableReason: 'Not readable.' },
          ],
        },
      });

      expect(cover('Top Hits')).toEqual(['#3a2468', '#6b54a8']);
    });
  });

  it('shows how many tracks loaded and how many were skipped', () => {
    receive(LOADED);

    expect(playlistStatus()).toBe('7 tracks loaded, 3 skipped');
  });

  it.each<[string, HostSnapshot['playlist'], string]>([
    ['is loading', { status: 'loading', id: 'neon' }, 'Loading the Playlist…'],
    [
      'failed to load',
      { status: 'failed', id: 'neon', error: 'Could not load this Playlist.' },
      'Could not load this Playlist.',
    ],
    [
      'has no playable track',
      { status: 'loaded', id: 'neon', name: 'Neon Nights', loadedCount: 0, skippedCount: 4 },
      '0 tracks loaded, 4 skipped',
    ],
  ])('keeps Start Session disabled while the Playlist %s', (_, playlist, status) => {
    receive({ ...LISTED, playlist });

    expect(playlistStatus()).toBe(status);
    expect(button('Start Session').disabled).toBe(true);
  });

  it('starts the Session once a Playlist with tracks has loaded', () => {
    receive(LOADED);

    click('Start Session');

    expect(socket.sent).toContainEqual({ type: 'startSession' });
  });

  describe('in Joining', () => {
    beforeEach(() => receive({ ...LOADED, phase: 'joining' }));

    it('shows the locked Playlist and no Playlist to pick', () => {
      expect(text()).toContain('Neon Nights');
      expect(text()).toContain('7 tracks, locked');
      expect(page().querySelector('[aria-pressed]')).toBeNull();
    });

    it('tells the Host how Players join and when to start', () => {
      expect(text()).toContain(
        'Players join from the QR code on the TV. Start the first Round once everyone is in.',
      );
    });

    it('goes back to Setup from the ⋯ menu', () => {
      expect(text()).not.toContain('Back to Setup');

      click('More');
      click('Back to Setup');

      expect(socket.sent).toContainEqual({ type: 'backToSetup' });
    });

    it('lists the joined Players, each online or offline, with a dot', () => {
      receive({
        ...LOADED,
        phase: 'joining',
        players: [
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
          { nickname: 'Bob', color: '#1FE5FF', online: false, points: 0 },
        ],
      });

      const items = [...page().querySelectorAll('[data-players] li')];
      expect(items).toHaveLength(2);
      expect(words(items[0])).toContain('Alice Online 0 points');
      expect(words(items[1])).toContain('Bob Offline 0 points');
      expect(items[0].querySelector('[data-online-dot]')?.getAttribute('data-online')).toBe('true');
      expect(items[1].querySelector('[data-online-dot]')?.getAttribute('data-online')).toBe(
        'false',
      );
    });

    it('heads the Players with how many have joined', () => {
      receive({
        ...LOADED,
        phase: 'joining',
        players: [
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
          { nickname: 'Bob', color: '#1FE5FF', online: false, points: 0 },
        ],
      });

      expect(words(page().querySelector('#players')!)).toBe('Players 2 joined');
    });

    it('shows each Player’s avatar in their own neon colour, grey while they are offline', () => {
      receive({
        ...LOADED,
        phase: 'joining',
        players: [
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
          { nickname: 'Bob', color: '#1FE5FF', online: false, points: 0 },
        ],
      });

      const avatars = [
        ...page().querySelectorAll<HTMLElement>('[data-players] [data-player-avatar]'),
      ];
      expect(avatars.map((avatar) => avatar.style.getPropertyValue('--avatar-color'))).toEqual([
        '#FF2E93',
        '#1FE5FF',
      ]);
      expect(avatars.map((avatar) => avatar.hasAttribute('data-offline'))).toEqual([false, true]);
    });

    it('offers to remove each Player with an icon-only button named after them', () => {
      receive({
        ...LOADED,
        phase: 'joining',
        players: [{ nickname: 'Alice', color: '#FF2E93', online: true, points: 0 }],
      });

      const remove = page().querySelector('[data-players] li button')!;
      expect(remove.getAttribute('aria-label')).toBe('Remove Alice');
      expect(remove.textContent?.trim()).toBe('');
    });

    it('shows each Player’s points in the Session', () => {
      receive({
        ...LOADED,
        phase: 'joining',
        players: [
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 5 },
          { nickname: 'Bob', color: '#1FE5FF', online: false, points: 0 },
        ],
      });

      expect(
        [...page().querySelectorAll('[data-players] [data-points]')].map((points) =>
          points.textContent?.trim(),
        ),
      ).toEqual(['5 points', '0 points']);
    });

    it('shows no Players panel back in Setup, though the Players are still in the Session', () => {
      const players = [{ nickname: 'Alice', color: '#FF2E93' as const, online: true, points: 0 }];
      receive({ ...LOADED, phase: 'joining', players });
      expect(page().querySelector('[data-players]')).not.toBeNull();

      receive({ ...LOADED, phase: 'setup', players });

      expect(page().querySelector('[data-players]')).toBeNull();
    });

    it('shows no Players section when nobody joined', () => {
      receive({ ...LOADED, phase: 'joining', players: [] });

      expect(page().querySelector('[data-players]')).toBeNull();
    });
  });

  describe('a Round', () => {
    const JOINED: HostSnapshot = {
      ...LOADED,
      phase: 'joining',
      players: [{ nickname: 'Alice', color: '#FF2E93', online: true, points: 0 }],
      tracksLeft: 7,
    };
    const TRACK = {
      id: 'sp-midnight-arcade',
      title: 'Midnight Arcade',
      artists: ['The Pixel Hearts', 'Luna Vega'],
      coverUrl: 'https://covers.example/midnight.jpg',
    };
    /** The first Round, its track asked for but not playing yet. */
    const STARTING: HostSnapshot = {
      ...JOINED,
      phase: 'round',
      serverNow: 1_000,
      round: { number: 1, roundEndsAt: null, track: TRACK, guesses: [] },
      tracksLeft: 6,
    };
    /** The first Round, 30 s left on the server's clock. */
    const PLAYING: HostSnapshot = {
      ...STARTING,
      round: { number: 1, roundEndsAt: 31_000, track: TRACK, guesses: [] },
    };
    const countdown = () => page().querySelector('[data-countdown]')?.textContent?.trim();
    const flush = async () => {
      await Promise.resolve();
      fixture.detectChanges();
    };

    afterEach(() => vi.useRealTimers());

    it('can’t start the first Round before a Player joins', () => {
      receive({ ...JOINED, players: [] });

      expect(button('Start Round').disabled).toBe(true);
      expect(text()).toContain('Waiting for a Player to join');
    });

    describe('the main button', () => {
      const main = () => [
        ...page().querySelectorAll<HTMLButtonElement>('[data-main-action] button'),
      ];
      /** Presses Space on `target`, the page itself unless a control has focus. */
      function space(target: Element = document.body) {
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
        );
        fixture.detectChanges();
      }
      const LAST_REVEAL: HostSnapshot = { ...PLAYING, phase: 'reveal', tracksLeft: 0 };

      it.each<[string, string, HostSnapshot]>([
        ['Setup', 'Start Session', LOADED],
        ['Joining', 'Start Round', JOINED],
        ['a Round', 'End Round early', PLAYING],
        ['a Reveal', 'Start Round', { ...PLAYING, phase: 'reveal' }],
        ['a voided Round', 'Start Round', { ...PLAYING, phase: 'voided' }],
        ['the last Reveal', 'Final results', LAST_REVEAL],
        ['the Results', 'New Session', { ...LAST_REVEAL, phase: 'results', standings: [] }],
      ])('is the one main button in %s: %s', (_, label, snapshot) => {
        receive(snapshot);

        // Its "Space" key cap is hidden from its name: aria-keyshortcuts says it instead.
        expect(main().map((found) => nameOf(found))).toEqual([label]);
        expect(main()[0].querySelector('kbd[aria-hidden="true"]')?.textContent).toBe('Space');
      });

      it('is not there while the Host is signed out of Spotify', () => {
        receive({ ...LISTED, signIn: { status: 'signedOut', error: null }, playlists: null });

        expect(main()).toEqual([]);
      });

      it.each<[string, HostSnapshot, object]>([
        ['starts the Session', LOADED, { type: 'startSession' }],
        ['starts the Round', JOINED, { type: 'startRound' }],
        ['ends the Round early', PLAYING, { type: 'endRound' }],
        ['asks for the Results', LAST_REVEAL, { type: 'showResults' }],
      ])('runs on Space: %s', (_, snapshot, command) => {
        receive(snapshot);

        space();

        expect(socket.sent).toContainEqual(command);
      });

      it('unlocks audio when Space starts the Round', () => {
        receive(JOINED);

        space();

        expect(audio.unlocks).toBe(1);
      });

      it('does nothing on Space while it is disabled', () => {
        receive({ ...JOINED, players: [] });

        space();

        expect(socket.sent).not.toContainEqual({ type: 'startRound' });
      });

      it('leaves Space to a text field or a focused button', () => {
        receive(LISTED);
        receive(LOADED);
        space(input('Playlist link'));
        space(button('Sunday Coffee'));

        expect(socket.sent).not.toContainEqual({ type: 'startSession' });
      });

      it('does nothing on Space while the ⋯ menu is open', () => {
        receive(PLAYING);
        click('More');

        space();

        expect(socket.sent).not.toContainEqual({ type: 'endRound' });
      });

      it('does nothing on Space while a confirm is open, until Esc cancels it', () => {
        receive(PLAYING);
        click('Void Round');

        space();
        expect(socket.sent).not.toContainEqual({ type: 'endRound' });

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(page().querySelector('[role="alertdialog"]')).toBeNull();

        space();
        expect(socket.sent).toContainEqual({ type: 'endRound' });
        expect(socket.sent).not.toContainEqual({ type: 'voidRound' });
      });
    });

    describe('with every Player offline', () => {
      const OFFLINE: HostSnapshot['players'] = [
        { nickname: 'Alice', color: '#FF2E93', online: false, points: 0 },
        { nickname: 'Bob', color: '#1FE5FF', online: false, points: 0 },
      ];
      const warning = () => page().querySelector('[data-offline-warning]')?.textContent;

      it('warns before the first Round too, and still starts it', () => {
        receive({ ...JOINED, players: OFFLINE });

        expect(warning()).toContain('Every Player is offline');
        click('Start Round');

        expect(socket.sent).toContainEqual({ type: 'startRound' });
      });

      it('warns before a later Round, and still starts it', () => {
        receive({ ...PLAYING, phase: 'reveal', players: OFFLINE });

        expect(warning()).toContain('Every Player is offline');
        click('Start Round');

        expect(socket.sent).toContainEqual({ type: 'startRound' });
      });

      it('gives no warning while a Player is online', () => {
        receive({
          ...PLAYING,
          phase: 'reveal',
          players: [OFFLINE[0], { ...OFFLINE[1], online: true }],
        });

        expect(warning()).toBeUndefined();
      });
    });

    it('unlocks audio and starts the Round on the Host’s click', () => {
      receive(JOINED);

      click('Start Round');

      expect(audio.unlocks).toBe(1);
      expect(socket.sent).toContainEqual({ type: 'startRound' });
    });

    it('says why the server refused to start the Round', async () => {
      receive(JOINED);
      socket.nextAck({
        ok: false,
        error: 'Wait for at least one Player to join before the first Round.',
      });

      click('Start Round');
      await flush();

      expect(page().querySelector('[role="alert"]')?.textContent).toContain(
        'Wait for at least one Player to join',
      );
    });

    it('reports the track playing once, when the audio starts it', async () => {
      receive(JOINED);
      receive(STARTING);
      expect(text()).toContain('Starting the track…');
      expect(socket.sent).not.toContainEqual({ type: 'trackPlaying', round: 1, trackId: TRACK.id });

      audio.startPlaying(TRACK.id);
      await flush();
      receive({ ...STARTING, serverNow: 1_100 });

      expect(audio.waited).toEqual([TRACK.id]);
      expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([
        { type: 'trackPlaying', round: 1, trackId: TRACK.id },
      ]);
    });

    it('leaves a track the audio fails to start to the server, which skips it', async () => {
      receive(JOINED);
      receive(STARTING);

      audio.failPlaying(TRACK.id);
      await flush();
      receive({ ...STARTING, serverNow: 1_100 });

      expect(audio.waited).toEqual([TRACK.id]);
      expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([]);
    });

    describe('a track that fails to play', () => {
      const NEXT_TRACK = {
        id: 'sp-neon-rain',
        title: 'Neon Rain',
        artists: ['Static Bloom'],
        coverUrl: null,
      };
      const failed = { title: TRACK.title, artists: TRACK.artists, coverUrl: TRACK.coverUrl };
      /** Round 1 still starting, on the next track, once its first track failed. */
      const SKIPPED: HostSnapshot = {
        ...STARTING,
        serverNow: 6_000,
        round: { ...STARTING.round!, track: NEXT_TRACK },
        tracksLeft: 5,
        failedTracks: [failed],
      };
      const toast = () => page().querySelector('[data-toast]')?.textContent?.trim();

      it('waits for the next track the server tries in the same Round, and reports only it playing', async () => {
        receive(JOINED);
        receive(STARTING);
        receive(SKIPPED);

        audio.startPlaying(TRACK.id);
        await flush();
        expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([]);

        audio.startPlaying(NEXT_TRACK.id);
        await flush();
        expect(audio.waited).toEqual([TRACK.id, NEXT_TRACK.id]);
        expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([
          { type: 'trackPlaying', round: 1, trackId: NEXT_TRACK.id },
        ]);
      });

      it('toasts no earlier failure when the page opens on it', () => {
        receive(SKIPPED);

        expect(toast()).toBeUndefined();
      });

      it('says which track was skipped in a toast that goes away on its own', () => {
        vi.useFakeTimers();
        open();
        receive(STARTING);
        expect(toast()).toBeUndefined();

        receive(SKIPPED);
        expect(toast()).toBe('Track “Midnight Arcade” couldn’t play, skipped');
        expect(text()).toContain('Neon Rain');

        vi.advanceTimersByTime(6_000);
        fixture.detectChanges();
        expect(toast()).toBeUndefined();
      });

      it('says play stopped once tracks kept failing, until the Host starts a Round again', () => {
        const stopped: HostSnapshot = {
          ...JOINED,
          tracksLeft: 4,
          failedTracks: [failed, NEXT_TRACK, { ...NEXT_TRACK, title: 'Third' }],
          playbackStopped: true,
        };
        receive(stopped);
        expect(page().querySelector('[role="alert"]')?.textContent).toContain(
          'Playback keeps failing: check Spotify',
        );

        receive({ ...STARTING, failedTracks: [] });
        expect(text()).not.toContain('Playback keeps failing');
      });

      it('says nothing of failing playback while play has not stopped on it', () => {
        receive({ ...JOINED, failedTracks: [failed] });

        expect(text()).not.toContain('Playback keeps failing');
      });

      it('sends the Host back to Setup when every track failed before the first Round', () => {
        receive({ ...JOINED, tracksLeft: 0, failedTracks: [failed], playbackStopped: false });

        expect(button('Start Round').disabled).toBe(true);
        expect(text()).toContain('No track is left to play: go back to Setup to pick a Playlist.');
      });
    });

    describe('the music stopping', () => {
      const banner = () => page().querySelector<HTMLElement>('[data-music-stopped]');
      const reconnects = () => socket.sent.filter(({ type }) => type === 'reconnectMusic');
      const STOP = {
        reason: 'Your Spotify sign-in ran out. Sign in again.',
        reconnecting: false,
        reconnectFailed: false,
      };
      const stopped = (snapshot: HostSnapshot, stop = {}): HostSnapshot => ({
        ...snapshot,
        musicStop: { ...STOP, ...stop },
      });

      it('shows a Music stopped banner with why, Sign in again and Reconnect, and lets the Round run on', () => {
        receive(PLAYING);
        receive(stopped(PLAYING));

        expect(banner()?.getAttribute('role')).toBe('alert');
        expect(banner()?.textContent).toContain('Music stopped');
        expect(banner()?.textContent).toContain('Your Spotify sign-in ran out. Sign in again.');
        const signIn = banner()?.querySelector('a');
        expect(signIn?.textContent?.trim()).toBe('Sign in again');
        expect(signIn?.getAttribute('href')).toBe('/login');
        expect(button('Reconnect').disabled).toBe(false);
        expect(button('End Round early').disabled).toBe(false);
        expect(button('Void Round').disabled).toBe(false);
        expect(countdown()).toMatch(/^\d+$/);
        expect(banner()?.textContent).not.toContain('The Round waits for the music.');
      });

      it('tells the server when Spotify stops playing here, so the music stops with why', () => {
        receive(PLAYING);

        audio.stop('Spotify signed out this tab.');

        expect(socket.sent).toContainEqual({
          type: 'musicStopped',
          reason: 'Spotify signed out this tab.',
        });
      });

      it('shows the banner above everything else, the other alerts included', () => {
        receive({ ...stopped(PLAYING), playbackStopped: true });

        const alerts = [...page().querySelectorAll('main [role="alert"]')];
        expect(alerts[0]).toBe(banner());
        expect(alerts).toHaveLength(2);
      });

      it('says a Round still starting waits for the music', () => {
        receive(STARTING);
        receive(stopped(STARTING));

        expect(banner()?.textContent).toContain('The Round waits for the music.');
      });

      it('readies Spotify here again when the Host clicks Reconnect, then asks the server to reconnect the music', async () => {
        receive(PLAYING);
        receive(stopped(PLAYING));

        click('Reconnect');
        expect(audio.reconnects).toBe(1);
        expect(button('Reconnecting…').disabled).toBe(true);
        expect(reconnects()).toEqual([]);

        audio.finishReconnect(true);
        await settle();

        expect(reconnects()).toEqual([{ type: 'reconnectMusic' }]);
      });

      it('leaves the music stopped when Spotify fails to start here again, for the Host to try again', async () => {
        receive(PLAYING);
        receive(stopped(PLAYING));

        click('Reconnect');
        audio.finishReconnect(false);
        await settle();
        fixture.detectChanges();

        expect(reconnects()).toEqual([]);
        expect(button('Reconnect').disabled).toBe(false);
      });

      it('waits while the reconnect is being tried, then says the music is still stopped, and why', () => {
        receive(PLAYING);
        receive(stopped(PLAYING, { reconnecting: true }));
        expect(button('Reconnecting…').disabled).toBe(true);

        receive(stopped(PLAYING, { reason: 'Spotify is unreachable.', reconnectFailed: true }));

        expect(button('Reconnect').disabled).toBe(false);
        expect(banner()?.textContent).toContain('Still stopped: Spotify is unreachable.');
      });

      it('disables Start Round until the music works again', () => {
        const reveal: HostSnapshot = { ...PLAYING, phase: 'reveal' };
        receive(reveal);
        receive(stopped(reveal));

        expect(button('Start Round').disabled).toBe(true);
        expect(text()).toContain('The music stopped: sign in again or reconnect first.');

        receive(reveal);
        expect(button('Start Round').disabled).toBe(false);
        expect(banner()).toBeNull();
      });

      it('reconnects once when the page opens on stopped music, as it does back from Sign in again', async () => {
        receive(stopped(PLAYING));
        receive(stopped(PLAYING));
        expect(audio.connections).toEqual([PLAYING.signIn, PLAYING.signIn]);

        audio.finishReconnect(true);
        await settle();

        expect(audio.reconnects).toBe(1);
        expect(reconnects()).toEqual([{ type: 'reconnectMusic' }]);
      });

      it('leaves reconnecting to the Host when the music stops while the page is open', async () => {
        receive(PLAYING);
        receive(stopped(PLAYING));
        await settle();

        expect(audio.reconnects).toBe(0);
        expect(reconnects()).toEqual([]);
      });
    });

    it('shows the current track: cover, title and every credited artist', () => {
      receive(PLAYING);

      expect(text()).toContain('Midnight Arcade');
      expect(text()).toContain('The Pixel Hearts, Luna Vega');
      expect(page().querySelector('img')?.getAttribute('src')).toBe(TRACK.coverUrl);
    });

    it('counts down to the end of the Round on the server’s clock', () => {
      vi.useFakeTimers({ now: 500_000 });
      open();
      receive(PLAYING);
      expect(countdown()).toBe('30');

      vi.advanceTimersByTime(10_000);
      fixture.detectChanges();

      expect(countdown()).toBe('20');
    });

    it('marks the countdown’s last 5 seconds, so its number turns pink', () => {
      vi.useFakeTimers({ now: 500_000 });
      open();
      receive(PLAYING);
      const lastSeconds = () =>
        page().querySelector('[data-countdown]')?.hasAttribute('data-urgent');
      vi.advanceTimersByTime(24_000);
      fixture.detectChanges();
      expect(countdown()).toBe('6');
      expect(lastSeconds()).toBe(false);

      vi.advanceTimersByTime(1_000);
      fixture.detectChanges();

      expect(countdown()).toBe('5');
      expect(lastSeconds()).toBe(true);
    });

    it('says the track is starting inside the countdown ring until it plays', () => {
      receive(STARTING);

      const ring = page().querySelector('[role="timer"]');
      expect(words(ring)).toBe('Starting the track…');
      expect(countdown()).toBeUndefined();

      receive(PLAYING);

      expect(words(ring)).toMatch(/^\d+ s left$/);
    });

    describe('after a refresh mid-Round', () => {
      it('unlocks audio and resumes the music on one click', () => {
        receive(PLAYING);

        click('Click to resume music');

        expect(audio.unlocks).toBe(1);
        expect(socket.sent).toContainEqual({ type: 'resumeMusic', round: 1 });
      });

      const offersResume = () => text().includes('Click to resume music');

      it('offers it no more once the Host clicked, while the countdown runs on', () => {
        receive(PLAYING);

        click('Click to resume music');
        receive({ ...PLAYING, serverNow: 2_000 });

        expect(offersResume()).toBe(false);
        expect(countdown()).toBeDefined();
      });

      it('offers it no more once the Round ends', () => {
        receive(PLAYING);

        receive({ ...PLAYING, phase: 'reveal' });
        receive({ ...PLAYING, round: { ...PLAYING.round!, number: 2 } });

        expect(offersResume()).toBe(false);
      });

      it('reports the track playing only once the Host resumed it, when it had not played yet', async () => {
        receive(STARTING);
        audio.startPlaying(TRACK.id);
        await flush();
        expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([]);

        click('Click to resume music');
        await flush();
        audio.startPlaying(TRACK.id);
        await flush();

        expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([
          { type: 'trackPlaying', round: 1, trackId: TRACK.id },
        ]);
      });

      it('is not offered for a Round the Host started from this page', () => {
        receive(JOINED);

        click('Start Round');
        receive(STARTING);
        receive(PLAYING);

        expect(offersResume()).toBe(false);
      });
    });

    it('ends the Round early', () => {
      receive(PLAYING);

      click('End Round early');

      expect(socket.sent).toContainEqual({ type: 'endRound' });
    });

    describe('voiding a Round', () => {
      const VOIDED: HostSnapshot = { ...PLAYING, phase: 'voided' };
      const dialog = () => page().querySelector('[role="alertdialog"]');

      it('voids the Round once the Host confirms', () => {
        receive(PLAYING);

        click('Void Round');
        expect(dialog()?.textContent).toContain('The music stops and the Round scores nothing.');
        expect(socket.sent).not.toContainEqual({ type: 'voidRound' });

        click('Yes, void it');

        expect(socket.sent).toContainEqual({ type: 'voidRound' });
        expect(dialog()).toBeNull();
      });

      it.each<[string, () => void]>([
        ['Cancel', () => click('Cancel')],
        [
          'Esc',
          () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
          },
        ],
      ])('keeps the Round going when the Host cancels with %s', (_, cancel) => {
        receive(PLAYING);
        click('Void Round');

        cancel();

        expect(dialog()).toBeNull();
        expect(socket.sent).not.toContainEqual({ type: 'voidRound' });
      });

      it.each<[string, () => void]>([
        ['Cancel', () => click('Cancel')],
        [
          'Esc',
          () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
          },
        ],
      ])(
        'moves focus into the modal Void Round confirm, and back to Void Round after %s',
        async (_, close) => {
          receive(PLAYING);
          click('Void Round');
          await fixture.whenStable();

          const shown = dialog() as HTMLElement;
          expect(shown.getAttribute('aria-modal')).toBe('true');
          expect(words(shown)).toBe(
            'Void this Round? The music stops and the Round scores nothing. Cancel Yes, void it',
          );
          expect(shown.contains(document.activeElement)).toBe(true);

          close();
          await fixture.whenStable();

          expect(document.activeElement).toBe(button('Void Round'));
        },
      );

      it('keeps the confirm open while snapshots of the same Round arrive', () => {
        receive(PLAYING);
        click('Void Round');

        receive({ ...PLAYING, serverNow: 2_000 });

        expect(dialog()).not.toBeNull();
      });

      it('drops a confirm left open when the Round ends, so the next Round asks again', () => {
        receive(PLAYING);
        click('Void Round');

        receive({ ...PLAYING, phase: 'reveal' });
        receive({ ...PLAYING, round: { ...PLAYING.round!, number: 2 } });

        expect(dialog()).toBeNull();
      });

      it('says the Round scored nothing, and waits for the next one', () => {
        receive(VOIDED);

        expect(text()).toContain('Round 1 voided');
        expect(text()).toContain('No points this Round.');
        expect(page().querySelector('[data-guesses]')).toBeNull();
        expect(() => button('Void Round')).toThrow();
        click('More');
        expect(() => button('End Session')).not.toThrow();
        click('Start Round');
        expect(socket.sent).toContainEqual({ type: 'startRound' });
      });

      it('reports the track playing for the Round that takes the voided Round’s number', async () => {
        receive(JOINED);
        receive(STARTING);
        audio.startPlaying(TRACK.id);
        await flush();
        receive(VOIDED);

        receive(STARTING);
        audio.startPlaying(TRACK.id);
        await flush();

        expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([
          { type: 'trackPlaying', round: 1, trackId: TRACK.id },
          { type: 'trackPlaying', round: 1, trackId: TRACK.id },
        ]);
      });

      it('drops the voided Round’s wait for its track, so only the next Round’s playing counts', async () => {
        receive(JOINED);
        receive(STARTING);
        receive(VOIDED);
        receive(STARTING);

        audio.startPlaying(TRACK.id);
        await flush();
        expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([]);

        audio.startPlaying(TRACK.id);
        await flush();
        expect(socket.sent.filter(({ type }) => type === 'trackPlaying')).toEqual([
          { type: 'trackPlaying', round: 1, trackId: TRACK.id },
        ]);
      });

      it('offers Final results after voiding the last Round', async () => {
        receive({ ...VOIDED, tracksLeft: 0 });
        expect(() => button('Start Round')).toThrow();

        click('Final results');
        await flush();

        expect(socket.sent).toContainEqual({ type: 'showResults' });
      });
    });

    describe('removing a Player', () => {
      const dialog = () => page().querySelector('[role="alertdialog"]');
      const TWO_IN: HostSnapshot = {
        ...JOINED,
        players: [
          ...JOINED.players,
          { nickname: 'Bob', color: '#1FE5FF', online: false, points: 0 },
        ],
      };

      it.each<[string, HostSnapshot]>([
        ['in Joining', TWO_IN],
        ['while a Round plays', { ...PLAYING, players: TWO_IN.players }],
      ])('removes a Player %s once the Host confirms', (_, snapshot) => {
        receive(snapshot);

        click('Remove Bob');
        expect(dialog()?.textContent).toContain('Remove Bob?');
        expect(socket.sent).not.toContainEqual({ type: 'removePlayer', nickname: 'Bob' });

        click('Yes, remove');

        expect(socket.sent).toContainEqual({ type: 'removePlayer', nickname: 'Bob' });
        expect(dialog()).toBeNull();
      });

      it('drops the confirm once the Player is gone', () => {
        receive(TWO_IN);
        click('Remove Bob');

        receive(JOINED);

        expect(dialog()).toBeNull();
      });

      it.each<[string, () => void]>([
        ['Cancel', () => click('Cancel')],
        [
          'Esc',
          () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
          },
        ],
      ])('keeps the Player when the Host cancels with %s', (_, cancel) => {
        receive(TWO_IN);
        click('Remove Bob');

        cancel();

        expect(dialog()).toBeNull();
        expect(socket.sent.some(({ type }) => type === 'removePlayer')).toBe(false);
      });

      it('drops the confirm once the Players panel goes, at the Results', () => {
        receive({ ...PLAYING, phase: 'reveal', tracksLeft: 0, players: TWO_IN.players });
        click('Remove Bob');

        receive({ ...PLAYING, phase: 'results', standings: [], players: TWO_IN.players });

        expect(dialog()).toBeNull();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
        expect(socket.sent).toContainEqual({ type: 'newSession' });
      });

      it('asks in a modal confirm with today’s wording', () => {
        receive(TWO_IN);
        click('Remove Bob');

        expect(dialog()?.getAttribute('aria-modal')).toBe('true');
        expect(words(dialog())).toBe(
          'Remove Bob? Their phone goes back to the join screen. Joining again makes them a new ' +
            'Player with no points. Cancel Yes, remove',
        );
      });

      it('moves focus into the confirm, and back to the Player’s Remove button on Cancel', async () => {
        receive(TWO_IN);
        click('Remove Bob');
        await fixture.whenStable();

        expect(dialog()?.contains(document.activeElement)).toBe(true);

        click('Cancel');
        await fixture.whenStable();

        expect(document.activeElement).toBe(button('Remove Bob'));
      });
    });

    describe('Guesses', () => {
      const GUESSED: HostSnapshot = {
        ...PLAYING,
        players: [
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
          { nickname: 'Bob', color: '#1FE5FF', online: true, points: 0 },
        ],
        round: {
          ...PLAYING.round!,
          guesses: [
            {
              nickname: 'Alice',
              guesses: {
                title: { status: 'sent', text: 'Midnight' },
                artist: { status: 'passed' },
              },
              judgements: null,
              score: null,
              hostCalls: { title: false, artist: false },
            },
            {
              nickname: 'Bob',
              guesses: { title: null, artist: null },
              judgements: null,
              score: null,
              hostCalls: { title: false, artist: false },
            },
          ],
        },
      };
      const rows = () =>
        [...page().querySelectorAll('[data-guesses] tbody tr')].map((row) =>
          [...row.querySelectorAll('th, td')].map((cell) => nameOf(cell)),
        );

      it('shows each Player’s Guess text as it arrives, judging none before the Reveal', () => {
        receive(GUESSED);

        expect(rows()).toEqual([
          ['Alice', 'Midnight', 'Passed'],
          ['Bob', '—', '—'],
        ]);
        expect(page().querySelector('[data-judgement]')).toBeNull();
      });

      it('heads each row with the Player’s avatar, their initial in their own neon colour', () => {
        receive(GUESSED);

        const avatars = [
          ...page().querySelectorAll<HTMLElement>('[data-guesses] tbody th [data-player-avatar]'),
        ];
        expect(avatars.map((avatar) => words(avatar))).toEqual(['A', 'B']);
        expect(avatars.map((avatar) => avatar.getAttribute('aria-hidden'))).toEqual([
          'true',
          'true',
        ]);
        expect(avatars.map((avatar) => avatar.style.getPropertyValue('--avatar-color'))).toEqual([
          '#FF2E93',
          '#1FE5FF',
        ]);
      });

      it('greys the avatar of a Player who is offline', () => {
        receive({
          ...GUESSED,
          players: [GUESSED.players[0], { ...GUESSED.players[1], online: false }],
        });

        const offline = page().querySelectorAll('[data-guesses] [data-player-avatar]')[1];
        expect(offline.hasAttribute('data-offline')).toBe(true);
      });

      it('still shows every Guess at the Reveal, each marked right, wrong or passed', () => {
        const [alice, bob] = GUESSED.round!.guesses;
        receive({
          ...GUESSED,
          phase: 'reveal',
          round: {
            ...GUESSED.round!,
            guesses: [
              {
                ...alice,
                judgements: { title: 'right', artist: 'passed' },
                score: { points: 3, grade: 'great' },
              },
              {
                ...bob,
                judgements: { title: 'passed', artist: 'passed' },
                score: { points: 0, grade: 'missed' },
              },
            ],
          },
        });

        expect(rows()).toEqual([
          ['Alice', 'Midnight ✓', 'Passed –', '+3'],
          ['Bob', '— –', '— –', '+0'],
        ]);
        expect(
          [...page().querySelectorAll('[data-guesses] [data-judgement]')].map((mark) =>
            mark.getAttribute('aria-label'),
          ),
        ).toEqual(['Right', 'Passed', 'Passed', 'Passed']);
      });

      describe('overruling a Guess at the Reveal', () => {
        const [alice, bob] = GUESSED.round!.guesses;
        const REVEALED: HostSnapshot = {
          ...GUESSED,
          phase: 'reveal',
          round: {
            ...GUESSED.round!,
            guesses: [
              {
                ...alice,
                judgements: { title: 'wrong', artist: 'passed' },
                score: { points: 0, grade: 'missed' },
              },
              {
                ...bob,
                guesses: { title: { status: 'sent', text: 'Midnight Arcade' }, artist: null },
                judgements: { title: 'right', artist: 'passed' },
                score: { points: 3, grade: 'great' },
                hostCalls: { title: true, artist: false },
              },
            ],
          },
        };
        const overrules = () => [
          ...page().querySelectorAll<HTMLButtonElement>('[data-guesses] button[data-overrule]'),
        ];

        it('offers to flip each right or wrong Guess, never a passed one', () => {
          receive(REVEALED);

          expect(overrules().map((overrule) => overrule.getAttribute('aria-label'))).toEqual([
            'Overrule Alice’s Title: mark it right',
            'Overrule Bob’s Title: mark it wrong',
          ]);
        });

        it('flips the Guess the Host taps, naming its Round', () => {
          receive(REVEALED);

          overrules()[0].click();

          expect(socket.sent).toContainEqual({
            type: 'overruleGuess',
            round: 1,
            nickname: 'Alice',
            field: 'title',
          });
        });

        it('tags an overruled Guess “Host call”', () => {
          receive(REVEALED);

          expect(
            [...page().querySelectorAll('[data-guesses] [data-host-call]')].map((tag) =>
              nameOf(tag.closest('tr')!.querySelector('th')!),
            ),
          ).toEqual(['Bob']);
        });

        it('offers no flip while the Round plays', () => {
          receive(GUESSED);

          expect(overrules()).toEqual([]);
        });

        /** The text of the element `table` names in `attribute`, as a screen reader reads it. */
        const referenced = (attribute: string) => {
          const table = page().querySelector('[data-guesses]')!;
          const id = table.getAttribute(attribute);
          return id ? words(page().querySelector(`#${id}`)!) : null;
        };

        it('names the Guesses table “Guesses”, described by the hint on overruling', () => {
          receive(REVEALED);

          expect(referenced('aria-labelledby')).toBe('Guesses');
          expect(referenced('aria-describedby')).toBe(
            'Tap a right or wrong Guess to overrule it. Points update on every display.',
          );
        });

        it('gives no hint on overruling while the Round plays', () => {
          receive(GUESSED);

          expect(referenced('aria-labelledby')).toBe('Guesses');
          expect(referenced('aria-describedby')).toBeNull();
          expect(text()).not.toContain('Tap a right or wrong Guess');
        });
      });
    });

    it('still shows the track at the Reveal, without the countdown or End Round early', () => {
      receive({ ...PLAYING, phase: 'reveal' });

      expect(text()).toContain('Midnight Arcade');
      expect(countdown()).toBeUndefined();
      expect(() => button('End Round early')).toThrow();
    });

    it('starts the next Round from the Reveal, and reports its track playing', async () => {
      receive({ ...PLAYING, phase: 'reveal' });

      click('Start Round');
      expect(audio.unlocks).toBe(1);
      expect(socket.sent).toContainEqual({ type: 'startRound' });

      receive({
        ...STARTING,
        round: { number: 2, roundEndsAt: null, track: TRACK, guesses: [] },
        tracksLeft: 5,
      });
      audio.startPlaying(TRACK.id);
      await flush();

      expect(text()).toContain('Round 2');
      expect(socket.sent).toContainEqual({ type: 'trackPlaying', round: 2, trackId: TRACK.id });
    });

    describe('up next', () => {
      const NEXT = {
        id: 'sp-neon-rain',
        title: 'Neon Rain',
        artists: ['Static Bloom'],
        coverUrl: 'https://covers.example/neon-rain.jpg',
      };
      const upNext = () => page().querySelector('[data-up-next]');

      it('shows the next track in Joining and skips it on the Host’s click', () => {
        receive({ ...JOINED, upNext: NEXT });

        expect(words(upNext()?.querySelector('#up-next'))).toBe('Up next · only you see it');
        expect(upNext()?.textContent).toContain('Neon Rain');
        expect(upNext()?.textContent).toContain('Static Bloom');
        click('Skip');
        expect(socket.sent).toContainEqual({ type: 'skipTrack', trackId: 'sp-neon-rain' });
        expect(socket.sent).not.toContainEqual({ type: 'startRound' });
      });

      it('shows the next track at the Reveal, beside the revealed one', () => {
        receive({ ...PLAYING, phase: 'reveal', upNext: NEXT });

        expect(upNext()?.textContent).toContain('Neon Rain');
        expect(text()).toContain('Midnight Arcade');
      });

      it('offers no Skip for the last track in Joining, so Round 1 can always start', () => {
        receive({ ...JOINED, tracksLeft: 1, upNext: NEXT });

        expect(upNext()?.textContent).toContain('Neon Rain');
        expect(() => button('Skip')).toThrow();
      });

      it('offers Skip for the last track at a Reveal, which leaves only Final results', () => {
        receive({ ...PLAYING, phase: 'reveal', tracksLeft: 1, upNext: NEXT });

        expect(button('Skip').disabled).toBe(false);
      });

      it('shows the following track once the server has skipped one', () => {
        receive({ ...JOINED, upNext: NEXT });
        receive({ ...JOINED, upNext: { ...NEXT, id: 'sp-after', title: 'After Hours' } });

        expect(upNext()?.textContent).toContain('After Hours');
        expect(upNext()?.textContent).not.toContain('Neon Rain');
      });

      it('shows no next track while a Round plays, nor once every track has played', () => {
        receive(PLAYING);
        expect(upNext()).toBeNull();

        receive({ ...PLAYING, phase: 'reveal', tracksLeft: 0, upNext: null });
        expect(upNext()).toBeNull();
        expect(() => button('Skip')).toThrow();
      });
    });

    describe('ending the Session', () => {
      /** The last Reveal: no Round is left to play. */
      const LAST_REVEAL: HostSnapshot = { ...PLAYING, phase: 'reveal', tracksLeft: 0 };
      const RESULTS: HostSnapshot = {
        ...LAST_REVEAL,
        phase: 'results',
        players: [
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 7 },
          { nickname: 'Bob', color: '#1FE5FF', online: true, points: 7 },
          { nickname: 'Carol', color: '#FFD23F', online: false, points: 2 },
        ],
        standings: [
          { nickname: 'Bob', points: 7, rank: 1 },
          { nickname: 'Alice', points: 7, rank: 2 },
          { nickname: 'Carol', points: 2, rank: 3 },
        ],
      };

      it('offers Final results instead of Start Round once no Round is left to play', () => {
        receive(LAST_REVEAL);

        expect(() => button('Start Round')).toThrow();
        expect(button('Final results').disabled).toBe(false);
      });

      it('asks for the Results on the Host’s click, unlocking audio for the Results Theme', () => {
        receive(LAST_REVEAL);

        click('Final results');

        expect(audio.unlocks).toBe(1);
        expect(socket.sent).toContainEqual({ type: 'showResults' });
      });

      it('sends Final results once on a double click', async () => {
        receive(LAST_REVEAL);

        click('Final results');
        expect(button('Final results').disabled).toBe(true);
        click('Final results');
        await flush();
        receive(RESULTS);

        expect(socket.sent.filter(({ type }) => type === 'showResults')).toHaveLength(1);
      });

      it('says why when the server refuses Final results', async () => {
        receive(LAST_REVEAL);
        socket.nextAck({ ok: false, error: 'Not now.' });

        click('Final results');
        await flush();

        expect(page().querySelector('[role="alert"]')?.textContent).toContain('Not now.');
        expect(button('Final results').disabled).toBe(false);
      });

      it('offers no Final results at a Reveal with tracks left to play', () => {
        receive({ ...PLAYING, phase: 'reveal' });

        expect(() => button('Final results')).toThrow();
      });

      it.each<[string, HostSnapshot]>([
        ['while a Round plays', PLAYING],
        ['at a Reveal', { ...PLAYING, phase: 'reveal' }],
      ])('ends the Session from the ⋯ menu %s, once the Host confirms', (_, snapshot) => {
        receive(snapshot);

        click('More');
        expect(() => button('Back to Setup')).toThrow();
        click('End Session');
        expect(page().querySelector('[role="alertdialog"]')?.textContent).toContain(
          'reveals the current Round first',
        );
        expect(socket.sent).not.toContainEqual({ type: 'endSession' });

        click('Yes, end it');

        expect(socket.sent).toContainEqual({ type: 'endSession' });
        expect(page().querySelector('[role="alertdialog"]')).toBeNull();
      });

      it.each<[string, () => void]>([
        ['Cancel', () => click('Cancel')],
        [
          'Esc',
          () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
          },
        ],
      ])('keeps the Session going when the Host cancels with %s', (_, cancel) => {
        receive(PLAYING);
        click('More');
        click('End Session');

        cancel();

        expect(page().querySelector('[role="alertdialog"]')).toBeNull();
        expect(socket.sent).not.toContainEqual({ type: 'endSession' });
      });

      it.each<[string, () => void]>([
        ['Cancel', () => click('Cancel')],
        [
          'Esc',
          () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
          },
        ],
        ['Yes, end it', () => click('Yes, end it')],
      ])(
        'moves focus into the modal End Session confirm, and back to the ⋯ button after %s',
        async (_, close) => {
          receive(PLAYING);
          click('More');
          click('End Session');
          await fixture.whenStable();

          const dialog = page().querySelector<HTMLElement>('[role="alertdialog"]')!;
          expect(dialog.getAttribute('aria-modal')).toBe('true');
          expect(dialog.contains(document.activeElement)).toBe(true);

          close();
          await fixture.whenStable();

          expect(document.activeElement).toBe(button('More'));
        },
      );

      it('drops an End Session confirm left open once no Round is left to end', () => {
        receive(PLAYING);
        click('More');
        click('End Session');

        receive(LAST_REVEAL);

        expect(page().querySelector('[role="alertdialog"]')).toBeNull();
      });

      it('keeps Tab inside the End Session confirm while it is open', async () => {
        receive(PLAYING);
        click('More');
        click('End Session');
        await fixture.whenStable();
        const dialog = page().querySelector<HTMLElement>('[role="alertdialog"]')!;
        const [first, last] = [button('Cancel'), button('Yes, end it')];

        last.focus();
        last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        expect(document.activeElement).toBe(first);

        first.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
        );
        expect(document.activeElement).toBe(last);
        expect(dialog.contains(document.activeElement)).toBe(true);
      });

      it('keeps the ⋯ menu open while snapshots of the same phase arrive', () => {
        receive(PLAYING);
        click('More');

        receive({ ...PLAYING, serverNow: 2_000 });

        expect(button('End Session')).toBeDefined();
      });

      it('closes the ⋯ menu when the phase changes, and on Esc', () => {
        receive(JOINED);
        click('More');
        receive(PLAYING);
        expect(() => button('End Session')).toThrow();

        click('More');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();

        expect(() => button('End Session')).toThrow();
      });

      it('offers no End Session before the first Round, nor once no Round is left', () => {
        receive(JOINED);
        click('More');
        expect(() => button('End Session')).toThrow();

        receive(LAST_REVEAL);
        expect(() => button('More')).toThrow();
      });

      describe('at the Results', () => {
        it('shows the final Standings', () => {
          receive(RESULTS);

          expect(
            [...page().querySelectorAll('[data-standings] li')].map((line) =>
              ['[data-rank]', '[data-nickname]', '[data-points]']
                .map((part) => words(line.querySelector(part)))
                .join(' '),
            ),
          ).toEqual(['1 Bob 7 points', '2 Alice 7 points', '3 Carol 2 points']);
          expect(() => button('Start Round')).toThrow();
          expect(() => button('Final results')).toThrow();
        });

        it('shows no Players panel, though the Players are still in the Session', () => {
          receive({ ...LAST_REVEAL, players: JOINED.players });
          expect(page().querySelector('[data-players]')).not.toBeNull();

          receive({ ...RESULTS, players: JOINED.players });

          expect(page().querySelector('[data-players]')).toBeNull();
          expect(page().querySelector('#players')).toBeNull();
        });

        it('shows each Player’s avatar in their neon colour, ranks 1–3 on the podium', () => {
          receive({
            ...RESULTS,
            players: [
              ...RESULTS.players,
              { nickname: 'dan', color: '#B6FF3B', online: true, points: 0 },
            ],
            standings: [...RESULTS.standings!, { nickname: 'dan', points: 0, rank: 4 }],
          });

          const lines = [...page().querySelectorAll<HTMLElement>('[data-standings] li')];
          expect(lines.map((line) => line.style.getPropertyValue('--player-color'))).toEqual([
            '#1FE5FF',
            '#FF2E93',
            '#FFD23F',
            '#B6FF3B',
          ]);
          expect(
            lines.map((line) => line.querySelector('[data-avatar]')?.textContent?.trim()),
          ).toEqual(['B', 'A', 'C', 'D']);
          expect(lines.map((line) => line.hasAttribute('data-podium'))).toEqual([
            true,
            true,
            true,
            false,
          ]);
        });

        it('starts a New Session on the Host’s click', () => {
          receive(RESULTS);

          click('New Session');

          expect(socket.sent).toContainEqual({ type: 'newSession' });
        });
      });
    });
  });

  /** Opens the settings drawer. */
  function openSettings() {
    if (button('Settings').getAttribute('aria-expanded') !== 'true') click('Settings');
  }

  describe('the header bar', () => {
    const header = () => page().querySelector('header')!;

    it('names the Host Console beside the wordmark, then the phase, the volume and Settings', () => {
      receive(LOADED);

      expect(header().querySelector('h1')?.textContent?.trim()).toBe('Host Console');
      expect(words(header().querySelector('.wordmark'))).toBe('Blindspot');
      expect(words(header().querySelector('[data-phase]'))).toBe('Setup');
      expect(header().contains(button('Settings'))).toBe(true);
      expect(header().contains(input('Volume'))).toBe(true);
    });

    it('holds the ⋯ menu, which drops down from its button', () => {
      receive({ ...LOADED, phase: 'joining' });

      click('More');

      const menu = header().querySelector('[role="menu"]');
      expect(menu?.parentElement?.contains(button('More'))).toBe(true);
      expect(words(menu)).toBe('Back to Setup');
    });

    it('marks the Settings button while the drawer is open', () => {
      receive(LOADED);
      expect(button('Settings').getAttribute('aria-expanded')).toBe('true');

      click('Settings');

      expect(button('Settings').getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('the settings drawer', () => {
    const drawer = () => page().querySelector('#settings-drawer');

    it('is open in Setup, beside the Playlist picker', () => {
      receive(LISTED);

      expect(button('Settings').getAttribute('aria-expanded')).toBe('true');
      expect(input('Round length')).toBeTruthy();
    });

    it('closes once the Session starts, and opens again back in Setup', () => {
      receive(LOADED);
      receive({ ...LOADED, phase: 'joining' });
      expect(drawer()).toBeNull();

      receive(LOADED);
      expect(drawer()).not.toBeNull();
    });

    it('is closed in the other phases until the Host opens it', () => {
      receive({ ...LOADED, phase: 'round' });

      expect(drawer()).toBeNull();
      expect(button('Settings').getAttribute('aria-expanded')).toBe('false');
      expect(() => input('Round length')).toThrow();
    });

    it('stays closed in Setup once the Host closes it', () => {
      receive(LISTED);
      click('Settings');

      receive(LOADED);

      expect(drawer()).toBeNull();
    });

    it.each(['setup', 'joining', 'round', 'reveal', 'voided', 'results'] as const)(
      'opens in %s, saying changes apply from the next Round',
      (phase) => {
        receive({ ...LOADED, phase });

        openSettings();

        expect(button('Settings').getAttribute('aria-expanded')).toBe('true');
        expect(drawer()?.textContent).toContain('Changes apply from the next Round');
        expect(input('Round length')).toBeTruthy();
      },
    );

    it('closes on a second click, and on Esc', () => {
      receive({ ...LOADED, phase: 'joining' });
      click('Settings');
      click('Settings');
      expect(drawer()).toBeNull();

      click('Settings');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();

      expect(drawer()).toBeNull();
    });

    it('stays open as the phase changes', () => {
      receive({ ...LOADED, phase: 'joining' });
      click('Settings');

      receive({ ...LOADED, phase: 'round' });

      expect(drawer()).not.toBeNull();
    });
  });

  describe('Round settings', () => {
    const settingsSent = () => socket.sent.filter(({ type }) => type === 'setRoundSettings');
    /** Receives `snapshot` with the settings drawer open, where the Round settings are. */
    const receiveWithSettingsOpen = (snapshot: HostSnapshot) => {
      receive(snapshot);
      openSettings();
    };

    it('shows the settings the Session plays with', () => {
      receiveWithSettingsOpen({
        ...LISTED,
        settings: { roundLengthSeconds: 45, startPosition: 'fixed', fixedOffsetSeconds: 70 },
      });

      expect(input('Round length').value).toBe('45');
      expect(text()).toContain('45 s');
      expect(input('Fixed offset').checked).toBe(true);
      expect(input('Offset').value).toBe('70');
      expect(text()).toContain('1:10');
    });

    it('offers Round lengths from 10 to 90 s in 5 s steps, and offsets from 0:00 to 2:00 in 5 s steps', () => {
      receiveWithSettingsOpen(LISTED);

      const length = input('Round length');
      expect([length.min, length.max, length.step]).toEqual(['10', '90', '5']);
      const offset = input('Offset');
      expect([offset.min, offset.max, offset.step]).toEqual(['0', '120', '5']);
    });

    it('sets the Round length', () => {
      receiveWithSettingsOpen(LISTED);

      change('Round length', '60');

      expect(settingsSent()).toEqual([
        {
          type: 'setRoundSettings',
          settings: { roundLengthSeconds: 60, startPosition: 'start', fixedOffsetSeconds: 30 },
        },
      ]);
    });

    it('sets a random start, keeping the fixed offset for later', () => {
      receiveWithSettingsOpen(LISTED);

      change('Random');

      expect(settingsSent()).toEqual([
        {
          type: 'setRoundSettings',
          settings: { roundLengthSeconds: 30, startPosition: 'random', fixedOffsetSeconds: 30 },
        },
      ]);
    });

    it('sets the fixed offset, which only a fixed start can edit', () => {
      receiveWithSettingsOpen(LISTED);
      expect(input('Offset').disabled).toBe(true);

      receiveWithSettingsOpen({
        ...LISTED,
        settings: { ...LISTED.settings, startPosition: 'fixed' },
      });
      change('Offset', '90');

      expect(settingsSent()).toEqual([
        {
          type: 'setRoundSettings',
          settings: { roundLengthSeconds: 30, startPosition: 'fixed', fixedOffsetSeconds: 90 },
        },
      ]);
    });

    it.each(['joining', 'round', 'reveal', 'results'] as const)(
      'can change the settings in %s too',
      (phase) => {
        receiveWithSettingsOpen({ ...LOADED, phase });

        change('Round length', '20');

        expect(settingsSent()).toHaveLength(1);
      },
    );

    it('does not remember a Playlist that failed to load', () => {
      receiveWithSettingsOpen(LISTED);
      click('Neon Nights');
      receiveWithSettingsOpen({
        ...LISTED,
        playlist: { status: 'failed', id: 'neon', error: 'Gone.' },
      });
      open();

      receiveWithSettingsOpen(LISTED);

      expect(socket.sent).toEqual([{ type: 'listPlaylists' }]);
    });
  });

  describe('after a server restart', () => {
    const MINE = {
      roundLengthSeconds: 50,
      startPosition: 'random',
      fixedOffsetSeconds: 15,
    } as const;

    /** Neon Nights has loaded and the Host sets a 50 s Round, then the server restarts and the page reloads. */
    function restart() {
      receive({ ...LOADED, settings: { ...MINE, roundLengthSeconds: 30 } });
      openSettings();
      change('Round length', '50');
      open();
    }

    it('prefills the last settings and Playlist', () => {
      restart();
      receive(LISTED);

      expect(socket.sent).toEqual([
        { type: 'listPlaylists' },
        { type: 'setRoundSettings', settings: MINE },
        { type: 'pickPlaylist', playlistId: 'neon' },
      ]);
    });

    it('waits for the Playlists before picking the last one', () => {
      restart();
      receive({ ...LISTED, playlists: { status: 'loading' } });

      expect(socket.sent).not.toContainEqual({ type: 'pickPlaylist', playlistId: 'neon' });

      receive(LISTED);
      receive(LISTED);

      expect(socket.sent.filter(({ type }) => type === 'pickPlaylist')).toHaveLength(1);
    });

    it('picks nothing when the last Playlist is no longer listed', () => {
      restart();
      receive({
        ...LISTED,
        playlists: {
          status: 'listed',
          playlists: [{ id: 'coffee', name: 'Coffee', itemCount: 5, unavailableReason: null }],
        },
      });

      expect(socket.sent.filter(({ type }) => type === 'pickPlaylist')).toEqual([]);
    });

    it('changes nothing when the Session still has its Playlist, as after a page reload', () => {
      restart();
      receive({ ...LOADED, playlist: { ...LOADED.playlist!, id: 'coffee' } });

      expect(socket.sent).toEqual([{ type: 'listPlaylists' }]);
    });

    it('changes nothing on a first visit', () => {
      receive(LISTED);

      expect(socket.sent).toEqual([{ type: 'listPlaylists' }]);
    });
  });

  describe('the volume', () => {
    it.each<[string, HostSnapshot | undefined]>([
      ['before the first snapshot', undefined],
      ['in Setup', LISTED],
      ['in Joining', { ...LOADED, phase: 'joining' }],
      ['in a Round', { ...LOADED, phase: 'round' }],
      ['at the Results', { ...LOADED, phase: 'results' }],
    ])('has a slider %s', (_, snapshot) => {
      if (snapshot) receive(snapshot);

      const volume = input('Volume');
      expect([volume.type, volume.min, volume.max]).toEqual(['range', '0', '100']);
    });

    /** Moves the volume slider to `percent`, as the Host would. */
    function slide(percent: string) {
      const volume = input('Volume');
      volume.value = percent;
      volume.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('starts at full volume on a first visit', () => {
      expect(input('Volume').value).toBe('100');
      expect(audio.volumes).toEqual([1]);
      expect(themeFiles.volumes).toEqual([1]);
    });

    it('sets the track’s and the Themes’ volume as the Host moves the slider, without pausing anything', () => {
      receive({ ...LOADED, phase: 'round' });
      const sent = socket.sent.length;

      slide('40');

      expect(audio.volumes.at(-1)).toBe(0.4);
      expect(themeFiles.volumes.at(-1)).toBe(0.4);
      expect(socket.sent).toHaveLength(sent);
    });

    it('keeps the volume after a reload', () => {
      slide('25');

      open();

      expect(input('Volume').value).toBe('25');
      expect(audio.volumes).toEqual([0.25]);
      expect(themeFiles.volumes).toEqual([0.25]);
    });
  });

  describe('the Themes', () => {
    const JOINING: HostSnapshot = {
      ...LOADED,
      phase: 'joining',
      players: [{ nickname: 'Alice', color: '#FF2E93', online: true, points: 0 }],
      tracksLeft: 7,
    };
    const TRACK = { id: 'sp-track', title: 'Track', artists: ['Band'], coverUrl: null };
    const round = (number: number): NonNullable<HostSnapshot['round']> => ({
      number,
      roundEndsAt: 31_000,
      track: TRACK,
      guesses: [],
    });
    const REVEAL: HostSnapshot = { ...JOINING, phase: 'reveal', round: round(1), tracksLeft: 6 };
    const RESULTS: HostSnapshot = { ...REVEAL, phase: 'results', tracksLeft: 0, standings: [] };
    const heard = () => page().querySelector('[data-theme]');
    const header = () => page().querySelector('header')!;

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    /** Lets the Themes' promises and timers run for `ms`, then renders. */
    async function settle(ms = 0) {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    }

    /** The Host's click somewhere on the Host Console, away from any button. */
    async function clickAnywhere() {
      page().querySelector('h1')?.click();
      await settle();
    }

    it('plays the Lobby Theme’s Spotify track from the Host’s Start Session click, and shows it', async () => {
      receive(LOADED);
      click('Start Session');
      expect(audio.unlocks).toBe(1);

      receive(JOINING);
      await settle();

      expect(sounds).toEqual(['spotify lobby-track']);
      expect(header().contains(heard())).toBe(true);
      expect(heard()?.textContent).toContain('Title of lobby-track');
      expect(heard()?.textContent).toContain('Moavii');
      expect(heard()?.querySelector('img')?.getAttribute('src')).toBe(
        'https://i.scdn.co/lobby-track',
      );
    });

    it('stays silent after a refresh during Joining, until the Host’s next click anywhere', async () => {
      receive(JOINING);
      await settle();
      expect(sounds).toEqual([]);
      expect(heard()).toBeNull();

      await clickAnywhere();

      expect(sounds).toEqual(['spotify lobby-track']);
      expect(audio.unlocks).toBe(1);
      await clickAnywhere();
      expect(audio.unlocks).toBe(1);
    });

    it('fades the Lobby Theme out and pauses it before the server starts the Round', async () => {
      receive(JOINING);
      await clickAnywhere();
      audio.holdFades = true;

      click('Start Round');
      await settle();
      expect(sounds.at(-1)).toBe('fade spotify');
      expect(socket.sent).not.toContainEqual({ type: 'startRound' });

      audio.finishFade();
      await settle();
      expect(socket.sent).toContainEqual({ type: 'startRound' });
      expect(heard()).toBeNull();
    });

    it('plays the Lobby Theme again when the server refuses the Round', async () => {
      receive(JOINING);
      await clickAnywhere();
      socket.nextAck({ ok: false, error: 'Not now.' });

      click('Start Round');
      await settle();

      expect(sounds).toEqual(['spotify lobby-track', 'fade spotify', 'spotify lobby-track']);
    });

    describe('when the connection drops before the server answers Start Round', () => {
      beforeEach(async () => {
        receive(JOINING);
        await clickAnywhere();
        socket.dropNextAck();
        click('Start Round');
        await settle();
      });

      it('plays the Lobby Theme again once a snapshot shows the Round never started', async () => {
        expect(sounds).toEqual(['spotify lobby-track', 'fade spotify']);

        receive({ ...JOINING });
        await settle();

        expect(sounds).toEqual(['spotify lobby-track', 'fade spotify', 'spotify lobby-track']);
      });

      it('plays no Theme over the Round’s track when the Round did start', async () => {
        receive({ ...JOINING, phase: 'round', round: round(1) });
        await settle();

        expect(sounds).toEqual(['spotify lobby-track', 'fade spotify']);
      });
    });

    it('stops the Theme for good once another tab takes this Host Console over', async () => {
      audio.themesPlay = false;
      receive(JOINING);
      await clickAnywhere();

      socket.emit(DISPLAY_CLOSED_EVENT, { reason: 'takenOver' });
      fixture.detectChanges();
      await settle();
      document.body.click();
      await settle();

      expect(sounds).toEqual(['loop /themes/lobby.mp3', 'fade file 500']);
    });

    it('stops the Lobby Theme on Back to Setup', async () => {
      receive(JOINING);
      await clickAnywhere();

      receive(LOADED);
      await settle();

      expect(sounds).toEqual(['spotify lobby-track', 'fade spotify']);
      expect(heard()).toBeNull();
    });

    it('plays the Reveal Theme at each Reveal, and carries on through a Host Call', async () => {
      await clickAnywhere();
      receive(REVEAL);
      await settle();
      receive({
        ...REVEAL,
        round: round(1),
        players: [{ nickname: 'Alice', color: '#FF2E93', online: true, points: 2 }],
      });
      await settle();
      expect(sounds).toEqual(['spotify reveal-track']);

      receive({ ...REVEAL, phase: 'round', round: round(2) });
      await settle();
      receive({ ...REVEAL, round: round(2) });
      await settle();

      expect(sounds).toEqual(['spotify reveal-track', 'fade spotify', 'spotify reveal-track']);
    });

    it('plays no Theme after a voided Round', async () => {
      await clickAnywhere();
      receive({ ...REVEAL, phase: 'round', round: round(2) });
      receive({ ...REVEAL, phase: 'voided', round: round(2) });
      await settle(5_000);

      expect(sounds).toEqual([]);
    });

    it('fades the Reveal Theme out at the Results, then plays the drumroll and then the celebration loop', async () => {
      await clickAnywhere();
      receive({ ...REVEAL, tracksLeft: 0 });
      await settle();

      click('Final results');
      receive(RESULTS);
      await settle();
      expect(sounds).toEqual(['spotify reveal-track', 'fade spotify']);
      expect(text()).toContain('Final results');

      await settle(600);
      expect(sounds.at(-1)).toBe('once /themes/drumroll.mp3');

      themeFiles.end();
      await settle();
      expect(sounds.slice(2)).toEqual(['once /themes/drumroll.mp3', 'spotify results-track']);
      expect(heard()?.textContent).toContain('Title of results-track');
    });

    it('stops the Results Theme on New Session', async () => {
      await clickAnywhere();
      receive(RESULTS);
      await settle(600);
      themeFiles.end();
      await settle();

      receive(LOADED);
      await settle();

      expect(sounds.at(-1)).toBe('fade spotify');
    });

    it('plays each Theme’s file when Spotify can’t play its track, as under the fake music source', async () => {
      audio.themesPlay = false;
      await clickAnywhere();

      receive(JOINING);
      await settle();

      expect(sounds).toEqual(['loop /themes/lobby.mp3']);
      expect(heard()).toBeNull();
    });

    it('never reports a Theme’s track playing as a Round’s', async () => {
      receive(JOINING);
      await clickAnywhere();

      expect(socket.sent.map(({ type }) => type)).not.toContain('trackPlaying');
    });

    describe('the Music toggle', () => {
      const music = () => input('Music');

      function toggle() {
        music().click();
        fixture.detectChanges();
      }

      it('sits beside the volume slider, on by default', () => {
        expect(header().contains(music())).toBe(true);
        expect(music().getAttribute('role')).toBe('switch');
        expect(music().checked).toBe(true);
      });

      it('silences every Theme without muting the Rounds’ tracks', async () => {
        receive(JOINING);
        await clickAnywhere();
        const volumes = audio.volumes.length;

        toggle();
        await settle();
        receive(REVEAL);
        await settle();

        expect(music().checked).toBe(false);
        expect(sounds).toEqual(['spotify lobby-track', 'fade spotify']);
        expect(audio.volumes).toHaveLength(volumes);
      });

      it('plays the Theme again once the Host turns it back on', async () => {
        receive(JOINING);
        await clickAnywhere();
        toggle();
        await settle();

        toggle();
        await settle();

        expect(sounds.at(-1)).toBe('spotify lobby-track');
      });

      it('leaves the Results Theme out of the Results’ note while the music is off', () => {
        receive(RESULTS);
        expect(text()).toContain(
          'The Results Theme plays on this laptop. The podium is on the TV.',
        );

        toggle();

        expect(text()).not.toContain('Results Theme');
        expect(text()).toContain('The podium is on the TV.');
      });

      it('is remembered after a reload', async () => {
        toggle();

        open();
        receive(JOINING);
        await clickAnywhere();

        expect(music().checked).toBe(false);
        expect(sounds).toEqual([]);
      });
    });
  });

  describe('when the server closes it', () => {
    it('says it was opened in another tab and hides the Session', () => {
      receive(LOADED);

      socket.emit(DISPLAY_CLOSED_EVENT, { reason: 'takenOver' });
      fixture.detectChanges();

      expect(page().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        'Opened in another tab',
      );
      expect(page().querySelector('[data-phase]')).toBeNull();
      expect(text()).not.toContain('Start Session');
    });

    it('says it opens only on the laptop when it came from another device', () => {
      socket.emit(DISPLAY_CLOSED_EVENT, { reason: 'notLoopback' });
      fixture.detectChanges();

      expect(page().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        'The Host Console opens only on the laptop running Blindspot, at 127.0.0.1.',
      );
    });
  });
});

/** The text `element` is named by, leaving out whatever is hidden from screen readers. */
function nameOf(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
  return copy.textContent?.trim() ?? '';
}
