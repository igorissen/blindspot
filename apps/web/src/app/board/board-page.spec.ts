import {
  type BoardNamedGuesses,
  type BoardSnapshot,
  type BoardStanding,
  type Grade,
  type PlayerColor,
  type PlayerJudgements,
  DISPLAY_CLOSED_EVENT,
  PLAYER_COLORS,
  SNAPSHOT_EVENT,
} from '@blindspot/shared';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { type FakeSessionSocket, fakeSessionSockets } from '../session/fake-session-socket';
import { FakeWakeLock, settleWakeLock as settle } from '../session/fake-wake-lock';
import { SCREEN_WAKE_LOCK } from '../session/screen-wake-lock';
import { SESSION_SOCKET_FACTORY } from '../session/session-socket';
import { words } from '../session/words';
import BoardPage from './board-page';

/** A Board snapshot in Setup, before Players can join. */
const SETUP: BoardSnapshot = {
  phase: 'setup',
  serverNow: 0,
  joinUrl: 'http://192.168.1.5:8888/play',
  players: [],
  round: null,
  race: null,
  counts: null,
  reveal: null,
  revealedGuesses: null,
  standings: null,
};

/** A Board snapshot in Joining with no Players yet, as the server would send it. */
const JOINING: BoardSnapshot = { ...SETUP, phase: 'joining' };

/** A Board snapshot in Joining with two Players who joined. */
const WITH_PLAYERS: BoardSnapshot = {
  ...JOINING,
  players: [
    { nickname: 'Alice', color: '#FF2E93', online: true },
    { nickname: 'Bob Marley', color: '#1FE5FF', online: true },
  ],
};

/**
 * How long a spec waits for the QR code: generating it takes over a second on a slow CI runner
 * with coverage, past `vi.waitFor`'s default.
 */
const QR_CODE_TIMEOUT_MS = 5_000;

describe('the Board', () => {
  let fixture: ComponentFixture<BoardPage>;
  let socket: FakeSessionSocket;
  let sockets: ReturnType<typeof fakeSessionSockets>;
  let wakeLock: FakeWakeLock;

  beforeEach(() => {
    sockets = fakeSessionSockets();
    wakeLock = new FakeWakeLock();
    TestBed.configureTestingModule({
      providers: [
        { provide: SESSION_SOCKET_FACTORY, useValue: sockets.factory },
        { provide: SCREEN_WAKE_LOCK, useValue: wakeLock },
      ],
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

  describe('the Screen Wake Lock', () => {
    it('keeps the TV awake while the Board is open, and again once it is back in view', async () => {
      await settle();
      expect(wakeLock.held).toBe(1);

      wakeLock.hidePage();
      wakeLock.showPage();
      await settle();

      expect(wakeLock.held).toBe(1);
    });

    it('lets the lock go once the Board closes', async () => {
      await settle();

      fixture.destroy();
      await settle();

      expect(wakeLock.held).toBe(0);
    });
  });

  it('shows the phase it receives', () => {
    emit(SNAPSHOT_EVENT, SETUP);

    expect(page().querySelector('[data-phase]')?.textContent).toBe('Setup');
    expect(alert()).toBeUndefined();
  });

  it('says it was opened in another tab once another Board takes over', () => {
    emit(SNAPSHOT_EVENT, SETUP);

    emit(DISPLAY_CLOSED_EVENT, { reason: 'takenOver' });

    expect(alert()).toBe('Opened in another tab');
    expect(page().querySelector('[data-phase]')).toBeNull();
  });

  it('says it opens only on the laptop when it came from another device', () => {
    emit(DISPLAY_CLOSED_EVENT, { reason: 'notLoopback' });

    expect(alert()).toBe('The Board opens only on the laptop running Blindspot, at 127.0.0.1.');
  });

  const avatars = () => [...page().querySelectorAll<HTMLElement>('[data-player-avatar]')];
  const players = () => [...page().querySelectorAll<HTMLElement>('[aria-label="Players"] li')];

  it('shows no QR code in Setup, while Players can’t join yet', () => {
    emit(SNAPSHOT_EVENT, SETUP);

    expect(page().querySelector('[data-join-qr]')).toBeNull();
    expect(page().textContent).not.toContain('Scan to join');
  });

  describe('the Joining phase', () => {
    it('shows the join URL as a QR code and as text to type', async () => {
      emit(SNAPSHOT_EVENT, JOINING);

      await vi.waitFor(
        () => {
          fixture.detectChanges();
          expect(page().querySelector('[data-join-qr] img')).not.toBeNull();
        },
        { timeout: QR_CODE_TIMEOUT_MS },
      );
      expect(page().textContent).toContain('Scan to join');
      expect(page().querySelector('[data-join-url]')?.textContent).toBe('192.168.1.5:8888/play');
    });

    it('shows each joined Player with their nickname and an avatar in their neon color', () => {
      emit(SNAPSHOT_EVENT, WITH_PLAYERS);

      expect(players().map((item) => item.textContent?.trim())).toEqual(['AAlice', 'BBob Marley']);
      expect(avatars().map((avatar) => avatar.textContent?.trim())).toEqual(['A', 'B']);
      expect(avatars().map((avatar) => avatar.style.getPropertyValue('--avatar-color'))).toEqual([
        '#FF2E93',
        '#1FE5FF',
      ]);
      expect(page().textContent).toContain('2 Players in');
    });

    it('shows all 12 Players when the Session is full', () => {
      const full = PLAYER_COLORS.map((color, index) => ({
        nickname: `Player ${index + 1}`,
        color,
        online: true,
      }));

      emit(SNAPSHOT_EVENT, { ...JOINING, players: full });

      expect(players()).toHaveLength(12);
      expect(page().textContent).toContain('12 Players in');
    });

    it('dims the card of a Player whose phone is offline, and says so to a screen reader', () => {
      emit(SNAPSHOT_EVENT, {
        ...WITH_PLAYERS,
        players: [WITH_PLAYERS.players[0], { ...WITH_PLAYERS.players[1], online: false }],
      });

      expect(players().map((item) => item.hasAttribute('data-offline'))).toEqual([false, true]);
      expect(words(players()[1])).toContain('offline');
      expect(words(players()[0])).not.toContain('offline');
    });

    it('says no Players have joined yet', () => {
      emit(SNAPSHOT_EVENT, JOINING);

      expect(players()).toHaveLength(0);
      expect(page().textContent).toContain('No Players yet');
    });

    it('keeps an avatar on the beat it started on when later snapshots arrive', () => {
      vi.spyOn(Date, 'now').mockReturnValue(10_000);
      emit(SNAPSHOT_EVENT, { ...WITH_PLAYERS, serverNow: 10_200 });
      const delay = avatars()[0].style.animationDelay;

      vi.spyOn(Date, 'now').mockReturnValue(10_700);
      emit(SNAPSHOT_EVENT, {
        ...WITH_PLAYERS,
        serverNow: 10_900,
        players: [...WITH_PLAYERS.players, { nickname: 'Cleo', color: '#FFD23F', online: true }],
      });

      expect(delay).toBe('-200ms');
      expect(avatars()[0].style.animationDelay).toBe(delay);
      expect(avatars()[2].style.animationDelay).toBe('-900ms');
    });
  });

  describe('a Round', () => {
    /** The first Round, 30 s left on the server's clock. */
    const ROUND: BoardSnapshot = {
      ...WITH_PLAYERS,
      phase: 'round',
      serverNow: 1_000,
      round: { number: 1, roundEndsAt: 31_000 },
      counts: { roundCount: 6, waitedFor: 2, done: 0 },
    };
    /** The first Round's Reveal. */
    const REVEALED: BoardSnapshot = {
      ...ROUND,
      phase: 'reveal',
      reveal: { title: 'Midnight Arcade', artists: ['Luna Vega'], coverUrl: null },
    };
    const countdown = () => page().querySelector('[data-countdown]')?.textContent?.trim();

    afterEach(() => vi.useRealTimers());

    it('shows a central countdown to the end of the Round on the server’s clock', () => {
      vi.useFakeTimers({ now: 500_000 });
      fixture = TestBed.createComponent(BoardPage);
      fixture.detectChanges();
      socket = sockets.opened.at(-1)!;
      emit(SNAPSHOT_EVENT, ROUND);
      expect(countdown()).toBe('30');

      vi.advanceTimersByTime(25_000);
      fixture.detectChanges();

      expect(countdown()).toBe('5');
      expect(page().querySelector('[data-join-qr]')).toBeNull();
    });

    it('shows a card per Player marking each field sent or passed, with the time it took', () => {
      emit(SNAPSHOT_EVENT, {
        ...ROUND,
        race: [
          {
            nickname: 'Alice',
            color: '#FF2E93',
            online: true,
            marks: {
              title: { status: 'sent', elapsedMs: 4_200 },
              artist: { status: 'passed', elapsedMs: 9_000 },
            },
          },
          {
            nickname: 'Bob Marley',
            color: '#1FE5FF',
            online: true,
            marks: { title: null, artist: null },
          },
        ],
      });

      const cards = [...page().querySelectorAll('[data-race] li')];
      expect(
        cards.map((card) => [
          card.querySelector('.nickname')?.textContent?.trim(),
          ...[...card.querySelectorAll('[data-mark]')].map((mark) => [
            mark.getAttribute('data-field'),
            mark.getAttribute('data-mark'),
            mark.getAttribute('aria-label'),
            words(mark),
          ]),
        ]),
      ).toEqual([
        [
          'Alice',
          ['title', 'sent', 'Title sent in 4.2 s', 'Title 4.2 s'],
          ['artist', 'passed', 'Artist passed in 9.0 s', 'Artist 9.0 s'],
        ],
        [
          'Bob Marley',
          ['title', 'open', 'Title not sent yet', 'Title'],
          ['artist', 'open', 'Artist not sent yet', 'Artist'],
        ],
      ]);
    });

    it('dims the race card of a Player whose phone is offline', () => {
      const open = { title: null, artist: null };
      emit(SNAPSHOT_EVENT, {
        ...ROUND,
        race: [
          { nickname: 'Alice', color: '#FF2E93', online: true, marks: open },
          { nickname: 'Bob Marley', color: '#1FE5FF', online: false, marks: open },
        ],
      });

      const cards = [...page().querySelectorAll('[data-race] li')];
      expect(cards.map((card) => card.hasAttribute('data-offline'))).toEqual([false, true]);
      expect(words(cards[1])).toContain('offline');
    });

    it('says to get ready while the track starts, before the countdown', () => {
      emit(SNAPSHOT_EVENT, { ...ROUND, round: { number: 1, roundEndsAt: null } });

      expect(page().textContent).toContain('Get ready');
      expect(countdown()).toBeUndefined();
      expect(page().querySelector('[data-phase]')?.textContent).toBe('Round');
    });

    const text = (selector: string) => words(page().querySelector(selector));

    it('heads the Round with its number out of the Session’s Rounds, and how many Players are done', () => {
      emit(SNAPSHOT_EVENT, {
        ...ROUND,
        round: { number: 3, roundEndsAt: 31_000 },
        counts: { roundCount: 6, waitedFor: 6, done: 4 },
      });

      expect(text('[data-round-number]')).toBe('Round 3 of 6');
      expect(text('[data-done-count]')).toBe('4 of 6 are done');
    });

    it('shows the seconds left inside a ring, between seven pink and seven cyan bars', () => {
      emit(SNAPSHOT_EVENT, ROUND);

      expect(text('[data-ring]')).toBe('30 seconds');
      expect(page().querySelectorAll('[data-bars="pink"] .bar')).toHaveLength(7);
      expect(page().querySelectorAll('[data-bars="cyan"] .bar')).toHaveLength(7);
      expect(text('.prompt')).toBe('Type your Guesses on your phone');
    });

    it('turns the seconds left pink at 5 seconds or fewer', () => {
      vi.useFakeTimers({ now: 500_000 });
      fixture = TestBed.createComponent(BoardPage);
      fixture.detectChanges();
      socket = sockets.opened.at(-1)!;
      emit(SNAPSHOT_EVENT, ROUND);
      const urgent = () => page().querySelector('[data-countdown]')?.hasAttribute('data-urgent');
      vi.advanceTimersByTime(24_000);
      fixture.detectChanges();
      expect(countdown()).toBe('6');
      expect(urgent()).toBe(false);

      vi.advanceTimersByTime(1_000);
      fixture.detectChanges();

      expect(countdown()).toBe('5');
      expect(urgent()).toBe(true);
    });

    it('keeps the header, an empty ring and the bars while the track starts', () => {
      emit(SNAPSHOT_EVENT, { ...ROUND, round: { number: 1, roundEndsAt: null } });

      expect(text('[data-round-number]')).toBe('Round 1 of 6');
      expect(text('[data-done-count]')).toBe('0 of 2 are done');
      expect(page().querySelector('[data-ring]')).not.toBeNull();
      expect(text('[data-ring]')).toBe('');
      expect(page().querySelectorAll('[data-bars] .bar')).toHaveLength(14);
      expect(text('.prompt')).toBe('Get ready…');
    });

    it('rings a Player’s card in their color once both fields are sent or passed', () => {
      emit(SNAPSHOT_EVENT, {
        ...ROUND,
        race: [
          {
            nickname: 'Alice',
            color: '#FF2E93',
            online: true,
            marks: {
              title: { status: 'sent', elapsedMs: 4_200 },
              artist: { status: 'passed', elapsedMs: 9_000 },
            },
          },
          {
            nickname: 'Bob Marley',
            color: '#1FE5FF',
            online: true,
            marks: { title: { status: 'sent', elapsedMs: 5_000 }, artist: null },
          },
        ],
      });

      const cards = [...page().querySelectorAll('[data-race] li')];
      expect(cards.map((card) => card.hasAttribute('data-done'))).toEqual([true, false]);
    });

    it('shows the cover, title and every credited artist at the Reveal', () => {
      emit(SNAPSHOT_EVENT, {
        ...ROUND,
        phase: 'reveal',
        reveal: {
          title: 'Midnight Arcade',
          artists: ['The Pixel Hearts', 'Luna Vega'],
          coverUrl: 'https://covers.example/midnight.jpg',
        },
      });

      const reveal = page().querySelector('[data-reveal]');
      expect(reveal?.textContent).toContain('Midnight Arcade');
      expect(reveal?.textContent).toContain('The Pixel Hearts');
      expect(reveal?.textContent).toContain('Luna Vega');
      expect(reveal?.querySelector('img')?.getAttribute('src')).toBe(
        'https://covers.example/midnight.jpg',
      );
      expect(countdown()).toBeUndefined();
    });

    it('shows a small QR code of the join URL at the Reveal, so a late Player can join between Rounds', async () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
      });

      await vi.waitFor(
        () => {
          fixture.detectChanges();
          expect(page().querySelector('[data-join-qr] img')).not.toBeNull();
        },
        { timeout: QR_CODE_TIMEOUT_MS },
      );
      expect(page().querySelector('[data-join-url]')?.textContent).toBe('192.168.1.5:8888/play');
    });

    it('says a voided Round was skipped, with no track, and keeps a small QR code', async () => {
      emit(SNAPSHOT_EVENT, { ...ROUND, phase: 'voided' });

      expect([...page().querySelectorAll('[data-voided] p')].map(words)).toEqual([
        'Round skipped',
        'No points this Round',
      ]);
      expect(page().querySelector('[data-reveal]')).toBeNull();
      expect(page().querySelector('[data-race]')).toBeNull();
      expect(countdown()).toBeUndefined();
      await vi.waitFor(
        () => {
          fixture.detectChanges();
          expect(page().querySelector('[data-join-qr] img')).not.toBeNull();
        },
        { timeout: QR_CODE_TIMEOUT_MS },
      );
    });

    /** One Player's revealed Guesses: both fields sent, judged as given, with the Points won. */
    const revealed = (
      nickname: string,
      color: PlayerColor,
      points: number,
      judgements: PlayerJudgements = { title: 'wrong', artist: 'wrong' },
    ): BoardNamedGuesses => ({
      nickname,
      color,
      guesses: {
        title: { status: 'sent', text: `${nickname} title` },
        artist: { status: 'sent', text: `${nickname} artist` },
      },
      judgements,
      score: { points, grade: points ? 'good' : 'missed' },
      hostCalls: { title: false, artist: false },
    });
    const rows = () => [...page().querySelectorAll('[data-revealed-guesses] > li')];
    const cells = (row: Element, ...selectors: string[]) =>
      selectors.map((selector) => words(row.querySelector(selector)));

    it('lists one row per Player in the Standings order, with their rank, Points won and total', () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
        revealedGuesses: [
          revealed('Alice', '#FF2E93', 0),
          revealed('Bob', '#1FE5FF', 3),
          revealed('Cleo', '#FFD23F', 1),
        ],
        standings: [
          { nickname: 'Cleo', color: '#FFD23F', points: 7, rank: 1, isNew: false },
          { nickname: 'Bob', color: '#1FE5FF', points: 5, rank: 2, isNew: false },
          { nickname: 'Alice', color: '#FF2E93', points: 2, rank: 3, isNew: false },
        ],
      });

      expect(
        rows().map((row) =>
          cells(row, '[data-rank]', '.nickname', '[data-points]', '[data-total]'),
        ),
      ).toEqual([
        ['1', 'Cleo', '+1', '7'],
        ['2', 'Bob', '+3', '5'],
        ['3', 'Alice', '+0', '2'],
      ]);
      expect(page().querySelector('[data-standings]')).toBeNull();
    });

    it('gives Players with as many Points the same rank, in join order', () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
        revealedGuesses: [
          revealed('Alice', '#FF2E93', 1),
          revealed('Bob', '#1FE5FF', 1),
          revealed('Cleo', '#FFD23F', 0),
        ],
        standings: [
          { nickname: 'Alice', color: '#FF2E93', points: 4, rank: 1, isNew: false },
          { nickname: 'Bob', color: '#1FE5FF', points: 4, rank: 1, isNew: false },
          { nickname: 'Cleo', color: '#FFD23F', points: 2, rank: 3, isNew: false },
        ],
      });

      expect(rows().map((row) => cells(row, '[data-rank]', '.nickname', '[data-total]'))).toEqual([
        ['1', 'Alice', '4'],
        ['1', 'Bob', '4'],
        ['3', 'Cleo', '2'],
      ]);
    });

    /** A Reveal with `count` Players, all on 0 Points. */
    const revealWith = (count: number): BoardSnapshot => {
      const everyone = PLAYER_COLORS.slice(0, count).map((color, index) => ({
        nickname: `Player ${index + 1}`,
        color,
      }));
      return {
        ...REVEALED,
        revealedGuesses: everyone.map(({ nickname, color }) => revealed(nickname, color, 0)),
        standings: everyone.map(({ nickname, color }) => ({
          nickname,
          color,
          points: 0,
          rank: 1,
          isNew: false,
        })),
      };
    };
    const layout = () => page().querySelector('.revealed')?.getAttribute('data-layout');

    it('keeps the large cover above the rows with up to 6 Players', () => {
      emit(SNAPSHOT_EVENT, revealWith(6));

      expect(layout()).toBe('roomy');
      expect(rows()).toHaveLength(6);
    });

    it('shrinks the track to a header strip with 7 Players or more, and lists all 12', () => {
      emit(SNAPSHOT_EVENT, revealWith(7));
      expect(layout()).toBe('compact');

      emit(SNAPSHOT_EVENT, revealWith(12));
      expect(layout()).toBe('compact');
      expect(rows()).toHaveLength(12);
    });

    /** A Player who played the Round with the given Grade. */
    const graded = (nickname: string, color: PlayerColor, grade: Grade): BoardNamedGuesses => ({
      ...revealed(nickname, color, 0),
      score: { points: 0, grade },
    });
    const standing = (nickname: string, color: PlayerColor, isNew = false): BoardStanding => ({
      nickname,
      color,
      points: 0,
      rank: 1,
      isNew,
    });
    const badge = (row: Element) => row.querySelector('[data-grade-slot] [data-grade]');

    it('shows each Player’s Grade for the Round as a badge in their row, styled by its Grade', () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
        revealedGuesses: [
          graded('Alice', '#FF2E93', 'perfect'),
          graded('Bob', '#1FE5FF', 'great'),
          graded('Cleo', '#FFD23F', 'good'),
          graded('Dan', '#2BFFB0', 'missed'),
        ],
        standings: [
          standing('Alice', '#FF2E93'),
          standing('Bob', '#1FE5FF'),
          standing('Cleo', '#FFD23F'),
          standing('Dan', '#2BFFB0'),
        ],
      });

      expect(
        rows().map((row) => [words(row.querySelector('.nickname')), words(badge(row))]),
      ).toEqual([
        ['Alice', 'Perfect'],
        ['Bob', 'Great'],
        ['Cleo', 'Good'],
        ['Dan', 'Missed'],
      ]);
      expect(rows().map((row) => badge(row)?.getAttribute('data-grade'))).toEqual([
        'perfect',
        'great',
        'good',
        'missed',
      ]);
    });

    it('shows no badge for a Player who joined during the Round, and keeps the rest of their row', () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
        revealedGuesses: [graded('Alice', '#FF2E93', 'great')],
        standings: [standing('Alice', '#FF2E93'), standing('Cleo', '#FFD23F', true)],
      });

      const late = rows()[1];
      expect(late.querySelector('[data-grade-slot]')).not.toBeNull();
      expect(badge(late)).toBeNull();
      expect(
        cells(late, '[data-rank]', '.nickname', '[data-new]', '[data-points]', '[data-total]'),
      ).toEqual(['1', 'Cleo', 'New', '', '0']);
      expect(late.querySelectorAll('[data-field]')).toHaveLength(2);
    });

    it('tags a Player who has played no Round yet New, and gives them a row with no Guesses', () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
        revealedGuesses: [revealed('Alice', '#FF2E93', 3)],
        standings: [
          { nickname: 'Alice', color: '#FF2E93', points: 3, rank: 1, isNew: false },
          { nickname: 'Cleo', color: '#FFD23F', points: 0, rank: 2, isNew: true },
        ],
      });

      expect(
        rows().map((row) =>
          cells(
            row,
            '.nickname',
            '[data-new]',
            '[data-field="title"]',
            '[data-points]',
            '[data-total]',
          ),
        ),
      ).toEqual([
        ['Alice', undefined, 'Title: Alice title✗', '+3', '3'],
        ['Cleo', 'New', '', '', '0'],
      ]);
    });

    it('tags each Guess the Host overruled “Host call”', () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
        revealedGuesses: [
          {
            nickname: 'Alice',
            color: '#FF2E93',
            guesses: { title: { status: 'sent', text: 'Midnite' }, artist: { status: 'passed' } },
            judgements: { title: 'right', artist: 'passed' },
            score: { points: 3, grade: 'great' },
            hostCalls: { title: true, artist: false },
          },
        ],
        standings: [{ nickname: 'Alice', color: '#FF2E93', points: 3, rank: 1, isNew: false }],
      });

      expect(
        [...page().querySelectorAll('[data-revealed-guesses] [data-host-call]')].map((tag) => [
          tag.closest('.guess')?.getAttribute('data-field'),
          tag.textContent?.trim(),
        ]),
      ).toEqual([['title', 'Host call']]);
    });

    it('lists every Player’s Guesses at the Reveal, each marked right, wrong or passed, in their neon color, Title in pink and Artist in cyan', () => {
      emit(SNAPSHOT_EVENT, {
        ...REVEALED,
        revealedGuesses: [
          {
            nickname: 'Alice',
            color: '#FF2E93',
            guesses: { title: { status: 'sent', text: 'Midnight' }, artist: { status: 'passed' } },
            judgements: { title: 'wrong', artist: 'passed' },
            score: { points: 0, grade: 'missed' },
            hostCalls: { title: false, artist: false },
          },
          {
            nickname: 'Bob Marley',
            color: '#1FE5FF',
            guesses: { title: null, artist: { status: 'sent', text: 'Luna' } },
            judgements: { title: 'passed', artist: 'right' },
            score: { points: 3, grade: 'great' },
            hostCalls: { title: false, artist: false },
          },
        ],
        standings: [
          { nickname: 'Bob Marley', color: '#1FE5FF', points: 3, rank: 1, isNew: false },
          { nickname: 'Alice', color: '#FF2E93', points: 0, rank: 2, isNew: false },
        ],
      });

      const rows = [...page().querySelectorAll('[data-revealed-guesses] > li')];
      expect(
        rows.map((row) =>
          cells(row, '.nickname', '.guess[data-field="title"]', '.guess[data-field="artist"]'),
        ),
      ).toEqual([
        ['Bob Marley', 'Title: —–', 'Artist: Luna✓'],
        ['Alice', 'Title: Midnight✗', 'Artist: Passed–'],
      ]);
      expect(
        rows.map((row) =>
          [...row.querySelectorAll('[data-judgement]')].map((mark) => [
            mark.getAttribute('data-judgement'),
            mark.getAttribute('aria-label'),
          ]),
        ),
      ).toEqual([
        [
          ['passed', 'Passed'],
          ['right', 'Right'],
        ],
        [
          ['wrong', 'Wrong'],
          ['passed', 'Passed'],
        ],
      ]);
      expect(
        rows.map((row) =>
          (row.querySelector('[data-player-avatar]') as HTMLElement).style.getPropertyValue(
            '--avatar-color',
          ),
        ),
      ).toEqual(['#1FE5FF', '#FF2E93']);
    });
  });

  describe('the Results', () => {
    const color = (index: number) => PLAYER_COLORS[index];
    /** Five Players: Bob and Alice share rank 1, so no one is 2nd; Dave is fifth. */
    const RESULTS: BoardSnapshot = {
      ...SETUP,
      phase: 'results',
      standings: [
        { nickname: 'Bob', color: color(1), points: 9, rank: 1, isNew: false },
        { nickname: 'Alice', color: color(0), points: 9, rank: 1, isNew: false },
        { nickname: 'Carol', color: color(2), points: 4, rank: 3, isNew: false },
        { nickname: 'Erin', color: color(4), points: 1, rank: 4, isNew: false },
        { nickname: 'Dave', color: color(3), points: 0, rank: 5, isNew: true },
      ],
    };

    it('names the Players who share rank 1 in the heading', () => {
      emit(SNAPSHOT_EVENT, RESULTS);

      expect(words(page().querySelector('h2'))).toBe('Bob and Alice win');
    });

    it('names the one winner in the heading', () => {
      emit(SNAPSHOT_EVENT, {
        ...RESULTS,
        standings: [
          { nickname: 'Léa', color: color(0), points: 15, rank: 1, isNew: false },
          { nickname: 'Sam', color: color(1), points: 1, rank: 2, isNew: false },
        ],
      });

      expect(words(page().querySelector('h2'))).toBe('Léa wins');
    });

    it('shows a podium of the first three ranks, Players sharing a rank on the same step', () => {
      emit(SNAPSHOT_EVENT, RESULTS);

      const steps = [...page().querySelectorAll('[data-podium] [data-rank]')];
      expect(
        steps.map((step) => [
          step.getAttribute('data-rank'),
          [...step.querySelectorAll('.nickname')].map((name) => words(name)),
          words(step.querySelector('[data-step-points]')),
          words(step.querySelector('[data-step-block]')),
        ]),
      ).toEqual([
        ['1', ['Bob', 'Alice'], '9 points', '1'],
        ['3', ['Carol'], '4 points', '3'],
      ]);
    });

    it('says "1 point" on a step whose Players have one point', () => {
      emit(SNAPSHOT_EVENT, {
        ...RESULTS,
        standings: [{ nickname: 'Léa', color: color(0), points: 1, rank: 1, isNew: false }],
      });

      expect(words(page().querySelector('[data-step-points]'))).toBe('1 point');
    });

    it('lists everyone below the podium in a strip, with their rank, Nickname and points', () => {
      emit(SNAPSHOT_EVENT, RESULTS);

      const rest = [...page().querySelectorAll('[data-rest] li')];
      expect(
        rest.map((line) =>
          ['.rank', '.nickname', '.total'].map((part) => words(line.querySelector(part))),
        ),
      ).toEqual([
        ['4', 'Erin', '1 point'],
        ['5', 'Dave', '0 points'],
      ]);
      expect(page().querySelectorAll('[data-rest] .avatar')).toHaveLength(0);
    });

    it('shows no strip when no Player ranks below 3rd', () => {
      emit(SNAPSHOT_EVENT, { ...RESULTS, standings: RESULTS.standings!.slice(0, 3) });

      expect(page().querySelector('[data-rest]')).toBeNull();
    });

    it('adds spinning rays and falling confetti over the stage backdrop, hidden from screen readers', () => {
      emit(SNAPSHOT_EVENT, RESULTS);

      expect(page().querySelectorAll('.beam')).toHaveLength(2);
      expect(page().querySelector('.floor')).not.toBeNull();
      const rays = page().querySelector('[data-rays]');
      const confetti = page().querySelector('[data-confetti]');
      expect(rays?.getAttribute('aria-hidden')).toBe('true');
      expect(confetti?.getAttribute('aria-hidden')).toBe('true');
      expect(confetti?.children).toHaveLength(48);
    });

    it('stands each Player on the podium in their neon color', () => {
      emit(SNAPSHOT_EVENT, RESULTS);

      expect(
        [...page().querySelectorAll('[data-podium] [data-player-avatar]')].map((avatar) =>
          (avatar as HTMLElement).style.getPropertyValue('--avatar-color'),
        ),
      ).toEqual([color(1), color(0), color(2)]);
    });

    it('shows no track, Guesses nor QR code at the Results', () => {
      emit(SNAPSHOT_EVENT, RESULTS);

      expect(page().querySelector('[data-reveal]')).toBeNull();
      expect(page().querySelector('[data-revealed-guesses]')).toBeNull();
      expect(page().querySelector('[data-join-qr]')).toBeNull();
    });
  });
});
