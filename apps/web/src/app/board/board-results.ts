import { Component, computed, input } from '@angular/core';
import { type BoardStanding, PLAYER_COLORS } from '@blindspot/shared';
import { initialOf } from '../session/initial';
import { OnBeat } from '../session/on-beat';
import { pointsLabel } from '../session/score-labels';
import { podiumView } from './podium-view';

/** The confetti's colours: the six neon colours of the "Board: final results" artboard. */
const CONFETTI_COLORS = PLAYER_COLORS.slice(0, 6);

/**
 * The confetti pieces, spread across the Stage, each its own width, falling at its own pace and
 * from its own point in the fall, so the 48 of them never fall in step.
 */
const CONFETTI = Array.from({ length: 48 }, (_, i) => ({
  left: `${(i * 41) % 100}%`,
  width: `calc(${10 + (i % 3) * 6} * var(--px))`,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  duration: `${(3 + (i % 5) * 0.6).toFixed(1)}s`,
  delay: `${-((i * 0.37) % 4).toFixed(2)}s`,
}));

/** When each step starts to rise: 3rd first, then 2nd, then 1st. */
const RISE_DELAYS: Record<number, string> = { 1: '0.9s', 2: '0.6s', 3: '0.3s' };

/**
 * The heading's size in canvas px by how many characters it has, so long or many Nicknames
 * shrink it: the first bound its length is within.
 */
const HEADING_SIZES = [
  { upTo: 14, size: 130 },
  { upTo: 24, size: 100 },
  { upTo: 40, size: 76 },
  { upTo: Infinity, size: 60 },
];

/**
 * The Results on the Board, from the "Board: final results" artboard (#116): who won as the
 * heading, then the first three ranks on a podium, second on the left, first in the middle and
 * third on the right, Players who share a rank on the same step, and everyone else in a strip
 * just above the dance floor. Spinning rays and falling confetti add to the Stage backdrop. The
 * heading slams in, the steps rise and the strip slides up, once; the avatars pulse on the beat;
 * nothing moves unless the OS allows motion.
 */
@Component({
  selector: 'bs-board-results',
  imports: [OnBeat],
  template: `
    <div data-rays aria-hidden="true" class="rays"></div>
    <div data-confetti aria-hidden="true" class="confetti">
      @for (piece of confetti; track $index) {
        <i
          [style.left]="piece.left"
          [style.width]="piece.width"
          [style.background]="piece.color"
          [style.animation-duration]="piece.duration"
          [style.animation-delay]="piece.delay"
        ></i>
      }
    </div>

    <div class="results">
      <h2 class="title results-title" [style.--heading-size]="headingSize()">
        {{ view().heading }}
      </h2>
      <ol data-podium class="podium" aria-label="Podium">
        @for (step of view().podium; track step.rank) {
          <li class="step" [attr.data-rank]="step.rank" [style.--sharing]="step.players.length">
            <ul class="winners">
              @for (winner of step.players; track winner.nickname) {
                <li class="winner">
                  <span
                    aria-hidden="true"
                    data-player-avatar
                    class="avatar"
                    [style.--avatar-color]="winner.color"
                    [bsOnBeat]="clockOffset()"
                    >{{ initial(winner.nickname) }}</span
                  >
                  <span class="nickname">{{ winner.nickname }}</span>
                </li>
              }
            </ul>
            <p data-step-points class="step-points">{{ points(step.points) }}</p>
            <div data-step-block class="block" [style.animation-delay]="riseDelay(step.rank)">
              <span class="step-rank">{{ step.rank }}</span>
            </div>
          </li>
        }
      </ol>
      @if (view().rest.length > 0) {
        <ol data-rest class="rest" aria-label="Everyone else">
          @for (standing of view().rest; track standing.nickname; let index = $index) {
            <li class="standing" [style.animation-delay]="slideDelay(index)">
              <span class="rank">{{ standing.rank }}</span>
              <span class="nickname">{{ standing.nickname }}</span>
              <span class="total">{{ points(standing.points) }}</span>
            </li>
          }
        </ol>
      }
    </div>
  `,
  styleUrl: './board-shared.css',
  styles: `
    :host {
      display: contents;
    }

    /* Slowly spinning pink rays, centred behind the podium. Under reduced motion, none. */
    .rays {
      position: absolute;
      left: 50%;
      top: calc(520 * var(--px));
      width: calc(2400 * var(--px));
      height: calc(2400 * var(--px));
      margin: calc(-1200 * var(--px)) 0 0 calc(-1200 * var(--px));
      background: repeating-conic-gradient(rgb(255 46 147 / 16%) 0 10deg, transparent 10deg 20deg);
      display: none;
    }

    /* Confetti falling over the whole Stage. Under reduced motion, none. */
    .confetti {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
      display: none;
    }

    .confetti i {
      position: absolute;
      top: 0;
      height: calc(26 * var(--px));
      border-radius: calc(3 * var(--px));
      transform: translateY(calc(-200 * var(--px)));
    }

    /*
     * The heading, the podium and the strip, above the dance floor, which its tilt draws about 90
     * canvas px tall: the podium takes the height the heading and the strip leave, and its steps
     * shrink to fit it.
     */
    .results {
      position: absolute;
      inset: 0 0 calc(100 * var(--px));
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(20 * var(--px));
      box-sizing: border-box;
      padding-top: calc(40 * var(--px));
    }

    /* Its box stays 110 canvas px in from each side, so its slant stays on the Stage too. */
    .results-title {
      flex: none;
      max-width: calc(100% - 220 * var(--px));
      font-size: calc(var(--heading-size) * var(--px));
      line-height: 1.05;
      text-align: center;
      text-wrap: balance;
      overflow-wrap: anywhere;
    }

    /* Second on the left, first in the middle, third on the right, each step its own height. */
    .podium {
      flex: 1 1 0;
      min-height: 0;
      max-width: 100%;
      box-sizing: border-box;
      display: flex;
      justify-content: center;
      gap: calc(26 * var(--px));
      margin: 0;
      padding: 0 calc(110 * var(--px));
      list-style: none;
    }

    /* Wide enough for each Player who shares the step, side by side. */
    .step {
      --avatar-size: calc(140 * var(--px));
      --nickname-size: calc(44 * var(--px));
      --step-height: calc(180 * var(--px));
      --step-color: var(--gold);
      flex: 0 1 auto;
      min-width: 0;
      width: max(
        calc(380 * var(--px)),
        calc((var(--sharing) * 250 + (var(--sharing) - 1) * 20) * var(--px))
      );
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      align-items: center;
      gap: calc(14 * var(--px));
    }

    .step[data-rank='1'] {
      --step-height: calc(340 * var(--px));
      --step-color: var(--pink);
      order: 2;
    }

    .step[data-rank='2'] {
      --step-height: calc(250 * var(--px));
      --step-color: var(--cyan);
      order: 1;
    }

    .step[data-rank='3'] {
      order: 3;
    }

    .winners {
      flex: none;
      align-self: stretch;
      display: flex;
      justify-content: center;
      gap: calc(20 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .winner {
      flex: 0 1 calc(250 * var(--px));
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(14 * var(--px));
    }

    /* A Player alone on a step has all of its width for their Nickname. */
    .winner:only-child {
      flex-basis: 100%;
    }

    .winner .avatar {
      box-shadow: 0 0 calc(50 * var(--px)) var(--avatar-color);
    }

    .step-points {
      flex: none;
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(40 * var(--px));
      line-height: 1.2;
      color: var(--gold);
    }

    /*
     * The step itself, holding only its rank: it gives up height first when space is short, each
     * step in the same proportion, so 1st stays the tallest and 3rd the shortest.
     */
    .block {
      flex: 0 1 var(--step-height);
      min-height: calc(var(--step-height) * 0.45);
      container-type: size;
      align-self: stretch;
      display: flex;
      justify-content: center;
      box-sizing: border-box;
      padding-top: min(calc(20 * var(--px)), 6cqh);
      border-radius: calc(24 * var(--px)) calc(24 * var(--px)) 0 0;
      background: var(--step-color);
      box-shadow: 0 0 calc(60 * var(--px)) var(--step-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      transform-origin: bottom;
    }

    .step-rank {
      font-size: min(calc(110 * var(--px)), 85cqh);
      line-height: 1;
    }

    /* Everyone below 3rd, on a dark strip across the Stage, just above the dance floor. */
    .rest {
      flex: none;
      align-self: stretch;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: calc(8 * var(--px)) calc(60 * var(--px));
      margin: 0;
      padding: calc(18 * var(--px)) calc(24 * var(--px));
      background: rgb(10 2 24 / 82%);
      font-size: calc(34 * var(--px));
      list-style: none;
    }

    .rest .standing {
      --nickname-size: 1em;
      display: flex;
      align-items: baseline;
      gap: 0.5em;
      min-width: 0;
      max-width: 100%;
    }

    .rest .rank {
      color: var(--muted);
    }

    .rest .total {
      flex: none;
      font-weight: 800;
      color: var(--gold);
    }

    /*
     * Each element's own style is its final look, so under reduced motion everything shows as it
     * ends: the heading slams in, the steps rise and the strip slides up, once; the avatars pulse
     * on the 120 BPM beat, and the rays spin and the confetti falls, for as long as the screen
     * shows.
     */
    @media (prefers-reduced-motion: no-preference) {
      .rays {
        display: block;
        animation: rays 20s linear infinite;
      }

      .confetti {
        display: block;
      }

      .confetti i {
        animation: fall linear infinite;
      }

      .results-title {
        animation: slam 0.7s cubic-bezier(0.2, 1.4, 0.4, 1) both;
      }

      .winner .avatar {
        animation: beat 0.5s ease-out infinite;
      }

      .block {
        animation: rise 0.8s cubic-bezier(0.2, 1.3, 0.4, 1) both;
      }

      .rest .standing {
        animation: slide-up 0.5s ease-out both;
      }
    }

    @keyframes rays {
      to {
        transform: rotate(360deg);
      }
    }

    @keyframes fall {
      from {
        transform: translateY(calc(-200 * var(--px))) rotate(0);
      }
      to {
        transform: translateY(calc(1300 * var(--px))) rotate(720deg);
      }
    }

    @keyframes slam {
      from {
        transform: scale(2) skewX(-9deg);
        opacity: 0;
      }
      60% {
        transform: scale(0.95) skewX(-9deg);
        opacity: 1;
      }
    }

    @keyframes beat {
      0%,
      100% {
        transform: scale(1);
      }
      12% {
        transform: scale(1.08);
      }
    }

    @keyframes rise {
      from {
        transform: scaleY(0);
      }
    }

    @keyframes slide-up {
      from {
        transform: translateY(calc(40 * var(--px)));
        opacity: 0;
      }
    }
  `,
})
export class BoardResults {
  /** The final Standings, best first. */
  readonly standings = input.required<BoardStanding[]>();
  /** The server's clock minus this browser's, so the avatars pulse on the server's beat. */
  readonly clockOffset = input.required<number>();

  protected readonly confetti = CONFETTI;
  /** The letter on a Player's avatar. */
  protected readonly initial = initialOf;
  protected readonly points = pointsLabel;
  protected readonly view = computed(() => podiumView(this.standings()));
  protected readonly headingSize = computed(() => {
    const { length } = this.view().heading;
    return HEADING_SIZES.find(({ upTo }) => length <= upTo)!.size;
  });

  /** When a step starts to rise, by its rank. */
  protected riseDelay(rank: number): string {
    return RISE_DELAYS[rank];
  }

  /** When an entry of the strip slides up: one after another, once the podium has risen. */
  protected slideDelay(index: number): string {
    return `${(1.5 + index * 0.15).toFixed(2)}s`;
  }
}
