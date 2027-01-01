import { Component, computed, input } from '@angular/core';
import { type OwnPlayer, type OwnStanding, PLAYER_COLORS, type Winner } from '@blindspot/shared';
import { OnBeat } from '../session/on-beat';
import { pointsLabel } from '../session/score-labels';
import { PhoneHeader } from './phone-header';

/** The confetti's colours: the six neon colours of the "Phone: final results" artboard. */
const CONFETTI_COLORS = PLAYER_COLORS.slice(0, 6);

/**
 * The confetti pieces, spread across the screen, each falling at its own pace and from its own
 * point in the fall, so the 18 of them never fall in step.
 */
const CONFETTI = Array.from({ length: 18 }, (_, i) => ({
  left: `${(i * 53) % 100}%`,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  duration: `${2.6 + (i % 4) * 0.5}s`,
  delay: `${-((i * 0.41) % 3)}s`,
}));

/** Nicknames as a sentence lists them: "Léa", "Léa and Sam", "Léa, Sam and Noor". */
const NAME_LIST = new Intl.ListFormat('en-GB', { style: 'long', type: 'conjunction' });

/**
 * The Player Controller at the Results, from the "Phone: final results" artboard (#113): the
 * Player's header, where they finished in a circle of their own neon colour, out of how many
 * Players and with how many points, and who won. A Player who won is cheered instead, and sees
 * only the others they are tied with, if any. Confetti falls behind it all. The circle pops in and
 * its number pulses on the beat, then the points and the Winner card slide up; nothing moves
 * unless the OS allows motion.
 */
@Component({
  selector: 'bs-phone-results',
  imports: [OnBeat, PhoneHeader],
  template: `
    <div data-confetti class="confetti" aria-hidden="true">
      @for (piece of confetti; track $index) {
        <i
          [style.left]="piece.left"
          [style.background]="piece.color"
          [style.animation-duration]="piece.duration"
          [style.animation-delay]="piece.delay"
        ></i>
      }
    </div>

    <div class="results">
      <bs-phone-header [you]="you()" [withPoints]="false" />

      <p data-rank-heading class="rank-heading">{{ won() ? 'You won!' : 'You finished' }}</p>
      <div data-rank-circle class="rank-circle" [style.--player-color]="you().color">
        <span data-final-rank class="rank" [bsOnBeat]="clockOffset()" [beatOffset]="4">{{
          standing().rank
        }}</span>
      </div>
      <p data-final-points class="final-points">
        out of <b>{{ standing().playerCount }}</b>, with <b>{{ points() }}</b>
      </p>

      @if (winnerCard(); as card) {
        <div data-winner-card class="winner-card">
          <p data-winner-label class="winner-label">{{ card.label }}</p>
          <p data-winners class="winners">{{ card.names }}</p>
        </div>
      }

      <p class="thanks">Thanks for playing. The Host can start a new Session.</p>
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }

    /* Behind everything on the screen, the Player Controller's shell included. */
    .confetti {
      position: fixed;
      inset: 0;
      z-index: -1;
      overflow: hidden;
      pointer-events: none;
      /* Under reduced motion no confetti falls, so none shows. */
      display: none;
    }

    .confetti i {
      position: absolute;
      top: 0;
      width: 9px;
      height: 16px;
      border-radius: 2px;
      transform: translateY(-60px);
    }

    .results {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }

    p {
      margin: 0;
    }

    bs-phone-header {
      align-self: stretch;
      text-align: start;
    }

    .rank-heading {
      margin-top: 70px;
      font-size: 20px;
      color: var(--muted);
    }

    /* The final rank, in a circle of the Player's own neon colour, glowing in it. */
    .rank-circle {
      flex: none;
      margin-top: 10px;
      width: 230px;
      height: 230px;
      border-radius: 50%;
      background: var(--player-color);
      box-shadow: 0 0 70px color-mix(in srgb, var(--player-color) 70%, transparent);
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .rank {
      font-family: var(--display);
      font-weight: 900;
      font-size: 130px;
      line-height: 1;
      color: var(--stage);
    }

    .final-points {
      margin-top: 30px;
      font-size: 22px;
      font-weight: 700;
    }

    /* With no Winner card, the thanks take the bottom of the screen themselves. */
    .final-points + .thanks {
      margin-top: auto;
      padding-top: 18px;
    }

    /* Who won, on a translucent card near the bottom: Nicknames wrap, never overflow. */
    .winner-card {
      align-self: stretch;
      margin-top: auto;
      padding: 18px;
      border-radius: 18px;
      background: rgb(255 255 255 / 7%);
    }

    .winner-label {
      font-size: 15px;
      color: var(--muted);
    }

    .winners {
      margin-top: 4px;
      font-family: var(--display);
      font-weight: 900;
      font-size: 28px;
      line-height: 1.15;
      color: var(--title-color);
      overflow-wrap: anywhere;
      transform: skewX(-9deg);
    }

    .thanks {
      margin-top: 18px;
      font-size: 15px;
      color: var(--muted);
    }

    /*
     * Each element's own style is its final look, so under reduced motion everything shows as it
     * ends: the circle pops in, then the points and the card slide up, once; the rank pulses on
     * the 120 BPM beat, and confetti falls, for as long as the screen shows.
     */
    @media (prefers-reduced-motion: no-preference) {
      .confetti {
        display: block;
      }

      .confetti i {
        animation: fall linear infinite;
      }

      .rank-circle {
        animation: rank 0.8s cubic-bezier(0.2, 1.4, 0.4, 1) both;
      }

      .rank {
        animation: beat 0.5s ease-out infinite;
      }

      .final-points {
        animation: up 0.5s ease-out 0.6s both;
      }

      .winner-card {
        animation: up 0.5s ease-out 0.9s both;
      }
    }

    @keyframes fall {
      from {
        transform: translateY(-60px) rotate(0);
      }
      to {
        transform: translateY(900px) rotate(540deg);
      }
    }

    @keyframes rank {
      from {
        transform: scale(0) rotate(-30deg);
      }
      65% {
        transform: scale(1.15) rotate(6deg);
      }
    }

    @keyframes beat {
      0%,
      100% {
        transform: scale(1);
      }
      12% {
        transform: scale(1.05);
      }
    }

    @keyframes up {
      from {
        transform: translateY(30px);
        opacity: 0;
      }
    }
  `,
})
export class PhoneResults {
  /** The Player this phone belongs to. */
  readonly you = input.required<OwnPlayer>();
  /** The Player's final rank and points, with how many Players the final Standings rank. */
  readonly standing = input.required<OwnStanding>();
  /** Every Player at rank 1, in Standings order. */
  readonly winners = input.required<Winner[]>();
  /** The server's clock minus this browser's, so the rank pulses on the server's beat. */
  readonly clockOffset = input.required<number>();

  protected readonly confetti = CONFETTI;
  protected readonly won = computed(() => this.standing().rank === 1);
  protected readonly points = computed(() => pointsLabel(this.standing().points));

  /**
   * Who won, as the card says it: every winner, or, to a Player who won, the others they are tied
   * with; none when the Player won alone, as the card would only repeat them.
   */
  protected readonly winnerCard = computed(() => {
    const won = this.won();
    const shown = won
      ? this.winners().filter(({ nickname }) => nickname !== this.you().nickname)
      : this.winners();
    if (shown.length === 0) return null;
    const names = NAME_LIST.format(shown.map(({ nickname }) => nickname));
    return {
      label: cardLabel(won, shown.length),
      names: `${names}, ${pointsLabel(shown[0].points)}`,
    };
  });
}

/** The Winner card's label: who it lists, to a Player who won or to one who didn't. */
function cardLabel(won: boolean, shown: number): string {
  if (won) return 'Tied with';
  return shown === 1 ? 'Winner' : 'Winners';
}
