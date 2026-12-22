import { type HostSnapshot, SNAPSHOT_EVENT } from '@blindspot/shared';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FakeSessionSocket, fakeSessionSockets } from '../session/fake-session-socket';
import { SESSION_SOCKET_FACTORY } from '../session/session-socket';
import HostPage from './host-page';

const LISTED: HostSnapshot = {
  phase: 'setup',
  serverNow: 0,
  signIn: { status: 'notNeeded' },
  playlists: {
    status: 'listed',
    playlists: [
      { id: 'neon', name: 'Neon Nights', itemCount: 10 },
      { id: 'coffee', name: 'Sunday Coffee', itemCount: 5 },
    ],
  },
  playlist: null,
};

const LOADED: HostSnapshot = {
  ...LISTED,
  playlist: { status: 'loaded', id: 'neon', name: 'Neon Nights', loadedCount: 7, skippedCount: 3 },
};

describe('the Host Console', () => {
  let fixture: ComponentFixture<HostPage>;
  let socket: FakeSessionSocket;

  beforeEach(() => {
    const sockets = fakeSessionSockets();
    TestBed.configureTestingModule({
      providers: [{ provide: SESSION_SOCKET_FACTORY, useValue: sockets.factory }],
    });
    fixture = TestBed.createComponent(HostPage);
    fixture.detectChanges();
    socket = sockets.opened[0];
  });

  function receive(snapshot: HostSnapshot) {
    socket.emit(SNAPSHOT_EVENT, snapshot);
    fixture.detectChanges();
  }

  const page = (): HTMLElement => fixture.nativeElement;
  const text = () => page().textContent ?? '';
  const playlistStatus = () => page().querySelector('[data-playlist-status]')?.textContent?.trim();

  function button(name: string): HTMLButtonElement {
    const found = [...page().querySelectorAll('button')].find((candidate) =>
      candidate.textContent?.includes(name),
    );
    if (!found) throw new Error(`No button named ${name}`);
    return found;
  }

  function click(name: string) {
    button(name).click();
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

  it('marks the picked Playlist', () => {
    receive(LOADED);

    expect(button('Neon Nights').getAttribute('aria-pressed')).toBe('true');
    expect(button('Sunday Coffee').getAttribute('aria-pressed')).toBe('false');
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

    it('goes back to Setup from the ⋯ menu', () => {
      expect(text()).not.toContain('Back to Setup');

      click('⋯');
      click('Back to Setup');

      expect(socket.sent).toContainEqual({ type: 'backToSetup' });
    });
  });
});
