import { Component, computed } from '@angular/core';
import { phaseLabel } from '../session/phase-label';
import { injectSnapshot } from '../session/session-socket';

/** Placeholder for the Host Console, opened on the Host's laptop at 127.0.0.1: shows the phase it receives. */
@Component({
  selector: 'bs-host-page',
  template: `
    <h1>Host Console</h1>
    <p data-phase>{{ phase() }}</p>
  `,
})
export default class HostPage {
  private readonly snapshot = injectSnapshot('host');
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
}
