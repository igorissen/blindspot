import type { ThemeTracks } from '@blindspot/shared';
import { describe, expect, it } from 'vitest';
import {
  decide,
  initialSession,
  type SessionCommand,
  type SessionState,
} from '../../src/session/core/session.js';
import { type SnapshotContext, snapshotFor } from '../../src/session/core/snapshots.js';
import type { LoadedPlaylist } from '../../src/music/music-source.js';

/** Each Theme's Spotify tracks, as issue #145 lists them. */
const LOBBY = ['3UYFcnk2IfDoD7YA1gU6vq', '5kmBGrOWVeqlbnDOTeev1e'];
const REVEAL = ['5cZHn5iro8TInpLo0UyILQ', '4rzbJ7AsP324TgCv9JgWPV', '6jKPJTiG8uwMjI9A9AoQAd'];
const RESULTS = ['7xihPsJw5S5QLsOOHToVDF', '5M44nE6PgwdYcLwj91WPtY'];

/** The snapshot context, with the music source listing the Spotify Theme tracks. */
const CONTEXT: SnapshotContext = {
  now: 0,
  signIn: { status: 'notNeeded' },
  joinUrl: 'http://192.168.1.5:8888/play',
  themeTracks: { lobby: LOBBY, reveal: REVEAL, results: RESULTS },
};

const ONE: LoadedPlaylist = {
  id: 'one',
  name: 'One',
  items: [
    {
      kind: 'track',
      playable: true,
      track: { id: 't1', title: 'T1', artists: ['A'], durationMs: 200_000, coverUrl: null },
    },
  ],
};

/** Runs `commands` from `state`, one second apart. */
function after(state: SessionState, ...commands: SessionCommand[]): SessionState {
  return commands.reduce(
    (current, command, index) => decide(current, command, 1_000 * (index + 1)).state,
    state,
  );
}

/** A Session of one Round and one Player, from Setup to its Results. */
function toResults(state: SessionState): SessionState {
  return after(
    state,
    { type: 'pickPlaylist', playlistId: 'one' },
    { type: 'playlistLoaded', reference: 'one', playlist: ONE },
    { type: 'startSession' },
    { type: 'joinSession', nickname: 'Alice', token: 'tok-1' },
    { type: 'startRound' },
    { type: 'trackPlaying', round: 1, trackId: 't1' },
    { type: 'endRound' },
    { type: 'showResults' },
  );
}

const themeTracks = (state: SessionState): ThemeTracks =>
  snapshotFor(state, 'host', CONTEXT).themeTracks;

describe('the Themes', () => {
  it('picks each Theme’s track from the music source’s own list when the Session is created', () => {
    const picked = themeTracks(initialSession(42));

    expect(LOBBY).toContain(picked.lobby);
    expect(REVEAL).toContain(picked.reveal);
    expect(RESULTS).toContain(picked.results);
  });

  it('picks every track of each list, at random from one Session to the next', () => {
    const picks = Array.from({ length: 60 }, (_, seed) => themeTracks(initialSession(seed)));

    expect(new Set(picks.map(({ lobby }) => lobby))).toEqual(new Set(LOBBY));
    expect(new Set(picks.map(({ reveal }) => reveal))).toEqual(new Set(REVEAL));
    expect(new Set(picks.map(({ results }) => results))).toEqual(new Set(RESULTS));
  });

  it('keeps the same tracks for the whole Session, Back to Setup included', () => {
    const created = initialSession(7);
    const backAndForth = after(
      created,
      { type: 'pickPlaylist', playlistId: 'one' },
      { type: 'playlistLoaded', reference: 'one', playlist: ONE },
      { type: 'startSession' },
      { type: 'backToSetup' },
      { type: 'startSession' },
    );

    expect(themeTracks(backAndForth)).toEqual(themeTracks(created));
    expect(themeTracks(toResults(created))).toEqual(themeTracks(created));
  });

  it('picks again for a New Session', () => {
    const sessions = Array.from({ length: 20 }, (_, seed) => {
      const results = toResults(initialSession(seed));
      return [themeTracks(results), themeTracks(after(results, { type: 'newSession' }))];
    });

    expect(sessions.some(([before, next]) => before.reveal !== next.reveal)).toBe(true);
  });

  it('never tells the Board or a Player Controller which tracks the Themes play', () => {
    const state = toResults(initialSession(42));
    const picked = Object.values(themeTracks(state));

    for (const snapshot of [
      snapshotFor(state, 'board', CONTEXT),
      snapshotFor(state, 'play', CONTEXT, 'tok-1'),
    ]) {
      for (const trackId of picked) expect(JSON.stringify(snapshot)).not.toContain(trackId);
    }
  });
});
