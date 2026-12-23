import { Component, computed, effect, signal } from '@angular/core';
import { NICKNAME_LIMITS } from '@blindspot/shared';
import { injectCountdown } from '../session/countdown';
import { phaseLabel } from '../session/phase-label';
import { injectSession, PLAYER_TOKEN_KEY } from '../session/session-socket';

/**
 * The Player Controller, opened on each Player's phone at the laptop's LAN IP.
 * Before *Start Session* it says the Session is not open yet; once joining opens,
 * it offers a Nickname field and keeps the server-issued playerToken in
 * localStorage so a reload reconnects the Player (ADR 0004). During a Round it
 * counts down, and at the Reveal it shows the track.
 */
@Component({
  selector: 'bs-play-page',
  template: `
    <h1>Player Controller</h1>
    <p data-phase>{{ phase() }}</p>

    @if (snapshot(); as snapshot) {
      @if (!snapshot.you && snapshot.phase === 'setup') {
        <p>The Session is not open yet. Ask the Host to start it.</p>
      } @else {
        @if (snapshot.you; as you) {
          <p>
            Joined as <strong>{{ you.nickname }}</strong>
          </p>
        } @else {
          <form (submit)="join($event)">
            <label>
              Nickname
              <input
                name="nickname"
                type="text"
                [value]="nickname()"
                (input)="nickname.set($any($event.target).value)"
                [minLength]="nicknameLimits.min"
                [maxLength]="nicknameLimits.max"
                required
                autocomplete="off"
              />
            </label>
            <button type="submit">Join</button>
          </form>
          @if (joinError(); as error) {
            <p role="alert">{{ error }}</p>
          }
        }
        @if (countdown() !== null) {
          <p>
            <span data-countdown>{{ countdown() }}</span> s left
          </p>
        }
        @if (snapshot.reveal; as track) {
          <figure data-reveal>
            @if (track.coverUrl) {
              <img [src]="track.coverUrl" alt="" width="240" height="240" />
            }
            <figcaption>
              <strong>{{ track.title }}</strong>
              <span>{{ track.artists.join(', ') }}</span>
            </figcaption>
          </figure>
        }
        <p class="tip">Keep your screen on so you stay in the Session.</p>
      }
    }
  `,
})
export default class PlayPage {
  protected readonly session = injectSession('play');
  protected readonly snapshot = this.session.snapshot;
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
  protected readonly countdown = injectCountdown(this.snapshot);
  protected readonly nickname = signal('');
  protected readonly joinError = signal<string | undefined>(undefined);
  protected readonly nicknameLimits = NICKNAME_LIMITS;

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
    // The server trims the Nickname and words any refusal.
    const ack = await this.session.sendWithAck({ type: 'joinSession', nickname: this.nickname() });
    if (!ack.ok) this.joinError.set(ack.error);
  }
}
