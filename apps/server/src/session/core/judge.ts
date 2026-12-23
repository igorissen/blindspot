import { type Guess, type GuessField, type Judgement, normalize } from '@blindspot/shared';
import type { Track } from '../../music/music-source.js';

/**
 * How a Guess for `field` is judged against `track` at the Reveal (#42), as plain strings (ADR
 * 0001): right when it matches the title, or any one credited artist, after Guess normalization.
 * No Guess counts as passed.
 */
export function judge(field: GuessField, guess: Guess | null, track: Track): Judgement {
  if (!guess || guess.status === 'passed') return 'passed';
  const answers = field === 'title' ? titleAnswers(track.title) : track.artists.map(normalize);
  const text = normalize(guess.text);
  return answers.some(
    (answer) => answer !== '' && editDistance(text, answer) <= allowedEdits(answer),
  )
    ? 'right'
    : 'wrong';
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
 * The normalized forms a Guess of the title may match: the full title, and the title without its
 * brackets, ` - …` suffix and "feat." credit, such as "(Remastered 2015)" or " - Live".
 */
function titleAnswers(title: string): string[] {
  const stripped = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s-\s.*$/, '')
    .replace(/\s(?:feat|ft|featuring)\.?\s.*$/i, '');
  return [normalize(title), normalize(stripped)];
}
