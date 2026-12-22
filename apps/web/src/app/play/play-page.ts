import { Component, computed } from '@angular/core';
import { phaseLabel } from '../session/phase-label';
import { injectSnapshot } from '../session/session-socket';

/** Placeholder for the Player Controller, opened on each Player's phone: shows the phase it receives. */
@Component({
  selector: 'bs-play-page',
  template: `
    <h1>Player Controller</h1>
    <p data-phase>{{ phase() }}</p>
  `,
})
export default class PlayPage {
  private readonly snapshot = injectSnapshot('play');
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
}
