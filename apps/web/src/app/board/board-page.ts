import { Component, computed } from '@angular/core';
import { phaseLabel } from '../session/phase-label';
import { injectSession } from '../session/session-socket';

/** The Board, the shared display on the TV: shows the phase and the Players who joined. */
@Component({
  selector: 'bs-board-page',
  template: `
    <h1>Board</h1>
    @if (session.closedMessage(); as message) {
      <p role="alert">{{ message }}</p>
    } @else {
      <p data-phase>{{ phase() }}</p>
      @if (session.snapshot(); as snapshot) {
        @if (snapshot.players.length > 0) {
          <ul data-players>
            @for (player of snapshot.players; track player.nickname) {
              <li>
                <span
                  data-online-dot
                  [attr.data-online]="player.online"
                  [attr.aria-label]="player.online ? 'online' : 'offline'"
                  >●</span
                >
                {{ player.nickname }}
              </li>
            }
          </ul>
        }
      }
    }
  `,
})
export default class BoardPage {
  protected readonly session = injectSession('board');
  protected readonly phase = computed(() => phaseLabel(this.session.snapshot()));
}
