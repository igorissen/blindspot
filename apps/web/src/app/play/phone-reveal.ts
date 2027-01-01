import { Component, computed, input } from '@angular/core';
import {
  GUESS_FIELDS,
  type GuessField,
  type OwnPlayer,
  type PlayerSnapshot,
  type TrackDetails,
} from '@blindspot/shared';
import { JUDGEMENT_MARKS, guessLabel } from '../session/guess-fields';
import { HostCallTag } from '../session/host-call-tag';
import { OnBeat } from '../session/on-beat';
import { GRADE_NAMES, pointsWon } from '../session/score-labels';
import { PhoneHeader } from './phone-header';

/** Each row's label: the Player's own Guess in that field. */
const ROW_LABELS: Record<GuessField, string> = { title: 'Your title', artist: 'Your artist' };

/**
 * The Player Controller at the Reveal, from the "Phone: Reveal" artboard (#112): the Player's header,
 * their Grade and points for the Round, the track, their own Title and Artist Guesses with the points
 * each earned, and where they stand. Everyone's Guesses stay on the Board. A Player who joined during
 * the Round sees the track and their rank, and that they play from the next one. The Grade pops in,
 * then the points, the track and the rows, and the burst behind the Grade pulses on the beat; nothing
 * moves unless the OS allows motion.
 */
@Component({
  selector: 'bs-phone-reveal',
  imports: [HostCallTag, OnBeat, PhoneHeader],
  template: `
    <div class="reveal">
      <bs-phone-header [you]="you()" />

      @if (score(); as score) {
        <div class="grade-stage" [attr.data-grade]="score.grade">
          <div data-burst class="burst" aria-hidden="true" [bsOnBeat]="clockOffset()"></div>
          <p data-your-grade class="grade" [attr.data-grade]="score.grade">
            {{ gradeNames[score.grade] }}
          </p>
          <p data-your-points class="points">{{ pointsWon(score.points) }}</p>
        </div>
      }

      <div data-reveal class="track">
        @if (track().coverUrl; as coverUrl) {
          <img class="cover" [src]="coverUrl" alt="" width="72" height="72" />
        } @else {
          <div data-cover-placeholder class="cover placeholder" aria-hidden="true">
            <i class="disc disc-pink"></i>
            <i class="disc disc-gold"></i>
          </div>
        }
        <div class="track-text">
          <p data-track-title data-field="title" class="track-title">{{ track().title }}</p>
          <p data-track-artists data-field="artist" class="track-artists">
            {{ track().artists.join(', ') }}
          </p>
        </div>
      </div>

      @if (rows(); as rows) {
        <div class="rows">
          @for (row of rows; track row.field) {
            <div
              class="row"
              [attr.data-your-guess]="row.field"
              [attr.data-field]="row.field"
              [attr.data-judgement]="row.judgement"
            >
              <div class="row-text">
                <p data-label class="label">{{ rowLabels[row.field] }}</p>
                <p class="guess-line">
                  <span
                    class="mark"
                    role="img"
                    [attr.data-judgement]="row.judgement"
                    [attr.aria-label]="judgementMarks[row.judgement].name"
                  >
                    @if (row.judgement === 'right') {
                      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
                        <path
                          d="M4 12.5 9.5 18 20 6"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="3.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    }
                  </span>
                  <span data-guess class="guess">{{ row.guess }}</span>
                  @if (row.hostCall) {
                    <bs-host-call-tag />
                  }
                </p>
              </div>
              <span data-field-points class="field-points" [class.scored]="row.points > 0">{{
                row.points > 0 ? pointsWon(row.points) : '0'
              }}</span>
            </div>
          }
        </div>
      } @else {
        <p data-joined-mid-round class="joined-mid-round">
          You joined during this Round: you play from the next one.
        </p>
      }

      <div class="footer">
        @if (snapshot().yourStanding; as standing) {
          <p data-your-rank class="rank">
            You're number <b>{{ standing.rank }}</b> of <b>{{ standing.playerCount }}</b>
          </p>
        }
        <p data-up-next class="up-next">
          @if (snapshot().tracksLeft > 0) {
            The next Round starts when the Host is ready.
          } @else {
            The final results come next.
          }
        </p>
      </div>
    </div>
  `,
  styles: `
    /* A part of the Player Controller's column, which brings the keep-screen-on tip after it. */
    :host {
      display: contents;
    }

    .reveal {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 22px;
    }

    p {
      margin: 0;
    }

    /* The Grade, large and slanted with the design's offset shadow, over its burst. */
    .grade-stage {
      position: relative;
      height: 250px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      --grade-shadow: var(--artist-color);
    }

    .grade-stage[data-grade='good'] {
      --grade-shadow: var(--title-color);
    }

    .burst {
      position: absolute;
      width: 240px;
      height: 240px;
      box-sizing: border-box;
      border-radius: 50%;
      border: 10px solid var(--grade-accent);
      opacity: 0;
    }

    .grade {
      position: relative;
      font-family: var(--display);
      font-weight: 900;
      font-size: 66px;
      line-height: 1;
      color: var(--grade-accent);
      text-shadow: 4px 4px 0 var(--grade-shadow);
      transform: skewX(-9deg);
    }

    .points {
      position: relative;
      margin-top: 10px;
      font-family: var(--display);
      font-weight: 900;
      font-size: 54px;
      color: #ffd23f;
    }

    /* The track: its cover, the title in pink and the artists in cyan, on a translucent card. */
    .track {
      display: flex;
      gap: 14px;
      align-items: center;
      padding: 12px;
      border-radius: 18px;
      background: rgb(255 255 255 / 6%);
    }

    .cover {
      flex: none;
      width: 72px;
      height: 72px;
      border-radius: 8px;
      object-fit: cover;
    }

    .placeholder {
      position: relative;
      overflow: hidden;
      background: var(--artist-color);
    }

    .disc {
      position: absolute;
      border-radius: 50%;
    }

    .disc-pink {
      width: 60px;
      height: 60px;
      left: -14px;
      bottom: -18px;
      background: var(--title-color);
    }

    .disc-gold {
      width: 30px;
      height: 30px;
      right: 8px;
      top: 8px;
      background: #ffd23f;
    }

    .track-text {
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .track-title {
      font-weight: 800;
      font-size: 19px;
      color: var(--field-color);
    }

    .track-artists {
      margin-top: 2px;
      font-weight: 700;
      font-size: 17px;
      color: var(--field-color);
    }

    /* The Player's own Guesses, one row per field, each with the points it earned. */
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 14px 4px;
      border-top: 2px solid #2e1760;
    }

    .row-text {
      min-width: 0;
    }

    .label {
      font-weight: 800;
      font-size: 14px;
      color: var(--field-color);
    }

    .guess-line {
      margin-top: 4px;
      font-size: 19px;
      overflow-wrap: anywhere;
      color: #9c8bcb;
    }

    .mark svg {
      vertical-align: -3px;
      margin-inline-end: 6px;
    }

    .row[data-judgement='right'] .guess-line {
      color: #b6ff3b;
      font-weight: 700;
    }

    .row[data-judgement='wrong'] .guess {
      text-decoration: line-through;
    }

    .field-points {
      flex: none;
      font-family: var(--display);
      font-weight: 900;
      font-size: 20px;
      color: #9c8bcb;
    }

    .field-points.scored {
      color: #ffd23f;
    }

    .joined-mid-round {
      padding: 12px 16px;
      border-radius: 16px;
      border: 2px solid var(--artist-color);
      font-size: 17px;
      line-height: 1.4;
      font-weight: 700;
      text-align: center;
    }

    .footer {
      margin-top: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
    }

    .rank {
      font-size: 17px;
    }

    .up-next {
      font-size: 15px;
      color: var(--muted);
    }

    /*
     * Each element's own style is its final look, so under reduced motion everything shows as it
     * ends: the entrances run once, and the burst pulses every two beats of the 120 BPM beat.
     */
    @media (prefers-reduced-motion: no-preference) {
      .burst {
        animation: burst 1s ease-out infinite;
      }

      .grade {
        animation: grade 0.7s cubic-bezier(0.2, 1.4, 0.4, 1) both;
      }

      .points {
        animation: points 0.6s cubic-bezier(0.2, 1.4, 0.4, 1) 0.5s both;
      }

      .track {
        animation: slide-in 0.4s ease-out 0.8s both;
      }

      .row:nth-child(1) {
        animation: slide-in 0.4s ease-out 1s both;
      }

      .row:nth-child(2) {
        animation: slide-in 0.4s ease-out 1.15s both;
      }
    }

    @keyframes burst {
      from {
        transform: scale(0.2);
        opacity: 1;
      }
      to {
        transform: scale(1.6);
        opacity: 0;
      }
    }

    @keyframes grade {
      from {
        transform: scale(3) skewX(-9deg);
        opacity: 0;
      }
      55% {
        transform: scale(0.9) skewX(-9deg);
        opacity: 1;
      }
      75% {
        transform: scale(1.05) skewX(-9deg);
      }
    }

    @keyframes points {
      from {
        transform: translateY(60px) scale(0.5);
        opacity: 0;
      }
      70% {
        transform: translateY(-8px) scale(1.1);
        opacity: 1;
      }
    }

    @keyframes slide-in {
      from {
        transform: translateX(60px);
        opacity: 0;
      }
    }
  `,
})
export class PhoneReveal {
  /** The Player's snapshot at the Reveal. */
  readonly snapshot = input.required<PlayerSnapshot>();
  /** The Player this phone belongs to. */
  readonly you = input.required<OwnPlayer>();
  /** The revealed track. */
  readonly track = input.required<TrackDetails>();
  /** The server's clock minus this browser's, so the burst pulses on the server's beat. */
  readonly clockOffset = input.required<number>();

  protected readonly gradeNames = GRADE_NAMES;
  protected readonly judgementMarks = JUDGEMENT_MARKS;
  protected readonly rowLabels = ROW_LABELS;
  protected readonly pointsWon = pointsWon;

  /** What the Player scored in the Round: none when they joined during it. */
  protected readonly score = computed(() => this.snapshot().yourRoundScore);

  /**
   * The Player's own Title and Artist rows, each with its Judgement, the points it earned and
   * whether the Host overruled it; `null` when they took no part in the Round, and none while the
   * Reveal carries no Judgements of theirs.
   */
  protected readonly rows = computed(() => {
    const score = this.score();
    const own = this.snapshot().revealedGuesses?.find(
      ({ nickname }) => nickname === this.you().nickname,
    );
    if (!score) return null;
    const judgements = own?.judgements;
    if (!own || !judgements) return [];
    return GUESS_FIELDS.map((field) => ({
      field,
      judgement: judgements[field],
      guess: guessLabel(own.guesses[field]),
      points: score.fieldPoints[field],
      hostCall: own.hostCalls[field],
    }));
  });
}
