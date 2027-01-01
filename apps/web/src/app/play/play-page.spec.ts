import {
  PLAYER_REJOINED_EVENT,
  PLAYER_REMOVED_EVENT,
  PLAYER_TOKEN_REJECTED_EVENT,
  type OwnPlayer,
  type PlayerSnapshot,
  SNAPSHOT_EVENT,
} from '@blindspot/shared';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { type FakeSessionSocket, fakeSessionSockets } from '../session/fake-session-socket';
import { PLAYER_TOKEN_KEY, SESSION_SOCKET_FACTORY } from '../session/session-socket';
import { words } from '../session/words';
import PlayPage from './play-page';

const JOINING: PlayerSnapshot = {
  phase: 'joining',
  serverNow: 0,
  you: null,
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

  /** Flushes the microtask queue: an ack resolves as a promise, then the signal updates. */
  async function settle() {
    await Promise.resolve();
    await Promise.resolve();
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
    receive({
      ...JOINING,
      you: { nickname: 'Alice', token: 'tok-123', color: '#FF2E93', points: 0 },
    });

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
    await settle();

    expect(alert()).toBe('That Nickname is taken.');
  });

  it('keeps the playerToken in localStorage once joined', async () => {
    receive(JOINING);

    join('Alice');
    receive({
      ...JOINING,
      you: { nickname: 'Alice', token: 'tok-123', color: '#FF2E93', points: 0 },
    });
    await fixture.whenStable();

    expect(localStorage.getItem(PLAYER_TOKEN_KEY)).toBe('tok-123');
  });

  it('greets the Player by nickname once joined', () => {
    receive({
      ...JOINING,
      you: { nickname: 'Alice', token: 'tok-123', color: '#FF2E93', points: 0 },
    });

    expect(text()).toContain('Alice');
    expect(page().querySelector('input[name="nickname"]')).toBeNull();
  });

  it('reconnects with the playerToken issued since the page opened: a phone lock costs no reload', async () => {
    receive({
      ...JOINING,
      you: { nickname: 'Alice', token: 'tok-123', color: '#FF2E93', points: 0 },
    });
    await fixture.whenStable();

    expect(socket.auth.playerToken).toBe('tok-123');
  });

  it('reconnects with no playerToken once the server rejected it', () => {
    localStorage.setItem(PLAYER_TOKEN_KEY, 'tok-from-an-old-session');
    open();
    socket.emit(PLAYER_TOKEN_REJECTED_EVENT, undefined);

    expect(socket.auth.playerToken).toBeUndefined();
  });

  it('reconnects with the stored playerToken', () => {
    localStorage.setItem(PLAYER_TOKEN_KEY, 'tok-123');
    open();

    expect(socket.auth.playerToken).toBe('tok-123');
  });

  it('shows the phase it receives once joined, after the first Round', () => {
    receive({
      ...JOINING,
      phase: 'results',
      you: { nickname: 'Alice', token: 'tok-123', color: '#FF2E93', points: 0 },
    });

    expect(page().querySelector('[data-phase]')?.textContent).toBe('Results');
  });

  describe('the join screen', () => {
    const headings = () => [...page().querySelectorAll('h1')].map((h1) => words(h1));
    const nicknameField = () => page().querySelector('input[name="nickname"]') as HTMLInputElement;
    const submit = () => words(page().querySelector('button[type="submit"]'));

    it.each([
      ['while connecting', undefined],
      ['during Setup', SETUP],
      ['in Joining', JOINING],
    ])('is titled BLIND SPOT, with no phase line, %s', (_, snapshot) => {
      if (snapshot) receive(snapshot);

      expect(headings()).toEqual(['BLIND SPOT']);
      expect(page().querySelector('[data-phase]')).toBeNull();
      expect(text()).not.toContain('Player Controller');
    });

    it('puts the title’s pulse on the server’s beat once the first snapshot arrives', () => {
      vi.useFakeTimers({ now: 10_000 });
      open();
      // The server's clock is 250 ms past a two-beat bar when the snapshot arrives.
      receive({ ...JOINING, serverNow: 20_250 });
      vi.useRealTimers();

      expect((page().querySelector('h1') as HTMLElement).style.animationDelay).toBe('-250ms');
    });

    it('says how to play', () => {
      receive(JOINING);

      expect(text()).toContain(
        'Listen to the track on the TV. Guess the title and the artist before the time runs out.',
      );
    });

    it('labels the Nickname field "Your nickname" and asks what the TV should call the Player', () => {
      receive(JOINING);

      const label = page().querySelector(`label[for="${nicknameField().id}"]`);
      expect(nicknameField().id).not.toBe('');
      expect(words(label)).toBe('Your nickname');
      expect(nicknameField().placeholder).toBe('What should the TV call you?');
      expect(nicknameField().required).toBe(true);
      expect(nicknameField().autocomplete).toBe('off');
    });

    it('offers to join the Session', () => {
      receive(JOINING);

      expect(submit()).toBe('Join');
    });

    it('shows a refused join under the intro, above the form', async () => {
      receive(JOINING);
      socket.nextAck({ ok: false, error: 'That Nickname is taken.' });

      join('Alice');
      await settle();

      const error = page().querySelector('[role="alert"]') as HTMLElement;
      const intro = [...page().querySelectorAll('p')].find((p) =>
        p.textContent?.includes('Listen to the track'),
      ) as HTMLElement;
      const form = page().querySelector('form') as HTMLElement;
      expect(words(error)).toBe('That Nickname is taken.');
      expect(intro.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(error.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows the keep-screen-on tip under the button', () => {
      receive(JOINING);

      const tip = page().querySelector('.tip');
      const button = page().querySelector('button[type="submit"]') as HTMLElement;
      expect(words(tip)).toBe('Keep your screen on so you stay in the Session.');
      expect(button.compareDocumentPosition(tip!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows no Round countdown or Reveal before the Player joins', () => {
      receive({
        ...JOINING,
        phase: 'reveal',
        round: { number: 1, roundEndsAt: 31_000 },
        reveal: { title: 'Midnight', artists: ['Neon'], coverUrl: null },
        revealedGuesses: [],
      });

      expect(page().querySelector('[data-countdown]')).toBeNull();
      expect(page().querySelector('[data-reveal]')).toBeNull();
      expect(page().querySelector('[data-revealed-guesses]')).toBeNull();
      expect(nicknameField()).not.toBeNull();
    });
  });

  describe('the joined screen', () => {
    const ALICE: OwnPlayer = { nickname: 'Alice', token: 'tok-123', color: '#FF8A3D', points: 0 };
    const JOINED: PlayerSnapshot = { ...JOINING, you: ALICE };
    const headings = () => [...page().querySelectorAll('h1')].map((h1) => words(h1));

    it('names the Player in its only heading, says they are in, and tells them to watch the TV', () => {
      receive(JOINED);

      expect(headings()).toEqual(['Alice']);
      expect(words(page().querySelector('[data-youre-in]'))).toBe("You're in");
      expect(words(page().querySelector('[data-waiting]'))).toBe(
        'Watch the TV. The first Round starts when the Host is ready.',
      );
      expect(words(page().querySelector('.tip'))).toBe(
        'Keep your screen on so you stay in the Session.',
      );
    });

    it('shows neither “Player Controller”, the phase nor “Joined as”', () => {
      receive(JOINED);

      expect(text()).not.toContain('Player Controller');
      expect(page().querySelector('[data-phase]')).toBeNull();
      expect(text()).not.toContain('Joined as');
    });

    it('shows the Player’s initial on an avatar in their own neon colour', () => {
      receive({ ...JOINED, you: { ...ALICE, nickname: 'émile' } });

      const avatar = page().querySelector('[data-player-avatar]') as HTMLElement;
      expect(words(avatar)).toBe('É');
      expect(avatar.getAttribute('aria-hidden')).toBe('true');
      const screen = page().querySelector('bs-phone-joined') as HTMLElement;
      expect(screen.style.getPropertyValue('--avatar-color')).toBe('#FF8A3D');
    });

    it('puts the avatar’s pulse on the server’s beat', () => {
      vi.useFakeTimers({ now: 10_000 });
      open();
      // The server's clock is 250 ms past a two-beat bar when the snapshot arrives.
      receive({ ...JOINED, serverNow: 20_250 });
      vi.useRealTimers();

      const avatar = page().querySelector('[data-player-avatar]') as HTMLElement;
      expect(avatar.style.animationDelay).toBe('-250ms');
    });
  });

  describe('a Round', () => {
    const ALICE: OwnPlayer = { nickname: 'Alice', token: 'tok-123', color: '#FF2E93', points: 0 };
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

    describe('its header', () => {
      const header = () => page().querySelector('[data-round-header]');
      const ring = () => page().querySelector('[data-ring]');
      const bars = () => page().querySelectorAll('[data-bars] i');

      it('shows the Player’s avatar in their neon color, their Nickname and their points', () => {
        receive({ ...ROUND, you: { ...ALICE, color: '#B6FF3B', points: 6 } });

        const avatar = page().querySelector('[data-player-avatar]') as HTMLElement;
        expect(avatar.textContent?.trim()).toBe('A');
        expect(avatar.style.getPropertyValue('--avatar-color')).toBe('#B6FF3B');
        expect(avatar.getAttribute('aria-hidden')).toBe('true');
        expect(words(page().querySelector('[data-you]'))).toBe('Alice 6 points');
      });

      it('reads "0 points" before the Player scores', () => {
        receive(ROUND);

        expect(words(page().querySelector('[data-you]'))).toBe('Alice 0 points');
      });

      it('shows the seconds left in a ring labelled for screen readers', () => {
        receive(ROUND);

        expect(ring()?.getAttribute('aria-label')).toBe('Seconds left');
        expect(ring()?.contains(page().querySelector('[data-countdown]'))).toBe(true);
      });

      it('turns the seconds pink at 5 seconds or fewer', () => {
        vi.useFakeTimers({ now: 500_000 });
        open();
        receive(ROUND);
        const urgent = () => page().querySelector('[data-countdown]')?.hasAttribute('data-urgent');
        expect(urgent()).toBe(false);

        vi.advanceTimersByTime(25_000);
        fixture.detectChanges();

        expect(countdown()).toBe('5');
        expect(urgent()).toBe(true);
      });

      it('shows the header, an empty ring and the bars before the track plays', () => {
        receive({ ...ROUND, round: { number: 1, roundEndsAt: null } });

        expect(header()).not.toBeNull();
        expect(ring()).not.toBeNull();
        expect(ring()?.textContent?.trim()).toBe('');
        expect(bars()).toHaveLength(20);
      });

      it('shows 20 equaliser bars, hidden from assistive tech', () => {
        receive(ROUND);

        expect(bars()).toHaveLength(20);
        expect(page().querySelector('[data-bars]')?.getAttribute('aria-hidden')).toBe('true');
      });

      it('shows the header to a Player who joined during the Round', () => {
        receive(ROUND);

        expect(header()).not.toBeNull();
        expect(bars()).toHaveLength(20);
        expect(page().querySelector('[data-joined-mid-round]')).not.toBeNull();
      });

      it('replaces “Joined as …” during a Round', () => {
        receive(ROUND);

        expect(text()).not.toContain('Joined as');
      });
    });

    it('keeps “Player Controller” and the phase for screen readers only', () => {
      receive(ROUND);

      const heading = page().querySelector('h1');
      expect(heading?.textContent).toBe('Player Controller');
      expect(heading?.classList).toContain('visually-hidden');
      expect(page().querySelector('[data-phase]')?.classList).toContain('visually-hidden');
    });

    describe('Guesses', () => {
      const NO_GUESSES = { title: null, artist: null };
      /** Alice's Controller once the track plays, with neither field locked. */
      const GUESSING: PlayerSnapshot = { ...ROUND, yourGuesses: NO_GUESSES };
      const field = (name: 'title' | 'artist') =>
        page().querySelector(`[data-guess-field="${name}"]`) as HTMLElement | null;
      const input = (name: 'title' | 'artist') =>
        field(name)?.querySelector('input') as HTMLInputElement | null | undefined;
      const fieldButton = (name: 'title' | 'artist', label: string) =>
        [...(field(name)?.querySelectorAll('button') ?? [])].find(
          (button) => button.textContent?.trim() === label,
        ) as HTMLButtonElement | undefined;

      function type(name: 'title' | 'artist', text: string) {
        const element = input(name) as HTMLInputElement;
        element.value = text;
        element.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      }

      it('stacks a Title field above an Artist field, each with its own Pass and Send', () => {
        receive(GUESSING);

        const fields = [...page().querySelectorAll('[data-guess-field]')];
        expect(fields.map((element) => element.getAttribute('data-guess-field'))).toEqual([
          'title',
          'artist',
        ]);
        for (const name of ['title', 'artist'] as const) {
          expect(input(name)?.maxLength).toBe(200);
          expect(fieldButton(name, `Send ${name}`)).toBeDefined();
          expect(fieldButton(name, 'Pass')).toBeDefined();
        }
      });

      it('offers no field before the track plays: guessing opens with the first note', () => {
        receive({ ...GUESSING, round: { number: 1, roundEndsAt: null } });

        expect(field('title')).toBeNull();
        expect(field('artist')).toBeNull();
      });

      it('sends the typed Title, and can’t send an empty one', () => {
        receive(GUESSING);
        expect(fieldButton('title', 'Send title')?.disabled).toBe(true);

        type('title', 'Midnight Arcade');
        fieldButton('title', 'Send title')?.click();

        expect(socket.sent).toContainEqual({
          type: 'sendGuess',
          field: 'title',
          text: 'Midnight Arcade',
        });
      });

      it('sends each field’s draft as the Player types, so time running out still counts it', () => {
        receive(GUESSING);

        type('title', 'Mid');
        type('title', 'Midnight');
        type('artist', 'Luna');

        expect(socket.sent).toEqual([
          { type: 'draftGuess', field: 'title', text: 'Mid' },
          { type: 'draftGuess', field: 'title', text: 'Midnight' },
          { type: 'draftGuess', field: 'artist', text: 'Luna' },
        ]);
      });

      it('sends a Guess when the Player presses Enter in its field', () => {
        receive(GUESSING);

        type('artist', 'Luna Vega');
        field('artist')?.querySelector('form')?.dispatchEvent(new Event('submit'));

        expect(socket.sent).toContainEqual({
          type: 'sendGuess',
          field: 'artist',
          text: 'Luna Vega',
        });
      });

      it('passes the Artist', () => {
        receive(GUESSING);

        fieldButton('artist', 'Pass')?.click();

        expect(socket.sent).toContainEqual({ type: 'passGuess', field: 'artist' });
      });

      it('locks a field once sent or passed, and leaves the other one open', () => {
        receive({
          ...GUESSING,
          yourGuesses: { title: { status: 'sent', text: 'Midnight Arcade' }, artist: null },
        });

        expect(input('title')).toBeNull();
        expect(fieldButton('title', 'Send title')).toBeUndefined();
        expect(field('title')?.textContent).toContain('Midnight Arcade');
        expect(input('artist')).not.toBeNull();

        receive({
          ...GUESSING,
          yourGuesses: {
            title: { status: 'sent', text: 'Midnight Arcade' },
            artist: { status: 'passed' },
          },
        });

        expect(input('artist')).toBeNull();
        expect(words(field('artist')?.querySelector('[data-locked="passed"]'))).toBe(
          'You passed Locked',
        );
      });

      it('labels each open field, with the design’s placeholder, Pass before Send', () => {
        receive(GUESSING);

        for (const [name, label, placeholder] of [
          ['title', 'Title', 'Song title'],
          ['artist', 'Artist', 'Artist name'],
        ] as const) {
          expect(field(name)?.querySelector('label')?.textContent?.trim()).toBe(label);
          expect(input(name)?.labels?.[0]?.textContent?.trim()).toBe(label);
          expect(input(name)?.placeholder).toBe(placeholder);
          expect(
            [...(field(name)?.querySelectorAll('button') ?? [])].map((button) => words(button)),
          ).toEqual(['Pass', `Send ${name}`]);
        }
      });

      it('shows a sent field as a Locked card with the Guess', () => {
        receive({
          ...GUESSING,
          yourGuesses: { title: { status: 'sent', text: 'Midnight Arcade' }, artist: null },
        });

        expect(words(field('title')?.querySelector('[data-locked="sent"]'))).toBe(
          'Midnight Arcade Locked',
        );
        expect(field('title')?.querySelector('.field-label')?.textContent?.trim()).toBe('Title');
      });

      it('keeps Send disabled while a Send or Pass is pending', () => {
        receive(GUESSING);
        type('title', 'Midnight');

        fieldButton('title', 'Pass')?.click();
        fixture.detectChanges();

        expect(fieldButton('title', 'Send title')?.disabled).toBe(true);
        expect(fieldButton('title', 'Pass')?.disabled).toBe(true);
      });

      it('shows both hints while a field is open', () => {
        receive({
          ...GUESSING,
          yourGuesses: { title: { status: 'passed' }, artist: null },
          counts: { roundCount: 6, waitedFor: 6, done: 2 },
        });

        expect(text()).toContain(
          'One try per field. Whatever you typed is sent when time runs out.',
        );
        expect(text()).toContain('Keep your screen on so you stay in the Session.');
        expect(page().querySelector('[data-locked-in]')).toBeNull();
      });

      it('says the Player is locked in once both fields are, with the Board’s done counts', () => {
        receive({
          ...GUESSING,
          yourGuesses: {
            title: { status: 'sent', text: 'Midnight Arcade' },
            artist: { status: 'passed' },
          },
          counts: { roundCount: 6, waitedFor: 6, done: 5 },
        });

        expect(words(page().querySelector('[data-locked-in]'))).toBe(
          'You’re locked in 5 of 6 are done. Watch the TV.',
        );
        expect(text()).not.toContain('One try per field');
        expect(text()).toContain('Keep your screen on so you stay in the Session.');
      });

      it('shows why the server refused a Guess', async () => {
        receive(GUESSING);
        socket.nextAck({ ok: false, error: 'You already sent or passed this field.' });

        fieldButton('title', 'Pass')?.click();
        await settle();

        expect(alert()).toBe('You already sent or passed this field.');
      });

      it('starts each Round with empty fields', () => {
        receive(GUESSING);
        type('title', 'Unsent draft');

        receive({ ...GUESSING, round: { number: 2, roundEndsAt: 61_000 } });

        expect(input('title')?.value).toBe('');
      });

      it('starts the next Round without the last Round’s refused Guess', async () => {
        receive(GUESSING);
        socket.nextAck({ ok: false, error: 'Guessing is closed.' });
        fieldButton('title', 'Pass')?.click();
        await settle();

        receive({ ...GUESSING, round: { number: 2, roundEndsAt: 61_000 } });

        expect(alert()).toBeUndefined();
      });

      it('restores the Drafts the server kept when the Controller reconnects mid-Round', () => {
        receive({ ...GUESSING, yourDrafts: { title: 'Midnight', artist: '' } });

        expect(input('title')?.value).toBe('Midnight');
        expect(input('artist')?.value).toBe('');
      });

      it('keeps what the Player is typing when a snapshot carries an older Draft', () => {
        receive({ ...GUESSING, yourDrafts: { title: '', artist: '' } });
        type('title', 'Midnight Ar');

        receive({ ...GUESSING, yourDrafts: { title: 'Midnight', artist: '' } });

        expect(input('title')?.value).toBe('Midnight Ar');
      });
    });

    it('tells a Player who joined during the Round they play from the next one, with no fields to guess in', () => {
      receive(ROUND);

      expect(page().querySelector('[data-joined-mid-round]')?.textContent?.trim()).toBe(
        'You joined during this Round: you play from the next one.',
      );
      expect(page().querySelector('[data-guess-field]')).toBeNull();

      receive({ ...ROUND, yourGuesses: { title: null, artist: null } });

      expect(page().querySelector('[data-joined-mid-round]')).toBeNull();
    });

    it('says a voided Round was skipped and scored nothing, with no fields to guess in', () => {
      receive({ ...ROUND, phase: 'voided', yourGuesses: { title: null, artist: null } });

      expect(words(page().querySelector('[data-voided]'))).toBe('Skipped, no points');
      expect(page().querySelector('[data-guess-field]')).toBeNull();
      expect(page().querySelector('[data-countdown]')).toBeNull();
    });

    it('says nothing of a voided Round to a Player who took no part in it', () => {
      receive({ ...ROUND, phase: 'voided', yourGuesses: null });

      expect(page().querySelector('[data-voided]')).toBeNull();
    });

    it('shows no Grade before the Reveal', () => {
      receive(ROUND);

      expect(page().querySelector('[data-your-grade]')).toBeNull();
    });

    it('shows no countdown at the Reveal', () => {
      receive({
        ...ROUND,
        phase: 'reveal',
        reveal: { title: 'Midnight Arcade', artists: ['Luna Vega'], coverUrl: null },
      });

      expect(page().querySelector('[data-countdown]')).toBeNull();
    });
  });

  describe('the Reveal', () => {
    const ALICE: OwnPlayer = { nickname: 'Alice', token: 'tok-123', color: '#FF8A3D', points: 9 };
    /**
     * Alice's Controller at the Reveal of Round 1 of 3, 6th of 6 Players: her Title was wrong,
     * her Artist right and first, for +3.
     */
    const REVEAL: PlayerSnapshot = {
      ...JOINING,
      phase: 'reveal',
      serverNow: 40_000,
      you: ALICE,
      round: { number: 1, roundEndsAt: 31_000 },
      reveal: {
        title: 'Midnight Arcade',
        artists: ['The Pixel Hearts', 'Luna Vega'],
        coverUrl: 'https://covers.example/midnight.jpg',
      },
      yourGuesses: {
        title: { status: 'sent', text: 'Midnight' },
        artist: { status: 'sent', text: 'Luna Vega' },
      },
      revealedGuesses: [
        {
          nickname: 'Bob',
          guesses: { title: { status: 'sent', text: 'Arcade Nights' }, artist: null },
          judgements: { title: 'wrong', artist: 'passed' },
          score: { points: 0, grade: 'missed' },
          hostCalls: { title: false, artist: false },
        },
        {
          nickname: 'Alice',
          guesses: {
            title: { status: 'sent', text: 'Midnight' },
            artist: { status: 'sent', text: 'Luna Vega' },
          },
          judgements: { title: 'wrong', artist: 'right' },
          score: { points: 3, grade: 'great' },
          hostCalls: { title: false, artist: false },
        },
      ],
      yourStanding: { points: 9, rank: 4, playerCount: 6 },
      yourRoundScore: { points: 3, grade: 'great', fieldPoints: { title: 0, artist: 3 } },
      tracksLeft: 2,
    };
    const grade = () => page().querySelector('[data-your-grade]') as HTMLElement | null;
    const row = (name: 'title' | 'artist') =>
      page().querySelector(`[data-your-guess="${name}"]`) as HTMLElement | null;
    const rowPart = (name: 'title' | 'artist', part: string) =>
      words(row(name)?.querySelector(part));

    it('shows the Round’s Grade and points, in the Grade’s colours', () => {
      receive(REVEAL);

      expect(words(grade())).toBe('Great');
      expect(grade()?.getAttribute('data-grade')).toBe('great');
      expect(words(page().querySelector('[data-your-points]'))).toBe('+3');
    });

    it('shows the Player’s avatar in their own neon colour, their Nickname and their points', () => {
      receive(REVEAL);

      const avatar = page().querySelector('[data-player-avatar]') as HTMLElement;
      expect(words(avatar)).toBe('A');
      expect(avatar.style.getPropertyValue('--avatar-color')).toBe('#FF8A3D');
      expect(words(page().querySelector('[data-you]'))).toBe('Alice 9 points');
    });

    it('shows the track’s cover, its title in pink and every credited artist in cyan', () => {
      receive(REVEAL);

      const card = page().querySelector('[data-reveal]');
      expect(card?.querySelector('img')?.getAttribute('src')).toBe(
        'https://covers.example/midnight.jpg',
      );
      expect(card?.querySelector('[data-cover-placeholder]')).toBeNull();
      const title = card?.querySelector('[data-track-title]');
      const artists = card?.querySelector('[data-track-artists]');
      expect(words(title)).toBe('Midnight Arcade');
      expect(title?.getAttribute('data-field')).toBe('title');
      expect(words(artists)).toBe('The Pixel Hearts, Luna Vega');
      expect(artists?.getAttribute('data-field')).toBe('artist');
    });

    it('draws a placeholder, hidden from screen readers, for a track with no cover', () => {
      receive({ ...REVEAL, reveal: { ...REVEAL.reveal!, coverUrl: null } });

      const card = page().querySelector('[data-reveal]');
      expect(card?.querySelector('img')).toBeNull();
      expect(card?.querySelector('[data-cover-placeholder]')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
    });

    it('shows only the Player’s own Title and Artist rows, with each field’s points', () => {
      receive(REVEAL);

      expect(page().querySelectorAll('[data-your-guess]')).toHaveLength(2);
      expect(rowPart('title', '[data-label]')).toBe('Your title');
      expect(rowPart('title', '[data-guess]')).toBe('Midnight');
      expect(rowPart('title', '[data-field-points]')).toBe('0');
      expect(rowPart('artist', '[data-label]')).toBe('Your artist');
      expect(rowPart('artist', '[data-guess]')).toBe('Luna Vega');
      expect(rowPart('artist', '[data-field-points]')).toBe('+3');
      expect(text()).not.toContain('Bob');
      expect(text()).not.toContain('Arcade Nights');
    });

    it('marks a right Guess with a drawn tick, a wrong one struck through and a passed one greyed, each named', () => {
      receive({
        ...REVEAL,
        yourGuesses: { title: { status: 'passed' }, artist: REVEAL.yourGuesses!.artist },
        revealedGuesses: [
          {
            ...REVEAL.revealedGuesses![1],
            guesses: { title: { status: 'passed' }, artist: REVEAL.yourGuesses!.artist },
            judgements: { title: 'passed', artist: 'right' },
          },
        ],
      });

      const judgement = (name: 'title' | 'artist') =>
        row(name)?.querySelector('[role="img"][data-judgement]');
      expect(row('title')?.getAttribute('data-judgement')).toBe('passed');
      expect(judgement('title')?.getAttribute('aria-label')).toBe('Passed');
      expect(rowPart('title', '[data-guess]')).toBe('Passed');
      expect(row('artist')?.getAttribute('data-judgement')).toBe('right');
      expect(judgement('artist')?.getAttribute('aria-label')).toBe('Right');
      expect(judgement('artist')?.querySelector('svg')).not.toBeNull();
      expect(text()).not.toContain('✓');

      receive(REVEAL);

      expect(row('title')?.getAttribute('data-judgement')).toBe('wrong');
      expect(judgement('title')?.getAttribute('aria-label')).toBe('Wrong');
    });

    it('follows a Host call: the row’s mark, points and “Host call” tag, and the Grade', () => {
      receive(REVEAL);
      expect(row('title')?.querySelector('[data-host-call]')).toBeNull();

      receive({
        ...REVEAL,
        revealedGuesses: [
          REVEAL.revealedGuesses![0],
          {
            ...REVEAL.revealedGuesses![1],
            judgements: { title: 'right', artist: 'right' },
            score: { points: 5, grade: 'perfect' },
            hostCalls: { title: true, artist: false },
          },
        ],
        yourRoundScore: { points: 5, grade: 'perfect', fieldPoints: { title: 2, artist: 3 } },
      });

      expect(row('title')?.getAttribute('data-judgement')).toBe('right');
      expect(rowPart('title', '[data-field-points]')).toBe('+2');
      expect(rowPart('title', '[data-host-call]')).toBe('Host call');
      expect(row('artist')?.querySelector('[data-host-call]')).toBeNull();
      expect(words(grade())).toBe('Perfect');
      expect(words(page().querySelector('[data-your-points]'))).toBe('+5');
    });

    it('says where the Player stands among every Player ranked, and that the Host starts the next Round', () => {
      receive({ ...REVEAL, yourStanding: { points: 9, rank: 2, playerCount: 6 } });

      expect(words(page().querySelector('[data-your-rank]'))).toBe("You're number 2 of 6");
      expect(words(page().querySelector('[data-up-next]'))).toBe(
        'The next Round starts when the Host is ready.',
      );
    });

    it('promises no other Round at the Reveal of the last track', () => {
      receive({ ...REVEAL, tracksLeft: 0 });

      expect(words(page().querySelector('[data-up-next]'))).toBe('The final results come next.');
      expect(text()).not.toContain('next Round');
    });

    it('keeps the keep-screen-on tip', () => {
      receive(REVEAL);

      expect(words(page().querySelector('.tip'))).toBe(
        'Keep your screen on so you stay in the Session.',
      );
    });

    it('drops the “Joined as” line, and keeps the heading and the phase for screen readers only', () => {
      receive(REVEAL);

      expect(text()).not.toContain('Joined as');
      expect(page().querySelector('h1')?.classList).toContain('visually-hidden');
      expect(page().querySelector('[data-phase]')?.classList).toContain('visually-hidden');
    });

    it('shows a Player who joined during the Round the track and their rank, and no Grade or rows', () => {
      receive({
        ...REVEAL,
        yourGuesses: null,
        revealedGuesses: [REVEAL.revealedGuesses![0]],
        yourStanding: { points: 0, rank: 6, playerCount: 6 },
        yourRoundScore: null,
      });

      expect(words(page().querySelector('[data-track-title]'))).toBe('Midnight Arcade');
      expect(words(page().querySelector('[data-your-rank]'))).toBe("You're number 6 of 6");
      expect(words(page().querySelector('[data-joined-mid-round]'))).toBe(
        'You joined during this Round: you play from the next one.',
      );
      expect(grade()).toBeNull();
      expect(page().querySelector('[data-your-points]')).toBeNull();
      expect(page().querySelector('[data-your-guess]')).toBeNull();
    });

    it('puts the Grade’s burst on the server’s beat', () => {
      vi.useFakeTimers({ now: 10_000 });
      open();
      // The server's clock is 250 ms past a two-beat bar when the snapshot arrives.
      receive({ ...REVEAL, serverNow: 20_250 });
      vi.useRealTimers();

      const burst = page().querySelector('[data-burst]') as HTMLElement;
      expect(burst.getAttribute('aria-hidden')).toBe('true');
      expect(burst.style.animationDelay).toBe('-250ms');
    });
  });

  describe('the Results', () => {
    const RESULTS: PlayerSnapshot = {
      ...JOINING,
      phase: 'results',
      you: { nickname: 'Alice', token: 'tok-1', color: '#FF2E93', points: 0 },
      yourStanding: { points: 7, rank: 2, playerCount: 3 },
      winners: [{ nickname: 'Léa', points: 15 }],
    };
    const part = (name: string) => words(page().querySelector(`[data-${name}]`));
    const winnerCard = () => page().querySelector('[data-winner-card]');

    it('shows the Player where they finished, out of how many, with their points', () => {
      receive({ ...RESULTS, winners: [{ nickname: 'Léa', points: 15 }] });

      expect(part('rank-heading')).toBe('You finished');
      expect(part('final-rank')).toBe('2');
      expect(part('final-points')).toBe('out of 3, with 7 points');
      expect(page().querySelector('[data-your-grade]')).toBeNull();
    });

    it('says "1 point" for a single point', () => {
      receive({ ...RESULTS, yourStanding: { points: 1, rank: 2, playerCount: 3 } });

      expect(part('final-points')).toBe('out of 3, with 1 point');
    });

    it('draws the rank in the Player’s own neon colour', () => {
      receive(RESULTS);

      const circle = page().querySelector('[data-rank-circle]') as HTMLElement;
      expect(circle.style.getPropertyValue('--player-color')).toBe('#FF2E93');
    });

    it('shows the shared rank of Players level with others', () => {
      receive({ ...RESULTS, yourStanding: { points: 3, rank: 3, playerCount: 4 } });

      expect(part('final-rank')).toBe('3');
    });

    it('shows the winner and their points', () => {
      receive({ ...RESULTS, winners: [{ nickname: 'Léa', points: 15 }] });

      expect(part('winner-label')).toBe('Winner');
      expect(part('winners')).toBe('Léa, 15 points');
    });

    it.each([
      [['Léa', 'Sam'], 'Léa and Sam, 15 points'],
      [['Léa', 'Sam', 'Noor'], 'Léa, Sam and Noor, 15 points'],
    ])('lists every Player sharing rank 1 as the Winners: %j', (nicknames, expected) => {
      receive({
        ...RESULTS,
        winners: nicknames.map((nickname) => ({ nickname, points: 15 })),
      });

      expect(part('winner-label')).toBe('Winners');
      expect(part('winners')).toBe(expected);
    });

    it('cheers a Player who won, with no Winner card', () => {
      receive({
        ...RESULTS,
        yourStanding: { points: 9, rank: 1, playerCount: 3 },
        winners: [{ nickname: 'Alice', points: 9 }],
      });

      expect(part('rank-heading')).toBe('You won!');
      expect(part('final-rank')).toBe('1');
      expect(winnerCard()).toBeNull();
    });

    it('shows a Player tied at rank 1 the others they are tied with', () => {
      receive({
        ...RESULTS,
        yourStanding: { points: 9, rank: 1, playerCount: 3 },
        winners: [
          { nickname: 'Sam', points: 9 },
          { nickname: 'Alice', points: 9 },
        ],
      });

      expect(part('rank-heading')).toBe('You won!');
      expect(part('winner-label')).toBe('Tied with');
      expect(part('winners')).toBe('Sam, 9 points');
    });

    it('thanks the Player, and keeps the keep-screen-on tip', () => {
      receive(RESULTS);

      expect(text()).toContain('Thanks for playing. The Host can start a new Session.');
      expect(text()).toContain('Keep your screen on so you stay in the Session.');
    });

    it('shows their avatar and Nickname, with no points, heading, phase or "Joined as" in sight', () => {
      receive(RESULTS);

      expect(words(page().querySelector('bs-phone-header [data-you]'))).toBe('Alice');
      expect(page().querySelector('[data-player-avatar]')?.textContent).toBe('A');
      expect(page().querySelector('h1')?.classList).toContain('visually-hidden');
      expect(page().querySelector('[data-phase]')?.classList).toContain('visually-hidden');
      expect(text()).not.toContain('Joined as');
    });

    it('lets confetti fall behind the screen, hidden from assistive technology', () => {
      receive(RESULTS);

      const confetti = page().querySelector('[data-confetti]') as HTMLElement;
      expect(confetti.getAttribute('aria-hidden')).toBe('true');
      expect(confetti.children.length).toBe(18);
    });

    it('lands a Player who finds their rank on the same screen', async () => {
      receive({ ...RESULTS, you: null, yourStanding: null });
      socket.nextAck({ ok: true });

      join('Alice');
      await settle();
      receive({ ...RESULTS, winners: [{ nickname: 'Léa', points: 15 }] });

      expect(part('rank-heading')).toBe('You finished');
      expect(part('final-points')).toBe('out of 3, with 7 points');
    });

    it('tells a Controller with no Player that the Session has ended, and offers to find their rank', () => {
      receive({ ...RESULTS, you: null, yourStanding: null });

      expect(text()).toContain('This Session has ended.');
      expect(page().querySelector('input[name="nickname"]')).not.toBeNull();
      expect(page().querySelector('button[type="submit"]')?.textContent?.trim()).toBe(
        'Find my rank',
      );
    });

    it('offers to rejoin as the offline Player whose Nickname is typed, to show their final rank', async () => {
      receive({ ...RESULTS, you: null, yourStanding: null });
      socket.nextAck({
        ok: false,
        error: 'That Nickname belongs to a Player who is offline.',
        rejoinAs: 'Alice',
      });

      join('alice');
      await settle();

      expect(socket.sent).toContainEqual({ type: 'joinSession', nickname: 'alice' });
      expect(alert()).toBe('Rejoin as Alice?');
    });
  });

  describe('when an offline Player holds the Nickname', () => {
    const button = (label: string) =>
      [...page().querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
      ) as HTMLButtonElement | undefined;

    async function offered() {
      receive(JOINING);
      socket.nextAck({
        ok: false,
        error: 'That Nickname belongs to a Player who is offline.',
        rejoinAs: 'Alice',
      });
      join('alice');
      await settle();
    }

    it('offers to rejoin as that Player', async () => {
      await offered();

      expect(alert()).toBe('Rejoin as Alice?');
      expect(button('Rejoin')).toBeDefined();
    });

    it('sends a rejoinSession command with the Player’s Nickname on the Player’s tap', async () => {
      await offered();

      button('Rejoin')!.click();
      await settle();

      expect(socket.sent.at(-1)).toEqual({ type: 'rejoinSession', nickname: 'Alice' });
      expect(button('Rejoin')).toBeUndefined();
    });

    it('shows the refusal when the server refuses the rejoin', async () => {
      await offered();
      socket.nextAck({ ok: false, error: 'That Nickname is taken.' });

      button('Rejoin')!.click();
      await settle();

      expect(alert()).toBe('That Nickname is taken.');
      expect(button('Rejoin')).toBeUndefined();
    });

    it('drops the offer once the Player edits the Nickname', async () => {
      await offered();

      const input = page().querySelector('input[name="nickname"]') as HTMLInputElement;
      input.value = 'Alicia';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(button('Rejoin')).toBeUndefined();
    });
  });

  describe('when the Player rejoined from another phone', () => {
    beforeEach(() => {
      localStorage.setItem(PLAYER_TOKEN_KEY, 'tok-old');
      open();
      socket.emit(PLAYER_REJOINED_EVENT, undefined);
      receive(JOINING);
    });

    it('says so, forgets the token and offers the join screen', () => {
      expect(alert()).toBe('Rejoined on another phone.');
      expect(localStorage.getItem(PLAYER_TOKEN_KEY)).toBeNull();
      expect(page().querySelector('input[name="nickname"]')).not.toBeNull();
    });

    it('stops saying so once the Player joins again', () => {
      receive({
        ...JOINING,
        you: { nickname: 'Alice', token: 'tok-new', color: '#FF2E93', points: 0 },
      });

      expect(alert()).toBeUndefined();
    });
  });

  describe('when the Host removes the Player', () => {
    const JOINED: PlayerSnapshot = {
      ...JOINING,
      you: { nickname: 'Alice', token: 'tok-1', color: '#FF2E93', points: 0 },
    };

    function removed() {
      receive(JOINED);
      socket.emit(PLAYER_REMOVED_EVENT, undefined);
      receive(JOINING);
    }

    it('says so, forgets the token and offers no Nickname field yet', () => {
      removed();

      expect(alert()).toBe('Removed by the Host');
      expect(localStorage.getItem(PLAYER_TOKEN_KEY)).toBeNull();
      expect(page().querySelector('input[name="nickname"]')).toBeNull();
    });

    it('goes back to the join screen on the Player’s tap', () => {
      removed();

      (
        [...page().querySelectorAll('button')].find((button) =>
          button.textContent?.includes('Back to the join screen'),
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();

      expect(alert()).toBeUndefined();
      expect(page().querySelector('input[name="nickname"]')).not.toBeNull();
    });
  });

  describe('when the server no longer knows the stored token', () => {
    beforeEach(() => {
      localStorage.setItem(PLAYER_TOKEN_KEY, 'tok-from-an-old-session');
      open();
      socket.emit(PLAYER_TOKEN_REJECTED_EVENT, undefined);
    });

    it('says the Session ended, forgets the token and offers the join screen', () => {
      receive(JOINING);

      expect(alert()).toBe('This game has ended. Join the new one.');
      expect(localStorage.getItem(PLAYER_TOKEN_KEY)).toBeNull();
      expect(page().querySelector('input[name="nickname"]')).not.toBeNull();
    });

    it('says the Session ended even while the new one is not open yet', () => {
      receive(SETUP);

      expect(alert()).toBe('This game has ended. Join the new one.');
      expect(text()).toContain('not open yet');
    });

    it('stops saying so once the Player joins the new Session', () => {
      receive(JOINING);
      receive({
        ...JOINING,
        you: { nickname: 'Alice', token: 'tok-new', color: '#FF2E93', points: 0 },
      });

      expect(alert()).toBeUndefined();
      expect(words(page().querySelector('h1'))).toBe('Alice');
    });
  });
});
