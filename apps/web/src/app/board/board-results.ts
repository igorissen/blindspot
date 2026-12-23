import { Component, computed, input } from '@angular/core';
import type { BoardStanding } from '@blindspot/shared';
import { initialOf } from './initial';
import { OnBeat } from './on-beat';
import { podiumView } from './podium-view';

/**
 * The Results on the Board: the first three positions stand on a podium, second on the left,
 * first in the middle and third on the right, Players who share a position on the same step, and
 * everyone else is listed below it.
 */
@Component({
  selector: 'bs-board-results',
  imports: [OnBeat],
  template: `
    <div class="results">
      <h2 class="results-title">Final results</h2>
      <ol data-podium class="podium" aria-label="Podium">
        @for (step of view().podium; track step.place) {
          <li class="step" [attr.data-place]="step.place">
            <ul class="winners">
              @for (winner of step.players; track winner.nickname; let index = $index) {
                <li class="winner">
                  <span
                    aria-hidden="true"
                    data-player-avatar
                    class="avatar"
                    [style.--avatar-color]="winner.color"
                    [bsOnBeat]="clockOffset()"
                    [beatOffset]="index % 2"
                    >{{ initial(winner.nickname) }}</span
                  >
                  <span class="nickname">{{ winner.nickname }}</span>
                </li>
              }
            </ul>
            <div class="block">
              <span class="place">{{ step.place }}</span>
              <span class="total">{{ step.points }}</span>
              <span class="visually-hidden">points</span>
            </div>
          </li>
        }
      </ol>
      @if (view().rest.length > 0) {
        <ol data-rest class="rest" aria-label="Everyone else">
          @for (standing of view().rest; track standing.nickname) {
            <li class="standing">
              <span class="rank">{{ standing.rank }}</span>
              <span aria-hidden="true" class="avatar" [style.--avatar-color]="standing.color">{{
                initial(standing.nickname)
              }}</span>
              <span class="nickname">{{ standing.nickname }}</span>
              <span class="total">{{ standing.points }}</span>
            </li>
          }
        </ol>
      }
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }

    .avatar {
      display: flex;
      align-items: center;
      justify-content: center;
      width: var(--avatar-size);
      height: var(--avatar-size);
      border-radius: 50%;
      background: var(--avatar-color);
      box-shadow: 0 0 calc(40 * var(--px)) var(--avatar-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(var(--avatar-size) * 0.43);
    }

    .nickname {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: var(--nickname-size);
      font-weight: 800;
    }

    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* The Results: the podium centre stage, everyone else in a row below it. */
    .results {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(40 * var(--px));
      height: 100%;
      box-sizing: border-box;
      padding: calc(60 * var(--px)) calc(110 * var(--px)) calc(200 * var(--px));
    }

    .results-title {
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(88 * var(--px));
      transform: skewX(-9deg);
      text-shadow:
        calc(6 * var(--px)) calc(6 * var(--px)) 0 var(--cyan),
        calc(-5 * var(--px)) calc(-4 * var(--px)) 0 var(--pink);
    }

    /* Second on the left, first in the middle, third on the right, each step its own height. */
    .podium {
      flex: 1;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      gap: calc(30 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .step {
      --avatar-size: calc(130 * var(--px));
      --nickname-size: calc(34 * var(--px));
      --step-height: calc(200 * var(--px));
      --step-color: var(--cyan);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(24 * var(--px));
      width: calc(420 * var(--px));
    }

    .step[data-place='1'] {
      --avatar-size: calc(170 * var(--px));
      --step-height: calc(320 * var(--px));
      --step-color: var(--pink);
      order: 2;
    }

    .step[data-place='2'] {
      --step-height: calc(240 * var(--px));
      order: 1;
    }

    .step[data-place='3'] {
      --step-color: #ffd23f;
      order: 3;
    }

    .winners {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: calc(20 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .winner {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(12 * var(--px));
      min-width: 0;
      max-width: calc(200 * var(--px));
    }

    .block {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: var(--step-height);
      border-radius: calc(24 * var(--px)) calc(24 * var(--px)) 0 0;
      background: var(--step-color);
      box-shadow: 0 0 calc(60 * var(--px)) var(--step-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
    }

    .place {
      font-size: calc(110 * var(--px));
      line-height: 1;
    }

    .block .total {
      font-size: calc(40 * var(--px));
    }

    .rest {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: calc(16 * var(--px)) calc(50 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .rest .standing {
      --avatar-size: calc(48 * var(--px));
      --nickname-size: calc(26 * var(--px));
      display: grid;
      grid-template-columns: calc(40 * var(--px)) var(--avatar-size) auto auto;
      align-items: center;
      gap: calc(16 * var(--px));
      font-size: calc(30 * var(--px));
      font-weight: 800;
    }

    .rest .rank,
    .rest .total {
      font-family: var(--display);
      font-weight: 900;
    }

    /* On the 120 BPM beat, and only when the OS allows motion. */
    @media (prefers-reduced-motion: no-preference) {
      .winner .avatar {
        animation: bob 1s ease-in-out infinite;
      }

      /* Each podium step rises once. */
      .block {
        animation: rise 0.8s cubic-bezier(0.2, 1.2, 0.4, 1) both;
        transform-origin: bottom;
      }
    }

    @keyframes rise {
      from {
        transform: scaleY(0);
      }
    }

    @keyframes bob {
      0%,
      100% {
        transform: translateY(0);
      }
      50% {
        transform: translateY(calc(-10 * var(--px)));
      }
    }
  `,
})
export class BoardResults {
  /** The final Standings, best first. */
  readonly standings = input.required<BoardStanding[]>();
  /** The server's clock minus this browser's, so the avatars bob on the server's beat. */
  readonly clockOffset = input.required<number>();
  /** The letter on a Player's avatar. */
  protected readonly initial = initialOf;
  protected readonly view = computed(() => podiumView(this.standings()));
}
