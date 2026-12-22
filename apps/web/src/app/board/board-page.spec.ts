import { type BoardSnapshot, DISPLAY_CLOSED_EVENT, SNAPSHOT_EVENT } from '@blindspot/shared';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { type FakeSessionSocket, fakeSessionSockets } from '../session/fake-session-socket';
import { SESSION_SOCKET_FACTORY } from '../session/session-socket';
import BoardPage from './board-page';

/** A Board snapshot in Joining with no Players yet, as the server would send it. */
const JOINING: BoardSnapshot = {
  phase: 'joining',
  serverNow: 0,
  joinUrl: 'http://192.168.1.5:8888/play',
  players: [],
};

/** A Board snapshot in Joining with two Players who joined. */
const WITH_PLAYERS: BoardSnapshot = {
  ...JOINING,
  players: [
    { nickname: 'Alice', color: '#FF2D95' },
    { nickname: 'Bob', color: '#00E5FF' },
  ],
};

describe('the Board', () => {
  let fixture: ComponentFixture<BoardPage>;
  let socket: FakeSessionSocket;

  beforeEach(() => {
    const sockets = fakeSessionSockets();
    TestBed.configureTestingModule({
      providers: [{ provide: SESSION_SOCKET_FACTORY, useValue: sockets.factory }],
    });
    fixture = TestBed.createComponent(BoardPage);
    fixture.detectChanges();
    socket = sockets.opened[0];
  });

  function emit(event: string, payload: unknown) {
    socket.emit(event, payload);
    fixture.detectChanges();
  }

  const page = (): HTMLElement => fixture.nativeElement;
  const alert = () => page().querySelector('[role="alert"]')?.textContent?.trim();

  it('shows the phase it receives', () => {
    emit(SNAPSHOT_EVENT, JOINING);

    expect(page().querySelector('[data-phase]')?.textContent).toBe('Joining');
    expect(alert()).toBeUndefined();
  });

  it('says it was opened in another tab once another Board takes over', () => {
    emit(SNAPSHOT_EVENT, JOINING);

    emit(DISPLAY_CLOSED_EVENT, { reason: 'takenOver' });

    expect(alert()).toBe('Opened in another tab');
    expect(page().querySelector('[data-phase]')).toBeNull();
  });

  it('says it opens only on the laptop when it came from another device', () => {
    emit(DISPLAY_CLOSED_EVENT, { reason: 'notLoopback' });

    expect(alert()).toBe('The Board opens only on the laptop running Blindspot, at 127.0.0.1.');
  });

  describe('the Joining phase', () => {
    it('shows the join URL as a QR code and as text', async () => {
      emit(SNAPSHOT_EVENT, JOINING);

      await vi.waitFor(() => {
        expect(page().querySelector('[data-join-qr] img')).not.toBeNull();
      });
      expect(page().querySelector('[data-join-url]')?.textContent).toBe(
        'http://192.168.1.5:8888/play',
      );
    });

    it('shows each joined Player as an avatar in their neon color with their nickname', () => {
      emit(SNAPSHOT_EVENT, WITH_PLAYERS);

      const avatars = page().querySelectorAll('[data-player-avatar]');
      expect(avatars).toHaveLength(2);
      expect(avatars[0].getAttribute('data-color')).toBe('#FF2D95');
      expect(avatars[0].textContent?.trim()).toBe('A');
      expect(avatars[1].getAttribute('data-color')).toBe('#00E5FF');
      expect(avatars[1].textContent?.trim()).toBe('B');

      const nicknames = page().querySelectorAll('.nickname');
      expect(nicknames[0].textContent).toBe('Alice');
      expect(nicknames[1].textContent).toBe('Bob');
    });

    it('shows no avatars when no Players have joined', () => {
      emit(SNAPSHOT_EVENT, JOINING);

      expect(page().querySelectorAll('[data-player-avatar]')).toHaveLength(0);
    });
  });
});
