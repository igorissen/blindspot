import {
  type BoardSnapshot,
  GUESS_FIELDS,
  type GuessField,
  type PlayerColor,
  type RaceMark,
} from '@blindspot/shared';
import { GUESS_FIELD_NAMES } from '../session/guess-fields';

/** One Player's card in the submission race the Board shows during a Round. */
export interface RaceCard {
  nickname: string;
  color: PlayerColor;
  /** Whether the Player's phone is connected: the Board dims the card while it is not. */
  online: boolean;
  /** Whether the Player is _done_: both fields sent or passed. The Board rings the card in their color. */
  done: boolean;
  /** One mark per Guess field, in `GUESS_FIELDS` order. */
  marks: RaceMarkView[];
}

/** A field's mark on a race card: open, or sent or passed with the time it took. */
export interface RaceMarkView {
  field: GuessField;
  status: RaceMark['status'] | 'open';
  /** The time since the Round opened, as "4.2 s"; `null` while the field is open. */
  time: string | null;
  /** The whole mark in words, for a screen reader. */
  label: string;
}

/** The race cards for a Board snapshot, in join order: none outside a Round. */
export function raceCards(snapshot: BoardSnapshot | undefined): RaceCard[] {
  return (snapshot?.race ?? []).map(({ nickname, color, online, marks }) => ({
    nickname,
    color,
    online,
    done: GUESS_FIELDS.every((field) => marks[field] !== null),
    marks: GUESS_FIELDS.map((field) => markView(field, marks[field])),
  }));
}

function markView(field: GuessField, mark: RaceMark | null): RaceMarkView {
  const name = GUESS_FIELD_NAMES[field];
  if (!mark) return { field, status: 'open', time: null, label: `${name} not sent yet` };
  const time = seconds(mark.elapsedMs);
  return { field, status: mark.status, time, label: `${name} ${mark.status} in ${time}` };
}

/** Milliseconds as seconds to the tenth, cut rather than rounded: 4 299 ms is "4.2 s". */
function seconds(ms: number): string {
  return `${(Math.floor(ms / 100) / 10).toFixed(1)} s`;
}
