import type { BoardSnapshot } from '@blindspot/shared';
import { raceCards } from './race-view';

/** A Board snapshot mid-Round: Alice sent her Title at 4.2 s and passed her Artist; Bob, offline, has sent nothing. */
const RACING: BoardSnapshot = {
  phase: 'round',
  serverNow: 10_000,
  joinUrl: 'http://192.168.1.5:8888/play',
  players: [
    { nickname: 'Alice', color: '#FF2E93', online: true },
    { nickname: 'bob', color: '#1FE5FF', online: false },
  ],
  round: { number: 1, roundEndsAt: 31_000 },
  progress: { roundCount: 6, waitedFor: 2, done: 1 },
  race: [
    {
      nickname: 'Alice',
      color: '#FF2E93',
      online: true,
      marks: {
        title: { status: 'sent', elapsedMs: 4_200 },
        artist: { status: 'passed', elapsedMs: 12_750 },
      },
    },
    { nickname: 'bob', color: '#1FE5FF', online: false, marks: { title: null, artist: null } },
  ],
  reveal: null,
  standings: null,
  revealedGuesses: null,
};

describe('raceCards', () => {
  it('gives each Player a card with a Title and an Artist mark, timed from when the Round opened', () => {
    expect(raceCards(RACING)).toEqual([
      {
        nickname: 'Alice',
        color: '#FF2E93',
        online: true,
        done: true,
        marks: [
          { field: 'title', status: 'sent', time: '4.2 s', label: 'Title sent in 4.2 s' },
          { field: 'artist', status: 'passed', time: '12.7 s', label: 'Artist passed in 12.7 s' },
        ],
      },
      {
        nickname: 'bob',
        color: '#1FE5FF',
        online: false,
        done: false,
        marks: [
          { field: 'title', status: 'open', time: null, label: 'Title not sent yet' },
          { field: 'artist', status: 'open', time: null, label: 'Artist not sent yet' },
        ],
      },
    ]);
  });

  it.each<[string, number, string]>([
    // [case, elapsed ms, shown]
    ['the first instant of the Round', 0, '0.0 s'],
    ['a time cut to the tenth below, never rounded up', 4_299, '4.2 s'],
    ['a whole number of seconds', 30_000, '30.0 s'],
  ])('shows %s', (_, elapsedMs, shown) => {
    const cards = raceCards({
      ...RACING,
      race: [
        {
          nickname: 'Alice',
          color: '#FF2E93',
          online: true,
          marks: { title: { status: 'sent', elapsedMs }, artist: null },
        },
      ],
    });

    expect(cards[0].marks[0].time).toBe(shown);
  });

  it('counts a Player done only once both fields are sent or passed', () => {
    const cards = raceCards({
      ...RACING,
      race: [
        {
          nickname: 'Alice',
          color: '#FF2E93',
          online: true,
          marks: { title: { status: 'sent', elapsedMs: 4_200 }, artist: null },
        },
      ],
    });

    expect(cards[0].done).toBe(false);
  });

  it('has no cards outside a Round', () => {
    expect(raceCards({ ...RACING, phase: 'reveal', race: null })).toEqual([]);
    expect(raceCards(undefined)).toEqual([]);
  });
});
