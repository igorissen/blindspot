import { Component, computed } from '@angular/core';
import { phaseLabel } from '../session/phase-label';
import { injectSnapshot } from '../session/session-socket';

/** Placeholder for the Board, the shared display on the TV: shows the phase it receives. */
@Component({
  selector: 'bs-board-page',
  template: `
    <h1>Board</h1>
    <p data-phase>{{ phase() }}</p>
  `,
})
export default class BoardPage {
  private readonly snapshot = injectSnapshot('board');
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
}
