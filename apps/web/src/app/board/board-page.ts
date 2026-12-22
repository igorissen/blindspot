import { Component, computed } from '@angular/core';
import { phaseLabel } from '../session/phase-label';
import { injectSession } from '../session/session-socket';

/** Placeholder for the Board, the shared display on the TV: shows the phase it receives. */
@Component({
  selector: 'bs-board-page',
  template: `
    <h1>Board</h1>
    @if (session.closedMessage(); as message) {
      <p role="alert">{{ message }}</p>
    } @else {
      <p data-phase>{{ phase() }}</p>
    }
  `,
})
export default class BoardPage {
  protected readonly session = injectSession('board');
  protected readonly phase = computed(() => phaseLabel(this.session.snapshot()));
}
