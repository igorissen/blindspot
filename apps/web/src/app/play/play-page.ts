import { Component, computed, effect, signal } from '@angular/core';
import { phaseLabel } from '../session/phase-label';
import { injectSession, PLAYER_TOKEN_KEY } from '../session/session-socket';

/**
 * The Player Controller, opened on each Player's phone at the laptop's LAN IP.
 * Before *Start Session* it says the game is not open yet; once joining opens,
 * it offers a nickname field and keeps the server-issued playerToken in
 * localStorage so a reload reconnects the Player (ADR 0004).
 */
@Component({
  selector: 'bs-play-page',
  template: `
    <h1>Player Controller</h1>
    <p data-phase>{{ phase() }}</p>

    @if (snapshot(); as snapshot) {
      @if (snapshot.you; as you) {
        <p>
          Signed in as <strong>{{ you.nickname }}</strong>
        </p>
        <p class="tip">Keep your screen on so you stay in the game.</p>
      } @else if (snapshot.phase === 'setup') {
        <p>The game is not open yet. Ask the Host to start the Session.</p>
      } @else {
        <form (submit)="join($event)">
          <label>
            Nickname
            <input
              name="nickname"
              type="text"
              [value]="nickname()"
              (input)="nickname.set($any($event.target).value)"
              minlength="1"
              maxlength="16"
              required
              autocomplete="off"
            />
          </label>
          <button type="submit">Join</button>
        </form>
        @if (joinError(); as error) {
          <p role="alert">{{ error }}</p>
        }
        <p class="tip">Keep your screen on so you stay in the game.</p>
      }
    }
  `,
})
export default class PlayPage {
  protected readonly session = injectSession('play');
  protected readonly snapshot = this.session.snapshot;
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
  protected readonly nickname = signal('');
  protected readonly joinError = signal<string | undefined>(undefined);

  constructor() {
    // Keep the token in localStorage as soon as the server issues one, so a
    // reload or a phone lock reconnects the Player instead of asking to join.
    effect(() => {
      const you = this.snapshot()?.you;
      if (you) localStorage.setItem(PLAYER_TOKEN_KEY, you.token);
    });
  }

  protected async join(event: Event): Promise<void> {
    event.preventDefault();
    this.joinError.set(undefined);
    const ack = await this.session.sendWithAck({
      type: 'joinSession',
      nickname: this.nickname().trim(),
    });
    if (!ack.ok) this.joinError.set(ack.error);
  }
}
