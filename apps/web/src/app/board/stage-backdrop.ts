import { Component, input } from '@angular/core';
import { PLAYER_COLORS } from '@blindspot/shared';
import { OnBeat } from '../session/on-beat';

/** The six Player colors the dance-party canvas shows, which the dance floor uses. */
const CANVAS_COLORS = PLAYER_COLORS.slice(0, 6);

/** Stepping through the colors 7 at a time keeps neighbouring tiles, in a row and across rows, apart. */
const TILE_COLOR_STEP = 7;

/** The dance floor's tiles, each in a canvas color and flashing on every other beat. */
const FLOOR_TILES = Array.from({ length: 32 }, (_, index) => ({
  color: CANVAS_COLORS[(index * TILE_COLOR_STEP) % CANVAS_COLORS.length],
  beatOffset: index % 2,
}));

/**
 * The Board's backdrop from the dance-party canvas (#13): two sweeping light
 * beams and a dance floor of flashing tiles, all on the 120 BPM beat. It sizes
 * itself in the Board's canvas pixels (`--px`) and sits behind the Board's content.
 */
@Component({
  selector: 'bs-stage-backdrop',
  imports: [OnBeat],
  template: `
    <div aria-hidden="true" class="beam beam-pink" [bsOnBeat]="clockOffset()"></div>
    <div aria-hidden="true" class="beam beam-cyan" [bsOnBeat]="clockOffset()"></div>
    <div aria-hidden="true" class="floor">
      @for (tile of floorTiles; track $index) {
        <div
          class="tile"
          [style.background]="tile.color"
          [bsOnBeat]="clockOffset()"
          [beatOffset]="tile.beatOffset"
        ></div>
      }
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }

    .beam {
      position: absolute;
      top: calc(-200 * var(--px));
      width: calc(260 * var(--px));
      height: calc(1300 * var(--px));
      transform-origin: 50% 0;
      filter: blur(calc(30 * var(--px)));
    }

    .beam-pink {
      left: calc(380 * var(--px));
      background: linear-gradient(180deg, rgb(255 46 147 / 55%), rgb(255 46 147 / 0%));
    }

    .beam-cyan {
      left: calc(1300 * var(--px));
      background: linear-gradient(180deg, rgb(31 229 255 / 50%), rgb(31 229 255 / 0%));
    }

    .floor {
      position: absolute;
      inset: auto 0 0;
      height: calc(200 * var(--px));
      display: grid;
      grid-template-columns: repeat(16, minmax(0, 1fr));
      gap: calc(6 * var(--px));
      padding: 0 calc(6 * var(--px));
      transform: perspective(calc(600 * var(--px))) rotateX(55deg);
      transform-origin: 50% 100%;
    }

    .tile {
      border-radius: calc(4 * var(--px));
      opacity: 0.4;
    }

    @media (prefers-reduced-motion: no-preference) {
      .beam-pink {
        animation: beam 4s ease-in-out infinite;
      }

      .beam-cyan {
        animation: beam 4s ease-in-out infinite reverse;
      }

      .tile {
        animation: tile 1s ease-in-out infinite;
      }
    }

    @keyframes beam {
      0%,
      100% {
        transform: rotate(-18deg);
      }
      50% {
        transform: rotate(18deg);
      }
    }

    @keyframes tile {
      0%,
      100% {
        opacity: 0.12;
      }
      50% {
        opacity: 0.75;
      }
    }
  `,
})
export class StageBackdrop {
  /** The server's clock minus this browser's, so the backdrop follows the server's beat. */
  readonly clockOffset = input.required<number>();
  protected readonly floorTiles = FLOOR_TILES;
}
