import { Component } from '@angular/core';

/**
 * The tag beside a Guess the Host overruled at the Reveal, on every display: its Judgement is the
 * Host's call, not the matching's.
 */
@Component({
  selector: 'bs-host-call-tag',
  template: 'Host call',
  host: { class: 'host-call', 'data-host-call': '' },
  styles: `
    :host {
      margin-inline-start: 0.4em;
      padding: 0 0.4em;
      border: 1px solid currentColor;
      border-radius: 999px;
      font-size: 0.7em;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      white-space: nowrap;
      vertical-align: middle;
    }
  `,
})
export class HostCallTag {}
