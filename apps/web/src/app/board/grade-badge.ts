import { Component, input } from '@angular/core';
import type { Grade } from '@blindspot/shared';
import { GRADE_NAMES } from '../session/score-labels';

/**
 * A Player's Grade for the Round in their row of the Board's Reveal: a slanted pill in the Grade's
 * own colours, as the dance-party canvas draws it (#13). It pops in once, unless the OS asks for
 * reduced motion; put it on the beat with `bsOnBeat`. It takes the Board's theme from the page:
 * `--px`, `--display` and `--stage`, and its Grade's accent from the global styles.
 */
@Component({
  selector: 'bs-grade-badge',
  template: '{{ names[grade()] }}',
  host: { '[attr.data-grade]': 'grade()' },
  styles: `
    :host {
      display: inline-block;
      padding: calc(8 * var(--px)) calc(18 * var(--px));
      border-radius: 999px;
      background: var(--grade-background);
      color: var(--grade-color);
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(26 * var(--px));
      white-space: nowrap;
      transform: skewX(-9deg);
    }

    /* Each Grade's accent, from the global styles, as the Player Controller shows it too. */
    :host {
      --grade-background: var(--grade-accent);
      --grade-color: var(--stage);
    }

    :host([data-grade='missed']) {
      --grade-background: rgb(255 255 255 / 10%);
      --grade-color: var(--grade-accent);
    }

    @media (prefers-reduced-motion: no-preference) {
      :host {
        animation: grade-pop 0.5s cubic-bezier(0.2, 1.6, 0.4, 1) both;
      }
    }

    /* Scales up from nothing with a slight turn and overshoot, keeping the slant. */
    @keyframes grade-pop {
      from {
        transform: skewX(-9deg) scale(0) rotate(-12deg);
      }
      70% {
        transform: skewX(-9deg) scale(1.15) rotate(3deg);
      }
      to {
        transform: skewX(-9deg);
      }
    }
  `,
})
export class GradeBadge {
  readonly grade = input.required<Grade>();
  protected readonly names = GRADE_NAMES;
}
