import { Component, computed, input } from '@angular/core';
import type { Judgement } from '@blindspot/shared';
import { JUDGEMENT_MARKS } from './guess-fields';

/**
 * The mark beside a Guess at the Reveal on every display: ✓ right, ✗ wrong or – passed, read out
 * by its name.
 */
@Component({
  selector: 'bs-judgement-mark',
  template: '{{ mark().symbol }}',
  host: {
    class: 'judgement',
    role: 'img',
    '[attr.data-judgement]': 'judgement()',
    '[attr.aria-label]': 'mark().name',
  },
  styles: `
    :host([data-judgement='right']) {
      color: var(--right-color);
    }

    :host([data-judgement='wrong']) {
      color: var(--wrong-color);
    }
  `,
})
export class JudgementMark {
  readonly judgement = input.required<Judgement>();
  protected readonly mark = computed(() => JUDGEMENT_MARKS[this.judgement()]);
}
