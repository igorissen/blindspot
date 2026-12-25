import { NgTemplateOutlet } from '@angular/common';
import { Component, computed } from '@angular/core';
import { GUESS_FIELDS } from '@blindspot/shared';
import { clockOffsetOf, injectCountdown } from '../session/countdown';
import { HostCallTag } from '../session/host-call-tag';
import { JudgementMark } from '../session/judgement-mark';
import { GUESS_FIELD_NAMES, guessLabel } from '../session/guess-fields';
import { phaseLabel } from '../session/phase-label';
import { pointsWon } from '../session/score-labels';
import { keepScreenAwake } from '../session/screen-wake-lock';
import { injectSession } from '../session/session-socket';
import { initialOf } from './initial';
import { JoinCode } from './join-code';
import { OnBeat } from './on-beat';
import { BoardResults } from './board-results';
import { GradeBadge } from './grade-badge';
import { raceCards } from './race-view';
import { revealRows } from './reveal-rows';
import { StageBackdrop } from './stage-backdrop';

/**
 * More Players than this and the avatar grid switches to four smaller columns, and the Reveal to a
 * compact header strip above its rows, so 12 fit.
 */
const ROOMY_PLAYER_COUNT = 6;

/** The beat the first row's Grade badge pops in on: two beats on, so it never starts part-way through. */
const FIRST_GRADE_BEAT = 2;

/** How much later, in beats, each row's Grade badge pops in than the row above. */
const GRADE_BEAT_STAGGER = 1 / 4;

/**
 * The Board, the shared display on the TV, laid out as the "Stage" of the
 * dance-party canvas (#13). In Joining it shows a QR code for the Join URL
 * and each joined Player's avatar in their neon color, dimmed while their phone is offline, as is
 * their race card; the Reveal keeps a small one, so a late
 * Player can join between Rounds, and none shows during a Round. A Round shows a central
 * countdown above a card per Player marking which field they sent or passed
 * and how fast, never what they typed, and its Reveal the track's cover, title and every credited artist,
 * then one row per Player in the Standings order: their rank, their Guesses, which it never shows
 * before, the points each won and their total, a Player who has played no Round yet tagged "New".
 * Above 6 Players the track shrinks to a header strip, so 12 rows fit on the TV. A voided Round
 * shows only that it was skipped, beside a small QR code. The Results
 * stand the first three ranks on a podium, Players who share a rank on the same step,
 * and list everyone else below it.
 * Everything moves on the 120 BPM beat, and nothing moves when the OS asks for
 * reduced motion.
 */
@Component({
  selector: 'bs-board-page',
  imports: [
    BoardResults,
    GradeBadge,
    HostCallTag,
    JoinCode,
    JudgementMark,
    NgTemplateOutlet,
    OnBeat,
    StageBackdrop,
  ],
  template: `
    <ng-template #title>
      <p aria-hidden="true" class="title" [bsOnBeat]="clockOffset()">BLIND<br />SPOT</p>
    </ng-template>

    <div class="stage">
      <h1 class="visually-hidden">Board</h1>
      <bs-stage-backdrop [clockOffset]="clockOffset()" />

      @if (session.closedMessage(); as message) {
        <p role="alert" class="closed">{{ message }}</p>
      } @else if (joining(); as joining) {
        <p data-phase class="visually-hidden">{{ phase() }}</p>
        <div class="joining">
          <div class="join">
            <ng-container [ngTemplateOutlet]="title" />
            <bs-join-code [joinUrl]="joining.joinUrl" [clockOffset]="clockOffset()" />
          </div>

          <div class="players-in">
            <p class="count">{{ playerCount(joining.players.length) }}</p>
            <ul
              class="players"
              aria-label="Players"
              [class.crowded]="joining.players.length > roomyPlayerCount"
            >
              @for (player of joining.players; track player.nickname; let index = $index) {
                <li class="player" [attr.data-offline]="player.online ? null : ''">
                  <span
                    aria-hidden="true"
                    data-player-avatar
                    class="avatar"
                    [style.--avatar-color]="player.color"
                    [bsOnBeat]="clockOffset()"
                    [beatOffset]="index % 2"
                    >{{ initial(player.nickname) }}</span
                  >
                  <span class="nickname">{{ player.nickname }}</span>
                  @if (!player.online) {
                    <span class="visually-hidden">offline</span>
                  }
                </li>
              }
            </ul>
            <p class="hint">The Host starts the first Round when everyone is in.</p>
          </div>
        </div>
      } @else if (inRound()) {
        <p data-phase class="visually-hidden">{{ phase() }}</p>
        <div class="round" [class.crowded]="raceCards().length > roomyPlayerCount">
          @if (countdown() !== null) {
            <p class="countdown" aria-live="off">
              <span data-countdown [bsOnBeat]="clockOffset()">{{ countdown() }}</span>
            </p>
            <p class="hint">Type your Guesses on your phone</p>
          } @else {
            <p class="hint">Get ready…</p>
          }
          <ul data-race class="race" aria-label="Race">
            @for (card of raceCards(); track card.nickname) {
              <li class="race-card" [attr.data-offline]="card.online ? null : ''">
                <span class="racer">
                  <span
                    aria-hidden="true"
                    data-player-avatar
                    class="avatar"
                    [style.--avatar-color]="card.color"
                    >{{ initial(card.nickname) }}</span
                  >
                  <span class="nickname">{{ card.nickname }}</span>
                  @if (!card.online) {
                    <span class="visually-hidden">offline</span>
                  }
                </span>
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
      } @else if (reveal(); as track) {
        <p data-phase class="visually-hidden">{{ phase() }}</p>
        <!-- More than 6 Players: a compact header strip, so all 12 rows fit below it. -->
        <div class="revealed" [attr.data-layout]="revealLayout()">
          <div class="reveal-head">
            <figure data-reveal class="reveal">
              @if (track.coverUrl) {
                <img class="cover" [src]="track.coverUrl" alt="" />
              } @else {
                <div class="cover no-cover" aria-hidden="true">♪</div>
              }
              <figcaption>
                <p class="track-title">{{ track.title }}</p>
                <p class="track-artists">{{ track.artists.join(', ') }}</p>
              </figcaption>
            </figure>
            <!-- A late Player can join between Rounds, so the Reveal keeps a small QR code (#46). -->
            @if (snapshot()?.joinUrl; as joinUrl) {
              <bs-join-code
                data-join-slot
                class="join-small"
                [size]="revealLayout() === 'compact' ? 'strip' : 'small'"
                [joinUrl]="joinUrl"
                [clockOffset]="clockOffset()"
              />
            }
          </div>
          <!-- One row per Player, in the Standings order: what they guessed, won and have in all. -->
          <ol data-revealed-guesses class="rows" aria-label="Guesses and Standings">
            @for (row of revealRows(); track row.nickname) {
              <li class="row">
                <span data-rank class="rank">{{ row.rank }}</span>
                <span
                  aria-hidden="true"
                  data-player-avatar
                  class="avatar"
                  [style.--avatar-color]="row.color"
                  >{{ initial(row.nickname) }}</span
                >
                <span class="who">
                  <span class="nickname">{{ row.nickname }}</span>
                  @if (row.isNew) {
                    <span data-new class="new-tag">New</span>
                  }
                </span>
                @for (field of guessFields; track field) {
                  <span
                    class="guess"
                    [attr.data-field]="field"
                    [class.no-text]="row.roundGuesses?.guesses?.[field]?.status !== 'sent'"
                  >
                    @if (row.roundGuesses; as player) {
                      <span class="guess-text"
                        ><span class="visually-hidden">{{ fieldNames[field] }}: </span
                        >{{ label(player.guesses[field]) }}</span
                      >
                      @if (player.judgements; as judged) {
                        <bs-judgement-mark [judgement]="judged[field]" />
                      }
                      @if (player.hostCalls[field]) {
                        <bs-host-call-tag />
                      }
                    }
                  </span>
                }
                <!-- The Player's Grade for the Round, none if they joined during it (#87). -->
                <span data-grade-slot class="grade-slot">
                  @if (row.roundGuesses?.score; as score) {
                    <bs-grade-badge
                      [grade]="score.grade"
                      [bsOnBeat]="clockOffset()"
                      [beatOffset]="gradeBeatOffset($index)"
                    />
                  }
                </span>
                <span data-points class="points" [class.none]="!row.roundGuesses?.score?.points">
                  @if (row.roundGuesses?.score; as score) {
                    {{ pointsWon(score.points) }}
                  }
                </span>
                <span data-total class="total">{{ row.points }}</span>
              </li>
            }
          </ol>
        </div>
      } @else if (voided()) {
        <p data-phase class="visually-hidden">{{ phase() }}</p>
        <div class="idle">
          <ng-container [ngTemplateOutlet]="title" />
          <div data-voided class="voided">
            <p class="phase">Round skipped</p>
            <p class="hint">No points this Round</p>
          </div>
          <!-- Between Rounds, so a late Player can still join. -->
          @if (snapshot()?.joinUrl; as joinUrl) {
            <bs-join-code size="small" [joinUrl]="joinUrl" [clockOffset]="clockOffset()" />
          }
        </div>
      } @else if (results(); as standings) {
        <p data-phase class="visually-hidden">{{ phase() }}</p>
        <bs-board-results [standings]="standings" [clockOffset]="clockOffset()" />
      } @else {
        <div class="idle">
          <ng-container [ngTemplateOutlet]="title" />
          <p data-phase class="phase">{{ phase() }}</p>
        </div>
      }
    </div>
  `,
  styleUrl: './board-shared.css',
  styles: `
    :host {
      /* One canvas pixel: the Stage is drawn at 1920×1080 and scales to fit the screen. */
      --px: min(100vw / 1920, 100vh / 1080);
      --stage: #14052e;
      --muted: #c9bbf2;
      --pink: #ff2e93;
      --cyan: #1fe5ff;
      --gold: #ffd23f;
      --display: 'Unbounded Variable', Unbounded, system-ui, sans-serif;
      display: block;
    }

    .stage {
      position: fixed;
      inset: 0;
      overflow: hidden;
      background: var(--stage);
      color: #fff;
      font-family: 'Figtree Variable', Figtree, system-ui, sans-serif;
    }

    .title {
      font-size: calc(104 * var(--px));
      line-height: 0.9;
      letter-spacing: -0.03em;
    }

    .joining {
      position: relative;
      height: 100%;
      box-sizing: border-box;
      padding: calc(90 * var(--px)) calc(110 * var(--px)) calc(230 * var(--px));
      display: grid;
      grid-template-columns: calc(620 * var(--px)) minmax(0, 1fr);
      gap: calc(110 * var(--px));
    }

    .join {
      display: flex;
      flex-direction: column;
      gap: calc(40 * var(--px));
    }

    .count {
      margin: 0;
      font-family: var(--display);
      font-weight: 800;
    }

    .players-in {
      display: flex;
      flex-direction: column;
      gap: calc(46 * var(--px));
      padding-top: calc(20 * var(--px));
    }

    .count {
      font-size: calc(72 * var(--px));
      transform: skewX(-9deg);
    }

    .players {
      --avatar-size: calc(150 * var(--px));
      --nickname-size: calc(38 * var(--px));
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: calc(44 * var(--px)) calc(30 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
    }

    /* 7 to 12 Players: three rows of four, so the last row stays above the dance floor. */
    .players.crowded {
      --avatar-size: calc(100 * var(--px));
      --nickname-size: calc(30 * var(--px));
      grid-template-columns: repeat(4, minmax(0, 1fr));
      row-gap: calc(24 * var(--px));
    }

    .player {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(16 * var(--px));
      min-width: 0;
    }

    .hint {
      margin: auto 0 0;
      font-size: calc(32 * var(--px));
      color: var(--muted);
    }

    .idle,
    .closed {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: calc(40 * var(--px));
      height: 100%;
      margin: 0;
      font-size: calc(46 * var(--px));
    }

    .round,
    .reveal {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: calc(40 * var(--px));
      height: 100%;
      margin: 0;
    }

    .countdown {
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(360 * var(--px));
      line-height: 1;
      font-variant-numeric: tabular-nums;
      text-shadow:
        calc(10 * var(--px)) calc(10 * var(--px)) 0 var(--cyan),
        calc(-8 * var(--px)) calc(-6 * var(--px)) 0 var(--pink);
    }

    .countdown span {
      display: inline-block;
    }

    /* The Round keeps clear of the dance floor along the bottom of the Stage. */
    .round {
      box-sizing: border-box;
      padding-bottom: calc(200 * var(--px));
    }

    .round .hint {
      margin: 0;
    }

    /* 7 to 12 Players: two rows of cards, so the countdown shrinks to make room. */
    .round.crowded {
      gap: calc(28 * var(--px));
    }

    .round.crowded .countdown {
      font-size: calc(220 * var(--px));
    }

    /* Up to 12 Players: rows of six cards below the countdown. */
    .race {
      display: grid;
      grid-template-columns: repeat(6, calc(270 * var(--px)));
      justify-content: center;
      gap: calc(22 * var(--px));
      margin: calc(20 * var(--px)) 0 0;
      padding: 0;
      list-style: none;
    }

    /* A Player whose phone is offline: their card stays in place, dimmed, until they come back. */
    .player[data-offline],
    .race-card[data-offline] {
      opacity: 0.35;
      filter: grayscale(0.8);
    }

    .race-card {
      --avatar-size: calc(48 * var(--px));
      --nickname-size: calc(28 * var(--px));
      display: flex;
      flex-direction: column;
      gap: calc(12 * var(--px));
      min-width: 0;
      padding: calc(18 * var(--px)) calc(14 * var(--px));
      border-radius: calc(22 * var(--px));
      background: rgb(255 255 255 / 6%);
    }

    .racer {
      display: flex;
      align-items: center;
      gap: calc(12 * var(--px));
      min-width: 0;
    }

    .race-card .avatar {
      flex: none;
      box-shadow: 0 0 calc(18 * var(--px)) var(--avatar-color);
    }

    .marks {
      display: flex;
      flex-direction: column;
      gap: calc(8 * var(--px));
    }

    /* Submission marks: outlined while open, filled once sent, dashed once passed. */
    .mark {
      display: flex;
      justify-content: space-between;
      gap: calc(10 * var(--px));
      padding: calc(6 * var(--px)) calc(16 * var(--px));
      border: calc(3 * var(--px)) solid var(--field-color);
      border-radius: calc(24 * var(--px));
      color: var(--field-color);
      font-size: calc(22 * var(--px));
      font-weight: 800;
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
      font-variant-numeric: tabular-nums;
    }

    /*
     * The Reveal: the track above one row per Player. Up to 6 Players the cover is large; above
     * that, the track is a header strip and the rows fill the rest. No text is drawn below 26 canvas
     * px, so it reads from across the room. It centres only while it fits, so it never spills over
     * the top edge.
     */
    .revealed {
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: safe center;
      gap: calc(40 * var(--px));
      height: 100%;
      box-sizing: border-box;
      padding: calc(60 * var(--px)) calc(80 * var(--px));
    }

    .revealed[data-layout='compact'] {
      gap: calc(24 * var(--px));
      padding-block: calc(40 * var(--px));
    }

    .reveal {
      flex: 1;
      min-width: 0;
      flex-direction: row;
      justify-content: flex-start;
      gap: calc(80 * var(--px));
      height: auto;
    }

    /* The track on the left, the small join QR code on the right. */
    .reveal-head {
      display: flex;
      align-items: flex-start;
      gap: calc(60 * var(--px));
    }

    [data-layout='compact'] .reveal-head {
      height: calc(160 * var(--px));
      align-items: center;
    }

    [data-layout='compact'] .reveal {
      gap: calc(40 * var(--px));
    }

    .join-small {
      flex: none;
    }

    .cover {
      flex: none;
      width: calc(400 * var(--px));
      height: calc(400 * var(--px));
      border-radius: calc(28 * var(--px));
      object-fit: cover;
      box-shadow:
        0 0 0 calc(8 * var(--px)) var(--pink),
        0 0 calc(60 * var(--px)) rgb(255 46 147 / 70%);
    }

    [data-layout='compact'] .cover {
      width: calc(160 * var(--px));
      height: calc(160 * var(--px));
      border-radius: calc(18 * var(--px));
      box-shadow:
        0 0 0 calc(5 * var(--px)) var(--pink),
        0 0 calc(30 * var(--px)) rgb(255 46 147 / 70%);
    }

    .no-cover {
      display: flex;
      align-items: center;
      justify-content: center;
      background: #2a0f55;
      font-size: calc(200 * var(--px));
    }

    [data-layout='compact'] .no-cover {
      font-size: calc(80 * var(--px));
    }

    .reveal figcaption {
      min-width: 0;
    }

    /* Pink always means Title, and cyan always means Artist (#13). */
    .track-title {
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(96 * var(--px));
      line-height: 1.05;
      color: var(--pink);
      overflow-wrap: anywhere;
    }

    .track-artists {
      margin: calc(24 * var(--px)) 0 0;
      font-size: calc(54 * var(--px));
      font-weight: 800;
      color: var(--cyan);
      overflow-wrap: anywhere;
    }

    /* In the header strip, the title and the artists keep to one line each. */
    [data-layout='compact'] .track-title,
    [data-layout='compact'] .track-artists {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    [data-layout='compact'] .track-title {
      font-size: calc(72 * var(--px));
    }

    [data-layout='compact'] .track-artists {
      margin-top: calc(8 * var(--px));
      font-size: calc(44 * var(--px));
    }

    /*
     * One row per Player, its cells lined up in columns across rows: rank, avatar, Nickname,
     * Title Guess, Artist Guess, the Grade slot (#87), Points won and total. The Nickname column
     * fits the longest Nickname, and each Guess keeps at least 300 canvas px. The Grade slot fits
     * the widest badge, Perfect, slant included.
     */
    .rows {
      --avatar-size: calc(56 * var(--px));
      --nickname-size: calc(30 * var(--px));
      display: grid;
      grid-template-columns:
        calc(56 * var(--px)) var(--avatar-size) minmax(0, max-content)
        repeat(2, minmax(calc(300 * var(--px)), 1fr))
        calc(180 * var(--px)) calc(80 * var(--px)) calc(90 * var(--px));
      gap: calc(16 * var(--px)) calc(20 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: calc(30 * var(--px));
    }

    [data-layout='compact'] .rows {
      row-gap: calc(10 * var(--px));
    }

    .row {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      align-items: center;
      padding-inline: calc(20 * var(--px));
      border-radius: calc(28 * var(--px));
      /* Opaque enough that the last rows still read over the dance floor. */
      background: rgb(42 15 85 / 85%);
    }

    .row .avatar {
      box-shadow: 0 0 calc(18 * var(--px)) var(--avatar-color);
      font-size: calc(26 * var(--px));
    }

    .who {
      display: flex;
      align-items: center;
      gap: calc(12 * var(--px));
      min-width: 0;
    }

    .who .nickname {
      text-align: left;
    }

    .guess {
      display: flex;
      align-items: center;
      gap: calc(10 * var(--px));
      min-width: 0;
      font-weight: 800;
      color: var(--field-color);
      white-space: nowrap;
    }

    .guess-text {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .guess .judgement {
      flex: none;
    }

    /* On the TV a right mark glows. */
    .judgement[data-judgement='right'] {
      text-shadow: 0 0 calc(12 * var(--px)) var(--right-color);
    }

    /* On the TV every tag keeps to the 26 canvas px floor, so it reads from across the room. */
    .guess .host-call {
      flex: none;
      margin: 0;
      font-size: calc(26 * var(--px));
    }

    /* A passed or empty field: no text to read, so it steps back. */
    .guess.no-text {
      opacity: 0.55;
      font-weight: 600;
    }

    .rank,
    .points,
    .total {
      font-family: var(--display);
      font-weight: 900;
    }

    .points,
    .total {
      text-align: right;
    }

    /* The Points won this Round in green, and the Session's total in white, so they read apart. */
    .points {
      color: var(--right-color);
    }

    .points.none {
      opacity: 0.55;
    }

    .grade-slot {
      display: flex;
      justify-content: center;
    }

    /* A Player who has played no Round yet: they joined during the last one or since. */
    .new-tag {
      flex: none;
      padding: 0 calc(12 * var(--px));
      border-radius: calc(20 * var(--px));
      background: var(--cyan);
      color: var(--stage);
      font-size: calc(26 * var(--px));
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }

    .voided {
      text-align: center;
    }

    .voided .hint {
      margin: calc(12 * var(--px)) 0 0;
    }

    .phase {
      margin: 0;
      font-size: calc(46 * var(--px));
      color: var(--muted);
    }

    /*
     * Every animation runs on the 120 BPM beat: one beat is 0.5 s, and the
     * bsOnBeat directive lines each one up with the server's clock. None runs
     * unless the OS allows motion.
     */
    @media (prefers-reduced-motion: no-preference) {
      .title {
        animation: beat 0.5s ease-out infinite;
      }

      .countdown span {
        animation: beat-number 0.5s ease-out infinite;
      }

      .avatar {
        animation: bob 1s ease-in-out infinite;
      }

      /* A Player pops in once when they join, off the beat loop. */
      .player {
        animation: pop 0.6s cubic-bezier(0.2, 1.6, 0.4, 1) both;
      }
    }

    @keyframes beat {
      0%,
      100% {
        transform: skewX(-9deg) scale(1);
      }
      12% {
        transform: skewX(-9deg) scale(1.04);
      }
    }

    @keyframes beat-number {
      0%,
      100% {
        transform: scale(1);
      }
      12% {
        transform: scale(1.04);
      }
    }

    @keyframes pop {
      from {
        transform: scale(0) rotate(-20deg);
      }
      70% {
        transform: scale(1.15) rotate(4deg);
      }
    }
  `,
})
export default class BoardPage {
  protected readonly session = injectSession('board');
  protected readonly snapshot = this.session.snapshot;
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
  protected readonly roomyPlayerCount = ROOMY_PLAYER_COUNT;
  protected readonly guessFields = GUESS_FIELDS;
  protected readonly fieldNames = GUESS_FIELD_NAMES;
  protected readonly label = guessLabel;
  /** The letter on a Player's avatar. */
  protected readonly initial = initialOf;
  protected readonly pointsWon = pointsWon;
  /** The server's clock minus this browser's, so animations follow the server's beat. */
  protected readonly clockOffset = clockOffsetOf(this.snapshot);
  /** The snapshot in Joining, before the first Round, and `undefined` in every other phase. */
  protected readonly joining = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.phase === 'joining' ? snapshot : undefined;
  });
  /** The seconds left in the Round, `null` outside one and until its track plays. */
  protected readonly countdown = injectCountdown(this.snapshot, this.clockOffset);
  /** Whether a Round is on: it shows the countdown, or that its track is starting. */
  protected readonly inRound = computed(() => this.snapshot()?.phase === 'round');
  /** Whether the Host voided the last Round: it shows no track, and scored nothing. */
  protected readonly voided = computed(() => this.snapshot()?.phase === 'voided');
  /** The revealed track: the server sends it only at the Reveal. */
  protected readonly reveal = computed(() => this.snapshot()?.reveal ?? undefined);
  /** Each Player's row at the Reveal, in the Standings order. */
  protected readonly revealRows = computed(() => revealRows(this.snapshot()));
  /** The Reveal's layout: `compact` once it has more Players than fit below the large cover. */
  protected readonly revealLayout = computed(() =>
    this.revealRows().length > ROOMY_PLAYER_COUNT ? 'compact' : 'roomy',
  );
  /** Each Player's card in the submission race, while a Round is on. */
  protected readonly raceCards = computed(() => raceCards(this.snapshot()));
  /** The final Standings at the Results, `undefined` in every other phase. */
  protected readonly results = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.phase === 'results' ? (snapshot.standings ?? []) : undefined;
  });

  constructor() {
    // The TV must not dim mid-Session.
    keepScreenAwake();
  }

  /** How many beats after the downbeat a row's Grade badge pops in, row by row down the Reveal. */
  protected gradeBeatOffset(rowIndex: number): number {
    return FIRST_GRADE_BEAT + rowIndex * GRADE_BEAT_STAGGER;
  }

  /** "No Players yet", "1 Player in", "6 Players in". */
  protected playerCount(count: number): string {
    if (count === 0) return 'No Players yet';
    return count === 1 ? '1 Player in' : `${count} Players in`;
  }
}
