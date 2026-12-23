import { Component, computed, effect, linkedSignal, signal } from '@angular/core';
import {
  GUESS_FIELDS,
  type GuessField,
  MAX_GUESS_LENGTH,
  NICKNAME_LIMITS,
  type PlayerGuesses,
} from '@blindspot/shared';
import { injectCountdown } from '../session/countdown';
import { GUESS_FIELD_NAMES, guessLabel } from '../session/guess-label';
import { phaseLabel } from '../session/phase-label';
import { injectSession, PLAYER_TOKEN_KEY } from '../session/session-socket';

/**
 * The Player Controller, opened on each Player's phone at the laptop's LAN IP.
 * Before *Start Session* it says the Session is not open yet; once joining opens,
 * it offers a Nickname field and keeps the server-issued playerToken in
 * localStorage so a reload reconnects the Player (ADR 0004). During a Round it
 * counts down and, once the track plays, offers the "Stacked" layout of the
 * dance-party canvas (#13): a Title field above an Artist field, each with its
 * own Send and Pass, locked once either is used. At the Reveal it shows the
 * track and every Player's Guesses.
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
        @if (guessing(); as guesses) {
          @for (field of guessFields; track field) {
            <section [attr.data-guess-field]="field" [class]="field">
              @if (guesses[field]; as made) {
                <p>
                  {{ fieldNames[field] }}: <strong>{{ label(made) }}</strong>
                </p>
              } @else {
                <form (submit)="sendGuess($event, field)">
                  <label>
                    {{ fieldNames[field] }}
                    <input
                      type="text"
                      autocomplete="off"
                      autocapitalize="off"
                      [maxLength]="maxGuessLength"
                      [value]="drafts()[field]"
                      (input)="setDraft(field, $any($event.target).value)"
                    />
                  </label>
                  <button type="submit" [disabled]="!drafts()[field].trim() || pending()[field]">
                    Send
                  </button>
                  <button type="button" [disabled]="pending()[field]" (click)="passGuess(field)">
                    Pass
                  </button>
                </form>
              }
            </section>
          }
          @if (guessError(); as error) {
            <p role="alert">{{ error }}</p>
          }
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
        @if (snapshot.revealedGuesses; as everyone) {
          <ul data-revealed-guesses aria-label="Guesses">
            @for (player of everyone; track player.nickname) {
              <li>
                <strong>{{ player.nickname }}</strong>
                @for (field of guessFields; track field) {
                  <span [class]="field">
                    {{ fieldNames[field] }} {{ label(player.guesses[field]) }}
                  </span>
                }
              </li>
            }
          </ul>
        }
        <p class="tip">Keep your screen on so you stay in the Session.</p>
      }
    }
  `,
  styles: `
    /* Pink always means Title, and cyan always means Artist (#13). */
    .title {
      --field-color: #ff2e93;
    }

    .artist {
      --field-color: #1fe5ff;
    }

    [data-guess-field] {
      border-left: 4px solid var(--field-color);
      padding-left: 8px;
    }

    [data-revealed-guesses] span {
      border-bottom: 2px solid var(--field-color);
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
  protected readonly guessFields = GUESS_FIELDS;
  protected readonly fieldNames = GUESS_FIELD_NAMES;
  protected readonly maxGuessLength = MAX_GUESS_LENGTH;
  protected readonly label = guessLabel;
  /** What the Player has typed in each field and not sent yet, emptied when a new Round starts. */
  protected readonly drafts = linkedSignal<number | undefined, Record<GuessField, string>>({
    source: () => this.snapshot()?.round?.number,
    computation: () => ({ title: '', artist: '' }),
  });
  /** The fields whose Send or Pass awaits the server's answer, so a double tap sends once. */
  protected readonly pending = signal<Record<GuessField, boolean>>({ title: false, artist: false });
  protected readonly guessError = signal<string | undefined>(undefined);

  /** The Player's Guesses while they can guess: in a Round, once its track plays (PRD #29). */
  protected readonly guessing = computed((): PlayerGuesses | undefined => {
    const snapshot = this.snapshot();
    if (snapshot?.phase !== 'round' || snapshot.round?.roundEndsAt == null) return undefined;
    return snapshot.yourGuesses ?? undefined;
  });

  constructor() {
    // Keep the token in localStorage as soon as the server issues one, so a
    // reload or a phone lock reconnects the Player instead of asking to join.
    effect(() => {
      const you = this.snapshot()?.you;
      if (you) localStorage.setItem(PLAYER_TOKEN_KEY, you.token);
    });
  }

  protected setDraft(field: GuessField, text: string): void {
    this.drafts.update((drafts) => ({ ...drafts, [field]: text }));
  }

  /** Sends the typed Guess for `field`, which locks it. The server trims it. */
  protected sendGuess(event: Event, field: GuessField): void {
    event.preventDefault();
    const text = this.drafts()[field];
    if (!text.trim()) return;
    void this.guess(field, { type: 'sendGuess', field, text });
  }

  /** Passes `field`, which locks it. */
  protected passGuess(field: GuessField): void {
    void this.guess(field, { type: 'passGuess', field });
  }

  private async guess(
    field: GuessField,
    command:
      | { type: 'sendGuess'; field: GuessField; text: string }
      | { type: 'passGuess'; field: GuessField },
  ): Promise<void> {
    this.guessError.set(undefined);
    this.pending.update((pending) => ({ ...pending, [field]: true }));
    const ack = await this.session.sendWithAck(command);
    this.pending.update((pending) => ({ ...pending, [field]: false }));
    if (!ack.ok) this.guessError.set(ack.error);
  }

  protected async join(event: Event): Promise<void> {
    event.preventDefault();
    this.joinError.set(undefined);
    // The server trims the Nickname and words any refusal.
    const ack = await this.session.sendWithAck({ type: 'joinSession', nickname: this.nickname() });
    if (!ack.ok) this.joinError.set(ack.error);
  }
}
