import { type BoardSnapshot, DISPLAY_CLOSED_EVENT, SNAPSHOT_EVENT } from '@blindspot/shared';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FakeSessionSocket, fakeSessionSockets } from '../session/fake-session-socket';
import { SESSION_SOCKET_FACTORY } from '../session/session-socket';
import BoardPage from './board-page';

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
    emit(SNAPSHOT_EVENT, { phase: 'joining', serverNow: 0, players: [] } satisfies BoardSnapshot);

    expect(page().querySelector('[data-phase]')?.textContent).toBe('Joining');
    expect(alert()).toBeUndefined();
  });

  it('says it was opened in another tab once another Board takes over', () => {
    emit(SNAPSHOT_EVENT, { phase: 'joining', serverNow: 0, players: [] } satisfies BoardSnapshot);

    emit(DISPLAY_CLOSED_EVENT, { reason: 'takenOver' });

    expect(alert()).toBe('Opened in another tab');
    expect(page().querySelector('[data-phase]')).toBeNull();
  });

  it('says it opens only on the laptop when it came from another device', () => {
    emit(DISPLAY_CLOSED_EVENT, { reason: 'notLoopback' });

    expect(alert()).toBe('The Board opens only on the laptop running Blindspot, at 127.0.0.1.');
  });

  it('lists the joined Players with their online dots', () => {
    emit(SNAPSHOT_EVENT, {
      phase: 'joining',
      serverNow: 0,
      players: [
        { nickname: 'Alice', online: true },
        { nickname: 'Bob', online: false },
      ],
    } satisfies BoardSnapshot);

    const items = [...page().querySelectorAll('[data-players] li')];
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Alice');
    expect(items[0].querySelector('[data-online-dot]')?.getAttribute('data-online')).toBe('true');
    expect(items[1].textContent).toContain('Bob');
    expect(items[1].querySelector('[data-online-dot]')?.getAttribute('data-online')).toBe('false');
  });

  it('shows no Players list when nobody joined', () => {
    emit(SNAPSHOT_EVENT, { phase: 'joining', serverNow: 0, players: [] } satisfies BoardSnapshot);

    expect(page().querySelector('[data-players]')).toBeNull();
  });
});
