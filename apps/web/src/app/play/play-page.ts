import { Component, computed, effect, linkedSignal, signal } from '@angular/core';
import {
  GUESS_FIELDS,
  type GuessCommand,
  type GuessField,
  MAX_GUESS_LENGTH,
  NICKNAME_LIMITS,
  type PlayerDrafts,
  type PlayerGuesses,
} from '@blindspot/shared';
import { injectCountdown } from '../session/countdown';
import { HostCallTag } from '../session/host-call-tag';
import { JudgementMark } from '../session/judgement-mark';
import { GUESS_FIELD_NAMES, guessLabel, perField } from '../session/guess-fields';
import { phaseLabel } from '../session/phase-label';
import { GRADE_NAMES, pointsLabel, pointsWon, pointsWonLabel } from '../session/score-labels';
import { injectSession, PLAYER_TOKEN_KEY } from '../session/session-socket';

/**
 * The Player Controller, opened on each Player's phone at the laptop's LAN IP.
 * Before *Start Session* it says the Session is not open yet; once joining opens,
 * it offers a Nickname field and keeps the server-issued playerToken in
 * localStorage so a reload reconnects the Player (ADR 0004). During a Round it
 * counts down and, once the track plays, offers the "Stacked" layout of the
 * dance-party canvas (#13): a Title field above an Artist field, each with its
 * own Send and Pass, locked once either is used. What the Player types goes to the server as a
 * draft, auto-submitted if the Round ends before they send it. At the Reveal it shows the
 * track, the Player's own points, grade and rank, and every Player's Guesses and points. A Player
 * who joined during a Round is told they play from the next one. At the Results it shows the
 * Player's final rank. A voided Round shows it was skipped and scored nothing. A Player the Host
 * removes is told so, then offered the join screen again. A Player whose stored token the server no
 * longer knows, after a restart or a New Session, is told their Session ended and offered the join screen.
 * A Player whose phone lost their token, and who types their Nickname while they are offline, is
 * offered *Rejoin as …?*, which keeps their Points under a new token, even at the Results, where it
 * shows their final rank; a phone still holding the old token is then told the Player rejoined on
 * another phone.
 */
@Component({
  selector: 'bs-play-page',
  imports: [HostCallTag, JudgementMark],
  template: `
    <h1>Player Controller</h1>
    <p data-phase>{{ phase() }}</p>

    @if (snapshot(); as snapshot) {
      @if (sessionEnded() && !removed()) {
        <p role="alert">This game has ended. Join the new one.</p>
      }
      @if (rejoinedElsewhere()) {
        <p role="alert">Rejoined on another phone.</p>
      }
      @if (removed()) {
        <p role="alert">Removed by the Host</p>
        <button type="button" (click)="removed.set(false)">Back to the join screen</button>
      } @else if (!snapshot.you && snapshot.phase === 'setup') {
        <p>The Session is not open yet. Ask the Host to start it.</p>
      } @else {
        @if (snapshot.you; as you) {
          <p>
            Joined as <strong>{{ you.nickname }}</strong>
          </p>
        } @else {
          @if (snapshot.phase === 'results') {
            <p>This Session has ended. Join the next one when the Host starts it.</p>
            <p>Lost your place? Type your Nickname to see your final rank.</p>
          }
          <form (submit)="join($event)">
            <label>
              Nickname
              <input
                name="nickname"
                type="text"
                [value]="nickname()"
                (input)="editNickname($any($event.target).value)"
                [minLength]="nicknameLimits.min"
                [maxLength]="nicknameLimits.max"
                required
                autocomplete="off"
              />
            </label>
            <button type="submit">
              {{ snapshot.phase === 'results' ? 'Find my rank' : 'Join' }}
            </button>
          </form>
          @if (rejoinAs(); as held) {
            <p role="alert">Rejoin as {{ held }}?</p>
            <button type="button" (click)="rejoin(held)">Rejoin</button>
          } @else if (joinError(); as error) {
            <p role="alert">{{ error }}</p>
          }
        }
        @if (countdown() !== null) {
          <p>
            <span data-countdown>{{ countdown() }}</span> s left
          </p>
        }
        <!-- Only a Player who took part in the voided Round has Guesses of their own in it. -->
        @if (snapshot.phase === 'voided' && snapshot.yourGuesses) {
          <p data-voided>Skipped, no points</p>
        }
        @if (joinedMidRound()) {
          <p data-joined-mid-round>You joined during this Round: you play from the next one.</p>
        }
        @if (guessing(); as guesses) {
          @for (field of guessFields; track field) {
            <section [attr.data-guess-field]="field" [attr.data-field]="field">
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
        @if (snapshot.phase === 'results' && snapshot.yourStanding; as standing) {
          <p data-final-rank>
            @if (standing.rank === 1) {
              <strong>You won!</strong>
            }
            Final rank {{ standing.rank }} · {{ pointsLabel(standing.points) }}
          </p>
        } @else if (snapshot.yourStanding; as standing) {
          <p data-your-score>
            @if (yourRoundScore(); as score) {
              <strong>{{ gradeNames[score.grade] }}</strong> · {{ pointsWonLabel(score.points) }} ·
            }
            Rank {{ standing.rank }} · {{ pointsLabel(standing.points) }} in all
          </p>
        }
        @if (snapshot.revealedGuesses; as everyone) {
          <ul data-revealed-guesses aria-label="Guesses">
            @for (player of everyone; track player.nickname) {
              <li>
                <strong>{{ player.nickname }}</strong>
                @for (field of guessFields; track field) {
                  <span [attr.data-field]="field">
                    {{ fieldNames[field] }} {{ label(player.guesses[field]) }}
                    @if (player.judgements; as judged) {
                      <bs-judgement-mark [judgement]="judged[field]" />
                    }
                    @if (player.hostCalls[field]) {
                      <bs-host-call-tag />
                    }
                  </span>
                }
                @if (player.score; as score) {
                  <span data-points>{{ pointsWon(score.points) }}</span>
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
    [data-guess-field] {
      border-left: 4px solid var(--field-color);
      padding-left: 8px;
    }

    [data-revealed-guesses] [data-field] {
      border-bottom: 2px solid var(--field-color);
    }

    [data-revealed-guesses] [data-points] {
      margin-left: 0.5em;
      font-weight: bold;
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
  /**
   * The Nickname of the offline Player the server offered to rejoin as, after a join with it was
   * refused; cleared once the Player edits the Nickname or answers.
   */
  protected readonly rejoinAs = signal<string | undefined>(undefined);
  protected readonly nicknameLimits = NICKNAME_LIMITS;
  protected readonly guessFields = GUESS_FIELDS;
  protected readonly fieldNames = GUESS_FIELD_NAMES;
  protected readonly maxGuessLength = MAX_GUESS_LENGTH;
  protected readonly label = guessLabel;
  protected readonly gradeNames = GRADE_NAMES;
  protected readonly pointsWon = pointsWon;
  protected readonly pointsLabel = pointsLabel;
  protected readonly pointsWonLabel = pointsWonLabel;

  /**
   * The Player's own points and grade in the revealed Round: none when they joined during it, so
   * took no part, though they still have a rank in the Session.
   */
  protected readonly yourRoundScore = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.revealedGuesses?.find(({ nickname }) => nickname === snapshot.you?.nickname)
      ?.score;
  });
  /**
   * What the Player has typed in each field and not sent yet. Each Round starts from the Drafts the
   * server kept, so a reload mid-Round restores them; a later snapshot never overwrites typing.
   */
  protected readonly drafts = linkedSignal<number | undefined, PlayerDrafts>({
    source: () => this.snapshot()?.round?.number,
    // The source is read on every snapshot, not only when the Round number changes: keep typing.
    computation: (round, previous) =>
      previous && previous.source === round
        ? previous.value
        : (this.snapshot()?.yourDrafts ?? perField('')),
  });
  /** The fields whose Send or Pass awaits the server's answer, so a double tap sends once. */
  protected readonly pending = signal(perField(false));
  /** Why the server refused the Player's last Send or Pass, cleared when the next Round starts. */
  protected readonly guessError = linkedSignal<number | undefined, string | undefined>({
    source: () => this.snapshot()?.round?.number,
    computation: () => undefined,
  });

  /**
   * Whether the Player joined during the Round playing, so takes no part in it: the server sends
   * them no Guesses of their own until their first Round.
   */
  protected readonly joinedMidRound = computed(() => {
    const snapshot = this.snapshot();
    return !!snapshot?.you && snapshot.phase === 'round' && !snapshot.yourGuesses;
  });
  /** The Player's Guesses while they can guess: in a Round, once its track plays (PRD #29). */
  protected readonly guessing = computed((): PlayerGuesses | undefined => {
    const snapshot = this.snapshot();
    if (snapshot?.phase !== 'round' || snapshot.round?.roundEndsAt == null) return undefined;
    return snapshot.yourGuesses ?? undefined;
  });

  /**
   * Whether the Host removed this Player: the phone says so until the Player taps back to the join
   * screen, where joining again makes them a new Player.
   */
  protected readonly removed = signal(false);
  /**
   * Whether the server rejected the stored token, so the Session this phone joined has ended: it says
   * so until the Player joins the new one.
   */
  protected readonly sessionEnded = signal(false);
  /**
   * Whether the server said this phone's token was given up when its Player rejoined on another
   * phone: it says so until the Player joins again.
   */
  protected readonly rejoinedElsewhere = signal(false);

  constructor() {
    this.session.onPlayerRemoved(() => {
      localStorage.removeItem(PLAYER_TOKEN_KEY);
      this.removed.set(true);
    });
    this.session.onPlayerTokenRejected(() => {
      localStorage.removeItem(PLAYER_TOKEN_KEY);
      this.sessionEnded.set(true);
    });
    this.session.onPlayerRejoined(() => {
      localStorage.removeItem(PLAYER_TOKEN_KEY);
      this.rejoinedElsewhere.set(true);
    });

    // Keep the token in localStorage as soon as the server issues one, so a
    // reload or a phone lock reconnects the Player instead of asking to join.
    effect(() => {
      const you = this.snapshot()?.you;
      if (!you) return;
      localStorage.setItem(PLAYER_TOKEN_KEY, you.token);
      this.sessionEnded.set(false);
      this.rejoinedElsewhere.set(false);
    });
  }

  /**
   * Keeps what the Player typed in `field` and sends it to the server as a draft, so their last
   * draft is auto-submitted if the Round ends before they send it, even if the phone is offline then.
   */
  protected setDraft(field: GuessField, text: string): void {
    this.drafts.update((drafts) => ({ ...drafts, [field]: text }));
    this.session.send({ type: 'draftGuess', field, text });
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

  private async guess(field: GuessField, command: GuessCommand): Promise<void> {
    this.guessError.set(undefined);
    this.pending.update((pending) => ({ ...pending, [field]: true }));
    try {
      const ack = await this.session.sendWithAck(command);
      if (!ack.ok) this.guessError.set(ack.error);
    } finally {
      this.pending.update((pending) => ({ ...pending, [field]: false }));
    }
  }

  protected editNickname(nickname: string): void {
    this.nickname.set(nickname);
    this.rejoinAs.set(undefined);
  }

  protected async join(event: Event): Promise<void> {
    event.preventDefault();
    this.joinError.set(undefined);
    this.rejoinAs.set(undefined);
    // The server trims the Nickname and words any refusal.
    const ack = await this.session.sendWithAck({ type: 'joinSession', nickname: this.nickname() });
    if (ack.ok) return;
    if (ack.rejoinAs) this.rejoinAs.set(ack.rejoinAs);
    else this.joinError.set(ack.error);
  }

  /** *Rejoin as …?*: takes over the offline Player holding `nickname`, keeping their Points. */
  protected async rejoin(nickname: string): Promise<void> {
    this.rejoinAs.set(undefined);
    const ack = await this.session.sendWithAck({ type: 'rejoinSession', nickname });
    if (!ack.ok) this.joinError.set(ack.error);
  }
}
