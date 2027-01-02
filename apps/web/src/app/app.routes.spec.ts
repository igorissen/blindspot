import {
  DEFAULT_ROUND_SETTINGS,
  type Display,
  SNAPSHOT_EVENT,
  type SnapshotFor,
} from '@blindspot/shared';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { fakeSessionSockets } from './session/fake-session-socket';
import { words } from './session/words';
import { SESSION_SOCKET_FACTORY } from './session/session-socket';

/** Each display, its name, and the heading it opens on: a Player Controller opens on its join screen. */
const PAGES: { display: Display; name: string; heading: string }[] = [
  { display: 'host', name: 'Host Console', heading: 'Host Console' },
  { display: 'board', name: 'Board', heading: 'Board' },
  { display: 'play', name: 'Player Controller', heading: 'BLIND SPOT' },
];

/**
 * A whole snapshot in Joining for each display, as the server would send it. The Player Controller's
 * Player has joined: its joined screen shows no phase.
 */
const JOINING: { [D in Display]: SnapshotFor[D] } = {
  host: {
    phase: 'joining',
    serverNow: 0,
    signIn: { status: 'notNeeded' },
    playlists: null,
    playlist: null,
    settings: DEFAULT_ROUND_SETTINGS,
    players: [],
    round: null,
    tracksLeft: 10,
    upNext: null,
    standings: null,
    failedTracks: [],
    playbackStopped: false,
    musicStop: null,
    themeTracks: { lobby: 'lobby-track', reveal: 'reveal-track', results: 'results-track' },
  },
  board: {
    phase: 'joining',
    serverNow: 0,
    joinUrl: 'http://192.168.1.5:8888/play',
    players: [],
    round: null,
    race: null,
    counts: null,
    reveal: null,
    revealedGuesses: null,
    standings: null,
  },
  play: {
    phase: 'joining',
    serverNow: 0,
    you: { nickname: 'Alice', token: 'tok-1', color: '#FF2E93', points: 0 },
    round: null,
    reveal: null,
    counts: null,
    yourGuesses: null,
    yourDrafts: null,
    revealedGuesses: null,
    yourStanding: null,
    yourRoundScore: null,
    tracksLeft: 0,
    winners: null,
  },
};

describe('display routes', () => {
  let sockets: ReturnType<typeof fakeSessionSockets>;

  beforeEach(() => {
    // A Player Controller connects with a stored token: start each test with none.
    localStorage.clear();
    sockets = fakeSessionSockets();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: SESSION_SOCKET_FACTORY, useValue: sockets.factory },
      ],
    });
  });

  async function open(display: Display) {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/${display}`);
    return harness;
  }

  it.each(PAGES)(
    'renders the $name at /$display, headed $heading',
    async ({ display, heading }) => {
      const harness = await open(display);

      expect(words(harness.routeNativeElement?.querySelector('h1'))).toBe(heading);
    },
  );

  it.each(PAGES)('connects the $name to the Session as its display', async ({ display }) => {
    await open(display);

    expect(sockets.opened.map(({ auth }) => auth)).toEqual([{ display }]);
  });

  it.each(PAGES)('shows the $name is connecting until a snapshot arrives', async ({ display }) => {
    const harness = await open(display);

    expect(harness.routeNativeElement?.textContent).toContain('Connecting…');
  });

  it.each(PAGES.filter(({ display }) => display !== 'play'))(
    'shows the phase from the $name snapshot',
    async ({ display }) => {
      const harness = await open(display);

      sockets.opened[0].emit(SNAPSHOT_EVENT, JOINING[display]);
      harness.detectChanges();

      expect(harness.routeNativeElement?.querySelector('[data-phase]')?.textContent).toBe(
        'Joining',
      );
    },
  );

  it('shows the joined Player from the Player Controller snapshot, with no phase', async () => {
    const harness = await open('play');

    sockets.opened[0].emit(SNAPSHOT_EVENT, JOINING.play);
    harness.detectChanges();

    expect(harness.routeNativeElement?.querySelector('h1')?.textContent?.trim()).toBe('Alice');
    expect(harness.routeNativeElement?.querySelector('[data-phase]')).toBeNull();
  });

  it.each(PAGES)('closes the $name socket when the page goes away', async ({ display }) => {
    const harness = await open(display);

    harness.fixture.destroy();

    expect(sockets.opened[0].disconnected).toBe(true);
  });
});
