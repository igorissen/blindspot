import {
  type Guess,
  type GuessField,
  GUESS_FIELDS,
  type Judgement,
  normalize,
  type PlayerJudgements,
  type PlayerToken,
} from '@blindspot/shared';
import type { Track } from '../../music/music-source.js';
import type { Round } from './session.js';

/**
 * How a Guess for `field` is judged against `track` at the Reveal (#42), as plain strings (ADR
 * 0001): right when it matches the title, or any one credited artist, after Guess normalization.
 * A title and a Guess of it are each compared both in full and stripped of brackets, suffixes and
 * a "feat." credit to one of its artists.
 * An answer form that normalization empties, such as the artist "!!!", is matched instead through
 * its fallback form, exactly, with no typos (#81). No Guess counts as passed.
 */
export function judge(field: GuessField, guess: Guess | null, track: Track): Judgement {
  if (!guess || guess.status === 'passed') return 'passed';
  const credits = field === 'title' ? creditNames(track.artists) : [];
  const [answers, guesses] =
    field === 'title'
      ? [titleForms(track.title, credits), titleForms(guess.text, credits)]
      : [track.artists.map(matchForm), [matchForm(guess.text)]];
  return answers.some((answer) => guesses.some((form) => matches(form, answer)))
    ? 'right'
    : 'wrong';
}

/** One form of an answer, or of a Guess of it: normalized, and as its fallback form. */
interface MatchForm {
  normalized: string;
  fallback: string;
}

function matchForm(text: string): MatchForm {
  return { normalized: normalize(text), fallback: fallback(text) };
}

/**
 * The form an answer is matched through when normalization empties it: lowercased, without the
 * brackets `(`, `)`, `[` and `]`, and with whitespace collapsed and trimmed, so "(!!!)" is "!!!".
 */
function fallback(text: string): string {
  return text
    .toLowerCase()
    .replace(/[()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether a form of a Guess matches one of `answer`: within its allowed typos, or exactly through its fallback form. */
function matches(guess: MatchForm, answer: MatchForm): boolean {
  if (answer.normalized === '') return guess.fallback !== '' && guess.fallback === answer.fallback;
  return (
    guess.normalized !== '' &&
    editDistance(guess.normalized, answer.normalized) <= allowedEdits(answer.normalized)
  );
}

/** The typos a Guess may make against `answer`, by its length: 0 up to 3 characters, 1 up to 8, 2 above. */
function allowedEdits(answer: string): number {
  const { length } = [...answer];
  if (length <= 3) return 0;
  return length <= 8 ? 1 : 2;
}

/**
 * How many single-character insertions, deletions, substitutions or swaps of two neighbours turn
 * `from` into `to` (optimal string alignment distance): "Jdue" is one typo away from "Jude".
 */
function editDistance(from: string, to: string): number {
  const a = [...from];
  const b = [...to];
  const distance = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      distance[i][j] = Math.min(
        distance[i - 1][j] + 1,
        distance[i][j - 1] + 1,
        distance[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        distance[i][j] = Math.min(distance[i][j], distance[i - 2][j - 2] + 1);
      }
    }
  }
  return distance[a.length][b.length];
}

/**
 * The forms of a title, or of a Guess of it: in full, and without its brackets and suffix, such
 * as "(Remastered 2015)" or " - Live". A suffix is introduced by a hyphen-minus, en dash or em dash
 * with whitespace on both sides (#82), so a dash inside a word, as in "Hey-Ya", is not one. The
 * stripped form also drops an unbracketed credit, "feat", "ft" or "featuring" and what follows,
 * but only when that begins with one of `credits` after normalization: "Stay feat. Justin Bieber"
 * by Justin Bieber, not "Welcome to Ft. Lauderdale".
 */
function titleForms(title: string, credits: readonly string[]): MatchForm[] {
  const stripped = withoutCredit(
    title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s[-\u2013\u2014]\s.*$/, ''),
    credits,
  );
  return [matchForm(title), matchForm(stripped)];
}

/**
 * The names a "feat." credit in a title may begin with: every one of `artists`, normalized, bar
 * those normalization empties, such as "!!!", which would otherwise match every credit.
 */
function creditNames(artists: readonly string[]): string[] {
  return artists.map(normalize).filter((name) => name !== '');
}

/** `title` cut at the first "feat", "ft" or "featuring" that one of the normalized `credits` follows, if any. */
function withoutCredit(title: string, credits: readonly string[]): string {
  for (const marker of title.matchAll(/\s(?:feat|ft|featuring)\.?\s/gi)) {
    const tail = normalize(title.slice(marker.index + marker[0].length));
    if (credits.some((name) => tail === name || tail.startsWith(`${name} `))) {
      return title.slice(0, marker.index);
    }
  }
  return title;
}

/**
 * Every Judgement of `round`, by the token of each Player taking part: made once, at its Reveal,
 * which alone judges Guesses (#42).
 */
export function judgeRound(round: Round): Record<PlayerToken, PlayerJudgements> {
  return Object.fromEntries(
    round.playerTokens.map((token) => [
      token,
      Object.fromEntries(
        GUESS_FIELDS.map((field) => {
          const made = round.guesses.find(
            (entry) => entry.token === token && entry.field === field,
          );
          return [field, judge(field, made?.guess ?? null, round.track)];
        }),
      ) as PlayerJudgements,
    ]),
  );
}
