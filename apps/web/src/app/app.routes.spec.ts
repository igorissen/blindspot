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
import { SESSION_SOCKET_FACTORY } from './session/session-socket';

const PAGES: { display: Display; heading: string }[] = [
  { display: 'host', heading: 'Host Console' },
  { display: 'board', heading: 'Board' },
  { display: 'play', heading: 'Player Controller' },
];

/** A whole snapshot in Joining for each display, as the server would send it. */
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
  },
  board: {
    phase: 'joining',
    serverNow: 0,
    joinUrl: 'http://192.168.1.5:8888/play',
    players: [],
    round: null,
    race: null,
    progress: null,
    reveal: null,
    revealedGuesses: null,
    standings: null,
  },
  play: {
    phase: 'joining',
    serverNow: 0,
    you: null,
    round: null,
    reveal: null,
    yourGuesses: null,
    yourDrafts: null,
    revealedGuesses: null,
    yourStanding: null,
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

  it.each(PAGES)('renders the $heading at /$display', async ({ display, heading }) => {
    const harness = await open(display);

    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe(heading);
  });

  it.each(PAGES)('connects the $heading to the Session as its display', async ({ display }) => {
    await open(display);

    expect(sockets.opened.map(({ auth }) => auth)).toEqual([{ display }]);
  });

  it.each(PAGES)(
    'shows the $heading is connecting until a snapshot arrives',
    async ({ display }) => {
      const harness = await open(display);

      expect(harness.routeNativeElement?.textContent).toContain('Connecting…');
    },
  );

  it.each(PAGES)('shows the phase from the $heading snapshot', async ({ display }) => {
    const harness = await open(display);

    sockets.opened[0].emit(SNAPSHOT_EVENT, JOINING[display]);
    harness.detectChanges();

    expect(harness.routeNativeElement?.querySelector('[data-phase]')?.textContent).toBe('Joining');
  });

  it.each(PAGES)('closes the $heading socket when the page goes away', async ({ display }) => {
    const harness = await open(display);

    harness.fixture.destroy();

    expect(sockets.opened[0].disconnected).toBe(true);
  });
});
