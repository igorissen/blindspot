import { Component, computed, input } from '@angular/core';
import type { BoardSnapshot } from '@blindspot/shared';
import { injectCountdown } from '../session/countdown';
import { GUESS_FIELD_NAMES } from '../session/guess-fields';
import { initialOf } from './initial';
import { OnBeat } from './on-beat';
import { raceCards } from './race-view';
import { ROOMY_PLAYER_COUNT } from './roomy';

/** The seconds left at which the Round's countdown turns pink. */
const URGENT_SECONDS = 5;

/** How many equaliser bars stand on each side of the Round's countdown ring. */
const BAR_COUNT = 7;

/** How much later, in beats, each equaliser bar bounces than the one before it. */
const BAR_BEAT_STAGGER = 1 / 4;

/**
 * Each bar's beat offset, in bar order from the left: the pink bars ripple out from the ring to
 * the left, and the cyan bars mirror them to the right.
 */
const PINK_BAR_OFFSETS = Array.from({ length: BAR_COUNT }, (_, index) => -index * BAR_BEAT_STAGGER);
const CYAN_BAR_OFFSETS = [...PINK_BAR_OFFSETS].reverse();

/**
 * A Round on the Board, as the "Board: Round" design draws it: "Round 3 of 6" and "4 of 6 are
 * done" across the top, the seconds left in a spinning ring between pink and cyan equaliser bars,
 * the prompt, and a card per Player marking which field they sent or passed and how fast, never
 * what they typed. Until the track plays the ring is empty and the prompt says to get ready. Rows of
 * up to six cards sit centred; above 6 Players the ring and the avatars shrink, so two rows fit.
 * The ring and the bars move on the 120 BPM beat, and nothing moves under reduced motion.
 */
@Component({
  selector: 'bs-board-round',
  imports: [OnBeat],
  template: `
    <div class="round" [class.crowded]="raceCards().length > roomyPlayerCount">
      @if (progress(); as progress) {
        <div class="round-head">
          <p data-round-number class="round-number">
            Round {{ progress.number }} of {{ progress.roundCount }}
          </p>
          <p data-done-count class="done-count">
            {{ progress.done }} of {{ progress.waitedFor }} are done
          </p>
        </div>
      }
      <div class="clock">
        <span aria-hidden="true" data-bars="pink" class="bars">
          @for (offset of pinkBarOffsets; track $index) {
            <i class="bar" [bsOnBeat]="clockOffset()" [beatOffset]="offset"></i>
          }
        </span>
        <div class="ring" [bsOnBeat]="clockOffset()">
          <span aria-hidden="true" class="ring-border" [bsOnBeat]="clockOffset()"></span>
          <p data-ring class="ring-face" aria-live="off" [bsOnBeat]="clockOffset()">
            @if (clock(); as clock) {
              <span
                data-countdown
                class="seconds-left"
                [attr.data-urgent]="clock.urgent ? '' : null"
                >{{ clock.seconds }}</span>{{ ' ' }}<span class="seconds-label">seconds</span>
            }
          </p>
        </div>
        <span aria-hidden="true" data-bars="cyan" class="bars">
          @for (offset of cyanBarOffsets; track $index) {
            <i class="bar" [bsOnBeat]="clockOffset()" [beatOffset]="offset"></i>
          }
        </span>
      </div>
      <p class="prompt">
        {{ clock() ? 'Type your Guesses on your phone' : 'Get ready…' }}
      </p>
      <ul data-race class="race" aria-label="Race">
        @for (card of raceCards(); track card.nickname) {
          <li
            class="race-card"
            [style.--avatar-color]="card.color"
            [attr.data-offline]="card.online ? null : ''"
            [attr.data-done]="card.done ? '' : null"
          >
            <span aria-hidden="true" data-player-avatar class="avatar">{{
              initial(card.nickname)
            }}</span>
            <span class="nickname">{{ card.nickname }}</span>
            @if (!card.online) {
              <span class="visually-hidden">offline</span>
            }
            <span class="marks">
              @for (mark of card.marks; track mark.field) {
                <span
                  role="img"
                  class="mark"
                  [attr.data-field]="mark.field"
                  [attr.data-mark]="mark.status"
                  [attr.aria-label]="mark.label"
                >
                  {{ fieldNames[mark.field] }}
                  @if (mark.time) {
                    <span class="mark-time">{{ mark.time }}</span>
                  }
                </span>
              }
            </span>
          </li>
        }
      </ul>
    </div>
  `,
  styleUrl: './board-shared.css',
  styles: `
    :host {
      display: contents;
    }

    /*
     * A Round, as the "Board: Round" design draws it: a header, the countdown ring between two sets
     * of equaliser bars, the prompt, then a row of race cards per six Players. It keeps clear of the
     * dance floor along the bottom of the Stage.
     */
    .round {
      --ring-size: calc(460 * var(--px));
      --race-avatar-size: calc(96 * var(--px));
      --race-nickname-size: calc(32 * var(--px));
      --round-gap: calc(24 * var(--px));
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: var(--round-gap);
      height: 100%;
      box-sizing: border-box;
      padding: calc(40 * var(--px)) calc(90 * var(--px)) calc(130 * var(--px));
    }

    /* 7 to 12 Players: two rows of cards, so the ring and the avatars shrink to make room. */
    .round.crowded {
      --ring-size: calc(300 * var(--px));
      --race-avatar-size: calc(64 * var(--px));
      --race-nickname-size: calc(28 * var(--px));
      --round-gap: calc(16 * var(--px));
    }

    .round-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .round-head p {
      margin: 0;
    }

    .round-number {
      padding: calc(12 * var(--px)) calc(32 * var(--px));
      border-radius: 999px;
      background: var(--pink);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 800;
      font-size: calc(34 * var(--px));
      transform: skewX(-9deg);
    }

    .done-count {
      font-size: calc(36 * var(--px));
      font-weight: 700;
      color: var(--muted);
    }

    .clock {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: calc(var(--ring-size) * 0.196);
    }

    .bars {
      display: flex;
      align-items: center;
      gap: calc(var(--ring-size) * 0.03);
      height: calc(var(--ring-size) * 0.65);
    }

    .bar {
      display: block;
      width: calc(var(--ring-size) * 0.057);
      height: 100%;
      border-radius: 999px;
      background: var(--pink);
    }

    [data-bars='cyan'] .bar {
      background: var(--cyan);
    }

    /* The countdown: a dark disc inside a pink, cyan and yellow border. */
    .ring {
      position: relative;
      flex: none;
      width: var(--ring-size);
      height: var(--ring-size);
    }

    .ring-border {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      background: conic-gradient(var(--pink), var(--cyan), var(--gold), var(--pink));
    }

    .ring-face {
      position: absolute;
      inset: calc(var(--ring-size) * 0.048);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      margin: 0;
      border-radius: 50%;
      background: var(--stage);
      box-shadow:
        0 0 calc(50 * var(--px)) rgb(255 46 147 / 60%),
        inset 0 0 calc(40 * var(--px)) rgb(31 229 255 / 40%);
    }

    .seconds-left {
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(var(--ring-size) * 0.457);
      line-height: 1;
      font-variant-numeric: tabular-nums;
      color: #fff;
    }

    .seconds-left[data-urgent] {
      color: var(--pink);
    }

    .seconds-label {
      font-size: calc(var(--ring-size) * 0.065);
      font-weight: 700;
      color: var(--muted);
    }

    .prompt {
      margin: 0;
      text-align: center;
      font-size: calc(42 * var(--px));
      font-weight: 700;
      color: #fff;
    }

    /* Rows of up to six cards, a sixth of the row wide each, every row centred on the Stage. */
    .race {
      --race-gap: calc(22 * var(--px));
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--round-gap) var(--race-gap);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    /* A Player whose phone is offline: their card stays in place, dimmed, until they come back. */
    .race-card[data-offline] {
      opacity: 0.35;
      filter: grayscale(0.8);
    }

    .race-card {
      --avatar-size: var(--race-avatar-size);
      --nickname-size: var(--race-nickname-size);
      flex: none;
      width: calc((100% - 5 * var(--race-gap)) / 6);
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(12 * var(--px));
      min-width: 0;
      padding: calc(18 * var(--px)) calc(10 * var(--px));
      border: calc(3 * var(--px)) solid rgb(255 255 255 / 8%);
      border-radius: calc(26 * var(--px));
      background: rgb(255 255 255 / 6%);
    }

    /* Done: both fields sent or passed, so the card takes the Player's neon color. */
    .race-card[data-done] {
      border-color: var(--avatar-color);
    }

    .race-card .avatar {
      box-shadow: none;
    }

    .marks {
      display: flex;
      gap: calc(10 * var(--px));
    }

    /* Submission marks: outlined while open, filled once sent, dashed once passed. */
    .mark {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: calc(5 * var(--px)) calc(12 * var(--px));
      border: calc(3 * var(--px)) solid var(--field-color);
      border-radius: calc(24 * var(--px));
      color: var(--field-color);
      font-size: calc(20 * var(--px));
      font-weight: 800;
      letter-spacing: 0.02em;
      line-height: 1.15;
    }

    .mark[data-mark='sent'] {
      background: var(--field-color);
      color: var(--stage);
    }

    .mark[data-mark='passed'] {
      border-style: dashed;
      opacity: 0.7;
    }

    .mark-time {
      font-size: calc(16 * var(--px));
      font-variant-numeric: tabular-nums;
      letter-spacing: 0;
    }

    /*
     * Every animation runs on the 120 BPM beat: one beat is 0.5 s, and the
     * bsOnBeat directive lines each one up with the server's clock. None runs
     * unless the OS allows motion.
     */
    @media (prefers-reduced-motion: no-preference) {
      /* The Round's countdown: the ring pulses and glows on each beat, its border spins every 8. */
      .ring {
        animation: pulse 0.5s ease-out infinite;
      }

      .ring-border {
        animation: spin 4s linear infinite;
      }

      .ring-face {
        animation: glow 0.5s ease-out infinite;
      }

      .bar {
        animation: eq 0.5s ease-in-out infinite;
      }

      /* A field stamps in once when it is sent, off the beat loop. */
      .mark[data-mark='sent'] {
        animation: stamp 0.45s cubic-bezier(0.2, 1.6, 0.4, 1) both;
      }
    }

    @keyframes pulse {
      0%,
      100% {
        transform: scale(1);
      }
      12% {
        transform: scale(1.06);
      }
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    @keyframes glow {
      0%,
      100% {
        box-shadow:
          0 0 calc(50 * var(--px)) rgb(255 46 147 / 60%),
          inset 0 0 calc(40 * var(--px)) rgb(31 229 255 / 40%);
      }
      12% {
        box-shadow:
          0 0 calc(110 * var(--px)) rgb(255 46 147 / 95%),
          inset 0 0 calc(70 * var(--px)) rgb(31 229 255 / 70%);
      }
    }

    @keyframes eq {
      0%,
      100% {
        transform: scaleY(0.2);
      }
      50% {
        transform: scaleY(1);
      }
    }

    @keyframes stamp {
      from {
        transform: scale(2.4);
        opacity: 0;
      }
      60% {
        transform: scale(0.9);
        opacity: 1;
      }
    }
  `,
})
export class BoardRound {
  /** The Board's snapshot while the Round is on. */
  readonly snapshot = input.required<BoardSnapshot>();
  /** The server's clock minus this browser's, so animations follow the server's beat. */
  readonly clockOffset = input.required<number>();

  protected readonly roomyPlayerCount = ROOMY_PLAYER_COUNT;
  protected readonly fieldNames = GUESS_FIELD_NAMES;
  /** The letter on a Player's avatar. */
  protected readonly initial = initialOf;
  protected readonly pinkBarOffsets = PINK_BAR_OFFSETS;
  protected readonly cyanBarOffsets = CYAN_BAR_OFFSETS;
  /** The seconds left in the Round, `null` until its track plays. */
  private readonly countdown = injectCountdown(this.snapshot, this.clockOffset);
  /** The ring's seconds left, pink once they are few; `null` until the Round's track plays. */
  protected readonly clock = computed(() => {
    const seconds = this.countdown();
    return seconds === null ? null : { seconds, urgent: seconds <= URGENT_SECONDS };
  });
  /** The Round's header: "Round 3 of 6" and "4 of 6 are done". */
  protected readonly progress = computed(() => {
    const { round, progress } = this.snapshot();
    return round && progress ? { number: round.number, ...progress } : null;
  });
  /** Each Player's card in the submission race. */
  protected readonly raceCards = computed(() => raceCards(this.snapshot()));
}
