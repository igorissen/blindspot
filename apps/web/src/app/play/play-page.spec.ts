import { type PlayerSnapshot, SNAPSHOT_EVENT } from '@blindspot/shared';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { type FakeSessionSocket, fakeSessionSockets } from '../session/fake-session-socket';
import { PLAYER_TOKEN_KEY, SESSION_SOCKET_FACTORY } from '../session/session-socket';
import PlayPage from './play-page';

const JOINING: PlayerSnapshot = {
  phase: 'joining',
  serverNow: 0,
  you: null,
  round: null,
  reveal: null,
};
const SETUP: PlayerSnapshot = { ...JOINING, phase: 'setup' };

describe('the Player Controller', () => {
  let fixture: ComponentFixture<PlayPage>;
  let socket: FakeSessionSocket;

  function open() {
    const sockets = fakeSessionSockets();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: SESSION_SOCKET_FACTORY, useValue: sockets.factory }],
    });
    fixture = TestBed.createComponent(PlayPage);
    fixture.detectChanges();
    socket = sockets.opened[0];
  }

  beforeEach(() => {
    localStorage.clear();
    open();
  });

  // A joined Player's token stays in localStorage: leave none behind for other spec files.
  afterEach(() => localStorage.clear());

  function receive(snapshot: PlayerSnapshot) {
    socket.emit(SNAPSHOT_EVENT, snapshot);
    fixture.detectChanges();
  }

  const page = (): HTMLElement => fixture.nativeElement;
  const text = () => page().textContent ?? '';
  const alert = () => page().querySelector('[role="alert"]')?.textContent?.trim();

  function join(nickname: string) {
    const input = page().querySelector('input[name="nickname"]') as HTMLInputElement;
    input.value = nickname;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const form = page().querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  it('says the Session is not open yet during Setup', () => {
    receive(SETUP);

    expect(text()).toContain('not open yet');
    expect(page().querySelector('input[name="nickname"]')).toBeNull();
  });

  it('offers a nickname field once joining is open', () => {
    receive(JOINING);

    expect(page().querySelector('input[name="nickname"]')).not.toBeNull();
    expect(text()).not.toContain('not open yet');
  });

  it('shows a tip to keep the screen on', () => {
    receive(JOINING);

    expect(text()).toContain('Keep your screen on');
  });

  it('keeps the screen-on tip once joined', () => {
    receive({ ...JOINING, you: { nickname: 'Alice', token: 'tok-123' } });

    expect(page().querySelectorAll('.tip')).toHaveLength(1);
  });

  it('limits the Nickname field to 16 characters', () => {
    receive(JOINING);

    const input = page().querySelector('input[name="nickname"]') as HTMLInputElement;
    expect(input.maxLength).toBe(16);
    expect(input.minLength).toBe(1);
  });

  it('sends the Nickname as typed in a joinSession command: the server trims it', () => {
    receive(JOINING);

    join(' Alice ');

    expect(socket.sent).toContainEqual({ type: 'joinSession', nickname: ' Alice ' });
  });

  it('shows the refusal when the server refuses the join', async () => {
    receive(JOINING);
    socket.nextAck({ ok: false, error: 'That Nickname is taken.' });

    join('Alice');
    // Flush the microtask queue: the ack resolves as a promise, then the signal updates.
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(alert()).toBe('That Nickname is taken.');
  });

  it('keeps the playerToken in localStorage once joined', async () => {
    receive(JOINING);

    join('Alice');
    receive({ ...JOINING, you: { nickname: 'Alice', token: 'tok-123' } });
    await fixture.whenStable();

    expect(localStorage.getItem(PLAYER_TOKEN_KEY)).toBe('tok-123');
  });

  it('greets the Player by nickname once joined', () => {
    receive({ ...JOINING, you: { nickname: 'Alice', token: 'tok-123' } });

    expect(text()).toContain('Alice');
    expect(page().querySelector('input[name="nickname"]')).toBeNull();
  });

  it('reconnects with the stored playerToken', () => {
    localStorage.setItem(PLAYER_TOKEN_KEY, 'tok-123');
    open();

    expect(socket.auth.playerToken).toBe('tok-123');
  });

  it('shows the phase it receives', () => {
    receive(JOINING);

    expect(page().querySelector('[data-phase]')?.textContent).toBe('Joining');
  });

  describe('a Round', () => {
    const ALICE = { nickname: 'Alice', token: 'tok-123' };
    /** Alice's Controller in the first Round, 30 s left on the server's clock. */
    const ROUND: PlayerSnapshot = {
      ...JOINING,
      phase: 'round',
      serverNow: 1_000,
      you: ALICE,
      round: { number: 1, roundEndsAt: 31_000 },
    };
    const countdown = () => page().querySelector('[data-countdown]')?.textContent?.trim();

    afterEach(() => vi.useRealTimers());

    it('counts down to the end of the Round on the server’s clock', () => {
      vi.useFakeTimers({ now: 500_000 });
      open();
      receive(ROUND);
      expect(countdown()).toBe('30');

      vi.advanceTimersByTime(12_500);
      fixture.detectChanges();

      expect(countdown()).toBe('18');
    });

    it('shows no countdown until the track is playing', () => {
      receive({ ...ROUND, round: { number: 1, roundEndsAt: null } });

      expect(countdown()).toBeUndefined();
    });

    it('shows the cover, title and every credited artist at the Reveal', () => {
      receive({
        ...ROUND,
        phase: 'reveal',
        reveal: {
          title: 'Midnight Arcade',
          artists: ['The Pixel Hearts', 'Luna Vega'],
          coverUrl: 'https://covers.example/midnight.jpg',
        },
      });

      expect(text()).toContain('Midnight Arcade');
      expect(text()).toContain('The Pixel Hearts, Luna Vega');
      expect(page().querySelector('[data-reveal] img')?.getAttribute('src')).toBe(
        'https://covers.example/midnight.jpg',
      );
      expect(countdown()).toBeUndefined();
    });
  });
});
