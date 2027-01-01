import { Component, computed, input, output } from '@angular/core';
import {
  GUESS_FIELDS,
  type GuessField,
  MAX_GUESS_LENGTH,
  type PlayerDrafts,
  type PlayerGuesses,
  type PlayerSnapshot,
} from '@blindspot/shared';
import { URGENT_SECONDS, injectCountdown } from '../session/countdown';
import { GUESS_FIELD_NAMES } from '../session/guess-fields';
import { initialOf } from '../session/initial';
import { OnBeat } from '../session/on-beat';
import { pointsLabel } from '../session/score-labels';

/** How many equaliser bars bounce under the header. */
const BAR_COUNT = 20;

/** The bars' colors, over and over from the left: pink, cyan, yellow, lime. */
const BAR_COLORS = ['pink', 'cyan', 'yellow', 'lime'] as const;

/**
 * Each bar's color and how many beats later than the downbeat it bounces: the design staggers each
 * bar 0.34 of a beat after the one before it, wrapping within the beat.
 */
const BARS = Array.from({ length: BAR_COUNT }, (_, index) => ({
  color: BAR_COLORS[index % BAR_COLORS.length],
  beatOffset: -((index * 0.34) % 1),
}));

/** What the Player's phone shows of each field, by placeholder and Send button. */
const FIELD_COPY: Record<GuessField, { placeholder: string; send: string }> = {
  title: { placeholder: 'Song title', send: 'Send title' },
  artist: { placeholder: 'Artist name', send: 'Send artist' },
};

/**
 * A Round on the Player Controller, as the "Phone during a Round" design draws it: a header with
 * the Player's avatar, Nickname and points and the seconds left in a spinning ring, a row of
 * equaliser bars, then the Title field above the Artist field, each with Pass and Send until it
 * locks into a card. Once both are locked it says the Player is locked in and how many of the
 * Players the Round waits for are done. Until the track plays the ring is empty and no field shows;
 * a Player who joined during the Round is told they play from the next one. The ring and the bars
 * move on the 120 BPM beat, and nothing moves under reduced motion.
 */
@Component({
  selector: 'bs-play-round',
  imports: [OnBeat],
  template: `
    <div class="round">
      <header data-round-header class="header">
        <span
          aria-hidden="true"
          data-player-avatar
          class="avatar"
          [style.--avatar-color]="you().color"
          >{{ initial() }}</span
        >
        <p data-you class="you">
          <strong class="nickname">{{ you().nickname }}</strong>{{ ' ' }}
          <span class="points">{{ points() }}</span>
        </p>
        <div class="ring" [bsOnBeat]="clockOffset()">
          <span aria-hidden="true" class="ring-border" [bsOnBeat]="clockOffset()"></span>
          <p data-ring class="ring-face" role="timer" aria-label="Seconds left">
            @if (clock(); as clock) {
              <span data-countdown [attr.data-urgent]="clock.urgent ? '' : null">{{
                clock.seconds
              }}</span>
            }
          </p>
        </div>
      </header>

      <div aria-hidden="true" data-bars class="bars">
        @for (bar of bars; track $index) {
          <i
            [class]="'bar ' + bar.color"
            [bsOnBeat]="clockOffset()"
            [beatOffset]="bar.beatOffset"
          ></i>
        }
      </div>

      @if (joinedMidRound()) {
        <p data-joined-mid-round class="note">
          You joined during this Round: you play from the next one.
        </p>
      }

      @if (guesses(); as guesses) {
        @for (field of guessFields; track field) {
          <section class="field" [attr.data-guess-field]="field" [attr.data-field]="field">
            @if (guesses[field]; as made) {
              <p class="field-label">{{ fieldNames[field] }}</p>
              <p class="locked" [attr.data-locked]="made.status">
                <span class="locked-guess">{{
                  made.status === 'sent' ? made.text : 'You passed'
                }}</span>
                {{ ' ' }}
                <span class="locked-tag">Locked</span>
              </p>
            } @else {
              <label class="field-label" [for]="'guess-' + field">{{ fieldNames[field] }}</label>
              <form class="guess-form" (submit)="send($event, field)">
                <input
                  type="text"
                  autocomplete="off"
                  autocapitalize="off"
                  [id]="'guess-' + field"
                  [placeholder]="fieldCopy[field].placeholder"
                  [maxLength]="maxGuessLength"
                  [value]="drafts()[field]"
                  (input)="draft.emit({ field, text: $any($event.target).value })"
                />
                <div class="actions">
                  <button
                    type="button"
                    class="pass"
                    [disabled]="pending()[field]"
                    (click)="passGuess.emit(field)"
                  >
                    Pass
                  </button>
                  <button
                    type="submit"
                    class="send"
                    [disabled]="!drafts()[field].trim() || pending()[field]"
                  >
                    {{ fieldCopy[field].send }}
                  </button>
                </div>
              </form>
            }
          </section>
        }
        @if (guessError(); as error) {
          <p role="alert" class="alert">{{ error }}</p>
        }

        <div class="footer">
          @if (lockedIn()) {
            <div data-locked-in class="locked-in">
              <p class="locked-in-title">You’re locked in</p>
              @if (snapshot().counts; as counts) {
                <p class="note">
                  {{ counts.done }} of {{ counts.waitedFor }} are done. Watch the TV.
                </p>
              }
            </div>
          } @else {
            <p class="note hint">
              One try per field. Whatever you typed is sent when time runs out.
            </p>
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }

    .round {
      --pink: var(--title-color);
      --cyan: var(--artist-color);
      --yellow: #ffd23f;
      --lime: #b6ff3b;
      display: flex;
      flex-direction: column;
      gap: 22px;
      flex: 1;
    }

    .header {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .avatar {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--avatar-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      font-size: 22px;
    }

    .you {
      flex: 1;
      min-width: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
    }

    .nickname {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 800;
      font-size: 18px;
    }

    .points {
      font-size: 15px;
      color: var(--muted);
    }

    .ring {
      flex: none;
      position: relative;
      width: 76px;
      height: 76px;
    }

    .ring-border {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      background: conic-gradient(var(--pink), var(--cyan), var(--yellow), var(--pink));
    }

    .ring-face {
      position: absolute;
      inset: 6px;
      margin: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      background: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      font-size: 28px;
    }

    [data-urgent] {
      color: var(--pink);
    }

    .bars {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 26px;
    }

    .bar {
      display: block;
      flex: 1;
      height: 100%;
      border-radius: 4px;
    }

    .bar.pink {
      background: var(--pink);
    }

    .bar.cyan {
      background: var(--cyan);
    }

    .bar.yellow {
      background: var(--yellow);
    }

    .bar.lime {
      background: var(--lime);
    }

    .field,
    .guess-form {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .field-label {
      margin: 0;
      font-weight: 800;
      font-size: 16px;
      color: var(--field-color);
    }

    input {
      min-width: 0;
      font: inherit;
      font-size: 20px;
      padding: 15px 16px;
      border-radius: 16px;
      border: 3px solid var(--field-color);
      background: #fff;
      color: var(--stage);
    }

    input::placeholder {
      color: #6a5d86;
    }

    .actions {
      display: flex;
      gap: 10px;
    }

    .pass,
    .send {
      min-height: 52px;
      border-radius: 999px;
      cursor: pointer;
    }

    .pass {
      flex: 0 0 34%;
      border: 2px solid #4a2f86;
      background: transparent;
      color: var(--muted);
      font: inherit;
      font-weight: 800;
      font-size: 17px;
    }

    .send {
      flex: 1;
      border: 0;
      background: var(--field-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 800;
      font-size: 16px;
    }

    input:focus-visible,
    button:focus-visible {
      outline: 3px solid var(--yellow);
      outline-offset: 2px;
    }

    button:disabled {
      cursor: not-allowed;
      opacity: 0.55;
    }

    .locked {
      margin: 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 16px 18px;
      border-radius: 16px;
      background: var(--field-color);
      color: var(--stage);
      font-weight: 800;
      font-size: 19px;
    }

    .locked[data-locked='passed'] {
      background: rgb(255 255 255 / 8%);
      color: var(--muted);
    }

    .locked-guess {
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .locked-tag {
      flex: none;
      font-size: 13px;
    }

    .footer {
      margin-top: auto;
    }

    .note {
      margin: 0;
      font-size: 16px;
      line-height: 1.4;
      text-align: center;
      color: var(--muted);
    }

    .hint {
      font-size: 15px;
    }

    .locked-in {
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
    }

    .locked-in-title {
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: 30px;
      transform: skewX(-9deg);
    }

    /*
     * The ring pulses on each beat and its border spins every 4 s; the bars bounce on the beat. bsOnBeat
     * lines each up with the server's clock. A locked card and "You're locked in" pop in once. None
     * runs unless the OS allows motion.
     */
    @media (prefers-reduced-motion: no-preference) {
      .ring {
        animation: beat 0.5s ease-out infinite;
      }

      .ring-border {
        animation: spin 4s linear infinite;
      }

      .bar {
        animation: eq 0.5s ease-in-out infinite;
      }

      .locked,
      .locked-in {
        animation: lock 0.45s cubic-bezier(0.2, 1.6, 0.4, 1) both;
      }
    }

    @keyframes beat {
      0%,
      100% {
        transform: scale(1);
      }
      12% {
        transform: scale(1.1);
      }
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    @keyframes eq {
      0%,
      100% {
        transform: scaleY(0.25);
      }
      50% {
        transform: scaleY(1);
      }
    }

    @keyframes lock {
      from {
        transform: scale(0.6) rotate(-6deg);
        opacity: 0;
      }
      60% {
        transform: scale(1.06) rotate(1deg);
        opacity: 1;
      }
    }
  `,
})
export class PlayRound {
  /** The Player Controller's snapshot while the Round is on, once its Player has joined. */
  readonly snapshot = input.required<PlayerSnapshot>();
  /** The server's clock minus this browser's, so animations follow the server's beat. */
  readonly clockOffset = input.required<number>();
  /** What the Player has typed in each field and not sent yet. */
  readonly drafts = input.required<PlayerDrafts>();
  /** The fields whose Send or Pass awaits the server's answer. */
  readonly pending = input.required<Record<GuessField, boolean>>();
  /** Why the server refused the Player's last Send or Pass. */
  readonly guessError = input<string>();

  /** The Player typed in `field`. */
  readonly draft = output<{ field: GuessField; text: string }>();
  /** The Player sends what they typed in a field. */
  readonly sendGuess = output<GuessField>();
  /** The Player passes a field. */
  readonly passGuess = output<GuessField>();

  protected readonly guessFields = GUESS_FIELDS;
  protected readonly fieldNames = GUESS_FIELD_NAMES;
  protected readonly fieldCopy = FIELD_COPY;
  protected readonly maxGuessLength = MAX_GUESS_LENGTH;
  protected readonly bars = BARS;

  /** The seconds left in the Round, `null` until its track plays. */
  private readonly countdown = injectCountdown(this.snapshot, this.clockOffset);
  /** The ring's seconds left, pink once they are few; `null` until the Round's track plays. */
  protected readonly clock = computed(() => {
    const seconds = this.countdown();
    return seconds === null ? null : { seconds, urgent: seconds <= URGENT_SECONDS };
  });
  protected readonly you = computed(() => this.snapshot().you!);
  protected readonly initial = computed(() => initialOf(this.you().nickname));
  protected readonly points = computed(() => pointsLabel(this.you().points));

  /**
   * Whether the Player joined during the Round playing, so takes no part in it: the server sends
   * them no Guesses of their own until their first Round.
   */
  protected readonly joinedMidRound = computed(() => !this.snapshot().yourGuesses);
  /** The Player's Guesses while they can guess: once the Round's track plays (PRD #29). */
  protected readonly guesses = computed((): PlayerGuesses | undefined => {
    const { round, yourGuesses } = this.snapshot();
    return round?.roundEndsAt == null ? undefined : (yourGuesses ?? undefined);
  });
  /** Whether both of the Player's fields are sent or passed. */
  protected readonly lockedIn = computed(() => {
    const guesses = this.guesses();
    return !!guesses && GUESS_FIELDS.every((field) => guesses[field]);
  });

  protected send(event: Event, field: GuessField): void {
    event.preventDefault();
    this.sendGuess.emit(field);
  }
}
